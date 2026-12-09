import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const scene = 'public/presets/vinyl-studio'
const photo = await readFile(`${scene}/photo.jpg`)
const final = {
  type: 'result',
  result: {
    svg: await readFile(`${scene}/layers.svg.txt`, 'utf8'),
    ...JSON.parse(await readFile(`${scene}/surfaces.json`, 'utf8')),
  },
}
await mkdir('verification', { recursive: true })
const received = []
const mock = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1')
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', 'content-type,accept')
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end()
    return
  }
  const id = url.searchParams.get('scenario')
  received.push(id)
  await new Promise(resolve => {
    request.once('end', resolve)
    request.once('close', resolve)
    request.resume()
  })
  response.setHeader('Content-Type', 'application/x-ndjson')
  const line = value => {
    if (!response.destroyed) response.write(`${JSON.stringify(value)}\n`)
  }
  await delay(id === 'error' ? 30 : 2100)
  line({ type: 'stage', stage: 'layering' })
  if (id === 'error') {
    line({ type: 'error', error: 'The studio test response was interrupted.' })
    response.end()
    return
  }
  await delay(id === 'quick' ? 70 : 1200)
  line({ type: 'stage', stage: 'surfaces' })
  await delay(id === 'quick' ? 70 : 1200)
  if (id === 'quick') response.end(JSON.stringify(final))
  else {
    line(final)
    response.end()
  }
})
await new Promise((resolve, reject) => mock.once('error', reject).listen(0, '127.0.0.1', resolve))
const apiPath = '/api/drop-gravity/decompose'
const mockUrl = `http://127.0.0.1:${mock.address().port}${apiPath}`
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE })

async function verify(width, height) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(8500)
  const errors = []
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) errors.push(message.text()) })
  page.on('pageerror', error => errors.push(error.message))
  let scenario = 'slow'
  const startRequests = received.length
  await page.route(`**${apiPath}`, route => route.continue({ url: `${mockUrl}?scenario=${scenario}` }))
  await page.goto(process.env.DEMO_URL ?? 'http://127.0.0.1:5173/drop-gravity/')

  const button = name => page.getByRole('button', { name, exact: true })
  const job = page.getByRole('region', { name: 'Upload job' })
  const stage = page.getByRole('region', { name: 'Photo stage' })
  const stageTitle = title => page.locator('canvas').getAttribute('aria-label').then(actual =>
    assert.equal(actual, `Interactive canvas for ${title}`))
  const loaded = title => page.waitForFunction(title => document.querySelector('.stage[aria-busy="false"] canvas')
    ?.getAttribute('aria-label') === `Interactive canvas for ${title}`, title)
  const send = (name, buffer = photo) => page.getByLabel('Choose a photo').setInputFiles({ name, mimeType: 'image/jpeg', buffer })
  const observe = phase => page.waitForSelector(`.upload-job[data-phase="${phase}"]`)
  const capture = filename => width === 1440 ? page.screenshot({ path: `verification/${filename}.png` }) : Promise.resolve()
  const canvas = page.locator('canvas')
  const tick = () => canvas.evaluate(node => {
    const sample = document.createElement('canvas')
    sample.width = 80
    sample.height = 60
    sample.getContext('2d').drawImage(node, 0, 0, 80, 60)
    return sample.toDataURL()
  })

  await loaded('Cozy Desk Chaos')
  const still = await tick()
  await send('record-room.jpg')
  await observe('uploading')
  await job.getByAltText('Uploaded photo thumbnail').waitFor()
  await job.getByText('Keep playing presets while Gemini layers your photo').waitFor()
  assert.equal(await stage.getAttribute('aria-busy'), 'false')
  assert.equal(await button('Zero-G').isEnabled(), true)
  assert.equal(await page.locator('.stage-overlay').count(), 0)
  await button('Zero-G').click()
  await page.waitForSelector('canvas[data-mode="gravity"]')
  await page.waitForTimeout(590)
  assert.notEqual(await tick(), still)
  await observe('uploading')
  await capture('r5-01-upload-nonblocking-playing')

  const stages = Promise.all([observe('layering'), observe('surfaces')])
  await button('Neon Shelf').click()
  await loaded('Neon Shelf')
  await button('Cannon').click()
  const bounds = await canvas.boundingBox()
  assert.ok(bounds)
  const neonStill = await tick()
  await page.mouse.click(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.31)
  await page.waitForSelector('canvas[data-mode="zero-g"]')
  await page.waitForTimeout(250)
  assert.notEqual(await tick(), neonStill)
  assert.notEqual(await job.getAttribute('data-phase'), 'ready', 'Cannon must fire during the upload job')
  await stages

  await observe('ready')
  await job.getByText('Ready · 8 layers').waitFor()
  const elapsed = await job.getByLabel('Elapsed time').innerText()
  assert.match(elapsed, /^0:0[4-9]$/)
  await button('Your Photo').waitFor()
  await loaded('record-room.jpg')
  await page.waitForSelector('canvas[data-mode="zero-g"]')
  const pillBox = await job.boundingBox()
  const canvasBox = await canvas.boundingBox()
  assert.ok(pillBox.y + pillBox.height <= canvasBox.y, 'Pill must sit outside the artwork')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight))
  await capture('r5-02-upload-ready-pill')

  await button('Cozy Desk Chaos').click()
  await loaded('Cozy Desk Chaos')
  await button('Load Photo →').click()
  await loaded('record-room.jpg')
  await button('Cozy Desk Chaos').click()
  await loaded('Cozy Desk Chaos')
  await button('Your Photo').click()
  await loaded('record-room.jpg')
  await button('Dismiss upload job').click()
  assert.equal(await job.count(), 0)
  assert.equal(await button('Your Photo').count(), 1, 'Dismissing a job preserves its preset')

  scenario = 'error'
  await send('retry-room.jpg')
  await observe('error')
  await job.getByText('The studio test response was interrupted.').waitFor()
  await stageTitle('record-room.jpg')
  scenario = 'quick'
  await button('Retry').click()
  await observe('ready')
  await button('Your Photo 2').waitFor()
  await loaded('retry-room.jpg')

  scenario = 'cancel'
  await send('canceled.jpg')
  await observe('uploading')
  const cancelDeadline = Date.now() + 1300
  while (!received.slice(startRequests).includes('cancel') && Date.now() < cancelDeadline) await delay(30)
  assert.ok(received.slice(startRequests).includes('cancel'))
  await button('Cancel upload').click()
  await delay(250)
  assert.equal(await job.count(), 0)
  assert.equal(await button('Your Photo 3').count(), 0)
  await stageTitle('retry-room.jpg')

  await send('invalid.jpg', Buffer.from('invalid image'))
  await observe('error')
  await job.getByText('This file could not be opened as a photo.').waitFor()
  assert.equal(received.length - startRequests, 4, 'Invalid inputs should fail before sending an API request')
  await button('Dismiss upload job').click()
  await stageTitle('record-room.jpg')
  assert.deepEqual(errors, [])
  console.log(`${width}×${height}: thumbnail, all three live stages, timer, Drop and Cannon during upload, ready opt-in, chip, retry, cancel and validation passed without console errors`)
  await page.close()
}

try {
  await verify(1440, 900)
  await verify(1280, 800)
} finally {
  await browser.close()
  await new Promise(resolve => mock.close(resolve))
}
