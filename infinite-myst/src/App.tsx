import { useEffect, useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import { showcase, type PresetId, type Showcase } from '../server/showcase.mjs'
import lanternAlley from './lib/presets/lantern-alley.json'
import glasshouse from './lib/presets/glasshouse.json'
import { loadImage, toDataURL, type PicturePoint, type RoomAssets } from './lib/assets'
import { buildScene, createRenderer, mountScene, type DebugView, type PortalHit } from './lib/sceneBuilder'

interface Hotspot {
  point: PicturePoint
  label: string
  actionLabel: string
}

interface Room {
  id: string
  parent: string | null
  name: string
  note: string
  assets: RoomAssets
  hotspot?: Hotspot
}

type WorldId = PresetId | 'upload'

interface World {
  rooms: Room[]
  active: Room
}

function worldAt(room: Room): World {
  return { rooms: [room], active: room }
}

const assetBase = import.meta.env.BASE_URL
const keyStorage = 'nb3-gemini-api-key'

function withBase(url: string) {
  return url.startsWith('/') ? `${assetBase}${url.slice(1)}` : url
}

function rebaseAssets(assets: RoomAssets): RoomAssets {
  return {
    image: withBase(assets.image),
    depth: withBase(assets.depth),
    normals: withBase(assets.normals),
    ...(assets.svg ? { svg: withBase(assets.svg) } : {}),
  }
}

const presetAssets = {
  'lantern-alley': {
    root: rebaseAssets(lanternAlley.root),
    destination: rebaseAssets(lanternAlley.destination),
  },
  glasshouse: {
    root: rebaseAssets(glasshouse.root),
    destination: rebaseAssets(glasshouse.destination),
  },
}
const firstPreset = showcase[0]

function presetRoom(preset: Showcase): Room {
  return {
    id: preset.id,
    parent: null,
    name: preset.name,
    note: preset.note,
    hotspot: {
      point: preset.point,
      label: preset.passage,
      actionLabel: `Cross to ${preset.destinationName}`,
    },
    assets: presetAssets[preset.id].root,
  }
}

const minimumWarp = 980
const movementKeys = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright'])

async function requestRoom(path: string, payload: object, key: string): Promise<RoomAssets> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key.trim() ? { 'x-gemini-api-key': key.trim() } : {}),
    },
    body: JSON.stringify(payload),
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.error || 'The room could not be generated.')
  return body
}

async function imagePayload(url: string) {
  if (url.startsWith('data:')) return url
  const response = await fetch(url)
  if (!response.ok) throw new Error('The source image is unavailable.')
  return toDataURL(await response.blob())
}

