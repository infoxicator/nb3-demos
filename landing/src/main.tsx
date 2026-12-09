import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const KEY_STORAGE = 'nb3-gemini-api-key'

type Primitive = 'SVG_LAYERING' | 'METRIC_DEPTH' | 'SURFACE_NORMALS' | 'LIGHTING_BAKE' | 'PORTALS'

interface DemoItem {
  index: string
  id: string
  name: string
  capability: string
  primitives: Primitive[]
  summary: string
  highlights: string[]
  preview: string
  href: string
  routeLabel: string
  cta: string
  external?: boolean
  status: string
  accent: 'mint' | 'banana' | 'cyan'
}

const PRIMITIVES: { id: Primitive; label: string }[] = [
  { id: 'SVG_LAYERING', label: 'SVG_LAYERING' },
  { id: 'METRIC_DEPTH', label: 'METRIC DEPTH' },
  { id: 'SURFACE_NORMALS', label: '3D NORMALS' },
  { id: 'LIGHTING_BAKE', label: 'LIGHTING BAKE' },
  { id: 'PORTALS', label: 'PORTALS' },
]

const DEMOS: DemoItem[] = [
  {
    index: '01',
    id: 'drop-gravity',
    name: 'DROP GRAVITY',
    capability: 'SVG_LAYERING + PHYSICS',
    primitives: ['SVG_LAYERING'],
    summary:
      'One Nano Banana 3 call splits any photo into a clean inpainted background plus transparent rigid-body cutouts. Drop gravity, fire cannons, trigger quakes, or toss objects in zero-G.',
    highlights: ['4 offline presets', 'Detected shelf surfaces', 'Live photo upload'],
    preview: '/previews/drop-gravity.jpg',
    href: '/drop-gravity/',
    routeLabel: '/drop-gravity',
    cta: 'Launch Instrument',
    status: 'HOSTED · LIVE',
    accent: 'mint',
  },
  {
    index: '02',
    id: 'inspect-reality',
    name: 'INSPECT REALITY',
    capability: 'SVG_LAYERING + BAKE',
    primitives: ['SVG_LAYERING', 'LIGHTING_BAKE'],
    summary:
      'Chrome DevTools for real photographs. Hover and select segmented objects, rewrite live SVG neon signs, run $0 console commands, then hit Bake Reality to harmonize shadows and reflections.',
    highlights: ['Elements + Console', 'Live SVG <text> edit', '1-click Bake pass'],
    preview: '/previews/inspect-reality.jpg',
    href: '/inspect-reality/',
    routeLabel: '/inspect-reality',
    cta: 'Launch Instrument',
    status: 'HOSTED · LIVE',
    accent: 'cyan',
  },
  {
    index: '03',
    id: 'infinite-myst',
    name: 'INFINITE MYST',
    capability: 'DEPTH + NORMALS + PORTALS',
    primitives: ['SVG_LAYERING', 'METRIC_DEPTH', 'SURFACE_NORMALS', 'PORTALS'],
    summary:
      'Step inside any photo as a non-tearing 2.5D Three.js diorama built from decomposed planes, metric depth, and normals. Click any archway or doorway to generate and warp into the next room.',
    highlights: ['3D cutaway orbit', 'Depth + Normals X-Ray', 'Portal chaining'],
    preview: '/previews/infinite-myst.jpg',
    href: '/infinite-myst/',
    routeLabel: '/infinite-myst',
    cta: 'Launch Instrument',
    status: 'HOSTED · LIVE',
    accent: 'mint',
  },
  {
    index: '04',
    id: 'torch-mode',
    name: 'TORCH MODE',
    capability: 'NORMALS + DEPTH + WEBGL',
    primitives: ['METRIC_DEPTH', 'SURFACE_NORMALS'],
    summary:
      'Build-time Nano Banana 3 surface normals and depth maps powering a zero-runtime-cost 3D relighting theme across infoxicator.com — illuminating both images and the entire site in real time.',
    highlights: ['1 shared WebGL context', 'Whole-site flashlight', '$0 runtime inference'],
    preview: '/previews/torch-mode.jpg',
    href: 'https://infoxicator.com/projects',
    routeLabel: 'infoxicator.com/projects',
    cta: 'Open on infoxicator.com',
    external: true,
    status: 'EXTERNAL · PERSONAL SITE',
    accent: 'banana',
  },
]

function BananaMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12.8 1.4 15 2.5l-.9 2 .4 2.3c-.2 3.7-3.2 6.9-7.3 7.4-2.2.2-4.4-.6-5.9-1.9l.5-1.6c3.8.8 7.3-.7 9.2-3.9l.8-2.6Zm-.3 5.9c-1.4 2.7-4 4.5-7 5.1 3.5.2 6.8-2 7.6-5Z"
      />
    </svg>
  )
}

function App() {
  const [filter, setFilter] = useState<Primitive | null>(null)
  const [keyOpen, setKeyOpen] = useState(false)
  const [savedKey, setSavedKey] = useState('')
  const [draftKey, setDraftKey] = useState('')
  const [revealKey, setRevealKey] = useState(false)

  useEffect(() => {
    try {
      const existing = localStorage.getItem(KEY_STORAGE)?.trim() ?? ''
      setSavedKey(existing)
      setDraftKey(existing)
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setKeyOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function saveApiKey() {
    const cleaned = draftKey.trim()
    try {
      if (cleaned) localStorage.setItem(KEY_STORAGE, cleaned)
      else localStorage.removeItem(KEY_STORAGE)
    } catch {
      // Ignore storage errors.
    }
    setSavedKey(cleaned)
    setKeyOpen(false)
  }

  function clearApiKey() {
    try {
      localStorage.removeItem(KEY_STORAGE)
    } catch {
      // Ignore storage errors.
    }
    setSavedKey('')
    setDraftKey('')
  }

  const hasKey = Boolean(savedKey)

  return (
    <div className="studio-grid-bg min-h-dvh flex flex-col">
      {/* Shared NB3 Studio Header (48px) */}
      <header className="sticky top-0 z-30 h-12 border-b border-[var(--nb3-border)] bg-[var(--nb3-surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[rgba(255,225,53,0.35)] bg-[var(--nb3-surface-2)] text-[var(--nb3-banana)]">
              <BananaMark size={15} />
            </span>
            <span className="font-mono-tech text-[11px] tracking-[0.1em] text-[var(--nb3-ink-dim)]">
              NB3 LAB <span className="text-[var(--nb3-border-strong)]">//</span>
            </span>
            <span className="truncate text-[13px] font-bold tracking-[-0.02em] text-[var(--nb3-ink)]">
              DEMO SUITE
            </span>
            <span className="hidden md:inline-flex items-center rounded border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-1.5 py-0.5 font-mono-tech text-[10px] tracking-[0.08em] text-[var(--nb3-ink-muted)]">
              GEMINI NANO BANANA 3
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-2 rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2.5 py-1 font-mono-tech text-[10px] tracking-[0.08em] text-[var(--nb3-ink-muted)]">
            <span className="led led-mint" />
            <span>04 INSTRUMENTS · ZERO-LATENCY PRESETS</span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="https://infoxicator.com"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex h-7 items-center gap-1 rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2.5 font-mono-tech text-[11px] text-[var(--nb3-ink-muted)] hover:border-[var(--nb3-border-strong)] hover:text-[var(--nb3-ink)] transition-colors"
            >
              infoxicator.com
              <span aria-hidden="true">↗</span>
            </a>
            <a
              href="https://github.com/infoxicator/nb3-demos"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2.5 font-mono-tech text-[11px] text-[var(--nb3-ink-muted)] hover:border-[var(--nb3-border-strong)] hover:text-[var(--nb3-ink)] transition-colors"
            >
              GitHub
              <span aria-hidden="true">↗</span>
            </a>
            <button
              type="button"
              onClick={() => setKeyOpen(true)}
              className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--nb3-border-strong)] bg-[var(--nb3-surface-2)] px-2.5 font-mono-tech text-[11px] text-[var(--nb3-ink)] hover:border-[rgba(255,225,53,0.55)] transition-colors"
              title="Optional: set your Gemini API key for live photo uploads, lighting bakes, and custom portals"
            >
              <span className={`led ${hasKey ? 'led-mint' : 'led-banana'}`} />
              <span>{hasKey ? 'BYOK READY' : 'API KEY'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Lab Stage */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
        {/* Compact Technical Title & Primitive Filter Strip */}
        <section className="flex flex-col gap-3 border-b border-[var(--nb3-border)] pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-mono-tech text-[10px] tracking-[0.14em] text-[var(--nb3-banana)]">
              <span>RELEASE 2026.12</span>
              <span className="text-[var(--nb3-ink-dim)]">/</span>
              <span className="text-[var(--nb3-ink-muted)]">BY RUBEN CASAS (@INFOXICATOR)</span>
            </div>
            <h1 className="text-2xl font-bold tracking-[-0.03em] text-[var(--nb3-ink)] sm:text-[28px]">
              Nano Banana 3 Creative Instruments
            </h1>
            <p className="max-w-2xl text-[13px] leading-relaxed text-[var(--nb3-ink-muted)]">
              Three interactive demos hosted right here under one domain plus Torch Mode on{' '}
              <a
                href="https://infoxicator.com/projects"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--nb3-ink)] underline decoration-[rgba(255,225,53,0.45)] underline-offset-3 hover:text-[var(--nb3-banana)]"
              >
                infoxicator.com
              </a>
              . Every preset runs instantly offline — add an optional Gemini API key to upload your own photos or open custom portals.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by Nano Banana 3 primitive">
            <span className="mr-1 font-mono-tech text-[10px] tracking-[0.12em] text-[var(--nb3-ink-dim)]">
              PRIMITIVE:
            </span>
            <button
              type="button"
              onClick={() => setFilter(null)}
              aria-pressed={filter === null}
              className={`cursor-pointer rounded-md border px-2 py-1 font-mono-tech text-[10px] tracking-[0.08em] transition-colors ${
                filter === null
                  ? 'border-[rgba(255,225,53,0.5)] bg-[var(--nb3-surface-3)] text-[var(--nb3-banana)]'
                  : 'border-[var(--nb3-border)] bg-[var(--nb3-surface)] text-[var(--nb3-ink-muted)] hover:border-[var(--nb3-border-strong)] hover:text-[var(--nb3-ink)]'
              }`}
            >
              ALL (04)
            </button>
            {PRIMITIVES.map(primitive => {
              const active = filter === primitive.id
              return (
                <button
                  key={primitive.id}
                  type="button"
                  onClick={() => setFilter(active ? null : primitive.id)}
                  aria-pressed={active}
                  className={`cursor-pointer rounded-md border px-2 py-1 font-mono-tech text-[10px] tracking-[0.08em] transition-colors ${
                    active
                      ? 'border-[rgba(255,225,53,0.5)] bg-[var(--nb3-surface-3)] text-[var(--nb3-banana)]'
                      : 'border-[var(--nb3-border)] bg-[var(--nb3-surface)] text-[var(--nb3-ink-muted)] hover:border-[var(--nb3-border-strong)] hover:text-[var(--nb3-ink)]'
                  }`}
                >
                  {primitive.label}
                </button>
              )
            })}
          </div>
        </section>

        {/* 2x2 Precision Instrument Grid */}
        <section
          aria-label="Nano Banana 3 Demos"
          className="grid flex-1 grid-cols-1 gap-4 md:grid-cols-2"
        >
          {DEMOS.map(demo => {
            const matches = filter === null || demo.primitives.includes(demo.primitives.find(p => p === filter)!)
            const dimmed = filter !== null && !matches
            const highlighted = filter !== null && matches
            const linkProps = demo.external
              ? { target: '_blank' as const, rel: 'noopener noreferrer' }
              : {}

            return (
              <article
                key={demo.id}
                data-dimmed={dimmed}
                data-highlighted={highlighted}
                className="studio-card flex flex-col p-3.5 sm:p-4"
              >
                {/* Card Top Strip */}
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-tech text-[11px] font-semibold tracking-[0.08em] text-[var(--nb3-banana)]">
                      {demo.index}
                    </span>
                    <span className="text-[var(--nb3-ink-dim)]">·</span>
                    <h2 className="truncate text-[16px] font-bold tracking-[-0.02em] text-[var(--nb3-ink)]">
                      {demo.name}
                    </h2>
                  </div>
                  <span className="shrink-0 rounded border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2 py-0.5 font-mono-tech text-[10px] tracking-[0.08em] text-[var(--nb3-ink-muted)]">
                    {demo.capability}
                  </span>
                </div>

                {/* Registration-Framed Preview */}
                <a
                  href={demo.href}
                  {...linkProps}
                  className="reg-frame group block aspect-[16/9] w-full"
                  aria-label={`Open ${demo.name}`}
                >
                  <div className="reg-corners" />
                  <img
                    src={demo.preview}
                    alt={`${demo.name} live interface screenshot`}
                    loading={demo.index === '01' || demo.index === '02' ? 'eager' : 'lazy'}
                    className="h-full w-full object-cover object-center"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#09090B]/90 via-[#09090B]/30 to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded border border-white/15 bg-[#09090B]/85 px-2 py-0.5 font-mono-tech text-[10px] tracking-[0.08em] text-[var(--nb3-ink)] backdrop-blur-sm">
                      <span
                        className={`led ${
                          demo.accent === 'mint'
                            ? 'led-mint'
                            : demo.accent === 'cyan'
                              ? 'led-cyan'
                              : 'led-banana'
                        }`}
                      />
                      {demo.status}
                    </span>
                    <span className="rounded border border-white/15 bg-[#09090B]/85 px-2 py-0.5 font-mono-tech text-[10px] text-[var(--nb3-ink-muted)] backdrop-blur-sm">
                      {demo.routeLabel}
                    </span>
                  </div>
                </a>

                {/* Copy & Action Footer */}
                <div className="mt-3 flex flex-1 flex-col justify-between gap-3">
                  <p className="text-[13px] leading-relaxed text-[var(--nb3-ink-muted)]">
                    {demo.summary}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nb3-border)] pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {demo.highlights.map(item => (
                        <span
                          key={item}
                          className="rounded border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--nb3-ink-muted)]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>

                    <a
                      href={demo.href}
                      {...linkProps}
                      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[12px] font-bold tracking-[-0.01em] ${
                        demo.external ? 'trigger-outline' : 'trigger-banana'
                      }`}
                    >
                      <span>{demo.cta}</span>
                      <span aria-hidden="true">{demo.external ? '↗' : '→'}</span>
                    </a>
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      </main>

      {/* Shared Bottom Telemetry Strip (28px) */}
      <footer className="border-t border-[var(--nb3-border)] bg-[var(--nb3-surface)]">
        <div className="mx-auto flex min-h-7 max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-1.5 font-mono-tech text-[10px] tracking-[0.08em] text-[var(--nb3-ink-dim)] sm:px-6">
          <div className="flex items-center gap-2 text-[var(--nb3-ink-muted)]">
            <span className={`led ${hasKey ? 'led-mint' : 'led-banana'}`} />
            <span>
              {hasKey
                ? 'BYOK KEY STORED LOCALLY · LIVE UPLOADS & PORTALS ENABLED'
                : 'PRESET MODE ACTIVE · ALL BUILT-IN SCENES RUN WITH ZERO API KEY'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>SINGLE DOMAIN · NB3-DEMOS.VERCEL.APP</span>
            <span className="hidden sm:inline">/</span>
            <a
              href="https://x.com/Infoxicador"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline text-[var(--nb3-ink-muted)] hover:text-[var(--nb3-banana)] transition-colors"
            >
              @INFOXICATOR
            </a>
          </div>
        </div>
      </footer>

      {/* Shared BYOK API Key Modal */}
      {keyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="byok-title"
          onClick={event => {
            if (event.target === event.currentTarget) setKeyOpen(false)
          }}
        >
          <div className="w-full max-w-md rounded-lg border border-[var(--nb3-border-strong)] bg-[var(--nb3-surface)] p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--nb3-border)] pb-3">
              <div className="flex items-center gap-2">
                <span className={`led ${hasKey ? 'led-mint' : 'led-banana'}`} />
                <h2 id="byok-title" className="text-[14px] font-bold tracking-[-0.01em] text-[var(--nb3-ink)]">
                  Gemini API Key (Optional BYOK)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setKeyOpen(false)}
                className="cursor-pointer rounded border border-[var(--nb3-border)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--nb3-ink-muted)] hover:text-[var(--nb3-ink)]"
              >
                ESC
              </button>
            </div>

            <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--nb3-ink-muted)]">
              All built-in presets across Drop Gravity, Inspect Reality, and Infinite Myst work immediately with no key.
              Add a Google AI Studio <code className="font-mono-tech text-[var(--nb3-ink)]">GEMINI_API_KEY</code> to
              upload your own photos, run Bake Reality passes, or open custom Infinite Myst portals.
            </p>

            <label className="mt-4 block">
              <span className="font-mono-tech text-[10px] tracking-[0.12em] text-[var(--nb3-ink-muted)]">
                GOOGLE AI STUDIO KEY
              </span>
              <div className="mt-1.5 flex gap-2">
                <input
                  type={revealKey ? 'text' : 'password'}
                  value={draftKey}
                  onChange={event => setDraftKey(event.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 flex-1 rounded-md border border-[var(--nb3-border-strong)] bg-[var(--nb3-bg)] px-3 font-mono-tech text-[12px] text-[var(--nb3-ink)] placeholder:text-[var(--nb3-ink-dim)] focus:border-[var(--nb3-banana)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setRevealKey(value => !value)}
                  className="h-9 cursor-pointer rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-2.5 font-mono-tech text-[10px] text-[var(--nb3-ink-muted)] hover:text-[var(--nb3-ink)]"
                >
                  {revealKey ? 'HIDE' : 'SHOW'}
                </button>
              </div>
            </label>

            <p className="mt-2 font-mono-tech text-[10px] leading-relaxed text-[var(--nb3-ink-dim)]">
              Saved only in this browser&apos;s localStorage and shared across /drop-gravity, /inspect-reality, and /infinite-myst via the x-gemini-api-key request header.
            </p>

            <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--nb3-border)] pt-3">
              <button
                type="button"
                onClick={clearApiKey}
                disabled={!savedKey && !draftKey}
                className="h-8 cursor-pointer rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-3 font-mono-tech text-[11px] text-[var(--nb3-ink-muted)] hover:border-[var(--nb3-orange)] hover:text-[var(--nb3-orange)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Clear
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setKeyOpen(false)}
                  className="h-8 cursor-pointer rounded-md border border-[var(--nb3-border)] bg-[var(--nb3-surface-2)] px-3 text-[12px] text-[var(--nb3-ink-muted)] hover:text-[var(--nb3-ink)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveApiKey}
                  className="trigger-banana h-8 cursor-pointer rounded-md px-3.5 text-[12px] font-bold"
                >
                  Save Key
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
