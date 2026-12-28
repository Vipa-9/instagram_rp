import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { FiAtSign, FiSmile, FiTrash2, FiType } from 'react-icons/fi'
import {
  ALIGNS, BOXES, COLORS, FONTS, MAX_TEXT, SIZE, WHOLE, canAddLayer, fillSize, newLayer, photoSize, transform,
} from '../story-design'
import { MentionInput } from './MentionInput'
import { PostSticker } from './SharedPost'
import { StoryLayers } from './StoryLayers'

const EMOJIS = ['❤️', '✨', '🔥', '😂', '😍', '🥂', '👑', '💋', '🌹', '🎉', '😭', '🤫', '👀', '💔', '🖤', '🕯️', '📸', '🎶', '☕', '🌙', '☀️', '❄️', '🏍️', '🩰']

function Choices({ label, options, value, pick }) {
  return (
    <div className="formats" role="group" aria-label={label}>
      {Object.entries(options).map(([key, name]) => (
        <button type="button" key={key} aria-pressed={value === key} onClick={() => pick(key)}>{name}</button>
      ))}
    </div>
  )
}

function Palette({ value, pick }) {
  return (
    <div className="palette" role="group" aria-label="Couleur">
      {COLORS.map((c) => (
        <button type="button" key={c} style={{ background: c }} aria-label={`Couleur ${c}`} aria-pressed={value === c} onClick={() => pick(c)} />
      ))}
      <input type="color" aria-label="Autre couleur" title="Autre couleur" value={/^#/.test(value) ? value : '#888888'} onChange={(e) => pick(e.target.value)} />
    </div>
  )
}

// `design` : { place, background, layers, post }. background vaut 'flou' ou une couleur.
// `post` : publication partagée ; `place` place alors sa carte, à la place de la photo.
export function StoryEditor({ photo, design, onChange }) {
  const [selected, setSelected] = useState(null) // id d'un texte, ou null = la photo
  const [emojis, setEmojis] = useState(false)
  const stage = useRef(null)
  const input = useRef(null)
  const gesture = useRef({ pointers: new Map() })
  const latest = useRef(design)
  useEffect(() => { latest.current = design }, [design])

  const { place, background, layers, post } = design
  const main = post ? SIZE.card : SIZE.photo
  const layer = layers.find((l) => l.id === selected)
  const item = layer ?? place

  const change = (part) => {
    latest.current = { ...latest.current, ...part }
    onChange(latest.current)
  }
  const get = (id) => latest.current.layers.find((l) => l.id === id) ?? latest.current.place
  const set = (id, next) => (latest.current.layers.some((l) => l.id === id)
    ? change({ layers: latest.current.layers.map((l) => (l.id === id ? { ...l, ...next } : l)) })
    : change({ place: { ...latest.current.place, ...next } }))
  const bounds = (id) => (latest.current.layers.some((l) => l.id === id) ? SIZE.text : main)

  const add = (text, extra) => {
    if (!canAddLayer(layers)) return
    const created = newLayer({ text, y: 0.3 + (layers.length % 5) * 0.1, ...extra })
    // Affiché tout de suite : un téléphone n'ouvre le clavier que pendant l'appui.
    flushSync(() => {
      change({ layers: [...layers, created] })
      setSelected(created.id)
      setEmojis(false)
    })
    if (!extra) input.current.focus()
  }
  const remove = () => {
    change({ layers: layers.filter((l) => l.id !== selected) })
    setSelected(null)
  }

  // ---------- Gestes : un doigt déplace, deux doigts agrandissent et tournent ----------
  const restart = () => {
    const g = gesture.current
    g.from = [...g.pointers.values()].slice(0, 2)
    g.start = get(g.target)
  }
  const down = (e) => {
    const g = gesture.current
    if (!g.pointers.size) {
      g.target = e.target.closest('[data-layer]')?.dataset.layer ?? null
      g.moved = false
      g.again = g.target && g.target === selected
      setSelected(g.target)
    }
    stage.current.setPointerCapture(e.pointerId)
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    restart()
  }
  const move = (e) => {
    const g = gesture.current
    if (!g.pointers.has(e.pointerId)) return
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const now = [...g.pointers.values()].slice(0, 2)
    const middle = (list, axis) => list.reduce((sum, p) => sum + p[axis], 0) / list.length
    const [dx, dy] = ['x', 'y'].map((axis) => middle(now, axis) - middle(g.from, axis))
    if (!g.moved && now.length === 1 && Math.hypot(dx, dy) < 4) return
    g.moved = true
    const box = stage.current.getBoundingClientRect()
    const step = { dx: dx / box.width, dy: dy / box.height }
    if (now.length === 2) {
      const gap = ([p, q]) => Math.max(1, Math.hypot(p.x - q.x, p.y - q.y))
      const direction = ([p, q]) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI
      step.scale = gap(now) / gap(g.from)
      step.turn = direction(now) - direction(g.from)
    }
    set(g.target, transform(g.start, step, bounds(g.target)))
  }
  const up = (e) => {
    const g = gesture.current
    if (!g.pointers.delete(e.pointerId)) return
    if (g.pointers.size) restart()
    else if (!g.moved && g.again) input.current?.focus() // toucher un texte déjà choisi : l'écrire
  }

  const wheel = useRef(null)
  useEffect(() => {
    wheel.current = (e) => {
      e.preventDefault()
      set(selected, transform(get(selected), { scale: Math.exp(-e.deltaY / 500) }, bounds(selected)))
    }
  })
  useEffect(() => {
    const element = stage.current
    const listen = (e) => wheel.current(e)
    element.addEventListener('wheel', listen, { passive: false })
    return () => element.removeEventListener('wheel', listen)
  }, [])

  const keyDown = (e) => {
    const step = { ArrowLeft: { dx: -0.02 }, ArrowRight: { dx: 0.02 }, ArrowUp: { dy: -0.02 }, ArrowDown: { dy: 0.02 } }[e.key]
    if (!step) return
    e.preventDefault()
    set(selected, transform(item, step, bounds(selected)))
  }

  const [min, max] = layer ? SIZE.text : main
  const full = photoSize(photo)

  return (
    <div className="story-editor">
      <div className="crop-stage">
        <div
          ref={stage} className="story-frame editing" tabIndex={0} role="group" aria-label="Aperçu : flèches pour déplacer l'élément choisi"
          style={{ background: background === 'flou' ? '#222' : background }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keyDown}
        >
          {background === 'flou' && <img src={photo.blur} alt="" className="story-blur" />}
          {post ? <PostSticker post={post} place={place} selected={!layer} /> : (
            <img
              src={photo.url} alt="" className={`story-photo ${layer ? '' : 'on'}`} draggable="false"
              style={{
                width: `${full.width * place.size * 100}%`, height: `${full.height * place.size * 100}%`,
                left: `${place.x * 100}%`, top: `${place.y * 100}%`, transform: `translate(-50%, -50%) rotate(${place.angle}deg)`,
              }}
            />
          )}
          <StoryLayers layers={layers} selected={selected} />
        </div>
      </div>

      <div className="story-tools">
        <div className="formats">
          <button type="button" onClick={() => add('')}><FiType /> Texte</button>
          <button type="button" onClick={() => add('@')}><FiAtSign /> Mention</button>
          <button type="button" aria-expanded={emojis} onClick={() => setEmojis(!emojis)}><FiSmile /> Emoji</button>
        </div>
        {emojis && (
          <div className="emojis">
            {EMOJIS.map((e) => <button type="button" key={e} onClick={() => add(e, { size: 0.2 })}>{e}</button>)}
          </div>
        )}
        {!canAddLayer(layers) && <p className="muted">Nombre maximum de textes atteint.</p>}

        {layer ? (
          <>
            <MentionInput
              key={layer.id} ref={input} multiline rows={2} maxLength={MAX_TEXT} value={layer.text} onChange={(text) => set(layer.id, { text })}
              label="Texte choisi" placeholder="Écris ici… @pseudo pour mentionner"
            />
            <div className="fonts" role="group" aria-label="Police">
              {Object.entries(FONTS).map(([key, f]) => (
                <button type="button" key={key} aria-pressed={layer.font === key} style={{ fontFamily: f.family, fontWeight: f.weight }} onClick={() => set(layer.id, { font: key })}>{f.label}</button>
              ))}
            </div>
            <Palette value={layer.color} pick={(color) => set(layer.id, { color })} />
            <Choices label="Fond du texte" options={BOXES} value={layer.box} pick={(box) => set(layer.id, { box })} />
            <Choices label="Alignement" options={ALIGNS} value={layer.align} pick={(align) => set(layer.id, { align })} />
          </>
        ) : (
          <>
            <p className="muted">Fais glisser la {post ? 'publication' : 'photo'} ou un texte. Touche un texte pour le modifier.</p>
            {!post && (
              <div className="formats" role="group" aria-label="Cadrage">
                <button type="button" onClick={() => change({ place: WHOLE })}>Photo entière</button>
                <button type="button" onClick={() => change({ place: { ...WHOLE, size: fillSize(photo) } })}>Remplir l'écran</button>
              </div>
            )}
            <div className="formats" role="group" aria-label="Fond">
              <button type="button" aria-pressed={background === 'flou'} onClick={() => change({ background: 'flou' })}>Fond flou</button>
            </div>
            <Palette value={background} pick={(color) => change({ background: color })} />
          </>
        )}
        <label className="zoom">
          <span>Taille</span>
          <input
            type="range" min={0} max={1} step={0.005} value={Math.log(item.size / min) / Math.log(max / min)}
            onChange={(e) => set(selected, { size: min * (max / min) ** Number(e.target.value) })}
          />
        </label>
        <label className="zoom">
          <span>Rotation</span>
          <input type="range" min={-180} max={180} step={1} value={item.angle} onChange={(e) => set(selected, { angle: Number(e.target.value) })} />
          <button type="button" className="link" onClick={() => set(selected, { angle: 0 })}>{Math.round(item.angle)}°</button>
        </label>
        {layer && (
          <div className="formats">
            <button type="button" className="danger" onClick={remove}><FiTrash2 /> Retirer</button>
            <button type="button" onClick={() => setSelected(null)}>Terminé</button>
          </div>
        )}
      </div>
    </div>
  )
}
