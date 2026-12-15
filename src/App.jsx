import { useEffect, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SunIcon, MoonIcon } from '@heroicons/react/24/outline'
import Overlay from './Overlay.jsx'
import { C, FRAMES, frameRect } from './frames'

const GUIDE_SIZES = [1920, 3000, 3840]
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
    dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onMove = (e) => {
    const d = dragRef.current
    if (!d) return
    // pan is an offset in stage-widths, so the image can be dragged freely in any direction
    const clamp = (v) => Math.min(1.5, Math.max(-1.5, v))
    setPan({ x: clamp(d.px + (e.clientX - d.x) / size), y: clamp(d.py + (e.clientY - d.y) / size) })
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
          <div className="h-row"><h2>4 · Position</h2><button className="link" onClick={resetView}>Reset</button></div>
          <div className="row">
            <label htmlFor="zoom">Zoom</label>
            <div className="zoom-track">
              <input id="zoom" type="range" min="-100" max="100" step="1" value={zoomV}
                onChange={(e) => setZoomV(+e.target.value)} />
              <i className="tick" />
            </div>
            <output>{zoom}%</output>
          </div>
          <p className="hint">Drag either preview to reposition.</p>
        </section>

        <section className="buttons">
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
        </section>
      </aside>

      <main ref={mainRef} onDragOver={() => setOver(true)} onDragLeave={() => setOver(false)}>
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
              ].map((v) => (
                <div className="panel" key={v.title}>
                  <div className="panel-title">{v.title}</div>
                  <div className="stage" style={{ width: size, height: size }}
                    onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => (dragRef.current = null)}>
                    {file.kind === 'video' ? (
                      <video key={file.url} ref={v.ref} src={file.url} style={mediaStyle} loop muted autoPlay playsInline draggable={false}
                        onLoadedMetadata={v.overlay ? (e) => setMeta_((m) => m && { ...m, w: e.target.videoWidth, h: e.target.videoHeight }) : undefined}
                        onTimeUpdate={v.overlay ? (e) => setProgress(e.target.duration ? (e.target.currentTime / e.target.duration) * 1000 : 0) : undefined} />
                    ) : (
                      <img key={file.url} ref={v.ref} src={file.url} style={mediaStyle} draggable={false} alt=""
                        onLoad={v.overlay ? (e) => setMeta_((m) => m && { ...m, w: e.target.naturalWidth, h: e.target.naturalHeight }) : undefined} />
                    )}
                    {v.overlay && <Overlay active={active} dim={dim} meta={meta} svgRef={svgRef} />}
                  </div>
                  {v.overlay && <button className="ghost panel-export" onClick={exportCombined}>Export this as image</button>}
                </div>
              ))}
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