async function prepareUpload(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    const extension = /^image\/(png|jpeg|webp)$/.test(file.type)
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    if (extension && scale === 1 && file.size < 8_000_000) return toDataURL(file)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function PortalIcon({ size = 22 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <circle cx="16" cy="16" r="11.5" stroke="currentColor" strokeWidth="1.3" />
    <ellipse cx="16" cy="16" rx="5" ry="11.5" transform="rotate(43 16 16)" stroke="currentColor" strokeWidth="1.2" />
    <path d="M16 0v5m0 22v5M0 16h5m22 0h5" stroke="currentColor" />
    <circle cx="16" cy="16" r="1.6" fill="currentColor" />
  </svg>
}

function LabMark() {
  return <svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true">
    <path d="M18 4l2 2-2 2c-.3 6-4.8 10.5-10.5 10.5H4L2.8 16l2.2-1c5 1 9.5-2 10.5-7.5L18 4Z" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
    <path d="M8 16.5c4.4-1 7.3-3.7 8.6-7.4M4.5 5v4m-2-2h4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
  </svg>
}

function UploadIcon() {
  return <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M10 12V3m-4 4 4-4 4 4M3.5 12v4.5h13V12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export function App() {
  const [worldId, setWorldId] = useState<WorldId>(firstPreset.id)
  const [worlds, setWorlds] = useState<Partial<Record<WorldId, World>>>(() => ({
    [firstPreset.id]: worldAt(presetRoom(firstPreset)),
  }))
  const { rooms, active } = worlds[worldId]!
  const [autoPeek, setAutoPeek] = useState(true)
  const [portal, setPortal] = useState<PortalHit | null>(null)
  const [cue, setCue] = useState('')
  const [separation, setSeparation] = useState(0)
  const [debug, setDebug] = useState<DebugView>('scene')
  const [job, setJob] = useState<'entering' | 'uploading' | null>(null)
  const [ready, setReady] = useState('')
  const [layerCount, setLayerCount] = useState(0)
  const [error, setError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [apiKey, setApiKey] = useState(() => {
    try {
      return localStorage.getItem(keyStorage)?.trim() ?? ''
    } catch {
      return ''
    }
  })
  const [layered, setLayered] = useState(false)

  useEffect(() => {
    try {
      if (apiKey.trim()) localStorage.setItem(keyStorage, apiKey.trim())
      else localStorage.removeItem(keyStorage)
    } catch {
      // Ignore storage errors.
    }
  }, [apiKey])

  const canvas = useRef<HTMLCanvasElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const iris = useRef<HTMLDivElement>(null)
  const telemetry = useRef<HTMLDivElement>(null)
  const cutawayShortcut = useRef(false)
  const pin = useRef<HTMLButtonElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const renderer = useRef<ReturnType<typeof createRenderer> | null>(null)
  const engine = useRef<ReturnType<typeof mountScene> | null>(null)
  const pointerDown = useRef<{ start: PicturePoint; last: PicturePoint; orbit: boolean; moved: boolean } | null>(null)
  const current = useRef({ separation, autoPeek, debug, portal, entering: false })
  current.current = { separation, autoPeek, debug, portal, entering: job === 'entering' }

  useEffect(() => {
    let canceled = false
    let dispose: (() => void) | undefined
    buildScene(active.assets).then(scene => {
      if (canceled) {
        scene.dispose()
        return
      }
      try {
        renderer.current ??= createRenderer(canvas.current!)
        const instance = mountScene(renderer.current, scene, {
          hotspot: active.hotspot?.point,
          marker: pin.current,
          labels: overlay.current!,
          iris: iris.current!,
          telemetry: telemetry.current!,
        }, () => current.current)
        engine.current = instance
        dispose = () => {
          instance.dispose()
          scene.dispose()
        }
        setLayerCount(scene.layerCount)
        setReady(active.id)
      } catch (error) {
        scene.dispose()
        setError(message(error))
      }
    }).catch(error => {
      if (!canceled) setError(message(error))
    })
    return () => {
      canceled = true
      dispose?.()
      engine.current = null
    }
  }, [active])

  useEffect(() => () => {
    renderer.current?.dispose()
    renderer.current = null
  }, [])

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const key = event.key.toLowerCase()
      if (event.type === 'keydown' && (event.ctrlKey || event.metaKey || event.altKey)) return
      if (event.type === 'keydown' && key === 'escape') {
        if (!current.current.entering) setPortal(null)
        return
      }
      const editing = event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable]')
      if (event.type === 'keydown' && key === 'c' && !event.repeat && !editing && cutawayShortcut.current) {
        event.preventDefault()
        setSeparation(value => value === 1 ? 0 : 1)
        setPortal(null)
        return
      }
      if (!movementKeys.has(key)) return
      if (event.type === 'keyup') {
        engine.current?.key(key, false)
        return
      }
      if (editing) return
      event.preventDefault()
      engine.current?.key(key, true)
    }
    const clear = () => engine.current?.clearKeys()
    window.addEventListener('keydown', handleKey)
    window.addEventListener('keyup', handleKey)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('keyup', handleKey)
      window.removeEventListener('blur', clear)
    }
  }, [])

  function resetView() {
    setReady('')
    setPortal(null)
    setCue('')
    setSeparation(0)
    setDebug('scene')
    setError('')
  }

  function selectRoom(room: Room, discovered = false) {
    if (room.id === active.id) return
    resetView()
    setWorlds(previous => ({
      ...previous,
      [worldId]: { active: room, rooms: discovered ? [...rooms, room] : rooms },
    }))
  }

  function openWorld(id: WorldId, root?: Room) {
    resetView()
    if (root) setWorlds(previous => ({ ...previous, [id]: worldAt(root) }))
    setWorldId(id)
  }

  function selectWorld(id: WorldId) {
    if (id === worldId || job) return
    if (worlds[id]) {
      openWorld(id)
      return
    }
    const preset = showcase.find(preset => preset.id === id)
    if (preset) openWorld(id, presetRoom(preset))
  }

  function setCutaway(value: number) {
    setSeparation(value)
    setPortal(null)
  }

  function pointerPosition(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
  }

  async function enterPortal(hit: PortalHit | null, marker = false) {
    if (!hit || job) return
    setPortal(hit)
    setJob('entering')
    setError('')
    const started = performance.now()
    const direction = cue.trim()
    const preset = !direction && showcase.find(({ id, opening }) => id === active.id &&
      (marker || (hit.x >= opening.left && hit.x <= opening.right && hit.y >= opening.top && hit.y <= opening.bottom)))
    try {
      let room = preset ? rooms.find(room => room.id === preset.destination) : undefined
      const discovered = !room
      if (!room) {
        const assets = preset
          ? presetAssets[preset.id].destination
          : await requestRoom('/api/infinite-myst/enter-portal', {
            image: await imagePayload(active.assets.image),
            x: hit.x,
            y: hit.y,
            cue: direction,
            layered,
          }, apiKey)
        room = {
          id: preset ? preset.destination : crypto.randomUUID(),
          name: preset ? preset.destinationName : direction.slice(0, 44) || `Beyond the portal ${rooms.length}`,
          note: preset ? preset.destinationNote : 'Generated room',
          parent: active.id,
          assets,
        }
      }
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await new Promise(resolve => window.setTimeout(resolve, Math.max(0, minimumWarp - (performance.now() - started))))
      }
      selectRoom(room, discovered)
    } catch (error) {
      setPortal(null)
      setError(message(error))
    } finally {
      setJob(null)
    }
  }

  async function openUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || job) return
    setJob('uploading')
    setError('')
    try {
      const image = await prepareUpload(file)
      const assets = await requestRoom('/api/infinite-myst/analyze-scene', { image }, apiKey)
      const room = {
        id: crypto.randomUUID(),
        parent: null,
        name: file.name.replace(/\.[^.]+$/, ''),
        note: 'Uploaded scene',
        assets,
      }
      openWorld('upload', room)
    } catch (error) {
      setError(message(error))
    } finally {
      setJob(null)
    }
  }

  function ancestry(room: Room): Room[] {
    const path = [room]
    let parent = room.parent
    while (parent) {
      const previous = rooms.find(candidate => candidate.id === parent)
      if (!previous) break
      path.unshift(previous)
      parent = previous.parent
    }
    return path
  }

  const breadcrumb = ancestry(active)
  const loadingScene = active.id !== ready
  const canCutAway = !job && !loadingScene && layerCount > 0 && debug === 'scene'
  cutawayShortcut.current = canCutAway
  const orbitMode = separation > 0.2 && debug === 'scene'
  const modeLabel = debug === 'scene' ? (orbitMode ? 'CUTAWAY' : 'OPTICAL') : debug === 'depth' ? 'DEPTH X-RAY' : 'NORMALS X-RAY'
  const roomNumber = String(rooms.findIndex(room => room.id === active.id) + 1).padStart(2, '0')
  const worldPreset = showcase.find(preset => preset.id === worldId)
  const hasUnvisitedDestination = worldPreset && !rooms.some(room => room.id === worldPreset.destination)
  const roomTotal = String(rooms.length + Number(Boolean(hasUnvisitedDestination))).padStart(2, '0')
  const presets: { id: WorldId; label: string }[] = [
    ...showcase.map(({ id, name }) => ({ id, label: name })),
    ...(worlds.upload ? [{ id: 'upload' as const, label: 'My image' }] : []),
  ]

  return (
    <div className="shell">
      <header className="masthead">
        <div className="brand">
          <a href="/" className="brand-mark" title="Back to NB3 LAB" style={{ textDecoration: 'none' }}><LabMark /></a>
          <div className="brand-type"><a href="/" title="Back to NB3 LAB" style={{ color: 'inherit', textDecoration: 'none' }}>NB3 LAB</a><span className="brand-slash">/</span><h1>03 · INFINITE MYST</h1></div>
          <span className="capability">DEPTH + NORMALS + PORTALS</span>
        </div>
        <div className="world-switch" role="group" aria-label="World preset">
          {presets.map(preset => <button key={preset.id} type="button" aria-pressed={worldId === preset.id}
            disabled={Boolean(job)} onClick={() => selectWorld(preset.id)}>{preset.label}</button>)}
        </div>
        <div className="header-actions">
          <button className="upload-button" onClick={() => upload.current?.click()} disabled={Boolean(job)} aria-label="Open Image">
            <UploadIcon /> <span>Open Image</span>
          </button>
          <button className="quiet-button settings-button" type="button" aria-label="Settings"
            onClick={() => setSettingsOpen(value => !value)} aria-expanded={settingsOpen}>
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
              <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" />
              <path d="M7 3v4m6 1v4m-5 1v4" stroke="currentColor" strokeWidth="2" />
            </svg>
          </button>
          <button className="cutaway-button" type="button" aria-label="3D Cutaway"
            aria-pressed={separation === 1 && debug === 'scene'} disabled={!canCutAway}
            onClick={() => setCutaway(separation === 1 ? 0 : 1)}>
            <svg width="15" height="15" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m10 2 7 4-7 4-7-4 7-4Zm7 8-7 4-7-4m14 4-7 4-7-4" stroke="currentColor" strokeLinejoin="round" />
            </svg>
            <span>3D Cutaway</span><kbd aria-hidden="true">C</kbd>
          </button>
          <input ref={upload} type="file" accept="image/*" aria-label="Open a photo or drawing" hidden onChange={openUpload} />
        </div>
        {settingsOpen && <div className="settings">
          <label htmlFor="api-key">Gemini API key <small>Optional</small></label>
          <input id="api-key" type="password" autoComplete="off" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="Use the server key" />
          <label className="settings-check"><input type="checkbox" checked={layered} onChange={event => setLayered(event.target.checked)} /> Separate foreground in generated rooms</label>
        </div>}
      </header>

      <main className="workspace">
        <section className="viewer" aria-label="Room viewer">
          <nav className="breadcrumb flex items-center gap-2" aria-label="Room breadcrumb">
            <PortalIcon size={16} />
            {breadcrumb.map((room, index) => <span className="flex items-center gap-2" key={room.id}>
              {!!index && <span className="separator" aria-hidden="true">/</span>}
              <button aria-current={room.id === active.id ? 'page' : undefined} disabled={Boolean(job)}
                onClick={() => selectRoom(room)}>{room.name}</button>
            </span>)}
          </nav>
          <div className="viewport" data-orbit={orbitMode} data-ready={!loadingScene}
            data-layers={loadingScene ? 0 : layerCount} data-view={debug}>
            <div className="optical-frame" aria-hidden="true">
              <span className="frame-corner upper-left" /><span className="frame-corner upper-right" />
              <span className="frame-corner lower-left" /><span className="frame-corner lower-right" />
            </div>
            {loadingScene && <img className="preview-image" src={active.assets.image} alt="" />}
            <canvas ref={canvas} aria-label="Interactive 3D room" tabIndex={0}
              style={{ visibility: loadingScene ? 'hidden' : undefined }}
              onPointerMove={event => {
                const drag = pointerDown.current
                if (drag && Math.hypot(drag.start.x - event.clientX, drag.start.y - event.clientY) > 8) drag.moved = true
                if (drag?.orbit) {
                  if (drag.moved) engine.current?.orbit(event.clientX - drag.last.x, event.clientY - drag.last.y)
                  drag.last = { x: event.clientX, y: event.clientY }
                  return
                }
                const { x, y } = pointerPosition(event)
                engine.current?.move(2 * x - 1, 1 - 2 * y)
              }}
              onPointerLeave={() => engine.current?.move(0, 0)}
              onPointerDown={event => {
                if (event.button !== 0 || !event.isPrimary || job) return
                const point = { x: event.clientX, y: event.clientY }
                pointerDown.current = { start: point, last: point, orbit: orbitMode, moved: false }
                event.currentTarget.setPointerCapture(event.pointerId)
              }}
              onLostPointerCapture={() => { pointerDown.current = null }}
              onPointerCancel={() => { pointerDown.current = null; engine.current?.move(0, 0) }}
              onPointerUp={event => {
                const drag = pointerDown.current
                pointerDown.current = null
                if (!drag || drag.moved || Math.hypot(drag.start.x - event.clientX, drag.start.y - event.clientY) > 8) return
                const { x, y } = pointerPosition(event)
                void enterPortal(engine.current?.pick(x, y) ?? null)
              }} />
            <div ref={overlay} className="depth-labels" aria-hidden="true" />
            {active.hotspot && <button key={active.id} ref={pin} className="hotspot hotspot-rift"
              aria-label={active.hotspot.actionLabel} style={{ visibility: 'hidden' }} disabled={Boolean(job)}
              onClick={() => void enterPortal(engine.current?.hotspot ?? null, true)}>
              <span className="hotspot-target" /><span className="hotspot-label">{active.hotspot.label}</span>
            </button>}
            <div ref={iris} className={`warp${loadingScene && !error ? ' warp-loading' : ''}`} aria-hidden="true" />
            {(job || loadingScene && !error) && <div className="scene-status" role="status">
              <PortalIcon size={16} /> {job === 'entering' ? 'Crossing the portal' : job === 'uploading' ? 'Analyzing your image' : 'Assembling room'}
            </div>}
            {!loadingScene && !job && <span className="view-mode"><i />{modeLabel}</span>}
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </section>

        <aside className="controls" aria-label="Exploration controls">
          <section className="panel portal-panel">
            <div className="panel-title"><PortalIcon size={16} /><h2>Portal</h2></div>
            <p className="panel-copy">{orbitMode ? 'Click to cross. Drag to orbit.' : 'Click the photo to cross.'}</p>
            <details className="portal-direction">
              <summary>Optional direction</summary>
              <input id="cue" aria-label="Direction for the next room" placeholder="A hidden garden…" maxLength={300}
                disabled={Boolean(job)} value={cue} onChange={event => setCue(event.target.value)} />
            </details>
          </section>

          <section className="panel">
            <div className="panel-title"><span className="panel-glyph" aria-hidden="true">▱</span><h2>Optics</h2></div>
            <div className="segmented" role="group" aria-label="3D debug view">
              {(['scene', 'depth', 'normals'] as const).map(view => <button key={view} aria-pressed={debug === view}
                disabled={Boolean(job)} onClick={() => { setDebug(view); setPortal(null) }}>{view}</button>)}
            </div>
            <div className="range-label">
              <label htmlFor="separation">Layer separation</label><output htmlFor="separation">{Math.round(separation * 100)}%</output>
            </div>
            <input id="separation" type="range" min="0" max="100" value={Math.round(separation * 100)}
              disabled={!canCutAway} style={{ '--progress': `${separation * 100}%` } as React.CSSProperties}
              onChange={event => setCutaway(Number(event.target.value) / 100)} />
            <button className="auto-peek" type="button" aria-pressed={autoPeek} onClick={() => setAutoPeek(value => !value)}>
              <span>Auto-peek</span><span className="toggle-light" aria-hidden="true" />
            </button>
          </section>

          <section className="panel telemetry-panel">
            <div className="panel-title"><span className="panel-glyph" aria-hidden="true">≋</span><h2>Telemetry</h2></div>
            <div className="telemetry" ref={telemetry}>
              <div><span>FOV</span><strong data-fov>42°</strong></div>
              <div><span>Yaw</span><strong data-yaw>000°</strong></div>
              <div><span>Pitch</span><strong data-pitch>00°</strong></div>
            </div>
          </section>
          <section className="panel atlas">
            <div className="panel-title"><span className="panel-glyph" aria-hidden="true">⌖</span><h2>Room map</h2><span className="room-count">{rooms.length}</span></div>
            <ul>
              {rooms.map((room, index) => <li key={room.id} style={{ '--depth': Math.min(ancestry(room).length - 1, 4) } as React.CSSProperties}>
                <button onClick={() => selectRoom(room)} aria-current={active.id === room.id ? 'location' : undefined} disabled={Boolean(job)}>
                  <span className="room-index">{String(index + 1).padStart(2, '0')}</span><img src={room.assets.image} alt="" />
                  <span><strong>{room.name}</strong><small>{room.note}</small></span>
                  {active.id === room.id && <span className="map-current" aria-label="Current room" />}
                </button>
              </li>)}
            </ul>
          </section>
        </aside>
      </main>
      <footer className="viewer-footer">
        <div className="studio-status"><i className={job ? 'busy-led' : ''} />{job ? 'ACTIVE' : loadingScene ? 'STANDBY' : 'INTACT'}</div>
        <div className="footer-readout"><span>ROOM <b>{roomNumber}/{roomTotal}</b></span><span>DEPTH PLANES <b>{loadingScene ? '—' : String(layerCount + 1).padStart(2, '0')}</b></span></div>
        <div className="movement">{orbitMode ? <span>DRAG TO ORBIT</span> : <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span>MOVE</span></>}</div>
      </footer>
    </div>
  )
}
