// Stories déjà vues, retenues sur l'appareil (48 h suffisent : une story en dure 24).
const KEY = 'stories-vues'
let seen = {}
try {
  const limit = Date.now() - 48 * 3600 * 1000
  seen = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(KEY)) || {}).filter(([, date]) => date > limit))
} catch { /* stockage bloqué : tout paraît non vu */ }

export const hasUnseen = (stories) => stories.some((s) => !seen[s.id])

export function markSeen(story) {
  if (seen[story.id]) return
  seen[story.id] = Date.now()
  try { localStorage.setItem(KEY, JSON.stringify(seen)) } catch { /* idem */ }
  window.dispatchEvent(new Event('story-seen'))
}
