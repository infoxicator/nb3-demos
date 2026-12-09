# Verified Nano Banana 3 (`gemini-nano-banana-3`) REST API Contract

Live-verified on 2026-12-08 against Ruben's Google AI Studio key.

## Credentials (DO NOT HARDCODE OR COMMIT)
- Path: `/Users/ruben.casas@postman.com/Documents/infoxicator/nb3-demos/.env.local`
- Format: `GEMINI_API_KEY=...` (`chmod 600`, gitignored)
- Header: `x-goog-api-key: <GEMINI_API_KEY>`
- Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent`
- Interactions endpoint (also available): `https://generativelanguage.googleapis.com/v1beta/interactions` (supports `generation_config.image_config.task` values `'upscale'` and `'svg_layering'`)

## Important Gotchas (Live-Verified)
- Do **NOT** pass `imageOutputOptions` inside `generationConfig.imageConfig` on the Gemini Developer API (`v1beta`) — it returns `400 INVALID_ARGUMENT`.
- Do **NOT** leak or commit `GEMINI_API_KEY`. Always read it server-side (Node script or Vite/Node API proxy) from `process.env.GEMINI_API_KEY` with fallback to reading `/Users/ruben.casas@postman.com/Documents/infoxicator/nb3-demos/.env.local`.
- **Quota hygiene:** Cache all live NB3 responses to disk during development & testing. Keep live verification calls to **2–5 calls per project** (use the pre-fetched fixtures below while iterating).

## Verified Live Request Patterns

### 1. Layered Decomposition + Editable SVG (`task: "SVG_LAYERING"`)
One call splits ANY input image into a clean inpainted background PNG, semantically named RGBA foreground cutouts with exact `x/y/width/height` bounds, SVG drop-shadow filters, and live editable `<text>` elements.

```json
{
  "contents": [{
    "parts": [
      { "inlineData": { "mimeType": "image/jpeg", "data": "<BASE64>" } },
      { "text": "Convert this into a layered editable SVG with separate <g> groups for the clean inpainted background, individual movable foreground objects as transparent RGBA images, and live editable <text> elements." }
    ]
  }],
  "generationConfig": {
    "responseModalities": ["TEXT", "IMAGE"],
    "imageConfig": {
      "imageSize": "1K",
      "task": "SVG_LAYERING"
    }
  }
}
```

**Observed Response (`HTTP 200`, ~45–65s):**
- Returns multiple `candidates[0].content.parts`:
  - `inlineData` with `mimeType: "image/svg+xml"` (self-contained layered SVG)
  - `inlineData` with `mimeType: "image/png"` (flattened preview)
- **Observed SVG structure** (see real fixture `/Users/ruben.casas@postman.com/Documents/infoxicator/nb3-demos/probe/fixtures/svg_layering_0.svg`):
  - `<svg width="W" height="H" viewBox="0 0 W H">`
  - `<defs>`:
    - `@import` Google Fonts `<style>`
    - `<filter id="...">` drop shadows / glows
    - Named `<g id="subject-...">` wrapping `<image x="..." y="..." width="..." height="..." href="data:image/png;base64,..." />` (RGBA transparent cutouts!)
    - Named `<g id="title-...">` wrapping live `<text ...>` elements
  - Body layers in back-to-front paint order:
    - `<g id="layer-background"><image x="0" y="0" width="W" height="H" href="data:image/png;base64,..." /></g>` (clean inpainted background!)
    - `<g id="layer-subjects">...<use href="#subject-..." />...</g>`
    - `<g id="layer-typography">...<use href="#title-..." />...</g>`
- **Parser tip:** Because `<g>` elements in `<defs>` are referenced via `<use href="#id" />` (or `xlink:href`), resolve `#id` references when extracting layers for physics, DevTools inspection, or Three.js planes, and also handle direct inline `<image>` / `<text>` / `<path>` children in case another image doesn't use `<defs>/<use>`.

### 2. Native Transparent Cutout (`background: "TRANSPARENT"`)
```json
{
  "contents": [{
    "parts": [
      { "inlineData": { "mimeType": "image/jpeg", "data": "<BASE64>" } },
      { "text": "Isolate ONLY the main subject on a fully transparent RGBA background at its exact original position and scale." }
    ]
  }],
  "generationConfig": {
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "imageSize": "1K",
      "background": "TRANSPARENT"
    }
  }
}
```
**Observed Response (`HTTP 200`, ~9s):** `inlineData` with `mimeType: "image/png"` (true 4-channel RGBA PNG).

### 3. Camera-Space 3D Surface Normals
```json
{
  "contents": [{
    "parts": [
      { "inlineData": { "mimeType": "image/jpeg", "data": "<BASE64>" } },
      { "text": "Generate a pixel-aligned camera-space 3D surface normals map of this exact image using standard XYZ-to-RGB encoding (R=X, G=Y, B=Z mapped from [-1,1] to [0,255]). Keep exact alignment and composition." }
    ]
  }],
  "generationConfig": {
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "imageSize": "1K"
    }
  }
}
```
**Observed Response (`HTTP 200`, ~18s):** Pixel-aligned RGB normal map (`image/jpeg` or `image/png`, decode `normal = normalize(rgb * 2.0 - 1.0)`).

### 4. Monocular Depth Map
```json
{
  "contents": [{
    "parts": [
      { "inlineData": { "mimeType": "image/jpeg", "data": "<BASE64>" } },
      { "text": "Generate a pixel-aligned grayscale depth map of this exact image where closer surfaces are brighter (white = nearest) and farther surfaces are darker (black = farthest). Preserve exact alignment and silhouettes." }
    ]
  }],
  "generationConfig": {
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "imageSize": "1K"
    }
  }
}
```
**Observed Response (`HTTP 200`, ~20s):** Pixel-aligned grayscale depth map (bright = near, dark = far).

### 5. Spot Editing / Lighting Bake / Next-Room Generation
Send the current composite (or edited composite + instructions) as `inlineData` + natural-language instruction with `responseModalities: ["IMAGE"]` and `imageConfig: { imageSize: "1K" }` (or `"2K"`). Always handle both `image/png` and `image/jpeg` responses cleanly.

## Pre-Fetched Real Fixtures (Ready to Use Immediately)
Located in `/Users/ruben.casas@postman.com/Documents/infoxicator/nb3-demos/probe/fixtures/`:
- Source image: `/Users/ruben.casas@postman.com/Documents/infoxicator/infoxicator.com/public/images/posts/side-projects-i-dont-have-time/nano-banana-time-machine.jpeg`
- `svg_layering_0.svg` — real 6.2MB layered SVG with clean background + 3 RGBA cutouts + live `<text>`
- `svg_layering_1.png` — flattened composite preview
- `transparent_cutout_0.png` — real RGBA transparent subject cutout
- `normals_0.jpg` — real pixel-aligned 3D surface normal map
- `depth_0.jpg` — real pixel-aligned depth map
