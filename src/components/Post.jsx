import { useRef, useState } from 'react'
import { FiChevronLeft, FiChevronRight, FiHeart, FiMessageCircle, FiMoreHorizontal, FiSend } from 'react-icons/fi'
import { FaHeart } from 'react-icons/fa'
import { addComment, deletePost, editCaption, pin, toggleLike, unpin } from '../data'
import { announce } from '../feed'
import { ago, plural } from '../format'
import { photoUrl } from '../images'
import { closeOverlay, go } from '../router'
import { useSession } from '../session-context'
import { Create } from './Create'
import { MentionInput } from './MentionInput'
import { Avatar, CharacterRow, Modal, Name, RichText } from './ui'

function Slide({ photoId, thumb, near }) {
  const [state, setState] = useState('loading')
  if (!near) return <div className="slide" />
  if (state === 'failed') return <div className="slide"><p className="muted">Photo indisponible</p></div>
  return (
    <div className="slide">
      {thumb && state === 'loading' && <img src={thumb} alt="" className="blurred" />}
      <img
        src={photoUrl(photoId)} alt="" draggable="false" className="photo"
        onLoad={() => setState('ready')} onError={() => setState('failed')}
      />
    </div>
  )
}

export function Carousel({ post, onDoubleClick }) {
  const [index, setIndex] = useState(0)
  const track = useRef(null)
  const count = post.photos.length
  const move = (step) => track.current.scrollBy({ left: step * track.current.clientWidth, behavior: 'smooth' })
  return (
    <div
      className="carousel" style={{ '--ratio': post.ratio }}
      onDoubleClick={(e) => !e.target.closest('button') && onDoubleClick()} // deux appuis rapides sur une flèche n'aiment pas
    >
      <div
        className="track" ref={track}
        onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {post.photos.map((id, i) => (
          <Slide key={id} photoId={id} thumb={i === 0 ? post.thumb : null} near={i <= index + 1} />
        ))}
      </div>
      {count > 1 && (
        <>
          <span className="counter">{index + 1}/{count}</span>
          {index > 0 && <button type="button" className="arrow left" onClick={() => move(-1)} aria-label="Photo précédente"><FiChevronLeft /></button>}
          {index < count - 1 && <button type="button" className="arrow right" onClick={() => move(1)} aria-label="Photo suivante"><FiChevronRight /></button>}
          <span className="dots">{post.photos.map((id, i) => <i key={id} className={i === index ? 'on' : ''} />)}</span>
        </>
      )}
    </div>
  )
}

// « J'aime » affiché tout de suite, annulé si l'écriture échoue.
// eslint-disable-next-line react-refresh/only-export-components
export function useLike(post) {
  const { me, requireMe, attempt, byId, canInteract } = useSession()
  const allowed = canInteract(byId.get(post.authorId))
  const liked = Boolean(me && post.likes.includes(me.id))
  const like = async () => {
    const actor = allowed && requireMe()
    if (!actor) return
    announce(post.id, { likes: liked ? post.likes.filter((id) => id !== actor.id) : [...post.likes, actor.id] })
    if (!await attempt(() => toggleLike(post, actor, liked))) announce(post.id, { likes: post.likes })
  }
  return { liked, like, allowed }
}

export function PostActions({ post, onComment }) {
  const { say, byId, isHidden, me } = useSession()
  const { liked, like, allowed } = useLike(post)
  const [showLikes, setShowLikes] = useState(false)
  const [sharing, setSharing] = useState(null) // null, 'menu' ou 'story'
  // Une story montrerait un compte privé à d'autres que ses abonnés.
  const canShare = me && (post.authorId === me.id || byId.get(post.authorId)?.private === false)
  const copy = async () => {
    setSharing(null)
    const url = `${window.location.origin}${window.location.pathname}#/p/${post.authorId}/${post.id}`
    await navigator.clipboard.writeText(url).then(() => say('Lien copié.'), () => say(url))
  }
  return (
    <>
      <div className="actions">
        <button type="button" className="icon" onClick={like} disabled={!allowed} aria-label={liked ? 'Je n\'aime plus' : 'J\'aime'} aria-pressed={liked}>
          {liked ? <FaHeart className="liked" /> : <FiHeart />}
        </button>
        <button type="button" className="icon" onClick={onComment} disabled={!allowed} aria-label="Commenter"><FiMessageCircle /></button>
        <button type="button" className="icon" onClick={() => (canShare ? setSharing('menu') : copy())} aria-label={canShare ? 'Partager' : 'Copier le lien'}><FiSend /></button>
      </div>
      <div className="post-counts">
        {post.likes.length > 0 && <button type="button" onClick={() => setShowLikes(true)}>{plural(post.likes.length, 'J\'aime', 'J\'aime')}</button>}
        {post.commentCount > 0 && <button type="button" onClick={onComment}>{plural(post.commentCount, 'commentaire')}</button>}
      </div>
      {sharing === 'menu' && (
        <Modal close={() => setSharing(null)} className="menu">
          <button type="button" onClick={() => setSharing('story')}>Ajouter à ta story</button>
          <button type="button" onClick={copy}>Copier le lien</button>
          <button type="button" onClick={() => setSharing(null)}>Annuler</button>
        </Modal>
      )}
      {sharing === 'story' && <Create shared={post} close={() => setSharing(null)} />}
      {showLikes && (
        <Modal title="J'aime" close={() => setShowLikes(false)}>
          <div className="list">
            {post.likes.filter((id) => !isHidden(id)).map((id) => byId.get(id)).filter(Boolean).map((c) => <CharacterRow key={c.id} character={c} />)}
          </div>
        </Modal>
      )}
    </>
  )
}

