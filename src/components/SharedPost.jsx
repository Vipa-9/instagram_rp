import { useEffect, useState } from 'react'
import { getPost } from '../data'
import { photoUrl } from '../images'
import { useSession } from '../session-context'
import { cardStyle } from '../story-design'
import { Avatar, Verified } from './ui'

// Carte d'une publication partagée en story, posée sur un parent `.story-frame`.
export function PostSticker({ post, place, link = false, selected = false }) {
  const { byId } = useSession()
  const author = post && byId.get(post.authorId)
  const props = { className: `story-card ${selected ? 'on' : ''}`, style: cardStyle(place) }
  if (!author) return <div {...props}><p>Publication indisponible</p></div>
  const content = (
    <>
      <span className="story-card-head"><Avatar character={author} /><strong>{author.username}</strong>{author.verified && <Verified />}</span>
      <img src={photoUrl(post.photos[0])} alt="" draggable="false" style={{ aspectRatio: post.ratio }} />
    </>
  )
  return link
    ? <a {...props} href={`#/p/${post.authorId}/${post.id}`} draggable="false" aria-label={`Voir la publication de ${author.username}`}>{content}</a>
    : <div {...props}>{content}</div>
}

// La publication est relue à chaque affichage : supprimée, passée en privé ou d'un
// compte bloqué, elle disparaît aussi des stories qui la partagent.
export function SharedPost({ card, storyAuthor, link }) {
  const { byId, isHidden } = useSession()
  const { cid, pid } = card
  const [post, setPost] = useState(undefined)
  useEffect(() => {
    let alive = true
    getPost(cid, pid).then((found) => alive && setPost(found), () => alive && setPost(null))
    return () => { alive = false }
  }, [cid, pid])
  if (post === undefined) return null
  const author = byId.get(cid)
  const allowed = author && !isHidden(cid) && (!author.private || cid === storyAuthor)
  return <PostSticker post={allowed ? post : null} place={card} link={link} />
}
