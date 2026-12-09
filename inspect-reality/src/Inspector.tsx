import { useLayoutEffect, useState } from 'react'
import { type Animation, type Layer, type Scene } from './scene'
import { RealityConsole, type ConsoleEntry } from './Console'
import { angleControl, ScrubLabel, type ScrubValue } from './Scrub'

type Update = (patch: Partial<Layer>) => void
type GroupEdit = (active: boolean) => void
type Hack = 'neon' | 'giant' | 'snap' | 'reset'

function Property({ name, children, scrub, group }: { name: string; children: React.ReactNode; scrub?: ScrubValue; group?: GroupEdit }) {
  return <div className="property">
    {scrub && group ? <ScrubLabel name={name} {...scrub} group={group} />
      : <span className="property-name">{name}<span className="punct">:</span></span>}
    <span className="property-value">{children}<span className="punct">;</span></span>
  </div>
}

function CSSValue({ name, value, apply, validate }: {
  name: string; value: string; apply: (value: string) => void; validate: (value: string) => boolean
}) {
  const [draft, setDraft] = useState(value)
  useLayoutEffect(() => setDraft(value), [value])
  return <input spellCheck={false} aria-invalid={!validate(draft)} aria-label={name} value={draft}
    onChange={event => {
      const next = event.target.value
      setDraft(next)
      if (validate(next)) apply(next)
    }}
    onBlur={() => setDraft(value)} />
}

function NumberValue({ name, value, unit, apply, min, max, step = 1 }: {
  name: string; value: number; unit?: string; apply: (value: number) => void; min?: number; max?: number; step?: number
}) {
  return <>
    <input aria-label={name} type="number" step={step} value={Math.round(value * 100) / 100} min={min} max={max}
      onChange={event => {
        const next = event.target.valueAsNumber
        if (Number.isFinite(next)) apply(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)))
      }} />
    {unit && <span className="unit">{unit}</span>}
  </>
}

