import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE })
const origin = process.env.DEMO_URL ?? 'http://127.0.0.1:5173'
const errors = []

function compare(first, second) {
  let changed = 0
  for (let i = 0; i < first.length; i += 4) {
    if (Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]) > 14) changed++
  }
  return changed / (first.length / 4)
}

async function verify(viewport) {
  const page = await browser.newPage({ viewport })
  page.setDefaultTimeout(8500)
  const { width, height } = viewport
  const captureRoot = process.env.VERIFY_CAPTURE_DIR ?? 'verification'
  const directory = width === 1440 ? captureRoot : `${captureRoot}/1280x800`
  await mkdir(directory, { recursive: true })
  page.on('console', message => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`${width}×${height} ${message.text()} ${message.location().url}`)
    }
  })
  page.on('pageerror', error => errors.push(`${width}×${height} ${error.message}`))
  let apiRequests = 0
  page.on('request', request => {
    if (request.url().endsWith('/api/decompose')) apiRequests++
  })
  await page.addInitScript(() => {
    window.impactVoices = 0
    const createOscillator = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function () {
      window.impactVoices++
      return createOscillator.call(this)
    }
  })

  const canvas = page.locator('.artwork canvas')
  const button = name => page.getByRole('button', { name, exact: true })
  const key = name => page.keyboard.press(name)
  const shot = name => page.screenshot({ path: `${directory}/${name}.png` })
  const mode = value => page.waitForSelector(`canvas[data-mode="${value}"]`)
  const pressed = async (name, value = true) => assert.equal(await button(name).getAttribute('aria-pressed'), String(value))

  async function select(name, count) {
    if (await button(name).getAttribute('aria-pressed') !== 'true') await button(name).click()
    await page.waitForFunction(({ count, name }) =>
      document.querySelector('.layers')?.children.length === count
      && document.querySelector('.artwork canvas')?.getAttribute('aria-label') === `Interactive canvas for ${name}`
      && document.querySelector('.stage')?.getAttribute('aria-busy') === 'false', { count, name })
    await mode('still')
  }

  async function checkLayout() {
    const issues = await page.evaluate(() => {
      const issues = []
      if (document.documentElement.scrollWidth !== innerWidth || document.documentElement.scrollHeight !== innerHeight) issues.push('Document overflow')
      const layers = document.querySelector('.layers')
      if (layers.scrollHeight > layers.clientHeight) issues.push('Dock layers clipped')
      for (const element of document.querySelectorAll('button, .compass-pad')) {
        const bounds = element.getBoundingClientRect()
        if (bounds.width === 0 || bounds.height === 0) continue
        if (bounds.left < 0 || bounds.top < 0 || bounds.right > innerWidth + 1 || bounds.bottom > innerHeight + 1) {
          issues.push(`Out of viewport: ${element.getAttribute('aria-label') ?? element.textContent}`)
        }
      }
      const canvas = document.querySelector('canvas')
      const rect = canvas.getBoundingClientRect()
      if (Math.abs(rect.width / rect.height - canvas.width / canvas.height) > 0.004) issues.push('Canvas aspect ratio changed')
      return issues
    })
    assert.deepEqual(issues, [])
  }

  async function frame(crop = [0, 0, 1, 1]) {
    return canvas.evaluate((element, [x, y, width, height]) => {
      const sample = document.createElement('canvas')
      sample.width = 112
      sample.height = 84
      const context = sample.getContext('2d', { willReadFrequently: true })
      context.drawImage(element, x * element.width, y * element.height, width * element.width, height * element.height, 0, 0, sample.width, sample.height)
      return Array.from(context.getImageData(0, 0, sample.width, sample.height).data)
    }, crop)
  }

  async function movedFrom(prior, threshold = 0.025, crop) {
    for (let i = 0; i < 24; i++) {
      if (compare(prior, await frame(crop)) >= threshold) return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert.fail('Expected visible object motion')
  }

  async function point(x, y) {
    const rect = await canvas.boundingBox()
    assert.ok(rect)
    return { x: rect.x + rect.width * x, y: rect.y + rect.height * y }
  }

  async function reset(initial, shortcut = 'r') {
    if (shortcut) await key(shortcut)
    else await button('Reassemble').click()
    await mode('resetting')
    await mode('still')
    await page.locator('.lock-flash').waitFor()
    if (initial) assert.equal(compare(initial, await frame()), 0, 'Reassembled photo must be pixel-exact')
  }

  await page.goto(origin)
  await select('Cozy Desk Chaos', 7)
  await checkLayout()
  await page.evaluate(() => document.fonts.ready)
  const initial = await frame()
  await shot('01-hero-intact')

  await key('Space')
  await mode('gravity')
  await button('Reassemble').waitFor()
  await movedFrom(initial, 0.04)
  await page.waitForTimeout(330)
  await shot('02-gravity-mid-drop')
  assert.equal(await page.evaluate(() => window.impactVoices), 0, 'Impact audio is muted on first play')
  await key('q')
  await key('e')
  await movedFrom(initial)
  await reset(initial)
  await shot('07-photo-intact-lock')

  // Individual pop leaves unrelated layers parked, and pinned layers have no Pop action.
  await button('Pin camera').click()
  await pressed('Pin camera')
  assert.ok(await button('Pop camera').isDisabled())
  const plant = [0.20, 0.10, 0.17, 0.20]
  const plantHome = await frame(plant)
  await button('Pop succulent').click()
  await mode('gravity')
  await movedFrom(plantHome, 0.25, plant)
  assert.ok(compare(initial, await frame()) < 0.13, 'An isolated pop should not release the entire shelf')
  await reset(initial, '')
  await pressed('Pin camera')
  await button('Pin camera').click()
  await pressed('Pin camera', false)

  await key('2')
  await pressed('Cannon')
  await key('s')
  await pressed('0.35× Slow-Mo')
  await key('m')
  await pressed('Impact Audio')
  const target = await point(0.274, 0.21)
  await page.mouse.click(target.x, target.y)
  await mode('gravity')
  await page.waitForFunction(() => window.impactVoices > 0, undefined, { timeout: 5500 })
  await page.waitForTimeout(105)
  await shot('03-cannon-smash')
  await movedFrom(initial)
  await key('m')
  await pressed('Impact Audio', false)
  await reset(initial)
  await key('s')
  await pressed('0.35× Slow-Mo', false)

  const pad = page.getByRole('group', { name: 'Gravity compass' })
  const dial = await pad.boundingBox()
  assert.ok(dial)
  await page.mouse.move(dial.x + dial.width * 0.5, dial.y + dial.height * 0.844)
  await page.mouse.down()
  await page.mouse.move(dial.x + dial.width * 0.74, dial.y + dial.height * 0.28, { steps: 7 })
  await page.mouse.up()
  await page.getByText('↗ Up-right', { exact: true }).waitFor()
  await key('z')
  await pressed('Zero-G')
  await page.getByText('0.00 G', { exact: true }).first().waitFor()
  await pad.click({ position: { x: dial.width / 2, y: dial.height / 2 } })
  await pressed('Zero-G', false)

  await key('3')
  await pressed('Vortex')
  const orbit = await point(0.53, 0.45)
  await page.mouse.move(orbit.x, orbit.y)
  await page.mouse.down()
  await movedFrom(initial, 0.055)
  await page.waitForTimeout(180)
  await shot('04-vortex-orbit')
  const orbitFrame = await frame()
  await page.mouse.up()
  await movedFrom(orbitFrame)
  await reset(initial)
  await pad.dblclick({ position: { x: dial.width / 2, y: dial.height / 2 } })
  await page.getByText('↓ Floor', { exact: true }).waitFor()

  await key('h')
  await pressed('Hitboxes')
  await button('Pin camera').click()
  await button('Pin camera').hover()
  await page.waitForSelector('.layer[data-pinned="true"][data-highlight="true"]')
  await shot('06-hitboxes-xray')
  await button('Pin camera').click()
  await key('h')
  await pressed('Hitboxes', false)

  await key('1')
  await pressed('Slingshot')
  const duck = await point(0.5, 0.22)
  await page.mouse.move(duck.x, duck.y)
  await page.mouse.down()
  await mode('gravity')
  await page.mouse.move(duck.x + 85, duck.y + 77, { steps: 8 })
  await page.mouse.up()
  await movedFrom(initial)
  await reset(initial)

  await select('Neon Shelf', 7)
  await checkLayout()
  assert.equal(await page.locator('.lock-flash').count(), 0, 'Loading a preset should not replay the reassembly flash')
  const neon = await frame()
  await shot('05-neon-shelf')
  await button('Drop Gravity').click()
  await mode('gravity')
  await movedFrom(neon, 0.045)
  await page.waitForTimeout(230)
  await shot('05-neon-shelf-after')
  await reset(neon)

  await select('Vinyl Studio', 8)
  await checkLayout()
  await select('Paris Bakery', 7)
  await checkLayout()
  assert.equal(apiRequests, 0, 'Every preset loads without live API requests')

  if (width === 1440) {
    const upload = page.waitForResponse(response => response.url().endsWith('/api/decompose'))
    await page.getByLabel('Choose a photo').setInputFiles('fixtures/posters/fluffy/photo.jpg')
    const response = await upload
    assert.equal(response.status(), 200)
    assert.match(await response.headerValue('content-type'), /application\/x-ndjson/)
    await button('Load Photo →').click()
    await page.waitForFunction(() => document.querySelector('.stage-title')?.textContent === 'photo.jpg')
    await checkLayout()
    const transfer = page.waitForResponse(response => response.url().endsWith('/api/decompose'))
    await page.evaluate(async () => {
      const photo = await fetch('/fixtures/posters/fluffy/photo.jpg').then(response => response.blob())
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([photo], 'dropped-fluffy.jpg', { type: 'image/jpeg' }))
      document.querySelector('main').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
    })
    assert.equal((await transfer).status(), 200)
    await page.waitForSelector('.upload-job[data-phase="ready"]')
    await button('Your Photo 2').click()
    await page.waitForFunction(() => document.querySelector('.stage-title')?.textContent === 'dropped-fluffy.jpg')
  }

  console.log(`${width}×${height}: layout, four presets, compass, all tools, keyboard, audio, layers, and pixel-exact rewind passed`)
  await page.close()
}

try {
  await verify({ width: 1440, height: 900 })
  await verify({ width: 1280, height: 800 })
  assert.deepEqual(errors, [])
  console.log('Zero page exceptions, console errors, or console warnings.')
} finally {
  await browser.close()
}
