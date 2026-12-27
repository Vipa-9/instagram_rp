import { useSyncExternalStore } from 'react'

// Routes en #/... : fonctionnent sur GitHub Pages sans configuration.
//   #/  #/explorer  #/activite  #/connexion  #/compte  #/admin  #/archives
//   #/u/<pseudo>    #/p/<perso>/<publication>
function parse() {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  return { page: parts[0] || 'accueil', args: parts.slice(1), key: parts.join('/') }
}

// Une publication ouverte depuis le site s'affiche par-dessus la page précédente.
let state = { route: parse(), background: null }
const listeners = new Set()

window.addEventListener('hashchange', () => {
  const route = parse()
  const wasOverlay = Boolean(state.background)
  const background = route.page === 'p' ? (state.route.page === 'p' ? state.background : state.route) : null
  state = { route, background }
  if (!background && !wasOverlay) window.scrollTo(0, 0)
  listeners.forEach((notify) => notify())
})

export function go(path) {
  window.location.hash = `#/${path}`
}

export function closeOverlay() {
  if (state.background) window.history.back()
  else go('')
}

export function useRoute() {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify)
      return () => listeners.delete(notify)
    },
    () => state,
  )
}
