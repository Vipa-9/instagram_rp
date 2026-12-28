import { FaThumbtack } from 'react-icons/fa'
import { FiCopy, FiHeart, FiMessageCircle } from 'react-icons/fi'
import { go } from '../router'
import { Empty, LoadMore } from './ui'

// `pinned` : publications épinglées, montrées en premier.
export function PostGrid({ feed: { posts, done, error, load }, pinned = [], empty }) {
  const first = new Set(pinned.map((p) => p.id))
  return (
    <>
      <div className="grid">
        {[...pinned, ...posts.filter((p) => !first.has(p.id))].map((post) => (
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
      {done && !error && posts.length === 0 && <Empty title={empty} />}
    </>
  )
}
