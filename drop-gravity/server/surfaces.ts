import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom'
import { readSurfaces, surfaceKinds } from '../src/lib/surfaceData.ts'
import type { WorldSurface } from '../src/lib/surfaceData.ts'

const surfaceCacheRoot = process.env.VERCEL
  ? join(tmpdir(), 'nb3-cache', 'drop-gravity-surfaces')
  : fileURLToPath(new URL('../.cache/nb3/surfaces/', import.meta.url))

const model = 'gemini-3.1-flash-lite'
const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`
const prompt = `Map this scene image to the static support geometry for an interactive side-view 2D physics toy. Ignore movable foreground objects sitting on surfaces and report only visible, credible horizontal or mildly sloped tops of shelves, counters, tabletops, vehicle hoods, ledges and the floor/road. Use a single thin segment per usable surface; omit walls, furniture silhouettes, background perspective seams and vertical edges. For a shelf or counter measure the actual support plane on the top face where a tabletop object sits, not the bottom/front edge. Ends should stop at the real furniture ends. Place the floor/road landing segment low in the image on the visible foreground surface (roughly within the bottom 10% where appropriate), not at a distant horizon/wall seam. Return at most one foreground ground segment. For a composite poster only identify geometry inside the actual photograph; do not draw colliders across white graphic panels. No invented surfaces. Coordinates are normalized strictly to [0,1] with origin at top left. Use concise English labels and unique kebab-case ids. Return only the specified JSON object.`

const fields = ['x1', 'y1', 'x2', 'y2']
const schema = {
  type: 'object',
  required: ['surfaces'],
  properties: {
    surfaces: {
      type: 'array',
      maxItems: 10,
      items: {
        type: 'object',
        required: ['id', 'label', 'kind', ...fields],
        properties: {
          id: { type: 'string' }, label: { type: 'string' }, kind: { type: 'string', enum: surfaceKinds },
          ...Object.fromEntries(fields.map(field => [field, { type: 'number', minimum: 0, maximum: 1 }])),
        },
      },
    },
  },
}

type ImagePart = { mimeType: string; data: string }
type Detection = { surfaces: WorldSurface[]; cached: boolean }
const inFlight = new Map<string, Promise<WorldSurface[]>>()

export function extractBackground(svg: string): ImagePart | undefined {
  const doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(svg, 'image/svg+xml')
  const all = Array.from(doc.getElementsByTagName('*'))
  const index = new Map(all.filter(node => node.hasAttribute('id')).map(node => [node.getAttribute('id'), node]))
  const background = all.find(node => /^(?:layer[-_ ]?)?(?:background|bg)(?:[-_ ]|$)/i.test(node.getAttribute('id') ?? '')
    || node.getAttribute('data-layer') === 'background')
  if (!background) return
  const found: Array<ImagePart & { area: number }> = []
  const visited = new Set<typeof background>()
  function visit(node: typeof background) {
    if (!node || visited.has(node)) return
    visited.add(node)
    const href = node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? ''
    const tag = node.localName
    if (tag === 'use' && href.startsWith('#')) visit(index.get(href.slice(1)))
    if (tag === 'image') {
      const image = /^data:(image\/(?:png|jpeg|webp));base64,([\w+/=\s]+)$/i.exec(href)
      if (image) found.push({
        mimeType: image[1].toLowerCase(),
        data: image[2].replace(/\s+/g, ''),
        area: (Number.parseFloat(node.getAttribute('width') ?? '') || 1) * (Number.parseFloat(node.getAttribute('height') ?? '') || 1),
      })
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) visit(child as NonNullable<typeof background>)
    }
  }
  visit(background)
  const best = found.sort((a, b) => b.area - a.area)[0]
  if (best) return { mimeType: best.mimeType, data: best.data }
}

async function requestSurfaces(image: ImagePart, key: string, file: string) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ inlineData: image }, { text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: schema,
        temperature: 0,
        maxOutputTokens: 1600,
      },
    }),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`Surface detector returned HTTP ${response.status}.`)
  }
  const body = await response.json() as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]
  }
  const text = body.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text).join('')
  if (!text) throw new Error('Surface detector returned no JSON.')
  const data = JSON.parse(text) as { surfaces?: unknown }
  if (!Array.isArray(data.surfaces)) throw new Error('Surface detector returned invalid JSON.')
  const surfaces = readSurfaces(data.surfaces)
  await mkdir(surfaceCacheRoot, { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify({ model, surfaces }, null, 2), { mode: 0o600 })
  await rename(temporary, file)
  return surfaces
}

export async function detectSurfaces(image: ImagePart, key: string): Promise<Detection> {
  const digest = createHash('sha256').update(JSON.stringify([endpoint, prompt, schema, image.mimeType, key])).update(image.data).digest('hex')
  const file = join(surfaceCacheRoot, `${digest}.json`)
  const raw = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (raw) return { surfaces: readSurfaces(JSON.parse(raw).surfaces), cached: true }
  let job = inFlight.get(digest)
  if (!job) {
    job = requestSurfaces(image, key, file).finally(() => inFlight.delete(digest))
    inFlight.set(digest, job)
  }
  return { surfaces: await job, cached: false }
}
