# Local image API

Both routes accept POST with JSON and return JSON. Send an optional `x-gemini-api-key` header to override the server credential for that request.

| Route | Request fields | Success |
| --- | --- | --- |
| `/api/decompose` | `image` (base64 JPEG, PNG, or WebP data URL) | `{ svg, cached }` |
| `/api/bake-reality` | `image` (base64 PNG data URL), `diff` (short edit summary) | `{ image, cached }` |

Errors return `{ error }`. Invalid input returns 400, oversized input 413, and unsupported methods 405. Missing credentials or unavailable Google service return 503, and rejected or invalid Google responses return 502.
