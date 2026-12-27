import { useCallback, useEffect, useState } from 'react'
import { FiArchive, FiBookmark, FiLock, FiTrash2 } from 'react-icons/fi'
import {
  deleteCharacter, deleteStory, follow, getArchive, getCounts, getFollowIds, getHighlights, getLiveStories,
  profileSource, removeFollow, setHighlight,
} from '../data'
import { useFeed, usePostChanges } from '../feed'
import { longDate, plural } from '../format'
import { useStoryMedia } from '../images'
import { go } from '../router'
import { hasUnseen } from '../seen'
import { useSession } from '../session-context'
import { PostGrid } from './PostGrid'
import { Avatar, CharacterRow, Empty, Modal, RichText, Spinner, Verified } from './ui'

// Recharge la page après une publication.
function usePublished() {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1)
    window.addEventListener('published', bump)
    return () => window.removeEventListener('published', bump)
  }, [])
  return version
}

export function ProfilePage({ username, openStories, openDialog }) {
  const { characters, canView, canSeePosts } = useSession()
  const version = usePublished()
  const character = characters.find((c) => c.username === username)
  if (!character) return <Empty title="Ce compte n'existe pas">Le pseudo a peut-être changé.</Empty>
  const visible = canView(character)
  return (
    <div className="wide">
      <Header key={`h${version}${visible}`} character={character} visible={visible} openStories={openStories} openDialog={openDialog} />
      {canSeePosts(character) ? (
        <>
          {!visible && <p className="private-note muted"><FiLock /> Compte privé : abonne-toi pour aimer, commenter et voir ses stories.</p>}
          <Posts key={`${version}${character.private}`} cid={character.id} />
        </>
      ) : (
        <div className="locked"><FiLock /><h2>Ce compte est privé</h2><p><a href="#/connexion">Connecte-toi</a> pour voir ses publications.</p></div>
      )}
    </div>
  )
}

function Posts({ cid }) {
  const feed = useFeed(() => [profileSource(cid)], 12)
  usePostChanges(feed.patch)
  return <PostGrid feed={feed} empty="Aucune publication" />
}

function Header({ character, visible, openStories, openDialog }) {
  const { canEdit, canSeePosts, me } = useSession()
  const { id: cid } = character
  const seesPosts = canSeePosts(character)
  const [counts, setCounts] = useState(null)
  const [stories, setStories] = useState([])
  const [highlights, setHighlights] = useState(new Map())
  const [people, setPeople] = useState(null)

  const refresh = useCallback(() => { if (seesPosts) getCounts(cid, visible).then(setCounts, () => setCounts(null)) }, [cid, seesPosts, visible])
  useEffect(() => {
    refresh()
    if (!visible) return
    getLiveStories(character.private ? [cid] : []).then((map) => setStories(map.get(cid) || []))
    getHighlights(cid).then(setHighlights, console.error)
  }, [cid, visible, character.private, refresh])

  const count = (n, one, many, side) => (
    <button type="button" disabled={!side || !n} onClick={() => setPeople(side)}><strong>{(n ?? 0).toLocaleString('fr-FR')}</strong> {n > 1 ? many : one}</button>
  )
  const editable = canEdit(cid)
  return (
    <header className="profile">
      <button type="button" className="profile-pic" disabled={!stories.length} onClick={() => openStories([{ cid, stories }], 0)} aria-label="Voir la story">
        <Avatar character={character} size={150} ring={stories.length ? (hasUnseen(stories) ? 'new' : 'seen') : undefined} />
      </button>
      <div className="profile-info">
        <div className="profile-title">
          <h1>{character.username}{character.verified && <Verified />}{character.private && <FiLock className="lock" title="Compte privé" />}</h1>
          {me && me.id !== cid && <FollowButton character={character} onChange={refresh} />}
          {editable && <button type="button" className="secondary" onClick={() => openDialog({ type: 'character', character })}>Modifier</button>}
          {me?.id === cid && <button type="button" className="secondary" onClick={() => go('archives')}><FiArchive /> Archives</button>}
          {editable && <DeleteButton character={character} />}
        </div>
        {counts && (
          <div className="counts">
            {count(counts.posts, 'publication', 'publications')}
            {visible && count(counts.followers, 'abonné', 'abonnés', 'followers')}
            {visible && count(counts.following, 'suivi', 'suivis', 'following')}
          </div>
        )}
        <strong>{character.displayName}</strong>
        {character.bio && <p className="bio"><RichText text={character.bio} /></p>}
      </div>
      {visible && highlights.size > 0 && (
        <div className="tray highlights">
          {[...highlights].map(([title, list], i, all) => (
            <button type="button" key={title} onClick={() => openStories(all.map(([, s]) => ({ cid, stories: s })), i)}>
              <Highlight story={list[0]} /><span>{title}</span>
            </button>
          ))}
        </div>
      )}
      {people && <People cid={cid} side={people} close={() => setPeople(null)} />}
    </header>
  )
}

function Highlight({ story }) {
  const { photo } = useStoryMedia(story)
  return <span className="avatar ring seen" style={{ '--size': '64px' }}>{photo ? <img src={photo.url} alt="" /> : <span />}</span>
}

