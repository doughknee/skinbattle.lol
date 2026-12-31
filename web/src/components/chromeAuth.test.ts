import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FOOTER_COLUMNS } from '~/lib/siteMap'
import { chromeContainer, navBarInner } from '~/lib/ui'

// Source guards for the Arena Hub chrome + auth pass. The suite runs in Node,
// so these pin the class and markup contracts the 390/768/1440px audits
// checked by eye.
const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

const navbar = read('./Navbar.tsx')
const account = read('./AccountButton.tsx')
const mobileNav = read('./MobileNav.tsx')
const bottomBar = read('./MobileBottomBar.tsx')
const footer = read('./Footer.tsx')
const security = read('./SecuritySettings.tsx')
const accountSettings = read('./AccountSettings.tsx')
const deleteButton = read('./DeleteAccountButton.tsx')
const callback = read('../routes/callback.tsx')
const socialCallback = read('../routes/social-callback.tsx')
const profile = read('../routes/profile.tsx')
const authPrompt = read('./AuthPrompt.tsx')

describe('chrome grid alignment', () => {
  it('shares the page grid width and caps at 1440px', () => {
    expect(chromeContainer).toContain('w-[calc(100%-2*clamp(16px,4vw,68px))]')
    expect(chromeContainer).toContain('max-w-[1440px]')
    expect(navBarInner).toContain(chromeContainer)
    expect(navBarInner).toContain('md:max-lg:w-[calc(100%-24px)]')
  })

  it('uses it in the navbar, drawer header and footer', () => {
    expect(navbar).toContain('className={navBarInner}')
    expect(mobileNav).toContain('${navBarInner}')
    expect(footer.match(/\$\{chromeContainer\}/g)?.length).toBeGreaterThanOrEqual(3)
  })

  it('keeps the obsidian backdrop and forged gold hairlines', () => {
    expect(navbar).toContain('bg-[#050a12]/94')
    expect(navbar).toContain('md:backdrop-blur-xl')
    expect(navbar).toContain('after:via-[#d6b66f]/45')
    expect(bottomBar).toContain('bg-[#050a12]')
    expect(bottomBar).toContain('before:via-[#d6b66f]/45')
    expect(footer).toContain('bg-[#060b14]')
    expect(footer).toContain('before:via-[#d6b66f]/45')
    expect(footer).toContain('mt-16')
    expect(footer).toContain('sm:mt-20')
  })
})

