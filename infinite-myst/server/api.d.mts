import type { IncomingMessage, ServerResponse } from 'node:http'
export function apiMiddleware(request: IncomingMessage, response: ServerResponse, next: () => void): Promise<void>
