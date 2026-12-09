import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { decompose } from '../server/decompose.ts'
import { extractBackground } from '../server/surfaces.ts'

const server = createServer((request, response) => {
  void decompose(request, response, () => {
    response.writeHead(404).end()
  })
})
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
try {
  const endpoint = `http://127.0.0.1:${server.address().port}/api/decompose`
  assert.equal((await fetch(endpoint)).status, 405)
  assert.equal((await fetch(endpoint, { method: 'POST', body: 'not a photo' })).status, 415)
  const preset = 'fixtures/posters/fluffy'
  const options = {
    method: 'POST',
    headers: { 'content-type': 'image/jpeg' },
    body: await readFile(`${preset}/photo.jpg`),
  }
  const response = await fetch(endpoint, options)
  const result = await response.json()
  assert.equal(response.status, 200, result.error)
  assert.ok(/<svg[\s>]/.test(result.svg), 'Expected an SVG response')
  assert.ok(/id="(?:layer-background|background-clean)"/.test(result.svg), 'Expected an inpainted background')
  const replay = await fetch(endpoint, options)
  assert.equal(replay.status, 200)
  const cached = await replay.json()
  assert.equal(cached.cached, true)
  assert.ok(cached.svg === result.svg, 'Expected identical cached SVG')
  assert.equal(result.surfaceStatus, 'ready')
  assert.ok(result.surfaces.some(surface => surface.kind === 'table'))
  assert.deepEqual(cached.surfaces, result.surfaces)
  const background = extractBackground(result.svg)
  assert.ok(background)
  const scan = await fetch(endpoint.replace('/decompose', '/detect-surfaces'), {
    method: 'POST', headers: { 'content-type': background.mimeType }, body: Buffer.from(background.data, 'base64'),
  })
  assert.equal(scan.status, 200)
  assert.equal(scan.headers.get('x-nb3-cache'), 'HIT')
  assert.deepEqual((await scan.json()).surfaces, result.surfaces)
  for (const id of ['vinyl-studio', 'paris-bakery', 'neon-shelf']) {
    const image = extractBackground(await readFile(`public/presets/${id}/layers.svg.txt`, 'utf8'))
    assert.ok(image)
    const response = await fetch(endpoint.replace('/decompose', '/detect-surfaces'), {
      method: 'POST', headers: { 'content-type': image.mimeType }, body: Buffer.from(image.data, 'base64'),
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('x-nb3-cache'), 'HIT')
    assert.ok((await response.json()).surfaces.some(surface => surface.kind === 'floor'))
  }
  const streamed = await fetch(endpoint, {
    ...options,
    headers: { ...options.headers, accept: 'application/x-ndjson' },
  })
  assert.match(streamed.headers.get('content-type'), /application\/x-ndjson/)
  const events = (await streamed.text()).trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(events.slice(0, -1), [
    { type: 'stage', stage: 'layering' },
    { type: 'stage', stage: 'surfaces' },
  ])
  assert.equal(events.at(-1).type, 'result')
  assert.equal(events.at(-1).result.cached, true)
  assert.deepEqual(events.at(-1).result.surfaces, result.surfaces)
  await writeFile(`${preset}/layers.svg.txt`, result.svg)
  console.log(`Decomposition passed (${result.cached ? 'cached response' : 'one live Gemini request'}), identical cache replay and surface scan, ${Buffer.byteLength(result.svg)} SVG bytes.`)
} finally {
  server.close()
}
