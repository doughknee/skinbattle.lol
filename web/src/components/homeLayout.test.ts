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
})
