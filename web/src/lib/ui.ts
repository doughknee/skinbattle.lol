// Shared className recipes - the single source of truth for button styles
// that repeat across pages. Edit here, not at each call site.

// Large gold call-to-action (hero sections, sign-in gates).
export const btnPrimary = 'ab-btn-gold cta-sheen min-h-[54px] px-7 text-sm shadow-lg'

// Medium gold CTA (empty states, error states).
export const btnPrimarySm = 'ab-btn-gold cta-sheen min-h-11 px-5 text-sm'

const metallicButton =
  'inline-flex min-w-11 cursor-pointer items-center justify-center rounded-sm border border-[#c8aa6e]/25 bg-[#0c1422] text-sm text-gold1 transition-colors duration-150 hover:border-[#c8aa6e]/55 hover:bg-[#132035] disabled:cursor-not-allowed disabled:opacity-40'

export const btnSecondary = `${metallicButton} min-h-[52px] gap-2.5 px-7 font-bold`
export const btnSecondarySm = `${metallicButton} min-h-11 gap-2 px-5 font-bold`
export const btnChip = `${metallicButton} min-h-11 gap-2 px-4 font-semibold`
export const btnDanger = `${btnSecondarySm} [&>svg]:text-danger`

// Arena Hub calls to action.
export const btnGoldChamfer = 'ab-btn-gold min-h-[54px] px-7 text-sm'
export const btnGoldChamferSm = 'ab-btn-gold min-h-11 px-5 text-sm'
