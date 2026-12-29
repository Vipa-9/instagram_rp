// Toutes les écritures et lectures Firestore passent par ici.
import {
  Timestamp, addDoc, arrayRemove, arrayUnion, collection, collectionGroup, deleteDoc, doc,
  getCountFromServer, getDoc, getDocFromCache, getDocFromServer, getDocs, getDocsFromCache, getDocsFromServer, increment, limit, orderBy, query, queryEqual, refEqual,
  serverTimestamp, setDoc,
  startAfter, updateDoc, where, writeBatch,
} from 'firebase/firestore'
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { tellBlock, tellCharacter, tellComment, tellCounts, tellFollow, tellNewPost, tellPost, tellStory, tellUnblock } from './discord'
import { accountCreationAuth, db } from './firebase'
import { composeStory, makeThumb, uploadBlob, uploadPhoto } from './images'
import { writeDesign } from './story-design'
import { latest } from './live'
import { MENTION, fold, isUsername } from './username'

const STORY_LIFE = 48 * 60 * 60 * 1000

const characterRef = (cid) => doc(db, 'characters', cid)
const sub = (cid, name) => collection(db, 'characters', cid, name)
const subDoc = (cid, name, id) => doc(db, 'characters', cid, name, id)
export const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }))

// Date du dernier changement de chaque perso, à mettre à jour dans le même lot que lui :
// c'est elle qui fait relire le perso aux autres (voir characters.js).
export const versionsRef = () => doc(db, 'directory', 'characters')
const touch = (batch, cid) => batch.set(versionsRef(), { [cid]: serverTimestamp() }, { merge: true })
async function changeCharacter(cid, change) {
  const batch = writeBatch(db)
  batch.update(characterRef(cid), change)
  touch(batch, cid)
  await batch.commit()
}

// ---------- Lectures épargnées ----------

// Pendant 5 minutes, la même demande ressort de l'appareil au lieu d'être relue et
// comptée. Recharger la page ou écrire soi-même (`forget`) relit tout.
const FRESH = 5 * 60 * 1000
const isFresh = ({ at }, delay = FRESH) => Date.now() - at < delay
let recent = [] // { ref, at, paths } ; paths : ce que le serveur a répondu
// Gardés 30 minutes : chaque profil ouvert en demande trois.
let counts = new Map() // perso -> { at, value }
const forget = () => { recent = []; counts = new Map() }

async function getRecent(ref) {
  const known = recent.find((r) => isFresh(r) && queryEqual(r.ref, ref))
  if (known) {
    // Le cache peut aussi contenir ce que d'autres ont supprimé : on s'en tient à la réponse du serveur.
    const docs = (await getDocsFromCache(ref)).docs.filter((d) => known.paths.has(d.ref.path))
    if (docs.length === known.paths.size) return { docs, size: docs.length }
  }
  const snap = await getDocs(ref)
  if (!snap.metadata.fromCache) {
    recent = [...recent.filter((r) => isFresh(r) && !queryEqual(r.ref, ref)), { ref, at: Date.now(), paths: new Set(snap.docs.map((d) => d.ref.path)) }]
  }
  return snap
}

let recentDocs = []
async function getRecentDoc(ref) {
  if (recentDocs.some((r) => isFresh(r) && refEqual(r.ref, ref))) return getOnce(ref)
  const snap = await getDoc(ref)
  recentDocs = [...recentDocs.filter((r) => isFresh(r) && !refEqual(r.ref, ref)), { ref, at: Date.now() }]
  return snap
}

// Pour ce qui ne change pas une fois écrit : lu une seule fois par appareil.
export const getOnce = (ref) => getDocFromCache(ref).catch(() => getDoc(ref))

async function inBatches(items, apply, size = 400) {
  for (let i = 0; i < items.length; i += size) {
    const batch = writeBatch(db)
    items.slice(i, i + size).forEach((item) => apply(batch, item))
    await batch.commit()
  }
}

// ---------- Connexion et comptes joueurs ----------

// Firebase exige une adresse e-mail : un joueur en reçoit une fictive. Sans
// serveur, on ne peut ni changer le mot de passe d'un autre ni supprimer sa
// connexion : on lui en crée une nouvelle, à une adresse imprévisible, et
// logins/{identifiant} indique laquelle est la bonne.
const loginId = (login) => login.trim().toLowerCase()
const loginRef = (login) => doc(db, 'logins', encodeURIComponent(loginId(login)))

