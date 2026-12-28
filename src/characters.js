// Tous les persos, sans les relire à chaque visite : la base garde la date du dernier
// changement de chacun dans un seul document, et on ne relit que ceux qui ont changé.
import { collection, doc, getDocFromServer, getDocsFromCache, getDocsFromServer, onSnapshot } from 'firebase/firestore'
import { rows, versionsRef } from './data'
import { db } from './firebase'

const KEY = 'persos-lus' // { at: dernière lecture complète, versions, count }
// Relecture complète une fois par jour, pour rattraper un changement fait sans
// mettre la date à jour (console Firebase).
const FULL = 24 * 60 * 60 * 1000

function readSaved() {
  try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null }
}
function save(value) {
  try { localStorage.setItem(KEY, JSON.stringify(value)) } catch { /* stockage bloqué : tout sera relu */ }
}

// Une écriture en cours n'a pas encore de date : elle viendra avec la réponse du serveur.
const readVersions = (snap) => Object.fromEntries(
  Object.entries(snap.data() ?? {}).map(([cid, date]) => [cid, date?.toMillis?.()]).filter(([, date]) => date))

export function watchCharacters(publish) {
  const all = collection(db, 'characters')
  let alive = true
  let checked = false
  let shown = false
  const show = (snap) => {
    shown = true
    if (alive) publish(rows(snap))
  }

  async function sync(fresh) {
    let saved = readSaved()
    let cached = await getDocsFromCache(all)
    // Cache effacé ou incomplet : on repart de zéro.
    if (!checked && (cached.empty || cached.size < saved?.count)) saved = null
    checked = true
    const versions = fresh ?? saved?.versions ?? {}
    if (saved) show(cached)
    if (saved && Date.now() - saved.at < FULL) {
      const changed = Object.keys(versions).filter((cid) => versions[cid] !== saved.versions[cid])
      if (!changed.length) return
      await Promise.all(changed.map((cid) => getDocFromServer(doc(all, cid))))
      cached = await getDocsFromCache(all)
    } else {
      cached = await getDocsFromServer(all)
      saved = { at: Date.now() }
    }
    save({ at: saved.at, versions, count: cached.size })
    show(cached)
  }

  // L'un après l'autre, pour ne pas mélanger deux changements rapprochés.
  let queue = Promise.resolve()
  const next = (versions) => {
    queue = queue.then(() => alive && sync(versions)).catch((error) => {
      console.error('characters', error)
      if (alive && !shown) publish([])
    })
  }
  const stop = onSnapshot(versionsRef(), (snap) => next(readVersions(snap)), (error) => { console.error('directory', error); next(null) })
  return () => { alive = false; stop() }
}
