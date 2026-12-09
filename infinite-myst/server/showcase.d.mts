export type PresetId = 'lantern-alley' | 'glasshouse'
export interface Showcase {
  id: PresetId
  name: string
  note: string
  point: { x: number; y: number }
  opening: { left: number; right: number; top: number; bottom: number }
  passage: string
  destination: string
  destinationName: string
  destinationNote: string
  cue: string
}
export const showcase: Showcase[]
