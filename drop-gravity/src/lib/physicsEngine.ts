import Matter from 'matter-js'
import { createEffects, layerColor } from './physicsEffects'
import { bodiesOverlap, contactParts, createWorldColliders } from './worldColliders'
import type { SurfaceMode } from './surfaceData'
import type { Scene, Sprite } from './svgLayerParser'

const { Bodies, Body, Composite, Constraint, Engine, Events, Query, Vector, Sleeping } = Matter
const frameMs = 1000 / 60
const simulationStep = frameMs / 2

export const zeroGravity: Matter.Vector = { x: 0, y: 0 }
export type Mode = 'still' | 'gravity' | 'zero-g' | 'resetting'
export type Tool = 'slingshot' | 'cannon' | 'vortex'

interface Piece {
  sprite: Sprite
  body: Matter.Body
  home: Matter.Vector
  center: Matter.Vector
  index: number
  mass: number
  pinned: boolean
}

interface Shot {
  body: Matter.Body
  expires: number
  aimed: boolean
  trail: Matter.Vector[]
}

interface TrailPoint {
  position: Matter.Vector
  time: number
}

export function createPhysics(
  canvas: HTMLCanvasElement,
  scene: Scene,
  onMode: (mode: Mode) => void,
  onImpact: (strength: number, weight: number) => void,
) {
  const { width, height, sprites } = scene
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const engine = Engine.create({ enableSleeping: true, positionIterations: 8 })
  const scale = Math.min(width, height) / 800
  Object.assign(engine.gravity, zeroGravity)
  engine.gravity.scale = 0.00145 * scale
  const effects = createEffects(scale)
  const silhouettes = new Map<string, HTMLCanvasElement>()
  const edgeClearance = Math.min(width / 4, height / 4, Math.max(1.5, 2 * scale))
  const border = 3 * scale
  function touchingEdge(sprite: Sprite) {
    const { solidBounds } = sprite
    const x = sprite.x + solidBounds.x
    const y = sprite.y + solidBounds.y
    return {
      left: x < border, right: x + solidBounds.width > width - border,
      top: y < border, bottom: y + solidBounds.height > height - border,
    }
  }
  const pieces: Piece[] = sprites.map((sprite, index) => {
    const depth = sprite.depth ?? 0.5
    const relativeArea = sprite.area / (width * height)
    const options = {
      label: sprite.name,
      friction: 0.28,
      frictionAir: 0.012,
      restitution: Math.max(0.21, 0.64 - 0.34 * Math.sqrt(relativeArea) - 0.18 * depth),
    }
    const parts = sprite.parts.flatMap(rect => {
      const x = sprite.x + rect.x
      const y = sprite.y + rect.y
      const left = Math.max(x, edgeClearance)
      const right = Math.min(x + rect.width, width - edgeClearance)
      const top = Math.max(y, edgeClearance)
      const bottom = Math.min(y + rect.height, height - edgeClearance)
      if (right <= left || bottom <= top) return []
      return [Bodies.rectangle((left + right) / 2, (top + bottom) / 2, right - left, bottom - top, options)]
    })
    if (!parts.length) {
      // A tiny visible sliver can be entirely within the inset. Give it a small
      // inward contact without moving the original artwork.
      const bounds = sprite.solidBounds
      const x = Math.max(edgeClearance, Math.min(width - edgeClearance, sprite.x + bounds.x + bounds.width / 2))
      const y = Math.max(edgeClearance, Math.min(height - edgeClearance, sprite.y + bounds.y + bounds.height / 2))
      parts.push(Bodies.rectangle(x, y, edgeClearance, edgeClearance, options))
    }
    const body = parts.length === 1 ? parts[0] : Body.create({ ...options, parts })
    const home = { ...body.position }
    const center = { x: home.x - sprite.x, y: home.y - sprite.y }
    const mass = Math.max(0.2, relativeArea * 58 * (0.68 + 0.64 * depth))
    Body.setMass(body, mass)
    return { sprite, body, home, center, index, mass, pinned: false }
  })
  const pieceById = new Map(pieces.map(piece => [piece.body.id, piece]))
  const wall = { isStatic: true, friction: 0.4, restitution: 0.34 }
  const margin = 180
  const ceiling = sprites.some(sprite => touchingEdge(sprite).top) ? Math.min(18, 13 * scale) : 0
  Composite.add(engine.world, [
    Bodies.rectangle(width / 2, height + margin / 2, width + margin * 2, margin, wall),
    Bodies.rectangle(width / 2, -margin / 2 - ceiling, width + margin * 2, margin, wall),
    Bodies.rectangle(-margin / 2, (height - ceiling) / 2, margin, height + ceiling, wall),
    Bodies.rectangle(width + margin / 2, (height - ceiling) / 2, margin, height + ceiling, wall),
    ...pieces.map(piece => piece.body),
  ])

  const supports = createWorldColliders(engine.world, scene)
  const overlapGroups: Matter.Body[][] = []

  function groupInitialOverlaps() {
    supports.ignoreOverlaps(pieces.map(piece => piece.body))
    for (const piece of pieces) {
      const connected = overlapGroups.filter(group => group.some(body => bodiesOverlap(body, piece.body, 0.7)))
      if (!connected.length) {
        overlapGroups.push([piece.body])
        continue
      }
      const main = connected[0]
      main.push(piece.body)
      for (const other of connected.slice(1)) {
        main.push(...other)
        overlapGroups.splice(overlapGroups.indexOf(other), 1)
      }
    }
    for (const group of overlapGroups) {
      if (group.length < 2) continue
      const groupId = Body.nextGroup(true)
      for (const body of group) body.collisionFilter.group = groupId
    }
  }

  function restoreSeparatedGroups() {
    for (let i = overlapGroups.length - 1; i >= 0; i--) {
      const group = overlapGroups[i]
      if (group.some((a, index) => group.slice(index + 1).some(b => bodiesOverlap(a, b)))) continue
      for (const body of group) body.collisionFilter.group = 0
      overlapGroups.splice(i, 1)
    }
  }

  let mode: Mode = 'still'
  let surfaceMode: SurfaceMode = 'all'
  let tool: Tool = 'slingshot'
  let gravity = zeroGravity
  let xray = false
  let highlight: number | undefined
  let quakeUntil = 0
  let animation = 0
  let previous = 0
  let accumulator = 0
  let speed = 1
  let offset = { x: 0, y: 0 }
  const staged = new Map<Piece, number>()
  const parked = new Set<Piece>()
  const unparkAfterImpact = new Map<Piece, Matter.Vector>()
  const shots: Shot[] = []
  const trail: TrailPoint[] = []
  let fling: { body: Matter.Body; until: number } | undefined
  let well: { id: number; point: Matter.Vector; born: number } | undefined
  let resetState: { start: number; poses: { position: Matter.Vector; angle: number }[] } | undefined
  let grab: {
    id: number
    piece: Piece
    joint: Matter.Constraint
    point: Matter.Vector
    velocity: Matter.Vector
    time: number
  } | undefined

  function onCollision({ pairs }: Matter.IEventCollision<Matter.Engine>) {
    let strongest = 0
    let timbre = 0
    for (const { collision } of pairs) {
      const { parentA: bodyA, parentB: bodyB } = collision
      const velocity = Vector.sub(Body.getVelocity(bodyA), Body.getVelocity(bodyB))
      const closing = Math.abs(Vector.dot(velocity, collision.normal)) / scale
      if (closing < 3.5) continue
      const first = pieceById.get(bodyA.id)
      const second = pieceById.get(bodyB.id)
      const shot = shots.find(item => item.body === bodyA || item.body === bodyB)
      if (shot) shot.aimed = false
      if (first && parked.has(first) && !bodyB.isStatic) unparkAfterImpact.set(first, Vector.mult(Body.getVelocity(bodyB), shot ? 0.45 : 0.24))
      if (second && parked.has(second) && !bodyA.isStatic) unparkAfterImpact.set(second, Vector.mult(Body.getVelocity(bodyA), shot ? 0.45 : 0.24))
      const piece = first ?? second
      const cannon = Boolean(shot)
      const weight = cannon ? 1 : Math.min(1, (piece?.mass ?? 0.5) / 1.4)
      const strength = Math.min(1, (closing - 3) / 23 * (0.58 + weight * 0.58))
      const contact = collision.supports[0] ?? Vector.mult(Vector.add(bodyA.position, bodyB.position), 0.5)
      effects.impact({ x: Math.min(width - 2, Math.max(2, contact.x)), y: Math.min(height - 2, Math.max(2, contact.y)) }, strength, piece ? layerColor(piece.index) : '#FFE135')
      if (strength > strongest) {
        strongest = strength
        timbre = weight
      }
    }
    if (strongest > 0.06) onImpact(strongest, timbre)
  }
  Events.on(engine, 'collisionStart', onCollision)

  function changeMode(next: Mode) {
    if (mode === next) return
    mode = next
    canvas.dataset.mode = next
    onMode(next)
  }

  function wake() {
    for (const { body, pinned } of pieces) if (!pinned) Sleeping.set(body, false)
  }

  function gravityMode() {
    return Vector.magnitudeSquared(gravity) > 0.001 ? 'gravity' : 'zero-g'
  }

  function parkPieces() {
    for (const piece of pieces) {
      if (piece.pinned) continue
      parked.add(piece)
      Body.setStatic(piece.body, true)
    }
  }

  function unpark(piece: Piece) {
    if (!parked.delete(piece) || piece.pinned) return
    Body.setStatic(piece.body, false)
    Sleeping.set(piece.body, false)
  }

  function releaseParked() {
    for (const piece of parked) unpark(piece)
  }

  function setGravity(vector: Matter.Vector) {
    const changed = Vector.magnitudeSquared(Vector.sub(vector, gravity)) > 0.000001
    gravity = { ...vector }
    engine.gravity.x = vector.x
    engine.gravity.y = vector.y
    if (mode === 'gravity' || mode === 'zero-g') {
      changeMode(gravityMode())
      if (changed) {
        releaseParked()
        wake()
      }
    }
  }

  function activate() {
    if (mode !== 'still') return
    changeMode(gravityMode())
    groupInitialOverlaps()
    setGravity(gravity)
    accumulator = 0
    wake()
    previous = 0
    animation = requestAnimationFrame(tick)
  }

  function clearStagger() {
    for (const { body } of staged.keys()) Composite.add(engine.world, body)
    staged.clear()
  }

  function launch(piece: Piece, impulse: Matter.Vector, spin = 1) {
    Sleeping.set(piece.body, false)
    Body.setVelocity(piece.body, impulse)
    Body.setAngularVelocity(piece.body, (impulse.x < 0 ? -1 : 1) * (0.023 + Math.random() * 0.038) * spin)
  }

  function releaseFromHome(piece: Piece, impulse: Matter.Vector, spin = 1) {
    const { left, right, top, bottom } = touchingEdge(piece.sprite)
    if (!(left || right || top || bottom)) {
      launch(piece, impulse, spin)
      return
    }
    const inward = (velocity: number, near: boolean, far: boolean) => {
      if (near && far) return 0
      if (near) return Math.max(2 * scale, velocity)
      if (far) return Math.min(-2 * scale, velocity)
      return velocity
    }
    Sleeping.set(piece.body, false)
    Body.setVelocity(piece.body, { x: inward(impulse.x, left, right), y: inward(impulse.y, top, bottom) })
    const oppositeEdges = (left && right) || (top && bottom)
    Body.setAngularVelocity(piece.body, oppositeEdges ? 0 : Math.sign(impulse.x) * 0.011 * spin)
  }

  function releaseStaggered() {
    for (const [piece, time] of staged) {
      if (time > engine.timing.timestamp) continue
      staged.delete(piece)
      const { body, home, sprite } = piece
      const support = supports.standingOn(sprite)
      const towardsMiddle = home.x < width / 2 ? 1 : -1
      const grounded = sprite.y + sprite.solidBounds.y + sprite.solidBounds.height >= height - 3
      Composite.add(engine.world, body)
      const againstGravity = gravityMode() === 'gravity' ? Vector.neg(Vector.normalise(gravity)) : { x: 0, y: -1 }
      // A short lateral kick sends props sliding toward a real shelf end.
      const floorward = gravity.y > 0.45 && Math.abs(gravity.x) < 0.6
      if (support && floorward) {
        const direction = home.x < (support.x1 + support.x2) / 2 ? -1 : 1
        const flip = piece.index % 3 === 1 ? -1 : 1
        releaseFromHome(piece, {
          x: direction * flip * (18 + Math.random() * 5) * scale,
          y: -(5.5 + Math.random() * 3.5) * scale,
        })
      } else {
        releaseFromHome(piece, Vector.add(Vector.mult(againstGravity, (grounded ? 8.2 : 3.2 + Math.random() * 3.5) * scale), {
          x: towardsMiddle * (2.2 + Math.random() * 4.8) * scale,
          y: 0,
        }))
      }
    }
  }

  function drop() {
    if (mode !== 'still') return
    activate()
    const released = pieces.filter(piece => !piece.pinned)
    if (gravityMode() === 'zero-g') {
      for (const piece of released) {
        const towardsMiddle = piece.home.x < width / 2 ? 1 : -1
        releaseFromHome(piece, {
          x: towardsMiddle * (0.9 + Math.random() * 1.8) * scale,
          y: -(1.7 + Math.random() * 2) * scale,
        }, 0.25)
      }
      return
    }
    const order = released.sort((a, b) => a.home.x - b.home.x)
    order.forEach((piece, index) => {
      Composite.remove(engine.world, piece.body)
      staged.set(piece, engine.timing.timestamp + index / Math.max(1, order.length - 1) * 88)
    })
    releaseStaggered()
  }

  function earthquake() {
    if (mode === 'resetting') return
    if (mode === 'still') drop()
    releaseParked()
    wake()
    quakeUntil = engine.timing.timestamp + 900
  }

  function explode() {
    if (mode === 'resetting') return
    const throwPiece = mode === 'still' ? releaseFromHome : launch
    activate()
    clearStagger()
    releaseParked()
    for (const piece of pieces) {
      if (piece.pinned) continue
      const distance = Vector.sub(piece.body.position, { x: width / 2, y: height / 2 })
      const angle = Vector.magnitude(distance) < 1 ? piece.index * 2.4 : Math.atan2(distance.y, distance.x)
      throwPiece(piece, { x: Math.cos(angle) * 24 * scale, y: (Math.sin(angle) * 20 - 6) * scale })
    }
  }

  function setPinned(index: number, pinned: boolean) {
    const piece = pieces[index]
    if (!piece || piece.pinned === pinned || mode === 'resetting') return
    if (staged.delete(piece)) Composite.add(engine.world, piece.body)
    if (grab?.piece === piece) releaseGrab()
    parked.delete(piece)
    piece.pinned = pinned
    Body.setVelocity(piece.body, { x: 0, y: 0 })
    Body.setAngularVelocity(piece.body, 0)
    Body.setStatic(piece.body, pinned)
    if (!pinned) Sleeping.set(piece.body, false)
    if (mode === 'still') draw(performance.now())
  }

  function pop(index: number) {
    const piece = pieces[index]
    if (!piece || piece.pinned || mode === 'resetting') return
    const throwPiece = mode === 'still' || parked.has(piece) || staged.has(piece) ? releaseFromHome : launch
    if (mode === 'still') parkPieces()
    activate()
    unpark(piece)
    if (staged.delete(piece)) Composite.add(engine.world, piece.body)
    throwPiece(piece, { x: (piece.home.x < width / 2 ? 5 : -5) * scale, y: -13 * scale })
  }

  function releaseGrab(pointerId?: number, shouldFling = false) {
    if (!grab || (pointerId !== undefined && grab.id !== pointerId)) return
    const { id, joint, piece, velocity, time } = grab
    grab = undefined
    Composite.remove(engine.world, joint)
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    if (shouldFling && performance.now() - time < 120) {
      const magnitude = Vector.magnitude(velocity)
      const motion = magnitude > 45 * scale ? Vector.mult(Vector.normalise(velocity), 45 * scale) : velocity
      Body.setVelocity(piece.body, Vector.add(Vector.mult(piece.body.velocity, 0.45), motion))
      if (magnitude > 2 * scale) fling = { body: piece.body, until: performance.now() + 360 }
    }
  }

  function releaseWell(pointerId?: number, scatter = false) {
    if (!well || (pointerId !== undefined && well.id !== pointerId)) return
    const { id, point } = well
    well = undefined
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    if (!scatter) return
    for (const piece of pieces) {
      if (piece.pinned) continue
      const radial = Vector.normalise(Vector.sub(piece.body.position, point))
      const kick = Vector.mult(radial, 11 * scale)
      launch(piece, Vector.add(Vector.mult(piece.body.velocity, 0.65), kick))
    }
  }

  function fire(target: Matter.Vector) {
    if (mode === 'still') parkPieces()
    activate()
    clearStagger()
    const radius = 17 * scale
    const fromLeft = target.x > width * 0.32
    const origin = {
      x: fromLeft ? radius + 3 : width - radius - 3,
      y: Math.max(radius + 3, Math.min(height - radius - 3, target.y + height * 0.13)),
    }
    const body = Bodies.circle(origin.x, origin.y, radius, {
      label: 'Cannonball', restitution: 0.67, friction: 0.11, frictionAir: 0.004,
    })
    Body.setMass(body, 5.4)
    Composite.add(engine.world, body)
    Body.setVelocity(body, Vector.mult(Vector.normalise(Vector.sub(target, origin)), 46 * scale))
    shots.push({ body, expires: engine.timing.timestamp + 3000, aimed: true, trail: [{ ...origin }] })
    if (shots.length > 6) Composite.remove(engine.world, shots.shift()!.body)
    effects.impact(origin, 0.34, '#FFE135')
  }

  function reset() {
    if (mode === 'still' || mode === 'resetting') return
    releaseGrab()
    releaseWell()
    clearStagger()
    releaseParked()
    unparkAfterImpact.clear()
    offset = { x: 0, y: 0 }
    supports.clearExemptions()
    for (const group of overlapGroups) for (const body of group) body.collisionFilter.group = 0
    overlapGroups.length = 0
    for (const shot of shots) Composite.remove(engine.world, shot.body)
    shots.length = 0
    trail.length = 0
    fling = undefined
    quakeUntil = 0
    effects.clear()
    resetState = {
      start: performance.now(),
      poses: pieces.map(({ body }) => ({
        position: { ...body.position },
        angle: Math.atan2(Math.sin(body.angle), Math.cos(body.angle)),
      })),
    }
    changeMode('resetting')
  }

  function moveHome(now: number) {
    if (!resetState) return
    const { start, poses } = resetState
    let finished = true
    pieces.forEach(({ body, home }, index) => {
      const delay = index / Math.max(1, pieces.length - 1) * 135
      const progress = Math.max(0, Math.min(1, (now - start - delay) / 645))
      if (progress < 1) finished = false
      const spring = progress === 1 ? 1 : 1 - Math.exp(-6 * progress) * Math.cos(9 * progress)
      const { position, angle } = poses[index]
      const displacement = Vector.sub(home, position)
      const arc = Math.sin(Math.PI * progress) ** 2 * Math.min(Vector.magnitude(displacement) * 0.2, 92 * scale)
      const next = Vector.add(position, Vector.mult(displacement, spring))
      next.y -= arc
      Body.setPosition(body, progress === 1 ? home : next)
      Body.setAngle(body, angle * (1 - spring))
      Body.setVelocity(body, { x: 0, y: 0 })
      Body.setAngularVelocity(body, 0)
    })
    if (finished) {
      Engine.clear(engine)
      resetState = undefined
      changeMode('still')
    }
  }

  function drawSilhouette(piece: Piece) {
    const { sprite, body, center, index } = piece
    const color = piece.pinned ? '#00E5A0' : layerColor(index)
    const key = `${index}:${color}`
    const stroke = Math.max(2, Math.round(2.6 * scale))
    let mask = silhouettes.get(key)
    if (!mask) {
      mask = document.createElement('canvas')
      mask.width = sprite.canvas.width + stroke * 2
      mask.height = sprite.canvas.height + stroke * 2
      const brush = mask.getContext('2d')!
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4
        brush.drawImage(sprite.canvas, stroke + Math.round(Math.cos(angle) * stroke), stroke + Math.round(Math.sin(angle) * stroke))
      }
      brush.globalCompositeOperation = 'source-in'
      brush.fillStyle = color
      brush.fillRect(0, 0, mask.width, mask.height)
      brush.globalCompositeOperation = 'destination-out'
      brush.drawImage(sprite.canvas, stroke, stroke)
      silhouettes.set(key, mask)
    }
    context.save()
    context.translate(body.position.x, body.position.y)
    context.rotate(body.angle)
    context.shadowColor = color
    context.shadowBlur = 6 * scale
    context.drawImage(mask, -center.x - stroke, -center.y - stroke)
    context.restore()
  }

  function drawOutline(piece: Piece, label: boolean) {
    const { body, sprite, index, pinned } = piece
    const color = pinned ? '#00E5A0' : layerColor(index)
    context.save()
    context.strokeStyle = color
    context.fillStyle = color
    context.lineWidth = (highlight === index ? 3 : 1.65) * scale
    if (highlight === index) {
      context.shadowBlur = 12 * scale
      context.shadowColor = color
    }
    context.beginPath()
    for (const part of contactParts(body)) {
      part.vertices.forEach(({ x, y }, vertex) => vertex ? context.lineTo(x, y) : context.moveTo(x, y))
      context.closePath()
    }
    context.stroke()
    if (label) {
      context.font = `600 ${14 * scale}px "JetBrains Mono Variable", monospace`
      const name = sprite.name.replace(/^(layer|subject)[-_]/i, '').replace(/[-_]+/g, ' ').slice(0, 26)
      const text = pinned ? `${name} · PINNED` : name
      const x = Math.max(7, Math.min(body.bounds.min.x, width - context.measureText(text).width - 8))
      const y = Math.max(18, body.bounds.min.y - 7 * scale)
      context.fillStyle = '#09090bcc'
      context.fillRect(x - 3, y - 13 * scale, context.measureText(text).width + 7, 17 * scale)
      context.fillStyle = color
      context.fillText(text, x, y)
    }
    context.restore()
  }

  function drawTrail(points: Matter.Vector[], alpha = 0.7) {
    context.save()
    context.lineCap = 'round'
    context.shadowColor = '#FFE135'
    context.shadowBlur = 9 * scale
    for (let i = 1; i < points.length; i++) {
      const amount = i / points.length
      context.strokeStyle = `rgba(255,225,53,${alpha * amount ** 1.5})`
      context.lineWidth = (1 + 6 * amount) * scale
      context.beginPath()
      context.moveTo(points[i - 1].x, points[i - 1].y)
      context.lineTo(points[i].x, points[i].y)
      context.stroke()
    }
    context.restore()
  }

  function drawCannonball(shot: Shot) {
    drawTrail(shot.trail, 0.85)
    const { x, y } = shot.body.position
    const radius = shot.body.circleRadius ?? 17 * scale
    const metal = context.createRadialGradient(x - radius * 0.45, y - radius * 0.52, 1, x, y, radius)
    metal.addColorStop(0, '#fffbd2')
    metal.addColorStop(0.26, '#ffef8c')
    metal.addColorStop(0.6, '#FFE135')
    metal.addColorStop(0.88, '#9f6a05')
    metal.addColorStop(1, '#433013')
    context.save()
    context.shadowColor = '#ffdf45b3'
    context.shadowBlur = 12 * scale
    context.fillStyle = metal
    context.beginPath()
    context.arc(x, y, radius, 0, Math.PI * 2)
    context.fill()
    context.restore()
  }

  function drawWell(now: number) {
    if (!well) return
    const { x, y } = well.point
    const time = (now - well.born) / 450
    const radius = (25 + Math.sin(time * 2) * 2) * scale
    const aura = context.createRadialGradient(x, y, radius * 0.8, x, y, radius * 3.6)
    aura.addColorStop(0, '#00e5a092')
    aura.addColorStop(0.23, '#00e5a035')
    aura.addColorStop(1, '#00e5a000')
    context.save()
    context.fillStyle = aura
    context.fillRect(x - radius * 4, y - radius * 4, radius * 8, radius * 8)
    context.translate(x, y)
    context.rotate(time)
    context.fillStyle = '#09090B'
    context.beginPath()
    context.arc(0, 0, radius, 0, Math.PI * 2)
    context.fill()
    context.restore()
    context.save()
    context.translate(x, y)
    context.rotate(time)
    context.shadowColor = '#00E5A0'
    context.shadowBlur = 15 * scale
    for (let i = 0; i < 4; i++) {
      context.strokeStyle = i === 0 ? '#e3fff7' : `rgba(0,229,160,${0.75 - i * 0.13})`
      context.lineWidth = (2.2 - i * 0.4) * scale
      context.beginPath()
      context.ellipse(0, 0, radius * (1 + i * 0.6), radius * (1 + i * 0.43), i * 0.52, i * 2, i * 2 + 4.7)
      context.stroke()
    }
    context.restore()
  }

  function draw(now: number) {
    context.clearRect(0, 0, width, height)
    const stopped = mode === 'still'
    if (stopped) {
      context.drawImage(scene.photo, 0, 0, width, height)
      if (xray) {
        context.fillStyle = '#09090b66'
        context.fillRect(0, 0, width, height)
        for (const piece of pieces) drawOutline(piece, true)
        supports.draw(context)
      } else if (highlight !== undefined && pieces[highlight]) drawSilhouette(pieces[highlight])
      return
    }
    context.save()
    const step = engine.timing.timestamp
    const quake = Math.max(0, Math.min(1, (quakeUntil - step) / 320))
    offset = effects.offset(step)
    offset.x += Math.sin(step * 0.062) * 5 * scale * quake
    offset.y += Math.cos(step * 0.073) * 3 * scale * quake
    if (Math.abs(offset.x) + Math.abs(offset.y) > 0.1) {
      context.drawImage(scene.background, 0, 0)
      context.translate(offset.x, offset.y)
    }
    context.drawImage(scene.background, 0, 0)
    for (const piece of pieces) {
      const { body, sprite, center, home } = piece
      context.save()
      if (!stopped && !piece.pinned && !staged.has(piece) && !xray) {
        const lift = Math.min(1, (Vector.magnitude(Vector.sub(body.position, home)) / 105 + body.speed / 22) / scale)
        context.shadowColor = `rgba(20, 14, 10, ${lift * 0.25})`
        context.shadowBlur = (3 + 16 * lift) * scale
        context.shadowOffsetX = (1 + 5 * lift) * scale
        context.shadowOffsetY = (3 + 12 * lift) * scale
      }
      context.translate(body.position.x, body.position.y)
      context.rotate(body.angle)
      context.drawImage(sprite.canvas, -center.x, -center.y)
      context.restore()
    }
    if (xray) {
      context.fillStyle = '#09090b78'
      context.fillRect(0, 0, width, height)
      for (const piece of pieces) drawOutline(piece, true)
      supports.draw(context)
    } else if (highlight !== undefined && pieces[highlight]) {
      drawSilhouette(pieces[highlight])
    }
    for (const shot of shots) drawCannonball(shot)
    drawWell(now)
    effects.draw(context)

    while (trail.length && now - trail[0].time > 390) trail.shift()
    if (fling && now < fling.until) appendTrail(fling.body.position, now)
    if (trail.length) drawTrail(trail.map(point => point.position), Math.min(1, (390 - (now - trail.at(-1)!.time)) / 170))
    if (grab) {
      const anchor = Constraint.pointBWorld(grab.joint)
      context.save()
      context.strokeStyle = '#FFE135'
      context.fillStyle = '#FFE135'
      context.lineWidth = 2.7 * scale
      context.shadowColor = '#FFE135'
      context.shadowBlur = 7 * scale
      context.beginPath()
      context.moveTo(anchor.x, anchor.y)
      context.lineTo(grab.point.x, grab.point.y)
      context.stroke()
      const direction = Vector.normalise(grab.velocity)
      const tip = Vector.add(grab.point, Vector.mult(direction, Math.min(65 * scale, Vector.magnitude(grab.velocity) * 2.8)))
      if (Vector.magnitudeSquared(direction) > 0) {
        const head = Vector.sub(tip, Vector.mult(direction, 8 * scale))
        const side = Vector.mult(Vector.perp(direction), 4 * scale)
        context.beginPath()
        context.moveTo(grab.point.x, grab.point.y)
        context.lineTo(tip.x, tip.y)
        context.stroke()
        context.beginPath()
        context.moveTo(tip.x, tip.y)
        context.lineTo(head.x + side.x, head.y + side.y)
        context.lineTo(head.x - side.x, head.y - side.y)
        context.fill()
      }
      context.restore()
    }
    context.restore()
  }

  function applyWell() {
    if (!well) return
    for (const piece of pieces) {
      if (piece.pinned) continue
      const center = Vector.sub(well.point, piece.body.position)
      const distance = Vector.magnitude(center)
      const radial = Vector.normalise(center)
      const tangent = Vector.perp(radial)
      const pull = Math.min(0.009, (distance / Math.max(width, height)) * 0.021) - Math.max(0, 1 - distance / (76 * scale)) * 0.011
      const force = Vector.add(Vector.mult(radial, pull), Vector.mult(tangent, 0.0034))
      Body.applyForce(piece.body, piece.body.position, Vector.mult(force, piece.body.mass * scale))
    }
  }

  function tick(now: number) {
    const elapsed = previous ? now - previous : frameMs
    previous = now
    if (mode === 'resetting') moveHome(now)
    if (mode === 'gravity' || mode === 'zero-g') {
      accumulator += Math.min(elapsed, 50) * speed
      while (accumulator >= simulationStep) {
        const step = engine.timing.timestamp
        const fullFrame = Math.round(step / simulationStep) % 2 === 0
        if (fullFrame) effects.step()
        supports.updateExemptions()
        restoreSeparatedGroups()
        releaseStaggered()
        applyWell()
        if (step < quakeUntil) {
          for (const { body, pinned } of pieces) {
            if (pinned) continue
            Body.applyForce(body, body.position, {
              x: Math.sin(step * 0.027) * body.mass * 0.003,
              y: -Math.abs(Math.cos(step * 0.018)) * body.mass * 0.0024,
            })
          }
        }
        for (const shot of shots) {
          if (shot.aimed) Body.applyForce(shot.body, shot.body.position, Vector.mult(gravity, -engine.gravity.scale * shot.body.mass))
        }
        Engine.update(engine, simulationStep)
        for (const [piece, impulse] of unparkAfterImpact) {
          unpark(piece)
          launch(piece, impulse)
        }
        unparkAfterImpact.clear()
        for (let i = shots.length - 1; i >= 0; i--) {
          const shot = shots[i]
          if (step > shot.expires) {
            Composite.remove(engine.world, shot.body)
            shots.splice(i, 1)
          } else if (fullFrame) {
            shot.trail.push({ ...shot.body.position })
            if (shot.trail.length > 9) shot.trail.shift()
          }
        }
        accumulator -= simulationStep
      }
    }
    draw(now)
    animation = mode === 'still' ? 0 : requestAnimationFrame(tick)
  }

  function pointer(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    return {
      x: Math.min(width - 1, Math.max(1, (event.clientX - rect.left) * width / rect.width - offset.x)),
      y: Math.min(height - 1, Math.max(1, (event.clientY - rect.top) * height / rect.height - offset.y)),
    }
  }

  function onDown(event: PointerEvent) {
    if (grab || well || mode === 'resetting' || event.button !== 0) return
    const point = pointer(event)
    if (tool === 'cannon') {
      fire(point)
      return
    }
    if (tool === 'vortex') {
      activate()
      clearStagger()
      releaseParked()
      wake()
      well = { id: event.pointerId, point, born: performance.now() }
      canvas.setPointerCapture(event.pointerId)
      return
    }
    const hit = Query.point(pieces.filter(piece => !piece.pinned).map(piece => piece.body), point).at(-1)
    const piece = hit && pieceById.get(hit.id)
    if (!piece) return
    if (mode === 'still') parkPieces()
    activate()
    unpark(piece)
    if (staged.delete(piece)) Composite.add(engine.world, piece.body)
    fling = undefined
    trail.length = 0
    appendTrail(point, performance.now())
    Sleeping.set(piece.body, false)
    const joint = Constraint.create({
      pointA: point, bodyB: piece.body, pointB: Vector.sub(point, piece.body.position),
      stiffness: 0.15, damping: 0.14, length: 0,
    })
    grab = { id: event.pointerId, piece, joint, point, velocity: { x: 0, y: 0 }, time: performance.now() }
    Composite.add(engine.world, joint)
    canvas.setPointerCapture(event.pointerId)
  }

  function appendTrail(position: Matter.Vector, time: number) {
    if (trail.length && Vector.magnitudeSquared(Vector.sub(position, trail.at(-1)!.position)) < 16) return
    trail.push({ position: { ...position }, time })
    if (trail.length > 18) trail.shift()
  }

  function onMove(event: PointerEvent) {
    if (well?.id === event.pointerId) well.point = pointer(event)
    if (!grab || grab.id !== event.pointerId) return
    const point = pointer(event)
    const now = performance.now()
    appendTrail(point, now)
    const movement = Vector.mult(Vector.sub(point, grab.point), frameMs / Math.max(8, now - grab.time))
    grab.velocity = Vector.add(Vector.mult(grab.velocity, 0.35), Vector.mult(movement, 0.65))
    grab.joint.pointA = point
    grab.point = point
    grab.time = now
  }

  function onUp(event: PointerEvent) {
    releaseGrab(event.pointerId, true)
    releaseWell(event.pointerId, true)
  }

  function onCancel(event: PointerEvent) {
    releaseGrab(event.pointerId)
    releaseWell(event.pointerId)
  }

  canvas.dataset.mode = mode
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onCancel)
  canvas.addEventListener('lostpointercapture', onCancel)
  draw(performance.now())

  return {
    drop, earthquake, explode, reset, setGravity, setPinned, pop,
    setSurfaceMode(value: SurfaceMode) {
      if (surfaceMode === value) return
      surfaceMode = value
      supports.setMode(value, mode === 'still' || mode === 'resetting' ? []
        : [...pieces.map(piece => piece.body), ...shots.map(shot => shot.body)])
      wake()
      if (mode === 'still') draw(performance.now())
    },
    setTool(value: Tool) {
      if (tool === value) return
      releaseGrab()
      releaseWell()
      tool = value
    },
    highlight(index?: number) {
      highlight = index
      if (mode === 'still') draw(performance.now())
    },
    slowMotion(value: boolean) { speed = value ? 0.35 : 1 },
    xray(value: boolean) {
      xray = value
      draw(performance.now())
    },
    destroy() {
      releaseGrab()
      releaseWell()
      cancelAnimationFrame(animation)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
      canvas.removeEventListener('lostpointercapture', onCancel)
      Events.off(engine, 'collisionStart', onCollision)
      Composite.clear(engine.world, false)
      Engine.clear(engine)
    },
  }
}
