import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore'
import { watchCharacters } from './characters'
import { auth, db, wipeOnReload } from './firebase'
import { blockedByQuery, blockedQuery, followingQuery, setActiveCharacter } from './data'
import { go } from './router'
import { SessionContext } from './session-context'
import { fold } from './username'

const NOBODY = new Set()
const idSet = (snap) => new Set((snap ? snap.docs : []).map((d) => d.id))

// Abonnement temps réel ; renvoie `initial` tant que rien n'est arrivé pour `key`.
function useLive(key, makeRef, read, initial) {
  const [state, setState] = useState({ key: null, value: initial })
  const latest = useRef({ makeRef, read })
  useEffect(() => { latest.current = { makeRef, read } })
  useEffect(() => {
    if (!key) return
    return onSnapshot(
      latest.current.makeRef(),
      (snap) => setState({ key, value: latest.current.read(snap) }),
      (error) => { console.error(key, error); setState({ key, value: latest.current.read(null) }) },
    )
  }, [key])
  return key && state.key === key ? state.value : initial
}

export function SessionProvider({ children }) {
  const [user, setUser] = useState(undefined)
  const [toast, setToast] = useState(null)
  useEffect(() => onAuthStateChanged(auth, setUser), [])

  const uid = user?.uid
  const player = useLive(uid && `player/${uid}`, () => doc(db, 'players', uid), (s) => (s?.exists() ? s.data() : null), undefined)
  const isAdmin = player?.admin === true
  const [characters, setCharacters] = useState(null)
  useEffect(() => watchCharacters(setCharacters), [])
  const ownedIds = useLive(
    player && `owners/${uid}`,
    () => query(collection(db, 'owners'), where('uid', '==', uid)),
    (s) => (s ? s.docs.map((d) => d.id) : []), null,
  )

  const byId = useMemo(() => new Map((characters || []).map((c) => [c.id, c])), [characters])
  const byName = useMemo(() => new Map((characters || []).map((c) => [fold(c.username), c])), [characters])
  const mine = useMemo(() => {
    if (!characters || !ownedIds) return []
    const list = isAdmin ? characters : characters.filter((c) => ownedIds.includes(c.id))
    // Pour l'admin, ses propres persos d'abord.
    return [...list].sort((a, b) =>
      ownedIds.includes(b.id) - ownedIds.includes(a.id) || a.username.localeCompare(b.username))
  }, [characters, ownedIds, isAdmin])
  const me = mine.find((c) => c.id === player?.active) || null

  const following = useLive(
    me && `following/${me.id}`,
    () => followingQuery(me.id),
    (s) => new Map((s ? s.docs : []).map((d) => [d.id, d.data().status])), null,
  )

  const blocked = useLive(me && `blocked/${me.id}`, () => blockedQuery(me.id), idSet, null)
  const blockedBy = useLive(me && `blockedBy/${me.id}`, () => blockedByQuery(me.id), idSet, null)
  // Le perso incarné et celui-ci ne se voient plus, quel que soit celui qui a bloqué.
  const isHidden = (cid) => Boolean(blocked?.has(cid) || blockedBy?.has(cid))

  const say = useCallback((message) => setToast({ message, id: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(timer)
  }, [toast])

  // Lance une écriture et affiche l'erreur éventuelle ; renvoie true si tout va bien.
  const attempt = useCallback(async (action, done) => {
    try {
      await action()
      if (done) say(done)
      return true
    } catch (error) {
      console.error(error)
      say(explain(error))
      return false
    }
  }, [say])

  const session = {
    user, player, isAdmin, characters: characters || [], byId, findName: (name) => byName.get(fold(name)), mine, ownedIds: ownedIds || [], me, following, say, attempt,
    blocked: blocked ?? NOBODY, isHidden,
    // Prêt quand on sait qui regarde : évite un premier fil chargé pour rien.
    ready: characters !== null && user !== undefined
      && (!user || (player !== undefined && (!player || (ownedIds !== null && (!me || (following && blocked && blockedBy)))))),
    canEdit: (cid) => isAdmin || Boolean(ownedIds?.includes(cid)),
    canView: (c) => !c.private || isAdmin || c.id === me?.id || Boolean(ownedIds?.includes(c.id))
      || following?.get(c.id) === 'accepted',
    // Les publications d'un compte privé sont visibles sur son profil par tout joueur connecté.
    canSeePosts: (c) => !c.private || Boolean(player),
    // Aimer et commenter demandent que le perso incarné soit abonné et accepté.
    canInteract: (c) => !isHidden(c?.id) && (!c?.private || c.id === me?.id || following?.get(c.id) === 'accepted'),
    switchTo: (cid) => attempt(() => setActiveCharacter(uid, cid)),
    // Renvoie le perso incarné, ou explique quoi faire et renvoie null.
    requireMe: () => {
      if (me) return me
      if (!user) go('connexion')
      else say(player ? 'Choisis d\'abord un personnage.' : 'Ce compte n\'a pas accès au site.')
      return null
    },
    logout: async () => {
      await signOut(auth)
      wipeOnReload()
      window.location.hash = ''
      window.location.reload()
    },
  }

  return (
    <SessionContext value={session}>
      {children}
      {toast && <div key={toast.id} ref={showOnTop} popover="manual" className="toast" role="status">{toast.message}</div>}
    </SessionContext>
  )
}

// Au-dessus des fenêtres ouvertes, qui cacheraient le message.
const showOnTop = (element) => element?.showPopover?.()

function explain(error) {
  const messages = {
    'permission-denied': 'Action refusée : tu n\'as pas les droits.',
    'resource-exhausted': 'Quota gratuit du jour atteint. Réessaie demain.',
    unavailable: 'Connexion impossible. Vérifie ton réseau.',
    'auth/weak-password': 'Mot de passe trop court : 6 caractères minimum.',
    'auth/invalid-email': 'Identifiant invalide : lettres, chiffres, points et tirets, sans espace.',
    'auth/invalid-credential': 'Mot de passe incorrect.',
    'auth/too-many-requests': 'Trop d\'essais. Réessaie dans quelques minutes.',
  }
  return messages[error.code] || (error.code ? `Erreur : ${error.code}` : error.message)
}
