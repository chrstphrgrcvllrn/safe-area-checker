import { useEffect, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline'
import Overlay from './Overlay.jsx'
import Boxes, { PRESETS } from './Boxes.jsx'
import { SparklesIcon, PlusIcon, TrashIcon, ClipboardDocumentIcon, CheckIcon, ArrowDownTrayIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { C, FRAMES, frameRect } from './frames'

const GUIDE_SIZES = [1920, 3000, 3840]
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

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('theme', theme) }, [theme])
  const [file, setFile] = useState({ url: SAMPLE_URL, kind: 'image' }) // { url, kind }
  const [active, setActive] = useState(() => Object.fromEntries(FRAMES.map((f) => [f.id, f.on])))
  const [dim, setDim] = useState(true)
  const [meta, setMeta] = useState(false)
  const [zoomV, setZoomV] = useState(0) // slider position -100..100, 0 = 100%
  const zoom = Math.abs(zoomV) < 4 ? 100 : Math.round(100 * 4 ** (zoomV / 100)) // snaps to 100% near the centre
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [over, setOver] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [progress, setProgress] = useState(0)
  const [size, setSize] = useState(600)
  const [guideSize, setGuideSize] = useState(1920)
  const [customMode, setCustomMode] = useState(false)
  const [customVal, setCustomVal] = useState('2400')
  const [meta_, setMeta_] = useState({ name: 'Sample product', w: 1920, h: 1920 }) // { name, w, h }
  const inputRef = useRef(null)
  const [cropId, setCropId] = useState(null) // null = full canvas
  const [boxes, setBoxes] = useState([])
  const [selected, setSelected] = useState(null)
  const addBox = (name = 'headline') => {
    const id = Date.now()
    setBoxes((bs) => [...bs, { id, name, x: 660, y: 760, w: 600, h: 400, pad: 0 }])
    setSelected(id)
  }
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
  const [promptCopied, setPromptCopied] = useState(false)
  const [promptOpen, setPromptOpen] = useState(false)
  useEffect(() => {
    if (!promptOpen) return
    const k = (e) => e.key === 'Escape' && setPromptOpen(false)
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [promptOpen])
  // Short prompt in the Reposition agent's own terms: x / y = centre of the subject, w / h = size, canvas_size.
  const buildPrompt = () => {
    const O = OUT_SIZE, f = O / C // 3840 master canvas, scaled up from the 1920 working canvas
    const mw = meta_?.w || C, mh = meta_?.h || C
    const sc = Math.max(C / mw, C / mh) * (zoom / 100)
    const w = Math.round(mw * sc * f), h = Math.round(mh * sc * f)
    const x = Math.round((C / 2 + C * pan.x) * f), y = Math.round((C / 2 + C * pan.y) * f)
    const xMin = Math.round(x - w / 2), xMax = xMin + w, yMin = Math.round(y - h / 2), yMax = yMin + h
    const d = (v) => `\u0001${v}\u0002` // marks values that change as the image moves
    return [
      `x ${d(x)}, y ${d(y)}, w ${d(w)}, h ${d(h)}, canvas_size ${O} x ${O}`,
      '',
      'Subject: the entire input image, edge to edge. Treat it as one block: move and resize it as a whole, keeping its aspect ratio.',
      `Place its center at x ${d(x)}, y ${d(y)}, resized to ${d(w)} x ${d(h)} px (about ${d(zoom + '%')} of the size at which it covers the canvas).`,
      `Expected bounds: x_min ${d(xMin)}, x_max ${d(xMax)}, y_min ${d(yMin)}, y_max ${d(yMax)}.`,
      '',
      'Do not auto-center, auto-fit or adjust these values. Do not redraw, re-frame or shift the image. Fill the exposed canvas around it with a seamless continuation of its existing background (same light, texture, color, depth and shadow direction), with no duplicate products, props or ghosted copies.',
    ].join('\n')
  }
  const plainPrompt = () => buildPrompt().replace(/[\u0001\u0002]/g, '')
  const copyPrompt = async () => {
    const text = plainPrompt()
    try { await navigator.clipboard.writeText(text) } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setPromptCopied(true); setTimeout(() => setPromptCopied(false), 1200)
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
      setSize(Math.max(160, Math.min((m.clientWidth - 72) / 2, m.clientHeight - 190)))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])

  const load = (f) => {
    if (!f) return
    if (file) URL.revokeObjectURL(file.url)
    setFile({ url: URL.createObjectURL(f), kind: f.type.startsWith('video/') ? 'video' : 'image' })
    setMeta_({ name: f.name, w: 0, h: 0 })
    setPan({ x: 0, y: 0 })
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

  const onDown = (e) => {
    if (!file) return
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, div: +e.currentTarget.dataset.div || size }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e) => {
    const d = dragRef.current
    if (!d) return
    // pan is an offset in stage-widths, so the image can be dragged freely in any direction
    const clamp = (v) => Math.min(1.5, Math.max(-1.5, v))
    setPan({ x: clamp(d.px + (e.clientX - d.x) / d.div), y: clamp(d.py + (e.clientY - d.y) / d.div) })
  }

  const mediaStyle = {
    objectFit: 'cover',
    objectPosition: '50% 50%',
    transform: `translate(${pan.x * 100}%, ${pan.y * 100}%) scale(${zoom / 100})`,
    transformOrigin: '50% 50%',
  }

  // Render the media onto a 1920x1920 canvas exactly as shown in the stage.
  const paintBase = () => {
    const el = mediaRef.current
    const c = document.createElement('canvas')
    c.width = c.height = C
    const g = c.getContext('2d')
    g.fillStyle = '#e6d8f0'
    g.fillRect(0, 0, C, C)
    const mw = el.naturalWidth || el.videoWidth
    const mh = el.naturalHeight || el.videoHeight
    const sc = Math.max(C / mw, C / mh)
    const dw = mw * sc, dh = mh * sc, z = zoom / 100
    g.save()
    g.translate(C / 2 + C * pan.x, C / 2 + C * pan.y)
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
    setMeta_({ name: 'Sample product', w: 1920, h: 1920 })
    setPan({ x: 0, y: 0 })
  }
  const resetView = () => { setZoomV(0); setPan({ x: 0, y: 0 }) }

  return (
    <div className="app">
      <input ref={inputRef} type="file" accept="image/*,video/*" hidden onChange={(e) => { load(e.target.files[0]); e.target.value = '' }} />
      <aside>
        <header>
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
              <h2>AI agent prompt</h2>
              <button className="ghost icon-btn" aria-label="Close" title="Close" onClick={() => setPromptOpen(false)}><XMarkIcon className="icon-sm" /></button>
            </div>
            <p className="prompt-legend"><mark>Highlighted</mark> values change as you move, zoom or edit elements.</p>
            <pre className="prompt-text">{buildPrompt().split('\u0001').map((chunk, i) => {
              if (!i) return chunk
              const [hot, rest] = chunk.split('\u0002')
              return <span key={i}><mark>{hot}</mark>{rest}</span>
            })}</pre>
            <button className="copy-prompt" onClick={copyPrompt}>
              {promptCopied ? <CheckIcon className="icon-sm" /> : <ClipboardDocumentIcon className="icon-sm" />}
              {promptCopied ? 'Copied' : 'Copy prompt'}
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

          <button disabled={!file} onClick={exportCombined}>Export combined PNG</button>
          <button className="ghost" disabled={!file} onClick={exportCrops}>Export each size</button>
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
        <button className="ghost export-btn" onClick={() => setExportOpen(true)} aria-label="Export" title="Export"><ArrowDownTrayIcon /></button>
        {!file ? (
          <button className={'empty-drop' + (over ? ' over' : '')} onClick={() => inputRef.current.click()}>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4" /></svg>
            <strong>Drop an image or video here</strong>
            <span>or click to browse</span>
          </button>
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
                        <button className="ghost prompt-btn" onClick={() => setPromptOpen(true)}>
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
      </main>
    </div>
  )
}
