import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faMagnifyingGlass, faUser, faShirt } from '@fortawesome/free-solid-svg-icons'
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core'
import { api } from '~/lib/api'
import { Spinner } from '~/components/Skeletons'
import { championDisplayName, displaySkinName } from '~/lib/skinName'
import { allSitePages, quickNavPages } from '~/lib/siteMap'
import { createSearcher } from '~/lib/search'
import type { Champion } from '~/lib/types'

type Entry = {
  key: string
  label: string
  sub: string
  haystack: string
} & (
  | { kind: 'page'; to: string; icon: IconDefinition }
  | { kind: 'champion' | 'skin'; championId: string }
)

// Every navigable page, from the site-map registry. Static - built once.
const pageEntries: Entry[] = allSitePages().map((p) => ({
  key: `p-${p.to}`,
  kind: 'page',
  label: p.label,
  sub: p.blurb,
  to: p.to,
  icon: p.icon,
  haystack: `${p.label} ${p.to} ${p.search ?? ''}`.toLowerCase(),
}))
const quickNavKeys = new Set(quickNavPages().map((p) => `p-${p.to}`))

const MAX_PAGES = 5
const MAX_CHAMPIONS = 6
// The biggest champion roster is 23 skins and the biggest skin line is 36, so a
// 50-row cap guarantees a champion or skin-line search shows EVERY member while
// still bounding a broad/generic query. (search-completeness.test.ts asserts no
// real group is ever truncated against this number.)
const MAX_SKINS = 50

// label drives prefix ranking; haystack carries the path/search aliases.
const pageSearcher = createSearcher(pageEntries, {
  keys: ['label', 'haystack'],
  limit: MAX_PAGES,
})

// Champions (with their skin lists) are fetched once per session and reused
// across palette opens.
let catalogPromise: Promise<Champion[]> | null = null
function loadCatalog(): Promise<Champion[]> {
  if (!catalogPromise) {
    catalogPromise = api.champions().catch((err) => {
      catalogPromise = null
      throw err
    })
  }
  return catalogPromise
}

// skinId → skin lines, lazy-loaded (~46KB) so "Bewitching" / "PROJECT" / "High
// Noon" surface every member skin, not just the ones whose name happens to
// carry the line. Failure is non-fatal: search still works on names alone.
type SkinLineMap = Record<string, string[]>
let skinLinesPromise: Promise<SkinLineMap> | null = null
function loadSkinLines(): Promise<SkinLineMap> {
  if (!skinLinesPromise) {
    skinLinesPromise = import('~/lib/games/data/skin-lines.json')
      .then((m) => m.default as SkinLineMap)
      .catch(() => ({}))
  }
  return skinLinesPromise
}

const GROUP_LABELS: Record<Entry['kind'], string> = {
  page: 'Pages',
  champion: 'Champions',
  skin: 'Skins',
}

