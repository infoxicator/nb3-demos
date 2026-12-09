import { runDropGravityApi } from './_handler.mjs'

export const config = {
  api: {
    bodyParser: false,
  },
}

export default async function handler(req, res) {
  await runDropGravityApi(req, res, false)
}
