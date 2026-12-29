import { useEffect, useState } from 'react'
import { FiHeart, FiHome, FiLogIn, FiPlus, FiPlusSquare, FiSearch, FiSettings, FiShield } from 'react-icons/fi'
import { collection, query, where, limit } from 'firebase/firestore'
import { countUnread, requestsQuery } from '../data'
import { db } from '../firebase'
import { listen } from '../live'
import { go } from '../router'
import { useSession } from '../session-context'
import { fold } from '../username'
import { Avatar, CharacterRow, Empty, Modal } from './ui'

function useBadge(cid) {
  const [counts, setCounts] = useState({})
  useEffect(() => {
    if (!cid) return
    const put = (name) => (snap) => setCounts((c) => ({ ...(c.cid === cid ? c : { cid }), [name]: snap?.size ?? 0 }))
    const stops = [
      listen(`unread/${cid}`, () => query(collection(db, 'characters', cid, 'notifications'), where('read', '==', false), limit(20)), put('unread')),
      listen(`requests/${cid}`, () => requestsQuery(cid), put('requests')),
    ]
    return () => stops.forEach((stop) => stop())
  }, [cid])
  return cid && counts.cid === cid ? (counts.unread || 0) + (counts.requests || 0) : 0
}

export function Navigation({ route, openDialog }) {
  const { user, me, isAdmin, requireMe } = useSession()
  const badge = useBadge(me?.id)
  const link = (path, icon, label, count = 0) => (
    <a href={`#/${path}`} className={route.page === (path || 'accueil') ? 'on' : ''} title={label}>
      <span className="nav-icon">{icon}{count > 0 && <b className="badge">{count > 19 ? '19+' : count}</b>}</span>
      <span className="nav-label">{label}</span>
    </a>
  )
  return (
    <>
      <header className="topbar">
        <a href="#/" className="wordmark">Instagram RP</a>
        {user && me && link('activite', <FiHeart />, 'Activité', badge)}
        {isAdmin && link('admin', <FiShield />, 'Admin')}
        {user ? link('compte', <FiSettings />, 'Compte') : link('connexion', <FiLogIn />, 'Connexion')}
      </header>
      <nav className="nav">
        <a href="#/" className="wordmark">Instagram RP</a>
        {link('', <FiHome />, 'Accueil')}
        {link('explorer', <FiSearch />, 'Explorer')}
        {user ? (
          <>
            <button type="button" title="Créer" onClick={() => requireMe() && openDialog({ type: 'create' })}>
              <span className="nav-icon"><FiPlusSquare /></span><span className="nav-label">Créer</span>
            </button>
            {me && <span className="desktop">{link('activite', <FiHeart />, 'Activité', badge)}</span>}
            {me && (
              <a href={`#/u/${me.username}`} title="Profil" className={route.page === 'u' && fold(route.args[0]) === fold(me.username) ? 'on' : ''}>
                <span className="nav-icon"><Avatar character={me} size={26} /></span><span className="nav-label">Profil</span>
              </a>
            )}
            <button type="button" title="Changer de personnage" onClick={() => openDialog({ type: 'switch' })} className="nav-switch">
              <span className="nav-icon">⇄</span><span className="nav-label">{me ? `@${me.username}` : 'Choisir un perso'}</span>
            </button>
            {isAdmin && <span className="desktop">{link('admin', <FiShield />, 'Admin')}</span>}
            <span className="desktop">{link('compte', <FiSettings />, 'Compte')}</span>
          </>
        ) : link('connexion', <FiLogIn />, 'Connexion')}
      </nav>
    </>
  )
}

export function Switcher({ close, openDialog }) {
  const { mine, me, player, ownedIds, switchTo } = useSession()
  const [search, setSearch] = useState('')
  const [unread, setUnread] = useState({})

  // Nombre de notifications en attente, pour ses propres persos seulement.
  const [watched] = useState(ownedIds)
  useEffect(() => {
    watched.forEach((cid) => countUnread(cid).then((n) => setUnread((u) => ({ ...u, [cid]: n })), () => {}))
  }, [watched])

  const needle = fold(search.trim())
  const list = mine.filter((c) => fold(c.username).includes(needle) || fold(c.displayName).includes(needle))
  const choose = async (c) => {
    if (await switchTo(c.id)) {
      close()
      if (window.location.hash.startsWith('#/u/')) go(`u/${c.username}`)
    }
  }
  return (
    <Modal title="Changer de personnage" close={close}>
      {!player && <Empty title="Accès retiré">Demande à l'admin de réactiver ton compte.</Empty>}
      {mine.length > 8 && (
        <input type="search" className="search" placeholder="Rechercher" aria-label="Rechercher un personnage" value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      <div className="list">
        {list.map((c) => (
          <CharacterRow key={c.id} character={c} onClick={() => choose(c)}>
            {unread[c.id] > 0 && <b className="badge">{unread[c.id]}</b>}
            {c.id === me?.id && <span className="muted">actif</span>}
          </CharacterRow>
        ))}
      </div>
      {player && (
        <button type="button" className="add" onClick={() => openDialog({ type: 'character' })}><FiPlus /> Nouveau personnage</button>
      )}
    </Modal>
  )
}