export default function CommandPaletteHost({
  open,
  setOpen,
}: {
  open: boolean
  setOpen: (open: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [catalogStatus, setCatalogStatus] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle')
  const [activeIndex, setActiveIndex] = useState(0)
  const dialogRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const navigate = useNavigate()

  // Build the searchable champion/skin index on first open.
  useEffect(() => {
    if (catalogStatus !== 'loading') return
    let cancelled = false
    Promise.all([loadCatalog(), loadSkinLines()])
      .then(([champions, skinLines]) => {
        if (cancelled) return
        const built: Entry[] = []
        for (const c of champions) {
          const name = championDisplayName(c.id)
          built.push({
            key: `c-${c.id}`,
            kind: 'champion',
            label: name,
            sub: c.title,
            championId: c.id,
            haystack: `${name} ${c.id} ${c.title}`.toLowerCase(),
          })
        }
        for (const c of champions) {
          const champName = championDisplayName(c.id)
          for (const s of c.skins ?? []) {
            const name = displaySkinName(s.name, c.id)
            const lines = skinLines[s.id] ?? []
            built.push({
              key: `s-${s.id}`,
              kind: 'skin',
              label: name,
              // Show the skin line as context when we have it; champion name otherwise.
              sub: lines.length ? `${champName} · ${lines[0]}` : champName,
              championId: c.id,
              // Index the champion name AND the skin lines so a skin is findable
              // by its champion ("anivia") and by its theme ("bewitching").
              haystack: `${name} ${champName} ${lines.join(' ')}`.toLowerCase(),
            })
          }
        }
        setEntries(built)
        setCatalogStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setCatalogStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [catalogStatus])

  useEffect(() => {
    if (!open) return
    setCatalogStatus((status) => (status === 'idle' ? 'loading' : status))
    setQuery('')
    setActiveIndex(0)
    const previous = document.activeElement
    inputRef.current?.focus()
    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
        'input, button',
      )
      if (!controls?.length) return
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (
        !dialogRef.current?.contains(document.activeElement) ||
        document.activeElement === (e.shiftKey ? first : last)
      ) {
        e.preventDefault()
        const target = e.shiftKey ? last : first
        target.focus()
      }
    }
    document.addEventListener('keydown', trapTab)
    return () => {
      document.removeEventListener('keydown', trapTab)
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [open])

  // One searcher per group so the per-group caps hold and a noisy group can't
  // crowd another out. Rebuilt only when the catalog arrives.
  const champSearcher = useMemo(
    () =>
      createSearcher(
        entries.filter((e) => e.kind === 'champion'),
        { keys: ['label', 'haystack'], limit: MAX_CHAMPIONS },
      ),
    [entries],
  )
  const skinSearcher = useMemo(
    () =>
      createSearcher(
        entries.filter((e) => e.kind === 'skin'),
        { keys: ['label', 'haystack'], limit: MAX_SKINS },
      ),
    [entries],
  )

  const results = useMemo(() => {
    const q = query.trim()
    if (!q) {
      // Before typing: the main sections, then the champion roster.
      const quick = pageEntries.filter((p) => quickNavKeys.has(p.key))
      const champions = entries
        .filter((e) => e.kind === 'champion')
        .slice(0, MAX_CHAMPIONS)
      return [...quick, ...champions]
    }
    return [
      ...pageSearcher.search(query),
      ...champSearcher.search(query),
      ...skinSearcher.search(query),
    ]
  }, [entries, query, champSearcher, skinSearcher])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    setActiveIndex((i) => Math.max(0, Math.min(i, results.length - 1)))
  }, [results.length])

  const select = useCallback(
    (entry: Entry) => {
      setOpen(false)
      if (entry.kind === 'page') {
        navigate({ to: entry.to })
      } else {
        navigate({
          to: '/champions/$id',
          params: { id: entry.championId.toLowerCase() },
        })
      }
    },
    [navigate, setOpen],
  )

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!results.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((i) => Math.max(0, Math.min(i + step, results.length - 1)))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results[activeIndex]) select(results[activeIndex])
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  // Keep the active row in view while arrowing through results.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  if (!open) return null

  const loadingCatalog = catalogStatus === 'idle' || catalogStatus === 'loading'

  return (
    <div
      className="animate-fade-in [animation-duration:200ms] fixed inset-0 z-[90] bg-(--ab-base)/70 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search pages, champions, and skins"
        className="animate-pop mx-auto mt-[12vh] w-full max-w-xl px-4"
      >
        <div className="rounded-lg border border-white/12 bg-[#0a1220] shadow-2xl">
          <div className="flex items-center gap-3 border-b border-white/12 px-4">
            <FontAwesomeIcon
              icon={faMagnifyingGlass}
              className="h-4 text-(--ab-gold)"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Search pages, champions, and skins…"
              aria-label="Search pages, champions, and skins"
              className="h-12 w-full bg-transparent text-white placeholder:text-(--ab-dim) outline-none"
            />
            <kbd className="shrink-0 rounded border border-white/15 px-1.5 py-0.5 text-[10px] font-bold text-(--ab-dim)">
              ESC
            </kbd>
          </div>

          <ul
            ref={listRef}
            role="listbox"
            className="max-h-[50vh] overflow-y-auto py-2"
          >
            {results.length === 0 ? (
              loadingCatalog ? (
                <li
                  role="status"
                  className="flex items-center justify-center gap-2.5 px-4 py-6 text-sm text-(--ab-dim)"
                >
                  <Spinner className="h-4 w-4" />
                  Loading the roster…
                </li>
              ) : (
                <li className="px-4 py-6 text-center text-sm text-(--ab-dim)">
                  {catalogStatus === 'error' ? 'No page' : 'Nothing'} matches “{query}”.
                </li>
              )
            ) : (
              results.map((entry, i) => (
                <li key={entry.key} data-index={i}>
                  {(i === 0 || results[i - 1].kind !== entry.kind) && (
                    <p className="px-4 pb-1 pt-2 text-xs font-semibold uppercase tracking-widest text-(--ab-gold)">
                      {GROUP_LABELS[entry.kind]}
                    </p>
                  )}
                  <button
                    role="option"
                    aria-selected={i === activeIndex}
                    onClick={() => select(entry)}
                    onMouseMove={() => setActiveIndex(i)}
                    className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left ${
                      i === activeIndex
                        ? 'bg-(--ab-gold)/16 text-(--ab-gold)'
                        : 'text-(--ab-dim)'
                    }`}
                  >
                    <FontAwesomeIcon
                      icon={
                        entry.kind === 'page'
                          ? entry.icon
                          : entry.kind === 'champion'
                            ? faUser
                            : faShirt
                      }
                      className="h-3.5 w-4 shrink-0 text-(--ab-gold)"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                      {entry.label}
                    </span>
                    <span className="shrink-0 max-w-[45%] truncate text-xs italic text-(--ab-dim)">
                      {entry.sub}
                    </span>
                  </button>
                </li>
              ))
            )}
            {loadingCatalog && results.length > 0 && (
              <li
                role="status"
                className="flex items-center gap-2.5 px-4 py-3 text-xs text-(--ab-dim)"
              >
                <Spinner className="h-3.5 w-3.5" />
                Loading champions and skins…
              </li>
            )}
          </ul>
          {catalogStatus === 'error' && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 border-t border-white/12 px-4 py-2 text-sm text-(--ab-dim)"
            >
              Couldn’t load champions and skins.
              <button
                type="button"
                className="cursor-pointer py-2 font-semibold text-(--ab-gold) hover:text-white"
                onClick={() => {
                  inputRef.current?.focus()
                  setCatalogStatus('loading')
                }}
              >
                Retry
              </button>
            </div>
          )}
        </div>
        <p className="mt-2 text-center text-xs text-(--ab-dim)/80">
          ↑↓ to navigate · Enter to open · Esc to close
        </p>
      </div>
    </div>
  )
}
