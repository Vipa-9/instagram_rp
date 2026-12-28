// Stories déjà vues (`id`) et vues déjà enregistrées (`perso/id`), retenues sur l'appareil
// (72 h suffisent : une story en dure 48).
const KEY = 'stories-vues'
let seen = {}
try {
  const limit = Date.now() - 72 * 3600 * 1000
  seen = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(KEY)) || {}).filter(([, date]) => date > limit))
} catch { /* stockage bloqué : tout paraît non vu */ }

export const hasUnseen = (stories) => stories.some((s) => !seen[s.id])

export const isKnown = (key) => Boolean(seen[key])
export function remember(key) {
  seen[key] = Date.now()
  try { localStorage.setItem(KEY, JSON.stringify(seen)) } catch { /* idem */ }
}

export function markSeen(story) {
  if (seen[story.id]) return
  remember(story.id)
  window.dispatchEvent(new Event('story-seen'))
}
