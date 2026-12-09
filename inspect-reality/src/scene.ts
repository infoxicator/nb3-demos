import { loadSceneFonts } from './fonts'

export type Animation = 'none' | 'float' | 'spin' | 'pulse'
type Decoration = { filter: string; fill?: string; opacity: number; multiply: boolean }
export type Layer = {
  id: string
  kind: 'layer' | 'object' | 'text'
  x: number
  y: number
  w: number
  h: number
  z: number
  opacity: number
  transform: string
  filter: string
  originalFilter?: string
  decoration?: Decoration
  display: 'block' | 'none'
  animation: Animation
  src?: string
  mask?: ImageData
  text: string
  color: string
  fontSize: number
  fontFamily: string
  fontWeight: string
  fontStyle?: string
  letterSpacing: number
  baseline: number
  anchor?: 'start' | 'middle' | 'end'
}
export type Scene = { width: number; height: number; layers: Layer[]; filters?: string; fonts?: string }

const ns = 'http://www.w3.org/2000/svg'
const supportedShapes = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'])
const geometryAttrs = ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'd', 'points']
const paintAttrs = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'fill-rule', 'fill-opacity', 'stroke-opacity']
const bitmap = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i
const context = document.createElement('canvas').getContext('2d')!
const attr = (el: Element, name: string) => el.getAttribute(name) ?? ''
const num = (value: string | null, fallback = 0) => {
  const result = parseFloat(value ?? '')
  return Number.isFinite(result) ? result : fallback
}
const href = (el: Element) => attr(el, 'href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || ''
const paint = (value: string, fallback: string) => value && !/url\(/i.test(value) && (value === 'none' || CSS.supports('color', value)) ? value : fallback
const filterId = (value: string) => /^url\(\s*#([\w-]+)\s*\)$/.exec(value)?.[1]
const filterTags = new Set(['filter', 'feDropShadow', 'feOffset', 'feGaussianBlur', 'feFlood', 'feComposite', 'feBlend',
  'feComponentTransfer', 'feFuncA', 'feFuncR', 'feFuncG', 'feFuncB', 'feMerge', 'feMergeNode', 'feColorMatrix'])
const filterAttrs = new Set(['x', 'y', 'width', 'height', 'filterUnits', 'primitiveUnits', 'color-interpolation-filters',
  'dx', 'dy', 'stdDeviation', 'flood-color', 'flood-opacity', 'in', 'in2', 'result', 'operator', 'mode',
  'type', 'values', 'slope', 'intercept', 'amplitude', 'exponent', 'offset', 'tableValues'])

function safeFilter(element: Element): Element | undefined {
  if (!filterTags.has(element.localName)) return
  const clone = document.createElementNS(ns, element.localName)
  for (const { name, value } of element.attributes) {
    if (filterAttrs.has(name) && !/url\(|\\/i.test(value)) clone.setAttribute(name, value)
  }
  for (const child of element.children) {
    const safe = safeFilter(child)
    if (safe) clone.append(safe)
  }
  return clone
}

export function textMetrics(layer: Layer): Pick<Layer, 'w' | 'h' | 'baseline'> {
  context.font = `${layer.fontStyle ?? 'normal'} ${layer.fontWeight} ${layer.fontSize}px ${layer.fontFamily}`
  context.letterSpacing = layer.letterSpacing + 'px'
  const metrics = context.measureText(layer.text)
  const baseline = Math.max(metrics.fontBoundingBoxAscent, metrics.actualBoundingBoxAscent)
  return {
    w: Math.max(1, Math.ceil(metrics.width)),
    h: Math.max(1, Math.ceil(baseline + Math.max(metrics.fontBoundingBoxDescent, metrics.actualBoundingBoxDescent))),
    baseline,
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('An image could not be decoded.'))
    image.src = src
  })
}

async function prepareSprite(layer: Layer, crop: boolean) {
  const image = await loadImage(layer.src!)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.min(1024, image.width))
  canvas.height = Math.max(1, Math.round(image.height * canvas.width / image.width))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  const mask = ctx.getImageData(0, 0, canvas.width, canvas.height)
  if (crop) {
    let left = mask.width, top = mask.height, right = 0, bottom = 0
    for (let y = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++) {
        if (mask.data[(y * mask.width + x) * 4 + 3] < 12) continue
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x + 1)
        bottom = Math.max(bottom, y + 1)
      }
    }
    if (right > left && bottom > top && (right - left < mask.width || bottom - top < mask.height)) {
      const sx = image.width / mask.width, sy = image.height / mask.height
      const x0 = Math.max(0, Math.floor((left - 1) * sx)), y0 = Math.max(0, Math.floor((top - 1) * sy))
      const x1 = Math.min(image.width, Math.ceil((right + 1) * sx)), y1 = Math.min(image.height, Math.ceil((bottom + 1) * sy))
      const w = layer.w / image.width, h = layer.h / image.height
      canvas.width = x1 - x0
      canvas.height = y1 - y0
      ctx.drawImage(image, x0, y0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
      return {
        ...layer, x: layer.x + x0 * w, y: layer.y + y0 * h, w: canvas.width * w, h: canvas.height * h,
        src: canvas.toDataURL(), mask: ctx.getImageData(0, 0, canvas.width, canvas.height),
      }
    }
  }
  return { ...layer, mask }
}

