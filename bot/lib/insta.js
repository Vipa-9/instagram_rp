// Lectures et écritures Firestore du bot : l'équivalent de src/data.js, avec les
// contrôles que firestore.rules fait pour le site.
import { randomInt } from 'node:crypto'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { MAX_CAPTION, MAX_COMMENT, UserError, isId } from './config.js'
import { db } from './firebase.js'
import { MENTION, fold, isUsername } from './username.js'

const now = () => FieldValue.serverTimestamp()
const read = (snap) => (snap.exists ? { id: snap.id, ...snap.data() } : null)
export const characterRef = (cid) => db.doc(`characters/${cid}`)
// Le site ne relit un perso que si sa date change dans directory/characters.
async function changeCharacter(cid, change) {
  await characterRef(cid).update(change)
  await db.doc('directory/characters').set({ [cid]: FieldValue.serverTimestamp() }, { merge: true })
}
export const postRef = (cid, pid) => db.doc(`characters/${cid}/posts/${pid}`)

// ---------- Joueurs et personnages ----------

// Le lien est rangé dans players/{uid} : il suit le joueur quand l'admin
// réinitialise son mot de passe (le site recopie la fiche), et part avec lui.
export async function findPlayer(discordId) {
  const found = await db.collection('players').where('discordId', '==', discordId).limit(1).get()
  return found.empty ? null : read(found.docs[0])
}

async function requirePlayer(discordId) {
  const player = await findPlayer(discordId)
  if (!player) throw new UserError('Ton Discord n\'est pas lié au site. Sur le site, va dans **Compte**, clique sur **Lier mon Discord**, puis tape ici la commande affichée.')
  return player
}

// La clé dans usernames/ : « @Élise » et « elise » désignent le même personnage.
const usernameKey = (text) => {
  const name = text.trim().replace(/^@/, '')
  const key = fold(name)
  return isUsername(name) && !/^\.{1,2}$|^__.*__$/.test(key) ? key : null
}

export async function findCharacter(text) {
  const key = usernameKey(text)
  const cid = key && (await db.doc(`usernames/${key}`).get()).data()?.cid
  const character = cid ? read(await characterRef(cid).get()) : null
  if (!character) throw new UserError('Personnage introuvable.')
  return character
}

const ownerOf = async (cid) => (await db.doc(`owners/${cid}`).get()).data()?.uid

async function ownedIds(uid) {
  return (await db.collection('owners').where('uid', '==', uid).get()).docs.map((d) => d.id)
}

// Le perso incarné, le même que sur le site. Comme sur le site, un admin peut tous les jouer.
export async function activeCharacter(discordId) {
  const player = await requirePlayer(discordId)
  let cid = player.active
  if (cid && !player.admin && (await ownerOf(cid)) !== player.id) cid = null
  if (!cid) {
    const owned = await ownedIds(player.id)
    if (!owned.length) throw new UserError('Tu n\'as pas encore de personnage : crée-le sur le site.')
    if (owned.length > 1) throw new UserError('Choisis d\'abord ton personnage avec `/perso`.')
    cid = owned[0]
  }
  const character = read(await characterRef(cid).get())
  if (!character) throw new UserError('Ce personnage n\'existe plus. Choisis-en un autre avec `/perso`.')
  return character
}

export async function listCharacters(discordId) {
  const player = await requirePlayer(discordId)
  const ids = await ownedIds(player.id)
  const list = ids.length ? (await db.getAll(...ids.map(characterRef))).map(read).filter(Boolean) : []
  return { active: player.active, list: list.sort((a, b) => a.username.localeCompare(b.username, 'fr')) }
}

export async function switchCharacter(discordId, name) {
  const player = await requirePlayer(discordId)
  const character = await findCharacter(name)
  if (!player.admin && (await ownerOf(character.id)) !== player.id) throw new UserError('Ce personnage n\'est pas à toi.')
  await db.doc(`players/${player.id}`).update({ active: character.id })
  return character
}

// ---------- Liaison Discord ----------

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LIFE = 10 * 60 * 1000

export async function createLinkCode(uid) {
  const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  const old = await db.collection('discordCodes').where('uid', '==', uid).get()
  const batch = db.batch()
  old.docs.forEach((d) => batch.delete(d.ref))
  batch.set(db.doc(`discordCodes/${code}`), { uid, expiresAt: Timestamp.fromMillis(Date.now() + CODE_LIFE) })
  await batch.commit()
  return code
}

