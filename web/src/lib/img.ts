import type { SyntheticEvent } from 'react'

export const CDRAGON_ASSETS_PREFIX =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/'
export const IMG_TIERS = [160, 480, 960] as const

export function resolveImageTier(width: number) {
  return width <= 200 ? IMG_TIERS[0] : width <= 540 ? IMG_TIERS[1] : IMG_TIERS[2]
}

// Quality is fixed per tier by the encoder. Keep the argument for callers
// without fragmenting the disk or edge cache by individual width/quality.
export function skinThumb(url: string, width: number, quality = 80): string {
  if (!url || !url.startsWith(CDRAGON_ASSETS_PREFIX) || !/\.jpg$/i.test(url)) return url
  const rel = url.slice(CDRAGON_ASSETS_PREFIX.length, -4)
  if (!/^[a-z0-9_-]+(?:[./][a-z0-9_-]+)*$/i.test(rel)) return url
  return `/img/${resolveImageTier(width)}/${rel}.webp`
}

// Clear responsive candidates so the browser actually selects the raw
// splash. Only retry once if the original is unavailable too.
export function fallbackToRaw(e: SyntheticEvent<HTMLImageElement>): void {
  const img = e.currentTarget
  if (img.dataset.fellBack || !img.dataset.raw) return
  img.dataset.fellBack = '1'
  img.removeAttribute('srcset')
  img.src = img.dataset.raw
}
