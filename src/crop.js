// Cadrage d'une photo dans un cadre de proportion `ratio` (largeur / hauteur).
// Une vue vaut { zoom, x, y } : zoom 1 = photo entière, x et y = point de la
// photo placé au centre du cadre (de 0 à 1). Le cadre mesure ratio × 1.

export const MIN_RATIO = 9 / 16
export const MAX_RATIO = 1.91
export const clampRatio = (ratio) => Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio))

const limit = (value, min, max) => Math.min(max, Math.max(min, value))
const photoRatio = (photo) => photo.width / photo.height

// Zoom à partir duquel la photo remplit tout le cadre.
export function fillZoom(photo, ratio) {
  const relative = photoRatio(photo) / ratio
  return Math.max(relative, 1 / relative)
}
export const maxZoom = (photo, ratio) => fillZoom(photo, ratio) * 4

// Taille de la photo zoomée, dans l'unité du cadre.
function size(photo, ratio, zoom) {
  const height = Math.min(1, ratio / photoRatio(photo)) * zoom
  return { width: height * photoRatio(photo), height }
}

// Empêche de sortir de la photo ; une dimension plus petite que le cadre reste centrée.
export function clampView(view, photo, ratio) {
  const zoom = limit(view.zoom, 1, maxZoom(photo, ratio))
  const { width, height } = size(photo, ratio, zoom)
  const halfX = Math.min(0.5, ratio / width / 2)
  const halfY = Math.min(0.5, 1 / height / 2)
  return { zoom, x: limit(view.x, halfX, 1 - halfX), y: limit(view.y, halfY, 1 - halfY) }
}

// Déplacement en fraction de la hauteur du cadre.
export function pan(view, photo, ratio, dx, dy) {
  const { width, height } = size(photo, ratio, view.zoom)
  return clampView({ ...view, x: view.x - dx / width, y: view.y - dy / height }, photo, ratio)
}

// Zoome en gardant sous le doigt le point situé à (px, py) du centre du cadre.
export function zoomTo(view, photo, ratio, target, px = 0, py = 0) {
  const zoom = limit(target, 1, maxZoom(photo, ratio))
  const before = size(photo, ratio, view.zoom)
  const after = size(photo, ratio, zoom)
  return clampView({
    zoom,
    x: view.x + px / before.width - px / after.width,
    y: view.y + py / before.height - py / after.height,
  }, photo, ratio)
}

// Position de la photo dans le cadre, en pourcentages CSS.
export function placement(view, photo, ratio) {
  const { width, height } = size(photo, ratio, view.zoom)
  return {
    width: `${(width / ratio) * 100}%`, height: `${height * 100}%`,
    left: `${(0.5 - (view.x * width) / ratio) * 100}%`, top: `${(0.5 - view.y * height) * 100}%`,
  }
}

// Partie visible de la photo, en pixels de l'original.
export function cropRect(view, photo, ratio) {
  const { width, height } = size(photo, ratio, view.zoom)
  const w = Math.min(1, ratio / width)
  const h = Math.min(1, 1 / height)
  return {
    x: (view.x - w / 2) * photo.width, y: (view.y - h / 2) * photo.height,
    width: w * photo.width, height: h * photo.height,
  }
}
