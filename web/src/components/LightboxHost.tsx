import { useEffect, useRef } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons'
import type { LightboxItem } from './Lightbox'

export default function LightboxHost({
  item,
  onClose,
}: {
  item: LightboxItem
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    closeRef.current?.focus()
    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      e.preventDefault()
      closeRef.current?.focus()
    }
    document.addEventListener('keydown', trapTab)
    return () => {
      document.removeEventListener('keydown', trapTab)
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} splash art`}
      className="fixed inset-0 z-[95] flex flex-col items-center justify-center bg-(--ab-base)/90 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <button
        ref={closeRef}
        onClick={onClose}
        aria-label="Close"
        title="Close (Esc)"
        className="absolute right-4 top-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#0a1220]/85 text-[#e8ecf4] transition-colors duration-150 hover:border-(--ab-gold)/50 hover:text-(--ab-gold)"
      >
        <FontAwesomeIcon icon={faXmark} className="h-5" />
      </button>
      <img
        src={item.url}
        alt={`${item.title} splash art`}
        className="max-h-[82vh] max-w-full object-contain shadow-2xl outline outline-(--ab-gold)/35 -outline-offset-1"
      />
      <div className="mt-4 text-center">
        <p className="font-serif text-xl font-bold text-white">{item.title}</p>
        {item.subtitle && (
          <p className="text-sm italic text-(--ab-dim)">{item.subtitle}</p>
        )}
      </div>
    </div>
  )
}
