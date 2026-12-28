import { useEffect, useState } from 'react'
import { onSnapshot } from 'firebase/firestore'
import { acceptFollower, getStory, markRead, notificationsQuery, removeFollow, requestsQuery, rows } from '../data'
import { ago } from '../format'
import { go } from '../router'
import { useSession } from '../session-context'
import { CharacterRow, Empty, Spinner } from './ui'

const TEXTS = {
  like: 'a aimé ta publication.',
  comment: 'a commenté ta publication.',
  reply: 'a répondu à ton commentaire.',
  mention: 't\'a mentionné(e).',
  commentMention: 't\'a mentionné(e) en commentaire.',
  storyMention: 't\'a mentionné(e) dans sa story.',
  storyShare: 'a partagé ta publication dans sa story.',
  storyLike: 'a aimé ta story.',
  follow: 's\'est abonné(e) à ton compte.',
  accept: 'a accepté ta demande.',
}

export function ActivityPage({ openStories }) {
  const { me, byId, isHidden, attempt, say } = useSession()
  const [items, setItems] = useState(null)
  const [requests, setRequests] = useState([])
  const cid = me?.id

  useEffect(() => {
    if (!cid) return
    // `fresh` garde la surbrillance des nouveautés pendant la visite.
    const fresh = new Set()
    const stops = [
      onSnapshot(notificationsQuery(cid), (snap) => {
        const list = rows(snap)
        list.filter((n) => !n.read).forEach((n) => fresh.add(n.id))
        setItems(list.map((n) => ({ ...n, fresh: fresh.has(n.id) })))
        markRead(cid, list).catch(console.error)
      }, () => setItems([])),
      onSnapshot(requestsQuery(cid), (snap) => setRequests(rows(snap)), console.error),
    ]
    return () => stops.forEach((stop) => stop())
  }, [cid])

  const open = async (n) => {
    if (n.storyId) {
      const author = n.type === 'storyLike' ? cid : n.from
      const story = await getStory(author, n.storyId)
      if (story) return openStories([{ cid: author, stories: [story] }], 0)
      say('Cette story n\'est pas disponible.')
    }
    go(n.postId ? `p/${n.postAuthor}/${n.postId}` : `u/${byId.get(n.from).username}`)
  }

  if (!me) return <Empty title="Activité">Choisis d'abord un personnage.</Empty>
  const shown = items?.filter((n) => byId.has(n.from) && !isHidden(n.from))
  const pending = requests.filter((r) => byId.has(r.id))
  return (
    <div className="narrow">
      <h1 className="page-title">Activité</h1>
      {pending.length > 0 && <h2 className="section">Demandes d'abonnement</h2>}
      {pending.map((r) => (
        <CharacterRow key={r.id} character={byId.get(r.id)}>
          <button type="button" className="primary" onClick={() => attempt(() => acceptFollower(cid, r.id))}>Accepter</button>
          <button type="button" className="secondary" onClick={() => attempt(() => removeFollow(r.id, cid))}>Refuser</button>
        </CharacterRow>
      ))}
      {items === null && <Spinner />}
      {shown?.length === 0 && pending.length === 0 && <Empty title="Rien de neuf" />}
      {shown?.map((n) => (
        <div key={n.id} className={n.fresh ? 'fresh' : ''}>
          <CharacterRow
            character={byId.get(n.from)} detail={`${TEXTS[n.type]} ${ago(n.createdAt)}`}
            onClick={() => open(n)}
          />
        </div>
      ))}
    </div>
  )
}
