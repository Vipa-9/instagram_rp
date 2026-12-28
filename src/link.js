// Lien d'un profil. Il est écrit par un joueur et public : seules les adresses
// http(s) passent, à l'enregistrement comme à l'affichage (et dans firestore.rules).

export const MAX_LINK = 1000

// Adresse complète, '' si le champ est vide, null si elle n'est pas valable.
export function cleanLink(text) {
  const value = text.trim()
  if (!value) return ''
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    const valid = url.hostname.includes('.') && !url.username && !url.password && url.href.length <= MAX_LINK
    return valid ? url.href : null
  } catch {
    return null
  }
}

// Sans texte choisi, le nom du site.
export function profileLink({ link, linkText }) {
  const href = cleanLink(String(link ?? ''))
  return href ? { href, text: linkText || new URL(href).hostname.replace(/^www\./, '') } : null
}
