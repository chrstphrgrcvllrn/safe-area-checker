import { useEffect, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline'
import Overlay from './Overlay.jsx'
import Boxes, { PRESETS } from './Boxes.jsx'
import { ChevronDoubleLeftIcon, ChevronDoubleRightIcon, SparklesIcon, PlusIcon, TrashIcon, ClipboardDocumentIcon, CheckIcon, ArrowDownTrayIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { C, FRAMES, frameRect } from './frames'

const GUIDE_SIZES = [1920, 3000, 3840]
const TAB_SIZES = ['9x16', '4x5', '1x1', '16x9'] // sizes shown in the per-size tab
const FILL_RULES =
  'Exposed canvas = the area the image no longer covers. Fill it with real new content, not a stretch: do not stretch, smear, mirror, tile, blur or repeat the edge pixels of the image, and do not use a flat colour or plain gradient. First identify what is at each image edge (wall, floor, surface line, shadows, light falloff, texture, grain) and continue those structures outward naturally and in perspective, with the same sharpness, grain, lighting, shadow direction and colour variation as the source. Extend in stages outward from the image edge and keep lines such as surface edges, mouldings and the horizon continuous. No duplicate products, props or ghosted copies.\n\nSEAM RULE (most important quality check): the line where the original image meets the generated area, listed as "seams" for each size, must be completely invisible. No hairline, no step in brightness, exposure, colour temperature, contrast, sharpness or grain across it, and no visible rectangle edge. The outermost 4 px of the source may hold edge artifacts: blend over them. Background pixels (wall, floor, soft furnishings, never the subject, face, hands, product or text) within about 150 px on either side of the seam may be re-blended so the tone and texture flow across it. After generating, inspect every seam at 100% zoom, and if any line, tone step or texture break is visible, redo that strip until it cannot be found.'
const OUT_SIZE = 3840 // output canvas used in the AI agent prompt
const GUIDE_MIN = 256
const GUIDE_MAX = 8192
const clampGuide = (v) => Math.min(GUIDE_MAX, Math.max(GUIDE_MIN, Math.round(+v) || 1920))
const SAMPLE_URL = `${import.meta.env.BASE_URL}product-2-placeholder.jpeg`

const download = (canvas, name) =>
  canvas.toBlob((b) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(b)
    a.download = name
    a.click()
  })

const STORE = 'safe-area-state-v1'
const MEDIA = 'safe-area-media-v1' // uploaded image (data URL) kept separately so dragging doesn't rewrite it
const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const saved = readJSON(STORE) || {}
const savedMedia = readJSON(MEDIA)
const MAX_STORED_BYTES = 3.5 * 1024 * 1024

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('theme', theme) }, [theme])
  const [file, setFile] = useState(() => (savedMedia?.url ? { url: savedMedia.url, kind: 'image' } : { url: SAMPLE_URL, kind: 'image' })) // { url, kind }
  const [active, setActive] = useState(() => ({ ...Object.fromEntries(FRAMES.map((f) => [f.id, f.on])), ...saved.active }))
  const [dim, setDim] = useState(saved.dim ?? true)
  const [meta, setMeta] = useState(saved.meta ?? false)
  const [zoomV, setZoomV] = useState(saved.zoomV ?? 0) // slider position -100..100, 0 = 100%
  const zoom = Math.abs(zoomV) < 4 ? 100 : Math.round(100 * 4 ** (zoomV / 100)) // snaps to 100% near the centre
  const [pan, setPan] = useState(saved.pan ?? { x: 0, y: 0 })
  const zoomOf = (zv) => (Math.abs(zv) < 4 ? 100 : Math.round(100 * 4 ** (zv / 100)))
  const [tab, setTab] = useState(saved.tab ?? 'one') // 'one' = one shared position, 'many' = own position per size
  const [sizeViews, setSizeViews] = useState(saved.sizeViews ?? {}) // per-size { zoomV, pan }, falls back to the shared view
  const placeRefs = useRef({})
  const [promptId, setPromptId] = useState(null) // null = main view, else a size id
  const viewOf = (id) => sizeViews[id] || { zoomV, pan }
  const patchSize = (id, patch) => setSizeViews((v) => ({ ...v, [id]: { ...viewOf(id), ...patch } }))
  const openTab = (t) => setTab(t)
  const [over, setOver] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [progress, setProgress] = useState(0)
  const [size, setSize] = useState(600)
  const [guideSize, setGuideSize] = useState(saved.guideSize ?? 1920)
  const [customMode, setCustomMode] = useState(saved.customMode ?? false)
  const [customVal, setCustomVal] = useState(saved.customVal ?? '2400')
  const [meta_, setMeta_] = useState(savedMedia?.url ? { name: savedMedia.name, w: 0, h: 0 } : { name: 'Sample product', w: 1920, h: 1920 }) // { name, w, h }
  const inputRef = useRef(null)
  const [cropId, setCropId] = useState(saved.cropId ?? null) // null = full canvas
  const [boxes, setBoxes] = useState(saved.boxes ?? [])
  const [selected, setSelected] = useState(null)
  const addBox = (name = 'headline') => {
    const id = Date.now()
    setBoxes((bs) => [...bs, { id, name, x: 660, y: 760, w: 600, h: 400, pad: 0 }])
    setSelected(id)
  }
  // Persist the ongoing work so a reload picks up where you left off.
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ active, dim, meta, zoomV, pan, tab, sizeViews, cropId, boxes, guideSize, customMode, customVal }))
    } catch { /* storage full or unavailable: ignore */ }
  }, [active, dim, meta, zoomV, pan, tab, sizeViews, cropId, boxes, guideSize, customMode, customVal])
  const clearAll = () => {
    if (!confirm('Clear everything? This removes your image, positions and elements, and resets all settings.')) return
    localStorage.removeItem(STORE)
    localStorage.removeItem(MEDIA)
    location.reload()
  }
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar') === 'collapsed')
  useEffect(() => { localStorage.setItem('sidebar', collapsed ? 'collapsed' : 'open') }, [collapsed])
  const [masterId, setMasterId] = useState('9x16') // whose image position is drawn on the 3840 preview
  const [mainDims, setMainDims] = useState({ w: 1200, h: 800 })
  const [exportOpen, setExportOpen] = useState(false)
  useEffect(() => {
    if (!exportOpen) return
    const k = (e) => e.key === 'Escape' && setExportOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [exportOpen])
  const [copied, setCopied] = useState(false)
  const copyAll = async () => {
    const text = boxes.map((b) => `${b.name || 'box'}: x=${b.x} y=${b.y} w=${b.w} h=${b.h} padding=${b.pad}`).join('\n')
    try { await navigator.clipboard.writeText(text) } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setCopied(true); setTimeout(() => setCopied(false), 1200)
  }
  const [promptCopied, setPromptCopied] = useState(null) // key of the prompt just copied
  const [promptOpen, setPromptOpen] = useState(false)
  useEffect(() => {
    if (!promptOpen) return
    const k = (e) => e.key === 'Escape' && setPromptOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [promptOpen])
  // Short prompt in the Reposition agent's own terms: x / y = centre of the subject, w / h = size, canvas_size.
  const promptView = (id = promptId) => {
    const fr = id && FRAMES.find((q) => q.id === id)
    if (!fr) return { zoom, pan, frame: null, name: null }
    const v = viewOf(fr.id)
    return { zoom: zoomOf(v.zoomV), pan: v.pan, frame: fr, name: fr.label }
  }
  // Where the image lands on the master canvas (1920 working units) for a given view.
  const boxFor = (view) => {
    const mw = meta_?.w || C, mh = meta_?.h || C
    const z = zoomOf(view.zoomV ?? 0)
    const sc = Math.max(C / mw, C / mh) * (z / 100)
    const w = mw * sc, h = mh * sc, cx = C / 2 + C * view.pan.x, cy = C / 2 + C * view.pan.y
    return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy, z }
  }
  // Values for the agent, on the output canvas (per size: that size's own canvas), scaled to 3840.
  const valsFor = (frame, view) => {
    const f = OUT_SIZE / C
    const r = frame ? frameRect(frame) : { x: 0, y: 0, w: C, h: C }
    const bx = boxFor(view)
    const W = Math.round(r.w * f), H = Math.round(r.h * f)
    const w = Math.round(bx.w * f), h = Math.round(bx.h * f)
    const x = Math.round((bx.cx - r.x) * f), y = Math.round((bx.cy - r.y) * f)
    const xMin = Math.round(x - w / 2), yMin = Math.round(y - h / 2)
    return { W, H, x, y, w, h, xMin, xMax: xMin + w, yMin, yMax: yMin + h, zoom: bx.z }
  }
  // How much of a size's canvas the image no longer covers (needs generated background).
  const exposure = (frame, view) => {
    const f = OUT_SIZE / C, r = frameRect(frame), b = boxFor(view)
    const ox = Math.max(0, Math.min(b.x + b.w, r.x + r.w) - Math.max(b.x, r.x))
    const oy = Math.max(0, Math.min(b.y + b.h, r.y + r.h) - Math.max(b.y, r.y))
    const pct = Math.round(100 * (1 - (ox * oy) / (r.w * r.h)))
    const sides = [['left', b.x - r.x], ['right', r.x + r.w - (b.x + b.w)], ['top', b.y - r.y], ['bottom', r.y + r.h - (b.y + b.h)]]
      .filter(([, v]) => v > 0.5).map(([n, v]) => `${n} ${Math.round(v * f)}px`)
    const xa = Math.round((b.x - r.x) * f), xb = Math.round((b.x + b.w - r.x) * f), ya = Math.round((b.y - r.y) * f), yb = Math.round((b.y + b.h - r.y) * f)
    const W = Math.round(r.w * f), H = Math.round(r.h * f)
    const seams = [xa > 0 && `vertical at x ${xa}`, xb < W && `vertical at x ${xb}`, ya > 0 && `horizontal at y ${ya}`, yb < H && `horizontal at y ${yb}`].filter(Boolean)
    return { pct, sides: sides.join(', ') || 'none', seams: seams.join(', ') || 'none' }
  }
  const d = (v) => `\u0001${v}\u0002` // marks values that change as the image moves
  const buildAllPrompt = () => [
    'Reposition the same input image once for each output size below. Every size has its own placement: use the values exactly. Do not auto-center, auto-fit or adjust them, and do not redraw, re-frame or shift the image. Subject = the entire input image, edge to edge, moved and resized as one block with its aspect ratio kept. Parts outside a canvas are cropped.',
    '',
    FILL_RULES,
    '',
    ...TAB_SIZES.map((id) => {
      const fr = byId[id], v = valsFor(fr, viewOf(id)), e = exposure(fr, viewOf(id))
      return `${fr.label}: x ${d(v.x)}, y ${d(v.y)}, w ${d(v.w)}, h ${d(v.h)}, canvas_size ${v.W} x ${v.H}   (bounds x ${d(v.xMin)} to ${d(v.xMax)}, y ${d(v.yMin)} to ${d(v.yMax)}; exposed ${d(e.pct + '%')}: ${d(e.sides)}; seams: ${d(e.seams)})`
    }),
  ].join('\n')
  const buildPrompt = (id = promptId) => {
    if (id === 'all') return buildAllPrompt()
    const { zoom, pan, frame } = promptView(id)
    const v = valsFor(frame, { zoomV: frame ? viewOf(frame.id).zoomV : zoomV, pan })
    const { W, H, x, y, w, h, xMin, xMax, yMin, yMax } = v
    return [
      `x ${d(x)}, y ${d(y)}, w ${d(w)}, h ${d(h)}, canvas_size ${W} x ${H}`,
      '',
      frame ? `Output size: ${frame.label} (${W} x ${H} px). Coordinates are on this canvas, origin top-left.` : null,
      'Subject: the entire input image, edge to edge. Treat it as one block: move and resize it as a whole, keeping its aspect ratio.',
      `Place its center at x ${d(x)}, y ${d(y)}, resized to ${d(w)} x ${d(h)} px${frame ? '' : ` (about ${d(zoom + '%')} of the size at which it covers the canvas)`}.`,
      `Expected bounds: x_min ${d(xMin)}, x_max ${d(xMax)}, y_min ${d(yMin)}, y_max ${d(yMax)}. Parts outside the canvas are cropped.`,
      frame ? `Exposed canvas: ${d(exposure(frame, { zoomV: viewOf(frame.id).zoomV, pan }).pct + '%')} (${d(exposure(frame, { zoomV: viewOf(frame.id).zoomV, pan }).sides)}). Seams to hide: ${d(exposure(frame, { zoomV: viewOf(frame.id).zoomV, pan }).seams)}.` : null,
      '',
      'Do not auto-center, auto-fit or adjust these values. Do not redraw, re-frame or shift the image.',
      FILL_RULES,
    ].filter((l) => l !== null).join('\n')
  }
  const plainPrompt = (id = promptId) => buildPrompt(id).replace(/[\u0001\u0002]/g, '')
  const renderPrompt = (text) => text.split('\u0001').map((chunk, i) => {
    if (!i) return chunk
    const [hot, rest] = chunk.split('\u0002')
    return <span key={i}><mark>{hot}</mark>{rest}</span>
  })
  const copyPrompt = async (id = promptId) => {
    const text = plainPrompt(id)
    try { await navigator.clipboard.writeText(text) } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setPromptCopied(id || 'main'); setTimeout(() => setPromptCopied(null), 1200)
  }
  const patchBox = (id, patch) => setBoxes((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)))
  const numField = (b, k) => (
    <label key={k}>{k === 'pad' ? 'pad' : k}
      <input type="number" value={b[k]} min={k === 'w' || k === 'h' ? 20 : 0} max={1920}
        onChange={(e) => patchBox(b.id, { [k]: Math.round(Math.max(0, +e.target.value || 0)) })} />
    </label>
  )

  const mainRef = useRef(null)
  const stageRef = useRef(null)
  const mediaRef = useRef(null)
  const cleanRef = useRef(null)
  const svgRef = useRef(null)
  const dragRef = useRef(null)

  // size the square stage to fit the available space
  useEffect(() => {
    const fit = () => {
      const m = mainRef.current
      setSize(Math.max(160, Math.min((m.clientWidth - 72) / 2, m.clientHeight - 250)))
      setMainDims({ w: m.clientWidth, h: m.clientHeight })
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [collapsed])

  const load = (f) => {
    if (!f) return
    if (file) URL.revokeObjectURL(file.url)
    setFile({ url: URL.createObjectURL(f), kind: f.type.startsWith('video/') ? 'video' : 'image' })
    localStorage.removeItem(MEDIA)
    if (f.type.startsWith('image/') && f.size <= MAX_STORED_BYTES) {
      const rd = new FileReader()
      rd.onload = () => { try { localStorage.setItem(MEDIA, JSON.stringify({ url: rd.result, name: f.name })) } catch { /* too big */ } }
      rd.readAsDataURL(f)
    }
    setMeta_({ name: f.name, w: 0, h: 0 })
    setPan({ x: 0, y: 0 })
    setSizeViews({})
    setPlaying(true)
  }

  useEffect(() => {
    const prevent = (e) => e.preventDefault()
    const drop = (e) => { e.preventDefault(); setOver(false); load(e.dataTransfer.files[0]) }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', prevent); window.removeEventListener('drop', drop) }
  })

  useEffect(() => {
    const a = mediaRef.current, b = cleanRef.current
    if (!a || !b || file?.kind !== 'video') return
    const sync = () => { if (Math.abs(a.currentTime - b.currentTime) > 0.15) b.currentTime = a.currentTime }
    const play = () => b.play().catch(() => {})
    const pause = () => b.pause()
    a.addEventListener('timeupdate', sync)
    a.addEventListener('seeked', sync)
    a.addEventListener('play', play)
    a.addEventListener('pause', pause)
    return () => {
      a.removeEventListener('timeupdate', sync); a.removeEventListener('seeked', sync)
      a.removeEventListener('play', play); a.removeEventListener('pause', pause)
    }
  }, [file])

  const onDown = (e, target = 'main', start = pan) => {
    if (!file) return
    dragRef.current = { target, x: e.clientX, y: e.clientY, px: start.x, py: start.y, div: +e.currentTarget.dataset.div || size }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e) => {
    const d = dragRef.current
    if (!d) return
    // pan is an offset in stage-widths, so the image can be dragged freely in any direction
    const clamp = (v) => Math.min(1.5, Math.max(-1.5, v))
    const next = { x: clamp(d.px + (e.clientX - d.x) / d.div), y: clamp(d.py + (e.clientY - d.y) / d.div) }
    if (d.target === 'main') setPan(next)
    else patchSize(d.target, { pan: next })
  }

  const mediaStyleFor = (pn, zm) => ({
    objectFit: 'cover',
    objectPosition: '50% 50%',
    transform: `translate(${pn.x * 100}%, ${pn.y * 100}%) scale(${zm / 100})`,
    transformOrigin: '50% 50%',
  })
  const mediaStyle = mediaStyleFor(pan, zoom)

  // Render the media onto a 1920x1920 canvas exactly as shown in the stage.
  const paintBase = (view = { pan, zoom }, el = mediaRef.current) => {
    const { pan: pn, zoom: zm } = view
    const c = document.createElement('canvas')
    c.width = c.height = C
    const g = c.getContext('2d')
    g.fillStyle = '#e6d8f0'
    g.fillRect(0, 0, C, C)
    const mw = el.naturalWidth || el.videoWidth
    const mh = el.naturalHeight || el.videoHeight
    const sc = Math.max(C / mw, C / mh)
    const dw = mw * sc, dh = mh * sc, z = zm / 100
    g.save()
    g.translate(C / 2 + C * pn.x, C / 2 + C * pn.y)
    g.scale(z, z)
    g.drawImage(el, -dw / 2, -dh / 2, dw, dh)
    g.restore()
    return c
  }

  // Rasterise the overlay (same markup as on screen) to an Image.
  const overlayImage = (guide = false, px = C) =>
    new Promise((resolve, reject) => {
      const xml = renderToStaticMarkup(<Overlay active={active} dim={dim} meta={meta} guide={guide} />)
        .replace('<svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}"`)
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Could not render the overlay'))
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
    })

  const exportCombined = async () => {
    if (!file) return alert('Upload something first.')
    try {
      const base = paintBase()
      base.getContext('2d').drawImage(await overlayImage(), 0, 0, C, C)
      download(base, 'safe-area-combined.png')
    } catch (err) {
      alert('Export failed: ' + err.message)
    }
  }

  // Transparent PNG of just the guide (outlines, labels, shading) - no media needed.
  const downloadGuide = async () => {
    try {
      const n = guideSize
      const c = document.createElement('canvas')
      c.width = c.height = n
      c.getContext('2d').drawImage(await overlayImage(true, n), 0, 0, n, n)
      download(c, `safe-area-guide-${n}x${n}.png`)
    } catch (err) {
      alert('Export failed: ' + err.message)
    }
  }

  // Each size exported from its own position / zoom.
  const exportSizesOwn = () => {
    if (!file) return alert('Upload something first.')
    FRAMES.filter((f) => TAB_SIZES.includes(f.id)).forEach((f, i) =>
      setTimeout(() => {
        const v = viewOf(f.id)
        const base = paintBase({ pan: v.pan, zoom: zoomOf(v.zoomV) }, placeRefs.current[f.id])
        const r = frameRect(f)
        const c = document.createElement('canvas')
        c.width = f.w
        c.height = f.h
        c.getContext('2d').drawImage(base, r.x, r.y, r.w, r.h, 0, 0, f.w, f.h)
        download(c, `crop-${f.id}.png`)
      }, i * 300),
    )
  }

  const exportCrops = () => {
    if (!file) return alert('Upload something first.')
    const base = paintBase()
    FRAMES.filter((f) => active[f.id]).forEach((f, i) =>
      setTimeout(() => {
        const r = frameRect(f)
        const c = document.createElement('canvas')
        c.width = f.w
        c.height = f.h
        c.getContext('2d').drawImage(base, r.x, r.y, r.w, r.h, 0, 0, f.w, f.h)
        download(c, `crop-${f.id}.png`)
      }, i * 300),
    )
  }

  const togglePlay = () => {
    const v = mediaRef.current
    if (v.paused) { v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) }
  }

  const GROUPS = [
    ['Portrait', ['9x16', '2x3', '3x4', '4x5']],
    ['Square', ['1x1']],
    ['Landscape', ['4x3', '3x2', '16x9', '1.91x1', '21x9']],
  ]
  const byId = Object.fromEntries(FRAMES.map((f) => [f.id, f]))
  const setAll = (v) => setActive(Object.fromEntries(FRAMES.map((f) => [f.id, v])))
  const useSample = () => {
    if (file?.url.startsWith('blob:')) URL.revokeObjectURL(file.url)
    setFile({ url: SAMPLE_URL, kind: 'image' })
    localStorage.removeItem(MEDIA)
    setMeta_({ name: 'Sample product', w: 1920, h: 1920 })
    setPan({ x: 0, y: 0 })
    setSizeViews({})
  }
  const resetView = () => { setZoomV(0); setPan({ x: 0, y: 0 }) }

  return (
    <div className={'app' + (collapsed ? ' collapsed' : '')}>
      <input ref={inputRef} type="file" accept="image/*,video/*" hidden onChange={(e) => { load(e.target.files[0]); e.target.value = '' }} />
      <aside>
        <header>
          <button className="ghost theme-toggle clear-all" onClick={clearAll} aria-label="Clear everything" title="Clear everything"><TrashIcon /></button>
          <button className="ghost theme-toggle" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
          <h1>Safe Area Checker</h1>
          <p>See every ad size on one image.</p>
        </header>

        <section>
          <h2>1 · Media</h2>
          {file ? (
            <div className="file">
              <div className="file-info">
                <strong title={meta_?.name}>{meta_?.name}</strong>
                <span>{file.kind === 'video' ? 'Video' : 'Image'}{meta_?.w ? ` · ${meta_.w}×${meta_.h}` : ''}</span>
              </div>
              <button className="ghost" onClick={() => inputRef.current.click()}>Replace</button>
            </div>
          ) : null}
          {file && file.url !== SAMPLE_URL ? (
            <button className="link" style={{ marginTop: 10 }} onClick={useSample}>Use sample product</button>
          ) : null}
          {file ? null : (
            <button onClick={() => inputRef.current.click()}>Choose image or video</button>
          )}
        </section>

        <section>
          <div className="h-row">
            <h2>2 · Size outlines</h2>
            <span className="links"><button className="link" onClick={() => setAll(true)}>All</button><button className="link" onClick={() => setAll(false)}>None</button></span>
          </div>
          {GROUPS.map(([name, ids]) => (
            <div className="group" key={name}>
              <div className="group-name">{name}</div>
              <div className="chips">
                {ids.map((id) => (
                  <button key={id} className={'chip' + (active[id] ? ' on' : '')} aria-pressed={active[id]}
                    title={`${byId[id].w}×${byId[id].h}`} style={{ borderLeft: `5px solid ${byId[id].color}` }} onClick={() => setActive({ ...active, [id]: !active[id] })}>
                    {byId[id].label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section>
          <h2>3 · Overlays</h2>
          <label className="switch"><input type="checkbox" checked={dim} onChange={(e) => setDim(e.target.checked)} /><i />Shade unsafe areas</label>
          <label className="switch"><input type="checkbox" checked={meta} onChange={(e) => setMeta(e.target.checked)} /><i />Meta 9:16 safe zone <small>14 / 35 / 6%</small></label>
        </section>

        <section>
          <div className="h-row"><h2>4 · Elements</h2><span className="links">
            <button className="ghost icon-btn" onClick={copyAll} disabled={!boxes.length} aria-label="Copy all elements" title="Copy all elements">
              {copied ? <CheckIcon className="icon-sm" /> : <ClipboardDocumentIcon className="icon-sm" />}
            </button>
            <button className="link" onClick={() => { setBoxes([]); setSelected(null) }} disabled={!boxes.length}>Clear</button>
          </span></div>
          <p className="hint el-intro">Want to check if an element like a headline or logo bumps into your product? Click a button below, then drag it into position.</p>
          <p className="hint el-intro"><strong>Note:</strong> you can also copy these positions and give them to your AI agent, so it won't place anything over them when generating.</p>
          <div className="chips el-chips">
            {PRESETS.map((n) => <button key={n} className="chip" onClick={() => addBox(n)}>+ {n}</button>)}
            <button className="chip" onClick={() => addBox('box')} aria-label="Add custom box" title="Add custom box"><PlusIcon className="icon-sm" /></button>
          </div>
          {boxes.map((b) => (
            <div key={b.id} className={'box-card' + (selected === b.id ? ' on' : '')} onPointerDown={() => setSelected(b.id)}>
              <div className="box-head">
                <input list="box-names" value={b.name} aria-label="Name" onChange={(e) => patchBox(b.id, { name: e.target.value })} />
                <button className="ghost icon-btn" aria-label="Delete" title="Delete"
                  onClick={() => { setBoxes(boxes.filter((x) => x.id !== b.id)); setSelected(null) }}><TrashIcon className="icon-sm" /></button>
              </div>
              <div className="box-fields">{['x', 'y', 'w', 'h', 'pad'].map((k) => numField(b, k))}</div>
            </div>
          ))}
          <datalist id="box-names">{PRESETS.map((n) => <option key={n} value={n} />)}</datalist>
          {boxes.length > 0 && <p className="hint">px on the 1920 × 1920 canvas. Padding is the inner dashed area.</p>}
        </section>

      </aside>

      {promptOpen && (
        <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && setPromptOpen(false)}>
          <div className="modal modal-wide" role="dialog" aria-modal="true" aria-label="AI agent prompt">
            <div className="modal-head">
              <h2>AI agent prompt{promptView().name ? ` · ${promptView().name}` : ''}</h2>
              <button className="ghost icon-btn" aria-label="Close" title="Close" onClick={() => setPromptOpen(false)}><XMarkIcon className="icon-sm" /></button>
            </div>
            <p className="prompt-legend"><mark>Highlighted</mark> values change as you move, zoom or edit elements.</p>
            <pre className="prompt-text">{renderPrompt(buildPrompt())}</pre>
            <button className="copy-prompt" onClick={() => copyPrompt()}>
              {promptCopied === 'main' ? <CheckIcon className="icon-sm" /> : <ClipboardDocumentIcon className="icon-sm" />}
              {promptCopied === 'main' ? 'Copied' : 'Copy prompt'}
            </button>
          </div>
        </div>
      )}
      {exportOpen && (
        <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && setExportOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Export">
            <div className="modal-head">
              <h2>Export</h2>
              <button className="ghost icon-btn" aria-label="Close" title="Close" onClick={() => setExportOpen(false)}><XMarkIcon className="icon-sm" /></button>
            </div>
            <div className="modal-body">

          {tab === 'many' ? (
            <button disabled={!file} onClick={exportSizesOwn}>Export each size (own position)</button>
          ) : (
            <>
              <button disabled={!file} onClick={exportCombined}>Export combined PNG</button>
              <button className="ghost" disabled={!file} onClick={exportCrops}>Export each size</button>
            </>
          )}
          <div className="guide-size">
            <span>Guide size</span>
            <div className="chips">
              {GUIDE_SIZES.map((n) => (
                <button key={n} className={'chip' + (!customMode && guideSize === n ? ' on' : '')} aria-pressed={!customMode && guideSize === n}
                  onClick={() => { setCustomMode(false); setGuideSize(n) }}>{n}</button>
              ))}
              <button className={'chip' + (customMode ? ' on' : '')} aria-pressed={customMode}
                onClick={() => { setCustomMode(true); setGuideSize(clampGuide(customVal)) }}>Custom</button>
            </div>
            {customMode && (
              <label className="custom-size">
                <input type="number" min={GUIDE_MIN} max={GUIDE_MAX} step="1" value={customVal} autoFocus
                  onChange={(e) => { setCustomVal(e.target.value); setGuideSize(clampGuide(e.target.value)) }}
                  onBlur={() => setCustomVal(String(guideSize))} />
                <span>× {customVal ? guideSize : '…'} px, square ({GUIDE_MIN}–{GUIDE_MAX})</span>
              </label>
            )}
          </div>
          <button className="ghost" onClick={downloadGuide}>Download safe area guide</button>
            </div>
          </div>
        </div>
      )}
      <main ref={mainRef} onDragOver={() => setOver(true)} onDragLeave={() => setOver(false)}>
        <div className="toolbar">
        <button className="ghost sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Show sidebar' : 'Hide sidebar'} title={collapsed ? 'Show sidebar' : 'Hide sidebar'}>
          {collapsed ? <ChevronDoubleRightIcon /> : <ChevronDoubleLeftIcon />}
        </button>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'one'} className={'tab' + (tab === 'one' ? ' on' : '')} onClick={() => openTab('one')}>One image, one position</button>
          <button role="tab" aria-selected={tab === 'many'} className={'tab' + (tab === 'many' ? ' on' : '')} onClick={() => openTab('many')}>One image, different positions</button>
        </div>
        <button className="ghost export-btn" onClick={() => setExportOpen(true)} aria-label="Export" title="Export"><ArrowDownTrayIcon /></button>
        </div>
        <div className="content">
        {!file ? (
          <button className={'empty-drop' + (over ? ' over' : '')} onClick={() => inputRef.current.click()}>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4" /></svg>
            <strong>Drop an image or video here</strong>
            <span>or click to browse</span>
          </button>
        ) : tab === 'many' ? (
          <div className="placements">
            <div className="place-grid">
            {TAB_SIZES.map((id) => byId[id]).map((f) => {
              const sideW = Math.max(260, Math.min(460, (mainDims.w - 48) * 0.28)), avail = mainDims.w - 48 - sideW - 24 * 4
              const widths = (kk) => TAB_SIZES.reduce((t, i) => t + Math.max(byId[i].w * kk, 150), 0)
              let k = Math.min(0.3, (mainDims.h - 270) / 1920)
              while (k > 0.06 && widths(k) > avail) k -= 0.004
              const r = frameRect(f), v = viewOf(f.id), pz = zoomOf(v.zoomV), ms = mediaStyleFor(v.pan, pz), full = C * k
              return (
                <div className="panel place-card" key={f.id} style={{ width: Math.max(r.w * k, 150) }}>
                  <div className="place-head">
                    <span className="place-name" style={{ borderLeft: `5px solid ${f.color}` }}>{f.label} <small>{f.w}×{f.h}</small></span>
                    {(() => { const e = exposure(f, v); return <span className={'expose' + (e.pct > 30 ? ' warn' : '')} title="Share of this canvas the image no longer covers, which the AI has to generate">{e.pct}% new</span> })()}
                  </div>
                  <div className="stage" data-div={full} style={{ width: r.w * k, height: r.h * k }}
                    onPointerDown={(e) => onDown(e, f.id, v.pan)} onPointerMove={onMove} onPointerUp={() => (dragRef.current = null)}>
                    <div className="crop-inner" style={{ width: full, height: full, left: -r.x * k, top: -r.y * k }}>
                      {file.kind === 'video' ? (
                        <video ref={(el) => { placeRefs.current[f.id] = el }} src={file.url} style={ms} loop muted autoPlay playsInline draggable={false} />
                      ) : (
                        <img ref={(el) => { placeRefs.current[f.id] = el }} src={file.url} style={ms} draggable={false} alt="" />
                      )}
                      <Boxes boxes={boxes} setBoxes={setBoxes} selected={selected} setSelected={setSelected} scale={k} interactive={false} />
                    </div>
                  </div>
                  <div className="row">
                    <label>Zoom</label>
                    <div className="zoom-track">
                      <input type="range" min="-100" max="100" step="1" value={v.zoomV} aria-label={`${f.label} zoom`} onChange={(e) => patchSize(f.id, { zoomV: +e.target.value })} />
                      <i className="tick" />
                    </div>
                    <output>{pz}%</output>
                    <button className="link" onClick={() => patchSize(f.id, { zoomV: 0, pan: { x: 0, y: 0 } })}>Reset</button>
                  </div>
                </div>
              )
            })}
            </div>
            <div className="side-col" style={{ width: Math.max(260, Math.min(460, (mainDims.w - 48) * 0.28)) }}>
            {(() => {
              const msz = Math.max(280, Math.min(560, size * 0.85)), mk = msz / C
              return (
                <div className="panel place-card" style={{ width: msz }}>
                  <div className="place-head"><span className="place-name">{OUT_SIZE} × {OUT_SIZE} <small>master canvas</small></span></div>
                  <div className="stage master-stage" style={{ width: msz, height: msz }}>
                    {(() => {
                      const mv = viewOf(masterId), ms = mediaStyleFor(mv.pan, zoomOf(mv.zoomV))
                      return file.kind === 'video'
                        ? <video src={file.url} style={ms} loop muted autoPlay playsInline draggable={false} />
                        : <img src={file.url} style={ms} draggable={false} alt="" />
                    })()}
                    <svg viewBox={`0 0 ${C} ${C}`}>
                      <rect x="0" y="0" width={C} height={C} fill="none" stroke="#7a7498" strokeWidth="4" />
                      {TAB_SIZES.map((id) => {
                        const f = byId[id], r = frameRect(f)
                        return <rect key={'f' + id} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={f.color} strokeWidth="5" />
                      })}
                      {TAB_SIZES.map((id, i) => {
                        const f = byId[id], b = boxFor(viewOf(id))
                        return (
                          <g key={'b' + id}>
                            <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={f.color} fillOpacity=".08" stroke={f.color} strokeWidth="7" strokeDasharray="26 16" />
                            <text x={b.x + 14} y={b.y + 40 + i * 40} fontSize="34" fontWeight="700" fill={f.color} stroke="#fffc" strokeWidth="5" paintOrder="stroke" fontFamily="sans-serif">
                              {f.label} · x {Math.round(b.x * 2)} y {Math.round(b.y * 2)}
                            </text>
                          </g>
                        )
                      })}
                      <text x="12" y="40" fontSize="32" fill="#7a7498" fontFamily="sans-serif">0, 0</text>
                      <text x={C - 12} y={C - 14} fontSize="32" fill="#7a7498" textAnchor="end" fontFamily="sans-serif">{OUT_SIZE} × {OUT_SIZE}</text>
                    </svg>
                  </div>
                  <div className="chips crop-chips master-chips">
                    {TAB_SIZES.map((id) => (
                      <button key={id} className={'chip' + (masterId === id ? ' on' : '')} aria-pressed={masterId === id}
                        style={{ borderLeft: `5px solid ${byId[id].color}` }} onClick={() => setMasterId(id)}>{byId[id].label}</button>
                    ))}
                  </div>
                  <p className="hint master-hint">Image shown at the selected size's position. Solid lines = size outlines. Dashed boxes = where the image lands for each size (x, y = top-left, in 3840 px).</p>
                </div>
              )
            })()}
            <div className="prompt-inline all-prompt">
              <div className="prompt-inline-head">
                <span>AI agent prompt · all sizes</span>
                <button className="ghost icon-btn" aria-label="Copy all-sizes prompt" title="Copy all-sizes prompt" onClick={() => copyPrompt('all')}>
                  {promptCopied === 'all' ? <CheckIcon className="icon-sm" /> : <ClipboardDocumentIcon className="icon-sm" />}
                </button>
              </div>
              <pre className="prompt-text prompt-small">{renderPrompt(buildPrompt('all'))}</pre>
            </div>
            </div>
          </div>
        ) : (
          <>
            <div className="pair">
              {[
                { title: 'With safe zone', ref: mediaRef, overlay: true },
                { title: 'Without safe zone', ref: cleanRef, overlay: false },
              ].map((v) => {
                const crop = !v.overlay && cropId && active[cropId] ? byId[cropId] : null
                const k = size / C // px per canvas unit, same scale for both previews
                const r = crop ? frameRect(crop) : null
                const full = C * k
                const inner = (
                  <>
                    {file.kind === 'video' ? (
                      <video key={file.url} ref={v.ref} src={file.url} style={mediaStyle} loop muted autoPlay playsInline draggable={false}
                        onLoadedMetadata={v.overlay ? (e) => setMeta_((m) => m && { ...m, w: e.target.videoWidth, h: e.target.videoHeight }) : undefined}
                        onTimeUpdate={v.overlay ? (e) => setProgress(e.target.duration ? (e.target.currentTime / e.target.duration) * 1000 : 0) : undefined} />
                    ) : (
                      <img key={file.url} ref={v.ref} src={file.url} style={mediaStyle} draggable={false} alt=""
                        onLoad={v.overlay ? (e) => setMeta_((m) => m && { ...m, w: e.target.naturalWidth, h: e.target.naturalHeight }) : undefined} />
                    )}
                    {v.overlay && <Overlay active={active} dim={dim} meta={meta} svgRef={svgRef} />}
                    <Boxes boxes={boxes} setBoxes={setBoxes} selected={selected} setSelected={setSelected} scale={k} interactive={v.overlay} />
                  </>
                )
                return (
                  <div className="panel" key={v.title}>
                    <div className="panel-title">{crop ? `${crop.label} crop` : v.title}</div>
                    <div className="slot" style={{ width: size, height: size }}>
                    <div className="stage" data-div={full} style={{ width: crop ? crop.w * k : size, height: crop ? crop.h * k : size }}
                      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (dragRef.current = null)}>
                      {crop ? <div className="crop-inner" style={{ width: full, height: full, left: -r.x * k, top: -r.y * k }}>{inner}</div> : inner}
                    </div>
                    </div>
                    {v.overlay && (
                      <div className="position-ctl">
                        <div className="row">
                          <label htmlFor="zoom">Zoom</label>
                          <div className="zoom-track">
                            <input id="zoom" type="range" min="-100" max="100" step="1" value={zoomV}
                              onChange={(e) => setZoomV(+e.target.value)} />
                            <i className="tick" />
                          </div>
                          <output>{zoom}%</output>
                          <button className="link" onClick={resetView}>Reset</button>
                        </div>
                        <p className="hint">Drag either preview to reposition.</p>
                        <button className="ghost prompt-btn" onClick={() => { setPromptId(null); setPromptOpen(true) }}>
                        <SparklesIcon className="icon-sm" />
                        AI agent prompt
                        </button>
                      </div>
                    )}
                    {!v.overlay && (
                      <div className="chips crop-chips">
                        <button className={'chip' + (!crop ? ' on' : '')} onClick={() => setCropId(null)}>Full</button>
                        {FRAMES.filter((f) => active[f.id]).map((f) => (
                          <button key={f.id} className={'chip' + (crop?.id === f.id ? ' on' : '')} onClick={() => setCropId(f.id)}>{f.label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {file.kind === 'video' && (
              <div className="vcontrols" style={{ width: size * 2 + 24 }}>
                <button onClick={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
                <input type="range" min="0" max="1000" value={progress}
                  onChange={(e) => { const v = mediaRef.current; if (v.duration) v.currentTime = (e.target.value / 1000) * v.duration }} />
              </div>
            )}
            <ul className="legend">
              <li><i className="k outline" />Size outline</li>
              <li><i className="k light" />Not safe area <small>(beyond 1x1)</small></li>
              <li><i className="k dark" />Not safe area <small>(outside all sizes)</small></li>
              {meta && <li><i className="k meta" />Meta safe zone</li>}
            </ul>
          </>
        )}
        </div>
      </main>
    </div>
  )
}
