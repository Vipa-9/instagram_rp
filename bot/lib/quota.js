// Prévient l'admin en message privé et les joueurs dans le salon quand le quota gratuit
// du jour de Firestore est épuisé. Firestore ne répond alors plus : ce sont les messages
// Discord eux-mêmes qui disent si l'alerte du jour est déjà partie, d'une instance
// Vercel à l'autre.
import { api } from './discord-api.js'
import { db } from './firebase.js'

const HOUR = 3_600_000
const TITLE = '⚠️ **Quota Firebase épuisé**'
const PAUSE = '⚠️ **Le site Instagram est en pause'
const isQuota = (error) => error?.code === 8 && /quota/i.test(error.message)

// « mercredi 30 décembre à 09:00 », heure de Bruxelles.
const backAt = (time) => new Intl.DateTimeFormat('fr-BE', {
  timeZone: 'Europe/Brussels', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
}).format(time).replace(' 1 ', ' 1er ')

// Le quota repart à minuit, heure du Pacifique.
const pacificHour = (time) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' }).format(time))
export function quotaDay(now = Date.now()) {
  let start = Math.floor(now / HOUR) * HOUR
  while (pacificHour(start) !== 0) start -= HOUR
  let end = start + HOUR
  while (pacificHour(end) !== 0) end += HOUR
  return { start, end }
}

// Un message par jour dans ce salon, quelle que soit l'instance : `title` sert à
// reconnaître celui du jour, `limit` dit jusqu'où le chercher.
async function sendDaily(channelId, title, text, { nonce, start, limit, neverEmpty }) {
  const recent = await api('GET', `/channels/${channelId}/messages?limit=${limit}`)
  // Sans ce droit, Discord renvoie une liste vide : l'annonce partirait à chaque erreur.
  if (neverEmpty && !recent.length) throw new Error('Salon vide, ou droit « Voir les anciens messages » manquant : pas d\'annonce.')
  if (recent.some((m) => m.content.startsWith(title) && Date.parse(m.timestamp) >= start)) return
  // Deux instances au même instant : Discord ne garde qu'un message par `nonce`,
  // tous salons confondus, d'où un `nonce` différent pour chaque annonce.
  await api('POST', `/channels/${channelId}/messages`, { content: `${title}${text}`, nonce: `${nonce}-${start}`, enforce_nonce: true })
}

async function warnAdmin({ start, end }) {
  const recipient = process.env.DISCORD_ADMIN_ID
  if (!recipient) throw new Error('DISCORD_ADMIN_ID n\'est pas renseigné : personne n\'est prévenu en privé.')
  const { id } = await api('POST', '/users/@me/channels', { recipient_id: recipient })
  await sendDaily(id, TITLE, `\nLe site et le bot ne peuvent plus lire la base. Retour prévu : ${backAt(end)} (heure de Bruxelles).\nLes stories et publications faites d'ici là ne seront pas annoncées sur Discord.`, { nonce: 'quota', start, limit: 20 })
}

// L'annonce aux joueurs.
export const pauseText = (end) => ` jusqu'au ${backAt(end)}.**
On a atteint la limite gratuite du jour. Vos comptes et vos publications ne sont pas perdus.
D'ici là, évitez de publier, de mettre des stories ou de recharger le site : le bot n'annoncerait rien. Gardez vos posts prêts pour le retour du site !`

const warnPlayers = ({ start, end }) =>
  sendDaily(process.env.DISCORD_CHANNEL_ID, PAUSE, pauseText(end), { nonce: 'pause', start, limit: 100, neverEmpty: true })

// Les deux messages sont indépendants : si l'un échoue, l'autre part quand même.
const warnings = [warnAdmin, warnPlayers]
const warned = new Map() // message -> début du jour déjà signalé par cette instance

export async function warnQuota(error) {
  if (!isQuota(error)) return
  const day = quotaDay()
  await Promise.all(warnings.map(async (warn) => {
    if (warned.get(warn) === day.start) return
    warned.set(warn, day.start)
    try {
      await warn(day)
    } catch (failure) {
      warned.delete(warn) // on réessaiera à la prochaine erreur
      console.error('[quota] alerte non envoyée', failure)
    }
  }))
}

// Une seule lecture, qui échoue si le quota est épuisé : l'alerte part alors même si
// personne n'utilise le bot.
export async function checkQuota() {
  try {
    await db.doc('discordThreads/abonnements').get()
  } catch (error) {
    await warnQuota(error)
    throw error
  }
}
