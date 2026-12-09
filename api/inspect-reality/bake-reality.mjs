import { realityMiddleware } from '../../inspect-reality/server/nb3.mjs'

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(req, res) {
  req.url = '/api/inspect-reality/bake-reality'
  await realityMiddleware(req, res, () => {
    res.statusCode = 404
    res.end(JSON.stringify({ error: 'Not found.' }))
  })
}