describe('navbar doors', () => {
  it('joins label and chevron for doors that are both a page and a menu', () => {
    expect(navbar).toContain("const joined = Boolean(door.to) && door.items.length > 0")
    expect(navbar).toContain("${joined ? 'pr-0'")
    expect(navbar).toContain('min-w-8 justify-start pl-1 pr-2')
    expect(navbar).not.toContain('min-w-7')
    expect(navbar).not.toContain("hover:text-(--ab-gold)' : 'px-1")
  })

  it('keeps every door target 44px tall', () => {
    const doors = navbar.slice(navbar.indexOf('function DesktopNav'), navbar.indexOf('export default'))
    expect(doors.match(/min-h-11/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it('tightens type at 768px and opens up from lg', () => {
    expect(navbar).toContain('text-[11px] font-bold tracking-[0.07em] md:flex lg:text-[12px] lg:tracking-[0.11em]')
    expect(navbar).toContain("const doorPadStart = 'pl-2 lg:pl-3 xl:pl-4'")
  })

  it('lets two-line door descriptions wrap', () => {
    expect(navbar).not.toContain('line-clamp-1 block')
  })

  it('keeps the Ctrl K hint on the sans family', () => {
    expect(navbar).toMatch(/<kbd className="[^"]*font-sans[^"]*">\s*Ctrl K/)
  })
})

describe('account entry points', () => {
  it('labels Sign in from 380px and keeps the loading skeleton', () => {
    expect(account).toContain('<span className="hidden min-[380px]:inline">Sign in</span>')
    expect(account).toContain('if (isLoading) {')
    expect(account).toContain('animate-pulse')
  })

  it('hides the sign-in icon at 380-1279px and sizes the skeleton for cached users', () => {
    expect(account).toContain('min-[380px]:max-xl:hidden!')
    expect(account).toContain('const likelySignedIn = Boolean(profile.username || profile.avatarChampionId)')
  })

  it('shows avatar plus username with a gold hover ring when signed in', () => {
    expect(account).toContain('<AccountAvatar championId={profile.avatarChampionId} />')
    expect(account).toContain('hover:ring-2')
    expect(account).toMatch(/truncate lg:inline/)
  })

  it('gives the mobile drawer an account row', () => {
    expect(mobileNav).toContain('<DrawerAccount close={close} />')
    expect(mobileNav).toContain('Sign in')
  })
})

describe('footer search', () => {
  it('no longer hangs Search off a column that does not exist', () => {
    expect(footer).not.toContain("col.title === 'Explore'")
    expect(FOOTER_COLUMNS.map((c) => c.title)).not.toContain('Explore')
  })

  it('renders a real Search trigger and a Start a Battle link', () => {
    expect(footer).toContain('onClick={openCommandPalette}')
    expect(footer).toContain('Search skins &amp; champions')
    expect(footer).toContain('Start a Battle')
  })

  it('hides the Ctrl K badge on phones', () => {
    expect(footer).toMatch(/<kbd className="hidden [^"]*md:inline">\s*Ctrl K/)
    expect(footer).toContain('px-4 text-sm md:pr-2')
  })
})

describe('auth surfaces', () => {
  const surfaces = { callback, socialCallback, profile, authPrompt, security, accountSettings, deleteButton }

  it('drops legacy gradient, blue and grey tokens', () => {
    for (const [name, src] of Object.entries(surfaces)) {
      expect(src, name).not.toMatch(/gradientTop|gradientBottom|\bblue7\b|text-grey1/)
    }
  })

  it('never uses window.confirm', () => {
    expect(security).not.toContain('window.confirm(')
    expect(deleteButton).not.toContain('window.confirm(')
    expect(deleteButton).toContain('<InlineConfirm')
    expect(security).toContain('<InlineConfirm')
  })

  it('focuses Cancel, never the destructive confirm, and describes the consequence', () => {
    const confirm = security.slice(security.indexOf('export function InlineConfirm'))
    expect(confirm).toContain('aria-describedby={bodyId}')
    expect(confirm).toContain('<p id={bodyId}')
    expect(confirm).toMatch(/onClick=\{onCancel\}[^>]*autoFocus/)
    expect(confirm).not.toMatch(/onClick=\{onConfirm\}[^>]*autoFocus/)
    expect(confirm.match(/autoFocus/g)?.length).toBe(1)
  })

  it('shares one open panel across rows and restores focus on cancel', () => {
    expect(security).toContain('confirming={open === `confirm:${c.target}`}')
    expect(security).not.toContain('const [confirming, setConfirming] = useState(false)')
    expect(security).toContain('triggerRef.current?.focus()')
    expect(deleteButton).toContain('ref={triggerRef}')
    expect(deleteButton).toContain('triggerRef.current?.focus()')
  })

  it('has no nested <main> on /social-callback', () => {
    expect(socialCallback).not.toMatch(/<main[\s>]/)
    expect(socialCallback).toContain('<StatePanel')
  })

  it('frames /callback in the Arena Hub lockup', () => {
    expect(callback).toContain('bg-[#050a12]')
    expect(callback).toContain('ab-aura')
    expect(callback).toContain('<CrownMark')
    expect(callback).toContain('${panelCardGold}')
    expect(callback).toContain('useHandleSignInCallback')
  })

  it('upgrades the profile sign-in gate', () => {
    const gate = profile.slice(profile.indexOf('function SignInGate'), profile.indexOf('// ─── account tab'))
    expect(gate).toContain('max-w-2xl')
    expect(gate).toContain('Account &amp; sync')
    expect(gate).toContain('Claim your SkinBattle profile')
    expect(gate).toContain('btnPrimary}')
    // Sign in sits above the perks on phones and moves last from sm.
    expect(gate.indexOf('Sign in')).toBeLessThan(gate.indexOf('<ul'))
    expect(gate).toContain('sm:order-last')
    expect(gate).toContain('flex max-w-2xl flex-col')
    expect(profile.match(/icon: fa\w+,\n\s+title:/g)?.length).toBe(3)
  })

  it('lays account settings out as spacious cards', () => {
    expect(accountSettings).toContain('max-w-3xl')
    expect(accountSettings).not.toContain('max-w-lg')
    expect(accountSettings).not.toContain('[&_button]:rounded-full')
    expect(deleteButton).toContain('rounded-full')
  })
})
