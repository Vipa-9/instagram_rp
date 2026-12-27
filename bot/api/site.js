// Le site appelle cette adresse après une action, avec la connexion du joueur.
// Il ne transmet que des identifiants : le bot relit tout dans Firestore, donc
// un appel falsifié ne peut rien publier d'autre que la réalité.
import { getAuth } from 'firebase-admin/auth'
import { waitUntil } from '@vercel/functions'
import { quietly, syncCharacter, syncPost } from '../lib/channel.js'
import { SITE_URL, isId } from '../lib/config.js'
import { app, db } from '../lib/firebase.js'
import { createLinkCode, unlink } from '../lib/insta.js'

const ORIGINS = [new URL(SITE_URL).origin, 'http://localhost:5173']

function headers(request) {
  const origin = request.headers.get('origin')
  return {
    Vary: 'Origin',
    ...(ORIGINS.includes(origin) && {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Max-Age': '86400',
    }),
  }
}

export const OPTIONS = (request) => new Response(null, { status: 204, headers: headers(request) })

export async function POST(request) {
  const reply = (status, body = {}) => Response.json(body, { status, headers: headers(request) })
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '')
  const user = token && await getAuth(app).verifyIdToken(token).catch(() => null)
  // Comme dans firestore.rules : une connexion Firebase sans fiche joueur n'a aucun droit.
  if (!user || !(await db.doc(`players/${user.uid}`).get()).exists) return reply(401)

  const { action, cid, pid } = await request.json().catch(() => ({}))
  if (action === 'code') return reply(200, { code: await createLinkCode(user.uid) })
  if (action === 'delier') {
    await unlink(user.uid)
    return reply(200)
  }
  if (action === 'perso' && isId(cid)) {
    waitUntil(quietly(syncCharacter(cid)))
    return reply(202)
  }
  if (['nouveau', 'post'].includes(action) && isId(cid) && isId(pid)) {
    waitUntil(quietly(syncPost(cid, pid, action === 'nouveau')))
    return reply(202)
  }
  return reply(400)
}