export async function redeemLinkCode(discordId, text) {
  const code = text.trim().toUpperCase()
  const invalid = new UserError('Code invalide ou expiré. Génère-en un nouveau sur le site, dans **Compte**.')
  if (!/^[A-Z0-9]{8}$/.test(code)) throw invalid
  return db.runTransaction(async (t) => {
    const ref = db.doc(`discordCodes/${code}`)
    const link = (await t.get(ref)).data()
    if (!link || link.expiresAt.toMillis() < Date.now()) throw invalid
    const playerRef = db.doc(`players/${link.uid}`)
    const player = read(await t.get(playerRef))
    if (!player) throw invalid
    // Un Discord ne correspond qu'à un seul joueur.
    const others = await t.get(db.collection('players').where('discordId', '==', discordId))
    others.docs.filter((d) => d.id !== player.id).forEach((d) => t.update(d.ref, { discordId: FieldValue.delete() }))
    t.update(playerRef, { discordId })
    t.delete(ref)
    return player
  })
}

export const unlink = (uid) => db.doc(`players/${uid}`).update({ discordId: FieldValue.delete() })

// ---------- Publications ----------

// `photos` : identifiants Cloudinary ; voir photos.js.
export async function createPost(me, { photos, thumb, ratio }, caption) {
  const ref = db.collection(`characters/${me.id}/posts`).doc()
  await db.runTransaction(async (t) => {
    const author = read(await t.get(characterRef(me.id)))
    if (!author) throw new UserError('Ce personnage n\'existe plus.')
    t.set(ref, {
      authorId: me.id, caption: checkCaption(caption), photos, thumb, ratio,
      visibility: author.private ? 'private' : 'public',
      likes: [], commentCount: 0, createdAt: now(),
    })
  })
  await notifyMentions('mention', caption, me, me.id, ref.id)
  return ref.id
}

export function checkCaption(caption) {
  const text = caption.trim()
  if (text.length > MAX_CAPTION) throw new UserError(`Légende trop longue (${MAX_CAPTION} caractères maximum).`)
  return text
}

const blockRef = (cid, tid) => db.doc(`characters/${cid}/blocked/${tid}`)
const BLOCKED = 'Impossible : l\'un de vous deux a bloqué l\'autre.'

// Aimer et commenter : compte public, le sien, ou abonnement accepté, et aucun blocage.
async function readForAction(t, ref, cid, me, gone = 'Cette publication n\'existe plus.') {
  const [target, author, follower, ...blocks] = await t.getAll(
    ref, characterRef(cid), db.doc(`characters/${cid}/followers/${me.id}`), blockRef(cid, me.id), blockRef(me.id, cid),
  )
  if (!target.exists || !author.exists) throw new UserError(gone)
  if (blocks.some((d) => d.exists)) throw new UserError(BLOCKED)
  if (author.data().private && cid !== me.id && follower.data()?.status !== 'accepted') {
    throw new UserError(`Le compte de @${author.data().username} est privé : **@${me.username}** doit d'abord être accepté.`)
  }
  return target
}

export async function toggleLike(cid, pid, me) {
  const liked = await db.runTransaction(async (t) => {
    const post = await readForAction(t, postRef(cid, pid), cid, me)
    const had = post.data().likes.includes(me.id)
    t.update(post.ref, { likes: had ? FieldValue.arrayRemove(me.id) : FieldValue.arrayUnion(me.id), lastLikeBy: me.id })
    return !had
  })
  if (liked) await notify(cid, me.id, 'like', cid, pid)
  return liked
}

// Comme sur le site : un document par j'aime, que seul l'auteur de la story peut lister.
export async function toggleStoryLike(cid, id, me) {
  if (cid === me.id) throw new UserError('C\'est ta propre story.')
  const gone = 'Cette story n\'est plus disponible.'
  const ref = db.doc(`characters/${cid}/storyLikes/${id}_${me.id}`)
  const liked = await db.runTransaction(async (t) => {
    const media = await readForAction(t, db.doc(`characters/${cid}/storyMedia/${id}`), cid, me, gone)
    const had = (await t.get(ref)).exists
    if (had) t.delete(ref)
    else if (!media.data().open && media.data().expiresAt.toMillis() <= Date.now()) throw new UserError(gone)
    else t.set(ref, { story: id, from: me.id, createdAt: now() })
    return !had
  })
  if (liked) await notify(cid, me.id, 'storyLike', null, null, id)
  return liked
}

