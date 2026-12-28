// Photos envoyées sur Discord : réduites comme sur le site, puis rangées sur Cloudinary.
import sharp from 'sharp'
import { CLOUD_NAME, UPLOAD_PRESET, UserError } from './config.js'
import { fold } from './username.js'

const API = process.env.CLOUDINARY_API_BASE || 'https://api.cloudinary.com'
const MAX_BYTES = 20 * 1024 * 1024
const HOSTS = ['cdn.discordapp.com', 'media.discordapp.net']

export const photoUrl = (id) => `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/${id}`

async function download(file) {
  if (!file || !HOSTS.includes(new URL(file.url).hostname)) throw new UserError('Photo illisible.')
  if (file.size > MAX_BYTES) throw new UserError('Photo trop lourde (20 Mo maximum).')
  const base = process.env.DISCORD_CDN_BASE // tests
  const url = base ? base + new URL(file.url).pathname : file.url
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: 'error' })
  if (!response.ok) throw new UserError('Impossible de récupérer la photo.')
  return Buffer.from(await response.arrayBuffer())
}

// Toute la photo, 1080 px de large et environ 200 Ko maximum, sans données GPS.
async function compress(photo) {
  let best
  for (const side of [1080, 864, 690]) {
    for (const quality of [85, 75, 65, 50]) {
      best = await photo.clone()
        .resize({ width: side, height: Math.round(side * 1.8), fit: 'inside', withoutEnlargement: true })
        .webp({ quality }).toBuffer()
      if (best.length <= 200_000) return best
    }
  }
  return best
}

async function makeThumb(photo) {
  let url
  for (const quality of [80, 65, 50, 30]) {
    const image = await photo.clone().resize(320, 320, { fit: 'cover' }).webp({ quality }).toBuffer()
    url = `data:image/webp;base64,${image.toString('base64')}`
    if (url.length <= 45_000) break
  }
  return url
}

async function upload(image, username) {
  const form = new FormData()
  form.append('file', new Blob([image], { type: 'image/webp' }), 'photo')
  form.append('upload_preset', UPLOAD_PRESET)
  form.append('asset_folder', `instagram-rp/${fold(username)}`)
  const response = await fetch(`${API}/v1_1/${CLOUD_NAME}/image/upload`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(30_000),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !/^[A-Za-z0-9_-]{8,64}$/.test(result.public_id)) {
    throw new Error(`Cloudinary ${response.status} : ${result.error?.message ?? 'identifiant inattendu'}`)
  }
  return result.public_id
}

// Comme le format « Original » du site : photos entières, cadre de la première.
export async function preparePhotos(files, username) {
  const images = []
  let thumb, ratio
  // Une par une, pour ménager la mémoire de la fonction.
  for (const file of files) {
    const source = await download(file)
    try {
      // rotate() applique l'orientation enregistrée par le téléphone.
      const { data, info } = await sharp(source, { limitInputPixels: 120_000_000 })
        .rotate().resize({ width: 2160, height: 3888, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#fff' }).raw().toBuffer({ resolveWithObject: true })
      const photo = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
      ratio ??= Math.min(1.91, Math.max(9 / 16, info.width / info.height))
      thumb ??= await makeThumb(photo)
      images.push(await compress(photo))
    } catch (error) {
      console.error('[photo]', error.message)
      throw new UserError('Une des photos est illisible ici. Essaie en JPG ou PNG.')
    }
  }
  const photos = []
  for (const image of images) photos.push(await upload(image, username))
  return { photos, thumb, ratio }
}
