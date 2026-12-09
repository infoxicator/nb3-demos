import { readFile, writeFile } from 'node:fs/promises'
import { generate } from './nb3.mjs'

const path = process.argv[2]
if (!path) throw new Error('Pass the path to the Weather Agent JPEG.')
const photo = await readFile(path)
const { svg, cached } = await generate('decompose', 'data:image/jpeg;base64,' + photo.toString('base64'))
await writeFile('public/presets/weather-agent.json', JSON.stringify({ svg }))
console.log('Weather Agent preset saved (' + (cached ? 'cache' : 'live Gemini') + ').')
