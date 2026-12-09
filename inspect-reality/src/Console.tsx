import { useEffect, useRef, useState, type FormEvent } from 'react'
import { type Animation, type Layer } from './scene'

export type ConsoleEntry = { text: string; kind: 'command' | 'result' | 'error'; key?: string; time?: number }

const properties = {
  x: 'left', y: 'top', z: 'zIndex', fontSize: 'fontSize', fontFamily: 'fontFamily',
  letterSpacing: 'letterSpacing', transform: 'transform', filter: 'filter', opacity: 'opacity',
  display: 'display', color: 'color', animation: 'animation',
} as const
const px = new Set(['x', 'y', 'fontSize', 'letterSpacing'])

export function editCommands(node: Layer, patch: Partial<Layer>) {
  return Object.entries(patch).flatMap(([key, value]) => {
    if (key === 'text') return node.text === value ? [] : ['$0.textContent = ' + JSON.stringify(value)]
    const property = properties[key as keyof typeof properties]
    if (!property || node[key as keyof Layer] === value) return []
    return ['$0.style.' + property + ' = ' + JSON.stringify(px.has(key) ? value + 'px' : String(value))]
  })
}

function literal(source: string) {
  if (source.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(source)
      if (typeof value === 'string') return value
    } catch { /* Report invalid literals below. */ }
  }
  if (/^'(?:[^'\\]|\\['\\nrt])*'$/.test(source)) {
    const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', "'": "'", '\\': '\\' }
    return source.slice(1, -1).replace(/\\(.)/g, (_, char: string) => escapes[char])
  }
  throw new Error('Use a quoted string for CSS and text values.')
}

export function parseCommand(input: string, selected: Layer | undefined): { bake: true } | { patch: Partial<Layer> } {
  const command = input.trim().replace(/;$/, '').trim()
  if (/^(?:await\s+)?reality\.bakeLighting\(\)$/.test(command)) return { bake: true }
  if (!selected) throw new Error('Select an element first so $0 points to it.')
  if (command === '$0.remove()') return { patch: { display: 'none' } }
  const text = /^\$0\.textContent\s*=\s*([\s\S]+)$/.exec(command)
  if (text) {
    if (selected.kind !== 'text') throw new Error('$0 must be a text node.')
    return { patch: { text: literal(text[1]) } }
  }
  const assignment = /^\$0\.style\.(\w+)\s*=\s*([\s\S]+)$/.exec(command)
  if (!assignment) throw new Error('Try $0.remove(), $0.textContent = "…", or $0.style.filter = "hue-rotate(120deg)".')
  const [, property, source] = assignment
  const value = literal(source)
  const key = Object.entries(properties).find(([, name]) => name === property)?.[0]
  if (!key) throw new Error('This style property is unavailable.')
  if (['color', 'fontSize', 'fontFamily', 'letterSpacing'].includes(key) && selected.kind !== 'text') {
    throw new Error('Select a text node to edit typography.')
  }
  if (px.has(key)) {
    if (!/^-?(?:\d+|\d*\.\d+)px$/.test(value)) throw new Error(property + ' expects a pixel value such as "36px".')
    const number = Number(value.slice(0, -2))
    if (key === 'fontSize' && (number < 1 || number > 300)) throw new Error('fontSize must be between 1px and 300px.')
    return { patch: { [key]: number } }
  }
  if (key === 'z' || key === 'opacity') {
    if (value.trim() === '' || !Number.isFinite(Number(value))) throw new Error(property + ' expects a number.')
    const number = Number(value)
    return { patch: key === 'z' ? { z: Math.round(number) } : { opacity: Math.min(1, Math.max(0, number)) } }
  }
  if (key === 'display' && (value === 'block' || value === 'none')) return { patch: { display: value } }
  if (key === 'animation' && ['none', 'float', 'spin', 'pulse'].includes(value)) return { patch: { animation: value as Animation } }
  if (key === 'color' && /^#[a-f\d]{6}$/i.test(value)) return { patch: { color: value } }
  if (key === 'transform' && CSS.supports('transform', value)) return { patch: { transform: value } }
  if (key === 'filter' && !/url\(|\\/i.test(value) && CSS.supports('filter', value)) return { patch: { filter: value } }
  if (key === 'fontFamily' && CSS.supports('font-family', value)) return { patch: { fontFamily: value } }
  throw new Error('Unsupported value for ' + property + '.')
}

export function RealityConsole({ entries, execute, clear, selected }: {
  entries: ConsoleEntry[]; execute: (command: string) => void; clear: () => void; selected?: Layer
}) {
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [position, setPosition] = useState(0)
  const log = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [entries])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!input.trim()) return
    execute(input.trim())
    setHistory(previous => [...previous, input])
    setPosition(history.length + 1)
    setInput('')
  }
  return <div className="console">
    <div className="console-toolbar"><span>$0 {selected ? '→ #' + selected.id : '→ no selection'}</span><button type="button" onClick={clear}>Clear</button></div>
    <div ref={log} className="console-log" role="log" aria-label="Console output">
      {entries.length === 0 && <div className="console-empty">Select a layer, then try <code>$0.style.filter = "hue-rotate(120deg)"</code></div>}
      {entries.map((entry, index) => <div className={'console-entry ' + entry.kind} key={index}>
        <span aria-hidden="true">{entry.kind === 'command' ? '›' : entry.kind === 'error' ? '!' : '‹'}</span><code>{entry.text}</code>
      </div>)}
    </div>
    <form className="console-input" onSubmit={submit}>
      <span aria-hidden="true">›</span><input aria-label="Console command" spellCheck={false} autoComplete="off" placeholder="$0.remove()"
        value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const next = Math.max(0, Math.min(history.length, position + (event.key === 'ArrowUp' ? -1 : 1)))
          setPosition(next)
          setInput(history[next] ?? '')
        }} />
    </form>
  </div>
}
