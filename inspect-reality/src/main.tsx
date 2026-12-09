import { useEffect, useReducer, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Inspector } from './Inspector'
import { editCommands, parseCommand, type ConsoleEntry } from './Console'
import { Viewport, type Comparison } from './Viewport'
import { loadImage, parseScene, snapshot, summarize, textMetrics, toPng, type Layer, type Scene } from './scene'
import { initialHistory, sceneHistory } from './history'
import './styles.css'

const assetBase = import.meta.env.BASE_URL
const keyStorage = 'nb3-gemini-api-key'

const presets = [
  { id: 'neon-cafe', name: 'Neon Café', path: `${assetBase}presets/neon-cafe.json`, photo: 'neon-cafe.jpg' },
  { id: 'studio-desk', name: 'Studio Desk', path: `${assetBase}presets/studio-desk.json`, photo: 'studio-desk.jpg' },
  { id: 'midnight-diner', name: 'Midnight Diner', path: `${assetBase}presets/midnight-diner.json`, photo: 'midnight-diner.jpg' },
]

function readStoredApiKey() {
  try {
    return localStorage.getItem(keyStorage)?.trim() || ''
  } catch {
    return ''
  }
}

async function invoke<T>(path: string, body: object): Promise<T> {
  const apiKey = readStoredApiKey()
  const response = await fetch('/api/inspect-reality/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
    },
    body: JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'The image server returned an error.')
  return result as T
}

function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The photo could not be read.'))
    reader.readAsDataURL(file)
  })
}

