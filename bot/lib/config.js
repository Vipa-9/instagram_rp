const env = process.env

// Adresse du site, sans barre finale : elle sert aux liens et à filtrer les appels.
export const SITE_URL = (env.SITE_URL || 'https://vipa-9.github.io/instagram_rp').replace(/\/$/, '')

// Adresse publique du bot, fournie par Vercel : Discord y charge les avatars.
export const BOT_URL = env.BOT_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '')

// Mêmes valeurs publiques que src/cloudinary-config.js.
export const CLOUD_NAME = env.CLOUDINARY_CLOUD_NAME || 'p6cm6y1d'
export const UPLOAD_PRESET = env.CLOUDINARY_UPLOAD_PRESET || 'instagram_rp'

export const MAX_PHOTOS = 10
export const MAX_CAPTION = 2200
export const MAX_COMMENT = 1000

export const postUrl = (cid, pid) => `${SITE_URL}/#/p/${cid}/${pid}`
export const isId = (id) => typeof id === 'string' && /^[A-Za-z0-9]{10,40}$/.test(id)

// Erreur à montrer telle quelle au joueur.
export class UserError extends Error {}