// `replyId` : commentaire auquel on répond. Renvoie l'identifiant du nouveau.
export async function addComment(cid, pid, me, text, replyId = null) {
  const body = text.trim()
  if (!body) throw new UserError('Ton commentaire est vide.')
  if (body.length > MAX_COMMENT) throw new UserError(`Commentaire trop long (${MAX_COMMENT} caractères maximum).`)
  const comments = postRef(cid, pid).collection('comments')
  const ref = comments.doc()
  const replyTo = await db.runTransaction(async (t) => {
    const post = await readForAction(t, postRef(cid, pid), cid, me)
    const target = replyId ? read(await t.get(comments.doc(replyId))) : null
    if (replyId && !target) throw new UserError('Ce commentaire n\'existe plus.')
    if (target && (await t.getAll(blockRef(target.authorId, me.id), blockRef(me.id, target.authorId))).some((d) => d.exists)) {
      throw new UserError(BLOCKED)
    }
    // Comme sur le site, les réponses se rangent toutes sous le premier commentaire.
    const parentId = target ? target.parentId || target.id : null
    t.set(ref, { authorId: me.id, text: body, parentId, likes: [], createdAt: now() })
    t.update(post.ref, { commentCount: FieldValue.increment(1), lastCommentId: ref.id })
    return target
  })
  if (replyTo) await notify(replyTo.authorId, me.id, 'reply', cid, pid)
  if (replyTo?.authorId !== cid) await notify(cid, me.id, 'comment', cid, pid)
  await notifyMentions('commentMention', body, me, cid, pid, [cid, replyTo?.authorId])
  return ref.id
}

// ---------- Modération ----------

export async function deletePost(cid, pid) {
  const ref = postRef(cid, pid)
  if (!(await ref.get()).exists) throw new UserError('Publication introuvable.')
  await db.recursiveDelete(ref)
  const author = (await characterRef(cid).get()).data()
  if (author?.pinned?.includes(pid)) await changeCharacter(cid, { pinned: FieldValue.arrayRemove(pid) })
}

// Accepte le lien d'une publication, copié depuis le site ou le bouton « Voir ».
export function parsePostLink(text) {
  const [, cid, pid] = /#\/p\/([^/\s]+)\/([^/\s?>]+)/.exec(text) ?? []
  if (!isId(cid) || !isId(pid)) throw new UserError('Donne le lien de la publication, copié depuis le site.')
  return { cid, pid }
}

export async function toggleVerified(name) {
  const character = await findCharacter(name)
  await changeCharacter(character.id, { verified: !character.verified })
  return { ...character, verified: !character.verified }
}

export async function whoPlays(name) {
  const character = await findCharacter(name)
  const uid = await ownerOf(character.id)
  return { character, player: uid ? read(await db.doc(`players/${uid}`).get()) : null }
}

// ---------- Notifications du site ----------

// Mêmes identifiants fixes que le site, pour éviter les doublons.
async function notify(to, from, type, postAuthor, postId, storyId = null) {
  if (to === from || (await db.getAll(blockRef(to, from), blockRef(from, to))).some((d) => d.exists)) return
  const list = db.collection(`characters/${to}/notifications`)
  const once = { like: `like_${from}_${postId}`, storyLike: `storyLike_${from}_${storyId}` }[type]
  const ref = once ? list.doc(once) : list.doc()
  await ref.set({ type, from, postAuthor, postId, read: false, createdAt: now(), ...(storyId && { storyId }) })
    .catch((error) => console.error('[notification]', error))
}

async function notifyMentions(type, text, me, postAuthor, postId, skip = []) {
  const names = [...new Set([...text.matchAll(MENTION)].map((m) => usernameKey(m[1])))].filter(Boolean).slice(0, 10)
  if (!names.length) return
  const found = await db.getAll(...names.map((n) => db.doc(`usernames/${n}`)))
  const ids = found.map((d) => d.data()?.cid).filter((cid) => cid && !skip.includes(cid))
  await Promise.all(ids.map((cid) => notify(cid, me.id, type, postAuthor, postId)))
}
