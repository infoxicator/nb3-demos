export interface AlphaRect {
  x: number
  y: number
  width: number
  height: number
}

export const collisionAlpha = 64

export function alphaParts(raster: ImageData, bounds: AlphaRect): AlphaRect[] {
  const { width, height, x, y } = bounds
  const columns = Math.min(28, Math.max(1, Math.ceil(width / 3)))
  const rows = Math.min(24, Math.max(1, Math.ceil(height / 3)))
  const xEdges = Array.from({ length: columns + 1 }, (_, i) => Math.round(i * width / columns))
  const yEdges = Array.from({ length: rows + 1 }, (_, i) => Math.round(i * height / rows))
  const output: AlphaRect[] = []
  let previous = new Map<string, AlphaRect>()
  let strongestCell: AlphaRect | undefined
  let highestCoverage = 0

  for (let row = 0; row < rows; row++) {
    const top = yEdges[row]
    const bottom = yEdges[row + 1]
    const accepted = xEdges.slice(0, -1).map((left, column) => {
      const right = xEdges[column + 1]
      let opaque = 0
      for (let py = top; py < bottom; py++) {
        for (let px = left; px < right; px++) {
          if (raster.data[((y + py) * raster.width + x + px) * 4 + 3] >= collisionAlpha) opaque++
        }
      }
      const coverage = opaque / ((right - left) * (bottom - top))
      if (coverage > highestCoverage) {
        highestCoverage = coverage
        strongestCell = { x: x + left, y: y + top, width: right - left, height: bottom - top }
      }
      return coverage >= 0.81
    })

    // Join neighboring solid cells horizontally, then extend identical runs vertically.
    // Neither merge crosses an empty cell, so holes and disconnected letters stay open.
    const active = new Map<string, AlphaRect>()
    for (let col = 0; col < columns; col++) {
      if (!accepted[col]) continue
      const start = col
      while (col + 1 < columns && accepted[col + 1]) col++
      const left = xEdges[start]
      const right = xEdges[col + 1]
      const key = `${left}:${right}`
      const existing = previous.get(key)
      if (existing) existing.height += bottom - top
      const rect = existing ?? { x: x + left, y: y + top, width: right - left, height: bottom - top }
      if (!existing) output.push(rect)
      active.set(key, rect)
    }
    previous = active
  }

  if (output.length) return output
  if (strongestCell && highestCoverage >= 0.48) return [strongestCell]
  // Hairline vector art can miss every coarse cell; retain an actual solid pixel as a last resort.
  for (let py = y; py < y + height; py++) {
    for (let px = x; px < x + width; px++) {
      if (raster.data[(py * raster.width + px) * 4 + 3] >= collisionAlpha) {
        return [{ x: px, y: py, width: 1, height: 1 }]
      }
    }
  }
  return []
}
