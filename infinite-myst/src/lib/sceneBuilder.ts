import * as THREE from 'three'
import { extractLayers, loadImage, readPixels, sample, type Cutout, type PicturePoint, type RoomAssets } from './assets'

export type DebugView = 'scene' | 'depth' | 'normals'
export interface PortalHit extends PicturePoint {
  position: THREE.Vector3
}

type Plane = THREE.Mesh<THREE.PlaneGeometry, THREE.Material>
type Settings = {
  separation: number
  autoPeek: boolean
  debug: DebugView
  portal: PortalHit | null
  entering: boolean
}

const fov = 42
const halfHeightAtUnit = Math.tan(THREE.MathUtils.degToRad(fov / 2))
const backDistance = 8
const relief = 0.44
const cutawayYaw = THREE.MathUtils.degToRad(39)
const cutawayPitch = THREE.MathUtils.degToRad(14)
const diveDuration = 900
const degrees = THREE.MathUtils.radToDeg

function texture(image: HTMLImageElement | HTMLCanvasElement, color = false) {
  const map = new THREE.Texture(image)
  map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  map.needsUpdate = true
  return map
}

function depthAt(depth: ReturnType<typeof readPixels>, x: number, y: number) {
  return sample(depth, x, y, 0)
}

function medianDepth(cutout: Cutout, depth: ReturnType<typeof readPixels>, width: number, height: number) {
  const histogram = new Uint32Array(256)
  const stride = Math.max(1, Math.floor(Math.sqrt(cutout.width * cutout.height / 28_000)))
  let count = 0
  for (let y = 0; y < cutout.height; y += stride) {
    for (let x = 0; x < cutout.width; x += stride) {
      if (cutout.data[(y * cutout.width + x) * 4 + 3] < 128) continue
      const value = depthAt(depth, (x + cutout.x + 0.5) / width, (y + cutout.y + 0.5) / height)
      histogram[Math.round(value * 255)]++
      count++
    }
  }
  if (!count) return 0.5
  let tally = 0
  for (let i = 0; i < histogram.length; i++) {
    tally += histogram[i]
    if (tally >= count / 2) return i / 255
  }
  return 0.5
}

function scenePoint(x: number, y: number, distance: number, aspect: number) {
  const halfHeight = distance * halfHeightAtUnit
  return new THREE.Vector3((2 * x - 1) * halfHeight * aspect, (1 - 2 * y) * halfHeight, -distance)
}

function reliefTextures(
  depthImage: HTMLImageElement,
  normalImage: HTMLImageElement,
  cutouts: Cutout[],
  width: number,
  height: number,
) {
  // Remove depth and normal imprints from areas reconstructed by the inpainting pass.
  const mask = document.createElement('canvas')
  mask.width = width
  mask.height = height
  const maskContext = mask.getContext('2d')!
  for (const cutout of cutouts) maskContext.drawImage(cutout.canvas, cutout.x, cutout.y)

  const gridScale = 192 / Math.max(width, height)
  const columns = Math.max(16, Math.round(width * gridScale))
  const rows = Math.max(16, Math.round(height * gridScale))
  const coverage = readPixels(mask, columns, rows)
  const depth = readPixels(depthImage, columns, rows)
  const normal = readPixels(normalImage, columns, rows)
  const distance = new Uint16Array(columns * rows).fill(65535)
  const nearest = new Int32Array(columns * rows)
  const neighbors = [-1, 1, -columns, columns]
  const queue = new Int32Array(columns * rows)
  let head = 0
  let tail = 0
  for (let i = 0; i < distance.length; i++) {
    if (coverage.data[4 * i + 3] > 80) continue
    distance[i] = 0
    nearest[i] = i
    queue[tail++] = i
  }
  while (head < tail) {
    const i = queue[head++]
    for (const step of neighbors) {
      const next = i + step
      if (next < 0 || next >= distance.length || distance[next] !== 65535) continue
      if ((step === -1 && i % columns === 0) || (step === 1 && i % columns === columns - 1)) continue
      distance[next] = distance[i] + 1
      nearest[next] = nearest[i]
      queue[tail++] = next
    }
  }
  const heightBytes = new Uint8Array(columns * rows)
  for (let i = 0; i < heightBytes.length; i++) heightBytes[i] = depth.data[4 * (tail ? nearest[i] : i)]
  const mapPixels = new ImageData(columns, rows)
  const normalPixels = new ImageData(columns, rows)
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      const i = y * columns + x
      let sum = 0
      for (let dy = -2; dy <= 2; dy++) {
        const row = THREE.MathUtils.clamp(y + dy, 0, rows - 1)
        for (let dx = -2; dx <= 2; dx++) {
          sum += heightBytes[row * columns + THREE.MathUtils.clamp(x + dx, 0, columns - 1)]
        }
      }
      const shade = Math.round(sum / 25)
      mapPixels.data.set([shade, shade, shade, 255], 4 * i)
      const blend = Math.min(1, distance[i] / 4)
      normalPixels.data.set([
        THREE.MathUtils.lerp(normal.data[4 * i], 128, blend),
        THREE.MathUtils.lerp(normal.data[4 * i + 1], 128, blend),
        THREE.MathUtils.lerp(normal.data[4 * i + 2], 255, blend),
        255,
      ], 4 * i)
    }
  }
  depth.canvas.getContext('2d')!.putImageData(mapPixels, 0, 0)
  normal.canvas.getContext('2d')!.putImageData(normalPixels, 0, 0)
  return { depth: depth.canvas, normal: normal.canvas, heights: mapPixels.data, columns, rows }
}

