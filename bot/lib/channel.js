// Le salon Discord : un message par publication publique, tenu à jour, avec ses
// commentaires dans un fil, un message par story en cours, et un seul fil pour tous
// les abonnements et blocages.
// discordPosts/{perso}_{publication}, discordComments/{publication}_{commentaire},
// discordStories/{perso}_{story}, discordLinks/{action}_{perso}_{perso} et
// discordThreads/abonnements retiennent quel message correspond ; aucune règle ne les
// ouvre, donc seul le bot y accède.
import { createHash } from 'node:crypto'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { BOT_URL, SITE_URL, isId, postUrl } from './config.js'
import { api } from './discord-api.js'
import { db } from './firebase.js'
import { characterRef, postRef } from './insta.js'
import { photoUrl } from './photos.js'

const COMPONENTS_V2 = 1 << 15
const MINUTE = 60_000
// Codes d'erreur de Discord.
const THREAD_ARCHIVED = 50083
const THREAD_EXISTS = 160004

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
const profileUrl = (username) => `${SITE_URL}/#/u/${encodeURIComponent(username)}`

// L'avatar est une image intégrée à Firestore : Discord a besoin d'une adresse.
// `v` change avec l'image, pour que Discord recharge le nouvel avatar.
function avatarUrl(character) {
  if (!character.avatar || !BOT_URL) return null
  const version = createHash('sha256').update(character.avatar).digest('hex').slice(0, 12)
  return `${BOT_URL}/api/avatar?perso=${character.id}&v=${version}`
}

const text = (content) => ({ type: 10, content })
// Dans un lien, Discord affiche les barres obliques inverses au lieu de les
// interpréter : le pseudo y va tel quel. S'il risque d'y passer en italique ou
// souligné (_ana_, a_b_, a__b__c), on se passe du lien.
export const named = ({ username }) => (/_.+_(?!\w)|__.+__/.test(username)
  ? `**${escape(username)}**`
  : `**[${username}](${profileUrl(username)})**`)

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
  const remove = () => api('DELETE', `/channels/${channelId}/messages/${messageId}`)
  await remove().catch(async (error) => {
    if (error.code !== THREAD_ARCHIVED) throw error
    await api('PATCH', `/channels/${channelId}`, { archived: false })
    await remove()
  }).catch((error) => {
    if (error.status !== 404) throw error
  })
  await ref.delete()
}

// Un fil ouvert sous un message porte le même identifiant que lui.
// Renvoie null si le bot n'a pas le droit d'en ouvrir.
async function openThread(ref, { channelId, messageId, hasThread }, name, minutes = 1440) {
  if (hasThread) return messageId
  try {
    await api('POST', `/channels/${channelId}/messages/${messageId}/threads`, {
      name, auto_archive_duration: minutes,
    })
  } catch (error) {
    if (error.code !== THREAD_EXISTS) {
      console.error('[fil]', error)
      return null
    }
  }
  await ref.update({ hasThread: true }).catch(() => {}) // publication retirée entre-temps
  return messageId
}

