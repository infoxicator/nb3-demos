import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
const cache = process.env.VERCEL
  ? pathToFileURL(join(tmpdir(), 'nb3-cache', 'infinite-myst') + '/')
  : new URL('../.cache/nb3/', import.meta.url)
const pending = new Map()
const raster = /^image\/(png|jpeg|webp)$/
const dataUrl = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/
const maximumBody = 16 * 1024 * 1024

const prompts = {
  depth: 'Generate a pixel-aligned grayscale depth map of this exact image where closer surfaces are brighter (white = nearest) and farther surfaces are darker (black = farthest). Preserve exact alignment and silhouettes.',
  normals: 'Generate a pixel-aligned camera-space 3D surface normals map of this exact image using standard XYZ-to-RGB encoding (R=X, G=Y, B=Z mapped from [-1,1] to [0,255]). Keep exact alignment and composition.',
  svg: 'Convert this exact image into a layered editable SVG. Preserve its composition and framing. Include a full-frame clean inpainted raster background in layer-background, individual foreground objects as alpha-transparent RGBA images at their original coordinates, and editable text when present.',
}

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function resolveKey(override) {
  if (typeof override === 'string' && override.trim()) return override.trim()
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim()
  try {
    const env = await readFile(new URL('../../.env.local', import.meta.url), 'utf8')
    return parseEnv(env).GEMINI_API_KEY?.trim()
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function readBody(request) {
  if (request.body && typeof request.body === 'object') return request.body
  if (typeof request.body === 'string') {
    try {
      return JSON.parse(request.body)
    } catch {
      throw new ApiError(400, 'Send a JSON request body.')
    }
  }
  const chunks = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maximumBody) throw new ApiError(413, 'Image payload is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError(400, 'Send a JSON request body.')
  }
}

function imagePart(value) {
  const match = typeof value === 'string' && dataUrl.exec(value)
  if (!match) throw new ApiError(400, 'Supply a PNG, JPEG, or WebP image as a base64 data URL.')
  return { mimeType: match[1], data: match[2] }
}

async function reserveCall() {
  const limit = Number(process.env.NB3_LIVE_LIMIT)
  if (!Number.isSafeInteger(limit) || limit < 0) return
  const scope = process.env.NB3_LIVE_SCOPE ?? ''
  if (scope && !/^[a-z0-9-]+$/.test(scope)) throw new Error('Invalid NB3 live call scope.')
  const prefix = scope ? `verification-call-${scope}-` : 'verification-call-'
  for (let slot = 1; slot <= limit; slot++) {
    try {
      await writeFile(new URL(`${prefix}${slot}`, cache), new Date().toISOString(), { flag: 'wx', mode: 0o600 })
      return
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  throw new ApiError(429, 'The configured NB3 verification call limit has been reached.')
}

async function requestNB3(body, key, stats) {
  const serialized = JSON.stringify(body)
  const digest = createHash('sha256').update(endpoint).update(serialized).digest('hex')
  const destination = new URL(`${digest}.json`, cache)
  try {
    const cached = JSON.parse(await readFile(destination, 'utf8'))
    stats.cached++
    return cached
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const inflight = pending.get(digest)
  if (inflight) {
    stats.cached++
    return inflight
  }
  if (!key) throw new ApiError(401, 'Set GEMINI_API_KEY on the server or enter a Gemini API key in Settings.')

  const task = (async () => {
    await mkdir(cache, { recursive: true, mode: 0o700 })
    await reserveCall()
    stats.live++
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: serialized,
        signal: AbortSignal.timeout(180_000),
      })
    } catch {
      throw new ApiError(502, 'Could not reach Nano Banana 3. Try again.')
    }
    if (!response.ok) {
      await writeFile(new URL(`${digest}.${response.status}.status`, cache), String(response.status), { mode: 0o600 })
      throw new ApiError(response.status === 429 ? 429 : 502, `Nano Banana 3 returned HTTP ${response.status}.`)
    }
    const result = await response.json()
    const temporary = new URL(`${digest}.${randomUUID()}.tmp`, cache)
    await writeFile(temporary, JSON.stringify(result), { mode: 0o600 })
    await rename(temporary, destination)
    return result
  })()

  pending.set(digest, task)
  try {
    return await task
  } finally {
    pending.delete(digest)
  }
}

async function generate(image, prompt, key, stats, layered = false) {
  const result = await requestNB3({
    contents: [{ parts: [{ inlineData: image }, { text: prompt }] }],
    generationConfig: {
      responseModalities: layered ? ['TEXT', 'IMAGE'] : ['IMAGE'],
      imageConfig: layered ? { imageSize: '1K', task: 'SVG_LAYERING' } : { imageSize: '1K' },
    },
  }, key, stats)
  const candidates = result.candidates?.flatMap(candidate => candidate.content?.parts ?? []) ?? []
  const match = candidates.find(({ inlineData, thought }) =>
    !thought && inlineData?.data && (layered ? inlineData.mimeType === 'image/svg+xml' : raster.test(inlineData.mimeType)))
  if (!match) throw new ApiError(502, 'Nano Banana 3 did not return the requested image.')
  return match.inlineData
}

function asURL(image) {
  return `data:${image.mimeType};base64,${image.data}`
}

export async function apiMiddleware(request, response, next) {
  const path = request.url?.split('?')[0]
  const portal = path === '/api/enter-portal' || path === '/api/infinite-myst/enter-portal'
  const analyze = path === '/api/analyze-scene' || path === '/api/infinite-myst/analyze-scene'
  if (!portal && !analyze) return next()

  response.setHeader('Content-Type', 'application/json')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST')
      throw new ApiError(405, 'Use POST for scene generation.')
    }
    const body = await readBody(request)
    const input = imagePart(body?.image)
    if (portal && (![body.x, body.y].every(n => typeof n === 'number' && n >= 0 && n <= 1))) {
      throw new ApiError(400, 'Portal coordinates must be numbers from 0 to 1.')
    }
    if (body.cue !== undefined && (typeof body.cue !== 'string' || body.cue.length > 300)) {
      throw new ApiError(400, 'The portal cue must be 300 characters or fewer.')
    }
    if (body.layered !== undefined && typeof body.layered !== 'boolean') {
      throw new ApiError(400, 'The layered option must be a boolean.')
    }

    const key = await resolveKey(request.headers['x-gemini-api-key'])
    const stats = { live: 0, cached: 0 }
    const x = portal ? body.x.toFixed(4) : ''
    const y = portal ? body.y.toFixed(4) : ''
    const image = portal ? await generate(input,
      `Create the next connected room, a single first-person view after physically passing through the spot at normalized image coordinates x=${x}, y=${y}, with (0,0) at top left. Keep the source's visual style, palette, lighting and world continuity. Show the new space beyond that spot, with spatial foreground, middle ground and background. Fill the frame. No border, text overlays, diagrams, portal rings or split screen. Direction: ${body.cue?.trim() || 'Infer what lies beyond the selected spot from the source.'}`,
      key, stats) : input

    const layered = body.layered ?? !portal
    const [depth, normals, svg] = await Promise.all([
      generate(image, prompts.depth, key, stats),
      generate(image, prompts.normals, key, stats),
      layered ? generate(image, prompts.svg, key, stats, true) : null,
    ])
    response.end(JSON.stringify({
      image: asURL(image),
      depth: asURL(depth),
      normals: asURL(normals),
      ...(svg && { svg: asURL(svg) }),
      upstream: stats,
    }))
  } catch (error) {
    response.statusCode = error instanceof ApiError ? error.status : 500
    response.end(JSON.stringify({ error: error instanceof ApiError ? error.message : 'Scene processing failed.' }))
  }
}
