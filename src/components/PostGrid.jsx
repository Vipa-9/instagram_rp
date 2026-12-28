import { FaThumbtack } from 'react-icons/fa'
import { FiCopy, FiHeart, FiMessageCircle } from 'react-icons/fi'
import { go } from '../router'
import { useSession } from '../session-context'
import { Empty, LoadMore } from './ui'

// `pinned` : publications épinglées, montrées en premier.
export function PostGrid({ feed: { posts, done, error, load }, pinned = [], empty }) {
  const { isHidden } = useSession()
  const first = new Set(pinned.map((p) => p.id))
  const shown = [...pinned, ...posts.filter((p) => !first.has(p.id))].filter((p) => !isHidden(p.authorId))
  return (
    <>
      <div className="grid">
        {shown.map((post) => (
          <button type="button" key={post.id} onClick={() => go(`p/${post.authorId}/${post.id}`)} aria-label={`Publication${first.has(post.id) ? ' épinglée' : ''} : ${post.caption.slice(0, 80) || 'sans légende'}`}>
            <img src={post.thumb} alt="" />
            {first.has(post.id) && <FaThumbtack className="pinned" />}
            {post.photos.length > 1 && <FiCopy className="multiple" />}
            <span className="stats"><FiHeart /> {post.likes.length} <FiMessageCircle /> {post.commentCount}</span>
          </button>
        ))}
      </div>
      {!done && <LoadMore key={posts.length} load={load} />}
      {error && <Empty title="Chargement impossible">{error.message}</Empty>}
      {done && !error && shown.length === 0 && <Empty title={empty} />}
    </>
  )
}