export function PostHeader({ post }) {
  const { byId, canEdit } = useSession()
  const [menu, setMenu] = useState(false)
  const author = byId.get(post.authorId)
  return (
    <header className="post-head">
      <Avatar character={author} />
      <div className="post-who"><Name character={author} /><span className="muted">· {ago(post.createdAt)}</span></div>
      {canEdit(post.authorId) && (
        <button type="button" className="icon" onClick={() => setMenu(true)} aria-label="Options"><FiMoreHorizontal /></button>
      )}
      {menu && <PostMenu post={post} close={() => setMenu(false)} />}
    </header>
  )
}

function PostMenu({ post, close }) {
  const { attempt, byId } = useSession()
  const author = byId.get(post.authorId)
  const pinned = Boolean(author?.pinned?.includes(post.id))
  const [step, setStep] = useState('menu')
  const [caption, setCaption] = useState(post.caption)
  const [busy, setBusy] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => editCaption(post, caption), 'Légende modifiée.')) {
      announce(post.id, { caption: caption.trim() })
      close()
    } else setBusy(false)
  }
  const togglePin = async () => {
    setBusy(true)
    if (await attempt(() => (pinned ? unpin(post) : pin(post, author)), pinned ? 'Publication désépinglée.' : 'Publication épinglée sur le profil.')) close()
    else setBusy(false)
  }
  const remove = async () => {
    setBusy(true)
    if (await attempt(() => deletePost(post, pinned), 'Publication supprimée.')) {
      announce(post.id, null)
      if (window.location.hash.startsWith('#/p/')) closeOverlay()
      else close()
    } else setBusy(false)
  }

  if (step === 'edit') {
    return (
      <Modal title="Modifier la légende" close={close}>
        <form className="form" onSubmit={save}>
          <MentionInput multiline rows={5} maxLength={2200} value={caption} onChange={setCaption} label="Légende" />
          <button className="primary" disabled={busy}>Enregistrer</button>
        </form>
      </Modal>
    )
  }
  return (
    <Modal close={close} className="menu">
      {step === 'delete' ? (
        <>
          <p>Supprimer cette publication et ses commentaires ? C'est définitif.</p>
          <button type="button" className="danger" onClick={remove} disabled={busy}>Supprimer</button>
        </>
      ) : (
        <>
          <button type="button" onClick={togglePin} disabled={busy}>{pinned ? 'Désépingler du profil' : 'Épingler sur le profil'}</button>
          <button type="button" onClick={() => setStep('edit')}>Modifier la légende</button>
          <button type="button" className="danger" onClick={() => setStep('delete')}>Supprimer</button>
        </>
      )}
      <button type="button" onClick={close}>Annuler</button>
    </Modal>
  )
}

export function Caption({ post }) {
  const { byId } = useSession()
  const [open, setOpen] = useState(false)
  if (!post.caption) return null
  const long = post.caption.length > 180 || post.caption.split('\n').length > 3
  return (
    <div className="caption">
      <Name character={byId.get(post.authorId)} />{' '}
      <RichText text={long && !open ? `${post.caption.split('\n').slice(0, 3).join('\n').slice(0, 180)}… ` : post.caption} />
      {long && !open && <button type="button" className="muted" onClick={() => setOpen(true)}>plus</button>}
    </div>
  )
}

export function CommentForm({ post, replyTo, onSent, inputRef }) {
  const { me, attempt, characters, byId, canInteract } = useSession()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  if (!canInteract(byId.get(post.authorId))) {
    return <p className="comment-form muted">Seuls les abonnés acceptés peuvent aimer ou commenter.</p>
  }
  if (!me) return null
  const send = async (e) => {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    if (await attempt(() => addComment(post, me, text, replyTo, characters))) {
      setText('')
      announce(post.id, { commentCount: post.commentCount + 1 })
      onSent?.()
    }
    setBusy(false)
  }
  return (
    <form className="comment-form" onSubmit={send}>
      <MentionInput
        ref={inputRef} value={text} onChange={setText} maxLength={1000} label="Commentaire"
        placeholder={replyTo ? 'Ta réponse…' : 'Ajouter un commentaire…'}
      />
      {text.trim() && <button className="link" disabled={busy}>Publier</button>}
    </form>
  )
}

export function PostCard({ post }) {
  const { liked, like } = useLike(post)
  const open = () => go(`p/${post.authorId}/${post.id}`)
  return (
    <article className="post">
      <PostHeader post={post} />
      <Carousel post={post} onDoubleClick={() => !liked && like()} />
      <PostActions post={post} onComment={open} />
      <Caption post={post} />
      <CommentForm post={post} />
    </article>
  )
}
