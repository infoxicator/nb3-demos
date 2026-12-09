import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { endpoint, readGeminiKey } from '../server/decompose.ts'

const scene = process.argv[2] ?? 'cozy-desk'
assert.ok(['cozy-desk', 'tokyo-counter', 'vinyl-studio', 'paris-bakery', 'neon-shelf'].includes(scene), 'Unknown preset')
const tokyo = scene === 'tokyo-counter'
const cache = `.cache/nb3/${scene}`
const preset = `public/presets/${scene}`
await mkdir(cache, { recursive: true, mode: 0o700 })
await mkdir(preset, { recursive: true })
const key = await readGeminiKey()
assert.ok(key, 'Gemini credentials are missing')

async function request(name, parts, imageConfig, responseModalities) {
  const path = `${cache}/${name}.json`
  const cached = await readFile(path, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (cached) return JSON.parse(cached)
  await writeFile(`${cache}/${name}.attempt`, 'Request started\n', { flag: 'wx', mode: 0o600 })
  console.log(`Requesting ${name} from Gemini`)
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(150_000),
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { imageConfig, responseModalities } }),
  })
  const raw = await response.text()
  await writeFile(path, raw, { mode: 0o600 })
  assert.ok(response.ok, `${name} returned HTTP ${response.status}`)
  return JSON.parse(raw)
}

function imageFrom(response, pattern) {
  const part = response.candidates?.flatMap(candidate => candidate.content?.parts ?? [])
    .find(part => pattern.test(part.inlineData?.mimeType ?? ''))?.inlineData
  assert.ok(part?.data, 'Gemini returned no expected image')
  return part
}

const tokyoPhoto = 'Shoot a single lush photorealistic straight-on landscape 4:3 editorial still life in a late-night Tokyo ramen bar next to an arcade. Rich cobalt and hot red neon in real glass reflections, warm dark red tiles, midnight blue wood, a bright vermilion lacquer counter. Frame a single slim counter high at 46 percent of the photograph and empty space below on the exposed counter front and floor, to give props room to fall. Exactly eight tabletop props, arranged in one balanced staggered row, each cleanly separated with no overlaps and occupying enough pixels to distinguish: ceramic ramen bowl with noodles and egg, jade green soda can with abstract graphics, white and red lucky cat figurine, pale retro handheld game console (generic no brand), hot pink and clear gachapon capsule, red chopsticks on a black sleeve, free-standing mint neon desk sign shaped like a lightning bolt on a small base, and a yellow cassette tape. Make the scene kinetic and tactile with glossy reflections and delicious food textures. Fixed background has distant out of focus arcade lights and no legible text or cutout-worthy items. No humans, lettering, logos, other props, collages, or borders.'
const tokyoLayers = 'Convert the photo into one layered editable SVG. Create one clean inpainted group named layer-background that preserves the tiles, floor, arcade lighting and the exact lacquer counter but removes all eight tabletop props and their shadows. Return eight separate transparent RGBA image layers at the original positions and scale, one each for ramen bowl, soda can, lucky cat, game console, gachapon capsule, chopsticks with sleeve, neon lightning desk sign with base, and cassette tape. Preserve the viewport/framing and materials. Do not add text, objects, background elements or effects to any cutout.'
const newScenes = {
  'neon-shelf': {
    photo: 'A single richly photorealistic 4:3 landscape editorial photograph of a Tokyo collector room, framed straight on. Deep petrol-blue plaster, evening honey sun coming from the left, electric violet/cyan accent lighting grazing the wall and a dark walnut plank floor visible all across the bottom. Two narrow dark walnut FLOATING WALL SHELVES, no counter or table, no legs or railings. Upper shelf spans from 19 to 80 percent across the image at y=29 percent; the lower shelf spans from 13 to 87 percent across at y=57 percent, with generous vertical gaps between props, shelves, and floor. Exactly seven clearly separated objects with no overlap or cropping. Upper shelf: a white and red lucky cat figurine, a grey retro handheld games console with visible dark display and directional pad but no branding, and a small glowing cyan lightning-shaped lamp on a black base. Lower shelf: a metallic emerald soda can without text, a pink translucent gachapon capsule, a bright yellow cassette tape, and a rich ceramic bowl of ramen with noodles and half an egg. Distinct readable silhouettes, photographic materials, warm and cyan chromatic reflections, floor begins near bottom 82 percent, clean smoky navy negative space with no furniture/reflections that look like props. No people, lettering, visual overlays or black borders.',
    props: 'lucky cat, retro handheld console, cyan lightning lamp with base, green soda can, pink gachapon capsule, yellow cassette tape, and ceramic ramen bowl',
    background: 'both fixed dark-wood floating shelves, blue plaster wall, neon reflections, and the dark hardwood floor',
  },
  'vinyl-studio': {
    photo: 'Single arresting photorealistic 4:3 landscape editorial photograph of a sunlit analog listening and photography studio. Straight-on camera. Olive-grey plaster, pale oak and patinated brass, golden window shadows, true warm hardwood plank floor visible across the bottom quarter. Two shallow fixed ash shelves at staggered heights and with different endpoints, with plentiful unobstructed vertical drop space. Exactly eight visually distinct props, fully visible and separated by gaps, with realistic textures and scale. Upper shelf from x=18% to x=86%, top at y=30%: stack of three teal and rust vinyl record sleeves (one prop), vintage cream instant camera, bright acid-yellow mini pocket synthesizer with dark round keys (original generic design), and a small dark walnut studio monitor. Lower shelf from x=12% to x=90%, top at y=56%: rust-red over-ear headphones, a cobalt ceramic mug, a small cactus in a striped pot, and a round cream analog desk clock. No signage, logos, overlaid graphics, people, extra props, or borders. Rich analogue film tones with excellent silhouette contrast and crisp natural materials.',
    props: 'stack of record sleeves, instant camera, yellow pocket synthesizer, studio monitor, headphones, mug, potted cactus, and desk clock',
    background: 'the ash shelves, plaster, sunbeams, and hardwood floor',
  },
  'paris-bakery': {
    photo: 'One lush photorealistic landscape 4:3 editorial photograph of a tiny Parisian bakery counter in late morning. Straight-on close studio composition with an ivory marble display counter whose top is near 57% of frame height, brass trim, leaf-green wainscoting, and a clearly visible cream-and-black checkerboard tile floor filling the bottom 24%. The marble counter is about 80% of the photograph width, with its left and right ends visible, so there is room for objects to tumble past the edges. On the left side of the counter is a clearly visible solid polished brass tiered pastry display with two narrow ledges: on the highest tier a flaky golden croissant (on a tiny porcelain plate), on the lower tier a small vertical stack of colorful pink, pistachio and apricot macarons. On the main counter to the right and well apart are a reflective copper teapot, a navy espresso cup with saucer, a raspberry jam jar with red fabric cap, a whole bright lemon, and a petite blue glass vase of three pink tulips. Exactly these seven fully visible separate props. Keep every prop separated without overlaps and large enough to read, with plenty of air beneath the tiers. Physically convincing soft afternoon sun, dappled warm reflections, fine film grain, no typography or labels, people, other props, montage, or borders.',
    props: 'croissant with its plate, macaron stack, copper teapot, espresso cup with saucer, jam jar, whole lemon, and vase of tulips',
    background: 'the marble counter, the empty brass tiered pastry stand, wall, sunlight, and checkered tiled floor',
  },
}
const spec = newScenes[scene]
const photoPrompt = spec?.photo ?? (tokyo ? tokyoPhoto :
  'Create a single gorgeous photorealistic landscape 4:3 interior photograph, straight-on editorial still life for an independent coffee studio. The warm honey plaster wall, golden angled window light, walnut wall-mounted shelves and soft sunlit terracotta floor look physically real, shot on medium-format film. Exactly seven distinct clearly recognizable props, spaced well apart with no overlaps: an olive green potted succulent, a cherry red rubber duck and a black vintage 35mm camera on the upper walnut shelf; a cobalt ceramic espresso mug, a single croissant on a white plate, rust-orange over-ear headphones and a small stack of three pastel books on a second walnut shelf. Two simple narrow floating shelves remain fixed to the wall. The objects sit naturally on the shelves, all fully inside the image. Put both shelves in the upper 60 percent of the shot and leave the lower 35 percent as unobstructed wall and floor so there is a lot of room underneath every object. Objects are big enough to read easily, visually distinct, tactile textures, playful but sophisticated art direction. No people, typography, signage, cables, other small decor or borders.')
