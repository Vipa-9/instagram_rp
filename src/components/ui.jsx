import { useEffect, useRef } from 'react'
import { FiX } from 'react-icons/fi'
import { MdVerified } from 'react-icons/md'
import { MENTION } from '../data'
import { go } from '../router'
import { useSession } from '../session-context'

export function Avatar({ character, size = 32, ring }) {
  const initial = (character?.displayName || character?.username || '?')[0].toUpperCase()
  const picture = character?.avatar
    ? <img src={character.avatar} alt="" />
    : <span style={{ fontSize: size * 0.45 }}>{initial}</span>
  return <span className={`avatar ${ring ? `ring ${ring}` : ''}`} style={{ '--size': `${size}px` }}>{picture}</span>
}

export function Name({ character }) {
  if (!character) return <span className="name muted">compte supprimé</span>
  return (
    <button type="button" className="name" onClick={() => go(`u/${character.username}`)}>
      {character.username}{character.verified && <Verified />}
    </button>
  )
}

export const Verified = () => <MdVerified className="verified" title="Compte vérifié" />

// Texte avec @mentions cliquables et #hashtags colorés.
// Sans `links`, les mentions sont colorées mais pas cliquables (aperçus).
export function RichText({ text, links = true }) {
  const { characters } = useSession()
  const pattern = new RegExp(`${MENTION.source}|#[\\p{L}\\d_]+`, 'giu')
  const parts = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(last, match.index))
    const target = match[1] && characters.find((c) => c.username === match[1].toLowerCase())
    parts.push(target
      ? links
        ? <a key={match.index} className="tag" href={`#/u/${target.username}`}>{match[0]}</a>
        : <span key={match.index} className="tag">{match[0]}</span>
      : match[0][0] === '#' ? <span key={match.index} className="tag">{match[0]}</span> : match[0])
    last = match.index + match[0].length
  }
  parts.push(text.slice(last))
  return <span className="rich">{parts}</span>
}

export function Modal({ title, close, children, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref} className={`modal ${className}`} aria-label={title}
      onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); close() } }}
      onMouseDown={(e) => e.target === ref.current && close()}
    >
      <div className="modal-body">
        {title && (
          <header className="modal-head">
            <h2>{title}</h2>
            <button type="button" className="icon" onClick={close} aria-label="Fermer"><FiX /></button>
          </header>
        )}
        {children}
      </div>
    </dialog>
  )
}

export function CharacterRow({ character, children, onClick, detail }) {
  return (
    <div className="row">
      <button type="button" className="row-main" onClick={onClick || (() => go(`u/${character.username}`))}>
        <Avatar character={character} size={44} />
        <span className="row-text">
          <strong>{character.username}{character.verified && <Verified />}</strong>
          <span className="muted">{detail ?? character.displayName}</span>
        </span>
      </button>
      {children}
    </div>
  )
}

export const Spinner = () => <div className="spinner" role="status" aria-label="Chargement" />

export function Empty({ title, children }) {
  return <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}</div>
}

// Appelle `load` quand le bas de la liste approche. À monter avec
// key={posts.length} pour enchaîner si la page ne remplit pas l'écran.
export function LoadMore({ load }) {
  const ref = useRef(null)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && load(), { rootMargin: '600px' })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [load])
  return <div ref={ref}><Spinner /></div>
}
