// Le site prévient le bot Discord, qui relit Firestore et met le salon à jour.
import { botUrl as published } from './bot-config'
import { auth, emulated } from './firebase'

const botUrl = emulated ? import.meta.env.VITE_BOT_URL ?? '' : published
export const hasBot = Boolean(botUrl)

async function call(body) {
  const token = await auth.currentUser.getIdToken()
  const response = await fetch(`${botUrl}/api/site`, {
    method: 'POST', keepalive: true, // part même si la page se ferme
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Bot Discord : ${response.status}`)
  return response.json()
}

// Le bot en panne ne doit jamais gêner le site : on n'attend pas la réponse.
function tell(body) {
  if (hasBot && auth.currentUser) call(body).catch(console.error)
}

export const tellNewPost = (cid, pid) => tell({ action: 'nouveau', cid, pid })
export const tellPost = (cid, pid) => tell({ action: 'post', cid, pid })
// Commentaire ajouté ou supprimé.
export const tellComment = (cid, pid, id) => tell({ action: 'commentaire', cid, pid, id })
// Story ajoutée ou supprimée.
export const tellStory = (cid, id) => tell({ action: 'story', cid, id })
export const tellCharacter = (cid) => tell({ action: 'perso', cid })

// Abonnement accepté, blocage ou déblocage : `cid` suit, bloque ou débloque `id`.
export const tellFollow = (cid, id) => tell({ action: 'abonnement', cid, id })
export const tellBlock = (cid, id) => tell({ action: 'blocage', cid, id })
export const tellUnblock = (cid, id) => tell({ action: 'deblocage', cid, id })

// J'aime et commentaires en rafale : un seul appel par publication.
const timers = new Map()
export function tellCounts(cid, pid) {
  clearTimeout(timers.get(pid))
  timers.set(pid, setTimeout(() => { timers.delete(pid); tellPost(cid, pid) }, 1500))
}

const unreachable = () => { throw new Error('Le bot Discord ne répond pas. Réessaie dans un instant.') }
export const getLinkCode = async () => (await call({ action: 'code' }).catch(unreachable)).code
export const unlinkDiscord = () => call({ action: 'delier' }).catch(unreachable)
