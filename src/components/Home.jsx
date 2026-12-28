import { useState } from 'react'
import { followedSources, publicSource } from '../data'
import { useFeed, usePostChanges } from '../feed'
import { useSession } from '../session-context'
import { PostCard } from './Post'
import { StoryTray } from './Stories'
import { Empty, LoadMore } from './ui'

export function Home({ openStories }) {
  const { me } = useSession()
  const [tab, setTab] = useState('all')
  return (
    <div className="home">
      <StoryTray openStories={openStories} />
      {me && (
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>Pour toi</button>
          <button type="button" role="tab" aria-selected={tab === 'followed'} onClick={() => setTab('followed')}>Abonnements</button>
        </div>
      )}
      <Feed key={tab} followedOnly={tab === 'followed'} />
    </div>
  )
}

function Feed({ followedOnly }) {
  const { me, following, byId, isHidden } = useSession()
  const { posts, done, error, load, patch } = useFeed(() => {
    const visible = [...(following || [])].filter(([, status]) => status === 'accepted').map(([id]) => byId.get(id)).filter(Boolean)
    if (me) visible.push(me)
    const ids = (hidden) => visible.filter((c) => c.private === hidden).map((c) => c.id)
    const hidden = followedSources(ids(true), 'private')
    return followedOnly
      ? [...followedSources(ids(false), 'public'), ...hidden]
      : [publicSource(), ...hidden]
  })
  usePostChanges(patch)
  const shown = posts.filter((p) => !isHidden(p.authorId))
  return (
    <>
      {shown.map((post) => <PostCard key={post.id} post={post} />)}
      {!done && <LoadMore key={posts.length} load={load} />}
      {error && <Empty title="Le fil n'a pas pu se charger">{error.message}</Empty>}
      {done && !error && shown.length === 0 && (
        <Empty title="Rien à voir pour l'instant">
          {followedOnly ? 'Abonne-toi à des comptes depuis Explorer.' : 'Les publications des comptes publics apparaîtront ici.'}
        </Empty>
      )}
    </>
  )
}
