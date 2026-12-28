import { useCallback, useEffect, useRef, useState } from 'react'
import { onSnapshot } from 'firebase/firestore'
import { FiHeart, FiX } from 'react-icons/fi'
import { FaHeart } from 'react-icons/fa'
import { commentsQuery, deleteComment, postRefOf, rows, toggleCommentLike } from '../data'
import { announce, usePostChanges } from '../feed'
import { ago, plural } from '../format'
import { closeOverlay } from '../router'
import { useSession } from '../session-context'
import { Carousel, CommentForm, PostActions, PostHeader, useLike } from './Post'
import { Avatar, Empty, Modal, Name, RichText, Spinner } from './ui'

export function PostPage({ cid, pid, overlay = false }) {
  const { isHidden } = useSession()
  const [post, setPost] = useState(undefined) // null = supprimée ou privée
  useEffect(() => onSnapshot(
    postRefOf(cid, pid),
    (snap) => setPost(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    () => setPost(null),
  ), [cid, pid])

  const body = post === undefined ? <Spinner />
    : post === null || isHidden(cid) ? <Empty title="Publication indisponible">Elle a été supprimée, ou le compte est privé ou bloqué.</Empty>
      : <PostDetail post={post} setPost={setPost} />
  if (!overlay) return <div className="post-page">{body}</div>
  return (
    <Modal close={closeOverlay} className="post-modal">
      <button type="button" className="icon close" onClick={closeOverlay} aria-label="Fermer"><FiX /></button>
      {body}
    </Modal>
  )
}

function PostDetail({ post, setPost }) {
  const { byId, user, isHidden } = useSession()
  const { liked, like } = useLike(post)
  const [comments, setComments] = useState(null)
  const [replyTo, setReplyTo] = useState(null)
  const input = useRef(null)

  const patch = useCallback((id, change) => {
    if (change) setPost((p) => (p?.id === id ? { ...p, ...change } : p))
  }, [setPost])
  usePostChanges(patch)

  const { id, authorId } = post
  useEffect(() => onSnapshot(
    commentsQuery({ id, authorId }), (snap) => setComments(rows(snap)), () => setComments([]),
  ), [id, authorId])

  const list = (comments || []).filter((c) => !isHidden(c.authorId))
  const ids = new Set(list.map((c) => c.id))
  // Une réponse dont le commentaire d'origine a été supprimé remonte d'un niveau.
  const roots = list.filter((c) => !c.parentId || !ids.has(c.parentId))
  const reply = (comment) => { setReplyTo(comment); input.current?.focus() }

  return (
    <article className="detail">
      <Carousel post={post} onDoubleClick={() => !liked && like()} />
      <div className="detail-side">
        <PostHeader post={post} />
        <div className="comments">
          {post.caption && (
            <div className="comment">
              <Avatar character={byId.get(post.authorId)} />
              <div className="comment-text"><Name character={byId.get(post.authorId)} /> <RichText text={post.caption} /></div>
            </div>
          )}
          {comments === null && <Spinner />}
          {roots.map((root) => (
            <div key={root.id}>
              <Comment post={post} comment={root} reply={reply} />
              <div className="replies">
                {list.filter((c) => c.parentId === root.id).map((c) => <Comment key={c.id} post={post} comment={c} reply={reply} />)}
              </div>
            </div>
          ))}
          {comments?.length === 0 && !post.caption && <p className="muted center">Aucun commentaire.</p>}
        </div>
        <footer className="detail-foot">
          <PostActions post={post} onComment={() => input.current?.focus()} />
          {replyTo && (
            <p className="replying muted">
              Réponse à {byId.get(replyTo.authorId)?.username ?? 'un compte supprimé'}
              <button type="button" className="icon" onClick={() => setReplyTo(null)} aria-label="Annuler la réponse"><FiX /></button>
            </p>
          )}
          {user ? <CommentForm post={post} replyTo={replyTo} onSent={() => setReplyTo(null)} inputRef={input} />
            : <p className="comment-form"><a href="#/connexion">Connecte-toi</a>&nbsp;pour aimer ou commenter.</p>}
        </footer>
      </div>
    </article>
  )
}

function Comment({ post, comment, reply }) {
  const { byId, me, canEdit, canInteract, requireMe, attempt } = useSession()
  const allowed = canInteract(byId.get(post.authorId))
  const [confirming, setConfirming] = useState(false)
  const author = byId.get(comment.authorId)
  const liked = Boolean(me && comment.likes.includes(me.id))
  const like = () => {
    const actor = requireMe()
    if (actor) attempt(() => toggleCommentLike(post, comment, actor, liked))
  }
  const remove = async () => {
    if (await attempt(() => deleteComment(post, comment))) announce(post.id, { commentCount: post.commentCount - 1 })
  }
  return (
    <div className="comment">
      <Avatar character={author} />
      <div className="comment-text">
        <Name character={author} /> <RichText text={comment.text} />
        <div className="comment-meta muted">
          <span>{ago(comment.createdAt)}</span>
          {comment.likes.length > 0 && <span>{plural(comment.likes.length, 'J\'aime', 'J\'aime')}</span>}
          {me && allowed && <button type="button" onClick={() => reply(comment)}>Répondre</button>}
          {(canEdit(comment.authorId) || canEdit(post.authorId)) && (
            confirming
              ? <button type="button" className="danger" onClick={remove}>Confirmer</button>
              : <button type="button" onClick={() => setConfirming(true)}>Supprimer</button>
          )}
        </div>
      </div>
      <button type="button" className="icon small" onClick={like} disabled={!allowed} aria-label={liked ? 'Je n\'aime plus ce commentaire' : 'J\'aime ce commentaire'} aria-pressed={liked}>
        {liked ? <FaHeart className="liked" /> : <FiHeart />}
      </button>
    </div>
  )
}
