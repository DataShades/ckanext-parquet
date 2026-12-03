import { KeyboardEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { ValueCount } from './filter.js'

/** How many values the list shows at once; the search box narrows longer lists. */
const MAX_LISTED = 500

interface FilterPopupProps {
  column: string
  /** The values of the column with their counts, or undefined while they load. */
  values?: ValueCount[]
  /** The keys selected when the popup opened. */
  selected: Set<string>
  position: { left: number, top: number }
  onApply: (keys: Set<string>) => void
  onClose: () => void
}

/**
 * A popup that lists the distinct values of a column with their row counts.
 * The ticked values are the ones whose rows stay in the table.
 */
export default function FilterPopup({ column, values, selected, position, onApply, onClose }: FilterPopupProps): ReactNode {
  const [search, setSearch] = useState('')
  const [keys, setKeys] = useState(() => new Set(selected))
  const ref = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    searchRef.current?.focus()
  }, [values])

  // Close on a click outside the popup.
  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => { document.removeEventListener('pointerdown', onPointerDown) }
  }, [onClose])

  const shown = useMemo(() => {
    if (!values) return []
    const needle = search.trim().toLowerCase()
    return needle ? values.filter(v => v.label.toLowerCase().includes(needle)) : values
  }, [values, search])

  function toggle(key: string) {
    setKeys(previous => {
      const next = new Set(previous)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function selectShown() {
    setKeys(previous => new Set([...previous, ...shown.slice(0, MAX_LISTED).map(v => v.key)]))
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    } else if (event.key === 'Enter' && event.target === searchRef.current) {
      event.preventDefault()
      // Enter in the search box with exactly one match keeps just that value.
      if (shown.length === 1) onApply(new Set([shown[0].key]))
      else onApply(keys)
    }
  }

  return (
    <div
      ref={ref}
      className="filter-popup"
      role="dialog"
      aria-label={`Filter ${column}`}
      style={{ left: position.left, top: position.top, maxHeight: Math.max(200, window.innerHeight - position.top - 8) }}
      onKeyDown={onKeyDown}
    >
      <div className="filter-popup-title">Filter <strong>{column}</strong></div>
      <input
        ref={searchRef}
        type="search"
        placeholder="Search values"
        value={search}
        onChange={e => { setSearch(e.target.value) }}
        disabled={!values}
      />
      {values ?
        <>
          <div className="filter-popup-actions">
            <span>{values.length.toLocaleString()} values</span>
            <button type="button" onClick={selectShown} disabled={!shown.length}>Select {search.trim() ? 'matches' : 'all'}</button>
            <button type="button" onClick={() => { setKeys(new Set()) }} disabled={!keys.size}>Select none</button>
          </div>
          <ul className="filter-popup-values">
            {shown.slice(0, MAX_LISTED).map(v =>
              <li key={v.key}>
                <label title={v.label}>
                  <input type="checkbox" checked={keys.has(v.key)} onChange={() => { toggle(v.key) }} />
                  <span className="filter-value-label">{v.label}</span>
                  <span className="filter-value-count">{v.count.toLocaleString()}</span>
                </label>
              </li>,
            )}
            {!shown.length && <li className="filter-popup-note">No matching values</li>}
            {shown.length > MAX_LISTED && <li className="filter-popup-note">
              {(shown.length - MAX_LISTED).toLocaleString()} more values: narrow the search
            </li>}
          </ul>
        </>
        : <div className="filter-popup-note">Loading values…</div>}
      <div className="filter-popup-buttons">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" onClick={() => { onApply(keys) }} disabled={!values || !keys.size && !selected.size}>
          {keys.size || !selected.size ? 'Apply' : 'Remove filter'}
        </button>
      </div>
    </div>
  )
}
