import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { type Layer, type Scene } from './scene'

export type Comparison = { before: string; after: string; png: string; cached: boolean }

type Gesture = {
  node: Layer
  start: DOMPoint
  center: DOMPoint
  mode: 'move' | 'scale' | 'rotate'
}

function origin(node: Layer) {
  return node.w / 2 + 'px ' + node.h / 2 + 'px'
}

function ordered(layers: Layer[]) {
  return layers.filter(layer => layer.display !== 'none').sort((a, b) => a.z - b.z)
}

function hit(node: Layer, local: DOMPoint) {
  if (node.kind === 'layer' || node.opacity <= 0 || local.x < 0 || local.y < 0 || local.x >= node.w || local.y >= node.h) return false
  if (!node.mask) return true
  const x = Math.floor(local.x * node.mask.width / node.w)
  const y = Math.floor(local.y * node.mask.height / node.h)
  return node.mask.data[(y * node.mask.width + x) * 4 + 3] > 16
}

function Overlay({ node, scale, selected, width, height }: { node: Layer; scale: number; selected: boolean; width: number; height: number }) {
  const unit = 1 / scale
  const name = `${node.kind}#${node.id}.${node.kind === 'text' ? 'type' : 'layer'}`
  const size = `${Math.round(node.w)} × ${Math.round(node.h)}`
  const tip = Math.min(width, Math.max(175, name.length * 7.2 + size.length * 7 + 24) * unit)
  const tipX = Math.max(0, Math.min(width - tip, node.x))
  const tipY = Math.max(0, Math.min(height - 29 * unit, node.y > 38 * unit ? node.y - 36 * unit : node.y + node.h + 4 * unit))
  const handles = [[0, 0], [node.w, 0], [0, node.h], [node.w, node.h]]
  return <g data-overlay="" pointerEvents="none">
    <g transform={`translate(${node.x} ${node.y})`}>
      <g style={{ transform: node.transform, transformOrigin: origin(node) }}>
        <rect data-highlight={node.id} width={node.w} height={node.h} fill="#38BDF8" fillOpacity={.22}
          stroke="#38BDF8" strokeWidth={unit} />
        {selected && node.kind !== 'layer' && <g>
          {handles.map(([x, y]) => <rect key={x + ':' + y} x={x - 4 * unit} y={y - 4 * unit} width={8 * unit} height={8 * unit}
            fill="#f5f4ef" stroke="#38BDF8" strokeWidth={unit} data-handle="scale" className="scale-handle" pointerEvents="all" />)}
          <path d={`M${node.w / 2} 0 v${-16 * unit}`} stroke="#38BDF8" strokeWidth={unit} />
          <circle cx={node.w / 2} cy={-20 * unit} r={4.5 * unit} fill="#f5f4ef" stroke="#38BDF8" strokeWidth={unit}
            className="rotate-handle" data-handle="rotate" pointerEvents="all" />
        </g>}
      </g>
    </g>
    <g transform={`translate(${tipX} ${tipY})`}>
      <rect width={tip} height={26 * unit} rx={4 * unit} fill="#111115" stroke="#38BDF8" strokeWidth={unit} />
      <text x={8 * unit} y={17 * unit} fontSize={11 * unit} fontFamily="JetBrains Mono, monospace" fill="#9de2ff">
        {name}<tspan fill="#98968e"> │ </tspan><tspan fill="#f5f4ef">{size}</tspan>
      </text>
    </g>
  </g>
}

function Ruler({ extent, scale, vertical }: { extent: number; scale: number; vertical?: boolean }) {
  const step = Math.max(50, Math.ceil(68 / scale / 50) * 50)
  return <div className={'ruler ' + (vertical ? 'ruler-y' : 'ruler-x')} style={{ '--tick': `${step * scale / 5}px` } as React.CSSProperties} aria-hidden="true">
    {Array.from({ length: Math.max(1, Math.floor((extent - 22 / scale) / step) + 1) }, (_, i) =>
      <span key={i} style={vertical ? { top: i * step * scale } : { left: i * step * scale }}>{i * step}</span>)}
  </div>
}

