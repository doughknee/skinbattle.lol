// node scripts/warm-images.mjs [--data-dir ./.data] [--concurrency 8] [--limit 20]
// The server uses the same encoder for new skins between catalog sweeps.
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

const prefix =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/'
const quality = new Map([[160, 76], [480, 80], [960, 82]])
const validPath = /^[a-z0-9_-]+(?:[./][a-z0-9_-]+)*$/i
const MAX_JPEG_BYTES = 10 * 1024 * 1024

export const splashUrl = (rel) => `${prefix}${rel}.jpg`

export function splashPath(url) {
  if (!url?.startsWith(prefix) || !/\.jpg$/i.test(url)) return null
  const rel = url.slice(prefix.length, -4).toLowerCase()
  return validPath.test(rel) ? rel : null
}

export function imagePath(cacheDir, tier, rel) {
  if (!quality.has(tier) || !validPath.test(rel)) return null
  const path = resolve(cacheDir, String(tier), `${rel}.webp`)
  return path.startsWith(resolve(cacheDir) + sep) ? path : null
}

function cwebp(args) {
  return new Promise((resolve, reject) => {
    execFile('cwebp', args, { timeout: 30_000 }, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

// The cache may be a mounted volume separate from /tmp. Stage the final
// bytes beside their destination so rename stays atomic across deploys.
async function publish(target, bytes) {
  await mkdir(dirname(target), { recursive: true })
  const staging = `${target}.${crypto.randomUUID()}.tmp`
  try {
    await writeFile(staging, bytes)
    await rename(staging, target)
  } finally {
    await rm(staging, { force: true })
  }
}

async function readJpeg(response) {
  if (Number(response.headers.get('content-length')) > MAX_JPEG_BYTES) {
    await response.body?.cancel()
    throw new Error('Splash exceeds 10 MiB')
  }
  if (!response.body) throw new Error('Missing splash body')
  const chunks = []
  let size = 0
  // Content-Length can be absent or refer to compressed bytes. Exiting the
  // stream's async iterator early cancels the underlying download.
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > MAX_JPEG_BYTES) throw new Error('Splash exceeds 10 MiB')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

// Null means the original itself is missing. Other errors let the server
// redirect to CommunityDragon and the CLI count the skin for a later retry.
export async function bakeImages(cacheDir, rel, tiers) {
  const targets = tiers.map((tier) => imagePath(cacheDir, tier, rel))
  if (targets.includes(null)) throw new Error('Invalid splash path or tier')
  const response = await fetch(splashUrl(rel), {
    signal: AbortSignal.timeout(10_000),
    redirect: 'manual',
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    if (response.status === 404) return null
    throw new Error(`CommunityDragon HTTP ${response.status}`)
  }
  const jpeg = await readJpeg(response)
  const dir = await mkdtemp(join(tmpdir(), 'skinbattle-'))
  try {
    const input = join(dir, 'splash.jpg')
    await writeFile(input, jpeg)
    const images = []
    for (const [i, tier] of tiers.entries()) {
      const output = join(dir, `${tier}.webp`)
      await cwebp([
        '-q', String(quality.get(tier)), '-resize', String(tier), '0',
        '-mt', '-quiet', input, '-o', output,
      ])
      const bytes = await readFile(output)
      await publish(targets[i], bytes)
      images.push(bytes)
    }
    return images
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function options(args) {
  let dataDir = process.env.GAMES_DATA_DIR || './.data'
  let concurrency = 8
  let limit = -1
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i]
    const value = args[i + 1]
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`)
    if (flag === '--data-dir') dataDir = value
    else if (flag === '--concurrency' || flag === '--limit') {
      const n = Number(value)
      if (!Number.isSafeInteger(n) || n < 1) throw new Error(`Expected a positive integer for ${flag}`)
      if (flag === '--concurrency') concurrency = n
      else limit = n
    } else throw new Error(`Unknown option ${flag}`)
  }
  return { dataDir, concurrency, limit }
}

async function main() {
  const { dataDir, concurrency, limit } = options(process.argv.slice(2))
  await cwebp(['-version'])
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(join(dataDir, 'games.db'), { readOnly: true })
  let rows
  try {
    rows = db.prepare(
      'SELECT DISTINCT splash_url FROM catalog_skins ORDER BY splash_url LIMIT ?',
    ).all(limit)
  } finally {
    db.close()
  }

  const cacheDir = join(dataDir, 'img-cache')
  let baked = 0
  let skipped = 0
  let failed = 0
  let totalBytes = 0

  async function warm(url) {
    const rel = splashPath(url)
    if (!rel) throw new Error('Unsupported splash URL')
    const missing = []
    for (const tier of quality.keys()) {
      const file = imagePath(cacheDir, tier, rel)
      if (!file) throw new Error('Invalid splash path')
      try {
        const info = await stat(file)
        if (info.isFile() && info.size > 0) totalBytes += info.size
        else missing.push(tier)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
        missing.push(tier)
      }
    }
    if (!missing.length) {
      skipped++
      return
    }
    const images = await bakeImages(cacheDir, rel, missing)
    if (!images) throw new Error('CommunityDragon HTTP 404')
    for (const image of images) totalBytes += image.length
    baked++
  }

  const queue = rows.values()
  let done = 0
  async function worker() {
    for (const { splash_url } of queue) {
      try {
        await warm(splash_url)
      } catch (error) {
        failed++
        if (failed <= 10) console.error(`${splash_url}: ${error.message}`)
      }
      if (++done % 100 === 0) console.log(`${done}/${rows.length} skins processed`)
    }
  }
  console.log(`Warming ${rows.length} skins in ${cacheDir}`)
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, worker))
  console.log(
    `Baked ${baked}, skipped ${skipped}, failed ${failed}, total ${(totalBytes / 1e6).toFixed(1)} MB`,
  )
  if (failed > (baked + failed) * 0.05) process.exitCode = 1
}

if (process.argv[1] === import.meta.filename) {
  main().catch((error) => {
    console.error(`Image warm-up failed: ${error.message}`)
    process.exitCode = 1
  })
}
