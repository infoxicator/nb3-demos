import { writeFile } from 'node:fs/promises'
import { generate } from './nb3.mjs'

const presets = [
  {
    id: 'studio-desk',
    name: 'Studio Desk',
    photoPrompt:
      'A single true photorealistic 3:2 landscape photograph from a 35mm camera, eye-level slightly angled view of a minimalist creative hardware engineer oak desk bathed in warm late-afternoon golden-hour window sunlight casting crisp diagonal shadows across a matte charcoal studio wall. Mounted face-on in the upper center of the dark wall is a clean minimalist black-framed Swiss typography poster with bold crisp white uppercase sans-serif lettering reading exactly "SHIP IT", fully inside frame, face-on, completely legible. To the upper right on the wall is a small sleek rectangular amber LED sign reading exactly "LIVE". Sitting cleanly separated from each other on the warm oak desktop with clear negative space around every object: on the left, matte black over-ear studio headphones resting flat; in the lower center, an iconic compact matte-yellow and brushed-aluminum portable synthesizer with tactile knobs; on the right, a glossy terracotta ceramic espresso mug; on the far right edge, a small potted green cactus in a concrete planter. Crisp architectural editorial photography, realistic contact shadows, subtle film grain. No people, no extra text, no watermarks, no borders, no collages.',
    layeringPrompt:
      'Remove both text strings from the background and represent SHIP IT and LIVE as live separate editable SVG <text> elements preserving their exact position, typography weight, color, and alignment. Preserve the exact original image framing. Isolate the portable synthesizer, studio headphones, ceramic espresso mug, and potted cactus as separate alpha-transparent RGBA cutouts with descriptive semantic ids containing synth, headphones, mug, and cactus respectively. Cleanly inpaint the continuous oak desk surface, diagonal sunlight, and matte charcoal wall underneath all removed objects and text. Return a self-contained SVG.',
  },
  {
    id: 'midnight-diner',
    name: 'Midnight Diner',
    photoPrompt:
      'A single true photorealistic 3:2 landscape photograph from a 35mm camera, straight-on eye-level view across a gleaming dark teal-and-chrome retro American diner counter at twilight. Warm tungsten pendant lights and glossy reflections shimmer across the dark polished Formica countertop and stainless steel backsplash. Centered face-on along the upper tiled wall is a bold retro glowing warm-amber marquee sign reading exactly "NIGHT OWL" in clean uppercase geometric letters, completely inside frame and face-on. In the upper right tiled area is a crisp glowing cyan neon sign reading exactly "24 HRS". Sitting cleanly separated on the polished countertop with generous negative space between every item: on the left, a tall fluted glass strawberry milkshake topped with whipped cream and a red cherry with a striped straw; in the center, a gleaming vintage chrome tabletop jukebox selector with warm glowing buttons; on the right, a classic white ceramic diner plate holding a neat stack of golden pancakes with melting butter. Cinematic 35mm film photography, rich reflections, subtle bokeh in the diner background. No people, no extra signage, no watermarks, no borders, no collages.',
    layeringPrompt:
      'Remove both text strings from the background and represent NIGHT OWL and 24 HRS as live separate editable SVG <text> elements preserving their exact position, style, color, and glow. Preserve the exact original image framing. Isolate the strawberry milkshake glass, chrome tabletop jukebox, and plate of pancakes as separate alpha-transparent RGBA cutouts with descriptive semantic ids containing milkshake, jukebox, and pancakes respectively. Cleanly inpaint the continuous polished Formica countertop, tiled backsplash, and chrome reflections underneath all removed foreground objects and text. Return a self-contained SVG.',
  },
]

for (const preset of presets) {
  console.log(`Generating ${preset.name} photo...`)
  const photo = await generate('photo', null, preset.photoPrompt)
  console.log(`${preset.name} photo ${photo.cached ? 'loaded from cache' : 'generated live'}.`)
  console.log(`Decomposing ${preset.name} into layered SVG...`)
  const decomposition = await generate('decompose', photo.image, preset.layeringPrompt)
  await writeFile(`public/presets/${preset.id}.json`, JSON.stringify({ svg: decomposition.svg }))
  console.log(`${preset.name} preset saved to public/presets/${preset.id}.json (${decomposition.cached ? 'cache' : 'live Gemini'}).`)
}
