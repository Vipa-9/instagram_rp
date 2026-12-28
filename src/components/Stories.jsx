import { useCallback, useEffect, useRef, useState } from 'react'
import { FiChevronLeft, FiChevronRight, FiEye, FiTrash2, FiX } from 'react-icons/fi'
import { addView, deleteStory, getLiveStories, getViewers } from '../data'
import { ago, plural } from '../format'
import { useStoryMedia } from '../images'
import { go } from '../router'
import { useSession } from '../session-context'
import { hasUnseen, isKnown, markSeen, remember } from '../seen'
import { SharedPost } from './SharedPost'
import { StoryLayers } from './StoryLayers'
import { Avatar, CharacterRow, Modal, Name, RichText, Spinner } from './ui'

const DURATION = 6000

export function StoryTray({ openStories }) {
  const { me, following, byId, isHidden } = useSession()
  const [groups, setGroups] = useState([])
  const [, refresh] = useState(0)

  useEffect(() => {
    let alive = true
    const privateIds = [...(following || [])]
      .filter(([id, status]) => status === 'accepted' && byId.get(id)?.private).map(([id]) => id)
    if (me?.private) privateIds.push(me.id)
    const load = () => getLiveStories(privateIds).then((map) => {
      if (!alive) return
      // D'abord soi, puis les abonnements, puis les autres.
      const rank = (id) => (id === me?.id ? 0 : following?.has(id) ? 1 : 2)
      setGroups([...map].map(([cid, stories]) => ({ cid, stories })).filter((g) => byId.has(g.cid)).sort((a, b) => rank(a.cid) - rank(b.cid)))
    })
    load()
    window.addEventListener('focus', load)
    const seen = () => refresh((n) => n + 1)
    window.addEventListener('story-seen', seen)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
      window.removeEventListener('story-seen', seen)
    }
    // Monté avec key={perso} : les abonnements du montage suffisent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shown = groups.filter((g) => !isHidden(g.cid))
  if (!shown.length) return null
  return (
    <div className="tray">
      {shown.map((group, i) => {
        const character = byId.get(group.cid)
        if (!character) return null
        return (
          <button type="button" key={group.cid} onClick={() => openStories(shown, i)}>
            <Avatar character={character} size={62} ring={hasUnseen(group.stories) ? 'new' : 'seen'} />
            <span>{group.cid === me?.id ? 'Ta story' : character.username}</span>
          </button>
        )
      })}
    </div>
  )
}

export function StoryViewer({ groups, start, close }) {
  const { me, byId, canEdit, isHidden, attempt } = useSession()
  const [[g, s], setPosition] = useState(() => {
    const unseen = groups[start].stories.findIndex((story) => hasUnseen([story]))
    return [start, Math.max(0, unseen)]
  })
  const [paused, setPaused] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [views, setViews] = useState(null) // { id de la story, viewers }
  const [listing, setListing] = useState(false)
  const dialog = useRef(null)
  const group = groups[g]
  const story = group.stories[s]
  const character = byId.get(group.cid)
  const { photo, failed } = useStoryMedia(story)
  const mine = canEdit(story.authorId)
  const viewers = views?.id === story.id
    ? views.viewers.filter((id) => !isHidden(id)).map((id) => byId.get(id)).filter(Boolean) : null

  const move = useCallback((step) => {
    setConfirming(false)
    if (s + step >= 0 && s + step < group.stories.length) setPosition([g, s + step])
    else if (step > 0 && g + 1 < groups.length) setPosition([g + 1, 0])
    else if (step < 0 && g > 0) setPosition([g - 1, groups[g - 1].stories.length - 1])
    else if (step > 0) close()
  }, [g, s, group, groups, close])

  useEffect(() => { dialog.current.showModal() }, [])
  useEffect(() => { if (photo) markSeen(story) }, [photo, story])
  useEffect(() => {
    const key = `${me?.id}/${story.id}`
    if (!photo || !me || me.id === story.authorId || isKnown(key)) return
    addView(story, me).then(() => remember(key), () => {}) // refusée : la story reste lisible
  }, [photo, story, me])
  useEffect(() => {
    if (!mine) return
    let alive = true
    getViewers(story).then((list) => alive && setViews({ id: story.id, viewers: list }), console.error)
    return () => { alive = false }
  }, [mine, story])
  useEffect(() => {
    const keys = (e) => {
      if (listing) return
      if (e.key === 'ArrowRight') move(1)
      if (e.key === 'ArrowLeft') move(-1)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [move, listing])

  const remove = async () => {
    if (await attempt(() => deleteStory(story), 'Story supprimée.')) {
      close()
      window.dispatchEvent(new Event('published'))
    }
  }
  const frozen = paused || confirming || listing || !photo

  return (
    <dialog ref={dialog} className="viewer" aria-label="Story" onCancel={(e) => { if (e.target === dialog.current) { e.preventDefault(); close() } }}>
      <div className="story story-frame" onClick={(e) => e.target.closest('a') && close()}>
        {photo && <img src={photo.url} alt="" className="backdrop" />}
        {photo ? <img src={photo.url} alt="" className="picture" /> : failed ? <p>Story indisponible</p> : <Spinner />}
        <div
          className="touch" onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}
          onClick={(e) => move(e.nativeEvent.offsetX < e.currentTarget.clientWidth / 3 ? -1 : 1)}
        />
        {photo?.card && <SharedPost key={story.id} card={photo.card} storyAuthor={story.authorId} link />}
        {photo && <StoryLayers layers={photo.layers} links />}
        <div className="story-head">
          <div className="bars">
            {group.stories.map((item, i) => (
              <i key={item.id} className={i < s ? 'full' : ''}>
                {i === s && <b key={story.id} style={{ animationDuration: `${DURATION}ms`, animationPlayState: frozen ? 'paused' : 'running' }} onAnimationEnd={() => move(1)} />}
              </i>
            ))}
          </div>
          <div className="story-who">
            <Avatar character={character} />
            <span onClick={close}><Name character={character} /></span>
            <span>{ago(story.createdAt)}</span>
            {mine && (confirming
              ? <button type="button" className="pill" onClick={remove}>Supprimer définitivement</button>
              : <button type="button" className="icon" onClick={() => setConfirming(true)} aria-label="Supprimer la story"><FiTrash2 /></button>)}
            <button type="button" className="icon" onClick={close} aria-label="Fermer"><FiX /></button>
          </div>
        </div>
        {viewers && (
          <button type="button" className="story-views" onClick={() => setListing(true)}><FiEye /> {plural(viewers.length, 'vue')}</button>
        )}
        {photo?.text && <div className="story-text"><span><RichText text={photo.text} /></span></div>}
      </div>
      <button type="button" className="arrow left" onClick={() => move(-1)} aria-label="Story précédente"><FiChevronLeft /></button>
      <button type="button" className="arrow right" onClick={() => move(1)} aria-label="Story suivante"><FiChevronRight /></button>
      {listing && viewers && (
        <Modal title={plural(viewers.length, 'vue')} close={() => setListing(false)}>
          <div className="list">
            {viewers.map((c) => <CharacterRow key={c.id} character={c} onClick={() => { close(); go(`u/${c.username}`) }} />)}
            {!viewers.length && <p className="muted center">Personne n'a encore vu cette story.</p>}
          </div>
        </Modal>
      )}
    </dialog>
  )
}