function CompareView({ images }: { images: Comparison }) {
  const [split, setSplit] = useState(50)
  const [jump, setJump] = useState(false)
  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      if (event.code !== 'Space' || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.target instanceof Element && event.target.closest('button, a[href], input:not([type=range]), textarea, select, [contenteditable]')) return
      event.preventDefault()
      setJump(true)
      setSplit(value => value === 0 ? 100 : 0)
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  }, [])
  return <div className={'compare ' + (jump ? 'compare-jump' : '')}>
    <img src={images.before} alt="Before, CSS-edited photo" draggable="false" />
    <img src={images.after} alt="After, baked reality" draggable="false" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
    {split > 0 && <span className="compare-label before-label">BEFORE <b>//</b> CSS DOM</span>}
    {split < 100 && <span className="compare-label after-label">AFTER <b>//</b> NB3 BAKED REALITY</span>}
    <div className="curtain" style={{ left: split + '%', opacity: split === 0 || split === 100 ? 0 : 1 }} aria-hidden="true"><span>&lt; &gt;</span></div>
    <input type="range" min="0" max="100" value={split} onChange={event => {
      setJump(false)
      setSplit(Number(event.target.value))
    }} aria-label="Before and after comparison" />
  </div>
}

function Asset({ node, fill }: { node: Layer; fill?: string }) {
  return node.kind === 'text'
    ? <text x="0" y={node.baseline} fill={fill ?? node.color} fontSize={node.fontSize} fontFamily={node.fontFamily}
      fontWeight={node.fontWeight} fontStyle={node.fontStyle} letterSpacing={node.letterSpacing}>{node.text}</text>
    : <image width={node.w} height={node.h} href={node.src} preserveAspectRatio="none" />
}

export function Viewport({ scene, svgRef, name, inspect, selected, hovered, onHover, select, update, setDragging, snapped, locked, comparison, busy, error, onDropFile }: {
  scene: Scene | null; svgRef: RefObject<SVGSVGElement | null>; name: string; inspect: boolean;
  selected?: Layer; hovered: string | null; onHover: (id: string | null) => void; select: (id: string) => void;
  update: (id: string, patch: Partial<Layer>) => void; setDragging: (value: boolean) => void;
  comparison: Comparison | null; busy: string; error: string; onDropFile: (file: File) => void
  snapped: Layer | null; locked: boolean
}) {
  const space = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [zoom, setZoom] = useState(1)
  const [dropping, setDropping] = useState(false)
  const layers = scene ? ordered(scene.layers) : []
  const scale = scene ? Math.max(.08, Math.min((size.width - 66) / scene.width, (size.height - 80) / scene.height, 1)) * zoom : 1
  const active = hovered ? layers.find(layer => layer.id === hovered) : selected?.display === 'block' ? selected : undefined

  useEffect(() => {
    const el = space.current!
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  function point(event: PointerEvent, node: SVGGraphicsElement) {
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(node.getScreenCTM()!.inverse())
  }

  function underPointer(event: PointerEvent<SVGSVGElement>) {
    const svg = event.currentTarget
    const graphics = [...svg.querySelectorAll<SVGGElement>('[data-asset]')]
    return [...layers].reverse().find((layer, index) => {
      const shape = graphics[graphics.length - 1 - index]
      return shape && hit(layer, point(event, shape))
    })
  }

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!inspect || locked || event.button !== 0) return
    const handle = (event.target as SVGElement).dataset.handle
    const node = handle ? selected : underPointer(event)
    if (!node) return
    const startPoint = point(event, event.currentTarget)
    const shape = event.currentTarget.querySelector<SVGGElement>(`[data-asset="${node.id}"]`)!
    const center = new DOMPoint(node.w / 2, node.h / 2)
      .matrixTransform(shape.getScreenCTM()!)
      .matrixTransform(event.currentTarget.getScreenCTM()!.inverse())
    gesture.current = { node, start: startPoint, center, mode: handle === 'rotate' || (handle && event.shiftKey) ? 'rotate' : handle ? 'scale' : 'move' }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    onHover(null)
    select(node.id)
    setDragging(true)
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    if (!inspect) return
    const drag = gesture.current
    if (!drag) {
      onHover(underPointer(event)?.id ?? null)
      return
    }
    const { node, center, start, mode } = drag
    const next = point(event, event.currentTarget)
    if (mode === 'move') {
      update(node.id, { x: Math.round(node.x + next.x - start.x), y: Math.round(node.y + next.y - start.y) })
      return
    }
    const prefix = node.transform === 'none' ? '' : node.transform + ' '
    if (mode === 'scale') {
      const ratio = Math.hypot(next.x - center.x, next.y - center.y) / Math.max(1, Math.hypot(start.x - center.x, start.y - center.y))
      update(node.id, { transform: prefix + `scale(${Math.max(.1, ratio).toFixed(3)})` })
    } else {
      const startAngle = Math.atan2(start.y - center.y, start.x - center.x)
      const endAngle = Math.atan2(next.y - center.y, next.x - center.x)
      update(node.id, { transform: prefix + `rotate(${Math.round((endAngle - startAngle) * 180 / Math.PI)}deg)` })
    }
  }

  function end() {
    if (!gesture.current) return
    gesture.current = null
    setDragging(false)
  }

  return <section className="viewport" aria-label="Real photo viewport">
    <div className="browser-bar">
      <span className="traffic" aria-hidden="true"><i /><i /><i /></span>
      <div className="address" aria-label="Photo address"><span aria-hidden="true">◈</span> reality://<strong>{name || 'photo.jpg'}</strong></div>
      <div className="zoom">
        <button aria-label="Zoom out" onClick={() => setZoom(value => Math.max(.5, value - .25))}>−</button>
        <button aria-label="Fit photo" title="Fit photo" onClick={() => setZoom(1)}>{scene ? Math.round(scale * 100) + '%' : 'Fit'}</button>
        <button aria-label="Zoom in" onClick={() => setZoom(value => Math.min(3, value + .25))}>+</button>
      </div>
    </div>
    <div ref={space} className={`workspace ${dropping ? 'drop-active' : ''}`}
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDropping(true) } }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropping(false)
      }}
      onDrop={event => { event.preventDefault(); setDropping(false); const file = event.dataTransfer.files[0]; if (file) onDropFile(file) }}>
      {scene && <div className="stage-wrap">
        <div className="stage" style={{ width: scene.width * scale, height: scene.height * scale }}>
          <span className="registration" aria-hidden="true"><i /><i /><i /><i /></span>
          <Ruler extent={scene.width} scale={scale} />
          <Ruler extent={scene.height} scale={scale} vertical />
          <svg ref={svgRef} aria-label="Editable photo" className={'photo ' + (inspect ? 'inspect' : '')}
            viewBox={`0 0 ${scene.width} ${scene.height}`} onPointerDown={start} onPointerMove={move}
            onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onPointerLeave={() => { if (!gesture.current) onHover(null) }}>
            {scene.filters && <defs dangerouslySetInnerHTML={{ __html: scene.filters }} />}
            {layers.map(node => <g key={node.id} transform={`translate(${node.x} ${node.y})`}>
              <g style={{ transform: node.transform, transformOrigin: origin(node), opacity: node.opacity,
                filter: node.filter }}>
                <g className={`anim-${node.animation}`} style={{ transformOrigin: origin(node) }}
                  data-animation="" data-asset={node.id} pointerEvents="none">
                  {node.decoration && <g filter={node.decoration.filter} opacity={node.decoration.opacity}
                    style={{ mixBlendMode: node.decoration.multiply ? 'multiply' : undefined }} aria-hidden="true">
                    <Asset node={node} fill={node.decoration.fill} />
                  </g>}
                  <g filter={node.originalFilter}><Asset node={node} /></g>
                </g>
              </g>
            </g>)}
            {snapped && !layers.some(layer => layer.id === snapped.id) &&
              <g className="snap-ghost" data-ephemeral="" pointerEvents="none" transform={`translate(${snapped.x} ${snapped.y})`}>
                <g style={{ transform: snapped.transform, transformOrigin: origin(snapped), filter: snapped.filter }}>
                  <Asset node={snapped} />
                </g>
              </g>}
            {!comparison && inspect && active && <Overlay node={active} scale={scale} selected={selected?.id === active.id} width={scene.width} height={scene.height} />}
          </svg>
          {comparison && <CompareView images={comparison} />}
        </div>
      </div>}
      {dropping && <div className="drop-hint">Drop a photo to decompose it</div>}
      {(busy || error) && <div className={`notice ${error ? 'notice-error' : ''}`} role={error ? 'alert' : 'status'}>
        {busy && <i className="spinner" />}{error || busy}
      </div>}
    </div>
  </section>
}