export async function buildScene(assets: RoomAssets) {
  const [image, depthImage, normalImage] = await Promise.all(
    [assets.image, assets.depth, assets.normals].map(loadImage),
  )
  const aspect = image.naturalWidth / image.naturalHeight
  const rasterScale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * rasterScale))
  const height = Math.max(1, Math.round(image.naturalHeight * rasterScale))
  const layers = assets.svg
    ? await extractLayers(assets.svg, width, height)
    : { background: image, cutouts: [] }
  const depthScale = 320 / Math.max(width, height)
  const depthPixels = readPixels(depthImage, Math.max(1, Math.round(width * depthScale)), Math.max(1, Math.round(height * depthScale)))
  const maps = reliefTextures(depthImage, normalImage, layers.cutouts, width, height)
  const textures = [
    texture(layers.background, true), texture(maps.depth), texture(maps.normal),
    texture(depthImage, true), texture(normalImage, true),
  ]
  const [color, displacement, normal, depthDebug, normalDebug] = textures
  const scene = new THREE.Scene()

  const backgroundGeometry = new THREE.PlaneGeometry(1, 1, maps.columns - 1, maps.rows - 1)
  const colliderGeometry = backgroundGeometry.clone()
  const position = backgroundGeometry.attributes.position
  const collider = colliderGeometry.attributes.position
  for (let y = 0; y < maps.rows; y++) {
    for (let x = 0; x < maps.columns; x++) {
      const i = y * maps.columns + x
      const displacementZ = relief * maps.heights[4 * i] / 255
      const point = scenePoint(x / (maps.columns - 1), y / (maps.rows - 1), backDistance - displacementZ, aspect)
      position.setXYZ(i, point.x, point.y, -backDistance)
      collider.setXYZ(i, point.x, point.y, point.z)
    }
  }
  // Texel-center UVs make the CPU relief collider agree with vertex displacement.
  // Keep artwork UVs untouched, using a dedicated UV channel for the displacement.
  const displacementUV = backgroundGeometry.attributes.uv.clone()
  for (let y = 0; y < maps.rows; y++) {
    for (let x = 0; x < maps.columns; x++) {
      displacementUV.setXY(y * maps.columns + x, (x + 0.5) / maps.columns, 1 - (y + 0.5) / maps.rows)
    }
  }
  backgroundGeometry.setAttribute('uv1', displacementUV)
  displacement.channel = 1
  displacement.generateMipmaps = false
  displacement.minFilter = THREE.LinearFilter
  const backgroundMaterial = new THREE.MeshStandardMaterial({
    map: color, displacementMap: displacement, displacementScale: relief,
    normalMap: normal, normalMapType: THREE.ObjectSpaceNormalMap, roughness: 0.64,
    side: THREE.DoubleSide, transparent: true,
  })
  const background = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(backgroundGeometry, backgroundMaterial)
  scene.add(background)
  const backgroundCollider = new THREE.Mesh(colliderGeometry, backgroundMaterial)
  const depthMaterial = new THREE.MeshBasicMaterial({ map: depthDebug })
  const normalMaterial = new THREE.MeshBasicMaterial({ map: normalDebug })

  const deckHeight = -backDistance * halfHeightAtUnit - 0.33
  const deckWidth = backDistance * halfHeightAtUnit * aspect + 0.28
  const deckBack = -backDistance - 0.2
  const deckFront = -3.45
  const gridPoints: THREE.Vector3[] = []
  for (let index = 0; index <= 8; index++) {
    const x = THREE.MathUtils.lerp(-deckWidth, deckWidth, index / 8)
    const z = THREE.MathUtils.lerp(deckBack, deckFront, index / 8)
    gridPoints.push(new THREE.Vector3(x, deckHeight, deckBack), new THREE.Vector3(x, deckHeight, deckFront))
    gridPoints.push(new THREE.Vector3(-deckWidth, deckHeight, z), new THREE.Vector3(deckWidth, deckHeight, z))
  }
  const deck = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(gridPoints),
    new THREE.LineBasicMaterial({ color: '#FFE135', transparent: true, depthWrite: false }),
  )
  const guidePosition = new THREE.BufferAttribute(new Float32Array(layers.cutouts.length * 4 * 3), 3)
  guidePosition.setUsage(THREE.DynamicDrawUsage)
  const guides = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', guidePosition),
    new THREE.LineBasicMaterial({ color: '#FFE135', transparent: true, depthWrite: false }),
  )
  guides.frustumCulled = false
  scene.add(deck, guides)

  const cards = layers.cutouts.map((cutout, index) => {
    const map = texture(cutout.canvas, true)
    const normalCanvas = document.createElement('canvas')
    normalCanvas.width = cutout.width
    normalCanvas.height = cutout.height
    const sx = normalImage.naturalWidth / width
    const sy = normalImage.naturalHeight / height
    normalCanvas.getContext('2d')!.drawImage(normalImage,
      cutout.x * sx, cutout.y * sy, cutout.width * sx, cutout.height * sy,
      0, 0, cutout.width, cutout.height)
    const cutoutNormals = texture(normalCanvas)
    textures.push(map, cutoutNormals)
    const material = new THREE.MeshStandardMaterial({
      map, normalMap: cutoutNormals, normalMapType: THREE.ObjectSpaceNormalMap, roughness: 0.64,
      emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.12,
      transparent: true, depthWrite: false, alphaTest: 0.024, side: THREE.DoubleSide,
    })
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    plane.renderOrder = index + 1
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.5, -0.5, 0.001), new THREE.Vector3(0.5, -0.5, 0.001),
        new THREE.Vector3(0.5, 0.5, 0.001), new THREE.Vector3(-0.5, 0.5, 0.001),
      ]),
      new THREE.LineBasicMaterial({ color: '#FFE135', transparent: true, depthWrite: false }),
    )
    line.renderOrder = 30 + index
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: '#F5F4EF', transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    )
    glass.position.z = -0.008
    glass.renderOrder = index + 0.8
    plane.add(line, glass)
    scene.add(plane)
    const distance = THREE.MathUtils.lerp(7.43, 6.48, medianDepth(cutout, depthPixels, width, height))
    const center = scenePoint((cutout.x + cutout.width / 2) / width, (cutout.y + cutout.height / 2) / height, distance, aspect)
    plane.scale.set(2 * distance * halfHeightAtUnit * aspect * cutout.width / width,
      2 * distance * halfHeightAtUnit * cutout.height / height, 1)
    return { plane, line, glass, center, cutout }
  })

  scene.add(new THREE.AmbientLight(0xfff3e9, 1.68))
  const light = new THREE.DirectionalLight(0xffe0ba, 1.34)
  light.position.set(-0.8, 1.6, 2.8)
  scene.add(light)

  const ring = new THREE.Group()
  const core = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.008, 12, 64),
    new THREE.MeshBasicMaterial({ color: '#FFE135', depthWrite: false }))
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.023, 8, 64),
    new THREE.MeshBasicMaterial({ color: '#FFE135', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }))
  ring.add(core, halo)
  core.renderOrder = halo.renderOrder = 100
  scene.add(ring)

  const labelAnchors = [
    { name: 'BACKGROUND', point: new THREE.Vector3(backDistance * halfHeightAtUnit * aspect, backDistance * halfHeightAtUnit, -backDistance) },
    ...cards.map(({ cutout }) => ({ name: cutout.name.replace(/[^a-z0-9]+/gi, '-').toUpperCase(), point: new THREE.Vector3() })),
  ]

  function update(settings: Settings, separation: number, time: number, fromBehind = false) {
    background.geometry = settings.debug === 'scene' ? backgroundGeometry : colliderGeometry
    background.material = settings.debug === 'depth' ? depthMaterial
      : settings.debug === 'normals' ? normalMaterial : backgroundMaterial
    backgroundMaterial.opacity = fromBehind ? 0.29 : 1
    backgroundMaterial.depthWrite = !fromBehind
    const showCutaway = settings.debug === 'scene' && separation > 0.015
    deck.visible = showCutaway
    deck.material.opacity = separation * 0.16
    guides.visible = showCutaway
    guides.material.opacity = separation * 0.37
    cards.forEach(({ plane, line, glass, center }, index) => {
      const spread = (index + 1) / cards.length
      plane.position.copy(center)
      plane.position.z += separation * (0.45 + 3.15 * spread)
      plane.position.x += separation * (spread - 0.5) * 0.65
      plane.visible = settings.debug === 'scene'
      line.visible = glass.visible = showCutaway
      line.material.opacity = separation * 0.7
      glass.material.opacity = separation * 0.075
      if (showCutaway) {
        const x = plane.position.x + plane.scale.x / 2
        const y = plane.position.y - plane.scale.y / 2
        const z = plane.position.z
        labelAnchors[index + 1].point.set(x, plane.position.y + plane.scale.y / 2, z)
        guidePosition.setXYZ(index * 4, x, y, z)
        guidePosition.setXYZ(index * 4 + 1, x, deckHeight, z)
        guidePosition.setXYZ(index * 4 + 2, x, deckHeight, z)
        guidePosition.setXYZ(index * 4 + 3, x, deckHeight, deckBack)
      }
    })
    if (showCutaway) guidePosition.needsUpdate = true
    ring.visible = settings.portal !== null
    if (settings.portal) {
      ring.position.copy(settings.portal.position)
      ring.position.z += 0.035
      ring.scale.setScalar(1 + 0.1 * Math.sin(time * 0.005))
    }
  }

  const ray = new THREE.Raycaster()
  const screen = new THREE.Vector2()
  const cardLookup = new Map<THREE.Object3D, Cutout>(cards.map(({ plane, cutout }) => [plane, cutout]))
  function pick(camera: THREE.PerspectiveCamera, x: number, y: number, debug: DebugView): PortalHit | null {
    screen.set(x * 2 - 1, 1 - y * 2)
    ray.setFromCamera(screen, camera)
    const hits = ray.intersectObjects(
      debug === 'scene' ? [...cards.map(({ plane }) => plane), backgroundCollider] : [backgroundCollider],
      false,
    )
    const foreground: { plane: Plane; hit: PortalHit }[] = []
    let backgroundHit: PortalHit | null = null
    for (const hit of hits) {
      if (!hit.uv) continue
      const u = THREE.MathUtils.clamp(hit.uv.x, 0, 1)
      const v = THREE.MathUtils.clamp(1 - hit.uv.y, 0, 1)
      const cutout = cardLookup.get(hit.object)
      if (!cutout) {
        backgroundHit = { x: u, y: v, position: hit.point }
      } else if (sample(cutout, u, v, 3) > 0.35) {
        foreground.push({
          plane: hit.object as Plane,
          hit: { x: (cutout.x + u * cutout.width) / width, y: (cutout.y + v * cutout.height) / height, position: hit.point },
        })
      }
    }
    foreground.sort((a, b) => b.plane.renderOrder - a.plane.renderOrder)
    return foreground[0]?.hit ?? backgroundHit
  }

  function dispose() {
    scene.traverse(object => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose()
        object.material.dispose()
      }
    })
    backgroundGeometry.dispose()
    backgroundMaterial.dispose()
    colliderGeometry.dispose()
    depthMaterial.dispose()
    normalMaterial.dispose()
    textures.forEach(map => map.dispose())
  }
  return { scene, aspect, light, update, pick, dispose, labelAnchors, layerCount: cards.length }
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  return renderer
}

