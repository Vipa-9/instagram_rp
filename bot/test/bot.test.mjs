// Lancé par « npm test » dans l'émulateur Firebase, avec un faux Discord et un
// faux Cloudinary : rien ne touche aux vrais services.
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { after, before, beforeEach, test } from 'node:test'
import { Timestamp } from 'firebase-admin/firestore'
import { SignJWT, UnsecuredJWT } from 'jose'
import sharp from 'sharp'
import { fold } from '../lib/username.js'

const GUILD = 'g1'
const messages = new Map()
const where = new Map() // message -> salon ou fil
const threads = new Set()
let noThreads = false
const calls = []
const uploads = []
let answers = []
let early404 = 0
let nextId = 1
let direct = [] // messages privés
let notices = [] // annonces de panne dans le salon
let noNotices = false
let noHistory = false

const server = createServer(async (req, res) => {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks)
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(body ? JSON.stringify(body) : undefined) }
  const { method, url } = req
  if (url.startsWith('/cdn/')) return res.end(url.includes('casse') ? 'pas une image' : photo)
  if (url.startsWith('/v1_1/')) { uploads.push(raw); return send(200, { public_id: `photo${String(uploads.length).padStart(8, '0')}` }) }
  calls.push(`${method} ${url}`)
  const body = raw.length ? JSON.parse(raw) : null
  if (url.startsWith('/webhooks/')) {
    if (early404-- > 0) return send(404, { code: 10015 })
    answers.push(body.content)
    return send(200, {})
  }
  if (url.endsWith('/threads')) {
    const source = url.split('/').at(-2)
    if (noThreads) return send(403, { code: 50013 })
    if (threads.has(source)) return send(400, { code: 160004 })
    threads.add(source)
    return send(201, { id: source })
  }
  if (url === '/users/@me/channels') return body.recipient_id === 'admin' ? send(200, { id: 'dm' }) : send(403, { code: 50007 })
  if (url.startsWith('/channels/dm/messages') || (url.startsWith('/channels/c1/messages') && (method === 'GET' || body?.nonce))) {
    const list = url.includes('/dm/') ? direct : notices
    if (list === notices && noNotices) return send(403, { code: 50001 })
    if (method === 'GET') return send(200, list === direct ? direct : noHistory ? [] : [...notices, { content: 'une publication', timestamp: new Date().toISOString() }])
    // Comme Discord : le `nonce` vaut pour tous les salons du bot.
    if (![...direct, ...notices].some((m) => m.nonce === body.nonce)) list.unshift({ ...body, timestamp: new Date().toISOString() })
    return send(200, {})
  }
  const place = url.split('/')[2]
  if (/^\/channels\/\w+$/.test(url)) {
    if (!threads.has(place)) return send(404, { code: 10003 })
    if (method === 'DELETE') { threads.delete(place); for (const [m, c] of where) if (c === place) messages.delete(m) }
    return send(200, {})
  }
  if (place !== 'c1' && !threads.has(place)) return send(404, { code: 10003 })
  const id = /messages\/(\w+)$/.exec(url)?.[1]
  if (method === 'POST') { const mid = `m${nextId++}`; messages.set(mid, body); where.set(mid, place); return send(200, { id: mid }) }
  if (!messages.has(id)) return send(404, { code: 10008 })
  if (method === 'DELETE') { messages.delete(id); return send(204) }
  messages.set(id, body)
  send(200, { id })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const fake = `http://127.0.0.1:${server.address().port}`

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
Object.assign(process.env, {
  DISCORD_API_BASE: fake, CLOUDINARY_API_BASE: fake, DISCORD_CDN_BASE: `${fake}/cdn`, BOT_URL: 'https://bot.test',
  DISCORD_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
  DISCORD_BOT_TOKEN: 'faux', DISCORD_GUILD_ID: GUILD, DISCORD_CHANNEL_ID: 'c1',
})
const photo = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#369' } }).jpeg().toBuffer()
const { db } = await import('../lib/firebase.js')
const discord = await import('../api/discord.js')
const site = await import('../api/site.js')
const avatar = await import('../api/avatar.js')
const { syncCharacter, syncLink, syncPost, syncStory } = await import('../lib/channel.js')
const { addComment } = await import('../lib/insta.js')
const { verifyToken } = await import('../lib/token.js')

const wait = async (what, check) => {
  for (let i = 0; i < 100; i++) {
    const value = await check()
    if (value) return value
    await new Promise((done) => setTimeout(done, 50))
  }
  assert.fail(`rien reçu : ${what}`)
}

function post(interaction, { forged = false } = {}) {
  const body = JSON.stringify({ application_id: 'app', token: 'jeton', guild_id: GUILD, ...interaction })
  const time = '1700000000'
  return discord.POST(new Request('https://bot.test/api/discord', {
    method: 'POST', body: forged ? body.replace('app', 'pap') : body,
    headers: { 'x-signature-timestamp': time, 'x-signature-ed25519': sign(null, Buffer.from(time + body), privateKey).toString('hex') },
  }))
}
const member = (id, permissions = '0') => ({ user: { id }, roles: [], permissions })
async function command(user, name, options = {}, { sub, permissions, attachments } = {}) {
  answers = []
  const list = Object.entries(options).map(([key, value]) => ({ name: key, value }))
  await post({ type: 2, member: member(user, permissions), data: { name, options: sub ? [{ name: sub, options: list }] : list, resolved: { attachments } } })
  return wait(`/${name}`, () => answers[0])
}
const click = (user, id) => post({ type: 3, member: member(user), data: { custom_id: id } })

