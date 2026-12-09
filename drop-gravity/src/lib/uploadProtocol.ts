export type RemoteUploadPhase = 'layering' | 'surfaces'

export interface Decomposition {
  svg?: string
  preview?: string
  surfaces?: unknown
  error?: string
}

export type UploadEvent =
  | { type: 'stage'; stage: RemoteUploadPhase }
  | { type: 'result'; result: Decomposition }
  | { type: 'error'; error: string }

export const uploadStreamType = 'application/x-ndjson'