function App() {
  const [history, dispatch] = useReducer(sceneHistory, initialHistory)
  const { scene } = history
  const baseline = useRef<Layer[]>([])
  const group = useRef<number | null>(null)
  const nextGroup = useRef(0)
  const [snapped, setSnapped] = useState<Layer | null>(null)
  const [preset, setPreset] = useState(presets[0].id)
  const [name, setName] = useState(presets[0].photo)
  const [selectedId, setSelected] = useState<string | null>(null)
  const [hovered, setHover] = useState<string | null>(null)
  const [inspect, setInspect] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [comparison, setComparison] = useState<Comparison | null>(null)
  const [entries, setEntries] = useState<ConsoleEntry[]>([])
  const [kept, setKept] = useState<{ scene: Scene; selected: string | null; image: Comparison } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const selected = scene?.layers.find(layer => layer.id === selectedId)

  function applyScene(next: Scene, fileName: string, presetId: string) {
    baseline.current = next.layers
    dispatch({ type: 'load', scene: next })
    setName(fileName)
    setPreset(presetId)
    setSelected(null)
    setHover(null)
    setComparison(null)
    setKept(null)
    setEntries([])
    setSnapped(null)
  }

  async function openPreset(id: string) {
    const next = presets.find(item => item.id === id)!
    setError('')
    setBusy('Loading ' + next.name + '…')
    try {
      const response = await fetch(next.path)
      if (!response.ok) throw new Error('This preset could not be loaded.')
      const source = next.path.endsWith('.json') ? (await response.json()).svg : await response.text()
      applyScene(await parseScene(source), next.photo, id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The preset could not be opened.')
    } finally {
      setBusy('')
    }
  }

  useEffect(() => { void openPreset(presets[0].id) }, [])

  function append(entry: ConsoleEntry) {
    setEntries(current => [...current.slice(-149), entry])
  }

  function logEdits(node: Layer, patch: Partial<Layer>) {
    const now = Date.now()
    const lines = editCommands(node, patch)
    if (!lines.length) return
    setEntries(current => {
      const next = [...current]
      for (const text of lines) {
        const key = node.id + ':' + text.split(' = ')[0]
        const index = next.findIndex(entry => entry.key === key && now - (entry.time ?? 0) < 450)
        if (index >= 0) next[index] = { key, text, time: now, kind: 'command' }
        else next.push({ key, text, time: now, kind: 'command' })
      }
      return next.slice(-150)
    })
  }

  function update(id: string, patch: Partial<Layer>, log = true) {
    const node = scene?.layers.find(layer => layer.id === id)
    if (!node || (busy && !group.current) || comparison || kept) return
    if (node && log) logEdits(node, patch)
    dispatch({ type: 'edit', group: group.current, edit: current => {
      const target = current.layers.find(layer => layer.id === id)
      if (!target || Object.entries(patch).every(([key, value]) => target[key as keyof Layer] === value)) return current
      return { ...current, layers: current.layers.map(layer => layer === target ? editLayer(layer, patch) : layer) }
    } })
  }

  function groupEdit(active: boolean) {
    group.current = active ? ++nextGroup.current : null
  }

  function navigateHistory(direction: 'undo' | 'redo') {
    if (busy || comparison || kept || group.current !== null) return
    if (!(direction === 'undo' ? history.past.length : history.future.length)) return
    setSnapped(null)
    dispatch({ type: direction })
    append({ text: direction === 'undo' ? 'Scene edit undone.' : 'Scene edit redone.', kind: 'result' })
  }

  const hackTarget = selected?.kind !== 'layer' && selected?.display === 'block'
    ? selected : scene?.layers.find(layer => layer.kind === 'object' && layer.display === 'block')

  function hack(kind: 'neon' | 'giant' | 'snap' | 'reset') {
    if (!scene || busy || comparison || kept) return
    if (kind === 'reset') {
      if (scene.layers.length === baseline.current.length && scene.layers.every((layer, index) => layer === baseline.current[index])) return
      const layers = baseline.current
      dispatch({ type: 'edit', edit: current => ({ ...current, layers }) })
      setSnapped(null)
      setHover(null)
      append({ text: 'Scene reset.', kind: 'result' })
      return
    }
    const featuredId = preset === 'neon-cafe'
      ? 'subject-vespa'
      : preset === 'studio-desk'
        ? 'subject-synth'
        : preset === 'midnight-diner'
          ? 'subject-jukebox'
          : undefined
    const target = (kind === 'neon' && featuredId
      ? scene.layers.find(layer => layer.id === featuredId && layer.display === 'block') : undefined) ?? hackTarget
    if (!target) return
    setSelected(target.id)
    setHover(null)
    if (kind === 'snap') {
      setSnapped(target)
      append({ text: '$0.remove()', kind: 'command' })
      update(target.id, { display: 'none' }, false)
    } else if (kind === 'neon') {
      update(target.id, { filter: 'hue-rotate(163deg) saturate(1.55) drop-shadow(0 0 13px #00e5a0)' })
    } else {
      update(target.id, { transform: (target.transform === 'none' ? '' : target.transform + ' ') + 'scale(1.35)' })
    }
  }

  useEffect(() => {
    if (!snapped) return
    const timer = window.setTimeout(() => setSnapped(null), 285)
    return () => window.clearTimeout(timer)
  }, [snapped])

  function execute(command: string) {
    append({ text: command, kind: 'command' })
    try {
      const action = parseCommand(command, selected)
      if ('bake' in action) {
        if (!scene || busy || comparison || kept) throw new Error('Open an editable scene and wait for the current operation to finish.')
        void bake(false)
      } else if (selected) {
        if (busy || comparison || kept) throw new Error('Return to the editable scene before changing $0.')
        update(selected.id, action.patch, false)
      }
    } catch (failure) {
      append({ text: failure instanceof Error ? failure.message : 'Command failed.', kind: 'error' })
    }
  }

  function demoEdit() {
    if (!scene) return
    let object = 'subject-vespa'
    let patches: Record<string, Partial<Layer>> = {}
    if (preset === 'neon-cafe') {
      object = 'subject-vespa'
      patches = {
        'subject-vespa': { filter: 'hue-rotate(154deg) saturate(1.22)', transform: 'rotate(-3deg)' },
        'title-coffee-code': { text: 'AFTER HOURS', color: '#ffe3a8' },
        'subject-plant': { display: 'none' },
      }
    } else if (preset === 'studio-desk') {
      object = 'subject-synth'
      const liveNode = scene.layers.find(layer => layer.kind === 'text' && /live/i.test(layer.text))
      const shipNode = scene.layers.find(layer => layer.kind === 'text' && /ship/i.test(layer.text))
      patches = {
        'subject-synth': { filter: 'hue-rotate(140deg) saturate(1.3)', transform: 'rotate(-5deg) scale(1.06)' },
        ...(liveNode ? { [liveNode.id]: { text: 'SHIPPED', color: '#00e5a0' } } : {}),
        ...(shipNode ? { [shipNode.id]: { text: 'BUILD', color: '#ffe135' } } : {}),
        'subject-mug': { display: 'none' },
      }
    } else if (preset === 'midnight-diner') {
      object = 'subject-jukebox'
      const titleNode = scene.layers.find(layer => layer.kind === 'text' && /night/i.test(layer.text))
      patches = {
        'subject-jukebox': { filter: 'hue-rotate(170deg) saturate(1.4)', transform: 'rotate(4deg) scale(1.08)' },
        ...(titleNode ? { [titleNode.id]: { text: 'AFTER PARTY', color: '#7df9ff' } } : {}),
        'subject-pancakes': { display: 'none' },
      }
    }
    const baseById = new Map(baseline.current.map(layer => [layer.id, layer]))
    const layers = scene.layers.map(layer => {
      const patch = patches[layer.id]
      if (!patch) return layer
      logEdits(layer, patch)
      return editLayer(baseById.get(layer.id) ?? layer, patch)
    })
    dispatch({ type: 'edit', edit: current => ({ ...current, layers }) })
    setHover(null)
    setSelected(object)
  }

  function toggleInspect() {
    setInspect(value => !value)
    setHover(null)
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 'c') {
        event.preventDefault()
        toggleInspect()
        return
      }
      const target = event.target
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'z') {
        if (target instanceof Element && target.closest('.console-input')) return
        event.preventDefault()
        navigateHistory(event.shiftKey ? 'redo' : 'undo')
        return
      }
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return
      if (selected && !comparison && !kept && !busy && (event.key === 'Delete' || event.key.toLowerCase() === 'h')) {
        event.preventDefault()
        update(selected.id, { display: event.key === 'Delete' || selected.display !== 'none' ? 'none' : 'block' })
      }
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [selected, comparison, kept, busy, history])

  async function upload(file: File) {
    if (busy) return
    setError('')
    if (file.size > 17 * 1024 * 1024) {
      setError('Choose a photo smaller than 17 MB.')
      return
    }
    setBusy('Decomposing photo with Gemini…')
    try {
      let image = await readPhoto(file)
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) image = toPng(await loadImage(image))
      const result = await invoke<{ svg: string }>('decompose', { image })
      applyScene(await parseScene(result.svg), file.name, '')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The photo could not be decomposed.')
    } finally {
      setBusy('')
    }
  }

  async function bake(log = true) {
    if (!scene || !svg.current || busy) return
    if (log) append({ text: 'await reality.bakeLighting()', kind: 'command' })
    setError('')
    setBusy('Baking shadows and reflections…')
    setComparison(null)
    try {
      const before = await snapshot(svg.current, scene)
      const diff = summarize(baseline.current, scene.layers)
      const result = await invoke<{ image: string; cached: boolean }>('bake-reality', { image: before, diff })
      const after = await loadImage(result.image)
      setComparison({ before, after: result.image, png: result.image.startsWith('data:image/png;') ? result.image : toPng(after), cached: result.cached })
      append({ text: result.cached ? 'ImageBitmap · cached lighting pass' : 'ImageBitmap · lighting pass complete', kind: 'result' })
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The lighting pass failed.'
      setError(message)
      append({ text: message, kind: 'error' })
    } finally {
      setBusy('')
    }
  }

  function keepBaked() {
    if (!scene || !comparison) return
    const background = scene.layers.find(layer => layer.kind === 'layer') ?? scene.layers[0]
    if (!background) return
    setKept({ scene, selected: selectedId, image: comparison })
    dispatch({ type: 'replace', scene: { width: scene.width, height: scene.height, layers: [{
      ...background, id: 'layer-baked', kind: 'layer', x: 0, y: 0, w: scene.width, h: scene.height, z: 0,
      transform: 'none', filter: 'none', originalFilter: undefined, decoration: undefined, animation: 'none',
      opacity: 1, display: 'block', src: comparison.png,
    }] } })
    setSelected(null)
    setHover(null)
    setComparison(null)
    append({ text: 'Baked image applied to the viewport.', kind: 'result' })
  }

  function reorder(delta: number) {
    if (!selected || !scene || busy || comparison || kept) return
    const sorted = [...scene.layers].sort((a, b) => a.z - b.z)
    const index = sorted.findIndex(layer => layer.id === selected.id)
    if (index + delta < 0 || index + delta >= sorted.length) return
    logEdits(selected, { z: index + delta })
    dispatch({ type: 'edit', edit: current => {
      const sorted = [...current.layers].sort((a, b) => a.z - b.z)
      const index = sorted.findIndex(layer => layer.id === selected.id)
      const to = index + delta
      if (to < 0 || to >= sorted.length) return current
      const [node] = sorted.splice(index, 1)
      sorted.splice(to, 0, node)
      const positions = new Map(sorted.map((layer, position) => [layer.id, position]))
      return { ...current, layers: current.layers.map(layer => ({ ...layer, z: positions.get(layer.id)! })) }
    } })
  }

  const hidden = scene?.layers.filter(layer => layer.display === 'none').length ?? 0
  return <main className="app h-dvh overflow-hidden">
    <header className="masthead">
      <div className="identity flex items-center">
        <a href="/" className="brand-icon" title="Back to NB3 LAB" style={{ textDecoration: 'none' }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path fill="currentColor" d="M12.8 1.4 15 2.5l-.9 2 .4 2.3c-.2 3.7-3.2 6.9-7.3 7.4-2.2.2-4.4-.6-5.9-1.9l.5-1.6c3.8.8 7.3-.7 9.2-3.9l.8-2.6Zm-.3 5.9c-1.4 2.7-4 4.5-7 5.1 3.5.2 6.8-2 7.6-5Z" />
          </svg>
        </a>
        <a href="/" className="lab-id" title="Back to NB3 LAB" style={{ textDecoration: 'none' }}>NB3 LAB</a><span className="identity-slash" aria-hidden="true">//</span>
        <h1>02 · INSPECT REALITY</h1><span className="capability">SVG_LAYERING + BAKE</span>
      </div>
      <div className="presets" aria-label="Photo presets">
        {presets.map(item => <button key={item.id} disabled={!!busy} aria-pressed={preset === item.id} onClick={() => void openPreset(item.id)}>{item.name}</button>)}
      </div>
      <div className="actions flex items-center">
        <input hidden ref={fileInput} type="file" accept="image/*" aria-label="Photo upload" onChange={event => {
          const photo = event.target.files?.[0]
          if (photo) void upload(photo)
          event.target.value = ''
        }} />
        <button className="upload" disabled={!!busy} onClick={() => fileInput.current?.click()}><span aria-hidden="true">↥</span> Upload Photo</button>
        {comparison
          ? <><button className="upload" onClick={() => setComparison(null)}>Back to edit</button>
            <button className="bake" onClick={keepBaked}>Keep Baked</button>
            <a className="upload" href={comparison.png} download="baked-reality.png">↓ Download PNG</a></>
          : kept
            ? <><button className="upload" onClick={() => {
              dispatch({ type: 'replace', scene: kept.scene })
              setSelected(kept.selected)
              setKept(null)
            }}>Restore layers</button><a className="bake" href={kept.image.png} download="baked-reality.png">↓ Download PNG</a></>
            : <>{(preset === 'neon-cafe' || preset === 'studio-desk' || preset === 'midnight-diner') && <button className="upload" disabled={!!busy || !scene} onClick={demoEdit}>Demo Edit</button>}
              <button className="bake" disabled={!!busy || !scene} onClick={() => void bake()}><span aria-hidden="true">✦</span> Bake Reality</button></>}
      </div>
    </header>
    <div className="editor">
      <Viewport scene={scene} svgRef={svg} name={name} inspect={inspect} selected={selected} hovered={hovered}
        onHover={setHover} select={setSelected} update={update} setDragging={active => { setDragging(active); groupEdit(active) }}
        snapped={snapped} locked={!!busy || !!kept} comparison={comparison}
        busy={busy} error={error} onDropFile={file => void upload(file)} />
      <Inspector scene={scene} selected={kept ? undefined : selected} hovered={hovered} selecting={dragging} hover={setHover} select={setSelected}
        inspect={inspect} toggleInspect={toggleInspect} update={update} reorder={reorder} entries={entries} execute={execute} clearConsole={() => setEntries([])}
        groupEdit={groupEdit} hack={hack} neonLabel={preset === 'neon-cafe' ? 'Neon Vespa' : preset === 'studio-desk' ? 'Cyber Synth' : preset === 'midnight-diner' ? 'Neon Jukebox' : 'Cyber Shift'} locked={!!busy || !!comparison || !!kept} canHack={!!hackTarget}
        reset={() => {
          const initial = baseline.current.find(layer => layer.id === selectedId)
          if (initial) update(initial.id, initial)
        }} />
    </div>
    <footer className="statusbar">
      <div><span className={'mode-dot ' + (busy ? 'mode-live' : comparison || kept ? 'mode-intact' : inspect ? 'mode-active' : '')} />
        {busy ? 'WORKING' : kept ? 'BAKED IMAGE' : comparison ? 'LIGHTING PASS' : inspect ? 'INSPECT MODE' : 'PREVIEW MODE'}</div>
      <div className="shortcuts">{comparison ? <><kbd>Space</kbd> Toggle before/after · {comparison.cached ? 'Cached Gemini render' : 'Gemini render complete'}</>
        : <><kbd>⌘⇧C</kbd> Inspect <kbd>H</kbd> Hide <kbd>⌘Z</kbd> Undo <kbd>⌘⇧Z</kbd> Redo</>}</div>
      <div className="telemetry">
        <div className="history-controls" aria-label="Scene history">
          <button aria-label="Undo scene edit" title="Undo (⌘Z)" disabled={!history.past.length || !!busy || !!comparison || !!kept} onClick={() => navigateHistory('undo')}>↶</button>
          <span aria-label="History counter">{history.past.length} / {history.past.length + history.future.length}</span>
          <button aria-label="Redo scene edit" title="Redo (⌘⇧Z)" disabled={!history.future.length || !!busy || !!comparison || !!kept} onClick={() => navigateHistory('redo')}>↷</button>
        </div>
        <span>{scene && `${scene.width} × ${scene.height} PX · ${scene.layers.length - hidden}/${scene.layers.length} LAYERS`}</span>
      </div>
    </footer>
  </main>
}

function editLayer(layer: Layer, patch: Partial<Layer>) {
  const next = { ...layer, ...patch }
  if (next.kind !== 'text') return next
  const metrics = textMetrics(next)
  const factor = next.anchor === 'middle' ? .5 : next.anchor === 'end' ? 1 : 0
  return {
    ...next, ...metrics,
    x: patch.x ?? next.x + (layer.w - metrics.w) * factor,
    y: patch.y ?? next.y + layer.baseline - metrics.baseline,
  }
}

createRoot(document.getElementById('root')!).render(<App />)
