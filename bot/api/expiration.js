// Lancé par Vercel toutes les 30 minutes (voir vercel.json), sans adresse publique :
// retire du salon les stories de plus de 24 h.
import { handleSchedule } from '@vercel/schedules'
import { expireStories } from '../lib/channel.js'

export const POST = handleSchedule(() => expireStories())
