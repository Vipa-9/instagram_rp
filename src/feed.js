import { useCallback, useEffect, useState } from 'react'
import { createFeed } from './data'

// Charge un fil page par page. `makeSources` n'est lu qu'au montage :
// changer la prop `key` du composant pour repartir de zéro.
export function useFeed(makeSources, pageSize) {
  const [state, setState] = useState({ posts: [], done: false, error: null })
  const [feed] = useState(() => createFeed(makeSources(), pageSize))
  const load = useCallback(async () => {
    try {
      const result = await feed()
      if (!result) return
      const { page, done } = result
      setState((s) => ({ posts: [...s.posts, ...page], done, error: null }))
    } catch (error) {
      console.error(error)
      setState((s) => ({ ...s, done: true, error }))
    }
  }, [feed])

  // `change` : objet à fusionner, ou null pour retirer la publication.
  const patch = useCallback((id, change) => setState((s) => ({
    ...s,
    posts: change ? s.posts.map((p) => (p.id === id ? { ...p, ...change } : p)) : s.posts.filter((p) => p.id !== id),
  })), [])

  return { ...state, load, patch }
}

// Prévient les listes affichées qu'une publication a changé ailleurs (fenêtre ouverte).
const listeners = new Set()
export const announce = (id, change) => listeners.forEach((l) => l(id, change))
export function usePostChanges(patch) {
  useEffect(() => {
    listeners.add(patch)
    return () => listeners.delete(patch)
  }, [patch])
}
