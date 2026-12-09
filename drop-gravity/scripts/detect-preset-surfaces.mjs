import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { readGeminiKey } from '../server/decompose.ts'
import { detectSurfaces, extractBackground } from '../server/surfaces.ts'

const key = await readGeminiKey()
assert.ok(key, 'Gemini credentials are missing')
const knownPresets = [
  ['cozy-desk', 'layers.svg.txt'],
  ['vinyl-studio', 'layers.svg.txt'],
  ['paris-bakery', 'layers.svg.txt'],
  ['neon-shelf', 'layers.svg.txt'],
]
const requested = process.argv.slice(2)
const presets = requested.length ? knownPresets.filter(([id]) => requested.includes(id)) : knownPresets
assert.equal(requested.length ? presets.length : 0, requested.length, 'Unknown preset')
await mkdir('.local/surface-reference', { recursive: true })
await Promise.all(presets.map(async ([id, file]) => {
  const svg = await readFile(`public/presets/${id}/${file}`, 'utf8')
  const image = extractBackground(svg)
  assert.ok(image, `No inpainted raster for ${id}`)
  const extension = image.mimeType.split('/')[1]
  await writeFile(`.local/surface-reference/${id}.${extension}`, Buffer.from(image.data, 'base64'))
  const result = await detectSurfaces(image, key)
  await writeFile(`.local/surface-reference/${id}.json`, JSON.stringify(result.surfaces, null, 2))
  console.log(id, result.cached ? 'cache hit' : 'live', result.surfaces)
}))