function FollowButton({ character, onChange }) {
  const { me, following, attempt } = useSession()
  const [busy, setBusy] = useState(false)
  const status = following?.get(character.id)
  const click = async () => {
    setBusy(true)
    await attempt(() => (status ? removeFollow(me.id, character.id) : follow(me, character)))
    setBusy(false)
    onChange()
  }
  return (
    <button type="button" className={status ? 'secondary' : 'primary'} onClick={click} disabled={busy} title={status ? 'Cliquer pour annuler' : undefined}>
      {status === 'accepted' ? 'Abonné(e)' : status === 'pending' ? 'Demandé' : 'S\'abonner'}
    </button>
  )
}

function DeleteButton({ character }) {
  const { attempt } = useSession()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async (e) => {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => deleteCharacter(character), 'Personnage supprimé.')) go('')
    else setBusy(false)
  }
  return (
    <>
      <button type="button" className="icon" onClick={() => setOpen(true)} aria-label="Supprimer ce personnage"><FiTrash2 /></button>
      {open && (
        <Modal title={`Supprimer ${character.username}`} close={() => !busy && setOpen(false)}>
          <form className="form" onSubmit={remove}>
            <p>Ses publications, stories et abonnements seront effacés définitivement. Tape son pseudo pour confirmer.</p>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Pseudo à confirmer" autoCapitalize="none" />
            <button className="primary red" disabled={busy || typed !== character.username}>{busy ? 'Suppression…' : 'Supprimer définitivement'}</button>
          </form>
        </Modal>
      )}
    </>
  )
}

function People({ cid, side, close }) {
  const { byId } = useSession()
  const [ids, setIds] = useState(null)
  useEffect(() => { getFollowIds(cid, side).then(setIds, () => setIds([])) }, [cid, side])
  const open = (c) => { close(); go(`u/${c.username}`) }
  return (
    <Modal title={side === 'followers' ? 'Abonnés' : 'Suivis'} close={close}>
      <div className="list">
        {ids ? ids.map((id) => byId.get(id)).filter(Boolean).map((c) => <CharacterRow key={c.id} character={c} onClick={() => open(c)} />) : <Spinner />}
      </div>
    </Modal>
  )
}

// ---------- Archives des stories ----------

export function ArchivePage({ openStories }) {
  const { me } = useSession()
  const version = usePublished()
  if (!me) return <Empty title="Archives">Choisis d'abord un personnage.</Empty>
  return <Archive key={version} me={me} openStories={openStories} />
}

function Archive({ me, openStories }) {
  const { attempt } = useSession()
  const [stories, setStories] = useState(null)
  const [editing, setEditing] = useState(null)
  const load = useCallback(() => { getArchive(me.id).then(setStories, () => setStories([])) }, [me.id])
  useEffect(load, [load])
  const titles = [...new Set((stories || []).map((s) => s.highlight).filter(Boolean))]

  const save = async (e) => {
    e.preventDefault()
    if (await attempt(() => setHighlight(editing, editing.highlight))) { setEditing(null); load() }
  }
  const remove = async (story) => {
    if (await attempt(() => deleteStory(story), 'Story supprimée.')) { setEditing(null); load() }
  }
  return (
    <div className="wide">
      <h1 className="page-title">Archives des stories</h1>
      <p className="muted">Toi seul(e) vois cette page. Mets une story à la une pour la montrer sur le profil après ses 24 h.</p>
      {stories === null && <Spinner />}
      {stories?.length === 0 && <Empty title="Aucune story">Tes stories resteront ici après 24 h.</Empty>}
      <div className="grid tall">
        {stories?.map((story) => (
          <div key={story.id} className="cell">
            <button type="button" onClick={() => openStories([{ cid: me.id, stories: [story] }], 0)} aria-label={`Story du ${longDate(story.createdAt)}`}>
              <ArchivePhoto story={story} /><span className="date">{longDate(story.createdAt)}</span>
            </button>
            <button type="button" className={`icon pin ${story.highlight ? 'on' : ''}`} onClick={() => setEditing(story)} aria-label="Mettre à la une"><FiBookmark /></button>
          </div>
        ))}
      </div>
      {stories?.length > 0 && <p className="muted center">{plural(stories.length, 'story', 'stories')}</p>}
      {editing && (
        <Modal title="Story à la une" close={() => setEditing(null)}>
          <form className="form" onSubmit={save}>
            <label>Titre (vide pour la retirer)
              <input list="titres" maxLength={30} value={editing.highlight} onChange={(e) => setEditing({ ...editing, highlight: e.target.value })} />
            </label>
            <datalist id="titres">{titles.map((t) => <option key={t} value={t} />)}</datalist>
            <button className="primary">Enregistrer</button>
            <button type="button" className="link danger" onClick={() => remove(editing)}>Supprimer définitivement cette story</button>
          </form>
        </Modal>
      )}
    </div>
  )
}

function ArchivePhoto({ story }) {
  const { photo } = useStoryMedia(story)
  return photo ? <img src={photo.url} alt="" /> : null
}
