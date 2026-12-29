// Écoute en direct partagée par clé, gardée 10 minutes après son dernier usage :
// revenir à un perso qu'on vient de quitter ne relit rien.
import { onSnapshot } from 'firebase/firestore'

const KEEP = 10 * 60 * 1000
const open = new Map() // clé -> { listeners, snap, stop, timer }

// Le dernier résultat d'une écoute encore ouverte, sans rien lire.
export const latest = (key) => open.get(key)?.snap

// `notify` reçoit chaque résultat, ou null si la lecture est refusée.
export function listen(key, makeRef, notify) {
  let entry = open.get(key)
  if (!entry) {
    entry = { listeners: new Set() }
    open.set(key, entry)
    const tell = (snap) => { entry.snap = snap; entry.listeners.forEach((l) => l(snap)) }
    entry.stop = onSnapshot(makeRef(), tell, (error) => { console.error(key, error); open.delete(key); tell(null) })
  }
  clearTimeout(entry.timer)
  entry.listeners.add(notify)
  if (entry.snap) notify(entry.snap)
  return () => {
    entry.listeners.delete(notify)
    if (entry.listeners.size || open.get(key) !== entry) return
    entry.timer = setTimeout(() => { entry.stop(); open.delete(key) }, KEEP)
  }
}
