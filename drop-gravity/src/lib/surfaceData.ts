export const surfaceKinds = ['shelf', 'counter', 'table', 'hood', 'ledge', 'floor', 'road'] as const

export interface WorldSurface {
  id: string
  label: string
  kind: typeof surfaceKinds[number]
  x1: number
  y1: number
  x2: number
  y2: number
}

export type SurfaceMode = 'all' | 'floor' | 'frame'

export const isGround = (surface: WorldSurface) => surface.kind === 'floor' || surface.kind === 'road'

export function readSurfaces(value: unknown): WorldSurface[] {
  if (!Array.isArray(value)) return []
  const ids = new Set<string>()
  const surfaces: WorldSurface[] = []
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