const photo = imageFrom(await request('photo', [{ text: photoPrompt }], { imageSize: '1K', aspectRatio: '4:3' }, ['IMAGE']), /^image\/(png|jpeg)$/)
const extension = photo.mimeType === 'image/png' ? 'png' : 'jpg'
await writeFile(`${preset}/photo.${extension}`, Buffer.from(photo.data, 'base64'))
const layered = imageFrom(await request('layers', [
  { inlineData: photo },
  { text: spec ? `Convert the photo to a layered editable SVG. The clean inpainted layer-background must preserve ${spec.background}, with all movable props and their cast shadows removed. Return a separate transparent RGBA image layer per prop: ${spec.props}. Match the source position, scale and colors exactly. Preserve the viewport. Do not include text, add props, or move the furniture into a cutout.` : tokyo ? tokyoLayers : 'Convert the photo into one layered editable SVG with separate groups. Use an inpainted background group with id layer-background, preserving the warm wall, floor and the actual two walnut shelves, and removing all seven movable props. Keep the original viewport, framing and lighting. Give each prop its own separate transparent RGBA image layer at the exact original x/y scale and position: succulent (with pot), rubber duck, vintage 35mm camera, espresso mug, croissant with plate, headphones, and stack of books. Keep the seven props separated. Include the visual color and texture of each object and remove cast shadows from the cutouts. Do not invent objects or text.' },
], { imageSize: '1K', task: 'SVG_LAYERING' }, ['TEXT', 'IMAGE']), /^image\/svg\+xml$/)
const svg = Buffer.from(layered.data, 'base64').toString('utf8')
assert.ok(/<svg[\s>]/.test(svg), 'Expected layered SVG markup')
await writeFile(`${preset}/layers.svg.txt`, svg)
console.log(`${scene} preset saved (photo.${extension}, ${Buffer.byteLength(svg)} SVG bytes).`)
