import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })
const presets = [
  { id: 'cozy-desk', title: 'Cozy Desk Chaos', sprites: 7, surfaces: 3, svg: 'layers.svg.txt' },
  { id: 'neon-shelf', title: 'Neon Shelf', sprites: 7, surfaces: 3, svg: 'layers.svg.txt', floor: 'Dark hardwood floor', captures: ['r5-03-neon-shelf-intact', 'r5-04-neon-shelf-cascade'] },
  { id: 'vinyl-studio', title: 'Vinyl Studio', sprites: 8, surfaces: 3, floor: 'Hardwood floor', svg: 'layers.svg.txt', captures: ['r4-01-vinyl-studio-intact', 'r4-02-vinyl-studio-cascade'] },
  { id: 'paris-bakery', title: 'Paris Bakery', sprites: 7, surfaces: 4, floor: 'Checkered floor', svg: 'layers.svg.txt', captures: ['r4-03-paris-bakery-intact', 'r4-04-paris-bakery-cascade'] },
]

async function verify(width, height) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(10_000)
  const errors = []
  let apiCalls = 0
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', line => { if (['warning', 'error'].includes(line.type())) errors.push(line.text()) })
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) apiCalls++ })
  await page.goto(origin)
  const button = name => page.getByRole('button', { name, exact: true })
  const shoot = name => width === 1440 ? page.screenshot({ path: `verification/${name}.png` }) : Promise.resolve()
  const still = () => page.waitForSelector('.artwork canvas[data-mode="still"]')
  const reset = async () => {
    await button('Reassemble').click()
    await page.waitForSelector('canvas[data-mode="resetting"]')
    await still()
  }
  async function select(preset) {
    if (await button(preset.title).getAttribute('aria-pressed') !== 'true') await button(preset.title).click()
    await page.waitForFunction(preset => document.querySelector('.stage[aria-busy="false"] canvas')
      ?.getAttribute('aria-label') === `Interactive canvas for ${preset.title}`, preset)
    assert.equal(await page.locator('.layers > li').count(), preset.sprites)
    assert.equal(Number(await page.locator('.surface-module b').innerText()), preset.surfaces)
    const layout = await page.evaluate(() => ({
      root: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight,
      dock: document.querySelector('.layers').scrollHeight <= document.querySelector('.layers').clientHeight,
    }))
    assert.deepEqual(layout, { root: true, dock: true })
  }

  async function frame() {
    return page.locator('canvas').evaluate(canvas => {
      const thumbnail = document.createElement('canvas')
      thumbnail.width = 112
      thumbnail.height = 84
      thumbnail.getContext('2d').drawImage(canvas, 0, 0, 112, 84)
      return thumbnail.toDataURL()
    })
  }

  await select(presets[0])
  // Observe actual Matter.js contacts during UI interaction without shipping test instrumentation.
  await page.evaluate(async () => {
    const source = await fetch('/src/lib/physicsEngine.ts').then(response => response.text())
    const url = source.match(/["']([^"']*\/matter-js\.js\?[^"']+)["']/)?.[1]
    if (!url) throw new Error('Could not locate the development Matter.js module')
    const { default: Matter } = await import(url)
    const update = Matter.Engine.update
    const observed = new WeakSet()
    window.contacts = []
    window.simulation = []
    Matter.Engine.update = function (engine, delta) {
      if (!observed.has(engine)) {
        observed.add(engine)
        Matter.Events.on(engine, 'collisionStart', event => {
          for (const { collision } of event.pairs) {
            const a = collision.parentA
            const b = collision.parentB
            const ledge = [a, b].find(body => body.label.startsWith('Surface ·'))
            if (!ledge) continue
            window.contacts.push({ surface: ledge.label, piece: ledge === a ? b.label : a.label, time: event.timestamp })
          }
        })
      }
      const result = update.call(this, engine, delta)
      window.simulation = Matter.Composite.allBodies(engine.world).map(body => ({
        name: body.label, y: body.bounds.max.y, center: { ...body.position }, speed: body.speed, parts: body.parts.length, id: body.id,
      }))
      return result
    }
  })
  const hollowShape = await page.evaluate(async () => {
    const { alphaParts } = await import('/src/lib/alphaParts.ts')
    const { bodiesOverlap } = await import('/src/lib/worldColliders.ts')
    const source = await fetch('/src/lib/physicsEngine.ts').then(response => response.text())
    const url = source.match(/["']([^"']*\/matter-js\.js\?[^"']+)["']/)[1]
    const { default: Matter } = await import(url)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 72
    const context = canvas.getContext('2d')
    context.fillRect(0, 0, 12, 72)
    context.fillRect(60, 0, 12, 72)
    context.fillRect(0, 0, 72, 12)
    const rectangles = alphaParts(context.getImageData(0, 0, 72, 72), { x: 0, y: 0, width: 72, height: 72 })
    const body = Matter.Body.create({ parts: rectangles.map(({ x, y, width, height }) =>
      Matter.Bodies.rectangle(x + width / 2, y + height / 2, width, height)) })
    const air = Matter.Bodies.circle(36, 54, 8)
    const opaque = Matter.Bodies.circle(7, 54, 8)
    return { air: bodiesOverlap(air, body), opaque: bodiesOverlap(opaque, body) }
  })
  assert.deepEqual(hollowShape, { air: false, opaque: true }, 'An empty concavity must not act as a collision surface')

  const original = await frame()
  await button('Hitboxes').click()
  await button('Hitboxes').click()

  await page.keyboard.press('Space')
  await page.waitForSelector('canvas[data-mode="gravity"]')
  await page.waitForFunction(() => ['Top walnut shelf', 'Bottom walnut shelf'].every(label =>
    window.contacts.some(contact => contact.surface.includes(label))))
  assert.ok((await page.evaluate(() => window.simulation)).filter(body => body.name.startsWith('layer-')).every(body => body.parts > 1))

  await page.evaluate(() => { window.contacts = [] })
  await page.keyboard.press('l')
  assert.equal(await button('Floor Only').getAttribute('aria-pressed'), 'true')
  await page.waitForFunction(() => window.contacts.some(contact => contact.surface.includes('Terracotta floor')))
  await page.waitForFunction(() => window.simulation.some(body => body.name.startsWith('layer-')
    && body.y > 835 && body.y < 858 && body.speed < 1.7))
  assert.ok((await page.evaluate(() => window.simulation)).every(body => !body.name.includes('walnut shelf')))
  await reset()
  assert.equal(await frame(), original, 'Reassembly restores the original photo')

  await page.keyboard.press('l')
  assert.equal(await button('Frame').getAttribute('aria-pressed'), 'true')
  await button('Drop Gravity').click()
  await page.waitForFunction(() => window.simulation.length > 4
    && window.simulation.every(body => !body.name.startsWith('Surface ·')))
  await reset()
  await page.keyboard.press('l')
  assert.equal(await button('Shelves + Floor').getAttribute('aria-pressed'), 'true')

  for (const preset of presets) {
    await select(preset)
    const readback = await page.evaluate(async ({ id, svg }) => {
      const parser = await import('/src/lib/svgLayerParser.ts')
      const base = `/presets/${id}`
      const markup = await fetch(`${base}/${svg}`).then(response => response.text())
      const photo = await parser.loadImage(`${base}/photo.jpg`)
      const scene = await parser.parseSvgLayers(markup, photo)
      const onStage = document.querySelector('.artwork canvas')
      const actual = document.createElement('canvas')
      actual.width = scene.width
      actual.height = scene.height
      actual.getContext('2d').drawImage(photo, 0, 0, scene.width, scene.height)
      const sprites = scene.sprites.map(sprite => ({
        valid: sprite.x >= 0 && sprite.y >= 0
          && sprite.x + sprite.canvas.width <= scene.width && sprite.y + sprite.canvas.height <= scene.height
          && sprite.parts.every(part => part.x >= 0 && part.y >= 0
            && part.x + part.width <= sprite.canvas.width && part.y + part.height <= sprite.canvas.height),
        partCount: sprite.parts.length,
      }))
      return { exactPhoto: actual.toDataURL() === onStage.toDataURL(), sprites }
    }, preset)
    assert.ok(readback.exactPhoto && readback.sprites.every(item => item.valid && item.partCount > 1))
    if (preset.id === 'neon-shelf') await shoot(preset.captures[0])
    if (preset.id === 'cozy-desk') continue
    const before = await frame()
    await page.evaluate(() => { window.contacts = [] })
    await button('Drop Gravity').click()
    await page.waitForSelector('canvas[data-mode="gravity"]')
    await page.waitForFunction(() => window.contacts.some(contact => contact.piece.startsWith('layer-')))
    await page.waitForFunction(() => window.simulation.filter(body => body.name.startsWith('layer-') && body.speed > 2).length >= 3)
    if (preset.captures) {
      await page.waitForTimeout(440)
      if (preset.id === 'neon-shelf') await shoot(preset.captures[1])
      // Clear the upper supports to exercise the new floor even when props
      // settle on the existing counter instead of leaving it on this drop.
      await button('Floor Only').click()
      await page.waitForFunction(floor => window.contacts.some(contact =>
        contact.surface.includes(floor) && contact.piece.startsWith('layer-')), preset.floor)
    }
    await reset()
    if (preset.captures) await button('Shelves + Floor').click()
    assert.equal(await frame(), before)
    console.log(`${width}×${height} ${preset.title}: ${readback.sprites.map(sprite => sprite.partCount).join('/')} parts, intact photo and reset passed`)
  }

  const archived = await page.evaluate(async () => {
    const parser = await import('/src/lib/svgLayerParser.ts')
    const base = '/fixtures/posters/time-machine'
    const markup = await fetch(`${base}/svg_layering_0.svg`).then(response => response.text())
    const photo = await parser.loadImage(`${base}/photo.jpg`)
    const scene = await parser.parseSvgLayers(markup, photo)
      const artwork = new DOMParser().parseFromString(markup, 'image/svg+xml').querySelector('#title-logo image')
      let logo
      if (artwork) {
        const image = await parser.loadImage(artwork.getAttribute('href'))
        const canvas = document.createElement('canvas')
        canvas.width = scene.width
        canvas.height = scene.height
        const ctx = canvas.getContext('2d')
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(name => Number(artwork.getAttribute(name)))
        const fit = Math.min(w / image.naturalWidth, h / image.naturalHeight)
        const fittedW = fit * image.naturalWidth
        const fittedH = fit * image.naturalHeight
        ctx.scale(scene.width / 1244, scene.height / 828)
        ctx.drawImage(image, x + (w - fittedW) / 2, y + (h - fittedH) / 2, fittedW, fittedH)
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        let left = canvas.width, top = canvas.height, right = -1, bottom = -1
        for (let py = 0; py < canvas.height; py++) {
          for (let px = 0; px < canvas.width; px++) {
            if (pixels[(py * canvas.width + px) * 4 + 3] < 64) continue
            left = Math.min(left, px)
            right = Math.max(right, px)
            top = Math.min(top, py)
            bottom = Math.max(bottom, py)
          }
        }
        const sprite = scene.sprites.find(item => item.name === 'logo-group')
        const actual = [sprite.x + sprite.solidBounds.x, sprite.y + sprite.solidBounds.y, sprite.solidBounds.width, sprite.solidBounds.height]
        const authored = [left, top, right - left + 1, bottom - top + 1]
        logo = { actual, authored, maxDelta: Math.max(...actual.map((value, i) => Math.abs(value - authored[i]))) }
      }
    return logo
  })
  assert.ok(archived.maxDelta <= 2, JSON.stringify(archived))

  const edgeCase = await page.evaluate(async () => {
    const { loadImage, parseSvgLayers } = await import('/src/lib/svgLayerParser.ts')
    const { createPhysics } = await import('/src/lib/physicsEngine.ts')
    const tile = document.createElement('canvas')
    tile.width = 120
    tile.height = 90
    tile.getContext('2d').fillRect(0, 0, 120, 90)
    const png = tile.toDataURL()
    const photo = await loadImage(png)
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 90" overflow="visible">
      <rect id="layer-background" width="120" height="90" fill="#ddd"/>
      <image id="layer-top-cut" preserveAspectRatio="none" x="-8" y="-12" width="60" height="42" href="${png}"/>
      <image id="layer-bottom-cut" preserveAspectRatio="none" x="92" y="68" width="50" height="42" href="${png}"/>
    </svg>`
    const scene = await parseSvgLayers(markup, photo)
    const top = scene.sprites.find(sprite => sprite.name === 'layer-top-cut')
    const bottom = scene.sprites.find(sprite => sprite.name === 'layer-bottom-cut')
    const stage = document.createElement('canvas')
    const physics = createPhysics(stage, scene, () => {}, () => {})
    const original = stage.toDataURL()
    const request = window.requestAnimationFrame
    const cancel = window.cancelAnimationFrame
    const scheduled = new Map()
    let id = 0
    window.requestAnimationFrame = callback => {
      scheduled.set(++id, callback)
      return id
    }
    window.cancelAnimationFrame = id => { scheduled.delete(id) }
    function advance(time) {
      const next = [...scheduled.values()]
      scheduled.clear()
      for (const step of next) step(time)
    }
    try {
      physics.drop()
      const start = performance.now()
      advance(start + 16)
      const first = window.simulation.find(body => body.name === 'layer-top-cut')
      for (let frame = 2; frame < 55; frame++) advance(start + frame * (1000 / 60))
      const released = window.simulation.find(body => body.name === 'layer-top-cut')
      physics.reset()
      const rewind = performance.now()
      for (let frame = 1; frame < 60; frame++) advance(rewind + frame * (1000 / 60))
      return {
        crop: [top.x, top.y, top.canvas.width, top.canvas.height, bottom.x, bottom.y, bottom.canvas.width, bottom.canvas.height],
        gentle: first.speed < 4 && released.center.y > first.center.y + 5,
        exactReset: original === stage.toDataURL(),
      }
    } finally {
      physics.destroy()
      window.requestAnimationFrame = request
      window.cancelAnimationFrame = cancel
    }
  })
  assert.deepEqual(edgeCase, { crop: [0, 0, 52, 30, 92, 68, 28, 22], gentle: true, exactReset: true })
  console.log(`${width}×${height}: negative top/left and positive bottom/right bleed clipped at 1:1; legacy logo placement Δ${archived.maxDelta}px`)

  assert.equal(apiCalls, 0, 'Bundled preset detection must be offline')
  assert.deepEqual(errors, [])
  console.log(`${width}×${height}: shelf and floor contacts, all three surface modes, and zero browser errors/warnings`)
  await page.close()
}

try {
  await mkdir('verification', { recursive: true })
  await verify(1440, 900)
  await verify(1280, 800)
} finally {
  await browser.close()
}