// Sans le droit « Gérer les fils », le bot peut seulement archiver le sien.
async function removeThread({ messageId }) {
  await api('DELETE', `/channels/${messageId}`).catch((error) => {
    if (error.status !== 404) return api('PATCH', `/channels/${messageId}`, { archived: true })
  }).catch((error) => console.error('[fil]', error))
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
async function sendOnce(ref, fields, body, stillVisible, channelId = process.env.DISCORD_CHANNEL_ID) {
  // Réservation : deux appels simultanés ne publient pas deux fois.
  const mine = await db.runTransaction(async (t) => {
    if ((await t.get(ref)).exists) return false
    t.set(ref, { ...fields, messageId: null, createdAt: FieldValue.serverTimestamp() })
    return true
  })
  if (!mine) return
  // La réservation a pu attendre : le contenu est-il toujours là, et public ?
  if (!(await stillVisible())) return ref.delete()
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
    await syncSharing('sharedPid', pid)
    await removeComments(cid, pid)
    if (known) {
      await removeThread(known)
      await removeMessage(ref, known)
    }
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

// Un nouveau commentaire arrive dans le fil de sa publication ; supprimé du site, il
// en part. Sans fil possible (publication absente du salon, droits manquants), il
// arrive dans le salon.
export async function syncComment(cid, pid, id) {
  const ref = commentDoc(pid, id)
  const [{ known, busy }, found] = await Promise.all([readKnown(ref), readComment(cid, pid, id)])
  if (!found) return known && removeMessage(ref, known)
  if (known || busy || !isRecent(found.comment)) return
  const { parentId } = found.comment
  const [post, parent] = await Promise.all([
    postDoc(cid, pid).get(), parentId ? commentDoc(pid, parentId).get() : null,
  ])
  const posted = post.data()?.messageId ? post.data() : null
  // Discord n'accepte une réponse qu'à un message du même salon ou du même fil.
  const send = (channelId) => {
    const target = [parent?.data(), posted].find((m) => m?.messageId && m.channelId === channelId)?.messageId
    return sendOnce(ref, { cid, pid }, {
      ...commentMessage(found),
      ...(target && { message_reference: { message_id: target, fail_if_not_exists: false } }),
    }, () => readComment(cid, pid, id), channelId)
  }
  const thread = posted && await openThread(post.ref, posted, `💬 Commentaires · ${found.author.username}`)
  if (thread) {
    try {
      return await send(thread)
    } catch (error) {
      if (error.status !== 403 && error.status !== 404) throw error
      console.error('[fil]', error) // fil supprimé à la main, ou droit d'y écrire manquant
    }
  }
  await send(process.env.DISCORD_CHANNEL_ID)
}

// ---------- Stories ----------

function storyLayers({ design }) {
  try {
    const layers = JSON.parse(design || '[]')
    return Array.isArray(layers) ? layers : []
  } catch {
    return [] // décor illisible : la photo suffit
  }
}

// Les textes posés sur la photo, de haut en bas : l'image rangée sur Cloudinary ne
// les contient pas. `text` : stories d'avant l'éditeur.
function storyTexts(media) {
  const { text: old } = media
  const lines = storyLayers(media).filter((l) => typeof l?.text === 'string' && l.text.trim())
    .sort((a, b) => a.y - b.y).map((l) => l.text.trim())
  return [...lines, ...(old ? [old] : [])].join('\n')
}

// Pas de compteur de j'aime : sur le site, seul l'auteur de la story le voit.
function storyMessage({ id, author, story, media, shared }) {
  const written = storyTexts(media)
  return card([
    withAvatar(author, `${named(author)}${author.verified ? ' ☑️' : ''}\n${shared ? `a partagé en story la publication de ${named(shared.author)}` : 'a publié une story'}`),
    { type: 12, items: [{ media: { url: photoUrl(shared ? shared.post.photos[0] : media.photoId) } }] },
    ...(written ? [text(clip(written, 2300))] : []),
    {
      type: 1,
      components: [
        { type: 2, style: 2, label: 'J\'aime', custom_id: `story:${author.id}:${id}`, emoji: { name: '❤️' } },
        ...(shared ? [{ type: 2, style: 5, label: 'Voir la publication', url: postUrl(shared.author.id, shared.post.id) }] : []),
        { type: 2, style: 5, label: 'Voir le profil', url: profileUrl(author.username) },
      ],
    },
    text(`-# Disparaît <t:${Math.floor(story.expiresAt.toMillis() / 1000)}:R>`),
  ], 0x833ab4)
}

async function readStory(cid, id) {
  const [story, media, author] = await db.getAll(
    db.doc(`characters/${cid}/stories/${id}`), db.doc(`characters/${cid}/storyMedia/${id}`), characterRef(cid),
  )
  if (!story.exists || !media.exists || !author.exists) return null
  if (author.data().private || story.data().visibility !== 'public' || story.data().expiresAt.toMillis() <= Date.now()) return null
  const found = { id, story: story.data(), media: media.data(), author: { id: cid, ...author.data() } }
  // Publication partagée : supprimée ou passée en privé, elle emporte l'annonce de la story.
  const card = storyLayers(found.media).find((l) => isId(l?.cid) && isId(l.pid))
  if (!card) return found
  const shared = await readPublic(card.cid, card.pid)
  return shared && { ...found, shared }
}

export async function syncStory(cid, id) {
  const ref = db.doc(`discordStories/${cid}_${id}`)
  const [{ known, busy }, found] = await Promise.all([readKnown(ref), readStory(cid, id)])
  if (!found) return known && removeMessage(ref, known)
  if (known || busy || !isRecent(found.story)) return
  const { shared } = found
  const fields = { cid, id, expiresAt: found.story.expiresAt, ...(shared && { sharedCid: shared.author.id, sharedPid: shared.post.id }) }
  await sendOnce(ref, fields, storyMessage(found), () => readStory(cid, id))
}

async function syncSharing(field, value) {
  const sent = await db.collection('discordStories').where(field, '==', value).get()
  for (const d of sent.docs) await quietly(syncStory(d.data().cid, d.data().id))
}

// Même gardée « à la une » sur le site, une story quitte le salon après 48 h.
export async function expireStories() {
  const old = await db.collection('discordStories').where('expiresAt', '<=', Timestamp.now()).get()
  for (const d of old.docs) await quietly(d.data().messageId ? removeMessage(d.ref, d.data()) : d.ref.delete())
}

// ---------- Abonnements et blocages ----------

const LINKS = {
  abonnement: { list: 'following', says: 's\'est abonné(e) à', color: 0x0095f6 },
  blocage: { list: 'blocked', says: 'a bloqué', color: 0xed4956 },
  deblocage: { list: 'blocked', says: 'a débloqué', color: 0x8e8e8e },
}

function linkMessage(action, { from, to }) {
  const { says, color } = LINKS[action]
  return card([withAvatar(from, `${named(from)} ${says} ${named(to)}`)], color)
}

const linkDoc = (action, cid, tid) => db.doc(`discordLinks/${action}_${cid}_${tid}`)

// `at` date le lien, pour ne l'annoncer qu'une fois. Une demande à un compte privé ne
// compte qu'une fois acceptée. Un déblocage ne laisse rien dans Firestore : sa preuve
// est un blocage déjà annoncé qui n'existe plus.
async function readLink(action, cid, tid) {
  const [link, from, to, announced] = await db.getAll(
    db.doc(`characters/${cid}/${LINKS[action].list}/${tid}`), characterRef(cid), characterRef(tid),
    linkDoc('blocage', cid, tid),
  )
  if (!from.exists || !to.exists) return null
  let at
  if (action === 'deblocage') {
    if (link.exists || !announced.data()?.messageId) return null
    at = announced.data().at
  } else {
    if (!link.exists || link.data().status === 'pending' || !isRecent(link.data())) return null
    at = link.data().createdAt.toMillis()
  }
  return { at, from: { id: cid, ...from.data() }, to: { id: tid, ...to.data() } }
}

const linksThreadDoc = () => db.doc('discordThreads/abonnements')

// Le fil commun, ouvert sous un message du salon au premier abonnement ou blocage.
async function linksThread() {
  const ref = linksThreadDoc()
  for (let i = 0; i < 20; i++) {
    const { known, busy } = await readKnown(ref)
    if (busy) await new Promise((done) => setTimeout(done, 500)) // un autre appel est en train de le créer
    else if (known?.channelId === process.env.DISCORD_CHANNEL_ID) {
      const thread = await openThread(ref, known, '👥 Abonnements et blocages', 10080)
      if (!thread) await removeMessage(ref, known) // droits manquants : ne pas laisser un message sans fil
      return thread
    } else {
      if (known) await ref.delete() // le salon a changé
      await sendOnce(ref, {}, card([text('**Abonnements et blocages**\nQui suit qui et qui a bloqué qui, dans le fil ci-dessous.')], 0x0095f6), async () => true)
    }
  }
  return null
}

// Annonce que `cid` suit, bloque ou débloque `tid`. L'annonce reste si le lien est défait ; s'il
// est refait, la nouvelle remplace l'ancienne, pour que des clics répétés n'encombrent pas.
export async function syncLink(action, cid, tid) {
  const found = await readLink(action, cid, tid)
  if (!found) return
  const { at } = found
  const ref = linkDoc(action, cid, tid)
  const { known, busy } = await readKnown(ref)
  if (busy || known?.at === at) return
  if (known) await removeMessage(ref, known)
  const stillThere = async () => (await readLink(action, cid, tid))?.at === at
  const send = async () => {
    const thread = await linksThread()
    if (thread) await sendOnce(ref, { at }, linkMessage(action, found), stillThere, thread)
  }
  try {
    await send()
  } catch (error) {
    if (error.status !== 404) throw error
    await linksThreadDoc().delete() // fil supprimé à la main : on en rouvre un
    await send()
  }
}

// Après un changement de profil. Compte privé ou supprimé : tous ses messages
// partent. Sinon, on rafraîchit seulement les derniers.
export async function syncCharacter(cid) {
  const [author, posts, comments, stories] = await Promise.all([
    characterRef(cid).get(),
    db.collection('discordPosts').where('cid', '==', cid).get(),
    db.collection('discordComments').where('cid', '==', cid).get(),
    db.collection('discordStories').where('cid', '==', cid).get(),
  ])
  const hidden = !author.exists || author.data().private
  const recent = posts.docs.map((d) => d.data()).sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  const list = hidden ? [...recent, ...comments.docs.map((d) => d.data())] : recent.slice(0, 10)
  for (const pid of new Set(list.map((d) => d.pid))) await quietly(syncPost(cid, pid))
  if (hidden) {
    for (const d of stories.docs) await quietly(syncStory(cid, d.data().id))
    await syncSharing('sharedCid', cid)
  }
}

// Discord en panne ne doit pas faire échouer une action déjà enregistrée.
export const quietly = (work) => work.catch((error) => console.error('[salon]', error))
