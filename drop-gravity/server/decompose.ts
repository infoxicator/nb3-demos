import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { detectSurfaces, extractBackground } from './surfaces.ts'
import { uploadStreamType } from '../src/lib/uploadProtocol.ts'
import type { RemoteUploadPhase, UploadEvent } from '../src/lib/uploadProtocol.ts'

const cacheRoot = process.env.VERCEL
  ? join(tmpdir(), 'nb3-cache', 'drop-gravity')
  : fileURLToPath(new URL('../.cache/nb3/', import.meta.url))
const localEnv = new URL('../../.env.local', import.meta.url)

export const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
const prompt = 'Convert this into a layered editable SVG with separate <g> groups for the clean inpainted background, individual movable foreground objects as transparent RGBA images, and live editable <text> elements.'
const maxBytes = 12 * 1024 * 1024
const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const pending = new Map<string, Promise<string>>()

class RequestError extends Error {
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }

  readonly status: number
}

export async function readGeminiKey(override?: string | string[]) {
  if (typeof override === 'string' && override.trim()) return override.trim()
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim()
  try {
    return parseEnv(await readFile(localEnv, 'utf8')).GEMINI_API_KEY?.trim()
  } catch {
    return undefined
  }
}

async function uploadBytes(request: IncomingMessage) {
  if (Number(request.headers['content-length']) > maxBytes) {
    throw new RequestError(413, 'Choose a photo smaller than 12 MB.')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBytes) {
      request.resume()
      throw new RequestError(413, 'Choose a photo smaller than 12 MB.')
    }
    chunks.push(chunk)
  }
  if (!size) throw new RequestError(400, 'Choose a photo to upload.')
  return Buffer.concat(chunks)
}

async function generate(photoBase64: string, mimeType: string, key: string, file: string) {
  const signal = AbortSignal.timeout(120_000)
  let result
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      signal,
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType, data: photoBase64 } }, { text: prompt }] }],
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

type GeminiResponse = {
  candidates?: { content?: { parts?: { inlineData?: { mimeType: string; data: string } }[] } }[]
}

async function handle(request: IncomingMessage, surfacesOnly: boolean, onStage?: (stage: RemoteUploadPhase) => boolean) {
  const mimeType = request.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? ''
  if (!imageTypes.has(mimeType)) throw new RequestError(415, 'Choose a JPEG, PNG, WebP, HEIC or HEIF photo.')
  const photo = await uploadBytes(request)
  const key = await readGeminiKey(request.headers['x-gemini-api-key'])
  if (!key) throw new RequestError(503, 'Set GEMINI_API_KEY in the NB3 LAB root .env.local to upload custom photos.')
  const photoBase64 = photo.toString('base64')
  if (surfacesOnly) return detectSurfaces({ mimeType, data: photoBase64 }, key)
  onStage?.('layering')
  let surfacesDone = false
  const surfacePromise = detectSurfaces({ mimeType, data: photoBase64 }, key)
    .then(detection => ({ surfaces: detection.surfaces, surfaceStatus: 'ready' as const }))
    .catch(() => undefined)
    .finally(() => { surfacesDone = true })
  // Keep each credential's cache isolated, including BYOK requests.
  const digest = createHash('sha256').update(JSON.stringify([endpoint, prompt, mimeType, key])).update(photo).digest('hex')
  const file = join(cacheRoot, `${digest}.json`)
  let raw = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  const cached = raw !== undefined
  if (raw === undefined) {
    let job = pending.get(digest)
    if (!job) {
      job = generate(photoBase64, mimeType, key, file).finally(() => pending.delete(digest))
      pending.set(digest, job)
    }
    raw = await job
  }
  const response = JSON.parse(raw) as GeminiResponse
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
      // A detector outage must not discard an otherwise playable decomposition.
    }
  }
  return { svg, cached, preview, surfaces: [], surfaceStatus: 'unavailable' }
}

export async function decompose(request: IncomingMessage, response: ServerResponse, next: () => void) {
  const path = request.url?.split('?')[0]
  const isDecompose = path === '/api/decompose' || path === '/api/drop-gravity/decompose'
  const isSurfaces = path === '/api/detect-surfaces' || path === '/api/drop-gravity/detect-surfaces'
  if (!isDecompose && !isSurfaces) return next()
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    response.statusCode = 405
    response.end(JSON.stringify({ error: 'POST raw photo bytes to this endpoint.' }))
    return
  }
  const stream = isDecompose && request.headers.accept?.split(',').some(value => value.trim() === uploadStreamType)
  const writeEvent = (event: UploadEvent) => {
    if (response.destroyed || response.writableEnded) return false
    response.write(`${JSON.stringify(event)}
`)
    return true
  }
  if (stream) response.setHeader('Content-Type', `${uploadStreamType}; charset=utf-8`)
  try {
    const result = await handle(request, isSurfaces, stream
      ? stage => writeEvent({ type: 'stage', stage })
      : undefined)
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
