import { useEffect, useState } from 'react'
import { doc, getDoc } from 'firebase/firestore'
import { cloudinaryConfig } from './cloudinary-config'
import { db, emulated } from './firebase'

const { cloudName, uploadPreset } = emulated ? { cloudName: 'demo-local', uploadPreset: 'demo' } : cloudinaryConfig

const toBlob = (canvas, type, quality) => new Promise((done) => canvas.toBlob(done, type, quality))

async function decode(file) {
  try {
    return await createImageBitmap(file)
  } catch {
    throw new Error(`« ${file.name} » n'est pas une image lisible ici. Essaie en JPG ou PNG.`)
  }
}

function draw(bitmap, width, height, cover = false) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const scale = (cover ? Math.max : Math.min)(canvas.width / bitmap.width, canvas.height / bitmap.height)
  const w = bitmap.width * scale
  const h = bitmap.height * scale
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas
}

// Safari ne sait pas encoder en WebP et renvoie du PNG : on passe alors en JPEG.
async function encode(canvas, quality) {
  const webp = await toBlob(canvas, 'image/webp', quality)
  return webp?.type === 'image/webp' ? webp : toBlob(canvas, 'image/jpeg', quality)
}

// Réduit une photo à 1080 px de large et environ 200 Ko maximum.
async function compressPhoto(file, maxBytes = 200_000) {
  const bitmap = await decode(file)
  let side = 1080
  for (;;) {
    const scale = Math.min(1, side / bitmap.width, (side * 1.8) / bitmap.height)
    const canvas = draw(bitmap, bitmap.width * scale, bitmap.height * scale)
    for (const quality of [0.85, 0.75, 0.65, 0.5]) {
      const blob = await encode(canvas, quality)
      if (blob.size <= maxBytes || (side < 700 && quality === 0.5)) {
        return { blob, ratio: bitmap.width / bitmap.height }
      }
    }
    side *= 0.8
  }
}

async function squareDataUrl(file, size, maxLength) {
  const canvas = draw(await decode(file), size, size, true)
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

export const makeAvatar = (file) => squareDataUrl(file, 200, 25_000)
export const makeThumb = (file) => squareDataUrl(file, 320, 45_000)

// Envoie la photo réduite à Cloudinary, rangée dans un dossier par personnage.
// Son identifiant est aléatoire : seul Firestore, protégé par les règles, le donne.
export async function uploadPhoto(file, username) {
  if (!cloudName || !uploadPreset) throw new Error('Cloudinary n\'est pas configuré : voir src/cloudinary-config.js.')
  const { blob, ratio } = await compressPhoto(file)
  const form = new FormData()
  form.append('file', blob, 'photo')
  form.append('upload_preset', uploadPreset)
  form.append('asset_folder', `instagram-rp/${username}`)
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, { method: 'POST', body: form })
    .catch(() => { throw new Error('Envoi de la photo impossible. Vérifie ton réseau.') })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`Cloudinary a refusé la photo : ${result.error?.message ?? response.status}`)
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(result.public_id)) {
    throw new Error('Identifiant de photo inattendu : vérifie le preset Cloudinary (voir README).')
  }
  return { id: result.public_id, ratio }
}

export const photoUrl = (id) => `https://res.cloudinary.com/${cloudName}/image/upload/${id}`

const loaded = new Map()

// Image et texte d'une story. Refusé par les règles après 24 h, sauf à la une.
function loadStory({ authorId, id }) {
  if (!loaded.has(id)) {
    const promise = getDoc(doc(db, 'characters', authorId, 'storyMedia', id)).then(async (snap) => {
      if (!snap.exists()) throw new Error('Story introuvable')
      const { photoId, text } = snap.data()
      const image = new Image()
      image.src = photoUrl(photoId)
      await image.decode()
      return { url: image.src, text }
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
