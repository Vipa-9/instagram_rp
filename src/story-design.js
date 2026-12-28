// Décor d'une story : la photo et le fond sont fondus dans une seule image 9:16,
// les textes restent à part (mentions cliquables) et sont placés en fraction du
// cadre, donc au même endroit sur téléphone et sur ordinateur.

import './story-fonts'

export const STORY_RATIO = 9 / 16
const MAX_LAYERS = 15
export const MAX_TEXT = 200

export const FONTS = {
  classique: { label: 'Classique', family: '\'Inter\', sans-serif', weight: 600 },
  elegante: { label: 'Élégante', family: '\'Playfair Display\', serif', weight: 600 },
  signature: { label: 'Signature', family: '\'Grand Hotel\', cursive', weight: 400 },
  manuscrite: { label: 'Manuscrite', family: '\'Caveat\', cursive', weight: 700 },
  affiche: { label: 'Affiche', family: '\'Bebas Neue\', sans-serif', weight: 400 },
  machine: { label: 'Machine', family: '\'Courier Prime\', monospace', weight: 700 },
}
export const BOXES = { aucun: 'Sans fond', plein: 'Fond plein', voile: 'Fond léger' }
export const ALIGNS = { left: 'Gauche', center: 'Centre', right: 'Droite' }
export const COLORS = [
  '#ffffff', '#000000', '#e5383b', '#f48c06', '#ffd166', '#52b788', '#4cc9f0', '#3a5bd9', '#9d4edd', '#ff7eb6', '#c9a227', '#7f5539',
]

const limit = (value, min, max) => Math.min(max, Math.max(min, value))
const between = (value, min, max, fallback) => (Number.isFinite(value) ? limit(value, min, max) : fallback)
const known = (value, choices, fallback) => (Object.hasOwn(choices, value) ? value : fallback)

// Place d'une publication partagée ; `size` est sa largeur.
export const CARD = { x: 0.5, y: 0.5, size: 0.7, angle: 0 }
export const SIZE = { text: [0.025, 0.4], photo: [0.2, 6], card: [0.3, 1] }

// Remet une couche dans les limites. Sert aussi à lire une story : son contenu
// vient d'un autre joueur, rien n'est repris sans contrôle.
export function cleanLayer(layer) {
  return {
    text: String(layer.text ?? '').slice(0, MAX_TEXT),
    x: between(layer.x, 0, 1, 0.5),
    y: between(layer.y, 0, 1, 0.5),
    size: between(layer.size, ...SIZE.text, 0.07),
    angle: between(layer.angle, -180, 180, 0),
    font: known(layer.font, FONTS, 'classique'),
    color: /^#[0-9a-f]{6}$/i.test(layer.color) ? layer.color : '#ffffff',
    box: known(layer.box, BOXES, 'aucun'),
    align: known(layer.align, ALIGNS, 'center'),
  }
}

export const newLayer = (change) => ({ id: crypto.randomUUID(), ...cleanLayer({}), ...change })
export const canAddLayer = (layers) => layers.length < MAX_LAYERS

// `card` : publication partagée, { cid, pid, x, y, size, angle }, rangée devant les textes.
export const writeDesign = (layers, card) => JSON.stringify([
  ...(card ? [card] : []),
  ...layers.filter((l) => l.text.trim()).map((l) => ({ ...cleanLayer(l), text: l.text.trim() })),
])

const isId = (id) => typeof id === 'string' && /^[A-Za-z0-9]{10,40}$/.test(id)

export function readDesign(json) {
  try {
    const list = JSON.parse(json || '[]')
    const card = list.find((l) => isId(l.cid) && isId(l.pid))
    return {
      layers: list.filter((l) => l !== card).slice(0, MAX_LAYERS).map(cleanLayer),
      card: card && {
        cid: card.cid, pid: card.pid, x: between(card.x, 0, 1, 0.5), y: between(card.y, 0, 1, 0.5),
        size: between(card.size, ...SIZE.card, CARD.size), angle: between(card.angle, -180, 180, 0),
      },
    }
  } catch {
    return { layers: [] }
  }
}

// Noir ou blanc, selon ce qui se lit le mieux sur `color`.
function contrast(color) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
  return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#000000' : '#ffffff'
}

// Toutes les tailles sont en cqw (centièmes de la largeur du cadre).
export function layerStyle(layer) {
  const { family, weight } = FONTS[layer.font]
  const solid = layer.box === 'plein'
  return {
    left: `${layer.x * 100}%`, top: `${layer.y * 100}%`, transform: `translate(-50%, -50%) rotate(${layer.angle}deg)`,
    fontFamily: family, fontWeight: weight, fontSize: `${layer.size * 100}cqw`, textAlign: layer.align,
    color: solid ? contrast(layer.color) : layer.color,
    '--box': solid ? layer.color : layer.box === 'voile' ? (contrast(layer.color) === '#000000' ? '#0000008c' : '#ffffffa6') : 'transparent',
    textShadow: layer.box === 'aucun' ? '0 0 .25em rgb(0 0 0 / .35)' : 'none',
  }
}

// Les dimensions intérieures de la carte sont en em : elle grandit d'un bloc.
export const cardStyle = ({ x, y, size, angle }) => ({
  left: `${x * 100}%`, top: `${y * 100}%`, transform: `translate(-50%, -50%) rotate(${angle}deg)`, fontSize: `${size * 5}cqw`,
})

// ---------- Photo ----------

// Taille de la photo entière dans le cadre, en fraction de ses côtés.
export function photoSize(photo) {
  const relative = photo.width / photo.height / STORY_RATIO
  return { width: Math.min(1, relative), height: Math.min(1, 1 / relative) }
}
export const WHOLE = { x: 0.5, y: 0.5, size: 1, angle: 0 }
export function fillSize(photo) {
  const { width, height } = photoSize(photo)
  return Math.max(1 / width, 1 / height)
}

// ---------- Gestes ----------

const normalize = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180

// Applique un geste complet (depuis son début) à une photo ou un texte, avec un
// léger aimant sur le milieu du cadre et les angles droits.
export function transform(start, { dx = 0, dy = 0, scale = 1, turn = 0 }, [min, max]) {
  const magnet = (value) => (Math.abs(value - 0.5) < 0.015 ? 0.5 : value)
  const angle = normalize(start.angle + turn)
  const right = Math.round(angle / 90) * 90
  return {
    ...start,
    x: dx ? magnet(limit(start.x + dx, 0, 1)) : start.x,
    y: dy ? magnet(limit(start.y + dy, 0, 1)) : start.y,
    size: limit(start.size * scale, min, max),
    angle: turn && Math.abs(angle - right) < 4 ? normalize(right) : angle,
  }
}