const cid = (name) => `${name.replace(/\W|_/g, '')}0000000000000000`.slice(0, 20)
async function addCharacter(username, uid, extra = {}) {
  const id = cid(username)
  await db.doc(`characters/${id}`).set({ username, displayName: username, bio: '', avatar: '', private: false, verified: false, ...extra })
  await db.doc(`usernames/${fold(username)}`).set({ cid: id })
  await db.doc(`owners/${id}`).set({ uid })
  return id
}
const photos = { 1: { url: 'https://cdn.discordapp.com/a.jpg', size: 10 }, 2: { url: 'https://cdn.discordapp.com/b.jpg', size: 10 } }
async function publish(user, legende = 'Salut') {
  const answer = await command(user, 'post', { photo: '1', legende }, { attachments: photos })
  const [, c, p] = /#\/p\/(\w+)\/(\w+)/.exec(answer) ?? assert.fail(answer)
  return { c, p, ref: db.doc(`characters/${c}/posts/${p}`), answer }
}
const shown = () => JSON.stringify([...messages.values()])

// Connexions Firebase de l'émulateur, pour appeler le bot comme le fait le site.
const tokens = {}
async function login(name) {
  const response = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${name}@test.local`, password: 'secret1', returnSecureToken: true }),
  })
  const { idToken, localId } = await response.json()
  tokens[name] = idToken
  return localId
}
const fromSite = (name, body) => site.POST(new Request('https://bot.test/api/site', {
  method: 'POST', body: JSON.stringify(body),
  headers: { Authorization: `Bearer ${tokens[name]}`, Origin: 'https://vipa-9.github.io' },
}))

let ana, bob, uidAna, uidBob
before(async () => {
  uidAna = await login('ana')
  uidBob = await login('bob')
  await login('intrus')
})
beforeEach(async () => {
  for (const name of await db.listCollections()) await db.recursiveDelete(name)
  messages.clear(); where.clear(); threads.clear(); noThreads = false; calls.length = 0; uploads.length = 0; answers = []; early404 = 0
  ana = await addCharacter('ana_b', uidAna)
  bob = await addCharacter('bob', uidBob)
  await db.doc(`players/${uidAna}`).set({ login: 'ana', admin: false, active: ana, discordId: 'dA' })
  await db.doc(`players/${uidBob}`).set({ login: 'bob', admin: false, active: bob, discordId: 'dB' })
})
after(() => server.close())

test('signature, ping et serveur étranger', async () => {
  assert.equal((await post({ type: 1 }, { forged: true })).status, 401)
  assert.deepEqual(await (await post({ type: 1 })).json(), { type: 1 })
  const other = await (await post({ type: 2, guild_id: 'autre', member: member('dA', '8'), data: { name: 'mod' } })).json()
  assert.match(other.data.content, /serveur du RP/)
})

test('/post écrit la même chose que le site et publie dans le salon', async () => {
  const answer = await command('dA', 'post', { photo: '1', photo3: '2', legende: 'Coucou @bob [clic](https://x.fr)' }, { attachments: photos })
  const pid = answer.split('/').at(-1)
  const data = (await db.doc(`characters/${ana}/posts/${pid}`).get()).data()
  assert.deepEqual(Object.keys(data).sort(), ['authorId', 'caption', 'commentCount', 'createdAt', 'likes', 'photos', 'ratio', 'thumb', 'visibility'])
  assert.equal(data.photos.length, 2)
  assert.equal(data.ratio, 1.5)
  assert.equal(data.visibility, 'public')
  assert.match(data.thumb, /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/)
  assert.ok(data.thumb.length <= 60000)
  assert.ok(uploads.every((u) => u.length < 210_000))
  assert.equal(messages.size, 1)
  assert.match(shown(), /ana\\\\_b/)
  assert.doesNotMatch(shown(), /[^\\]\]\(https:\/\/x\.fr/)
  const told = (await db.collection(`characters/${bob}/notifications`).get()).docs[0].data()
  assert.equal(told.type, 'mention')
})

test('photo illisible : rien n\'est publié', async () => {
  const answer = await command('dA', 'post', { photo: '1' }, { attachments: { 1: { url: 'https://cdn.discordapp.com/casse.jpg', size: 9 } } })
  assert.match(answer, /illisible/)
  assert.match(await command('dA', 'post', { photo: '1' }, { attachments: { 1: { url: 'http://169.254.169.254/x', size: 9 } } }), /illisible/)
  assert.equal(uploads.length + messages.size, 0)
})

test('j\'aime : ajoute, retire, met le compteur à jour et prévient', async () => {
  const { c, p, ref } = await publish('dA')
  await click('dB', `like:${c}:${p}`)
  await wait('compteur', () => shown().includes('"label":"1"'))
  assert.deepEqual((await ref.get()).data().likes, [bob])
  assert.ok((await db.doc(`characters/${ana}/notifications/like_${bob}_${p}`).get()).exists)
  await click('dB', `like:${c}:${p}`)
  await wait('retrait', async () => !(await ref.get()).data().likes.length)
})

test('commentaire : fenêtre, puis affichage dans le salon', async () => {
  const { c, p, ref } = await publish('dA')
  assert.equal((await (await click('dB', `comment:${c}:${p}`)).json()).type, 9)
  answers = []
  early404 = 1 // Discord répond d'abord 404
  await post({ type: 5, member: member('dB'), data: { custom_id: `comment:${c}:${p}`, components: [{ component: { value: 'Trop bien' } }] } })
  assert.match(await wait('réponse', () => answers[0]), /Commentaire publié/)
  assert.equal((await ref.get()).data().commentCount, 1)
  assert.match(shown(), /Trop bien/)
})

test('commentaire du site : dans le fil, une seule fois, puis retiré', async () => {
  const { c, p, ref } = await publish('dA')
  const comment = ref.collection('comments').doc()
  await comment.set({ authorId: bob, text: 'Depuis le site', parentId: null, likes: [], createdAt: new Date() })
  const body = { action: 'commentaire', cid: c, pid: p, id: comment.id }
  await Promise.all([1, 2].map(() => fromSite('bob', body)))
  await wait('message', () => messages.size === 2)
  await new Promise((done) => setTimeout(done, 400))
  assert.equal(messages.size, 2)
  const [first, second] = [...messages.keys()]
  assert.equal(where.get(second), first) // un fil porte l'identifiant de son message
  assert.equal(messages.get(second).message_reference, undefined)

  // Répondre depuis Discord : rangé sous le commentaire, et prévenu.
  const button = `reply:${c}:${p}:${comment.id}`
  assert.equal((await (await click('dA', button)).json()).type, 9)
  answers = []
  await post({ type: 5, member: member('dA'), data: { custom_id: button, components: [{ component: { value: 'Merci' } }] } })
  assert.match(await wait('réponse', () => answers[0]), /publié/)
  assert.equal([...messages.values()].at(-1).message_reference.message_id, second)
  const reply = (await ref.collection('comments').where('text', '==', 'Merci').get()).docs[0].data()
  assert.equal(reply.parentId, comment.id)
  assert.equal((await db.collection(`characters/${bob}/notifications`).where('type', '==', 'reply').get()).size, 1)

  await comment.delete()
  await fromSite('bob', body)
  await wait('retrait', () => messages.size === 2 && !shown().includes('Depuis le site'))
  // Le compte devient privé : la publication et les commentaires partent.
  await db.doc(`characters/${ana}`).update({ private: true })
  await fromSite('ana', { action: 'perso', cid: ana })
  await wait('salon vide', () => messages.size === 0 && threads.size === 0)
})

test('commentaires simultanés : un seul fil ; sans droits, dans le salon', async () => {
  const { c, p, ref } = await publish('dA')
  const [first] = messages.keys()
  const add = async (text) => {
    const comment = ref.collection('comments').doc()
    await comment.set({ authorId: bob, text, parentId: null, likes: [], createdAt: new Date() })
    await fromSite('bob', { action: 'commentaire', cid: c, pid: p, id: comment.id })
  }
  await Promise.all(['un', 'deux', 'trois'].map(add))
  await wait('commentaires', () => messages.size === 4)
  assert.equal(threads.size, 1)
  assert.equal([...where.values()].filter((place) => place === first).length, 3)
  threads.clear() // fil supprimé par un modérateur
  await add('quatre')
  await wait('repli', () => messages.size === 5)
  assert.equal([...where.values()].at(-1), 'c1')

  noThreads = true
  const other = await publish('dA')
  const comment = other.ref.collection('comments').doc()
  await comment.set({ authorId: bob, text: 'cinq', parentId: null, likes: [], createdAt: new Date() })
  await fromSite('bob', { action: 'commentaire', cid: other.c, pid: other.p, id: comment.id })
  await wait('salon', () => shown().includes('cinq'))
  assert.equal([...where.values()].at(-1), 'c1')
  assert.ok([...messages.values()].at(-1).message_reference)
})

test('commentaire : ancienne publication acceptée, compte privé jamais', async () => {
  const add = async (cid, visibility) => {
    const ref = db.collection(`characters/${cid}/posts`).doc()
    await ref.set({ authorId: cid, caption: '', photos: ['photo00000001'], thumb: '', ratio: 1, visibility, likes: [], commentCount: 1, createdAt: new Date(0) })
    const comment = ref.collection('comments').doc()
    await comment.set({ authorId: bob, text: visibility, parentId: null, likes: [], createdAt: new Date() })
    await fromSite('bob', { action: 'commentaire', cid, pid: ref.id, id: comment.id })
  }
  const secret = await addCharacter('secret', uidAna, { private: true })
  await add(secret, 'private')
  await add(ana, 'public')
  await wait('message', () => messages.size)
  await new Promise((done) => setTimeout(done, 400))
  assert.equal(messages.size, 1)
  assert.match(shown(), /public/)
})

test('story : envoyée avec ses textes, gardée après 48 h ou en privé, retirée si supprimée', async () => {
  const add = async (owner, { visibility = 'public', texte = 'Coucou' } = {}) => {
    const ref = db.collection(`characters/${owner}/stories`).doc()
    const expiresAt = new Date(Date.now() + 86_400_000)
    const design = JSON.stringify([{ text: 'en bas', y: 0.9 }, { text: texte, y: 0.1 }])
    await db.doc(`characters/${owner}/storyMedia/${ref.id}`).set({ photoId: 'photo00000009', text: '', design, open: false, expiresAt })
    await ref.set({ authorId: owner, visibility, highlight: '', createdAt: new Date(), expiresAt })
    await fromSite('ana', { action: 'story', cid: owner, id: ref.id })
    return ref
  }
  const secret = await addCharacter('secret', uidAna, { private: true })
  await add(secret, { visibility: 'private', texte: 'Interdit' })
  const first = await add(ana)
  await wait('story', () => messages.size)
  await new Promise((done) => setTimeout(done, 400))
  assert.equal(messages.size, 1)
  assert.match(shown(), /Coucou\\nen bas/)
  assert.match(shown(), /photo00000009/)

  await first.delete()
  await fromSite('ana', { action: 'story', cid: ana, id: first.id })
  await wait('suppression', () => messages.size === 0)

  const second = await add(ana)
  await wait('story', () => messages.size)
  const past = { expiresAt: new Date(Date.now() - 1000) }
  await second.update(past)
  await db.doc(`characters/${ana}/storyMedia/${second.id}`).update(past)
  await syncStory(ana, second.id)
  await syncCharacter(ana)
  assert.equal(messages.size, 1)
  assert.match(shown(), /Story du <t:\d+:f>/)

  await db.doc(`characters/${ana}`).update({ private: true })
  await second.update({ visibility: 'private' })
  await syncCharacter(ana)
  await syncStory(ana, second.id)
  assert.equal(messages.size, 1)
  await db.doc(`characters/${ana}`).delete()
  await syncCharacter(ana)
  assert.equal(messages.size, 0)
})

test('compte privé : rien dans le salon, et abonnement exigé', async () => {
  await db.doc(`characters/${ana}`).update({ private: true })
  const { c, p, ref, answer } = await publish('dA')
  assert.match(answer, /privé/)
  assert.equal((await ref.get()).data().visibility, 'private')
  assert.equal(messages.size, 0)
  answers = []
  await click('dB', `like:${c}:${p}`)
  assert.match(await wait('refus', () => answers[0]), /privé/)
  await db.doc(`characters/${ana}/followers/${bob}`).set({ status: 'pending' })
  answers = []
  await click('dB', `like:${c}:${p}`)
  assert.match(await wait('refus', () => answers[0]), /privé/)
  await db.doc(`characters/${ana}/followers/${bob}`).set({ status: 'accepted' })
  await click('dB', `like:${c}:${p}`)
  await wait('j\'aime', async () => (await ref.get()).data().likes.length === 1)
  await fromSite('ana', { action: 'nouveau', cid: c, pid: p })
  await new Promise((done) => setTimeout(done, 400))
  assert.equal(messages.size, 0)
})

test('devenir privé retire les messages du salon', async () => {
  await publish('dA'); await publish('dA'); await publish('dB')
  assert.equal(messages.size, 3)
  await db.doc(`characters/${ana}`).update({ private: true })
  assert.equal((await fromSite('ana', { action: 'perso', cid: ana })).status, 202)
  await wait('retrait', () => messages.size === 1)
})

test('le site publie une seule fois, puis supprime', async () => {
  const ref = db.collection(`characters/${ana}/posts`).doc()
  await ref.set({ authorId: ana, caption: 'Du site', photos: ['photo00000001'], thumb: '', ratio: 1, visibility: 'public', likes: [], commentCount: 0, createdAt: new Date() })
  const body = { cid: ana, pid: ref.id }
  assert.equal((await fromSite('intrus', { action: 'nouveau', ...body })).status, 401)
  await Promise.all([1, 2, 3].map(() => fromSite('ana', { action: 'nouveau', ...body })))
  await wait('message', () => messages.size)
  await new Promise((done) => setTimeout(done, 400))
  assert.equal(calls.filter((c) => c.startsWith('POST')).length, 1)
  await ref.delete()
  await fromSite('ana', { action: 'post', ...body })
  await wait('suppression', () => messages.size === 0)
})

test('connexion du site : seule une vraie signature du bon projet passe', async () => {
  const google = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const make = ({ project = 'rp', key = google.privateKey, exp = '1h', sub = 'joueur' } = {}) => new SignJWT({})
    .setProtectedHeader({ alg: 'RS256' }).setSubject(sub).setIssuedAt().setExpirationTime(exp)
    .setAudience(project).setIssuer(`https://securetoken.google.com/${project}`).sign(key)
  const check = async (token) => verifyToken(await token, 'rp', google.publicKey)
  assert.equal(await check(make()), 'joueur')
  await assert.rejects(check(make({ project: 'autre' })))
  await assert.rejects(check(make({ key: other.privateKey })))
  await assert.rejects(check(make({ exp: '-1h' })))
  await assert.rejects(check(make({ sub: '' })))
  await assert.rejects(check(new UnsecuredJWT({ sub: 'joueur' }).setAudience('rp').encode()))
})

