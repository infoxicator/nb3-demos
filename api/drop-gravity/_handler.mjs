import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DOMParser, onWarningStopParsing } from '@xmldom/xmldom'

const nb3Endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
const nb3Prompt = 'Convert this into a layered editable SVG with separate <g> groups for the clean inpainted background, individual movable foreground objects as transparent RGBA images, and live editable <text> elements.'
const surfaceModel = 'gemini-3.1-flash-lite'
const surfaceEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${surfaceModel}:generateContent`
const surfacePrompt = 'Map this scene image to the static support geometry for an interactive side-view 2D physics toy. Ignore movable foreground objects sitting on surfaces and report only visible, credible horizontal or mildly sloped tops of shelves, counters, tabletops, vehicle hoods, ledges and the floor/road. Use a single thin segment per usable surface; omit walls, furniture silhouettes, background perspective seams and vertical edges. For a shelf or counter measure the actual support plane on the top face where a tabletop object sits, not the bottom/front edge. Ends should stop at the real furniture ends. Place the floor/road landing segment low in the image on the visible foreground surface (roughly within the bottom 10% where appropriate), not at a distant horizon/wall seam. Return at most one foreground ground segment. For a composite poster only identify geometry inside the actual photograph; do not draw colliders across white graphic panels. No invented surfaces. Coordinates are normalized strictly to [0,1] with origin at top left. Use concise English labels and unique kebab-case ids. Return only the specified JSON object.'

const surfaceKinds = ['shelf', 'counter', 'table', 'hood', 'ledge', 'floor', 'road']
const fields = ['x1', 'y1', 'x2', 'y2']
const surfaceSchema = {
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
          id: { type: 'string' },
          label: { type: 'string' },
          kind: { type: 'string', enum: surfaceKinds },
          ...Object.fromEntries(fields.map(field => [field, { type: 'number', minimum: 0, maximum: 1 }])),
        },
      },
    },
  },
}

const uploadStreamType = 'application/x-ndjson'
const maxBytes = 4_500_000
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const cacheRoot = join(tmpdir(), 'nb3-cache', 'drop-gravity')
const surfaceCacheRoot = join(tmpdir(), 'nb3-cache', 'drop-gravity-surfaces')
const pending = new Map()
const surfaceInFlight = new Map()

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function readSurfaces(value) {
  if (!Array.isArray(value)) return []
  const ids = new Set()
  const surfaces = []
  for (const item of value.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue
    const { id, label, kind, x1, y1, x2, y2 } = item
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || ids.has(id)) continue
    if (typeof label !== 'string' || !label.trim() || !surfaceKinds.includes(kind)) continue
    if (![x1, y1, x2, y2].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)) continue
    if (Math.abs(x2 - x1) < 0.045 || Math.abs(y2 - y1) > 0.3) continue
    ids.add(id)
    const points = x1 < x2 ? { x1, y1, x2, y2 } : { x1: x2, y1: y2, x2: x1, y2: y1 }
    surfaces.push({ id, kind, label: label.trim().slice(0, 64), ...points })
  }
  return surfaces
}

function extractBackground(svg) {
  const doc = new DOMParser({ onError: onWarningStopParsing }).parseFromString(svg, 'image/svg+xml')
  const all = Array.from(doc.getElementsByTagName('*'))
  const index = new Map(all.filter(node => node.hasAttribute('id')).map(node => [node.getAttribute('id'), node]))
  const background = all.find(
    node => /^(?:layer[-_ ]?)?(?:background|bg)(?:[-_ ]|$)/i.test(node.getAttribute('id') ?? '')
      || node.getAttribute('data-layer') === 'background'
  )
  if (!background) return undefined
  const found = []
  const visited = new Set()
  function visit(node) {
    if (!node || visited.has(node)) return
    visited.add(node)
    const href = node.getAttribute('href') ?? node.getAttribute('xlink:href') ?? ''
    const tag = node.localName
    if (tag === 'use' && href.startsWith('#')) visit(index.get(href.slice(1)))
    if (tag === 'image') {
      const image = /^data:(image\/(?:png|jpeg|webp));base64,([\w+/=\s]+)$/i.exec(href)
      if (image) {
        found.push({
          mimeType: image[1].toLowerCase(),
          data: image[2].replace(/\s+/g, ''),
          area: (Number.parseFloat(node.getAttribute('width') ?? '') || 1)
            * (Number.parseFloat(node.getAttribute('height') ?? '') || 1),
        })
      }
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) visit(child)
    }
  }
  visit(background)
  return found.sort((a, b) => b.area - a.area)[0]
}

async function detectSurfaces(image, key) {
  const digest = createHash('sha256')
    .update(JSON.stringify([surfaceEndpoint, surfacePrompt, surfaceSchema, image.mimeType, key]))
    .update(image.data)
    .digest('hex')
  const file = join(surfaceCacheRoot, `${digest}.json`)
  const raw = await readFile(file, 'utf8').catch(error => (error.code === 'ENOENT' ? undefined : Promise.reject(error)))
  if (raw) return { surfaces: readSurfaces(JSON.parse(raw).surfaces), cached: true }
  let job = surfaceInFlight.get(digest)
  if (!job) {
    job = (async () => {
      const response = await fetch(surfaceEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ inlineData: image }, { text: surfacePrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: surfaceSchema,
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
      const body = await response.json()
      const text = body.candidates?.[0]?.content?.parts?.filter(part => !part.thought).map(part => part.text).join('')
      if (!text) throw new Error('Surface detector returned no JSON.')
      const data = JSON.parse(text)
      if (!Array.isArray(data.surfaces)) throw new Error('Surface detector returned invalid JSON.')
      const surfaces = readSurfaces(data.surfaces)
      await mkdir(surfaceCacheRoot, { recursive: true, mode: 0o700 })
      const temporary = `${file}.${randomUUID()}.tmp`
      await writeFile(temporary, JSON.stringify({ model: surfaceModel, surfaces }, null, 2), { mode: 0o600 })
      await rename(temporary, file)
      return surfaces
    })().finally(() => surfaceInFlight.delete(digest))
    surfaceInFlight.set(digest, job)
  }
  return { surfaces: await job, cached: false }
}

function readGeminiKey(override) {
  if (typeof override === 'string' && override.trim()) return override.trim()
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim()
  return undefined
}

async function uploadBytes(request) {
  if (Number(request.headers['content-length']) > maxBytes) {
    throw new RequestError(413, 'Choose a photo smaller than 4.5 MB.')
  }
  if (Buffer.isBuffer(request.body)) {
    if (request.body.length > maxBytes) throw new RequestError(413, 'Choose a photo smaller than 4.5 MB.')
    if (!request.body.length) throw new RequestError(400, 'Choose a photo to upload.')
    return request.body
  }
  const chunks = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBytes) {
      request.resume()
      throw new RequestError(413, 'Choose a photo smaller than 4.5 MB.')
    }
    chunks.push(chunk)
  }
  if (!size) throw new RequestError(400, 'Choose a photo to upload.')
  return Buffer.concat(chunks)
}

async function generate(photoBase64, mimeType, key, file) {
  const signal = AbortSignal.timeout(120_000)
  let result
  try {
    const upstream = await fetch(nb3Endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal,
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType, data: photoBase64 } }, { text: nb3Prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { imageSize: '1K', task: 'SVG_LAYERING' } },
      }),
    })
    if (!upstream.ok) {
      await upstream.body?.cancel()
      throw new RequestError(upstream.status === 429 ? 429 : 502, `Gemini returned HTTP ${upstream.status}. Try again or choose a preset.`)
    }
    result = await upstream.text()
  } catch (error) {
    if (signal.aborted) throw new RequestError(504, 'Gemini took too long to layer this photo. Try again or choose a preset.')
    throw error
  }
  await mkdir(cacheRoot, { recursive: true, mode: 0o700 })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, result, { mode: 0o600 })
  await rename(temporary, file)
  return result
}

async function handle(request, surfacesOnly, onStage) {
  const mimeType = request.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? ''
  if (!imageTypes.has(mimeType)) throw new RequestError(415, 'Choose a JPEG, PNG, WebP, HEIC or HEIF photo.')
  const photo = await uploadBytes(request)
  const key = readGeminiKey(request.headers['x-gemini-api-key'])
  if (!key) throw new RequestError(503, 'Add your Gemini API key on the NB3 LAB home page (API KEY button) to upload custom photos.')
  const photoBase64 = photo.toString('base64')
  if (surfacesOnly) return detectSurfaces({ mimeType, data: photoBase64 }, key)
  onStage?.('layering')
  let surfacesDone = false
  const surfacePromise = detectSurfaces({ mimeType, data: photoBase64 }, key)
    .then(detection => ({ surfaces: detection.surfaces, surfaceStatus: 'ready' }))
    .catch(() => undefined)
    .finally(() => { surfacesDone = true })
  const digest = createHash('sha256').update(JSON.stringify([nb3Endpoint, nb3Prompt, mimeType, key])).update(photo).digest('hex')
  const file = join(cacheRoot, `${digest}.json`)
  let raw = await readFile(file, 'utf8').catch(error => (error.code === 'ENOENT' ? undefined : Promise.reject(error)))
  const cached = raw !== undefined
  if (raw === undefined) {
    let job = pending.get(digest)
    if (!job) {
      job = generate(photoBase64, mimeType, key, file).finally(() => pending.delete(digest))
      pending.set(digest, job)
    }
    raw = await job
  }
  const response = JSON.parse(raw)
  const parts = response.candidates?.flatMap(candidate => candidate.content?.parts ?? [])
  const data = parts?.find(part => part.inlineData?.mimeType === 'image/svg+xml')?.inlineData?.data
  if (!data) throw new RequestError(502, 'Gemini returned no editable layers. Try a different photo.')
  const fallback = mimeType === 'image/heic' || mimeType === 'image/heif'
    ? parts?.find(part => ['image/jpeg', 'image/png'].includes(part.inlineData?.mimeType ?? ''))?.inlineData
    : undefined
  const preview = fallback ? `data:${fallback.mimeType};base64,${fallback.data}` : undefined
  const svg = Buffer.from(data, 'base64').toString('utf8')
  if (!surfacesDone && onStage?.('surfaces') === false) {
    return { svg, cached, preview, surfaces: [], surfaceStatus: 'unavailable' }
  }
  const detected = await surfacePromise
  if (detected) return { svg, cached, preview, ...detected }
  if (mimeType === 'image/heic' || mimeType === 'image/heif') {
    try {
      const background = extractBackground(svg)
      if (background && onStage?.('surfaces') !== false) {
        const detection = await detectSurfaces(background, key)
        return { svg, cached, preview, surfaces: detection.surfaces, surfaceStatus: 'ready' }
      }
    } catch {
      // Keep playable decomposition if surface detector fails.
    }
  }
  return { svg, cached, preview, surfaces: [], surfaceStatus: 'unavailable' }
}

export async function runDropGravityApi(request, response, surfacesOnly) {
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    response.statusCode = 405
    response.end(JSON.stringify({ error: 'POST raw photo bytes to this endpoint.' }))
    return
  }
  const stream = !surfacesOnly && request.headers.accept?.split(',').some(value => value.trim() === uploadStreamType)
  const writeEvent = event => {
    if (response.destroyed || response.writableEnded) return false
    response.write(`${JSON.stringify(event)}\n`)
    return true
  }
  if (stream) response.setHeader('Content-Type', `${uploadStreamType}; charset=utf-8`)
  try {
    const result = await handle(request, surfacesOnly, stream ? stage => writeEvent({ type: 'stage', stage }) : undefined)
    if (response.destroyed) return
    if (stream && 'svg' in result) writeEvent({ type: 'result', result })
    else {
      response.setHeader('X-NB3-Cache', result.cached ? 'HIT' : 'MISS')
      response.write(JSON.stringify(result))
    }
    response.end()
  } catch (error) {
    if (response.destroyed) return
    const message = error instanceof RequestError ? error.message : 'Could not prepare the photo. Try again or choose a preset.'
    if (stream) {
      if (!response.headersSent) response.statusCode = error instanceof RequestError ? error.status : 502
      writeEvent({ type: 'error', error: message })
      response.end()
      return
    }
    response.statusCode = error instanceof RequestError ? error.status : 502
    response.end(JSON.stringify({ error: message }))
  }
}
