import { useRef } from 'react'
import { C } from './frames'

export const PRESETS = ['headline', 'subheadline', 'logo', 'legal']
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const MIN = 20
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// Draggable / resizable boxes drawn on a stage. Coordinates live in the 1920 working canvas.
export default function Boxes({ boxes, setBoxes, selected, setSelected, scale, interactive }) {
  const drag = useRef(null)

  const update = (id, patch) => setBoxes((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)))

  const start = (e, b, mode) => {
    if (!interactive) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setSelected(b.id)
    drag.current = { id: b.id, mode, sx: e.clientX, sy: e.clientY, o: { x: b.x, y: b.y, w: b.w, h: b.h } }
  }

  const move = (e) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.sx) / scale
    const dy = (e.clientY - d.sy) / scale
    let { x, y, w, h } = d.o
    if (d.mode === 'move') {
      x = clamp(x + dx, 0, C - w)
      y = clamp(y + dy, 0, C - h)
    } else {
      if (d.mode.includes('e')) w = clamp(w + dx, MIN, C - x)
      if (d.mode.includes('s')) h = clamp(h + dy, MIN, C - y)
      if (d.mode.includes('w')) { const nx = clamp(x + dx, 0, x + w - MIN); w += x - nx; x = nx }
      if (d.mode.includes('n')) { const ny = clamp(y + dy, 0, y + h - MIN); h += y - ny; y = ny }
    }
    update(d.id, { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })
  }

  const end = () => { drag.current = null }

  return boxes.map((b) => {
    const sel = interactive && selected === b.id
    const pad = Math.min(b.pad, b.w / 2, b.h / 2) * scale
    return (
      <div key={b.id} className={'box' + (sel ? ' sel' : '') + (interactive ? '' : ' static')}
        style={{ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale }}
        onPointerDown={(e) => start(e, b, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {pad > 0 && <div className="box-pad" style={{ inset: pad }} />}
        <span className="box-name">{b.name || 'box'}</span>
        {sel && HANDLES.map((h) => (
          <i key={h} className={'handle h-' + h} onPointerDown={(e) => start(e, b, h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
        ))}
      </div>
    )
  })
}
