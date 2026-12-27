// Le salon Discord : un message par publication publique, tenu à jour.
// discordPosts/{perso}_{publication} retient quel message correspond ; aucune
// règle ne l'ouvre, donc seul le bot y accède.
import { createHash } from 'node:crypto'
import { FieldValue } from 'firebase-admin/firestore'
import { BOT_URL, SITE_URL, postUrl } from './config.js'
import { api } from './discord-api.js'
import { db } from './firebase.js'
import { characterRef, postRef } from './insta.js'
import { photoUrl } from './photos.js'

const COMPONENTS_V2 = 1 << 15
const MINUTE = 60_000

// Neutralise la mise en forme Discord, sauf dans les adresses pour ne pas les casser.
export function escape(text) {
  return text.split(/(https?:\/\/[^\s<>()[\]]+)/).map((part, i) => (i % 2 ? part : part.replace(/[\\`*_~|<>[\]()#]/g, '\\$&'))).join('')
}
function clip(text, max) {
  const chars = [...text]
  let size = Math.min(chars.length, max)
  let out = escape(chars.slice(0, size).join(''))
  while (out.length > max) {
    size = Math.floor(size * 0.9)
    out = escape(chars.slice(0, size).join(''))
  }
  return size < chars.length ? `${out}…` : out
}
const count = (n) => n.toLocaleString('fr-FR')
const profileUrl = (username) => `${SITE_URL}/#/u/${username}`

// L'avatar est une image intégrée à Firestore : Discord a besoin d'une adresse.
// `v` change avec l'image, pour que Discord recharge le nouvel avatar.
function avatarUrl(character) {
  if (!character.avatar || !BOT_URL) return null
  const version = createHash('sha256').update(character.avatar).digest('hex').slice(0, 12)
  return `${BOT_URL}/api/avatar?perso=${character.id}&v=${version}`
}

async function lastComments(cid, pid) {
  const snap = await postRef(cid, pid).collection('comments').orderBy('createdAt', 'desc').limit(3).get()
  if (snap.empty) return []
  const comments = snap.docs.map((d) => d.data()).reverse()
  const ids = [...new Set(comments.map((c) => c.authorId))]
  const names = new Map((await db.getAll(...ids.map(characterRef))).map((d) => [d.id, d.data()?.username]))
  return comments.filter((c) => names.get(c.authorId)).map((c) => `**${escape(names.get(c.authorId))}** ${clip(c.text, 250)}`)
}

async function message(author, post) {
  const comments = post.commentCount > 0 ? await lastComments(author.id, post.id) : []
  const text = (content) => ({ type: 10, content })
  const header = text(`**[${escape(author.username)}](${profileUrl(author.username)})**${author.verified ? ' ☑️' : ''}\n${clip(author.displayName, 120)}`)
  const avatar = avatarUrl(author)
  const button = (label, action, emoji) => ({
    type: 2, style: 2, label, custom_id: `${action}:${author.id}:${post.id}`, emoji: { name: emoji },
  })
  const more = post.commentCount - comments.length
  return {
    flags: COMPONENTS_V2,
    allowed_mentions: { parse: [] },
    components: [{
      type: 17,
      accent_color: 0xe1306c,
      components: [
        avatar ? { type: 9, components: [header], accessory: { type: 11, media: { url: avatar } } } : header,
        { type: 12, items: post.photos.map((id) => ({ media: { url: photoUrl(id) } })) },
        ...(post.caption ? [text(`**${escape(author.username)}** ${clip(post.caption, 2300)}`)] : []),
        ...(comments.length ? [text((more > 0 ? `-# ${count(more)} autre${more > 1 ? 's' : ''} commentaire${more > 1 ? 's' : ''} sur le site\n` : '') + comments.join('\n'))] : []),
        {
          type: 1,
          components: [
            button(count(post.likes.length), 'like', '❤️'),
            button(count(post.commentCount), 'comment', '💬'),
            { type: 2, style: 5, label: 'Voir', url: postUrl(author.id, post.id) },
          ],
        },
        text(`-# <t:${Math.floor(post.createdAt.toMillis() / 1000)}:f>`),
      ],
    }],
  }
}

async function readPublic(cid, pid) {
  const [post, author] = await db.getAll(postRef(cid, pid), characterRef(cid))
  // Le salon est lu par tout le monde : rien d'un compte privé n'y va.
  if (!post.exists || !author.exists || author.data().private || post.data().visibility !== 'public') return null
  return { post: { id: pid, ...post.data() }, author: { id: cid, ...author.data() } }
}

async function removeMessage(ref, { channelId, messageId }) {
  await api('DELETE', `/channels/${channelId}/messages/${messageId}`).catch((error) => {
    if (error.status !== 404) throw error
  })
  await ref.delete()
}

// Met le salon en accord avec Firestore. `isNew` autorise à créer le message :
// sans lui, une publication absente du salon (ancienne, ou effacée) n'y revient pas.
export async function syncPost(cid, pid, isNew = false) {
  const ref = db.doc(`discordPosts/${cid}_${pid}`)
  let known = (await ref.get()).data()
  if (known && !known.messageId) {
    // Envoi en cours ailleurs, sauf s'il a été coupé il y a longtemps.
    if (Date.now() - known.createdAt.toMillis() < 2 * MINUTE) return
    await ref.delete()
    known = null
  }
  if (!known && !isNew) return
  const found = await readPublic(cid, pid)
  if (!found) return known && removeMessage(ref, known)

  if (known) {
    try {
      await api('PATCH', `/channels/${known.channelId}/messages/${known.messageId}`, await message(found.author, found.post))
    } catch (error) {
      if (error.status !== 404) throw error
      await ref.delete() // message effacé à la main sur Discord
    }
    return
  }

  if (Date.now() - found.post.createdAt.toMillis() > 60 * MINUTE) return
  // Réservation : deux appels simultanés ne publient pas deux fois.
  const mine = await db.runTransaction(async (t) => {
    if ((await t.get(ref)).exists) return false
    t.set(ref, { cid, pid, messageId: null, createdAt: FieldValue.serverTimestamp() })
    return true
  })
  if (!mine) return
  const channelId = process.env.DISCORD_CHANNEL_ID
  let sent
  try {
    sent = await api('POST', `/channels/${channelId}/messages`, await message(found.author, found.post))
  } catch (error) {
    await ref.delete()
    throw error
  }
  await ref.set({ channelId, messageId: sent.id }, { merge: true })
  // Supprimée ou passée en privé pendant l'envoi ?
  if (!(await readPublic(cid, pid))) await removeMessage(ref, { channelId, messageId: sent.id })
}

// Après un changement de profil. Compte privé ou supprimé : tous ses messages
// partent. Sinon, on rafraîchit seulement les derniers.
export async function syncCharacter(cid) {
  const [author, known] = await Promise.all([
    characterRef(cid).get(), db.collection('discordPosts').where('cid', '==', cid).get(),
  ])
  const hidden = !author.exists || author.data().private
  const list = known.docs.map((d) => d.data()).sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  for (const { pid } of hidden ? list : list.slice(0, 10)) {
    await syncPost(cid, pid).catch((error) => console.error('[salon]', error))
  }
}

// Discord en panne ne doit pas faire échouer une action déjà enregistrée.
export const quietly = (work) => work.catch((error) => console.error('[salon]', error))
