import { useEffect, useState } from 'react'
import { doc } from 'firebase/firestore'
import { cloudinaryConfig } from './cloudinary-config'
import { getOnce } from './data'
import { db, emulated } from './firebase'
import { photoSize, readDesign } from './story-design'
import { fold } from './username'

const { cloudName, uploadPreset } = emulated ? { cloudName: 'demo-local', uploadPreset: 'demo' } : cloudinaryConfig

const toBlob = (canvas, type, quality) => new Promise((done) => canvas.toBlob(done, type, quality))

const unreadable = (file) => new Error(`« ${file.name} » n'est pas une image lisible ici. Essaie en JPG ou PNG.`)

async function decode(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    throw unreadable(file)
  }
}

// Prépare une photo choisie pour l'aperçu et le cadrage.
export async function openPhoto(file) {
  const image = new Image()
  image.src = URL.createObjectURL(file)
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(image.src)
    throw unreadable(file)
  }
  const { naturalWidth: width, naturalHeight: height } = image
  return { file, url: image.src, width, height, blur: draw(image, { x: 0, y: 0, width, height }, 18, 32, true).toDataURL() }
}

// Miniature d'une publication, pour le fond de la story qui la partage.
export const openThumb = async (post) => openPhoto(new File([await (await fetch(post.thumb)).blob()], 'publication'))

// Dessine la partie `crop` de la photo (par défaut, toute la photo).
const whole = (bitmap) => ({ x: 0, y: 0, width: bitmap.width, height: bitmap.height })

function draw(bitmap, crop, width, height, cover = false) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const scale = (cover ? Math.max : Math.min)(canvas.width / crop.width, canvas.height / crop.height)
  const w = crop.width * scale
  const h = crop.height * scale
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, crop.x, crop.y, crop.width, crop.height, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas
}

// Safari ne sait pas encoder en WebP et renvoie du PNG : on passe alors en JPEG.
async function encode(canvas, quality) {
  const webp = await toBlob(canvas, 'image/webp', quality)
  return webp?.type === 'image/webp' ? webp : toBlob(canvas, 'image/jpeg', quality)
}

// Réduit une photo à 1080 px de large et environ 200 Ko maximum.
async function compressPhoto(file, area, maxBytes = 200_000) {
  const bitmap = await decode(file)
  const crop = area ?? whole(bitmap)
  let side = 1080
  for (;;) {
    const scale = Math.min(1, side / crop.width, (side * 1.8) / crop.height)
    const canvas = draw(bitmap, crop, crop.width * scale, crop.height * scale)
    for (const quality of [0.85, 0.75, 0.65, 0.5]) {
      const blob = await encode(canvas, quality)
      if (blob.size <= maxBytes || (side < 700 && quality === 0.5)) {
        return blob
      }
    }
    side *= 0.8
  }
}

// Fond la photo placée par l'éditeur et son fond en une image de story 1080 × 1920.
// Une publication partagée (`post`) n'y est pas : seul le fond est dessiné.
export async function composeStory(photo, { place, background, post }) {
  const bitmap = await decode(photo.file)
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  if (background === 'flou') {
    // Une miniature très agrandie fait le flou (ctx.filter manque sur Safari).
    ctx.drawImage(draw(bitmap, whole(bitmap), 18, 32, true), 0, 0, canvas.width, canvas.height)
  } else {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  if (!post) {
    const full = photoSize(photo)
    const width = full.width * place.size * canvas.width
    const height = full.height * place.size * canvas.height
    ctx.translate(place.x * canvas.width, place.y * canvas.height)
    ctx.rotate((place.angle * Math.PI) / 180)
    ctx.drawImage(bitmap, -width / 2, -height / 2, width, height)
  }
  let blob
  for (const quality of [0.85, 0.75, 0.65, 0.5]) {
    blob = await encode(canvas, quality)
    if (blob.size <= 250_000) break
  }
  return blob
}

async function squareDataUrl(file, area, size, maxLength) {
  const bitmap = await decode(file)
  const canvas = draw(bitmap, area ?? whole(bitmap), size, size, true)
  for (const quality of [0.8, 0.65, 0.5, 0.3]) {
    const blob = await encode(canvas, quality)
    const url = await new Promise((done) => {
      const reader = new FileReader()
      reader.onload = () => done(reader.result)
      reader.readAsDataURL(blob)
    })
    if (url.length <= maxLength || quality === 0.3) return url
  }
}

export const makeAvatar = (file, crop) => squareDataUrl(file, crop, 200, 25_000)
export const makeThumb = (file, crop) => squareDataUrl(file, crop, 320, 45_000)

// Envoie la photo réduite à Cloudinary, rangée dans un dossier par personnage.
// Son identifiant est aléatoire : seul Firestore, protégé par les règles, le donne.
export const uploadPhoto = async (file, username, crop) => uploadBlob(await compressPhoto(file, crop), username)

export async function uploadBlob(blob, username) {
  if (!cloudName || !uploadPreset) throw new Error('Cloudinary n\'est pas configuré : voir src/cloudinary-config.js.')
  const form = new FormData()
  form.append('file', blob, 'photo')
  form.append('upload_preset', uploadPreset)
  form.append('asset_folder', `instagram-rp/${fold(username)}`)
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: 'POST', body: form })
    .catch(() => { throw new Error('Envoi de la photo impossible. Vérifie ton réseau.') })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`Cloudinary a refusé la photo : ${result.error?.message ?? response.status}`)
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(result.public_id)) {
    throw new Error('Identifiant de photo inattendu : vérifie le preset Cloudinary (voir README).')
  }
  return result.public_id
}

export const photoUrl = (id) => `https://res.cloudinary.com/${cloudName}/image/upload/${id}`

const loaded = new Map()

// Image et texte d'une story. Refusé par les règles après 48 h, sauf à la une.
function loadStory({ authorId, id }) {
  if (!loaded.has(id)) {
    const promise = getOnce(doc(db, 'characters', authorId, 'storyMedia', id)).then(async (snap) => {
      if (!snap.exists()) throw new Error('Story introuvable')
      const { photoId, text, design } = snap.data()
      const image = new Image()
      image.src = photoUrl(photoId)
      await image.decode()
      // Les stories d'avant l'éditeur n'ont qu'un `text`, affiché en bas.
      return { url: image.src, text, ...readDesign(design) }
    })
    promise.catch(() => loaded.delete(id))
    loaded.set(id, promise)
  }
  return loaded.get(id)
}

export function useStoryMedia(story) {
  const [result, setResult] = useState({})
  useEffect(() => {
    let alive = true
    loadStory(story).then(
      (photo) => alive && setResult({ id: story.id, photo }),
      () => alive && setResult({ id: story.id, failed: true }),
    )
    return () => { alive = false }
  }, [story])
  return result.id === story.id ? result : {}
}
