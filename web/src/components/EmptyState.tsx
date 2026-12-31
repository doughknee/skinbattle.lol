import type { ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { btnPrimarySm, btnSecondarySm, panelCard, panelCardGold } from '~/lib/ui'

// Designed empty state for zero-data sections (no votes yet, etc.).
// `compact` is for per-section empties that repeat on one page; the default
// size is for a page's main attraction being empty.
export default function EmptyState({
  icon,
  title,
  message,
  cta,
  action,
  compact = false,
}: {
  icon: IconDefinition
  title: string
  message: string
  cta?: { to: string; label: string }
  action?: { label: string; onClick: () => void }
  compact?: boolean
}) {
  return (
    <StatePanel icon={icon} compact={compact}>
      <h3
        className={`mb-2 font-serif font-extrabold tracking-tight text-balance text-white ${compact ? 'text-lg' : 'text-2xl'}`}
      >
        {title}
      </h3>
      <p className={`max-w-md leading-relaxed text-(--ab-dim) ${compact ? 'text-sm' : ''}`}>
        {message}
      </p>
      {(cta || action) && (
        <div
          className={`flex w-full flex-col justify-center gap-3 sm:flex-row sm:flex-wrap ${compact ? 'mt-5' : 'mt-8'}`}
        >
          {cta && (
            <Link to={cta.to} className={btnPrimarySm}>
              {cta.label}
            </Link>
          )}
          {action && (
            <button onClick={action.onClick} className={btnSecondarySm}>
              {action.label}
            </button>
          )}
        </div>
      )}
    </StatePanel>
  )
}

// Shared frame for empty sections, route errors, missing pages and sign-in gates.
export function StatePanel({
  icon,
  compact = false,
  danger = false,
  children,
}: {
  icon: IconDefinition
  compact?: boolean
  danger?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={`${danger ? panelCard : panelCardGold} animate-fade-in flex w-full min-w-0 flex-col items-center px-5 text-center wrap-anywhere sm:px-8 ${compact ? 'py-7' : 'py-10 sm:py-14'}`}
    >
      <div
        aria-hidden
        className={`flex shrink-0 items-center justify-center rounded-full border ${compact ? 'mb-4 size-12' : 'mb-5 size-16'} ${
          danger
            ? 'border-danger-border/60 bg-danger-surface/50 text-danger'
            : 'border-(--ab-gold)/60 bg-(--ab-gold)/10 text-(--ab-gold)'
        }`}
      >
        <FontAwesomeIcon icon={icon} className={compact ? 'h-5' : 'h-6'} />
      </div>
      {children}
    </div>
  )
}
