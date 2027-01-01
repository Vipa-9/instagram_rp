// Lancé par Vercel toutes les 30 minutes (voir vercel.json), sans adresse publique :
// vérifie que le quota Firebase n'est pas épuisé.
import { handleSchedule } from '@vercel/schedules'
import { checkQuota } from '../lib/quota.js'

export const POST = handleSchedule(checkQuota)
