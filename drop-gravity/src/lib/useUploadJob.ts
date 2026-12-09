import { useEffect, useRef, useState } from 'react'
import { loadImage, parseSvgLayers } from './svgLayerParser'
import type { Scene } from './svgLayerParser'
import { readSurfaces } from './surfaceData'
import { uploadStreamType } from './uploadProtocol'
import type { Decomposition, RemoteUploadPhase, UploadEvent } from './uploadProtocol'

const sourceTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
const maxUpload = 4 * 1024 * 1024
const maxUploadDimension = 1280
const maxPassthroughBytes = 512 * 1024
const keyStorage = 'nb3-gemini-api-key'

function readStoredApiKey() {
  try {
    return localStorage.getItem(keyStorage)?.trim() || ''
  } catch {
    return ''
  }
}

export interface UploadedPhoto {
  id: string
  title: string
  scene: Scene
}

export type UploadJob = {
  file: File
  started: number
  thumbnail?: string
} & (
  | { phase: 'uploading' | RemoteUploadPhase; ended?: never }
  | { phase: 'ready'; photo: UploadedPhoto; ended: number }
  | { phase: 'error'; error: string; ended: number }
)

async function prepareUpload(file: File, photo?: HTMLImageElement) {
  const heifExtension = /\.(heic|heif)$/i.exec(file.name)?.[1].toLowerCase()
  const mimeType = heifExtension && (!file.type || file.type === 'application/octet-stream')
    ? `image/${heifExtension}`
    : file.type
  if (!file.size || (!photo && mimeType !== 'image/heic' && mimeType !== 'image/heif')) {
    throw new Error('This file could not be opened as a photo.')
  }
  if (!photo) {
    if (sourceTypes.has(mimeType) && file.size <= maxUpload) {
      return mimeType === file.type ? file : file.slice(0, file.size, mimeType)
    }
    throw new Error('Choose a photo smaller than 4 MB or export it as JPEG.')
  }
  const longestSide = Math.max(photo.naturalWidth, photo.naturalHeight)
  const withinTarget = sourceTypes.has(mimeType) && longestSide <= maxUploadDimension
  if (withinTarget && file.size <= maxPassthroughBytes) {
    return mimeType === file.type ? file : file.slice(0, file.size, mimeType)
  }
  const frame = document.createElement('canvas')
  const scale = Math.min(1, maxUploadDimension / longestSide)
  frame.width = Math.max(1, Math.round(photo.naturalWidth * scale))
  frame.height = Math.max(1, Math.round(photo.naturalHeight * scale))
  const context = frame.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, frame.width, frame.height)
  context.drawImage(photo, 0, 0, frame.width, frame.height)
  const converted = await new Promise<Blob | null>(resolve => frame.toBlob(resolve, 'image/jpeg', 0.86))
  if (withinTarget && file.size <= maxUpload && (!converted || converted.size >= file.size)) {
    return mimeType === file.type ? file : file.slice(0, file.size, mimeType)
  }
  if (!converted || converted.size > maxUpload) throw new Error('This photo could not be compressed. Try exporting it as JPEG.')
  return converted
}

function jobThumbnail(photo: HTMLImageElement) {
  const frame = document.createElement('canvas')
  frame.width = 60
  frame.height = 60
  const size = Math.min(photo.naturalWidth, photo.naturalHeight)
  frame.getContext('2d')!.drawImage(photo, (photo.naturalWidth - size) / 2, (photo.naturalHeight - size) / 2, size, size, 0, 0, 60, 60)
  return frame.toDataURL('image/jpeg', 0.85)
}

