// Shared button, surface, and layout recipes.
export const btnPrimary = 'ab-btn-gold cta-sheen min-h-[48px] px-6 text-sm shadow-lg'
export const btnPrimarySm = 'ab-btn-gold cta-sheen min-h-11 px-5 text-sm'

// Keep existing Arena Hub imports on the same primary styles.
export const btnGoldChamfer = btnPrimary
export const btnGoldChamferSm = btnPrimarySm

const metallicButton =
  'inline-flex min-w-11 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-[#0a1220] text-sm text-[#e8ecf4] transition-colors duration-150 hover:border-(--ab-gold)/50 hover:bg-[#101c30] hover:text-(--ab-gold) disabled:cursor-not-allowed disabled:opacity-40'

export const btnSecondary = `${metallicButton} min-h-[48px] gap-2.5 px-6 font-bold`
export const btnSecondarySm = `${metallicButton} min-h-11 gap-2 px-5 font-bold`
export const btnChip = `${metallicButton} min-h-11 gap-2 px-4 font-semibold`
export const btnDanger = `${btnSecondarySm} [&>svg]:text-danger`

// The 36px icon surface sits inside a full 44px button in both catalog views.
export const densityTrack =
  'inline-flex h-11 items-center gap-1 rounded-full border border-white/12 bg-[#0a1220] p-1'
export const densityButton =
  'relative isolate inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#c8d1e0] transition-colors before:absolute before:-z-10 before:size-9 before:rounded-full before:transition-colors hover:text-white hover:before:bg-white/[0.04] focus-visible:-outline-offset-4! aria-pressed:text-(--ab-gold) aria-pressed:before:bg-(--ab-gold)/16 aria-pressed:before:inset-ring aria-pressed:before:inset-ring-(--ab-gold)/45'

export const panelCard = 'rounded-lg border border-white/10 bg-[#0a1220]'
export const panelCardGold = 'rounded-lg border border-(--ab-gold)/40 bg-[#0a1220]'
export const eyebrowClass = 'text-xs font-bold uppercase tracking-[0.22em] text-(--ab-gold)'
export const sectionTitleClass = 'font-serif text-xl sm:text-2xl font-extrabold tracking-tight text-white'

export const pageContainerWide =
  'mx-auto w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1440px] pt-[calc(var(--ab-nav-height)+clamp(18px,2.5svh,30px))] pb-16'
export const pageContainerFocused =
  'mx-auto w-full max-w-[860px] px-4 pt-[calc(var(--ab-nav-height)+clamp(18px,2.5svh,30px))] pb-16 sm:px-6'

// Global chrome (navbar, drawer header, footer) lines up with the page grid
// of pageContainerWide. The navbar trades the grid margin for 12px gutters at
// 768px so its four doors have room.
export const chromeContainer =
  'mx-auto w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1440px]'
export const navBarInner = `${chromeContainer} flex h-full items-center gap-1 md:max-lg:w-[calc(100%-24px)] lg:gap-2`
