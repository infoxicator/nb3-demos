import { createRoot } from 'react-dom/client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, DragEvent } from 'react'
import type { Vector } from 'matter-js'
import { GravityCompass, gravityTelemetry, Icon } from './components/instruments'
import { UploadJobPill } from './components/UploadJobPill'
import { useUploadJob } from './lib/useUploadJob'
import type { UploadedPhoto } from './lib/useUploadJob'
import { layerColor } from './lib/physicsEffects'
import { createImpactAudio } from './lib/impactAudio'
import { createPhysics, zeroGravity } from './lib/physicsEngine'
import type { Mode, Tool } from './lib/physicsEngine'
import { loadImage, parseSvgLayers } from './lib/svgLayerParser'
import type { Scene, Sprite } from './lib/svgLayerParser'
import { isGround, readSurfaces } from './lib/surfaceData'
import type { SurfaceMode } from './lib/surfaceData'
import '@fontsource-variable/space-grotesk'
import '@fontsource-variable/jetbrains-mono'
import './styles.css'

const assetBase = import.meta.env.BASE_URL

const presets = [
  { id: 'cozy-desk', name: 'Cozy Desk Chaos', photo: `${assetBase}presets/cozy-desk/photo.jpg`, svg: `${assetBase}presets/cozy-desk/layers.svg.txt` },
  { id: 'neon-shelf', name: 'Neon Shelf', photo: `${assetBase}presets/neon-shelf/photo.jpg`, svg: `${assetBase}presets/neon-shelf/layers.svg.txt` },
  { id: 'vinyl-studio', name: 'Vinyl Studio', photo: `${assetBase}presets/vinyl-studio/photo.jpg`, svg: `${assetBase}presets/vinyl-studio/layers.svg.txt` },
  { id: 'paris-bakery', name: 'Paris Bakery', photo: `${assetBase}presets/paris-bakery/photo.jpg`, svg: `${assetBase}presets/paris-bakery/layers.svg.txt` },
] as const

const modeLabels: Record<Mode, string> = { still: 'Photo intact', gravity: 'Physics live', 'zero-g': 'Zero-G', resetting: 'Reassembling' }
const tools: { id: Tool; name: string; key: string; hint: string }[] = [
  { id: 'slingshot', name: 'Slingshot', key: '1', hint: 'Grab a layer and flick' },
  { id: 'cannon', name: 'Cannon', key: '2', hint: 'Aim and fire into the layers' },
  { id: 'vortex', name: 'Vortex', key: '3', hint: 'Hold to orbit · release to scatter' },
]
const floor: Vector = { x: 0, y: 1 }
const surfaceModes: { id: SurfaceMode; label: string; hint: string }[] = [
  { id: 'all', label: 'Shelves + Floor', hint: 'Collide with all detected surfaces' },
  { id: 'floor', label: 'Floor Only', hint: 'Drop Shelves · Keep only detected ground' },
  { id: 'frame', label: 'Frame', hint: 'Only collide with the outer frame' },
]
const presetScenes = new Map<string, Scene>()

async function loadPreset(preset: typeof presets[number], signal: AbortSignal) {
  const cached = presetScenes.get(preset.id)
  if (cached) return cached
  const [svg, photo, surfaceData] = await Promise.all([
    fetch(preset.svg, { signal }).then(response => {
      if (!response.ok) throw new Error('This preset could not be loaded.')
      return response.text()
    }),
    loadImage(preset.photo),
    fetch(`${assetBase}presets/${preset.id}/surfaces.json`, { signal }).then(response => response.ok ? response.json() : undefined),
  ])
  signal.throwIfAborted()
  const scene = await parseSvgLayers(svg, photo, undefined, readSurfaces(surfaceData?.surfaces))
  presetScenes.set(preset.id, scene)
  return scene
}

