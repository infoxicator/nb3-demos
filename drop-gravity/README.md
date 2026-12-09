# NB3 LAB // 01 · Drop Gravity

Run the demo with Node 24 and pnpm.

```sh
pnpm install
pnpm dev
```

Open the URL printed by Vite. Cozy Desk Chaos, Neon Shelf, Vinyl Studio, and Paris Bakery open from bundled assets, including the photos, and work without a Gemini key. The file picker and photo drop zone start an upload job while the stage stays playable. The stage header shows progress and offers cancellation. Completed photos are added to the preset rail for the current session. Use **Load Photo** or the new preset chip to open one.

## Pipeline

- Vite dev and preview serve the app at `/drop-gravity/` and handle `POST /api/drop-gravity/decompose`. Vercel uses that same API path. Send raw photo bytes with the image MIME type as `Content-Type`. The standard JSON response includes the SVG and a `cached` flag. Send `Accept: application/x-ndjson` for live `stage` events followed by a `result` or `error` event. Requests may override server credentials with `x-gemini-api-key`. Otherwise the local server uses `GEMINI_API_KEY` from the process or the NB3 LAB root `.env.local`. On Vercel, set it in the project environment.
- Gemini's successful upstream responses are cached in the ignored `.cache/nb3/` directory. The content and credential determine the cache entry. Identical in-flight requests share an upstream call.
- `src/lib/svgLayerParser.ts` resolves local SVG references and renders each layer separately. The inpainted background stays fixed. Foreground artwork and text become alpha-trimmed canvases and compound collision parts. Optional depth maps can contribute each sprite's median depth to its physical properties. Edge-bleeding images clip to the SVG viewport, while their contact geometry starts slightly inside the frame.
- `src/lib/physicsEngine.ts` uses Matter.js for collisions, gravity, impulses, and pointer springs. The studio has a 360° gravity pad, Slingshot, Cannon, and Vortex tools, 0.35× slow motion, and opt-in procedural impact audio. The layer dock can highlight, pop, or pin each cutout. Reassemble returns each body along a spring-damped arc and restores the original photo.

Cozy Desk Chaos is the default preset. Each of the four sets uses a generated photograph and a layered decomposition, with the raw Gemini responses cached under `.cache/nb3/<preset>/`. Neon Shelf has seven collector props on two dark-wood shelves. Vinyl Studio has eight props on two ash shelves. Paris Bakery has seven props on two brass tiers and a marble counter. The retired poster presets remain under `fixtures/posters/` for sizing and upload regressions. Tokyo Counter is archived under `fixtures/retired/`.

## Verification

```sh
pnpm build
pnpm exec tsc --noEmit
node scripts/verify-decompose.mjs
pnpm exec playwright install chromium
pnpm verify
node scripts/verify-uploads.mjs
node scripts/verify-surfaces.mjs
```

The decomposition check uses the Fluffy photo, generates it if absent from the local cache, and verifies replay. Run `pnpm verify` with the dev server running on port 5173 and after the decomposition check. Set `DEMO_URL` for a different dev URL or `CHROMIUM_EXECUTABLE` to use an installed Chrome. Playwright checks the full studio at 1440×900 and 1280×800 and saves both screenshot sets under `verification/`.

## World surfaces

Press **L** to cycle **Shelves + Floor**, **Floor Only**, and **Frame**. The yellow Drop Gravity trigger gives supported props a lateral nudge. Hitboxes show the alpha-derived compound parts and the enabled surface segments. The lower frame remains a boundary in every mode.

`POST /api/drop-gravity/detect-surfaces` takes raw bytes of an already-inpainted background with its image `Content-Type`. It returns normalized `surfaces` and a `cached` flag. The decomposition endpoint runs the same cached Gemini 3.1 Flash-Lite scan automatically on the embedded clean background and adds `surfaces` and `surfaceStatus` to the response. If the scan is unavailable, the layered photo still plays with frame boundaries.

The four presets bundle visually checked surface maps. Paris Bakery adds two brass tier ledges matched to the image where the detector found only the marble counter and checkered floor. The raw scan results are cached under `.cache/nb3/surfaces/`.

Run `node scripts/verify-surfaces.mjs` with the dev server running to audit sprite sizing, physical contacts, surface modes, and reassembly on both desktop viewports.
