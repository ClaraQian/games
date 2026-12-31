// Each game owns one directory. A running match keeps its complete release
// until all windows using it close. An interrupted install never takes over.
const assets = {
  "index.html": {
    "size": 1897,
    "sha256": "Bd3MTQahZT3T+h3F+sthF8CwDdyXkJQMLeQi11sdJ9o="
  },
  "app.webmanifest": {
    "size": 493,
    "sha256": "CqzZfgm/laH8W3BnrSfVYjZaRiN8ZTFl9VgA9jvkQ4g="
  },
  "icon-180.png": {
    "size": 5108,
    "sha256": "jjV0bjQQLb4sZLSbGbyKN8QcN3noWoo5egdnGMABUhc="
  },
  "icon-192.png": {
    "size": 5229,
    "sha256": "Q8pEY+Y9FOkNXRPQ6gRVD0Xo8EOS60V6AoeqkJj+egA="
  },
  "icon-512.png": {
    "size": 13990,
    "sha256": "wbigL4cKBkXpQIp8oLViaRrde+lP2U5M8qevhUyovMw="
  },
  "game.pck": {
    "size": 14085408,
    "sha256": "IWxTnce5toQhw3ys3GLIifEpLmcduNQw/h2fdqqlYA0="
  },
  "../runtime/godot.js": {
    "size": 279892,
    "sha256": "kRLuA0cPlShy+fk8RwmP1EOoVMP8zkJT5He8OpY1YMg="
  },
  "../runtime/godot.wasm": {
    "size": 39514754,
    "sha256": "/HRnnjuX92h4lH/NT74SaMv6YYgYKi4zu8P13Jv6V9A="
  },
  "../runtime/godot.audio.worklet.js": {
    "size": 7298,
    "sha256": "W0dqnJzmQsDuQlZDbRvDHZw4+GisoPmo4qV8GNLewqM="
  },
  "../runtime/godot.audio.position.worklet.js": {
    "size": 2973,
    "sha256": "vjOYW8cWDWv5ZG8lnNhrJZzWewLMspfuXET4rIQye8g="
  },
  "../runtime/launch.js": {
    "size": 5477,
    "sha256": "kn6cPdB4gupvFpObDgZPkXv0YBgH3qiFDNv4GVza1Z0="
  },
  "../runtime/player.css": {
    "size": 2974,
    "sha256": "EX+7jnw8RKCu7NFVvGiSuWt2u9HL5kCubk+RBmJCArA="
  },
  "../art/warzone.webp": {
    "size": 267526,
    "sha256": "wF3ZoiDzmk27LbE06AoozxiAchOKbnMEkeh/CEZ2b50="
  }
}
const scope = self.registration.scope
const prefix = 'arcade:' + scope + ':'
const version = '678eec993e025e02217e'
const current = prefix + version
const absolute = path => new URL(path, scope).href
const files = new Map(Object.entries(assets).map(([path, file]) => [absolute(path), file]))
const total = Array.from(files.values()).reduce((sum, file) => sum + file.size, 0)

async function announce(loaded) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const client of clients) {
    if (client.url.startsWith(scope)) client.postMessage({ type: 'progress', version, loaded, total })
  }
}

async function download(url, file) {
  const integrity = 'sha256-' + file.sha256
  // The other game may already have downloaded this exact engine. Keep its
  // worker and saves independent, and reuse only a verified HTTP response.
  if (url.startsWith(absolute('../runtime/godot.'))) {
    const hit = await fetch(url, { cache: 'force-cache', integrity }).catch(() => null)
    if (hit?.ok && !hit.redirected) return hit
  }
  const response = await fetch(url, { cache: 'reload', integrity })
  if (!response.ok || response.redirected) throw Error('Asset unavailable')
  return response
}

async function install() {
  const store = await caches.open(current)
  let loaded = 0
  // SRI rejects a truncated file or an older asset still in an edge cache.
  const result = await Promise.allSettled(Array.from(files, async ([url, file]) => {
    const response = await download(url, file)
    await store.put(url, response)
    loaded += file.size
    await announce(loaded)
  }))
  if (result.some(item => item.status === 'rejected')) {
    await caches.delete(current)
    throw Error('Incomplete offline download')
  }
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  const stale = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== current)
  await Promise.all(stale.map(key => caches.delete(key)))
  await self.clients.claim()
})()))

self.addEventListener('message', event => {
  if (event.data !== 'check' || !event.ports[0]) return
  event.waitUntil((async () => {
    const store = await caches.open(current)
    const keys = new Set((await store.keys()).map(key => key.url))
    const ready = Array.from(files.keys()).every(url => keys.has(url))
    event.ports[0].postMessage({ ready, version })
  })())
})

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (req.mode === 'navigate') url.search = ''
  const key = url.href === scope ? absolute('index.html') : url.href
  if (!files.has(key)) return
  event.respondWith((async () => {
    const store = await caches.open(current)
    const hit = await store.match(key, { ignoreVary: true })
    if (hit) return hit
    // Recover a resource evicted by the browser without mixing releases.
    const fresh = await fetch(key, { integrity: 'sha256-' + files.get(key).sha256 })
    if (fresh.ok) await store.put(key, fresh.clone()).catch(() => {})
    return fresh
  })())
})
