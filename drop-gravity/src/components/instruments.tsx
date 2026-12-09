import { useRef } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { Vector } from 'matter-js'

const paths = {
  logo: 'M4 16 8 5l6 8-3 6z M12 4l7 3 1 9-4 3 M5 16l9-3',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  drop: 'M12 3v13m-6-6 6 6 6-6M4 21h16',
  reset: 'M4 11a8 8 0 1 1 2 6m-2-6V5m0 6h6',
  slingshot: 'M5 4l7 7 7-7M5 4l7 3 7-3m-7 7v9m-2 0h4',
  cannon: 'M5 15l10-10 4 4L9 19zm-2 5h9m8-16 2-2m-1 6 2-1',
  vortex: 'M4 12a8 8 0 1 1 8 8m-8-8a6 6 0 1 0 6-6m2 10a4 4 0 1 0 0-8m0 8a2 2 0 1 0-2-2',
  quake: 'M2 12h4l3-7 4 14 3-7h6',
  explode: 'M12 2v5m0 10v5M2 12h5m10 0h5M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3',
  xray: 'M3 8V4h5m8 0h5v4m0 8v4h-5m-8 0H3v-4m9-9 5 5-5 5-5-5z',
  slow: 'M20 13a8 8 0 1 1-8-8m-2-3h4m-2 7v4l3 2m3-10 2 2',
  sound: 'M3 9h4l5-4v14l-5-4H3zm13 0c2 2 2 4 0 6m3-9c4 4 4 8 0 12',
  pin: 'M8 4h8l-1 5 3 3v2H6v-2l3-3zm4 10v7',
  zero: 'M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm0 5v2',
}

export function Icon({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}

const radius = 62
const center = 90
const ticks = Array.from({ length: 36 }, (_, index) => {
  const a = index * Math.PI / 18
  const start = index % 9 === 0 ? 66 : index % 3 === 0 ? 68 : 70
  return { x1: center + Math.cos(a) * start, y1: center + Math.sin(a) * start, x2: center + Math.cos(a) * 74, y2: center + Math.sin(a) * 74 }
})

export function gravityTelemetry(vector: Vector) {
  const magnitude = Math.hypot(vector.x, vector.y)
  const angle = magnitude < 0.05 ? 0 : Math.round((Math.atan2(vector.y, vector.x) * 180 / Math.PI + 360) % 360) % 360
  const index = Math.round(angle / 45) % 8
  return {
    magnitude,
    angle,
    direction: magnitude < 0.05 ? '◎ Zero-G' : ['→ Right', '↘ Down-right', '↓ Floor', '↙ Down-left', '← Left', '↖ Up-left', '↑ Ceiling', '↗ Up-right'][index],
  }
}

export function GravityCompass({ vector, onVector, onZero }: {
  vector: Vector
  onVector: (vector: Vector) => void
  onZero: () => void
}) {
  const drag = useRef<{ id: number; x: number; y: number; startedAtCenter: boolean } | undefined>(undefined)
  const { magnitude, angle, direction } = gravityTelemetry(vector)
  const vx = center + vector.x * radius
  const vy = center + vector.y * radius
  const magnitudeLabel = `${magnitude.toFixed(2)} G`

  function pointerVector(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - bounds.left) * 180 / bounds.width - center) / radius,
      y: ((event.clientY - bounds.top) * 180 / bounds.height - center) / radius,
    }
  }

  function aim(next: Vector) {
    const length = Math.hypot(next.x, next.y)
    onVector(length > 1 ? { x: next.x / length, y: next.y / length } : next)
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const arrows: Record<string, Vector> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }
    if (arrows[event.key]) aim(arrows[event.key])
    else if (event.key === ' ' || event.key === 'Enter') onZero()
    else if (event.key === 'Home') aim({ x: 0, y: 1 })
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <section className="compass-module" aria-label="Gravity controls">
      <h2 className="module-name">Gravity vector</h2>
      <div className="compass-body">
        <div
          className="compass-pad"
          role="group"
          tabIndex={0}
          aria-label="Gravity compass"
          title="Drag to aim. Center toggles Zero-G. Double-click for floor gravity. Arrow keys select cardinal directions."
          onKeyDown={onKey}
          onDoubleClick={() => onVector({ x: 0, y: 1 })}
          onPointerDown={event => {
            if (event.button !== 0 || drag.current) return
            const next = pointerVector(event)
            const startedAtCenter = Math.hypot(next.x, next.y) < 0.19
            drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, startedAtCenter }
            event.currentTarget.setPointerCapture(event.pointerId)
            if (!startedAtCenter) aim(next)
          }}
          onPointerMove={event => {
            const active = drag.current
            if (active?.id !== event.pointerId) return
            if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 4) active.startedAtCenter = false
            if (!active.startedAtCenter) aim(pointerVector(event))
          }}
          onPointerUp={event => {
            const active = drag.current
            if (active?.id !== event.pointerId) return
            drag.current = undefined
            if (active.startedAtCenter) onZero()
          }}
          onPointerCancel={() => { drag.current = undefined }}
          onLostPointerCapture={() => { drag.current = undefined }}
        >
          <svg viewBox="0 0 180 180" aria-hidden="true">
            <circle cx="90" cy="90" r="77" className="dial-outline" />
            <circle cx="90" cy="90" r="62" className="dial-disc" />
            <circle cx="90" cy="90" r="41" className="dial-ring" />
            <circle cx="90" cy="90" r="20" className="dial-ring" />
            <path d="M28 90h124M90 28v124" className="dial-ring" />
            {ticks.map((tick, i) => <line key={i} {...tick} className={i % 9 === 0 ? 'dial-major' : 'dial-tick'} />)}
            <path className="dial-vector" d={`M90 90L${vx} ${vy}`} />
            <circle cx="90" cy="90" r="6" className="dial-center" />
            <circle cx={vx} cy={vy} r="7.5" className="dial-dot" />
            <text x="90" y="11">N</text><text x="90" y="176">S</text>
            <text x="6" y="93">W</text><text x="174" y="93">E</text>
          </svg>
        </div>
        <div className="compass-data" aria-live="off">
          <strong className="magnitude">{magnitudeLabel}</strong>
          <span>{magnitude < 0.05 ? '—°' : `${String(angle).padStart(3, '0')}°`}</span>
          <span className="bearing">{direction}</span>
          <button type="button" className="switch-btn compass-zero" aria-pressed={magnitude < 0.05} onClick={onZero} title="Toggle Zero-G">
            <Icon name="zero" size={13} /> Zero-G <kbd aria-hidden="true">Z</kbd>
          </button>
        </div>
      </div>
    </section>
  )
}
