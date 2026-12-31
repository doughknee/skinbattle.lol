import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Source guards for the Home/Footer layout fixes. The suite runs in Node, so
// these pin the class contracts that the 390/768/1440px audits measured.
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const footer = read('./Footer.tsx')
const home = read('../routes/index.tsx')
const css = read('../styles/globals.css')

describe('footer tap targets', () => {
  const action = footer.match(/const footerAction =\s*'([^']+)'/)?.[1] ?? ''

  it('never collapses below 24px at tablet or desktop', () => {
    expect(action).toContain('min-h-11')
    expect(action).toContain('md:min-h-10')
    expect(action).toContain('lg:min-h-7')
    expect(action).not.toMatch(/(md|lg):min-h-0\b/)
    expect(action).not.toMatch(/(md|lg):py-0\.5\b/)
  })
})

describe('home arena layout', () => {
  it('splits Skin Duel and Daily Arcade side by side only from lg', () => {
    expect(home).toContain('lg:grid-cols-[64fr_36fr]')
    expect(home).not.toContain('min-[761px]:grid-cols-[64fr_36fr]')
  })

  it('keeps the Daily Arcade heading on the shared section scale', () => {
    expect(home).toContain('<h2 className={heading}>Daily Arcade</h2>')
    expect(home).not.toMatch(/max-\[860px\]:text-base/)
  })

  it('swaps pools without unmounting the taste strip', () => {
    expect(home).not.toMatch(/selectedPool === confirmedPool \?/)
    expect(home).toContain('inert={poolLoading}')
  })

  it('loads the tiny ticker thumbs eagerly', () => {
    const ticker = home.slice(home.indexOf('function CommunityPicks'), home.indexOf('function Spotlight'))
    expect(ticker).not.toContain('loading="lazy"')
  })

  it('reserves two title lines in each duel fighter label', () => {
    const rule = css.match(/\.ab-fighter strong \{([^}]+)\}/)?.[1] ?? ''
    expect(rule).toContain('height: 2.2em')
    expect(rule).toContain('-webkit-line-clamp: 2')
    expect(rule).toContain('width: 100%')
  })

  it('keeps the champion tag full width and remounts labels per skin', () => {
    const champ = css.match(/\.ab-champ \{([^}]+)\}/)?.[1] ?? ''
    expect(champ).toContain('display: block')
    expect(champ).toContain('width: 100%')
    expect(read('./games/DiagonalDuelArena.tsx')).toContain(
      '<span key={skin.skinId} className="ab-fighter-label">',
    )
  })

  it('renders the sweep ribbon full width outside the Daily Arcade rail', () => {
    const rail = home.slice(home.indexOf('function DailyArcade'), home.indexOf('function TasteStrip'))
    expect(rail).not.toContain('<DailySweepBanner')
    expect(home).toContain('<DailyArcade art={home?.arcadeArt} sweep={sweep} />')
    expect(home).toMatch(
      /<div className="col-span-full min-w-0 lg:order-4">\s*<DailySweepBanner sweep=\{sweep\} variant="ribbon" \/>/,
    )
    expect(home).toContain('col-span-full -mt-1 min-h-11 min-w-0 lg:order-3')
  })

  it('fades the spotlight splash in from the left instead of hard-cutting it', () => {
    const spotlight = home.slice(home.indexOf('function Spotlight'))
    expect(spotlight).toContain(
      '[mask-image:linear-gradient(90deg,transparent_0%,black_28%,black_100%)]',
    )
    expect(spotlight).toContain(
      '[-webkit-mask-image:linear-gradient(90deg,transparent_0%,black_28%,black_100%)]',
    )
    expect(spotlight).not.toContain('h-full w-4/5')
  })
})

describe('daily sweep ribbon', () => {
  const banner = read('./games/DailySweepBanner.tsx')

  it('lays scores out in one row from sm and keeps actions unstretched', () => {
    expect(banner).toContain("variant?: 'full' | 'compact' | 'ribbon'")
    expect(banner).toContain('grid-cols-2 gap-2 sm:grid-cols-4')
    expect(banner).toContain('xl:flex-row')
    expect(banner).not.toContain('lg:flex-row')
    expect(banner).toContain('flex shrink-0 flex-col items-stretch justify-center gap-3 min-[375px]:flex-row')
  })
})