test('liaison par code, une seule fois, un seul joueur', async () => {
  const response = await fromSite('bob', { action: 'code' })
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://vipa-9.github.io')
  const { code } = await response.json()
  assert.match(await command('dA', 'lier', { code: code.toLowerCase() }), /bob/)
  assert.equal((await db.doc(`players/${uidBob}`).get()).data().discordId, 'dA')
  assert.equal((await db.doc(`players/${uidAna}`).get()).data().discordId, undefined)
  assert.match(await command('dZ', 'lier', { code }), /invalide/)
  assert.match(await command('dZ', 'post', { photo: '1' }), /pas lié/)
  await fromSite('bob', { action: 'delier' })
  assert.match(await command('dA', 'perso'), /pas lié/)
})

test('/perso : seulement les siens, sauf admin', async () => {
  await addCharacter('ana_c', uidAna)
  assert.match(await command('dA', 'perso', { actif: '@bob' }), /pas à toi/)
  assert.match(await command('dA', 'perso', { actif: '@Ana_c' }), /@ana_c/)
  assert.match(await command('dA', 'perso'), /@ana_c \(actif\)/)
  await db.doc(`players/${uidAna}`).update({ admin: true })
  assert.match(await command('dA', 'perso', { actif: 'bob' }), /@bob/)
  // Perso donné à un autre joueur entre-temps : on ne peut plus le jouer.
  await db.doc(`players/${uidAna}`).update({ admin: false })
  assert.match(await command('dA', 'post', { photo: '1' }), /Choisis d'abord/)
})

test('/mod réservé au staff', async () => {
  const { c, p, ref } = await publish('dA')
  const lien = `https://vipa-9.github.io/instagram_rp/#/p/${c}/${p}`
  assert.match(await command('dB', 'mod', { lien }, { sub: 'supprimer' }), /Réservé/)
  assert.match(await command('dX', 'mod', { perso: 'ana_b' }, { sub: 'quiest', permissions: '32' }), /<@dA>/)
  assert.match(await command('dX', 'mod', { perso: 'ana_b' }, { sub: 'verifier', permissions: '8' }), /maintenant/)
  assert.match(shown(), /☑️/)
  assert.match(await command('dX', 'mod', { lien }, { sub: 'supprimer', permissions: '8' }), /supprimée/)
  assert.equal((await ref.get()).exists, false)
  assert.equal(messages.size, 0)
})

test('légende très longue : le message tient dans la limite Discord', async () => {
  await publish('dA', '*'.repeat(2200))
  const texts = []
  JSON.stringify([...messages.values()], (key, value) => { if (value?.type === 10) texts.push(value.content); return value })
  assert.ok(texts.join('').length < 4000)
})

test('avatar servi en image', async () => {
  await db.doc(`characters/${ana}`).update({ avatar: `data:image/png;base64,${Buffer.from('abc').toString('base64')}` })
  const response = await avatar.GET(new Request(`https://bot.test/api/avatar?perso=${ana}`))
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.equal(await response.text(), 'abc')
  assert.equal((await avatar.GET(new Request(`https://bot.test/api/avatar?perso=${bob}`))).status, 404)
  await publish('dA')
  assert.match(shown(), /bot\.test\/api\/avatar\?perso=/)
})

test('pseudos avec majuscules et accents : commandes, mentions, liens, dossier des photos', async () => {
  const [ours, theirs] = await Promise.all(['../lib/username.js', '../../src/username.js'].map((f) => readFile(new URL(f, import.meta.url), 'utf8')))
  assert.ok(ours.endsWith(theirs), 'bot/lib/username.js doit rester la copie de src/username.js')

  const elise = await addCharacter('Élise.Müller', uidAna)
  const zo = await addCharacter('zo', uidBob)
  const zoe = await addCharacter('Zoé', uidBob)
  for (const typed of ['Élise.Müller', '@élise.müller', 'elise.muller', 'E\u0301LISE.MULLER']) {
    assert.match(await command('dA', 'perso', { actif: typed }), /@Élise\.Müller/, typed)
  }
  assert.match(await command('dA', 'perso', { actif: 'Жoé' }), /introuvable/)

  const { c, ref } = await publish('dA', 'Avec @Zoé.')
  assert.equal(c, elise)
  assert.ok(uploads[0].includes('instagram-rp/elise.muller'))
  assert.equal((await db.collection(`characters/${zoe}/notifications`).get()).size, 1)
  assert.equal((await db.collection(`characters/${zo}/notifications`).get()).size, 0)
  await wait('publication', () => messages.size)
  assert.ok(shown().includes('/#/u/%C3%89lise.M%C3%BCller'))
  assert.ok((await ref.get()).exists)
})

test('/mod supprimer désépingle la publication', async () => {
  const { c, p, answer } = await publish('dA')
  await db.doc(`characters/${c}`).update({ pinned: [p, 'autre'] })
  await command('dX', 'mod', { lien: answer }, { sub: 'supprimer', permissions: '8' })
  assert.deepEqual((await db.doc(`characters/${c}`).get()).data().pinned, ['autre'])
})

async function link(kind, from, to, data = {}) {
  await db.doc(`characters/${from}/${kind}/${to}`).set({ createdAt: Timestamp.now(), ...(kind === 'following' && { status: 'accepted' }), ...data })
}
const threadOf = (word) => [...messages].filter(([, m]) => JSON.stringify(m).includes(word)).map(([id]) => where.get(id))

test('abonnements et blocages : un seul fil dans le salon', async () => {
  await Promise.all([link('following', ana, bob), link('following', bob, ana)])
  await Promise.all([fromSite('ana', { action: 'abonnement', cid: ana, id: bob }), fromSite('bob', { action: 'abonnement', cid: bob, id: ana })])
  await wait('deux abonnements', () => threadOf('abonné(e)').length === 2)
  await link('blocked', bob, ana)
  await fromSite('bob', { action: 'blocage', cid: bob, id: ana })
  await wait('blocage', () => threadOf('** a bloqué **').length === 1)
  assert.equal(threads.size, 1)
  const [thread] = threads
  assert.equal(where.get(thread), 'c1')
  assert.deepEqual([...threadOf('abonné(e)'), ...threadOf('** a bloqué **')], [thread, thread, thread])
  assert.equal([...where.values()].filter((place) => place === 'c1').length, 1, 'un seul message dans le salon')

  // Même appel : rien de plus. Abonnement refait : la nouvelle annonce remplace l'ancienne.
  await syncLink('abonnement', ana, bob)
  const before = [...messages.keys()]
  await link('following', ana, bob, { createdAt: Timestamp.fromMillis(Date.now() + 5) })
  await syncLink('abonnement', ana, bob)
  assert.equal(threadOf('abonné(e)').length, 2)
  assert.notDeepEqual([...messages.keys()], before)

  // Fil supprimé à la main : rouvert.
  threads.clear()
  await link('blocked', ana, bob)
  await syncLink('blocage', ana, bob)
  assert.equal(threads.size, 1)
})

test('abonnement inventé, en attente ou ancien : rien ; sans droits sur les fils : rien dans le salon', async () => {
  await syncLink('abonnement', ana, bob)
  await link('following', ana, bob, { status: 'pending' })
  await syncLink('abonnement', ana, bob)
  await link('following', ana, bob, { createdAt: Timestamp.fromMillis(Date.now() - 2 * 3600_000) })
  await syncLink('abonnement', ana, bob)
  noThreads = true
  await link('following', ana, bob)
  await syncLink('abonnement', ana, bob)
  assert.equal(messages.size, 0)
  noThreads = false
  await syncLink('abonnement', ana, bob)
  assert.equal(threadOf('abonné(e)').length, 1)
})

test('blocage : ni j\'aime, ni commentaire, ni mention, dans les deux sens', async () => {
  const mine = await publish('dA')
  const theirs = await publish('dB')
  await link('blocked', ana, bob)
  await click('dB', `like:${mine.c}:${mine.p}`)
  await click('dA', `like:${theirs.c}:${theirs.p}`)
  await wait('refus', () => answers.filter((a) => /bloqué/.test(a)).length === 2)
  assert.deepEqual((await mine.ref.get()).data().likes, [])
  assert.deepEqual((await theirs.ref.get()).data().likes, [])
  await publish('dB', 'Avec @ana_b')
  assert.equal((await db.collection(`characters/${ana}/notifications`).get()).size, 0)

  // Chez une troisième personne, on ne répond pas à quelqu'un qui nous a bloqué.
  const third = await addCharacter('chloe', 'uidC')
  await db.doc(`characters/${third}/posts/publication00001`).set({ ...(await mine.ref.get()).data(), authorId: third })
  const comment = await addComment(third, 'publication00001', { id: ana, username: 'ana_b' }, 'Bonjour')
  await assert.rejects(addComment(third, 'publication00001', { id: bob, username: 'bob' }, 'Réponse', comment), /bloqué/)
  await addComment(third, 'publication00001', { id: bob, username: 'bob' }, 'Bravo')
})

test('déblocage : annoncé une fois, seulement après un blocage annoncé', async () => {
  const said = () => threadOf('** a débloqué **').length
  const unblock = () => db.doc(`characters/${ana}/blocked/${bob}`).delete()
  await syncLink('deblocage', ana, bob) // jamais bloqué
  await link('blocked', ana, bob)
  await syncLink('blocage', ana, bob)
  await syncLink('deblocage', ana, bob) // toujours bloqué
  assert.equal(said(), 0)

  await unblock()
  await fromSite('ana', { action: 'deblocage', cid: ana, id: bob })
  await wait('déblocage', () => said() === 1)
  assert.equal(threadOf('** a bloqué **').length, 1, 'l\'annonce du blocage reste')
  assert.deepEqual(threadOf('** a débloqué **'), [...threads])
  const before = [...messages.keys()]
  await syncLink('deblocage', ana, bob)
  assert.deepEqual([...messages.keys()], before)

  // Bloqué puis débloqué à nouveau : une annonce de chaque, dans l'ordre.
  await link('blocked', ana, bob, { createdAt: Timestamp.fromMillis(Date.now() + 5) })
  await syncLink('blocage', ana, bob)
  await unblock()
  await syncLink('deblocage', ana, bob)
  assert.deepEqual([...messages.values()].map((m) => /a (dé)?bloqué \*\*/.exec(JSON.stringify(m))?.[0]).filter(Boolean), ['a bloqué **', 'a débloqué **'])
})

test('déblocage : rien si le perso n\'existe plus', async () => {
  await link('blocked', ana, bob)
  await syncLink('blocage', ana, bob)
  await db.doc(`characters/${ana}/blocked/${bob}`).delete()
  await db.doc(`characters/${ana}`).delete()
  await syncLink('deblocage', ana, bob)
  assert.equal(threadOf('** a débloqué **').length, 0)
})

test('pseudo avec _ : pas de barre oblique inverse dans le lien', async () => {
  const { named } = await import('../lib/channel.js')
  for (const username of ['Angie_R', 'a_b_c', 'a__b', '_ana', 'ana_']) {
    assert.ok(named({ username }).startsWith(`**[${username}](`), username)
  }
  for (const username of ['_ana_', 'a_b_', 'a_b_.c', 'a__b__c']) {
    assert.equal(named({ username }), `**${username.replaceAll('_', '\\_')}**`)
  }
})

test('publication partagée en story : photo et lien, retirée avec la publication', async () => {
  const share = async (c, p) => {
    const ref = db.collection(`characters/${ana}/stories`).doc()
    const expiresAt = new Date(Date.now() + 86_400_000)
    const design = JSON.stringify([{ cid: c, pid: p, x: 0.5, y: 0.5, size: 0.7, angle: 0 }, { text: 'Trop beau', y: 0.1 }])
    await db.doc(`characters/${ana}/storyMedia/${ref.id}`).set({ photoId: 'fondflou00001', text: '', design, open: false, expiresAt })
    await ref.set({ authorId: ana, visibility: 'public', highlight: '', createdAt: new Date(), expiresAt })
    await syncStory(ana, ref.id)
  }
  const story = () => [...messages.values()].map((m) => JSON.stringify(m)).find((m) => m.includes('Trop beau'))
  const one = await publish('dB')
  await share(one.c, one.p)
  assert.match(story(), /a partagé en story la publication de \*\*\[bob\]/)
  assert.ok(story().includes((await one.ref.get()).data().photos[0]) && !story().includes('fondflou'))
  assert.ok(story().includes(`/#/p/${one.c}/${one.p}`))
  await one.ref.delete()
  await syncPost(one.c, one.p)
  assert.equal(story(), undefined)

  // Auteur passé en privé, puis publication supprimée, même si elle n'est pas dans le salon.
  const two = await publish('dB')
  await db.doc(`discordPosts/${two.c}_${two.p}`).delete()
  await share(two.c, two.p)
  assert.ok(story())
  await db.doc(`characters/${bob}`).update({ private: true })
  await syncCharacter(bob)
  await syncPost(two.c, two.p)
  assert.ok(story(), 'déjà annoncée : elle reste')
  const before = messages.size
  await share(two.c, two.p)
  assert.equal(messages.size, before, 'publication déjà privée : rien de nouveau')
  await two.ref.delete()
  await syncPost(two.c, two.p)
  assert.equal(story(), undefined)
})

test('story : j\'aime comme sur le site, sans compteur public', async () => {
  const id = 'story00000000000001'
  const expiresAt = new Date(Date.now() + 86_400_000)
  const media = db.doc(`characters/${ana}/storyMedia/${id}`)
  await media.set({ photoId: 'photo00000009', text: '', design: '[]', open: false, expiresAt })
  await db.doc(`characters/${ana}/stories/${id}`).set({ authorId: ana, visibility: 'public', highlight: '', createdAt: new Date(), expiresAt })
  await fromSite('ana', { action: 'story', cid: ana, id })
  await wait('story', () => messages.size)
  const button = `story:${ana}:${id}`
  assert.ok(shown().includes(`"custom_id":"${button}"`))
  const before = shown()
  const like = db.doc(`characters/${ana}/storyLikes/${id}_${bob}`)
  const press = async (user) => {
    answers = []
    await click(user, button)
    return wait('réponse', () => answers[0])
  }

  assert.match(await press('dB'), /aime cette story/)
  const { createdAt, ...data } = (await like.get()).data()
  assert.ok(createdAt)
  assert.deepEqual(data, { story: id, from: bob })
  const told = (await db.doc(`characters/${ana}/notifications/storyLike_${bob}_${id}`).get()).data()
  assert.equal(told.type, 'storyLike')
  assert.equal(told.storyId, id)
  assert.equal(shown(), before)
  assert.match(await press('dB'), /n'aime plus/)
  assert.equal((await like.get()).exists, false)

  assert.match(await press('dA'), /propre story/)
  await db.doc(`characters/${ana}/blocked/${bob}`).set({ createdAt: new Date() })
  assert.match(await press('dB'), /bloqué/)
  await db.doc(`characters/${ana}/blocked/${bob}`).delete()
  await db.doc(`characters/${ana}`).update({ private: true })
  assert.match(await press('dB'), /privé/)
  await db.doc(`characters/${ana}`).update({ private: false })
  await media.update({ expiresAt: new Date(Date.now() - 1000) })
  assert.match(await press('dB'), /plus disponible/)
  assert.equal((await db.collection(`characters/${ana}/storyLikes`).get()).size, 0)
})

test('quota épuisé : un message privé et une annonce par jour, quelle que soit l\'instance', async () => {
  const { pauseText, quotaDay } = await import('../lib/quota.js')
  const at = (time) => { const { start, end } = quotaDay(Date.parse(time)); return [start, end].map((t) => new Date(t).toISOString()) }
  assert.deepEqual(at('2026-12-28T16:35:00Z'), ['2026-12-28T08:00:00.000Z', '2026-12-29T08:00:00.000Z'])
  assert.deepEqual(at('2026-12-28T07:59:00Z'), ['2026-12-27T08:00:00.000Z', '2026-12-28T08:00:00.000Z'])
  assert.deepEqual(at('2027-03-14T18:00:00Z'), ['2027-03-14T08:00:00.000Z', '2027-03-15T07:00:00.000Z']) // heure d'été

  const pause = (time) => pauseText(quotaDay(Date.parse(time)).end)
  assert.equal(pause('2026-12-29T19:39:00Z'), ` jusqu'au mercredi 30 décembre à 09:00.**
On a atteint la limite gratuite du jour. Vos comptes et vos publications ne sont pas perdus.
D'ici là, évitez de publier, de mettre des stories ou de recharger le site : le bot n'annoncerait rien. Gardez vos posts prêts pour le retour du site !`)
  assert.match(pause('2026-12-30T02:00:00Z'), /au mercredi 30 décembre à 09:00/) // après minuit : le jour même
  assert.match(pause('2026-12-31T19:00:00Z'), /au vendredi 1er janvier à 09:00/)
  assert.match(pause('2027-03-20T19:00:00Z'), /au dimanche 21 mars à 08:00/) // heure d'été aux États-Unis seulement

  const error = Object.assign(new Error('Quota exceeded.'), { code: 8 })
  const logs = []
  const { error: log } = console
  console.error = (...args) => logs.push(args.join(' '))
  const down = () => { throw error }
  const instance = (n) => import(`../lib/quota.js?${n}`)
  try {
    process.env.DISCORD_ADMIN_ID = 'ferme'
    await (await instance('a')).warnQuota(error)
    assert.match(logs.at(-1), /alerte non envoyée.*50007/)
    assert.equal(direct.length, 0)
    assert.equal(notices.length, 1, 'message privé refusé : l\'annonce part quand même')

    notices = []
    noNotices = true
    process.env.DISCORD_ADMIN_ID = 'admin'
    const e = await instance('e')
    await e.warnQuota(error)
    assert.deepEqual([direct.length, notices.length], [1, 0], 'salon refusé : le message privé part quand même')
    noNotices = false
    noHistory = true
    await e.warnQuota(error)
    assert.equal(notices.length, 0, 'sans l\'historique du salon : pas d\'annonce en boucle')
    noHistory = false
    await e.warnQuota(error)
    assert.deepEqual([direct.length, notices.length], [1, 1], 'annonce réessayée à l\'erreur suivante')
    direct = []
    notices = []
    db.doc = down
    db.collection = down
    // Le site, un bouton Discord et le passage régulier, chacun de son côté.
    await assert.rejects(fromSite('ana', { action: 'story', cid: ana, id: 'story00000000000009' }), /Quota/)
    await wait('alerte', () => direct.length && notices.length)
    assert.match(notices[0].content, /^⚠️ \*\*Le site Instagram est en pause jusqu'au .+ à \d\d:\d\d\.\*\*\n/)
    assert.match(direct[0].content, /Quota Firebase épuisé.*Retour prévu : .*heure de Bruxelles/s)
    await Promise.all([1, 2, 3].map(async (n) => (await instance(n)).warnQuota(error)))
    direct[0].nonce = notices[0].nonce = null // quelques minutes plus tard, Discord a oublié le nonce
    await (await instance('b')).warnQuota(error)
    assert.deepEqual([direct.length, notices.length], [1, 1])
    direct[0].timestamp = notices[0].timestamp = new Date(Date.now() - 86_400_000).toISOString() // le lendemain
    await (await instance('c')).warnQuota(error)
    assert.deepEqual([direct.length, notices.length], [2, 2])
    await (await instance('d')).warnQuota(new Error('autre'))
    assert.deepEqual([direct.length, notices.length], [2, 2])
    direct = []
    notices = []
    await assert.rejects((await instance('f')).checkQuota(), /Quota/)
    assert.deepEqual([direct.length, notices.length], [1, 1], 'passage régulier')
  } finally {
    console.error = log
    delete db.doc
    delete db.collection
  }
})
