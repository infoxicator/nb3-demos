import { type Scene } from './scene'

type History = { scene: Scene | null; past: Scene[]; future: Scene[]; group: number | null }
type Action =
  | { type: 'load' | 'replace'; scene: Scene }
  | { type: 'edit'; edit: (scene: Scene) => Scene; group?: number | null }
  | { type: 'undo' | 'redo' }

export const initialHistory: History = { scene: null, past: [], future: [], group: null }

export function sceneHistory(state: History, action: Action): History {
  switch (action.type) {
    case 'load':
      return { ...initialHistory, scene: action.scene }
    case 'replace':
      return { ...state, scene: action.scene, group: null }
    case 'edit': {
      if (!state.scene) return state
      const scene = action.edit(state.scene)
      if (scene === state.scene) return state
      const group = action.group ?? null
      const past = group !== null && group === state.group ? state.past : [...state.past.slice(-59), state.scene]
      return { scene, past, future: [], group }
    }
    case 'undo': {
      const previous = state.past.at(-1)
      if (!previous || !state.scene) return state
      return { scene: previous, past: state.past.slice(0, -1), future: [state.scene, ...state.future], group: null }
    }
    case 'redo': {
      const next = state.future[0]
      if (!next || !state.scene) return state
      return { scene: next, past: [...state.past, state.scene], future: state.future.slice(1), group: null }
    }
  }
}
