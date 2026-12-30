import type { ReactNode } from 'react'

// Standard page header: uppercase kicker, big serif title, subtitle.
// Keeps every listing page's opening block identical in scale and rhythm.
export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  className = 'mb-14',
}: {
  eyebrow?: string
  title: ReactNode
  subtitle?: ReactNode
  className?: string
}) {
  return (
    <header className={`animate-fade-up max-w-3xl ${className}`}>
      {eyebrow && (
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.3em] text-gold2">
          {eyebrow}
        </p>
      )}
      <h1 className="ab-page-title">{title}</h1>
      {subtitle && <p className="mt-3 text-lg text-(--ab-dim)">{subtitle}</p>}
    </header>
  )
}
