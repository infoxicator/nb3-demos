import { alphaParts, collisionAlpha } from './alphaParts'
import type { AlphaRect } from './alphaParts'
import type { WorldSurface } from './surfaceData'
import chewy from '@fontsource/chewy/files/chewy-latin-400-normal.woff2?inline'
import montserrat from '@fontsource/montserrat/files/montserrat-latin-800-normal.woff2?inline'
import oswald from '@fontsource/oswald/files/oswald-latin-700-normal.woff2?inline'

const namespace = 'http://www.w3.org/2000/svg'
const offlineFonts = [
  { name: 'Chewy', weight: 400, source: chewy },
  { name: 'Montserrat', weight: 800, source: montserrat },
  { name: 'Oswald', weight: 700, source: oswald },
]
const rasterTags = new Set(['image', 'text', 'path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'use'])
const definitionTags = new Set([
  'defs', 'clipPath', 'mask', 'pattern', 'linearGradient', 'radialGradient', 'stop',
  'filter', 'feDropShadow', 'feGaussianBlur', 'feMorphology', 'feOffset', 'feColorMatrix', 'feBlend',
  'feComposite', 'feFlood', 'feMerge', 'feMergeNode',
])
const inlineStyles = new Set([
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linejoin',
  'opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor',
  'dominant-baseline', 'letter-spacing', 'paint-order', 'filter', 'clip-path', 'mask',
])
const embeddedImage = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z\d+/=\s]+$/i
const fragment = /^#[\w.:-]+$/

export interface Sprite {
  name: string
  canvas: HTMLCanvasElement
  x: number
  y: number
  parts: AlphaRect[]
  solidBounds: AlphaRect
  area: number
  depth?: number
}

export interface Scene {
  width: number
  height: number
  background: HTMLCanvasElement
  sprites: Sprite[]
  photo: HTMLImageElement
  surfaces: WorldSurface[]
}

function localReferencesOnly(value: string) {
  const remaining = value.replace(/url\(\s*['"]?#[\w.:-]+['"]?\s*\)/gi, '')
  return !/url\s*\(|[\\@]/i.test(remaining)
}

function sanitize(node: Element): Element | undefined {
  const tag = node.localName
  if (node.namespaceURI !== namespace) return
  if (!rasterTags.has(tag) && !definitionTags.has(tag) && !['svg', 'g', 'tspan'].includes(tag)) return
  const clean = document.createElementNS(namespace, tag)
  for (const attribute of node.attributes) {
    const { localName: name, value } = attribute
    if (/^on/i.test(name) || name === 'xmlns' || name === 'base' || name === 'src') continue
    if (name === 'href') {
      if ((tag === 'image' && embeddedImage.test(value)) || (tag !== 'image' && fragment.test(value))) {
        clean.setAttribute('href', value)
      }
    } else if (name === 'style') {
      const declarations = value.split(';').filter(declaration => {
        const colon = declaration.indexOf(':')
        return colon > 0 && inlineStyles.has(declaration.slice(0, colon).trim()) && localReferencesOnly(declaration)
      })
      if (declarations.length) clean.setAttribute('style', declarations.join(';'))
    } else if (localReferencesOnly(value)) {
      clean.setAttribute(name, value)
    }
  }
  for (const child of node.childNodes) {
    if (child instanceof Element) {
      const safeChild = sanitize(child)
      if (safeChild) clean.append(safeChild)
    } else if (child.nodeType === Node.TEXT_NODE && ['text', 'tspan'].includes(tag)) {
      clean.append(child.textContent ?? '')
    }
  }
  return clean
}

export async function loadImage(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

function surface(width: number, height: number, readback = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, context: canvas.getContext('2d', { willReadFrequently: readback })! }
}

function viewport(root: Element, photo: HTMLImageElement) {
  const viewBox = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const width = Number.parseFloat(root.getAttribute('width') ?? '')
  const height = Number.parseFloat(root.getAttribute('height') ?? '')
  const box = viewBox?.length === 4 ? viewBox : [0, 0, width, height]
  if (!box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) throw new Error('The SVG has no usable viewport.')
  const maximum = Math.min(1536, Math.max(box[2], box[3]))
  const scale = Math.min(1, maximum / Math.max(photo.naturalWidth, photo.naturalHeight))
  return {
    width: Math.max(1, Math.round(photo.naturalWidth * scale)),
    height: Math.max(1, Math.round(photo.naturalHeight * scale)),
    viewBox: box.join(' '),
  }
}

interface Layer {
  node: Element
  ancestors: Element[]
  name: string
  background: boolean
}

function isBackground(node: Element) {
  return /^(?:layer[-_ ]?)?(?:background|bg)(?:[-_ ]|$)/i.test(node.id)
    || node.getAttribute('data-layer') === 'background'
}

function findLayers(root: Element) {
  const layers: Layer[] = []
  function visit(node: Element, ancestors: Element[]) {
    const tag = node.localName
    if (tag !== 'g' && !rasterTags.has(tag)) return
    const id = node.id
    const background = isBackground(node)
    // Cast-shadow groups in a source SVG are replaced by shadows from the moving sprites.
    if (!background && /^(?:layer[-_])?(?:cast[-_])?shadows?$/i.test(id)) return
    const collection = /^(?:layer[-_ ]?)?(?:subjects|typography|foreground|objects|layers|text-layers)$/i.test(id)
    if (!background && tag === 'g' && (collection || [...node.querySelectorAll('[id]')].some(child => isBackground(child)))) {
      for (const child of node.children) visit(child, [...ancestors, node])
      return
    }
    const instance = tag === 'use' ? node : node.querySelector('use')
    const name = id || instance?.getAttribute('href')?.slice(1) || (tag === 'text' ? node.textContent : '') || `Layer ${layers.length + 1}`
    layers.push({ node, ancestors, name, background })
  }
  for (const child of root.children) visit(child, [])
  return layers
}

function referencedDefinitions(content: Element, index: Map<string, Element>) {
  const definitions = document.createElementNS(namespace, 'defs')
  const seen = new Set<string>()
  function add(id: string) {
    const target = index.get(id)
    if (!target || seen.has(id)) return
    seen.add(id)
    definitions.append(target.cloneNode(true))
    visit(target)
  }
  function visit(node: Element) {
    const href = node.getAttribute('href')
    if (href?.startsWith('#')) add(href.slice(1))
    for (const attribute of node.attributes) {
      for (const match of attribute.value.matchAll(/url\(\s*['"]?#([\w.:-]+)['"]?\s*\)/gi)) add(match[1])
    }
    for (const child of node.children) visit(child)
  }
  visit(content)
  return definitions
}

async function rasterize(root: Element, layer: Layer, size: ReturnType<typeof viewport>, index: Map<string, Element>) {
  const svg = root.cloneNode(false) as Element
  svg.setAttribute('width', String(size.width))
  svg.setAttribute('height', String(size.height))
  svg.setAttribute('viewBox', size.viewBox)
  svg.setAttribute('preserveAspectRatio', 'none')
  // A poster can author an image outside the viewBox. Render only the visible
  // viewport before trimming so source padding or overflow cannot become a body.
  svg.setAttribute('overflow', 'hidden')
  let branch = layer.node.cloneNode(true) as Element
  for (const shadow of branch.querySelectorAll('use[pointer-events="none"][filter]')) {
    if (!/shadow/i.test(shadow.getAttribute('filter') ?? '')) continue
    if ([...(shadow.parentElement?.children ?? [])].some(sibling =>
      sibling !== shadow && sibling.getAttribute('href') === shadow.getAttribute('href')
      && sibling.getAttribute('pointer-events') !== 'none')) shadow.remove()
  }
  for (const ancestor of [...layer.ancestors].reverse()) {
    const parent = ancestor.cloneNode(false) as Element
    parent.append(branch)
    branch = parent
  }
  svg.append(branch)
  const definitions = referencedDefinitions(svg, index)
  svg.prepend(definitions)
  if (svg.querySelector('text')) {
    // SVG image mode blocks remote @imports. Embed only the trusted preset faces used by this layer.
    const fontValues = [...svg.querySelectorAll('[font-family], [style]'), svg]
      .map(node => `${node.getAttribute('font-family') ?? ''} ${node.getAttribute('style') ?? ''}`).join(' ')
    const styles = offlineFonts.filter(font => fontValues.includes(font.name))
      .map(font => `@font-face{font-family:"${font.name}";font-weight:${font.weight};src:url("${font.source}") format("woff2")}`)
    if (styles.length) {
      const stylesheet = document.createElementNS(namespace, 'style')
      stylesheet.textContent = styles.join('\n')
      definitions.append(stylesheet)
    }
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }))
  try {
    const image = await loadImage(url)
    const { canvas, context } = surface(size.width, size.height, true)
    context.drawImage(image, 0, 0)
    return { canvas, context }
  } finally {
    URL.revokeObjectURL(url)
  }
}

function trimSprite(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, name: string, depthMap?: Uint8ClampedArray): Sprite | undefined {
  const { width, height } = canvas
  const raster = context.getImageData(0, 0, width, height)
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  let solidLeft = width
  let solidTop = height
  let solidRight = -1
  let solidBottom = -1
  let area = 0
  const depths = new Uint32Array(256)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      const alpha = raster.data[index + 3]
      if (alpha > 0) {
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x)
        bottom = y
      }
      if (alpha < collisionAlpha) continue
      area++
      solidLeft = Math.min(solidLeft, x)
      solidTop = Math.min(solidTop, y)
      solidRight = Math.max(solidRight, x)
      solidBottom = y
      if (depthMap) depths[depthMap[index]]++
    }
  }

  if (area < 4) return
  // The SVG has already mapped the native bitmap through its authored x/y/width/height
  // and viewBox. Crop that final world-resolution raster without a second rescale.
  const trimmed = surface(right - left + 1, bottom - top + 1)
  trimmed.context.putImageData(raster, -left, -top, left, top, trimmed.canvas.width, trimmed.canvas.height)
  const solid = { x: solidLeft, y: solidTop, width: solidRight - solidLeft + 1, height: solidBottom - solidTop + 1 }
  const parts = alphaParts(raster, solid).map(rect => ({ ...rect, x: rect.x - left, y: rect.y - top }))
  const solidBounds = { ...solid, x: solid.x - left, y: solid.y - top }
  let depth: number | undefined
  if (depthMap) {
    let count = 0
    const median = depths.findIndex(frequency => (count += frequency) >= area / 2)
    if (median >= 0) depth = median / 255
  }
  return { name, canvas: trimmed.canvas, x: left, y: top, parts, solidBounds, area, depth }
}

export async function parseSvgLayers(
  svg: string, photo: HTMLImageElement, depthImage?: HTMLImageElement, surfaces: WorldSurface[] = [],
): Promise<Scene> {
  const document = new DOMParser().parseFromString(svg, 'image/svg+xml')
  if (document.documentElement.localName !== 'svg' || document.querySelector('parsererror')) {
    throw new Error('This response could not be opened as a layered SVG.')
  }
  const root = sanitize(document.documentElement)
  if (!root) throw new Error('The SVG has no usable artwork.')
  const size = viewport(root, photo)
  const definitions = new Map([...root.querySelectorAll('[id]')].map(node => [node.id, node]))
  const layers = findLayers(root)
  if (layers.length > 48) throw new Error('This photo has too many layers to play smoothly.')
  const backgrounds = layers.filter(layer => layer.background)
  if (!backgrounds.length) throw new Error('Gemini did not return an inpainted background. Try a different photo.')

  let depthMap: Uint8ClampedArray | undefined
  if (depthImage) {
    const { context } = surface(size.width, size.height, true)
    context.drawImage(depthImage, 0, 0, size.width, size.height)
    depthMap = context.getImageData(0, 0, size.width, size.height).data
  }

  const background = surface(size.width, size.height)
  const sprites: Sprite[] = []
  for (const layer of layers) {
    const rendered = await rasterize(root, layer, size, definitions)
    if (layer.background) {
      background.context.drawImage(rendered.canvas, 0, 0)
    } else {
      const sprite = trimSprite(rendered.canvas, rendered.context, layer.name, depthMap)
      if (sprite) sprites.push(sprite)
    }
    rendered.canvas.width = 0
  }
  if (!sprites.length) throw new Error('Gemini did not find any movable objects in this photo.')
  return { width: size.width, height: size.height, background: background.canvas, sprites, photo, surfaces }
}
