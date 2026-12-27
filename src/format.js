const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' })
const withYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

export function ago(timestamp) {
  if (!timestamp) return 'maintenant'
  const minutes = Math.floor((Date.now() - timestamp.toMillis()) / 60_000)
  if (minutes < 1) return 'maintenant'
  if (minutes < 60) return `${minutes} min`
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)} j`
  return `${Math.floor(minutes / 10_080)} sem`
}

export function longDate(timestamp) {
  const date = timestamp ? timestamp.toDate() : new Date()
  return (date.getFullYear() === new Date().getFullYear() ? dayMonth : withYear).format(date)
}

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`
