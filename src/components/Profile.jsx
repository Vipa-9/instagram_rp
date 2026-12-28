import { useCallback, useEffect, useState } from 'react'
import { FiArchive, FiBookmark, FiLink, FiLock, FiMoreHorizontal, FiSlash } from 'react-icons/fi'
import {
  block, deleteStory, follow, getArchive, getCounts, getFollowIds, getHighlights, getLiveStories, getPinned,
  profileSource, removeFollow, setHighlight, unblock,
} from '../data'
import { hasBot } from '../discord'
import { useFeed, usePostChanges } from '../feed'
import { longDate, plural } from '../format'
import { useStoryMedia } from '../images'
import { profileLink } from '../link'
import { go } from '../router'
import { hasUnseen } from '../seen'
import { useSession } from '../session-context'
import { DeleteCharacter } from './DeleteCharacter'
import { SharedPost } from './SharedPost'
import { StoryLayers } from './StoryLayers'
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
  const { findName, canView, canSeePosts, blocked, isHidden, me } = useSession()
  const version = usePublished()
  const character = findName(username ?? '')
  if (!character) return <Empty title="Ce compte n'existe pas">Le pseudo a peut-être changé.</Empty>
  const mineToUndo = blocked.has(character.id)
  if (isHidden(character.id) && !mineToUndo) return <Empty title="Compte indisponible">@{character.username} a bloqué @{me.username}.</Empty>
  const visible = canView(character) && !mineToUndo
  return (
    <div className="wide">
      <Header key={`h${version}${visible}`} character={character} visible={visible} openStories={openStories} openDialog={openDialog} />
      {mineToUndo ? (
        <div className="locked"><FiSlash /><h2>Tu as bloqué ce compte</h2><p>Débloque-le pour revoir ses publications.</p></div>
      ) : canSeePosts(character) ? (
        <>
          {!visible && <p className="private-note muted"><FiLock /> Compte privé : abonne-toi pour aimer, commenter et voir ses stories.</p>}
          <Posts key={`${version}${character.private}`} cid={character.id} pinnedIds={character.pinned} />
        </>
      ) : (
        <div className="locked"><FiLock /><h2>Ce compte est privé</h2><p><a href="#/connexion">Connecte-toi</a> pour voir ses publications.</p></div>
      )}
    </div>
  )
}

function Posts({ cid, pinnedIds = [] }) {
  const feed = useFeed(() => [profileSource(cid)], 12)
  const [pinned, setPinned] = useState(null)
  const wanted = JSON.stringify(pinnedIds)
  useEffect(() => {
    let alive = true
    getPinned(cid, JSON.parse(wanted)).then((posts) => alive && setPinned(posts))
    return () => { alive = false }
  }, [cid, wanted])

  const patchFeed = feed.patch
  usePostChanges(useCallback((id, change) => {
    patchFeed(id, change)
    setPinned((posts) => posts?.flatMap((p) => (p.id !== id ? [p] : change ? [{ ...p, ...change }] : [])) ?? null)
  }, [patchFeed]))
  return pinned ? <PostGrid feed={feed} pinned={pinned} empty="Aucune publication" /> : <Spinner />
}

function Header({ character, visible, openStories, openDialog }) {
  const { canEdit, canSeePosts, blocked, me } = useSession()
  const { id: cid } = character
  const isBlocked = blocked.has(cid)
  const seesPosts = canSeePosts(character) && !isBlocked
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
  const link = profileLink(character)
  return (
    <header className="profile">
      <button type="button" className="profile-pic" disabled={!stories.length} onClick={() => openStories([{ cid, stories }], 0)} aria-label="Voir la story">
        <Avatar character={character} size={150} ring={stories.length ? (hasUnseen(stories) ? 'new' : 'seen') : undefined} />
      </button>
      <div className="profile-info">
        <div className="profile-title">
          <h1>{character.username}{character.verified && <Verified />}{character.private && <FiLock className="lock" title="Compte privé" />}</h1>
          {me && me.id !== cid && (isBlocked ? <UnblockButton character={character} /> : <FollowButton character={character} onChange={refresh} />)}
          {editable && <button type="button" className="secondary" onClick={() => openDialog({ type: 'character', character })}>Modifier</button>}
          {me?.id === cid && <button type="button" className="secondary" onClick={() => go('archives')}><FiArchive /> Archives</button>}
          {editable && <DeleteCharacter character={character} onDeleted={() => go('')} />}
          {me && me.id !== cid && !isBlocked && <BlockMenu character={character} />}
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
        {link && <a className="profile-link" href={link.href} title={link.href} target="_blank" rel="noopener noreferrer nofollow"><FiLink /><span>{link.text}</span></a>}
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

export function UnblockButton({ character }) {
  const { me, attempt } = useSession()
  const [busy, setBusy] = useState(false)
  const click = async () => {
    setBusy(true)
    if (!await attempt(() => unblock(me.id, character.id), `@${character.username} est débloqué.`)) setBusy(false)
  }
  return <button type="button" className="secondary" onClick={click} disabled={busy}>Débloquer</button>
}

function BlockMenu({ character }) {
  const { me, attempt } = useSession()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  // Une fois le compte bloqué, « Débloquer » remplace ce menu.
  const click = async () => {
    setBusy(true)
    if (!await attempt(() => block(me.id, character.id), `@${character.username} est bloqué.`)) setBusy(false)
  }
  return (
    <>
      <button type="button" className="icon" onClick={() => setOpen(true)} aria-label="Options"><FiMoreHorizontal /></button>
      {open && (
        <Modal close={() => setOpen(false)} className="menu">
          <p>
            Bloquer @{character.username} avec @{me.username} ? Vos abonnements seront retirés et vous ne verrez plus rien l'un de l'autre.
            {hasBot && ' Le blocage sera annoncé sur Discord.'}
          </p>
          <button type="button" className="danger" onClick={click} disabled={busy}>Bloquer</button>
          <button type="button" onClick={() => setOpen(false)}>Annuler</button>
        </Modal>
      )}
    </>
  )
}

function People({ cid, side, close }) {
  const { byId, isHidden } = useSession()
  const [ids, setIds] = useState(null)
  useEffect(() => { getFollowIds(cid, side).then(setIds, () => setIds([])) }, [cid, side])
  const open = (c) => { close(); go(`u/${c.username}`) }
  return (
    <Modal title={side === 'followers' ? 'Abonnés' : 'Suivis'} close={close}>
      <div className="list">
        {ids ? ids.filter((id) => !isHidden(id)).map((id) => byId.get(id)).filter(Boolean).map((c) => <CharacterRow key={c.id} character={c} onClick={() => open(c)} />) : <Spinner />}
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
      <p className="muted">Toi seul(e) vois cette page. Mets une story à la une pour la montrer sur le profil après ses 48 h.</p>
      {stories === null && <Spinner />}
      {stories?.length === 0 && <Empty title="Aucune story">Tes stories resteront ici après 48 h.</Empty>}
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
  return photo ? <span className="story-frame"><img src={photo.url} alt="" />{photo.card && <SharedPost card={photo.card} storyAuthor={story.authorId} />}<StoryLayers layers={photo.layers} /></span> : null
}
