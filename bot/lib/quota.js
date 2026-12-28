// Prévient l'admin en message privé quand le quota gratuit du jour de Firestore est
// épuisé. Firestore ne répond alors plus : c'est la conversation Discord elle-même qui
// dit si l'alerte du jour est déjà partie, d'une instance Vercel à l'autre.
import { api } from './discord-api.js'

const HOUR = 3_600_000
const TITLE = '⚠️ **Quota Firebase épuisé**'
const isQuota = (error) => error?.code === 8 && /quota/i.test(error.message)

// Le quota repart à minuit, heure du Pacifique.
const pacificHour = (time) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(time))
export function quotaDay(now = Date.now()) {
  let start = Math.floor(now / HOUR) * HOUR
  while (pacificHour(start) !== 0) start -= HOUR
  let end = start + HOUR
  while (pacificHour(end) !== 0) end += HOUR
  return { start, end }
}

let warned = null // début du jour déjà signalé par cette instance

export async function warnQuota(error) {
  if (!isQuota(error)) return
  const { start, end } = quotaDay()
  if (warned === start) return
  warned = start
  try {
    const recipient = process.env.DISCORD_ADMIN_ID
    if (!recipient) throw new Error('DISCORD_ADMIN_ID n\'est pas renseigné : personne n\'est prévenu.')
    const { id } = await api('POST', '/users/@me/channels', { recipient_id: recipient })
    const recent = await api('GET', `/channels/${id}/messages?limit=20`)
    if (recent.some((m) => m.content.startsWith(TITLE) && Date.parse(m.timestamp) >= start)) return
    const back = new Intl.DateTimeFormat('fr-BE', {
      timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
    }).format(end)
    await api('POST', `/channels/${id}/messages`, {
      content: `${TITLE}\nLe site et le bot ne peuvent plus lire la base. Retour prévu : ${back} (heure de Bruxelles).\nLes stories et publications faites d'ici là ne seront pas annoncées sur Discord.`,
      // Deux instances au même instant : Discord ne garde qu'un message par `nonce`.
      nonce: `quota-${start}`, enforce_nonce: true,
    })
  } catch (failure) {
    warned = null // on réessaiera à la prochaine erreur
    console.error('[quota] alerte non envoyée', failure)
  }
}
