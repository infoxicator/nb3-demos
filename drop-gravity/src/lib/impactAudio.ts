export function createImpactAudio() {
  let audio: AudioContext | undefined
  let noise: AudioBuffer | undefined
  let enabled = false
  let lastImpact = -1

  return {
    async setEnabled(value: boolean) {
      enabled = value
      if (!value) return true
      try {
        audio ??= new AudioContext()
        if (audio.state !== 'running') await audio.resume()
        if (!noise) {
          noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.06), audio.sampleRate)
          const samples = noise.getChannelData(0)
          for (let i = 0; i < samples.length; i++) {
            samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 3
          }
        }
        return true
      } catch {
        enabled = false
        return false
      }
    },

    impact(strength: number, weight: number) {
      if (!enabled || !audio || !noise || audio.state !== 'running') return
      const now = audio.currentTime
      if (now - lastImpact < 0.055) return
      lastImpact = now

      const tone = audio.createOscillator()
      const thud = audio.createGain()
      tone.type = 'sine'
      const duration = 0.06 + weight * 0.105
      tone.frequency.setValueAtTime(240 - weight * 157 + strength * 26, now)
      tone.frequency.exponentialRampToValueAtTime(105 - weight * 60, now + duration)
      thud.gain.setValueAtTime(0.014 + strength * (0.035 + weight * 0.095), now)
      thud.gain.exponentialRampToValueAtTime(0.001, now + duration)
      tone.connect(thud).connect(audio.destination)

      const pop = audio.createBufferSource()
      const lowpass = audio.createBiquadFilter()
      const texture = audio.createGain()
      pop.buffer = noise
      lowpass.type = 'lowpass'
      lowpass.frequency.value = 600 + (1 - weight) * 2200 + strength * 570
      texture.gain.value = 0.018 + strength * (0.04 + (1 - weight) * 0.065)
      pop.connect(lowpass).connect(texture).connect(audio.destination)
      tone.start(now)
      tone.stop(now + duration + 0.02)
      pop.start(now)
    },

    destroy() {
      if (audio) void audio.close().catch(() => undefined)
    },
  }
}
