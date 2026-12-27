import { FiCopy, FiHeart, FiMessageCircle } from 'react-icons/fi'
import { go } from '../router'
import { Empty, LoadMore } from './ui'

export function PostGrid({ feed: { posts, done, error, load }, empty }) {
  return (
    <>
      <div className="grid">
        {posts.map((post) => (
          <button type="button" key={post.id} onClick={() => go(`p/${post.authorId}/${post.id}`)} aria-label={`Publication : ${post.caption.slice(0, 80) || 'sans légende'}`}>
            <img src={post.thumb} alt="" />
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