function thumbnail({ canvas: source, solidBounds }: Sprite) {
  const frame = document.createElement('canvas')
  frame.width = 42
  frame.height = 36
  const x = Math.max(0, solidBounds.x - 2)
  const y = Math.max(0, solidBounds.y - 2)
  const cropWidth = Math.min(source.width, solidBounds.x + solidBounds.width + 2) - x
  const cropHeight = Math.min(source.height, solidBounds.y + solidBounds.height + 2) - y
  const ratio = Math.min(40 / cropWidth, 34 / cropHeight)
  const width = cropWidth * ratio
  const height = cropHeight * ratio
  frame.getContext('2d')!.drawImage(source, x, y, cropWidth, cropHeight, (42 - width) / 2, (36 - height) / 2, width, height)
  return frame.toDataURL()
}

function layerName(id: string) {
  return id.replace(/^(?:layer|subject|foreground)[-_]/i, '').replace(/[-_]group$/i, '').replace(/[-_]+/g, ' ')
}

function App() {
  const uploads = useUploadJob()
  const [current, setCurrent] = useState<{ id: string; title: string; scene: Scene }>()
  const [loading, setLoading] = useState<string | undefined>('Opening preset…')
  const [incoming, setIncoming] = useState<string>(presets[0].photo)
  const [incomingRatio, setIncomingRatio] = useState<number>()
  const [error, setError] = useState<string>()
  const [mode, setMode] = useState<Mode>('still')
  const [xray, setXray] = useState(false)
  const [slowMo, setSlowMo] = useState(false)
  const [sound, setSound] = useState(false)
  const [audio] = useState(createImpactAudio)
  const [tool, setTool] = useState<Tool>('slingshot')
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('all')
  const [gravity, setGravity] = useState<Vector>(zeroGravity)
  const [pins, setPins] = useState<Set<number>>(() => new Set())
  const [highlight, setHighlight] = useState<number>()
  const [lock, setLock] = useState(0)
  const previousGravity = useRef<Vector>(floor)
  const currentMode = useRef<Mode>('still')
  const [hovering, setHovering] = useState(false)
  const dragDepth = useRef(0)
  const input = useRef<HTMLInputElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const controller = useRef<AbortController | null>(null)
  const simulation = useRef<ReturnType<typeof createPhysics> | null>(null)
  const autoLoaded = useRef<string | undefined>(undefined)

  function begin(message: string, preview: string) {
    controller.current?.abort()
    const request = new AbortController()
    controller.current = request
    setLoading(message)
    setIncomingRatio(undefined)
    setIncoming(preview)
    setError(undefined)
    return request.signal
  }

  function show(id: string, title: string, scene: Scene) {
    setXray(false)
    setGravity(zeroGravity)
    previousGravity.current = floor
    setLock(0)
    setPins(new Set())
    setHighlight(undefined)
    setCurrent({ id, title, scene })
  }

  function finish(signal: AbortSignal) {
    if (!signal.aborted) {
      setLoading(undefined)
      setIncoming('')
    }
  }

  async function selectPreset(preset: typeof presets[number]) {
    const signal = begin('Opening preset…', preset.photo)
    try {
      const scene = await loadPreset(preset, signal)
      if (!signal.aborted) show(preset.id, preset.name, scene)
    } catch (cause) {
      if (!signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not open the preset.')
    } finally {
      finish(signal)
    }
  }

  function loadUploaded(photo: UploadedPhoto) {
    controller.current?.abort()
    setLoading(undefined)
    setIncoming('')
    setError(undefined)
    show(photo.id, photo.title, photo.scene)
  }

  useEffect(() => {
    if (uploads.job?.phase !== 'ready') return
    if (autoLoaded.current === uploads.job.photo.id) return
    autoLoaded.current = uploads.job.photo.id
    loadUploaded(uploads.job.photo)
  }, [uploads.job])

  useEffect(() => {
    void selectPreset(presets[0])
    return () => controller.current?.abort()
  }, [])

  useLayoutEffect(() => {
    if (!current || !canvas.current) return
    const physics = createPhysics(canvas.current, current.scene, next => {
      if (next === 'still' && currentMode.current === 'resetting') setLock(value => value + 1)
      currentMode.current = next
      setMode(next)
    }, audio.impact)
    simulation.current = physics
    physics.drop()
    return () => {
      physics.destroy()
      simulation.current = null
    }
  }, [current, audio])

  useEffect(() => () => audio.destroy(), [audio])
  useEffect(() => simulation.current?.xray(xray), [current, xray])
  useEffect(() => simulation.current?.slowMotion(slowMo), [current, slowMo])
  useEffect(() => simulation.current?.setTool(tool), [current, tool])
  useEffect(() => simulation.current?.setSurfaceMode(surfaceMode), [current, surfaceMode])
  useEffect(() => simulation.current?.highlight(highlight), [current, highlight])

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    dragDepth.current = 0
    setHovering(false)
    const file = event.dataTransfer.files[0]
    if (file) void uploads.start(file)
  }

  const disabled = !current || mode === 'resetting'
  const scene = current?.scene
  const active = mode !== 'still'
  const supportCount = surfaceMode === 'frame' ? 0 : (scene?.surfaces.filter(surface => surfaceMode === 'all' || isGround(surface)).length ?? 0)
  const stageRatio = incoming
    ? incomingRatio ?? (scene ? scene.width / scene.height : 4 / 3)
    : scene ? scene.width / scene.height : 4 / 3
  const telemetry = gravityTelemetry(gravity)
  const toolInfo = tools.find(item => item.id === tool)!
  const thumbnails = useMemo(() => scene?.sprites.map(thumbnail) ?? [], [scene])

  function aim(vector: Vector) {
    const next = Math.hypot(vector.x, vector.y) < 0.05 ? zeroGravity : vector
    if (next.x || next.y) previousGravity.current = next
    simulation.current?.setGravity(next)
    setGravity(next)
  }

  function toggleZero() {
    aim(gravity.x || gravity.y ? zeroGravity : previousGravity.current)
    simulation.current?.drop()
  }

  function primary() {
    if (disabled) return
    if (active) simulation.current?.reset()
    else simulation.current?.drop()
  }

  function pin(index: number) {
    if (disabled) return
    const next = new Set(pins)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    simulation.current?.setPinned(index, next.has(index))
    setPins(next)
  }

  async function toggleSound() {
    const enable = !sound
    setSound(enable)
    if (!await audio.setEnabled(enable)) setSound(false)
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const target = event.target
      if (event.altKey || event.metaKey || event.ctrlKey || event.repeat
        || (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select')))) return
      const key = event.key.toLowerCase()
      const selected = tools.find(item => item.key === key)
      if (selected) setTool(selected.id)
      else if (key === ' ') primary()
      else if (key === 'r') { if (!disabled) simulation.current?.reset() }
      else if (key === 'z') toggleZero()
      else if (key === 'e') { if (!disabled) simulation.current?.explode() }
      else if (key === 'q') { if (!disabled) simulation.current?.earthquake() }
      else if (key === 's') setSlowMo(value => !value)
      else if (key === 'l') setSurfaceMode(value => surfaceModes[(surfaceModes.findIndex(item => item.id === value) + 1) % surfaceModes.length].id)
      else if (key === 'h') setXray(value => !value)
      else if (key === 'm') void toggleSound()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  })

  return (
    <main
      className="studio h-dvh overflow-hidden"
      onDragEnter={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        dragDepth.current++
        setHovering(true)
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setHovering(false)
      }}
      onDrop={onDrop}
    >
      <header className="studio-bar">
        <div className="identity">
          <a href="/" className="lab-mark" title="Back to NB3 LAB" style={{ textDecoration: 'none' }}><Icon name="logo" size={19} /></a>
          <a href="/" className="lab-name" title="Back to NB3 LAB" style={{ textDecoration: 'none' }}>NB3 LAB <span>//</span></a>
          <h1>01 <span>·</span> DROP GRAVITY</h1>
          <span className="capability">SVG_LAYERING + PHYSICS</span>
        </div>
        <nav className="presets" aria-label="Presets">
          {presets.map((preset, index) => (
            <button type="button" className="preset" key={preset.id} title={preset.name} aria-label={preset.name}
              aria-pressed={current?.id === preset.id} onClick={() => void selectPreset(preset)}>
              <span className="preset-index">{String(index + 1).padStart(2, '0')}</span>
              <span className="preset-label">{preset.name === 'Cozy Desk Chaos' ? 'Cozy Desk' : preset.name}</span>
            </button>
          ))}
          {uploads.photos.map((photo, index) => (
            <button type="button" className="preset upload-preset" key={photo.id} title={photo.title}
              aria-pressed={current?.id === photo.id} onClick={() => loadUploaded(photo)}>
              <span className="preset-index" aria-hidden="true">{String(presets.length + index + 1).padStart(2, '0')}</span>
              <span className="preset-label">{index === 0 ? 'Your Photo' : `Your Photo ${index + 1}`}</span>
            </button>
          ))}
        </nav>
        <div className="bar-actions">
          <button className="switch-btn upload" type="button" onClick={() => input.current?.click()} aria-label="Upload Photo"><Icon name="upload" size={15} /><span>Upload</span></button>
          <button className="trigger" type="button" disabled={disabled} onClick={primary}>
            <Icon name={active ? 'reset' : 'drop'} size={16} />
            <span>{active ? 'Reassemble' : 'Drop Gravity'}</span>
            <kbd aria-hidden="true">SPACE</kbd>
          </button>
        </div>
        <input ref={input} type="file" className="sr-only" aria-label="Choose a photo" tabIndex={-1}
          accept="image/*,.heic,.heif" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void uploads.start(file)
          }} />
      </header>

      <div className="studio-body">
        <section className="stage" aria-label="Photo stage" aria-busy={Boolean(loading)}>
          <div className="stage-header" data-upload={Boolean(uploads.job)}>
            <span className="stage-title"><i />{current?.title ?? presets[0].name}</span>
            {uploads.job && <UploadJobPill job={uploads.job} active={uploads.job.phase === 'ready' && current?.id === uploads.job.photo.id}
              onDismiss={uploads.cancel} onRetry={file => void uploads.start(file)} onLoad={loadUploaded} />}
            <span className="stage-tool"><Icon name={tool} size={14} /> {toolInfo.name} <kbd aria-hidden="true">{toolInfo.key}</kbd></span>
          </div>
          <div className="stage-area">
            <div className="artwork" style={{ '--stage-ratio': stageRatio } as CSSProperties} data-tool={tool}>
              {current && <canvas ref={canvas} aria-label={`Interactive canvas for ${current.title}`} />}
              {incoming && <img className="pending-photo" src={incoming} alt="" key={incoming}
                onLoad={event => setIncomingRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
                onError={event => { event.currentTarget.hidden = true }} />}
              <div className="registration" aria-hidden="true"><i /><i /><i /><i /></div>
              {lock > 0 && mode === 'still' && !loading && <div className="lock-flash" key={lock} aria-hidden="true" onAnimationEnd={() => setLock(0)}><span>PHOTO INTACT</span></div>}
              {loading && <div className="stage-overlay">
                <div className="loading-card" role="status">
                  <div className="progress-track"><span /></div>
                  <strong>{loading}</strong>
                </div>
              </div>}
              {hovering && <div className="stage-overlay file-overlay"><Icon name="upload" size={30} /><strong>Drop your photo here</strong></div>}
            </div>
          </div>
          <div className="stage-hint"><span>{toolInfo.hint}</span><span>{active ? 'REASSEMBLE' : 'DROP / REASSEMBLE'} <kbd aria-hidden="true">{active ? 'R' : 'SPACE'}</kbd></span></div>
          {error && <div className="error" role="alert">{error}</div>}
        </section>

        <aside className="dock" aria-label="Instrument dock">
          <GravityCompass vector={gravity} onVector={aim} onZero={toggleZero} />

          <section className="tool-module" aria-label="Tool controls">
            <h2 className="module-name">Canvas tools</h2>
            <div className="tool-bank">
              {tools.map(item => <button type="button" className="switch-btn tool" key={item.id}
                aria-pressed={item.id === tool} onClick={() => setTool(item.id)} title={item.hint}>
                <Icon name={item.id} size={16} /><kbd aria-hidden="true">{item.key}</kbd><span>{item.name}</span>
              </button>)}
            </div>
            <div className="switch-bank">
              <button type="button" className="switch-btn" onClick={() => simulation.current?.earthquake()} disabled={disabled}><Icon name="quake" /> Earthquake <kbd aria-hidden="true">Q</kbd></button>
              <button type="button" className="switch-btn" onClick={() => simulation.current?.explode()} disabled={disabled}><Icon name="explode" /> Explode <kbd aria-hidden="true">E</kbd></button>
              <button type="button" className="switch-btn" aria-pressed={slowMo} onClick={() => setSlowMo(value => !value)}><Icon name="slow" /> 0.35× Slow-Mo <kbd aria-hidden="true">S</kbd></button>
              <button type="button" className="switch-btn" aria-pressed={sound} onClick={() => void toggleSound()}><Icon name="sound" /> Impact Audio <kbd aria-hidden="true">M</kbd></button>
            </div>
          </section>

          <section className="surface-module" aria-label="World surfaces">
            <h2 className="module-name"><span>World Surfaces <b>{String(supportCount).padStart(2, '0')}</b></span><kbd aria-hidden="true">L</kbd></h2>
            <div className="surface-bank">
              {surfaceModes.map(item => <button key={item.id} type="button" className="switch-btn" title={item.hint}
                aria-pressed={surfaceMode === item.id} onClick={() => setSurfaceMode(item.id)}>{item.label}</button>)}
            </div>
          </section>

          <section className="layer-module" aria-label="Layers">
            <h2 className="module-name"><span>Layers <b>{String(scene?.sprites.length ?? 0).padStart(2, '0')}</b></span>
              <button type="button" className="switch-btn xray" aria-pressed={xray} onClick={() => setXray(value => !value)}><Icon name="xray" size={13} /> Hitboxes <kbd aria-hidden="true">H</kbd></button>
            </h2>
            <ol className="layers">
              {scene?.sprites.map((sprite, index) => {
                const name = layerName(sprite.name)
                const pinned = pins.has(index)
                return (
                  <li className="layer" key={index} style={{ '--layer-ink': layerColor(index) } as CSSProperties} data-highlight={highlight === index} data-pinned={pinned}
                    onPointerEnter={() => setHighlight(index)} onPointerLeave={() => setHighlight(undefined)}
                    onFocus={() => setHighlight(index)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setHighlight(undefined) }}>
                    <img src={thumbnails[index]} alt="" />
                    <span className="layer-name" title={name}>{name}</span>
                    <button type="button" className="switch-btn layer-action" disabled={disabled || pinned} aria-label={`Pop ${name}`}
                      onClick={() => simulation.current?.pop(index)}>Pop</button>
                    <button type="button" className="switch-btn layer-action pin" disabled={disabled} aria-label={`Pin ${name}`} aria-pressed={pinned}
                      title={pinned ? 'Unpin layer' : 'Pin layer'} onClick={() => pin(index)}><Icon name="pin" size={13} /></button>
                  </li>
                )
              })}
            </ol>
          </section>
        </aside>
      </div>

      <footer className="telemetry">
        <span className="live-status" data-mode={mode} data-loading={Boolean(loading)} role="status"><i />{loading ? 'Processing' : current ? modeLabels[mode] : 'No photo loaded'}</span>
        <span className="photo-metrics">{scene ? `${scene.sprites.length} LAYERS   /   ${scene.width} × ${scene.height}` : '—'}</span>
        <span className="g-metrics"><b>{telemetry.magnitude.toFixed(2)} G</b><span> / </span>{telemetry.magnitude < 0.05 ? 'ZERO-G' : `${String(telemetry.angle).padStart(3, '0')}°`}</span>
        <span className="rate-metric">{slowMo ? '0.35× TIME' : '1.00× TIME'}</span>
      </footer>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
