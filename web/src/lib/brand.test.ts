import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { PALETTE, SEMANTIC, GLOW_RGB, ARENA_HUB, ARENA_GLOW_RGB } from './brand'

// Drift guard for the brand palette. brand.ts is canonical; the two files
// below carry literal copies because they can't import TS at runtime (Tailwind
// needs literal hex in the @theme block; the Logto CSS is injected into a
// separate self-hosted instance). If any value here drifts from brand.ts, this
// test fails — so the palette stays single-sourced in practice.

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), 'utf8')

const globalsCss = read('../styles/globals.css')
const logtoCss = read('../../../logto-signin-custom.css')

describe('globals.css @theme matches brand.ts', () => {
  for (const [name, hex] of Object.entries(PALETTE)) {
    it(`--color-${name} = ${hex}`, () => {
      expect(globalsCss).toContain(`--color-${name}: ${hex};`)
    })
  }
})

describe('globals.css semantic tokens match brand.ts', () => {
  for (const [name, hex] of Object.entries(SEMANTIC)) {
    it(`--color-${name} = ${hex}`, () => {
      expect(globalsCss).toContain(`--color-${name}: ${hex};`)
    })
  }
})

describe('logto-signin-custom.css matches ARENA_HUB', () => {
  // Each Logto semantic var maps to one Arena Hub value. Keeping this table
  // here (rather than scattered in the CSS) means a palette change surfaces as
  // a single failing assertion pointing at the var that drifted.
  const HEX: Record<string, string> = {
    'bg-body': ARENA_HUB.obsidian,
    'bg-body-base': ARENA_HUB.obsidian,
    'bg-body-overlay': ARENA_HUB.surface,
    'bg-float': ARENA_HUB.surface,
    'bg-float-base': ARENA_HUB.obsidian,
    'bg-float-overlay': ARENA_HUB.elevated,
    'bg-layer-1': ARENA_HUB.surface,
    'bg-layer-2': ARENA_HUB.elevated,
    'bg-toast': ARENA_HUB.elevated,
    'bg-state-unselected': ARENA_HUB.elevated,
    'bg-state-disabled': ARENA_HUB.elevated,
    'brand-30': ARENA_HUB.goldBorder,
    'brand-40': ARENA_HUB.goldMuted,
    'brand-50': ARENA_HUB.goldPressed,
    'brand-60': ARENA_HUB.gold,
    'brand-70': ARENA_HUB.goldBright,
    'brand-default': ARENA_HUB.gold,
    'brand-hover': ARENA_HUB.goldHover,
    'brand-pressed': ARENA_HUB.goldPressed,
    'brand-loading': ARENA_HUB.goldMuted,
    'type-primary': ARENA_HUB.textPrimary,
    'type-secondary': ARENA_HUB.textSecondary,
    'type-disabled': ARENA_HUB.textMuted,
    'type-link': ARENA_HUB.gold,
    'line-border': ARENA_HUB.goldBorder,
  }

  for (const [name, hex] of Object.entries(HEX)) {
    it(`--color-${name} = ${hex}`, () => {
      expect(logtoCss).toContain(`--color-${name}: ${hex} !important;`)
    })
  }

  // The gold glow is deduped behind the file's own --sb-glow custom property,
  // which must hold ARENA_GLOW_RGB; the overlay vars then reference it.
  it('--sb-glow holds ARENA_GLOW_RGB', () => {
    expect(logtoCss).toContain(`--sb-glow: ${ARENA_GLOW_RGB};`)
  })
  const GLOW: Record<string, string> = {
    'line-divider': '0.18',
    'overlay-brand-hover': '0.12',
    'overlay-brand-focused': '0.16',
    'overlay-brand-pressed': '0.20',
  }
  for (const [name, alpha] of Object.entries(GLOW)) {
    it(`--color-${name} = rgba glow @ ${alpha}`, () => {
      expect(logtoCss).toContain(
        `--color-${name}: rgba(var(--sb-glow), ${alpha}) !important;`,
      )
    })
  }

  it('drops the legacy hextech literals', () => {
    for (const legacy of ['#030912', '#0a1428', '#c8aa6e', '#f0e6d2', '#a09b8c', '200, 170, 110']) {
      expect(logtoCss).not.toContain(legacy)
    }
  })

  it('renders the forged gold primary pill', () => {
    const submit = logtoCss.match(/button\[type=submit\] \{([^}]+)\}/)?.[1] ?? ''
    expect(submit).toContain('border-radius: 9999px')
    expect(submit).toContain(`background: ${ARENA_HUB.gold}`)
    expect(submit).toContain(`color: ${ARENA_HUB.obsidian}`)
    expect(submit).toContain('font-weight: 800')
    expect(submit).toContain('letter-spacing: 0.05em')
    expect(logtoCss).toMatch(new RegExp(`button\\[type=submit\\]:hover \\{[^}]*${ARENA_HUB.goldHover}`))
  })

  it('keeps both embedded font placeholders and the two-family stack', () => {
    expect(logtoCss).toContain('<EMBEDDED_CINZEL_WOFF2_B64>')
    expect(logtoCss).toContain('<EMBEDDED_PLUS_JAKARTA_SANS_WOFF2_B64>')
    expect(logtoCss).toContain("'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif")
  })

  it('carries the CrownMark lockup and stays clipped horizontally', () => {
    expect(logtoCss).toContain('data:image/svg+xml')
    expect(logtoCss).toContain("content: 'SKINBATTLE.LOL'")
    expect(logtoCss).toContain('overflow-x: hidden')
  })

  it('styles text-field containers only, never checkboxes or radios', () => {
    const field = '[class*=container]:has(> input:not([type=checkbox]):not([type=radio]))'
    const inner = '[class*=inputField]:has(> input:not([type=checkbox]):not([type=radio]))'
    expect(logtoCss).toContain(`${inner}, ${field} {`)
    expect(logtoCss).toContain(`${inner}:hover, ${field}:hover {`)
    expect(logtoCss).toContain(`${inner}:focus-within, ${field}:focus-within {`)
    expect(logtoCss).not.toMatch(/\[class\*=inputField\][,:] /)
    expect(logtoCss).not.toContain('[class*=_input] > div')
    expect(logtoCss).not.toContain(':has(> input)')
  })

  it('draws one border per field by clearing the nested outer inputField', () => {
    const outer = logtoCss.match(/\[class\*=inputField\]:has\(\[class\*=inputField\]\) \{([^}]+)\}/)?.[1] ?? ''
    expect(outer).toContain('background: transparent !important')
    expect(outer).toContain('border: 0 !important')
    expect(outer).toContain('box-shadow: none !important')
  })

  it('styles secondary buttons (passkey) like the social pills', () => {
    for (const state of ['', ':hover', ':focus-visible']) {
      expect(logtoCss).toContain(`[class*=socialLinkList] button${state}, button[class*=_secondary]${state} {`)
    }
  })

  it('caps the desktop card at 460px', () => {
    const desktop = logtoCss.slice(logtoCss.indexOf('@media (min-width: 641px)'))
    const viewBox = desktop.match(/\[class\*=viewBox\] \{([^}]+)\}/)?.[1] ?? ''
    expect(viewBox).toContain('width: min(100%, 460px) !important')
    expect(viewBox).toContain('max-width: 460px !important')
    expect(viewBox).toContain('margin-inline: auto')
    expect(viewBox).toContain('box-sizing: border-box')
  })
})

describe('ARENA_GLOW_RGB tracks ARENA_HUB.gold', () => {
  it('is gold as an rgb triplet', () => {
    const hex = ARENA_HUB.gold.replace('#', '')
    const rgb = [0, 2, 4]
      .map((i) => parseInt(hex.slice(i, i + 2), 16))
      .join(', ')
    expect(rgb).toBe(ARENA_GLOW_RGB)
  })
})

describe('glow tracks gold2', () => {
  it('GLOW_RGB is gold2 as an rgb triplet', () => {
    const hex = PALETTE.gold2.replace('#', '')
    const rgb = [0, 2, 4]
      .map((i) => parseInt(hex.slice(i, i + 2), 16))
      .join(', ')
    expect(rgb).toBe(GLOW_RGB)
  })
})
