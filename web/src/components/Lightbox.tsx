import { useEffect, useState } from 'react'

export interface LightboxItem {
  url: string
  title: string
  subtitle?: string
}

const EVENT = 'sb:lightbox'

export function openLightbox(item: LightboxItem) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(EVENT, { detail: item }))
}

export function useLightbox() {
  const [item, setItem] = useState<LightboxItem | null>(null)

  useEffect(() => {
    const onOpen = (e: Event) => setItem((e as CustomEvent<LightboxItem>).detail)
    window.addEventListener(EVENT, onOpen)
    return () => window.removeEventListener(EVENT, onOpen)
  }, [])

  useEffect(() => {
    if (!item) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setItem(null)
    }
    document.addEventListener('keydown', onKeyDown)
    // Lock page scroll while the lightbox is open.
    const prevOverflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.documentElement.style.overflow = prevOverflow
    }
  }, [item])

  return { item, onClose: () => setItem(null) }
}
