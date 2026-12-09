import type { Vector } from 'matter-js'

const colors = ['#FFE135', '#00E5A0', '#FF5A1F', '#38BDF8', '#f9b7e1', '#ed9f58', '#a9aaeb', '#edf2bf']

export const layerColor = (index: number) => colors[index % colors.length]

type Particle = { x: number; y: number; vx: number; vy: number; age: number; life: number; color: string; size: number }

export function createEffects(scale: number) {
  const particles: Particle[] = []
  let shake = 0

  return {
    impact(point: Vector, strength: number, color: string) {
      shake = Math.min(7, shake + strength * 5.8)
      const count = Math.min(9, 2 + Math.round(strength * 8))
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2
        const speed = (0.8 + Math.random() * 5) * (0.5 + strength) * scale
        particles.push({
          x: point.x, y: point.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          age: 0, life: 12 + Math.random() * 14, color: i % 3 === 0 ? '#FFE135' : color,
          size: 0.8 + Math.random() * 1.5,
        })
      }
      if (particles.length > 100) particles.splice(0, particles.length - 100)
    },
    step() {
      shake *= 0.77
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.age++
        if (p.age >= p.life) {
          particles.splice(i, 1)
          continue
        }
        p.x += p.vx
        p.y += p.vy
        p.vy += 0.11 * scale
        p.vx *= 0.96
      }
    },
    offset(time: number): Vector {
      return { x: Math.sin(time * 0.094) * shake * scale, y: Math.cos(time * 0.117) * shake * scale * 0.7 }
    },
    draw(context: CanvasRenderingContext2D) {
      context.save()
      context.lineCap = 'round'
      for (const p of particles) {
        context.globalAlpha = (1 - p.age / p.life) ** 0.8
        context.strokeStyle = p.color
        context.lineWidth = p.size * scale
        context.beginPath()
        context.moveTo(p.x - p.vx * 1.25, p.y - p.vy * 1.25)
        context.lineTo(p.x, p.y)
        context.stroke()
      }
      context.restore()
    },
    clear() {
      particles.length = 0
      shake = 0
    },
  }
}
