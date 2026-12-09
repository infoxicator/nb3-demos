import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')

const apps = [
  { name: 'nb3-landing', dir: 'landing', target: dist },
  { name: 'drop-gravity', dir: 'drop-gravity', target: resolve(dist, 'drop-gravity') },
  { name: 'inspect-reality', dir: 'inspect-reality', target: resolve(dist, 'inspect-reality') },
  { name: 'infinite-myst', dir: 'infinite-myst', target: resolve(dist, 'infinite-myst') },
]

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

for (const app of apps) {
  console.log(`\n==> Building ${app.name} (${app.dir})`)
  execFileSync('pnpm', ['--dir', resolve(root, app.dir), 'run', 'build'], {
    stdio: 'inherit',
    env: process.env,
  })
  mkdirSync(app.target, { recursive: true })
  cpSync(resolve(root, app.dir, 'dist'), app.target, { recursive: true })
}

console.log('\n==> Assembled unified dist/ at', dist)
