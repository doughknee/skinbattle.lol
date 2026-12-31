import type { SyntheticEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { CDRAGON_ASSETS_PREFIX, fallbackToRaw, resolveImageTier, skinThumb } from './img'

// The server and the pre-bake CLI share this disk path validator.
const { imagePath } = await vi.importActual<{
  imagePath: (dir: string, tier: number, rel: string) => string | null
}>('../../scripts/warm-images.mjs')

const rel = 'characters/Akali/skins/skin-01/akali_1'
const splash =
  'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/assets/characters/Akali/skins/skin-01/akali_1.jpg'

describe('skinThumb', () => {
  it.each([
    { tier: 160, widths: [64, 96, 160, 200] },
    { tier: 480, widths: [201, 256, 360, 480, 540] },
    { tier: 960, widths: [541, 640, 768, 960, 1280] },
  ])('uses one URL for the $tier tier regardless of quality', ({ tier, widths }) => {
    for (const width of widths) {
      expect(resolveImageTier(width)).toBe(tier)
      expect(skinThumb(splash, width)).toBe(`/img/${tier}/${rel}.webp`)
      expect(skinThumb(splash, width, 65)).toBe(skinThumb(splash, width))
    }
  })

  it('accepts uppercase JPEG extensions and preserves the path', () => {
    expect(skinThumb(`${CDRAGON_ASSETS_PREFIX}${rel}.JPG`, 64)).toBe(`/img/160/${rel}.webp`)
  })

  it.each([
    'characters/akali/skins/skin102/images/akali_splash_centered_102.skins_akali_skin102',
    'characters/tristana/skins/skin79/images/tristana_splash_centered_79.hol_tristana',
  ])('preserves dots inside Riot filenames (%s)', (path) => {
    expect(skinThumb(`${CDRAGON_ASSETS_PREFIX}${path}.jpg`, 480)).toBe(`/img/480/${path}.webp`)
    expect(imagePath('img-cache', 480, path)).not.toBeNull()
  })

  it.each([
    '../a', 'a/../b', 'a/.env/b', '.env', 'foo.', 'foo./bar', 'foo..bar', 'a//b',
  ])('rejects invalid separators in both URL and cache paths (%s)', (path) => {
    const url = `${CDRAGON_ASSETS_PREFIX}${path}.jpg`
    expect(skinThumb(url, 480)).toBe(url)
    expect(imagePath('img-cache', 480, path)).toBeNull()
  })

  it.each([
    '',
    '/local.jpg',
    'https://example.com/splash.jpg',
    'https://raw.communitydragon.org/latest/other.jpg',
    splash.replace('communitydragon.org', 'communitydragon.org.invalid'),
    ...[
      'splash.png',
      'splash.jpeg',
      'a.jpg?x=1',
      'a.jpg#x',
      'a/%2e%2e/b.jpg',
      '/a.jpg',
      'a/.jpg',
      '.jpg',
      'a b.jpg',
    ].map((path) => CDRAGON_ASSETS_PREFIX + path),
  ])('passes through unsupported or invalid URLs (%s)', (url) => {
    expect(skinThumb(url, 480)).toBe(url)
  })
})

it('clears srcset before retrying the raw image exactly once', () => {
  const removeAttribute = vi.fn()
  const setSrc = vi.fn()
  const event = {
    currentTarget: {
      dataset: { raw: splash },
      removeAttribute,
      set src(url: string) {
        setSrc(url)
      },
    },
  } as unknown as SyntheticEvent<HTMLImageElement>
  fallbackToRaw(event)
  fallbackToRaw(event)
  expect(removeAttribute).toHaveBeenCalledExactlyOnceWith('srcset')
  expect(removeAttribute).toHaveBeenCalledBefore(setSrc)
  expect(setSrc).toHaveBeenCalledExactlyOnceWith(splash)
})
