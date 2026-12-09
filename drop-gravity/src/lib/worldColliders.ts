import Matter from 'matter-js'
import { isGround } from './surfaceData'
import type { SurfaceMode, WorldSurface } from './surfaceData'
import type { Scene, Sprite } from './svgLayerParser'

export const contactParts = (body: Matter.Body) => body.parts.length > 1 ? body.parts.slice(1) : body.parts

export function bodiesOverlap(a: Matter.Body, b: Matter.Body, minimumDepth = 0) {
  if (!Matter.Bounds.overlaps(a.bounds, b.bounds)) return false
  return contactParts(a).some(first => contactParts(b).some(second => {
    if (!Matter.Bounds.overlaps(first.bounds, second.bounds)) return false
    const collision = Matter.Collision.collides(first, second)
    return collision !== null && collision.depth > minimumDepth
  }))
}

interface Collider {
  surface: WorldSurface
  x1: number
  y1: number
  x2: number
  y2: number
  body: Matter.Body
}

function levelAt(collider: Pick<Collider, 'x1' | 'x2' | 'y1' | 'y2'>, x: number) {
  return collider.y1 + (collider.y2 - collider.y1) * (x - collider.x1) / (collider.x2 - collider.x1)
}

export function createWorldColliders(world: Matter.Composite, scene: Scene) {
  const { width, height, surfaces, sprites } = scene
  const scale = Math.min(width, height) / 800
  const ignored = new Map<Matter.Body, Set<Collider>>()
  const colliders: Collider[] = surfaces.map((surface, index) => {
    const segment = { x1: surface.x1 * width, x2: surface.x2 * width, y1: surface.y1 * height, y2: surface.y2 * height }
    const clearance = isGround(surface) ? 0 : fitSupportToProps(segment, sprites, scale)
    segment.y1 += clearance
    segment.y2 += clearance
    const dx = segment.x2 - segment.x1
    const dy = segment.y2 - segment.y1
    const length = Math.hypot(dx, dy)
    const thickness = Math.max(7, 12 * scale)
    const body = Matter.Bodies.rectangle(
      (segment.x1 + segment.x2) / 2 - dy / length * thickness / 2,
      (segment.y1 + segment.y2) / 2 + dx / length * thickness / 2,
      length, thickness, {
        angle: Math.atan2(dy, dx),
        isStatic: true,
        label: `Surface · ${surface.label}`,
        friction: isGround(surface) ? 0.76 : 0.26,
        restitution: isGround(surface) ? 0.18 : 0.26,
        collisionFilter: { category: 1 << (index + 1) },
      },
    )
    return { surface, ...segment, body }
  })
  let active: Collider[] = []

  function clearExemptions() {
    for (const [body, surfaces] of ignored) {
      for (const { body: platform } of surfaces) body.collisionFilter.mask! |= platform.collisionFilter.category!
    }
    ignored.clear()
  }

  function ignoreOverlaps(bodies: Matter.Body[]) {
    for (const body of bodies) {
      const existing = ignored.get(body) ?? new Set<Collider>()
      for (const collider of active) {
        if (!bodiesOverlap(body, collider.body)) continue
        // An item already in front of a plane (such as the torso over the hood)
        // must clear that plane before it can collide on a return pass.
        body.collisionFilter.mask! &= ~collider.body.collisionFilter.category!
        existing.add(collider)
      }
      if (existing.size) ignored.set(body, existing)
    }
  }

  function setMode(mode: SurfaceMode, overlappingBodies: Matter.Body[] = []) {
    clearExemptions()
    for (const { body } of active) Matter.Composite.remove(world, body)
    active = mode === 'all' ? colliders : mode === 'floor' ? colliders.filter(item => isGround(item.surface)) : []
    for (const { body } of active) Matter.Composite.add(world, body)
    ignoreOverlaps(overlappingBodies)
  }

  function updateExemptions() {
    for (const [body, surfaces] of ignored) {
      for (const collider of surfaces) {
        if (bodiesOverlap(body, collider.body)) continue
        body.collisionFilter.mask! |= collider.body.collisionFilter.category!
        surfaces.delete(collider)
      }
      if (surfaces.size === 0) ignored.delete(body)
    }
  }

  function standingOn(sprite: Sprite) {
    const bounds = sprite.solidBounds
    const x = sprite.x + bounds.x + bounds.width / 2
    const base = sprite.y + bounds.y + bounds.height
    return active.find(item => !isGround(item.surface) && x > item.x1 && x < item.x2
      && Math.abs(base - levelAt(item, x)) < 12 * scale)
  }

  function draw(context: CanvasRenderingContext2D) {
    context.save()
    context.strokeStyle = '#00E5A0'
    context.shadowColor = '#00E5A0'
    context.shadowBlur = 7 * scale
    context.lineWidth = Math.max(1.2, 1.8 * scale)
    context.font = `650 ${Math.max(10, 12 * scale)}px "JetBrains Mono Variable", monospace`
    for (const { surface, x1, y1, x2, y2 } of active) {
      context.setLineDash([7 * scale, 4 * scale])
      context.beginPath()
      context.moveTo(x1, y1)
      context.lineTo(x2, y2)
      context.stroke()
      context.setLineDash([])
      const label = `SURFACE · ${surface.label.toUpperCase()}`
      const length = context.measureText(label).width
      const x = Math.max(6, Math.min(x1 + 7, width - length - 18))
      const y = Math.max(19, Math.min(height - 12, y1 - 8 * scale))
      context.fillStyle = '#061814e8'
      context.fillRect(x - 4, y - 13 * scale, length + 8, 17 * scale)
      context.fillStyle = '#00E5A0'
      context.fillText(label, x, y)
    }
    context.restore()
  }

  setMode('all')
  return { setMode, ignoreOverlaps, updateExemptions, clearExemptions, standingOn, draw }
}

function fitSupportToProps(segment: Pick<Collider, 'x1' | 'x2' | 'y1' | 'y2'>, sprites: Sprite[], scale: number) {
  let clearance = 2 * scale
  for (const sprite of sprites) {
    const bounds = sprite.solidBounds
    const x = sprite.x + bounds.x + bounds.width / 2
    if (x < segment.x1 || x > segment.x2) continue
    const foot = sprite.y + bounds.y + bounds.height
    const depth = foot - levelAt(segment, x)
    if (depth >= -6 * scale && depth <= 9 * scale) clearance = Math.max(clearance, depth + 2 * scale)
  }
  return clearance
}
