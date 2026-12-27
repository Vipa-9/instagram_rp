// Sert l'avatar d'un perso (déjà public sur le site) sous forme d'image, pour Discord.
import { isId } from '../lib/config.js'
import { db } from '../lib/firebase.js'

export async function GET(request) {
  const cid = new URL(request.url).searchParams.get('perso')
  const avatar = isId(cid) ? (await db.doc(`characters/${cid}`).get()).data()?.avatar : null
  const [, type, data] = /^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(avatar ?? '') ?? []
  if (!data) return new Response('introuvable', { status: 404 })
  return new Response(Buffer.from(data, 'base64'), {
    headers: {
      'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400, s-maxage=2592000',
    },
  })
}