function matrix(value: string) {
  const group = document.createElementNS(ns, 'g')
  group.setAttribute('transform', value)
  const transform = group.transform.baseVal.consolidate()?.matrix
  return transform ? new DOMMatrix([transform.a, transform.b, transform.c, transform.d, transform.e, transform.f]) : new DOMMatrix()
}

function vectorAsset(element: Element, world: DOMMatrix, width: number, height: number, viewLeft: number, viewTop: number, fill: string, stroke: string) {
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `${viewLeft} ${viewTop} ${width} ${height}`)
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  const shape = document.createElementNS(ns, element.localName)
  for (const key of [...geometryAttrs, ...paintAttrs]) {
    const value = attr(element, key)
    if (!value || /url\(/i.test(value)) continue
    shape.setAttribute(key, value)
  }
  if (!shape.hasAttribute('fill')) shape.setAttribute('fill', fill)
  if (!shape.hasAttribute('stroke') && stroke) shape.setAttribute('stroke', stroke)
  shape.setAttribute('transform', world.toString())
  svg.append(shape)
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
}

function textLines(element: Element) {
  const spans = [...element.children].filter(child => child.localName === 'tspan')
  if (!spans.some(span => span.hasAttribute('x') || span.hasAttribute('y') || span.hasAttribute('dy'))) return []
  let y = num(element.getAttribute('y'))
  return spans.map((span, index) => {
    const line = element.cloneNode(false) as Element
    for (const name of ['fill', 'font-family', 'font-size', 'font-style', 'font-weight', 'letter-spacing', 'text-anchor']) {
      if (span.hasAttribute(name)) line.setAttribute(name, attr(span, name))
    }
    if (element.id) line.id = element.id + '-' + (index + 1)
    y = num(span.getAttribute('y'), y) + num(span.getAttribute('dy'))
    line.setAttribute('y', String(y))
    line.setAttribute('x', String(num(span.getAttribute('x'), num(element.getAttribute('x'))) + num(span.getAttribute('dx'))))
    line.textContent = span.textContent
    return line
  })
}

async function flattenBackground(layers: Layer[], width: number, height: number) {
  const firstForeground = layers.findIndex(layer => layer.kind !== 'layer')
  const count = firstForeground === -1 ? layers.length : firstForeground
  if (count < 2) return layers
  const background = layers.slice(0, count)
  const images = await Promise.all(background.map(layer => loadImage(layer.src!)))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  background.forEach((layer, index) => {
    ctx.globalAlpha = layer.opacity
    ctx.drawImage(images[index], layer.x, layer.y, layer.w, layer.h)
  })
  return [{ ...background[0], src: canvas.toDataURL(), x: 0, y: 0, w: width, h: height, opacity: 1 }, ...layers.slice(count)]
}