export async function signIn(auth, login, password) {
  const id = loginId(login)
  const known = await getDocFromServer(loginRef(login)).catch((error) => {
    if (error.code === 'permission-denied') return null // règles pas encore à jour
    throw error
  })
  // Sans fiche : compte créé à la main dans la console, ou avant les fiches.
  const email = known?.data()?.email ?? (id.includes('@') ? id : `${id}@instagram-rp.local`)
  return signInWithEmailAndPassword(auth, email, password)
}

const randomText = (size) =>
  Array.from(crypto.getRandomValues(new Uint8Array(size)), (n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('')
export const newPassword = () => `${randomText(5)}-${randomText(5)}`

// Crée la connexion Firebase ; elle n'a aucun droit sans document players.
async function createLogin(login, password) {
  const auth = accountCreationAuth()
  const email = `${loginId(login).split('@')[0].slice(0, 30)}+${randomText(16)}@instagram-rp.local`
  const { user } = await createUserWithEmailAndPassword(auth, email, password)
  await signOut(auth)
  return { uid: user.uid, email }
}

export async function createPlayer(login, password) {
  const id = loginId(login)
  const same = await getDocsFromServer(query(collection(db, 'players'), where('login', '==', id)))
  if (!same.empty) throw new Error('Cet identifiant est déjà pris.')
  const { uid, email } = await createLogin(id, password)
  const batch = writeBatch(db)
  batch.set(doc(db, 'players', uid), { login: id, admin: false, active: null, createdAt: serverTimestamp() })
  batch.set(loginRef(id), { email })
  await batch.commit()
}

// Tout passe sur la nouvelle connexion en un seul lot : interrompue avant, la
// réinitialisation ne change rien ; après, l'ancienne connexion n'a plus de droits.
export async function resetPassword(player, password) {
  const oldRef = doc(db, 'players', player.id)
  const { uid, email } = await createLogin(player.login, password)
  const [old, owned] = await Promise.all([
    getDocFromServer(oldRef),
    getDocsFromServer(query(collection(db, 'owners'), where('uid', '==', player.id))),
  ])
  if (!old.exists()) throw new Error('Ce joueur n\'existe plus, ou vient d\'être réinitialisé.')
  const batch = writeBatch(db)
  batch.set(doc(db, 'players', uid), old.data())
  batch.delete(oldRef)
  owned.docs.forEach((d) => batch.update(d.ref, { uid }))
  batch.set(loginRef(player.login), { email })
  await batch.commit()
}

export const setPlayerAdmin = (uid, admin) => updateDoc(doc(db, 'players', uid), { admin })
export const setActiveCharacter = (uid, cid) => updateDoc(doc(db, 'players', uid), { active: cid })
export const setOwner = (cid, uid) => setDoc(doc(db, 'owners', cid), { uid })
export async function setVerified(cid, verified) {
  await changeCharacter(cid, { verified })
  tellCharacter(cid)
}

// ---------- Personnages ----------

const usernameRef = (username) => doc(db, 'usernames', fold(username))

async function assertUsernameFree(username) {
  if (!isUsername(username)) {
    throw new Error('Pseudo : 30 caractères max, lettres (accents compris), chiffres, points et tirets bas.')
  }
  if ((await getDoc(usernameRef(username))).exists()) throw new Error(`@${username} est déjà pris, peut-être avec d'autres majuscules ou accents.`)
}

export async function createCharacter(uid, profile) {
  await assertUsernameFree(profile.username)
  const ref = doc(collection(db, 'characters'))
  const batch = writeBatch(db)
  batch.set(doc(db, 'owners', ref.id), { uid })
  batch.set(usernameRef(profile.username), { cid: ref.id })
  batch.set(ref, { ...profile, verified: false, createdAt: serverTimestamp() })
  touch(batch, ref.id)
  await batch.commit()
  return ref.id
}

export async function updateCharacter(before, profile) {
  const batch = writeBatch(db)
  // Changer seulement les majuscules ou les accents garde la même réservation.
  if (fold(profile.username) !== fold(before.username)) {
    await assertUsernameFree(profile.username)
    batch.delete(usernameRef(before.username))
    batch.set(usernameRef(profile.username), { cid: before.id })
  }
  batch.update(characterRef(before.id), profile)
  touch(batch, before.id)
  await batch.commit()
  tellCharacter(before.id) // devenu privé : ses publications quittent Discord
  await syncVisibility(before.id, profile.private)
}

// Recopie public/privé sur les publications et stories, et accepte les demandes
// en attente quand le compte devient public. Sans effet si tout est à jour.
async function syncVisibility(cid, isPrivate) {
  const visibility = isPrivate ? 'private' : 'public'
  const stale = where('visibility', '==', isPrivate ? 'public' : 'private')
  const [posts, stories] = await Promise.all([
    getDocs(query(sub(cid, 'posts'), stale)),
    getDocs(query(sub(cid, 'stories'), stale)),
  ])
  await inBatches([...posts.docs, ...stories.docs], (batch, d) => batch.update(d.ref, { visibility }))
  forget()
  if (!isPrivate) {
    const pending = await getDocs(query(sub(cid, 'followers'), where('status', '==', 'pending')))
    await Promise.all(pending.docs.map((d) => acceptFollower(cid, d.id)))
  }
}

export async function deleteCharacter(character) {
  const cid = character.id
  for (const post of (await getDocs(sub(cid, 'posts'))).docs) await erasePost({ id: post.id, ...post.data() })
  for (const name of ['stories', 'storyMedia', 'storyViews', 'storyLikes', 'notifications']) {
    await inBatches((await getDocs(sub(cid, name))).docs, (batch, d) => batch.delete(d.ref))
  }
  for (const d of (await getDocs(sub(cid, 'followers'))).docs) await removeFollow(d.id, cid)
  for (const d of (await getDocs(sub(cid, 'following'))).docs) await removeFollow(cid, d.id)
  for (const d of (await getDocs(sub(cid, 'blocked'))).docs) await removeBlock(cid, d.id)
  const batch = writeBatch(db)
  batch.delete(usernameRef(character.username))
  batch.delete(characterRef(cid))
  touch(batch, cid)
  batch.delete(doc(db, 'owners', cid))
  await batch.commit()
  tellCharacter(cid)
}

// Supprime un joueur et règle le sort de ses personnages. Son accès part en dernier :
// si une étape échoue, on peut relancer. La connexion Firebase (Authentication), sans
// aucun droit une fois players/{uid} effacé, ne se supprime que depuis la console.
export async function deletePlayer(player, characters, fate, heir) {
  for (const character of characters) {
    if (fate === 'delete') await deleteCharacter(character)
    if (fate === 'give') await setOwner(character.id, heir)
  }
  const batch = writeBatch(db)
  batch.delete(doc(db, 'players', player.id))
  batch.delete(loginRef(player.login))
  await batch.commit()
}

// ---------- Abonnements ----------

export async function follow(me, target) {
  const status = target.private ? 'pending' : 'accepted'
  const batch = writeBatch(db)
  batch.set(subDoc(target.id, 'followers', me.id), { status, createdAt: serverTimestamp() })
  batch.set(subDoc(me.id, 'following', target.id), { status, createdAt: serverTimestamp() })
  await batch.commit()
  forget()
  if (status === 'accepted') {
    notify(target.id, me.id, 'follow')
    tellFollow(me.id, target.id)
  }
}

export async function acceptFollower(cid, followerId) {
  const batch = writeBatch(db)
  batch.update(subDoc(cid, 'followers', followerId), { status: 'accepted' })
  batch.set(subDoc(followerId, 'following', cid), { status: 'accepted', createdAt: serverTimestamp() })
  await batch.commit()
  forget()
  notify(followerId, cid, 'accept')
  tellFollow(followerId, cid)
}

export async function removeFollow(followerId, targetId) {
  const batch = writeBatch(db)
  batch.delete(subDoc(targetId, 'followers', followerId))
  batch.delete(subDoc(followerId, 'following', targetId))
  await batch.commit()
  forget()
}

// ---------- Blocages ----------

export async function block(cid, targetId) {
  const batch = writeBatch(db)
  batch.set(subDoc(cid, 'blocked', targetId), { createdAt: serverTimestamp() })
  batch.set(subDoc(targetId, 'blockedBy', cid), { createdAt: serverTimestamp() })
  for (const [a, b] of [[cid, targetId], [targetId, cid]]) {
    batch.delete(subDoc(a, 'followers', b))
    batch.delete(subDoc(b, 'following', a))
  }
  await batch.commit()
  forget()
  tellBlock(cid, targetId)
}

async function removeBlock(cid, targetId) {
  const batch = writeBatch(db)
  batch.delete(subDoc(cid, 'blocked', targetId))
  batch.delete(subDoc(targetId, 'blockedBy', cid))
  await batch.commit()
}

export async function unblock(cid, targetId) {
  await removeBlock(cid, targetId)
  tellUnblock(cid, targetId)
}

// ---------- Compteurs et listes d'abonnés ----------

const accepted = where('status', '==', 'accepted')

// Les abonnés d'un compte privé ne sont comptés que pour qui a le droit de les voir.
export async function getCounts(cid, withFollows) {
  const key = `${cid}/${withFollows}`
  if (!counts.has(key) || !isFresh(counts.get(key), 6 * FRESH)) counts.set(key, { at: Date.now(), value: await countAll(cid, withFollows) })
  return counts.get(key).value
}

async function countAll(cid, withFollows) {
  if (!withFollows) return { posts: (await getCountFromServer(sub(cid, 'posts'))).data().count }
  const [posts, followers, following] = await Promise.all([
    getCountFromServer(sub(cid, 'posts')),
    getCountFromServer(query(sub(cid, 'followers'), accepted)),
    getCountFromServer(query(sub(cid, 'following'), accepted)),
  ])
  return { posts: posts.data().count, followers: followers.data().count, following: following.data().count }
}

export async function getFollowIds(cid, side) {
  return (await getRecent(query(sub(cid, side), accepted))).docs.map((d) => d.id)
}

// ---------- Publications ----------

// `photos` : [{ file, crop }], `ratio` : format commun du carrousel.
export async function createPost(me, photos, ratio, caption, characters) {
  const [ids, thumb] = await Promise.all([
    Promise.all(photos.map((p) => uploadPhoto(p.file, me.username, p.crop))), makeThumb(photos[0].file, photos[0].crop),
  ])
  const postRef = await addDoc(sub(me.id, 'posts'), {
    authorId: me.id, caption: caption.trim(), photos: ids, thumb, ratio,
    visibility: me.private ? 'private' : 'public',
    likes: [], commentCount: 0, createdAt: serverTimestamp(),
  })
  forget()
  notifyMentions('mention', caption, me, characters, me.id, postRef.id)
  tellNewPost(me.id, postRef.id)
  return postRef.id
}

export async function editCaption(post, caption) {
  await updateDoc(subDoc(post.authorId, 'posts', post.id), { caption: caption.trim() })
  tellPost(post.authorId, post.id)
}

// Sans serveur, on ne peut pas effacer le fichier chez Cloudinary : il y reste,
// à supprimer au besoin dans sa Media Library (dossier instagram-rp/<pseudo>).
export async function deletePost(post, pinned) {
  if (pinned) await unpin(post)
  await erasePost(post)
  tellPost(post.authorId, post.id)
}

// ---------- Publications épinglées ----------

const MAX_PINNED = 3

// Une publication supprimée depuis Discord peut rester dans la liste : on l'ignore.
export async function getPinned(cid, ids) {
  const known = (Array.isArray(ids) ? ids : []).slice(0, MAX_PINNED).filter((id) => /^[A-Za-z0-9]+$/.test(id))
  const snaps = await Promise.all(known.map((id) => getRecentDoc(subDoc(cid, 'posts', id)).catch(() => null)))
  return snaps.filter((snap) => snap?.exists()).map((snap) => ({ id: snap.id, ...snap.data() }))
}

// La dernière épinglée passe devant, comme sur Instagram.
export async function pin(post, character) {
  const others = (await getPinned(post.authorId, character.pinned)).map((p) => p.id).filter((id) => id !== post.id)
  if (others.length >= MAX_PINNED) throw new Error(`${MAX_PINNED} publications épinglées au maximum : désépingle-en une d'abord.`)
  await changeCharacter(post.authorId, { pinned: [post.id, ...others] })
}

export const unpin = (post) => changeCharacter(post.authorId, { pinned: arrayRemove(post.id) })

async function erasePost(post) {
  const ref = subDoc(post.authorId, 'posts', post.id)
  const comments = await getDocs(collection(ref, 'comments'))
  await inBatches(comments.docs, (batch, d) => batch.delete(d.ref))
  await deleteDoc(ref)
  forget()
}

export async function toggleLike(post, me, liked) {
  await updateDoc(subDoc(post.authorId, 'posts', post.id), {
    likes: liked ? arrayRemove(me.id) : arrayUnion(me.id), lastLikeBy: me.id,
  })
  if (!liked) notify(post.authorId, me.id, 'like', post)
  tellCounts(post.authorId, post.id)
}

// ---------- Commentaires ----------

export const commentsQuery = (post) =>
  query(collection(subDoc(post.authorId, 'posts', post.id), 'comments'), orderBy('createdAt', 'asc'))
export const postRefOf = (cid, pid) => subDoc(cid, 'posts', pid)
export async function getPost(cid, pid) {
  const snap = await getRecentDoc(postRefOf(cid, pid))
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

export async function addComment(post, me, text, replyTo, characters) {
  const postRef = subDoc(post.authorId, 'posts', post.id)
  const ref = doc(collection(postRef, 'comments'))
  const batch = writeBatch(db)
  batch.set(ref, {
    authorId: me.id, text: text.trim(), parentId: replyTo ? replyTo.parentId || replyTo.id : null,
    likes: [], createdAt: serverTimestamp(),
  })
  batch.update(postRef, { commentCount: increment(1), lastCommentId: ref.id })
  await batch.commit()
  const told = [replyTo?.authorId, post.authorId].filter(Boolean)
  if (replyTo) notify(replyTo.authorId, me.id, 'reply', post)
  if (replyTo?.authorId !== post.authorId) notify(post.authorId, me.id, 'comment', post)
  notifyMentions('commentMention', text, me, characters, post.authorId, post.id, told)
  tellComment(post.authorId, post.id, ref.id)
  tellCounts(post.authorId, post.id)
}

export async function deleteComment(post, comment) {
  const postRef = subDoc(post.authorId, 'posts', post.id)
  const batch = writeBatch(db)
  batch.delete(doc(postRef, 'comments', comment.id))
  batch.update(postRef, { commentCount: increment(-1), lastCommentId: comment.id })
  await batch.commit()
  tellComment(post.authorId, post.id, comment.id)
  tellCounts(post.authorId, post.id)
}

export const toggleCommentLike = (post, comment, me, liked) =>
  updateDoc(doc(subDoc(post.authorId, 'posts', post.id), 'comments', comment.id), {
    likes: liked ? arrayRemove(me.id) : arrayUnion(me.id), lastLikeBy: me.id,
  })

// ---------- Stories ----------

// `design` : { place, background, layers, post }, voir story-design.js. `post` :
// publication partagée ; seul son identifiant est gardé.
export async function createStory(me, photo, design, characters) {
  const photoId = await uploadBlob(await composeStory(photo, design), me.username)
  const ref = doc(sub(me.id, 'stories'))
  const expiresAt = Timestamp.fromMillis(Date.now() + STORY_LIFE)
  const card = design.post && { cid: design.post.authorId, pid: design.post.id, ...design.place }
  const batch = writeBatch(db)
  batch.set(subDoc(me.id, 'storyMedia', ref.id), {
    photoId, text: '', design: writeDesign(design.layers, card), open: false, expiresAt,
  })
  batch.set(ref, {
    authorId: me.id, visibility: me.private ? 'private' : 'public',
    highlight: '', createdAt: serverTimestamp(), expiresAt,
  })
  await batch.commit()
  forget()
  const author = design.post?.authorId
  if (author) notify(author, me.id, 'storyShare', design.post, ref.id)
  notifyMentions('storyMention', design.layers.map((l) => l.text).join('\n'), me, characters, me.id, null, [author])
  tellStory(me.id, ref.id)
}

export async function setHighlight(story, title) {
  const batch = writeBatch(db)
  batch.update(subDoc(story.authorId, 'stories', story.id), { highlight: title.trim() })
  batch.update(subDoc(story.authorId, 'storyMedia', story.id), { open: Boolean(title.trim()) })
  await batch.commit()
  forget()
}

export async function deleteStory(story) {
  const likes = await getDocs(storyLikesQuery(story))
  const batch = writeBatch(db)
  likes.docs.forEach((d) => batch.delete(d.ref))
  batch.delete(subDoc(story.authorId, 'storyMedia', story.id))
  batch.delete(subDoc(story.authorId, 'storyViews', story.id))
  batch.delete(subDoc(story.authorId, 'stories', story.id))
  await batch.commit()
  forget()
  tellStory(story.authorId, story.id)
}

const byDate = (a, b) => (a.createdAt?.toMillis() ?? Infinity) - (b.createdAt?.toMillis() ?? Infinity)

// Heure arrondie : la même requête, relancée peu après, ne repaie que les nouveautés.
const HOUR = 60 * 60 * 1000
const alive = () => where('expiresAt', '>', Timestamp.fromMillis(Math.floor(Date.now() / HOUR) * HOUR))
const isAlive = (story) => story.expiresAt.toMillis() > Date.now()

// Stories en cours : comptes publics, plus comptes privés visibles par le perso.
export async function getLiveStories(privateIds) {
  const all = (visibility) => getRecent(query(collectionGroup(db, 'stories'), where('visibility', '==', visibility), alive()))
  const results = await Promise.allSettled([all('public'), ...(privateIds.length ? [all('private')] : [])])
  results.filter((r) => r.status === 'rejected').forEach((r) => console.error(r.reason))
  const groups = new Map()
  results.flatMap((r) => (r.status === 'fulfilled' ? rows(r.value) : []))
    .filter((s) => isAlive(s) && (s.visibility === 'public' || privateIds.includes(s.authorId))).sort(byDate)
    .forEach((story) => groups.set(story.authorId, [...(groups.get(story.authorId) ?? []), story]))
  return groups
}

export const getLiveStoriesOf = async (cid) => rows(await getRecent(query(sub(cid, 'stories'), alive()))).filter(isAlive).sort(byDate)

// Un document par story : une écriture par perso qui la voit, une lecture pour la liste.
export const addView = (story, me) =>
  setDoc(subDoc(story.authorId, 'storyViews', story.id), { viewers: arrayUnion(me.id), last: me.id }, { merge: true })

// Identifiants des persos, du plus récent au plus ancien.
export async function getViewers(story) {
  const snap = await getDoc(subDoc(story.authorId, 'storyViews', story.id))
  return snap.exists() ? [...snap.data().viewers].reverse() : []
}

const storyLikesQuery = (story) => query(sub(story.authorId, 'storyLikes'), where('story', '==', story.id))
const storyLikeRef = (story, me) => subDoc(story.authorId, 'storyLikes', `${story.id}_${me.id}`)

export const getStoryLikers = async (story) => (await getDocs(storyLikesQuery(story))).docs.map((d) => d.data().from)
export const hasLikedStory = async (story, me) => (await getOnce(storyLikeRef(story, me))).exists()

export async function toggleStoryLike(story, me, liked) {
  if (liked) return deleteDoc(storyLikeRef(story, me))
  await setDoc(storyLikeRef(story, me), { story: story.id, from: me.id, createdAt: serverTimestamp() })
  notify(story.authorId, me.id, 'storyLike', null, story.id)
}

// Une story encore visible (en cours ou à la une), sinon null.
export async function getStory(cid, id) {
  const snap = await getDoc(subDoc(cid, 'stories', id)).catch(() => null)
  if (!snap?.exists()) return null
  const story = { id: snap.id, ...snap.data() }
  return story.highlight || story.expiresAt.toMillis() > Date.now() ? story : null
}

export async function getHighlights(cid) {
  const stories = rows(await getRecent(query(sub(cid, 'stories'), where('highlight', '>', '')))).sort(byDate)
  return Map.groupBy ? Map.groupBy(stories, (s) => s.highlight) : stories.reduce(
    (map, s) => map.set(s.highlight, [...(map.get(s.highlight) || []), s]), new Map())
}

export const getArchive = async (cid) => rows(await getRecent(query(sub(cid, 'stories'), orderBy('createdAt', 'desc'))))

// ---------- Fils ----------

const allPosts = () => collectionGroup(db, 'posts')
const isPublic = where('visibility', '==', 'public')
const newest = orderBy('createdAt', 'desc')

export const publicSource = () => query(allPosts(), isPublic, newest)
export const profileSource = (cid) => query(sub(cid, 'posts'), newest)
export function followedSources(ids, visibility) {
  const sources = []
  for (let i = 0; i < ids.length; i += 30) {
    sources.push(query(allPosts(), where('visibility', '==', visibility), where('authorId', 'in', ids.slice(i, i + 30)), newest))
  }
  return sources
}

// Fusionne plusieurs sources triées par date et les sert page par page.
export function createFeed(sources, pageSize = 8) {
  const streams = sources.map((source) => ({ source, buffer: [], last: null, done: false }))
  const step = streams.length > 1 ? 5 : pageSize

  async function fill(stream) {
    if (stream.buffer.length || stream.done) return
    const parts = [stream.source, ...(stream.last ? [startAfter(stream.last)] : []), limit(step)]
    let snap
    try {
      snap = await getRecent(query(...parts))
    } catch (error) {
      // Compte devenu privé entre-temps : on l'ignore sans bloquer tout le fil.
      if (streams.length === 1 || error.code !== 'permission-denied') throw error
      stream.done = true
      return
    }
    stream.last = snap.docs.at(-1) ?? stream.last
    stream.done = snap.size < step
    stream.buffer = rows(snap)
  }

  let running = null
  async function read() {
    const page = []
    while (page.length < pageSize) {
      await Promise.all(streams.map(fill))
      const ready = streams.filter((s) => s.buffer.length)
      if (!ready.length) return { page, done: true }
      const date = (s) => s.buffer[0].createdAt?.toMillis() ?? Infinity
      page.push(ready.reduce((best, s) => (date(s) > date(best) ? s : best)).buffer.shift())
    }
    return { page, done: false }
  }

  // Un appel pendant un chargement ne renvoie rien de plus (null).
  return async function next() {
    if (running) return null
    running = read()
    try {
      return await running
    } finally {
      running = null
    }
  }
}

// ---------- Notifications ----------

// Un identifiant fixe pour « j'aime » et abonnements évite les doublons.
function notify(to, from, type, post = null, storyId = null) {
  if (!to || to === from) return
  const data = {
    type, from, postAuthor: post?.authorId ?? null, postId: post?.id ?? null,
    read: false, createdAt: serverTimestamp(), ...(storyId && { storyId }),
  }
  const once = {
    like: `like_${from}_${post?.id}`, storyLike: `storyLike_${from}_${storyId}`, follow: `follow_${from}`, accept: `accept_${from}`,
  }[type]
  const write = once ? setDoc(subDoc(to, 'notifications', once), data) : addDoc(sub(to, 'notifications'), data)
  write.catch(() => {}) // déjà envoyée, ou destinataire supprimé : sans gravité
}

// `skip` : personnes déjà prévenues autrement (auteur de la publication, réponse).
function notifyMentions(type, text, me, characters, authorId, postId, skip = []) {
  const names = new Set([...text.matchAll(MENTION)].map((m) => fold(m[1])))
  characters.filter((c) => names.has(fold(c.username)) && !skip.includes(c.id)).slice(0, 10)
    .forEach((c) => notify(c.id, me.id, type, { authorId, id: postId }))
}

export const notificationsQuery = (cid) => query(sub(cid, 'notifications'), newest, limit(50))
export const requestsQuery = (cid) => query(sub(cid, 'followers'), where('status', '==', 'pending'))
export const followingQuery = (cid) => sub(cid, 'following')
export const blockedQuery = (cid) => sub(cid, 'blocked')
export const blockedByQuery = (cid) => sub(cid, 'blockedBy')

export const markRead = (cid, list) => {
  unread.delete(cid)
  return inBatches(list.filter((n) => !n.read), (batch, n) => batch.update(subDoc(cid, 'notifications', n.id), { read: true }))
}

// Gardé 15 minutes : la liste des persos le demande pour chacun à chaque ouverture.
const unread = new Map()
export async function countUnread(cid) {
  const live = latest(`unread/${cid}`) // perso incarné récemment : déjà connu, en direct
  if (live) return live.size
  const known = unread.get(cid)
  if (known && isFresh(known, 3 * FRESH)) return known.count
  const { count } = (await getCountFromServer(query(sub(cid, 'notifications'), where('read', '==', false)))).data()
  unread.set(cid, { at: Date.now(), count })
  return count
}