interface StageElements {
  hotspot?: PicturePoint
  marker: HTMLElement | null
  labels: HTMLElement
  iris: HTMLElement
  telemetry: HTMLElement
}

function mountLayerLabels(container: HTMLElement, anchors: { name: string; point: THREE.Vector3 }[]) {
  const projected = new THREE.Vector3()
  const labels = anchors.map(({ name, point }, index) => {
    const item = document.createElement('div')
    const leader = document.createElement('i')
    const caption = document.createElement('span')
    item.className = 'depth-callout'
    caption.textContent = `L${index} · ${name}`
    item.append(leader, caption)
    container.append(item)
    return { item, leader, caption, point, x: 0, y: 0 }
  })

  return (camera: THREE.PerspectiveCamera, width: number, height: number, visible: boolean) => {
    container.hidden = !visible
    if (!visible) return
    const rails: [typeof labels, typeof labels] = [[], []]
    for (const label of labels) {
      projected.copy(label.point).project(camera)
      label.item.hidden = projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1
      if (label.item.hidden) continue
      label.x = (projected.x + 1) * width / 2
      label.y = (1 - projected.y) * height / 2
      rails[Number(label.x >= width / 2)].push(label)
    }
    const bounds = { top: 58, bottom: height - 38 }
    rails.forEach((rail, side) => {
      rail.sort((a, b) => a.y - b.y)
      const interval = Math.min(28, (bounds.bottom - bounds.top) / Math.max(1, rail.length))
      let previous = bounds.top - interval
      rail.forEach((label, index) => {
        const { caption, leader, x, y } = label
        const top = Math.min(bounds.bottom - (rail.length - 1 - index) * interval, Math.max(y - 12, previous + interval))
        previous = top
        const labelWidth = Math.min(caption.offsetWidth, width * 0.37)
        const left = side ? width - labelWidth - 24 : 24
        const endX = side ? left : left + labelWidth
        const endY = top + 11
        caption.style.transform = `translate(${left}px,${top}px)`
        leader.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(endY - y, endX - x)}rad)`
        leader.style.width = `${Math.hypot(endX - x, endY - y)}px`
      })
    })
  }
}

export function mountScene(
  renderer: ReturnType<typeof createRenderer>,
  room: Awaited<ReturnType<typeof buildScene>>,
  elements: StageElements,
  settings: () => Settings,
) {
  const canvas = renderer.domElement
  const stage = canvas.parentElement!
  const { marker, iris, telemetry } = elements
  const labelLayers = mountLayerLabels(elements.labels, room.labelAnchors)
  const camera = new THREE.PerspectiveCamera(fov, room.aspect, 0.08, Math.max(70, 22 / room.aspect))
  camera.updateMatrixWorld()
  room.update({ separation: 0, autoPeek: false, debug: 'scene', portal: null, entering: false }, 0, 0)
  room.scene.updateMatrixWorld(true)
  const anchor = elements.hotspot && room.pick(camera, elements.hotspot.x, elements.hotspot.y, 'scene')
  const orbitRadius = Math.max(12.6 + Math.max(0, room.aspect - 1.5) * 2, 9.8 / room.aspect)
  const pointer = new THREE.Vector2()
  const manualPeek = new THREE.Vector2()
  const lightAim = new THREE.Vector3()
  const keys = new Set<string>()
  let width = 1
  let height = 1
  let contain = 1
  function resize() {
    width = Math.max(canvas.clientWidth, 1)
    height = Math.max(canvas.clientHeight, 1)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    const marginX = Math.min(52, width * 0.075)
    const marginY = Math.min(55, height * 0.105)
    contain = Math.min((width - 2 * marginX) / (height * room.aspect), (height - 2 * marginY) / height)
    stage.style.setProperty('--fit-width', `${height * contain * room.aspect}px`)
    stage.style.setProperty('--fit-height', `${height * contain}px`)
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  let separation = 0
  let lastTime = 0
  let strafe = 0
  let forward = 0
  let warpStart = 0
  let warpZoom = 1
  let lastInput = -Infinity
  let idleWeight = 0
  let idlePhase = 0
  let targetYaw = 0
  let targetPitch = cutawayPitch
  let dragYaw = 0
  let dragPitch = cutawayPitch
  let nextReadout = 0
  const aim = new THREE.Vector3()
  const warpOrigin = new THREE.Vector3()
  const warpAim = new THREE.Vector3()
  const projected = new THREE.Vector3()
  const fovReadout = telemetry.querySelector('[data-fov]')!
  const yawReadout = telemetry.querySelector('[data-yaw]')!
  const pitchReadout = telemetry.querySelector('[data-pitch]')!
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const ease = (value: number) => THREE.MathUtils.smoothstep(value, 0, 1)
  function clearIris() {
    iris.style.removeProperty('--warp-shade')
    iris.style.removeProperty('--warp-flash')
    delete iris.dataset.phase
  }

  renderer.setAnimationLoop(time => {
    const dt = Math.min(0.05, (time - lastTime) / 1000) || 0.016
    lastTime = time
    const state = settings()
    const damp = 1 - Math.exp(-dt * 8)
    const cutaway = state.debug === 'scene' ? state.separation : 0
    separation = motion.matches ? cutaway : THREE.MathUtils.lerp(separation, cutaway, 1 - Math.exp(-dt * 7))
    if (Math.abs(separation - cutaway) < 0.001) separation = cutaway
    if (cutaway <= 0.2 && targetYaw !== 0) {
      dragYaw = THREE.MathUtils.euclideanModulo(dragYaw + Math.PI, 2 * Math.PI) - Math.PI
      targetYaw = 0
    }
    if (cutaway <= 0.2) targetPitch = cutawayPitch
    if (separation === 0) {
      dragYaw = targetYaw = 0
      dragPitch = targetPitch = cutawayPitch
    }
    dragYaw = THREE.MathUtils.lerp(dragYaw, targetYaw, motion.matches ? 1 : damp)
    dragPitch = THREE.MathUtils.lerp(dragPitch, targetPitch, motion.matches ? 1 : damp)
    const idle = state.autoPeek && !motion.matches && keys.size === 0 && time - lastInput > 1750 &&
      state.debug === 'scene' && !state.portal && !state.entering && separation < 0.015
    idleWeight = THREE.MathUtils.lerp(idleWeight, Number(idle), 1 - Math.exp(-dt * 3.8))
    if (!idle && idleWeight < 0.001) idleWeight = 0
    idlePhase += dt * idleWeight
    manualPeek.lerp(pointer, damp)
    strafe = THREE.MathUtils.clamp(strafe + dt * 0.85 *
      (Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft'))), -0.4, 0.4)
    forward = THREE.MathUtils.clamp(forward + dt * 0.85 *
      (Number(keys.has('w') || keys.has('arrowup')) - Number(keys.has('s') || keys.has('arrowdown'))), 0, 0.55)

    const diving = state.entering && state.portal && !motion.matches
    let progress = 0
    if (diving && state.portal) {
      if (!warpStart) {
        warpStart = time
        warpOrigin.copy(camera.position)
        warpAim.copy(aim)
        warpZoom = camera.zoom
      }
      progress = Math.min(1, (time - warpStart) / diveDuration)
      camera.position.copy(warpOrigin).lerp(state.portal.position, 0.91 * progress ** 2.45)
      aim.lerpVectors(warpAim, state.portal.position, ease(Math.min(1, progress * 1.65)))
      camera.fov = fov + 31 * ease(progress)
      camera.zoom = THREE.MathUtils.lerp(warpZoom, 1, ease(progress))
    } else {
      if (warpStart) clearIris()
      warpStart = 0
      const idleX = Math.sin(idlePhase * 1.15) * idleWeight * 0.20
      const idleY = Math.sin(idlePhase * 1.58) * idleWeight * 0.060
      const breath = motion.matches ? 0 : (1 - Math.cos(idlePhase * 1.48)) * idleWeight * 0.09
      const walkX = strafe + (motion.matches ? 0 : manualPeek.x * 0.21 + idleX)
      const walkY = motion.matches ? 0 : manualPeek.y * 0.12 + idleY
      const yaw = separation * cutawayYaw + Math.min(1, separation * 4) * dragYaw
      const pitch = separation * dragPitch
      const radius = THREE.MathUtils.lerp(7, orbitRadius, separation)
      const frontView = 1 - separation
      aim.set(walkX * 0.15 * frontView, walkY * 0.16 * frontView - 0.83 * separation,
        THREE.MathUtils.lerp(-7, -5.25, separation))
      camera.position.set(
        aim.x + Math.sin(yaw) * Math.cos(pitch) * radius + walkX * 0.85 * frontView,
        aim.y + Math.sin(pitch) * radius + walkY * 0.84 * frontView,
        aim.z + Math.cos(yaw) * Math.cos(pitch) * radius - (forward + breath) * frontView,
      )
      camera.fov = fov
      camera.zoom = THREE.MathUtils.lerp(contain, Math.min(1, contain + 0.06), separation)
    }
    camera.updateProjectionMatrix()
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    if (diving && state.portal) {
      projected.copy(state.portal.position).project(camera)
      const flash = ease((progress - 0.72) / 0.12) * (1 - ease((progress - 0.86) / 0.13))
      iris.style.setProperty('--warp-x', `${(projected.x + 1) * 50}%`)
      iris.style.setProperty('--warp-y', `${(1 - projected.y) * 50}%`)
      iris.style.setProperty('--warp-shade', String(ease((progress - 0.29) / 0.68)))
      iris.style.setProperty('--warp-flash', String(flash))
      iris.dataset.phase = flash > 0.25 ? 'flash' : progress > 0.96 ? 'hold' : 'dive'
    }
    if (time >= nextReadout) {
      nextReadout = time + 80
      const dx = camera.position.x - aim.x
      const dy = camera.position.y - aim.y
      const dz = camera.position.z - aim.z
      const yaw = (Math.round(degrees(Math.atan2(dx, dz))) + 360) % 360
      fovReadout.textContent = `${Math.round(degrees(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / camera.zoom)))}°`
      yawReadout.textContent = `${String(yaw).padStart(3, '0')}°`
      pitchReadout.textContent = `${Math.round(degrees(Math.atan2(dy, Math.hypot(dx, dz))))}°`
    }
    lightAim.set(-0.8 + pointer.x * 4.5, 1.6 + pointer.y * 3.2, 2.8)
    room.light.position.lerp(lightAim, 1 - Math.exp(-dt * 5.8))
    room.update(state, separation, time, separation > 0.2 && camera.position.z < -backDistance)
    renderer.render(room.scene, camera)
    labelLayers(camera, width, height, cutaway > 0.2 && separation > 0.15 && !state.entering)
    if (anchor && marker) {
      projected.copy(anchor.position).project(camera)
      marker.style.left = `${(projected.x + 1) * 50}%`
      marker.style.top = `${(1 - projected.y) * 50}%`
      marker.style.visibility = separation > 0.05 || state.entering || state.debug !== 'scene' ? 'hidden' : 'visible'
    }
  })

  return {
    move(x: number, y: number) {
      pointer.set(THREE.MathUtils.clamp(x, -1, 1), THREE.MathUtils.clamp(y, -1, 1))
      lastInput = lastTime
    },
    orbit(dx: number, dy: number) {
      targetYaw += dx * 0.007
      targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.006, -1.38, 1.38)
      lastInput = lastTime
    },
    key(key: string, held: boolean) {
      if (held) keys.add(key)
      else keys.delete(key)
      lastInput = lastTime
    },
    clearKeys() { keys.clear(); pointer.set(0, 0) },
    pick(x: number, y: number) { return room.pick(camera, x, y, settings().debug) },
    hotspot: anchor,
    dispose() {
      observer.disconnect()
      renderer.setAnimationLoop(null)
      renderer.renderLists.dispose()
      elements.labels.replaceChildren()
      clearIris()
    },
  }
}
