import dns from 'node:dns/promises'
import { isIP } from 'node:net'
import path from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import Parser from 'rss-parser'

const app = express()
const parser = new Parser({ timeout: 7_000 })
const port = Number(process.env.PORT ?? 8787)
const root = path.dirname(fileURLToPath(import.meta.url))
const feedCache = new Map<string, { expiresAt: number; body: string }>()

app.use(express.json({ limit: '32kb' }))

function isPrivateIpv4(address: string) {
  const [a, b] = address.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
}

function isPrivateAddress(address: string) {
  const version = isIP(address)
  if (version === 4) return isPrivateIpv4(address)
  if (version === 6) {
    const normalized = address.toLowerCase()
    if (normalized.startsWith('::ffff:')) {
      const mappedIpv4 = normalized.slice('::ffff:'.length)
      if (isIP(mappedIpv4) === 4) return isPrivateIpv4(mappedIpv4)
    }
    return normalized === '::' || normalized === '::1' || normalized.startsWith('fc') ||
      normalized.startsWith('fd') || normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') || normalized.startsWith('fea') ||
      normalized.startsWith('feb') || normalized.startsWith('::ffff:127.')
  }
  return true
}

async function validatePublicHttpsUrl(value: string) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Feeds must use a public HTTPS URL.')
  }
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || url.hostname.endsWith('.local')) {
    throw new Error('Private and local feed hosts are not allowed.')
  }
  const addresses = isIP(url.hostname)
    ? [{ address: url.hostname }]
    : await dns.lookup(url.hostname, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error('Feed host must resolve only to public IP addresses.')
  }
  return url
}

async function fetchFeed(urlString: string) {
  const cached = feedCache.get(urlString)
  if (cached && cached.expiresAt > Date.now()) return cached.body

  let url = await validatePublicHttpsUrl(urlString)
  let response: Response | undefined
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    response = await fetch(url, {
      headers: { 'User-Agent': 'VentureScout/1.0 (public RSS reader)', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    })
    if (![301, 302, 303, 307, 308].includes(response.status)) break
    const location = response.headers.get('location')
    if (!location || redirect === 3) throw new Error('Feed redirected too many times.')
    url = await validatePublicHttpsUrl(new URL(location, url).toString())
  }
  if (!response?.ok) throw new Error(`Feed returned HTTP ${response?.status ?? 'error'}.`)
  const body = await response.text()
  if (body.length > 2_000_000) throw new Error('Feed is larger than the 2 MB safety limit.')
  feedCache.set(urlString, { body, expiresAt: Date.now() + 20_000 })
  return body
}

app.post('/api/scan', async (request, response) => {
  const feeds: unknown = request.body?.feeds
  if (!Array.isArray(feeds) || feeds.length > 8 || feeds.some((feed) => typeof feed !== 'string')) {
    response.status(400).json({ error: 'Provide up to 8 feed URLs.' })
    return
  }

  const results = await Promise.all(feeds.map(async (feedUrl: string) => {
    try {
      const xml = await fetchFeed(feedUrl)
      const parsed = await parser.parseString(xml)
      return {
        source: parsed.title || new URL(feedUrl).hostname,
        items: (parsed.items ?? []).slice(0, 100).map((item) => ({
          title: item.title?.trim() || 'Untitled hiring post',
          link: item.link || item.guid || '',
          description: item.contentSnippet || item.content || item.summary || '',
          publishedAt: item.isoDate || item.pubDate || '',
          source: parsed.title || new URL(feedUrl).hostname,
        })).filter((item) => item.link),
        error: '',
      }
    } catch (error) {
      return { source: feedUrl, items: [], error: error instanceof Error ? error.message : 'Could not read this feed.' }
    }
  }))

  response.setHeader('Cache-Control', 'no-store')
  response.json({ results, checkedAt: new Date().toISOString() })
})

const dist = path.resolve(root, '../dist')
if (existsSync(path.join(dist, 'index.html'))) {
  app.use(express.static(dist))
  app.use((_request, response) => response.sendFile(path.join(dist, 'index.html')))
}

app.listen(port, '127.0.0.1', () => {
  console.log(`Venture Scout API listening on http://127.0.0.1:${port}`)
})