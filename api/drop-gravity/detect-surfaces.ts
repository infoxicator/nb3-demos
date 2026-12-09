import type { IncomingMessage, ServerResponse } from 'node:http'
import { decompose } from '../../drop-gravity/server/decompose.ts'

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = '/api/drop-gravity/detect-surfaces'
  await decompose(req, res, () => {
    res.statusCode = 404
    res.end(JSON.stringify({ error: 'Not found.' }))
  })
}