export async function parseScene(source: string): Promise<Scene> {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = doc.documentElement
  if (root.localName !== 'svg') throw new Error('Gemini did not return a valid layered SVG.')
  const [vx = 0, vy = 0, vw, vh] = attr(root, 'viewBox').trim().split(/[ ,]+/).filter(Boolean).map(Number)
  const width = vw || num(root.getAttribute('width')), height = vh || num(root.getAttribute('height'))
  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) throw new Error('Unsupported scene size.')
  const layers: Layer[] = []
  const used = new Set<string>()
  const ids = new Map([...doc.querySelectorAll('[id]')].map(el => [el.id, el]))
  const availableFilters = new Set<string>()
  const serializer = new XMLSerializer()
  const filters = [...doc.querySelectorAll('filter[id]')].flatMap(element => {
    if (!/^[\w-]+$/.test(element.id) || availableFilters.has(element.id)) return []
    const safe = safeFilter(element)
    if (!safe) return []
    availableFilters.add(element.id)
    safe.id = 'fx-' + element.id
    return [serializer.serializeToString(safe)]
  }).join('')
  function nativeFilter(value: string) {
    const id = filterId(value)
    return id && availableFilters.has(id) ? `url(#fx-${id})` : undefined
  }
  const fonts = await loadSceneFonts(source)
  type Scope = { id: string; world: DOMMatrix; fill: string; stroke: string; opacity: number; filter: string; decoration?: Decoration; fontSize: number; fontFamily: string; fontWeight: string; letterSpacing: number; anchor: string }
  function visit(el: Element, scope: Scope, depth: number) {
    if (depth > 32 || layers.length >= 160) return
    const tag = el.localName
    if (!['svg', 'g', 'use', 'image', 'text'].includes(tag) && !supportedShapes.has(tag)) return
    if (tag === 'text') {
      const lines = textLines(el)
      if (lines.length) {
        for (const line of lines) visit(line, scope, depth + 1)
        return
      }
    }
    const world = scope.world.multiply(matrix(attr(el, 'transform')))
    const id = el.id || scope.id
    const fill = attr(el, 'fill') || scope.fill
    const stroke = attr(el, 'stroke') || scope.stroke
    const opacity = scope.opacity * num(el.getAttribute('opacity'), 1)
    const filter = attr(el, 'filter') || scope.filter
    const fontSize = num(el.getAttribute('font-size'), scope.fontSize)
    const fontFamily = attr(el, 'font-family') || (el.classList.contains('ui-mono') ? '"JetBrains Mono", monospace'
      : el.classList.contains('ui-sans') ? 'Inter, sans-serif' : scope.fontFamily)
    const fontWeight = attr(el, 'font-weight') || scope.fontWeight
    const letterSpacing = num(el.getAttribute('letter-spacing'), scope.letterSpacing)
    const anchor = attr(el, 'text-anchor') || scope.anchor
    const next = { ...scope, id, world, fill, stroke, opacity, filter, fontSize, fontFamily, fontWeight, letterSpacing, anchor }

    if (tag === 'use') {
      const ref = href(el)
      const target = ref.startsWith('#') ? ids.get(ref.slice(1)) : undefined
      if (target) visit(target, { ...next, world: world.translate(num(el.getAttribute('x')), num(el.getAttribute('y'))) }, depth + 1)
      return
    }
    if (tag === 'g' || tag === 'svg') {
      const children = [...el.children]
      for (let i = 0; i < children.length; i++) {
        const child = children[i], following = children[i + 1]
        const effect = nativeFilter(attr(child, 'filter'))
        if (effect && child.localName === 'use' && following?.localName === 'use' && href(child) === href(following)) {
          visit(following, { ...next, decoration: {
            filter: effect, fill: paint(attr(child, 'fill'), '') || undefined,
            opacity: num(child.getAttribute('opacity'), 1), multiply: /mix-blend-mode\s*:\s*multiply/i.test(attr(child, 'style')),
          } }, depth + 1)
          i++
        } else visit(child, next, depth + 1)
      }
      return
    }
    if (tag === 'image' && !bitmap.test(href(el))) return

    const childId = supportedShapes.has(tag) && el.parentElement?.querySelector('text') ? id + '-frame' : id
    const baseId = (childId || tag + '-' + layers.length).replace(/[^\w-]/g, '-')
    let uniqueId = baseId
    for (let n = 2; used.has(uniqueId); n++) uniqueId = baseId + '-' + n
    used.add(uniqueId)
    const point = world.transformPoint({ x: num(el.getAttribute('x')), y: num(el.getAttribute('y')) })
    const sx = Math.hypot(world.a, world.b), sy = Math.hypot(world.c, world.d)
    const angle = Math.atan2(world.b, world.a) * 180 / Math.PI
    const originalFilter = nativeFilter(filter)
    const layer: Layer = {
      id: uniqueId, kind: tag === 'text' ? 'text' : /(?:^|-)background(?:$|-)/i.test(uniqueId) ? 'layer' : 'object',
      x: point.x - vx, y: point.y - vy,
      w: Math.max(1, num(el.getAttribute('width'), width) * sx),
      h: Math.max(1, num(el.getAttribute('height'), height) * sy),
      z: layers.length, opacity, transform: angle ? `rotate(${angle}deg)` : 'none',
      filter: 'none', originalFilter, decoration: scope.decoration, display: 'block', animation: 'none',
      text: el.textContent?.trim() ?? '', color: paint(fill, '#ffffff'),
      fontSize: Math.max(1, fontSize * sx), fontWeight, fontFamily,
      fontStyle: attr(el, 'font-style') || undefined,
      letterSpacing, baseline: 0, anchor: anchor === 'middle' || anchor === 'end' ? anchor : 'start',
    }
    if (tag === 'text') {
      Object.assign(layer, textMetrics(layer))
      layer.y -= layer.baseline
      layer.x -= anchor === 'middle' ? layer.w / 2 : anchor === 'end' ? layer.w : 0
    } else if (tag === 'image') {
      layer.src = href(el).replace(/\s/g, '')
    } else {
      Object.assign(layer, { x: 0, y: 0, w: width, h: height, transform: 'none',
        src: vectorAsset(el, world, width, height, vx, vy, paint(fill, '#000'), paint(stroke, 'none')) })
    }
    layers.push(layer)
  }

  visit(root, { id: '', world: new DOMMatrix(), fill: '', stroke: '', opacity: 1, filter: '', fontSize: 24,
    fontFamily: 'Arial, sans-serif', fontWeight: '400', letterSpacing: 0, anchor: 'start' }, 0)
  if (!layers.length) throw new Error('The SVG had no supported photo layers.')
  if (!layers.some(layer => layer.kind === 'layer') && layers[0].src && layers[0].w >= width * .9 && layers[0].h >= height * .9) {
    layers[0].kind = 'layer'
  }
  const combined = await flattenBackground(layers, width, height)
  return { width, height, filters, fonts, layers: await Promise.all(combined.map(layer => layer.kind === 'object' && layer.src
    ? prepareSprite(layer, layer.transform === 'none' && layer.w >= width * .95 && layer.h >= height * .95)
    : layer)) }
}

