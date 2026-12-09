# NB3 LAB — Unified Nano Banana 3 Visual Design System

All standalone demos in `nb3-demos/` MUST share this exact bespoke creative-instrument identity so they look like **one iconic, cohesive studio release** for Nano Banana 3 (think **Teenage Engineering hardware × Google DeepMind visual lab × Swiss technical print**).

## Anti-Slop Mandate (Strict)
- **NO** generic SaaS landing pages (no huge H1 headlines + subtitle wasting the top 250px of the screen).
- **NO** generic white/cream rounded Tailwind cards (`bg-white rounded-2xl shadow-sm`) or generic purple AI gradients (`from-purple-500 to-indigo-500`).
- **NO** wasted page scroll — every demo is a **full-viewport (`h-dvh overflow-hidden`) precision creative instrument** where the live photo/3D canvas commands **75–85% of the viewport**.
- **NO** generic copy like "Photo Playground" or "Try a preset" — use crisp studio instrumentation nomenclature (`NB3 LAB // 01`, `PRESETS`, `LAYERS`, `TELEMETRY`, `LIVE API`).

## Shared Color Tokens
```css
:root {
  /* Matte Studio Hardware Surfaces */
  --nb3-bg: #09090B;            /* Deep matte obsidian canvas */
  --nb3-surface: #111115;       /* Docked instrument panels / topbar */
  --nb3-surface-2: #18181E;     /* Raised switches / inputs / hover */
  --nb3-surface-3: #22222B;     /* Active pill / pressed control */

  /* Hairline Precision Borders */
  --nb3-border: rgba(255, 255, 255, 0.09);
  --nb3-border-strong: rgba(255, 255, 255, 0.18);

  /* Typography */
  --nb3-ink: #F5F4EF;           /* Warm studio chalk */
  --nb3-ink-muted: #98968E;     /* Secondary labels */
  --nb3-ink-dim: #5D5B55;       /* Telemetry / keycaps / rulers */

  /* Signature Nano Banana 3 Accents */
  --nb3-banana: #FFE135;        /* Primary Acid Banana Yellow (CTA / active LED / highlight) */
  --nb3-banana-hover: #FFEA66;
  --nb3-banana-ink: #09090B;    /* Crisp black text on banana yellow */
  --nb3-orange: #FF5A1F;        /* Safety Orange (live/recording/warning/reset pulse) */
  --nb3-mint: #00E5A0;          /* Lab Mint (verified/cached/intact status) */
  --nb3-cyan: #38BDF8;          /* Precision Inspector / DevTools highlight */
}
```

## Shared Typography (Load via Google Fonts in `index.html`)
- **Display / UI:** `'Space Grotesk', system-ui, sans-serif` (tight tracking `-0.025em` on titles, crisp `500–700` weights)
- **Technical / Mono:** `'JetBrains Mono', ui-monospace, monospace` (for `10px–12px` uppercase tracked labels `letter-spacing: 0.08em`, keycap hints, live FPS/coords/layer counts, CSS/DOM trees, and status LEDs)

## Shared Top Studio Bar (`48px` height, `border-b border-white/10`)
Every demo opens with the **exact same studio header grammar**:
1. **Left — Lab Identity Mark:**
   - Crisp `24×24` custom SVG geometric Nano Banana 3 mark in `#FFE135` on `#18181E` square-rounded (`rounded-md`) badge with `1px` border.
   - Mono tag: `NB3 LAB` (dim) `/` **`01 · DROP GRAVITY`** (or `02 · INSPECT REALITY`, `03 · INFINITE MYST`) in bold `Space Grotesk`.
   - Micro capability badge in mono: e.g. `SVG_LAYERING + PHYSICS` / `SVG_LAYERING + BAKE` / `DEPTH + NORMALS + PORTALS`.
2. **Center — Compact Segmented Preset Switcher:**
   - Tight hardware-style segmented rail (`bg-[#18181E] border border-white/10 p-0.5 rounded-md`) with crisp active `#FFE135` dot or raised `#22222B` tab.
3. **Right — Action Cluster:**
   - Crisp ghost/bordered `Upload Photo` button (`border-white/15 bg-[#18181E] hover:border-[#FFE135]/50`) + optional Settings/BYOK icon button + **Primary Banana Yellow (`#FFE135` bg, `#09090B` bold text) Hardware Trigger** with tactile bottom bevel/shadow (`shadow-[0_0_24px_rgba(255,225,53,0.22)]`) and keyboard shortcut keycap (`[SPACE]`, etc.).

## Shared Viewport Stage Craft
- Subtle dark studio dot/crosshair technical backdrop (`radial-gradient(rgba(255,255,255,0.06) 1px, transparent 1px)` at `20px` spacing).
- Precision corner registration marks (`L`-shaped `10px` hairlines in `rgba(255,225,53,0.35)` or `rgba(255,255,255,0.22)`) around the active artwork frame.
- Crisp bottom status strip (`28px` height) with live LED dot (`#00E5A0` INTACT / `#FFE135` ACTIVE / `#FF5A1F` LIVE API), real-time telemetry (layer count, dimensions, mode, FPS/gravity), and subtle mono keycap legend.

## Hardware Tactility & Micro-Details
- Buttons feel like **precision studio switches**: `rounded-md` (6px, NOT bubbly `rounded-full` consumer pills), `1px` crisp borders, subtle active indicator LEDs (`w-1.5 h-1.5 rounded-full bg-[#FFE135] shadow-[0_0_8px_#FFE135]`), uppercase tracked micro-headers (`10px JetBrains Mono`, `tracking-[0.12em]`, `text-[#98968E]`).
- Every interactive control must have immediate visual feedback, crisp focus states, and zero clipped text or scrollbars cutting off controls at `1440×900` and `1280×800`.
