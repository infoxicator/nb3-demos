import { useEffect, useRef, type PointerEvent } from 'react'

export type ScrubValue = {
  value: number
  apply: (value: number) => void
  rate?: number
  min?: number
  max?: number
}

export function ScrubLabel({ name, value, apply, rate = 1, min = -Infinity, max = Infinity, group }: ScrubValue & {
  name: string
  group: (active: boolean) => void
}) {
  const drag = useRef<{ pointer: number; startX: number; startValue: number } | null>(null)
  const frame = useRef(0)
  const pending = useRef<number | null>(null)
  const actions = useRef({ apply, group })
  actions.current = { apply, group }

  useEffect(() => () => {
    cancelAnimationFrame(frame.current)
    if (drag.current) actions.current.group(false)
  }, [])

  function flush() {
    frame.current = 0
    const next = pending.current
    pending.current = null
    if (next !== null) actions.current.apply(next)
  }

  function clamp(value: number) {
    return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointer: event.pointerId, startX: event.clientX, startValue: value }
    actions.current.group(true)
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current
    if (!start || start.pointer !== event.pointerId) return
    pending.current = clamp(start.startValue + (event.clientX - start.startX) * rate)
    if (!frame.current) frame.current = requestAnimationFrame(flush)
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer !== event.pointerId) return
    drag.current = null
    cancelAnimationFrame(frame.current)
    flush()
    actions.current.group(false)
  }

  return <button type="button" className="property-name scrub-label" aria-label={'Scrub ' + name} title={'Drag horizontally to adjust ' + name}
    onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onKeyDown={event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      actions.current.apply(clamp(value + (event.key === 'ArrowLeft' ? -1 : 1) * rate))
    }}>{name}<span className="punct">:</span><span className="scrub-mark" aria-hidden="true">↔</span>
  </button>
}

export function angleControl(css: string, name: 'rotate' | 'hue-rotate', apply: (css: string) => void): ScrubValue {
  const expression = new RegExp(name + '\\((-?[\\d.]+)(deg|rad|grad|turn)?\\)', 'g')
  const previous = [...css.matchAll(expression)].at(-1)
  const factors: Record<string, number> = { rad: 180 / Math.PI, grad: .9, turn: 360 }
  const value = previous ? Number(previous[1]) * (factors[previous[2]] ?? 1) : 0
  return { value, apply: degrees => {
    const next = name + '(' + degrees + 'deg)'
    if (previous?.index !== undefined) {
      apply(css.slice(0, previous.index) + next + css.slice(previous.index + previous[0].length))
    } else {
      apply(css === 'none' ? next : css + ' ' + next)
    }
  } }
}
