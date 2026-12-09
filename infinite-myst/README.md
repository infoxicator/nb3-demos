# NB3 LAB / 03 · Infinite Myst

Open a photograph as a Three.js scene, then click a point in the viewfinder to cross into the next room.

## Run locally

Requires Node.js 20.19+ or 22.12+ and pnpm.

```sh
pnpm install
pnpm dev
```

Click the amber arch in **Lantern Alley** or the open door in **Glasshouse**. Both passages and their destinations work offline while the local app is running. Click another point to generate a new room. **Optional direction** lets you steer that generation before clicking.

Use the breadcrumb or room map to revisit rooms. The world switcher remembers each world's current room and graph in the current tab. **Open Image** starts a new graph from a photo or drawing. Live generations use `GEMINI_API_KEY` from the server environment or `../.env.local`. You can also supply a key for the session in **Settings**.

Move with WASD or the arrow keys, or peek with the pointer. **C** toggles **3D Cutaway**. Above 20% layer separation, drag the viewfinder to orbit the layers. A click still crosses the portal.

## Verify

Run `pnpm build`, `pnpm exec tsc --noEmit`, and `pnpm exec playwright install chromium`. Start `NB3_LIVE_LIMIT=0 pnpm dev --port 5176` in one terminal, then run `pnpm verify` in another. Use `VERIFY_SHOWCASE_ONLY=1 pnpm verify` on a checkout without the private NB3 cache. The suite checks click-through behavior at 1440×900 and 1280×800 and writes screenshots to `verification/`.

`node verification/build-showcase.mjs lantern-alley` or `node verification/build-showcase.mjs glasshouse` rebuilds that preset through the app’s API. Each bake budgets three NB3 requests for the layered entrance and three for the connected image and its depth and normal maps.

## Preset image prompts

The entrance photographs use the built-in ImageGen tool.

- **Lantern Alley**. Original stock architectural photograph, landscape 3:2, for a point-and-click walk-through demo. A rain-wet cobblestone lane in a quiet historic city at dusk, viewed at eye level, a single tall clearly open sandstone arch directly ahead around the center of the frame, with an inviting warm amber lantern visible inside and a second courtyard only partially visible beyond. Dark café chair and planters for foreground parallax. Restrained blue-gray dusk and warm light, plausible textures, professional architecture photography, physically coherent perspective. Show the full unblocked arch entrance. No people, text, signs, watermarks, glowing portal effects, typography, or borders.
- **Glasshouse**. Original premium travel stock photograph for a click-through portal demo, landscape 3:2. A lush glass conservatory viewed from its entrance in soft morning sunshine. A path leads to one clearly open central wrought-iron and glass door, with a glimpse of a tropical fern garden beyond. Large potted leaves and terracotta planters frame the opening without blocking it. Authentic greens, stone paving, leaf shadows, light mist, eye-level architectural photography, and realistic optics. Show the full doorway. No people, text, watermarks, borders, or special effects.
