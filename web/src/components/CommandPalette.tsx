import { useEffect, useState } from 'react'

const OPEN_EVENT = 'sb:open-search'

export function openCommandPalette() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_EVENT))
}

// Stay mounted after the first open to reuse the search index.
export function useCommandPalette() {
  const [open, setOpen] = useState<boolean | null>(null)

  // Open via Ctrl/Cmd+K or the navbar search button.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (document.querySelector('dialog:modal')) return
        e.preventDefault()
        setOpen((o) => !o)
      } else if (e.key === 'Escape') {
        // Also cancel a first open while the lazy chunk is still loading.
        setOpen((o) => (o ? false : o))
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [])

  return { open, setOpen }
}