async function requestDecomposition(body: Blob, signal: AbortSignal, onStage: (phase: RemoteUploadPhase) => void) {
  const apiKey = readStoredApiKey()
  const response = await fetch('/api/drop-gravity/decompose', {
    method: 'POST',
    headers: {
      'content-type': body.type,
      accept: uploadStreamType,
      ...(apiKey ? { 'x-gemini-api-key': apiKey } : {}),
    },
    body,
    signal,
  }).catch(() => {
    signal.throwIfAborted()
    throw new Error('Could not reach the photo processor. Check your connection and try again.')
  })
  if (!response.headers.get('content-type')?.includes(uploadStreamType)) {
    const result = await response.json().catch(() => undefined) as Decomposition | undefined
    if (response.ok && result?.svg) return result
    if (result?.error) throw new Error(result.error)
    if (response.status === 413) throw new Error('The photo is too large. Try a smaller image.')
    if (response.status === 504) throw new Error('The photo processor timed out. Try again or choose a preset.')
    if (response.status === 404 || response.ok) throw new Error('The photo processor is unavailable at this address.')
    throw new Error(`The photo processor returned HTTP ${response.status}. Try again or choose a preset.`)
  }
  if (!response.body) throw new Error('No response from the photo processor.')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  function readEvent(message: string) {
    if (!message.trim()) return
    let event: UploadEvent
    try {
      event = JSON.parse(message)
    } catch {
      throw new Error('The photo processor sent an incomplete response. Try again.')
    }
    if (event?.type === 'stage' && (event.stage === 'layering' || event.stage === 'surfaces')) onStage(event.stage)
    if (event?.type === 'error') throw new Error(event.error)
    if (event?.type === 'result' && event.result?.svg) return event.result
  }

  let fragments: string[] = []
  let result: Decomposition | undefined
  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        signal.throwIfAborted()
        throw new Error('The connection to the photo processor was interrupted. Try again.')
      })
      if (done) {
        const final = readEvent(fragments.join('')) ?? result
        if (final) return final
        break
      }
      const lines = value.split('\n')
      for (const [index, line] of lines.entries()) {
        fragments.push(line)
        if (index === lines.length - 1) continue
        const message = fragments.join('')
        fragments = []
        result = readEvent(message) ?? result
      }
    }
    throw new Error('The photo processor ended the job early.')
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export function useUploadJob() {
  const [job, setJob] = useState<UploadJob>()
  const [photos, setPhotos] = useState<UploadedPhoto[]>([])
  const active = useRef<{ request: AbortController; url: string } | undefined>(undefined)
  const savedUrls = useRef(new Set<string>())
  const nextId = useRef(1)

  function cancel() {
    const previous = active.current
    active.current = undefined
    if (previous) {
      previous.request.abort()
      URL.revokeObjectURL(previous.url)
    }
    setJob(undefined)
  }

  async function start(file: File) {
    cancel()
    const url = URL.createObjectURL(file)
    const request = new AbortController()
    const { signal } = request
    active.current = { request, url }
    const started = Date.now()
    let thumbnail: string | undefined
    setJob({ file, started, phase: 'uploading' })
    try {
      const photo = await loadImage(url).catch(() => undefined)
      signal.throwIfAborted()
      if (photo) {
        thumbnail = jobThumbnail(photo)
        setJob({ file, started, phase: 'uploading', thumbnail })
      }
      const body = await prepareUpload(file, photo)
      signal.throwIfAborted()
      const result = await requestDecomposition(body, signal, phase => {
        if (!signal.aborted) setJob({ file, started, phase, thumbnail })
      })
      signal.throwIfAborted()
      const still = photo ?? (result.preview ? await loadImage(result.preview) : undefined)
      if (!still) throw new Error('This browser could not show the photo. Try exporting it as JPEG.')
      thumbnail ??= jobThumbnail(still)
      const scene = await parseSvgLayers(result.svg!, still, undefined, readSurfaces(result.surfaces))
      signal.throwIfAborted()
      const saved = { id: `upload-${nextId.current++}`, title: file.name, scene }
      if (photo) savedUrls.current.add(url)
      setPhotos(previous => [...previous, saved])
      setJob({ file, started, thumbnail, phase: 'ready', photo: saved, ended: Date.now() })
    } catch (reason) {
      if (!signal.aborted) setJob({
        file, started, thumbnail, phase: 'error', ended: Date.now(),
        error: reason instanceof Error ? reason.message : 'Could not prepare this photo.',
      })
    } finally {
      if (active.current?.request === request) active.current = undefined
      if (!savedUrls.current.has(url)) URL.revokeObjectURL(url)
    }
  }

  useEffect(() => () => {
    active.current?.request.abort()
    if (active.current) URL.revokeObjectURL(active.current.url)
    for (const url of savedUrls.current) URL.revokeObjectURL(url)
  }, [])

  return { job, photos, start, cancel }
}
