import { useState } from 'react'
import { publicSource } from '../data'
import { useFeed, usePostChanges } from '../feed'
import { useSession } from '../session-context'
import { PostGrid } from './PostGrid'
import { CharacterRow, Empty } from './ui'

export function Explore() {
  const { characters } = useSession()
  const [search, setSearch] = useState('')
  const needle = search.trim().toLowerCase().replace(/^@/, '')
  const found = needle
    ? characters.filter((c) => c.username.includes(needle) || c.displayName.toLowerCase().includes(needle)).slice(0, 30)
    : []
  const feed = useFeed(() => [publicSource()], 18)
  usePostChanges(feed.patch)
  return (
    <div className="wide">
      <input
        type="search" className="search" placeholder="Rechercher un compte" aria-label="Rechercher un compte"
        value={search} onChange={(e) => setSearch(e.target.value)}
      />
      {needle ? (
        <div className="list narrow">
          {found.map((c) => <CharacterRow key={c.id} character={c} />)}
          {found.length === 0 && <Empty title="Aucun résultat" />}
        </div>
      ) : <PostGrid feed={feed} empty="Aucune publication publique pour l'instant" />}
    </div>
  )
}
