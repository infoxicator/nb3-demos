import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent'
const cacheDir = process.env.VERCEL ? join(tmpdir(), 'nb3-cache', 'inspect-reality') : resolve(process.cwd(), '.nb3-cache')
const keyFile = resolve(process.cwd(), '../.env.local')
const pending = new Map()
const limit = 24 * 1024 * 1024

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function getKey(override) {
  if (override?.trim()) return override.trim()
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim()
  try {
    return parseEnv(await readFile(keyFile, 'utf8')).GEMINI_API_KEY?.trim()
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

export async function generate(kind, image, diff = '', override) {
  const parsed = typeof image === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(image)
  if (kind !== 'photo' && (!parsed || (kind === 'bake' && parsed[1] !== 'image/png'))) {
    throw new ApiError(400, kind === 'bake' ? 'Supply a PNG for baking.' : 'Supply a JPEG, PNG, or WebP photo.')
  }
  const [, mimeType, data] = parsed || []
  const prompt = kind === 'decompose'
    ? 'Convert this into a layered editable SVG with separate <g> groups for the clean inpainted background, individual movable foreground objects as transparent RGBA images, and live editable <text> elements.' + (diff ? ' ' + diff : '')
    : kind === 'photo' ? diff
      : 'Perform a lighting pass on this edited composite. Harmonize cast and contact shadows, reflections and ambient light so the objects fit the scene. Preserve the framing, positions, silhouettes, colors and exact typography. Keep removed objects absent. Output only the edited image. CSS edits: ' + diff
  const request = {
    contents: [{ parts: kind === 'photo' ? [{ text: prompt }] : [{ inlineData: { mimeType, data } }, { text: prompt }] }],
    generationConfig: kind === 'decompose'
      ? { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { imageSize: '1K', task: 'SVG_LAYERING' } }
      : { responseModalities: ['IMAGE'], imageConfig: { imageSize: '1K' } },
  }
  const body = JSON.stringify(request)
  const key = await getKey(override)
  if (!key) throw new ApiError(503, 'Set GEMINI_API_KEY on the server or supply a BYOK header.')
  const digest = createHash('sha256').update(key).update('\0').update(endpoint).update(body).digest('hex')
  const path = resolve(cacheDir, kind + '-' + digest + '.json')
  try {
    return { ...JSON.parse(await readFile(path, 'utf8')), cached: true }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (process.env.NB3_CACHE_ONLY === '1') throw new ApiError(503, 'No cached Gemini response matches this request.')
  if (pending.has(path)) return { ...await pending.get(path), cached: true }
  const job = (async () => {
    let response
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
        signal: AbortSignal.timeout(150_000),
      })
    } catch {
      throw new ApiError(503, 'Could not reach Gemini or the request timed out.')
    }
    if (!response.ok) throw new ApiError(502, 'Gemini returned HTTP ' + response.status + '.')
    const payload = await response.json().catch(() => null)
    const images = payload?.candidates?.flatMap(candidate => candidate.content?.parts ?? [])
      .map(part => part.inlineData).filter(Boolean) ?? []
    const result = images.find(part => typeof part.data === 'string' && (kind === 'decompose'
      ? part.mimeType === 'image/svg+xml'
      : /^image\/(png|jpeg)$/.test(part.mimeType)))
    if (!result) throw new ApiError(502, 'Gemini did not return the requested ' + (kind === 'decompose' ? 'layered SVG.' : 'image.'))
    const output = kind === 'decompose'
      ? { svg: Buffer.from(result.data, 'base64').toString('utf8') }
      : { image: 'data:' + result.mimeType + ';base64,' + result.data }
    await mkdir(cacheDir, { recursive: true, mode: 0o700 })
    const temp = path + '.' + randomUUID()
    await writeFile(temp, JSON.stringify(output), { mode: 0o600 })
    await rename(temp, path)
    return output
  })()
  pending.set(path, job)
  try {
    return { ...await job, cached: false }
  } finally {
    pending.delete(path)
  }
}

export async function realityMiddleware(req, res, next) {
  const path = req.url?.split('?')[0]
  const isDecompose = path === '/api/decompose' || path === '/api/inspect-reality/decompose'
  const isBake = path === '/api/bake-reality' || path === '/api/inspect-reality/bake-reality'
  if (!isDecompose && !isBake) return next()
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      throw new ApiError(405, 'Use POST.')
    }
    if (!req.headers['content-type']?.startsWith('application/json')) throw new ApiError(400, 'Send application/json.')
    let payload
    if (req.body && typeof req.body === 'object') {
      payload = req.body
    } else if (typeof req.body === 'string') {
      try {
        payload = JSON.parse(req.body)
      } catch {
        throw new ApiError(400, 'Send valid JSON.')
      }
    } else {
      if (Number(req.headers['content-length']) > limit) throw new ApiError(413, 'The encoded image exceeds 24 MB.')
      const chunks = []
      let size = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length
        if (size > limit) {
          req.resume()
          throw new ApiError(413, 'The encoded image exceeds 24 MB.')
        }
        chunks.push(chunk)
      }
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString())
      } catch {
        throw new ApiError(400, 'Send valid JSON.')
      }
    }
    const override = req.headers['x-gemini-api-key']
    const diff = isBake && typeof payload?.diff === 'string' ? payload.diff.slice(0, 2400) : ''
    const result = await generate(isDecompose ? 'decompose' : 'bake', payload?.image, diff, typeof override === 'string' ? override : undefined)
    res.end(JSON.stringify(result))
  } catch (error) {
    res.statusCode = error instanceof ApiError ? error.status : 500
    res.end(JSON.stringify({ error: error instanceof ApiError ? error.message : 'The local image server could not complete the request.' }))
  }
}
