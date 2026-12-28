import { useEffect, useRef } from 'react'
import { fillZoom, maxZoom, pan, placement, zoomTo } from '../crop'

// Cadre interactif : glisser pour déplacer, molette ou pincement pour zoomer.
// `round` : photo de profil, qui remplit toujours le cadre.
export function Cropper({ photo, ratio, view, onChange, round = false }) {
  const min = round ? fillZoom(photo, ratio) : 1
  const frame = useRef(null)
  const pointers = useRef(new Map())
  // Dernière vue connue : plusieurs gestes peuvent arriver entre deux rendus.
  const current = useRef(view)
  useEffect(() => { current.current = view }, [view])
  const change = (next) => {
    current.current = next.zoom < min ? zoomTo(next, photo, ratio, min) : next
    onChange(current.current)
  }

  // Position par rapport au centre du cadre, en fraction de sa hauteur.
  const locate = ({ x, y }) => {
    const box = frame.current.getBoundingClientRect()
    return [(x - box.left - box.width / 2) / box.height, (y - box.top - box.height / 2) / box.height]
  }

  const down = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const up = (e) => pointers.current.delete(e.pointerId)
  const move = (e) => {
    const before = [...pointers.current.values()].slice(0, 2)
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const after = [...pointers.current.values()].slice(0, 2)
    const middle = (list) => ({
      x: list.reduce((sum, p) => sum + p.x, 0) / list.length, y: list.reduce((sum, p) => sum + p.y, 0) / list.length,
    })
    const [a, b] = [middle(before), middle(after)]
    const { height } = frame.current.getBoundingClientRect()
    let next = pan(current.current, photo, ratio, (b.x - a.x) / height, (b.y - a.y) / height)
    if (after.length === 2) {
      const gap = ([p, q]) => Math.max(1, Math.hypot(p.x - q.x, p.y - q.y))
      next = zoomTo(next, photo, ratio, next.zoom * (gap(after) / gap(before)), ...locate(b))
    }
    change(next)
  }

  // React écoute la molette en mode passif : preventDefault y serait ignoré.
  const wheel = useRef(null)
  useEffect(() => {
    wheel.current = (e) => {
      e.preventDefault()
      change(zoomTo(current.current, photo, ratio, current.current.zoom * Math.exp(-e.deltaY / 500), ...locate({ x: e.clientX, y: e.clientY })))
    }
  })
  useEffect(() => {
    const element = frame.current
    const listen = (e) => wheel.current(e)
    element.addEventListener('wheel', listen, { passive: false })
    return () => element.removeEventListener('wheel', listen)
  }, [])

  const keyDown = (e) => {
    const step = { ArrowLeft: [0.05, 0], ArrowRight: [-0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key]
    if (!step) return
    e.preventDefault()
    change(pan(current.current, photo, ratio, ...step))
  }

  const max = maxZoom(photo, ratio)
  return (
    <>
      <div className="crop-stage">
        <div
          ref={frame} className={`crop ${round ? 'round' : ''}`} style={{ '--ratio': ratio }} tabIndex={0} role="group"
          aria-label="Cadrage : flèches pour déplacer la photo"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keyDown}
        >
          <img src={photo.url} alt="" draggable="false" style={placement(view, photo, ratio)} />
        </div>
      </div>
      <label className="zoom">
        <span>Zoom</span>
        {/* Échelle logarithmique : même effet au début et à la fin de la course. */}
        <input
          type="range" min={0} max={1} step={0.005} value={Math.max(0, Math.log(view.zoom / min) / Math.log(max / min))}
          onChange={(e) => change(zoomTo(view, photo, ratio, min * (max / min) ** Number(e.target.value)))}
        />
      </label>
    </>
  )
}
