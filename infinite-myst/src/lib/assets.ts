export interface RoomAssets {
  image: string
  depth: string
  normals: string
  svg?: string
}

export interface PicturePoint {
  x: number
  y: number
}

interface Pixels {
  canvas: HTMLCanvasElement
  data: Uint8ClampedArray
  width: number
  height: number
}

export interface Cutout extends Pixels {
  name: string
  x: number
  y: number
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('A room image could not be loaded.'))
    image.src = url
  })
}

function canvasFor(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

export function readPixels(image: CanvasImageSource, width: number, height: number): Pixels {
  const canvas = canvasFor(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, width, height)
  return { canvas, width, height, data: context.getImageData(0, 0, width, height).data }
}

export function sample(pixels: Pixels, x: number, y: number, channel: number) {
  const column = Math.max(0, Math.min(pixels.width - 1, Math.floor(x * pixels.width)))
  const row = Math.max(0, Math.min(pixels.height - 1, Math.floor(y * pixels.height)))
  return pixels.data[(row * pixels.width + column) * 4 + channel] / 255
}

const svgNamespace = 'http://www.w3.org/2000/svg'
const xlinkNamespace = 'http://www.w3.org/1999/xlink'
const allowedElements = new Set([
  'svg', 'g', 'defs', 'image', 'use', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line',
  'text', 'tspan', 'clipPath', 'mask', 'linearGradient', 'radialGradient', 'stop', 'filter',
  'feDropShadow', 'feGaussianBlur', 'feOffset', 'feFlood', 'feComposite', 'feMerge', 'feMergeNode',
])
const allowedAttributes = new Set([
  'id', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'viewBox', 'preserveAspectRatio',
  'transform', 'd', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy', 'fill', 'stroke', 'stroke-width',
  'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-opacity', 'fill-rule', 'stroke-opacity', 'opacity', 'clip-path',
  'filter', 'mask', 'filterUnits', 'gradientUnits', 'gradientTransform', 'offset', 'stop-color',
  'stop-opacity', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'letter-spacing', 'textLength', 'lengthAdjust',
  'dominant-baseline', 'stdDeviation', 'flood-color', 'flood-opacity', 'in', 'in2', 'result', 'operator',
])

function sanitize(node: Element): SVGElement | null {
  if (!allowedElements.has(node.localName)) return null
  const clean = document.createElementNS(svgNamespace, node.localName)
  for (const attribute of node.attributes) {
    const { localName, value } = attribute
    if (localName === 'href') {
      if (/^#[\w:.-]+$/.test(value) || (node.localName === 'image' && /^data:image\/(png|jpeg|webp);base64,[\w+/=\s]+$/.test(value))) {
        clean.setAttribute('href', value)
      }
    } else if (allowedAttributes.has(localName) && (!value.includes('url(') || /^url\(#[\w:.-]+\)$/.test(value))) {
      clean.setAttribute(localName, value)
    }
  }
  for (const child of node.childNodes) {
    if (child instanceof Element) {
      const safe = sanitize(child)
      if (safe) clean.append(safe)
    } else if (child.nodeType === Node.TEXT_NODE && ['text', 'tspan'].includes(node.localName)) {
      clean.append(child.textContent ?? '')
    }
  }
  return clean
}

const drawable = new Set(['use', 'image', 'path', 'text', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line'])

function reference(node: Element) {
  return node.getAttribute('href') || node.getAttributeNS(xlinkNamespace, 'href')
}

function foregroundItems(node: Element, ancestors: Element[] = []): { node: Element; ancestors: Element[] }[] {
  if (drawable.has(node.localName)) return [{ node, ancestors }]
  if (node.localName !== 'g') return []
  const children = Array.from(node.children)
  const firstReference = children[0] && reference(children[0])
  // SVG_LAYERING sometimes paints an object's shadow as a second use of the same cutout.
  const oneObject = firstReference && children.every(child => child.localName === 'use' && reference(child) === firstReference)
  const oneGraphic = children.length && children.every(child => child.localName === 'text' ||
    node.id.startsWith('icon-') && drawable.has(child.localName))
  if (oneObject || oneGraphic) return [{ node, ancestors }]
  return children.flatMap(child => foregroundItems(child, [...ancestors, node]))
}

function crop(pixels: Pixels, name: string): Cutout | null {
  let left = pixels.width
  let right = -1
  let top = pixels.height
  let bottom = -1
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3] < 5) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < left) return null
  const width = right - left + 1
  const height = bottom - top + 1
  const canvas = canvasFor(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(pixels.canvas, left, top, width, height, 0, 0, width, height)
  return { name, x: left, y: top, canvas, width, height, data: context.getImageData(0, 0, width, height).data }
}

async function rasterize(root: Element, node: SVGElement, width: number, height: number) {
  const frame = document.createElementNS(svgNamespace, 'svg')
  frame.setAttribute('width', String(width))
  frame.setAttribute('height', String(height))
  frame.setAttribute('viewBox', root.getAttribute('viewBox') || `0 0 ${root.getAttribute('width') || width} ${root.getAttribute('height') || height}`)
  frame.setAttribute('preserveAspectRatio', 'none')
  for (const defs of Array.from(root.children).filter(child => child.localName === 'defs')) {
    const clean = sanitize(defs)
    if (clean) frame.append(clean)
  }
  frame.append(node)
  const objectURL = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(frame)], { type: 'image/svg+xml' }))
  try {
    return await loadImage(objectURL)
  } finally {
    URL.revokeObjectURL(objectURL)
  }
}

export async function extractLayers(url: string, width: number, height: number) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('The layered SVG is unavailable.')
  const root = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('The layered SVG could not be decoded.')
  const paint = Array.from(root.children).filter(child => child.localName !== 'defs')
  const backgroundLayer = paint.find(child => /background|layer[-_ ]?0/i.test(child.id))
    ?? paint.find(child => child.localName === 'image')
    ?? paint.find(child => child.querySelector('image'))
  const backgroundNode = backgroundLayer && sanitize(backgroundLayer)
  if (!backgroundNode) throw new Error('The layered SVG did not contain a clean background.')
  const background = await rasterize(root, backgroundNode, width, height)
  const cutouts: Cutout[] = []
  for (const child of paint) {
    if (child === backgroundLayer) continue
    for (const item of foregroundItems(child)) {
      const safe = sanitize(item.node)
      if (!safe) continue
      let branch = safe
      for (const ancestor of [...item.ancestors].reverse()) {
        const group = sanitize(ancestor.cloneNode(false) as Element)!
        group.append(branch)
        branch = group
      }
      const rendered = await rasterize(root, branch, width, height)
      const ref = reference(item.node)
      const name = item.node.id || (ref?.startsWith('#') ? ref.slice(1) : '') || item.ancestors.at(-1)?.id || item.node.localName
      const piece = crop(readPixels(rendered, width, height), name)
      if (piece) cutouts.push(piece)
    }
  }
  return { background, cutouts }
}

export function toDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('The image file could not be read.'))
    reader.readAsDataURL(blob)
  })
}
