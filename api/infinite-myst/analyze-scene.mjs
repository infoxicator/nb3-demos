import { apiMiddleware } from '../../infinite-myst/server/api.mjs'

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(req, res) {
  req.url = '/api/infinite-myst/analyze-scene'
  await apiMiddleware(req, res, () => {
    res.statusCode = 404
    res.end(JSON.stringify({ error: 'Not found.' }))
  })
}
