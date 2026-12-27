// Le salon Discord : un message par publication publique, tenu à jour, et un
// message en réponse par commentaire.
// discordPosts/{perso}_{publication} et discordComments/{publication}_{commentaire}
// retiennent quel message correspond ; aucune règle ne les ouvre, donc seul le
// bot y accède.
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

const text = (content) => ({ type: 10, content })
const named = ({ username }) => `**[${escape(username)}](${profileUrl(username)})**`

// Le texte, avec l'avatar à côté s'il y en a un.
function withAvatar(character, content) {
  const url = avatarUrl(character)
  return url ? { type: 9, components: [text(content)], accessory: { type: 11, media: { url } } } : text(content)
}

const card = (components, color) => ({
  flags: COMPONENTS_V2, allowed_mentions: { parse: [] }, components: [{ type: 17, accent_color: color, components }],
})

function postMessage({ author, post }) {
  const button = (label, action, emoji) => ({
    type: 2, style: 2, label, custom_id: `${action}:${author.id}:${post.id}`, emoji: { name: emoji },
  })
  return card([
    withAvatar(author, `${named(author)}${author.verified ? ' ☑️' : ''}\n${clip(author.displayName, 120)}`),
    { type: 12, items: post.photos.map((id) => ({ media: { url: photoUrl(id) } })) },
    ...(post.caption ? [text(`**${escape(author.username)}** ${clip(post.caption, 2300)}`)] : []),
    {
      type: 1,
      components: [
        button(count(post.likes.length), 'like', '❤️'),
        button(count(post.commentCount), 'comment', '💬'),
        { type: 2, style: 5, label: 'Voir', url: postUrl(author.id, post.id) },
      ],
    },
    text(`-# <t:${Math.floor(post.createdAt.toMillis() / 1000)}:f>`),
  ], 0xe1306c)
}

function commentMessage({ author, post, comment, writer }) {
  const action = comment.parentId ? 'a répondu à un commentaire chez' : 'a commenté la publication de'
  return card([
    withAvatar(writer, `${named(writer)} ${action} **${escape(author.username)}**\n${clip(comment.text, 2300)}`),
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: 'Répondre', custom_id: `reply:${author.id}:${post.id}:${comment.id}`, emoji: { name: '💬' } },
        { type: 2, style: 5, label: 'Voir', url: postUrl(author.id, post.id) },
      ],
    },
  ], 0x8e8e8e)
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

// Le message déjà envoyé, ou null. `busy` : un autre appel est en train de l'envoyer.
async function readKnown(ref) {
  const known = (await ref.get()).data()
  if (!known || known.messageId) return { known: known ?? null }
  if (Date.now() - known.createdAt.toMillis() < 2 * MINUTE) return { busy: true }
  await ref.delete() // envoi coupé il y a longtemps
  return { known: null }
}

// Envoie un message une seule fois, puis le retire si son contenu a disparu ou est
// devenu privé entre-temps.
async function sendOnce(ref, fields, body, stillVisible) {
  // Réservation : deux appels simultanés ne publient pas deux fois.
  const mine = await db.runTransaction(async (t) => {
    if ((await t.get(ref)).exists) return false
    t.set(ref, { ...fields, messageId: null, createdAt: FieldValue.serverTimestamp() })
    return true
  })
  if (!mine) return
  const channelId = process.env.DISCORD_CHANNEL_ID
  let sent
  try {
    sent = await api('POST', `/channels/${channelId}/messages`, body)
  } catch (error) {
    await ref.delete()
    throw error
  }
  const known = { channelId, messageId: sent.id }
  await ref.set(known, { merge: true })
  if (!(await stillVisible())) await removeMessage(ref, known)
}

const isRecent = ({ createdAt }) => Date.now() - createdAt.toMillis() < 60 * MINUTE
const postDoc = (cid, pid) => db.doc(`discordPosts/${cid}_${pid}`)
const commentDoc = (pid, id) => db.doc(`discordComments/${pid}_${id}`)

async function removeComments(cid, pid) {
  const sent = await db.collection('discordComments').where('pid', '==', pid).get()
  for (const d of sent.docs) {
    // Un envoi en cours se retire lui-même : voir sendOnce.
    if (d.data().cid === cid && d.data().messageId) await quietly(removeMessage(d.ref, d.data()))
  }
}

// Met le salon en accord avec Firestore. `isNew` autorise à créer le message :
// sans lui, une publication absente du salon (ancienne, ou effacée) n'y revient pas.
export async function syncPost(cid, pid, isNew = false) {
  const ref = postDoc(cid, pid)
  const [{ known, busy }, found] = await Promise.all([readKnown(ref), readPublic(cid, pid)])
  if (!found) {
    await removeComments(cid, pid)
    if (known) await removeMessage(ref, known)
    return
  }
  if (busy) return
  if (known) {
    try {
      await api('PATCH', `/channels/${known.channelId}/messages/${known.messageId}`, postMessage(found))
    } catch (error) {
      if (error.status !== 404) throw error
      await ref.delete() // message effacé à la main sur Discord
    }
  } else if (isNew && isRecent(found.post)) {
    await sendOnce(ref, { cid, pid }, postMessage(found), () => readPublic(cid, pid))
  }
}

async function readComment(cid, pid, id) {
  const [found, snap] = await Promise.all([readPublic(cid, pid), postRef(cid, pid).collection('comments').doc(id).get()])
  if (!found || !snap.exists) return null
  const writer = await characterRef(snap.data().authorId).get()
  return writer.exists ? { ...found, comment: { id, ...snap.data() }, writer: { id: writer.id, ...writer.data() } } : null
}

// Un nouveau commentaire arrive comme un message, en réponse à la publication ou au
// commentaire d'origine ; supprimé du site, il quitte le salon.
export async function syncComment(cid, pid, id) {
  const ref = commentDoc(pid, id)
  const [{ known, busy }, found] = await Promise.all([readKnown(ref), readComment(cid, pid, id)])
  if (!found) return known && removeMessage(ref, known)
  if (known || busy || !isRecent(found.comment)) return
  const { parentId } = found.comment
  const [post, parent] = await Promise.all([
    postDoc(cid, pid).get(), parentId ? commentDoc(pid, parentId).get() : null,
  ])
  const target = parent?.data()?.messageId ?? post.data()?.messageId
  await sendOnce(ref, { cid, pid }, {
    ...commentMessage(found),
    ...(target && { message_reference: { message_id: target, fail_if_not_exists: false } }),
  }, () => readComment(cid, pid, id))
}

// Après un changement de profil. Compte privé ou supprimé : tous ses messages
// partent. Sinon, on rafraîchit seulement les derniers.
export async function syncCharacter(cid) {
  const [author, posts, comments] = await Promise.all([
    characterRef(cid).get(),
    db.collection('discordPosts').where('cid', '==', cid).get(),
    db.collection('discordComments').where('cid', '==', cid).get(),
  ])
  const hidden = !author.exists || author.data().private
  const recent = posts.docs.map((d) => d.data()).sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  const list = hidden ? [...recent, ...comments.docs.map((d) => d.data())] : recent.slice(0, 10)
  for (const pid of new Set(list.map((d) => d.pid))) await quietly(syncPost(cid, pid))
}

// Discord en panne ne doit pas faire échouer une action déjà enregistrée.
export const quietly = (work) => work.catch((error) => console.error('[salon]', error))