export async function snapshot(svg: SVGSVGElement, scene: Scene) {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.removeAttribute('class')
  clone.removeAttribute('style')
  clone.setAttribute('width', String(scene.width))
  clone.setAttribute('height', String(scene.height))
  clone.querySelector('[data-overlay]')?.remove()
  clone.querySelector('[data-ephemeral]')?.remove()
  if (scene.fonts) {
    const style = document.createElementNS(ns, 'style')
    style.textContent = scene.fonts
    clone.prepend(style)
  }
  const animated = svg.querySelectorAll<SVGGElement>('[data-animation]')
  clone.querySelectorAll<SVGGElement>('[data-animation]').forEach((layer, index) => {
    const current = getComputedStyle(animated[index])
    layer.style.transform = current.transform
    layer.style.opacity = current.opacity
    layer.removeAttribute('class')
  })
  const serialized = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml' }))
  try {
    const image = await loadImage(url)
    return toPng(image, scene.width, scene.height)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function toPng(image: HTMLImageElement, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.drawImage(image, 0, 0, width, height)
  return canvas.toDataURL('image/png')
}

export function summarize(original: Layer[], edited: Layer[]) {
  const describe = (layer: Layer, before: Layer) => {
    if (layer.display === 'none' && before.display !== 'none') return layer.id + ' removed'
    const edits = [
      layer.x !== before.x || layer.y !== before.y ? `moved to (${layer.x}, ${layer.y})` : '',
      layer.transform !== before.transform ? layer.transform : '',
      layer.filter !== before.filter ? 'filter ' + layer.filter : '',
      layer.opacity !== before.opacity ? 'opacity ' + layer.opacity : '',
      layer.z !== before.z ? 'stack position ' + layer.z : '',
      layer.color !== before.color ? 'text color ' + layer.color : '',
      layer.text !== before.text ? 'retyped as ' + JSON.stringify(layer.text) : '',
      layer.fontSize !== before.fontSize || layer.fontFamily !== before.fontFamily || layer.letterSpacing !== before.letterSpacing
        ? `typography ${layer.fontSize}px ${layer.fontFamily}, spacing ${layer.letterSpacing}px` : '',
      layer.animation !== 'none' ? 'animation pose from ' + layer.animation : '',
    ].filter(Boolean)
    return edits.length ? layer.id + ' ' + edits.join(', ') : ''
  }
  return edited.map((layer, index) => describe(layer, original[index])).filter(Boolean).join('. ').slice(0, 2400)
    || 'Only harmonize existing lighting and cast shadows.'
}
