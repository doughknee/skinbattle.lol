// Shared className recipes - the single source of truth for button styles
// that repeat across pages. Edit here, not at each call site.

// Large gold call-to-action (hero sections, sign-in gates).
export const btnPrimary = 'ab-btn-gold cta-sheen min-h-[54px] px-7 text-sm shadow-lg'

// Medium gold CTA (empty states, error states).
export const btnPrimarySm = 'ab-btn-gold cta-sheen min-h-11 px-5 text-sm'

// Large neutral action, sized to pair with btnPrimary.
export const btnSecondary =
  'inline-flex min-h-[52px] cursor-pointer items-center justify-center gap-2.5 ab-cut-sm bg-[#0b1524] px-7 text-sm font-bold text-gold1 inset-ring inset-ring-[#c8aa6e]/35 transition duration-150 hover:bg-[#c8aa6e]/12 hover:inset-ring-(--ab-gold) disabled:cursor-not-allowed disabled:opacity-40'

// Medium neutral action, sized to pair with btnPrimarySm.
export const btnSecondarySm =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 ab-cut-sm bg-[#0b1524] px-5 text-sm font-bold text-gold1 inset-ring inset-ring-[#c8aa6e]/30 transition duration-150 hover:bg-[#c8aa6e]/12 hover:inset-ring-(--ab-gold) disabled:cursor-not-allowed disabled:opacity-40'

// Compact toolbar-scale action (pagination, inline controls).
export const btnChip =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 bg-[#0b1524] px-4 text-sm font-semibold text-gold1 border border-[#c8aa6e]/30 transition duration-150 hover:border-(--ab-gold) hover:bg-[#c8aa6e]/10 disabled:cursor-not-allowed disabled:opacity-40'

// Destructive action (delete account).
export const btnDanger =
  'inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 ab-cut-sm bg-danger-surface/40 px-5 text-sm font-bold text-danger border border-danger-border/50 transition duration-150 hover:bg-danger-surface/70 hover:border-danger-border disabled:cursor-not-allowed disabled:opacity-40'

// Arena Hub calls to action.
export const btnGoldChamfer = 'ab-btn-gold min-h-[54px] px-7 text-sm'
export const btnGoldChamferSm = 'ab-btn-gold min-h-11 px-5 text-sm'
