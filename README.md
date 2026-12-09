# NB3 LAB — Nano Banana 3 Demos

A unified showcase of four interactive **Gemini Nano Banana 3** (`gemini-nano-banana-3`) experiments built by [Ruben Casas (@infoxicator)](https://infoxicator.com).

Live suite: **[https://nb3-demos.vercel.app](https://nb3-demos.vercel.app)**

## Instruments

| # | Demo | Route | NB3 Primitives |
|---|---|---|---|
| `01` | **Drop Gravity** | `/drop-gravity/` | `SVG_LAYERING` + Matter.js physics + surface detection |
| `02` | **Inspect Reality** | `/inspect-reality/` | `SVG_LAYERING` + live `<text>` DOM + Lighting Bake |
| `03` | **Infinite Myst** | `/infinite-myst/` | `SVG_LAYERING` + metric depth + 3D normals + portal chaining |
| `04` | **Torch Mode** | [infoxicator.com/projects](https://infoxicator.com/projects) | Build-time 3D surface normals + depth + shared WebGL shader |

## Offline Presets + Optional BYOK

Every built-in preset works immediately with **zero API key** and zero runtime inference cost.

To upload your own photos, run Bake Reality passes, or open custom Infinite Myst portals:
- Click **API KEY** on the landing page (stored in `localStorage` only and sent via `x-gemini-api-key`), **or**
- Set `GEMINI_API_KEY` in `.env.local` (locally) or in your Vercel project environment variables.

## Local Development

```bash
pnpm install
pnpm run build
```

Run any individual app in dev mode:

```bash
pnpm dev:landing
pnpm dev:drop-gravity
pnpm dev:inspect-reality
pnpm dev:infinite-myst
```