function Styles({ node, update, reorder, reset, groupEdit }: {
  node: Layer; update: Update; reorder: (delta: number) => void; reset: () => void; groupEdit: GroupEdit
}) {
  const filter = (value: string) => !/url\(|\\/i.test(value) && CSS.supports('filter', value)
  const angles = [
    { name: 'rotate', ...angleControl(node.transform, 'rotate', transform => update({ transform })) },
    { name: 'hue-rotate', ...angleControl(node.filter, 'hue-rotate', value => update({ filter: value })) },
  ]
  return <div className="style-content">
    <div className="style-selector"><span>#</span>{node.id}<span className="punct">{' {'}</span><button onClick={reset}>Reset</button></div>
    <div className="declarations">
      <Property name="left" scrub={{ value: node.x, apply: x => update({ x }) }} group={groupEdit}><NumberValue name="left" value={node.x} unit="px" apply={x => update({ x })} /></Property>
      <Property name="top" scrub={{ value: node.y, apply: y => update({ y }) }} group={groupEdit}><NumberValue name="top" value={node.y} unit="px" apply={y => update({ y })} /></Property>
      <Property name="transform"><CSSValue name="transform" value={node.transform} validate={value => CSS.supports('transform', value)} apply={transform => update({ transform })} /></Property>
      <div className="quick">
        <button onClick={() => update({ transform: node.transform.includes('scaleX(-1)') ? node.transform.replace('scaleX(-1)', '').trim() || 'none' : (node.transform === 'none' ? '' : node.transform + ' ') + 'scaleX(-1)' })}>Flip X</button>
        <button onClick={() => update({ transform: (node.transform === 'none' ? '' : node.transform + ' ') + 'rotate(15deg)' })}>Rotate 15°</button>
      </div>
      <Property name="opacity" scrub={{ value: node.opacity, apply: opacity => update({ opacity }), rate: .01, min: 0, max: 1 }} group={groupEdit}><NumberValue name="opacity" value={node.opacity} step={.05} min={0} max={1} apply={opacity => update({ opacity })} /></Property>
      <Property name="z-index"><NumberValue name="z-index" value={node.z} apply={z => update({ z: Math.round(z) })} /></Property>
      <div className="quick"><button onClick={() => reorder(-1)}>Send backward</button><button onClick={() => reorder(1)}>Bring forward</button></div>
      <Property name="filter"><CSSValue name="filter" value={node.filter} validate={filter} apply={value => update({ filter: value })} /></Property>
      <div className="quick">
        {[
          ['Hue', 'hue-rotate(65deg)'], ['Saturate', 'saturate(1.5)'], ['Brighten', 'brightness(1.25)'], ['Shadow', 'drop-shadow(8px 12px 12px #0009)'],
        ].map(([label, value]) => <button key={label} onClick={() => update({ filter: node.filter === 'none' ? value : node.filter + ' ' + value })}>{label}</button>)}
      </div>
      <div className="angle-controls" aria-label="Transform and filter scrubbing">
        {angles.map(({ name, ...control }) => <Property key={name} name={name} scrub={control} group={groupEdit}>
          <NumberValue name={name} value={control.value} unit="deg" apply={control.apply} />
        </Property>)}
      </div>
      <Property name="display">
        <select aria-label="display" value={node.display} onChange={event => update({ display: event.target.value as Layer['display'] })}>
          <option value="block">block</option><option value="none">none</option>
        </select>
      </Property>
      <Property name="animation">
        <select aria-label="animation" value={node.animation} onChange={event => update({ animation: event.target.value as Animation })}>
          <option value="none">none</option><option value="float">float</option><option value="spin">spin</option><option value="pulse">pulse</option>
        </select>
      </Property>
      {node.kind === 'text' && <>
        <Property name="color">
          <input className="swatch" aria-label="Color swatch" type="color" value={node.color}
            onChange={event => update({ color: event.target.value })} />
          <CSSValue name="color" value={node.color} validate={value => /^#[a-f\d]{6}$/i.test(value)} apply={color => update({ color })} />
        </Property>
        <Property name="font-size" scrub={{ value: node.fontSize, apply: fontSize => update({ fontSize }), rate: .5, min: 1, max: 300 }} group={groupEdit}><NumberValue name="font-size" value={node.fontSize} unit="px" min={1} max={300} apply={fontSize => update({ fontSize })} /></Property>
        <Property name="font-family"><CSSValue name="font-family" value={node.fontFamily} validate={value => CSS.supports('font-family', value)} apply={fontFamily => update({ fontFamily })} /></Property>
        <Property name="letter-spacing"><NumberValue name="letter-spacing" value={node.letterSpacing} unit="px" apply={letterSpacing => update({ letterSpacing })} /></Property>
        <Property name="text"><input aria-label="Text content" value={node.text} onChange={event => update({ text: event.target.value })} /></Property>
      </>}
    </div>
    <div className="punct">{'}'}</div>
  </div>
}

function Computed({ node }: { node: Layer }) {
  const dimensions = `${Math.round(node.w)} × ${Math.round(node.h)}`
  return <div className="computed">
    <div className="box-model" aria-label="Computed box model">
      <div className="box-margin"><span>margin</span><div className="box-border"><span>border</span>
        <div className="box-padding"><span>padding</span><div className="box-content">{dimensions}</div></div>
      </div></div>
    </div>
    <dl>
      {Object.entries({
        width: Math.round(node.w) + 'px', height: Math.round(node.h) + 'px',
        left: Math.round(node.x) + 'px', top: Math.round(node.y) + 'px',
        margin: '0px', border: '0px', padding: '0px', 'z-index': node.z,
        opacity: node.opacity, transform: node.transform, filter: node.filter, display: node.display,
        ...(node.kind === 'text' ? { color: node.color, 'font-size': node.fontSize + 'px', 'font-family': node.fontFamily } : {}),
      }).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
    </dl>
  </div>
}

export function Inspector({ scene, selected, hovered, selecting, hover, select, inspect, toggleInspect, update, reorder, reset, entries, execute, clearConsole,
  groupEdit, hack, cafe, locked, canHack }: {
  scene: Scene | null; selected?: Layer; hovered: string | null; selecting: boolean;
  hover: (id: string | null) => void; select: (id: string) => void;
  inspect: boolean; toggleInspect: () => void; update: (id: string, patch: Partial<Layer>) => void; reorder: (delta: number) => void; reset: () => void
  entries: ConsoleEntry[]; execute: (command: string) => void; clearConsole: () => void
  groupEdit: GroupEdit; hack: (kind: Hack) => void; cafe: boolean; locked: boolean; canHack: boolean
}) {
  const [tab, setTab] = useState<'Styles' | 'Computed'>('Styles')
  const [editing, setEditing] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(true)
  const [panel, setPanel] = useState<'Elements' | 'Console'>('Elements')
  return <aside className="inspector" aria-label="Scene inspector">
    <div className="inspector-bar">
      <button className="icon-button inspect-button" onClick={toggleInspect} aria-pressed={inspect} aria-label="Toggle inspect mode" title="Inspect element (⌘⇧C)">
        <span className="cursor-icon" aria-hidden="true">⛶</span>
      </button>
      <div className="panel-tabs" role="tablist" aria-label="Inspector panels">
        {(['Elements', 'Console'] as const).map(name => <button key={name} role="tab" aria-selected={panel === name} onClick={() => setPanel(name)}>{name}</button>)}
      </div>
      <span className="node-count">{panel === 'Console' ? entries.length + ' messages' : scene ? scene.layers.length + ' nodes' : '—'}</span>
    </div>
    {panel === 'Console'
      ? <RealityConsole entries={entries} execute={execute} clear={clearConsole} selected={selected} />
      : <div className="tree" role="tabpanel" aria-label="Elements tree" onMouseLeave={() => hover(null)}>
      {scene && <>
        <button className="scene-root" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          <span className="punct">{expanded ? '▾' : '▸'}</span> <span className="tag">&lt;scene </span><span className="attr">viewBox</span><span className="punct">=</span><span className="string">"0 0 {scene.width} {scene.height}"</span><span className="tag">&gt;</span>
        </button>
        {expanded && scene.layers.map(node => <div key={node.id}
          className={`tree-row ${selected?.id === node.id ? 'selected' : ''} ${hovered === node.id ? 'hovered' : ''} ${node.display === 'none' ? 'hidden-node' : ''}`}
          onMouseEnter={() => { if (!selecting) hover(node.id) }}>
          {editing === node.id ? <input className="inline-edit" autoFocus aria-label="Edit node text" value={node.text}
            onFocus={event => event.currentTarget.select()} onChange={event => update(node.id, { text: event.target.value })}
            onBlur={() => setEditing(null)} onKeyDown={event => { if (event.key === 'Enter' || event.key === 'Escape') setEditing(null) }} />
            : <button className="node-code" onClick={() => select(node.id)} aria-label={'Select ' + node.id} aria-pressed={selected?.id === node.id}
              onDoubleClick={() => { if (node.kind === 'text') setEditing(node.id) }}>
              <span className="tag">&lt;{node.kind} </span><span className="attr">id</span><span className="punct">=</span><span className="string">"{node.id}"</span>
              {node.kind === 'object' && <> <span className="attr">data-z</span><span className="punct">=</span><span className="string">"{node.z}"</span></>}
              {node.kind === 'text' ? <><span className="tag">&gt;</span><span className="node-text">{node.text}</span><span className="tag">&lt;/text&gt;</span></>
                : <span className="tag">&gt;</span>}
              {selected?.id === node.id && <span className="punct"> == $0</span>}
            </button>}
          <button className="visibility" title={node.display === 'none' ? 'Show element' : 'Hide element'}
            aria-label={(node.display === 'none' ? 'Show ' : 'Hide ') + node.id}
            onClick={() => update(node.id, { display: node.display === 'none' ? 'block' : 'none' })}>{node.display === 'none' ? '◌' : '◉'}</button>
        </div>)}
        {expanded && <div className="scene-end tag">&lt;/scene&gt;</div>}
      </>}
    </div>}
    <div className="breadcrumb"><span>scene</span>{selected && <><span aria-hidden="true">›</span><strong>{selected.kind}#{selected.id}</strong></>}</div>
    <div className="detail-tabs" role="tablist" aria-label="Element properties">
      {(['Styles', 'Computed'] as const).map(name => <button key={name} role="tab" aria-selected={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div className="hacks" aria-label="Reality Hacks">
      <span>Reality Hacks</span>
      <button disabled={locked || !canHack} onClick={() => hack('neon')}>{cafe ? 'Neon Vespa' : 'Cyber Shift'}</button>
      <button disabled={locked || !canHack} onClick={() => hack('giant')}>Giant Mode</button>
      <button disabled={locked || !canHack} onClick={() => hack('snap')}>Thanos Snap</button>
      <button className="hack-reset" disabled={locked || !scene} onClick={() => hack('reset')}>Reset Scene</button>
    </div>
    <div className="details" role="tabpanel" aria-label={tab}>
      {selected ? tab === 'Styles'
        ? <Styles key={selected.id} node={selected} update={patch => update(selected.id, patch)} reorder={reorder} reset={reset} groupEdit={groupEdit} />
        : <Computed node={selected} /> : <div className="empty-details">Select an element to inspect its styles.</div>}
    </div>
  </aside>
}
