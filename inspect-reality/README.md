# Inspect Reality

A photo editor with a DevTools-style Elements tree, live CSS controls, and a Gemini lighting pass.

The studio uses the NB3 LAB obsidian and banana-yellow palette, with bundled Space Grotesk and JetBrains Mono. Canvas inspection and the box model use cyan.

## Run

Use Node 20.19+ or 22.12+ and pnpm.

```sh
pnpm install --store-dir .pnpm-store
pnpm dev
```

Open the loopback address Vite prints. Neon Café, Time Machine, and Weather Agent open locally without a Gemini request. Photo upload and Bake Reality use `GEMINI_API_KEY` from the server environment or the sibling `../.env.local` file. API clients can supply an `x-gemini-api-key` override for an individual request.

Inspect a layer by hovering over the photo or selecting its tree row. Drag it to move it, drag a corner to scale, or drag the round handle to rotate. Double-click a text row to edit it. Use **H** to toggle visibility and **Delete** to hide the selected layer. Hidden layers can be restored from the tree. **⌘⇧C** or **Ctrl+Shift+C** toggles photo inspection. **Demo Edit** applies a set of edits to Neon Café or Time Machine. The **Console** records scene edits and runs supported commands on the selected element, including `$0.remove()`, `$0.textContent = "AFTER HOURS"`, `$0.style.filter = "hue-rotate(120deg)"`, and `await reality.bakeLighting()`. The prompt interprets these commands through the editor’s scene state.

**Bake Reality** opens a draggable before/after comparison. Press **Space** to toggle full before and after views. **Keep Baked** applies the finished image to the viewport, **Restore layers** restores the editable work, and **Download PNG** saves the render.

Drag horizontally on **left**, **top**, **opacity**, **font-size**, **rotate**, and **hue-rotate** to scrub their values. Use **⌘Z / ⌘⇧Z** or **Ctrl+Z / Ctrl+Shift+Z** for scene history. A continuous drag counts as one edit. **Reality Hacks** offers Neon Vespa or Cyber Shift, Giant Mode, Thanos Snap, and Reset Scene. Reset Scene is undoable.

## Architecture

- **React, TypeScript, Tailwind and Vite.** The scene parser resolves SVG group references and extracts embedded bitmaps, text, and basic vector shapes. The viewport, Console and inspector share the same scene state. Hit tests on cutouts sample their alpha channel. Supported native SVG filters are preserved, and the bundled Montserrat and Quicksand faces are embedded in PNG export.
- **SVG to offscreen canvas.** Bake serializes the visible scene and captures the current animation pose into a PNG. The request includes a short summary of the changed layers.
- **Node API in Vite middleware.** The upload and bake routes follow the verified NB3 REST contract. Successful results are cached under `.nb3-cache/`, keyed by credential and request. In-flight duplicates share the same request. The service binds to loopback. See [API.md](API.md).
- **Presets.** Neon Café was generated as a photo by Gemini and decomposed in a second call. It includes live storefront and OPEN text, independent Vespa, cup and plant cutouts, and an inpainted background. Time Machine comes from the supplied SVG fixture. Weather Agent comes from a live SVG_LAYERING response to the supplied demo JPEG.

## Verify

```sh
pnpm build
pnpm exec tsc --noEmit
pnpm dev --port 5174 --strictPort
```

With Vite running, run `pnpm verify` in a second terminal. It uses local Chrome on macOS when available and otherwise uses Playwright Chromium. Set `REALITY_CHROME` to use another Chrome executable. `REALITY_SKIP_BAKE=1 pnpm verify` skips the lighting request. The suite bakes the edited Neon Café scene and checks the curtain, keyboard toggle, PNG download, and layer restoration. The Weather Agent upload check uses the original JPEG and its seeded disk cache when present. Screenshots are written under `verification/`.

For the two-size studio regression, run `NB3_CACHE_ONLY=1 pnpm dev --port 5175 --strictPort` and then `pnpm verify:r2`. Cache-only mode prevents live Gemini requests, and the suite checks for a cached Neon Café bake response at both sizes. It writes the four `r2-*.png` screenshots at 1440×900.

Gemini determines the quality of the inpainted pixels, the available cutouts, and how closely the bake preserves composition. The editor supports embedded raster assets, ordinary SVG shapes, and editable text with local fonts. The supplied assets retain their bundled typefaces and supported glow and shadow primitives. Unsupported SVG effects and external assets may be simplified.
