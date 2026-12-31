import type { ReactNode } from 'react'
import { eyebrowClass } from '~/lib/ui'

export default function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
  align = 'left',
  className = 'mb-8',
}: {
  eyebrow?: string
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  align?: 'left' | 'center'
  className?: string
}) {
  const centered = align === 'center'
  return (
    <header className={`animate-fade-up max-w-3xl ${centered ? 'mx-auto text-center' : 'text-left'} ${className}`}>
      {eyebrow && <p className={`${eyebrowClass} mb-2`}>{eyebrow}</p>}
      <h1 className="ab-page-title">{title}</h1>
      {subtitle && <p className="mt-2.5 text-base sm:text-lg text-(--ab-dim)">{subtitle}</p>}
      {actions && (
        <div className={`mt-4 flex flex-wrap items-center gap-3 ${centered ? 'justify-center' : ''}`}>
          {actions}
        </div>
      )}
    </header>
  )
}
