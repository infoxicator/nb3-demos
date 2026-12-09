const assetBase = import.meta.env.BASE_URL

const bundled: { family: string; weight: string; path: string; style?: string }[] = [
  { family: 'Montserrat', weight: '600', path: `${assetBase}fonts/montserrat-600.woff2` },
  { family: 'Montserrat', weight: '800', path: `${assetBase}fonts/montserrat-800.woff2` },
  { family: 'Quicksand', weight: '600', path: `${assetBase}fonts/quicksand-600.woff2` },
  { family: 'Inter', weight: '400 700', path: `${assetBase}fonts/inter.woff2` },
  { family: 'Inter', weight: '400', style: 'italic', path: `${assetBase}fonts/inter-italic.woff2` },
  { family: 'JetBrains Mono', weight: '400 700', path: `${assetBase}fonts/jetbrains-mono.woff2` },
]

const loaded = new Map<string, Promise<string>>()

export function loadSceneFonts(svg: string) {
  return Promise.all(bundled.filter(font => svg.includes(font.family)).map(font => {
    if (!loaded.has(font.path)) {
      loaded.set(font.path, (async () => {
        const response = await fetch(font.path)
        if (!response.ok) throw new Error('The ' + font.family + ' font could not be loaded.')
        const data = await response.arrayBuffer()
        const fontFace = new FontFace(font.family, data, { weight: font.weight, style: font.style })
        document.fonts.add(await fontFace.load())
        const encoded = btoa(String.fromCharCode(...new Uint8Array(data)))
        return `@font-face { font-family: '${font.family}'; font-weight: ${font.weight}; ${font.style ? 'font-style: ' + font.style + '; ' : ''}src: url(data:font/woff2;base64,${encoded}) format('woff2'); }`
      })())
    }
    return loaded.get(font.path)!
  })).then(rules => rules.join('\n'))
}
