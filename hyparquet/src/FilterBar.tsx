import { ReactNode } from 'react'
import { ColumnFilter } from './filter.js'

/** How many values a chip names before it only counts the rest. */
const MAX_NAMED = 3

interface FilterBarProps {
  filters: ColumnFilter[]
  onEdit: (column: string) => void
  onRemove: (column: string) => void
  onClear: () => void
}

/** The active filters as chips above the table: click a chip to change it, × to remove it. */
export default function FilterBar({ filters, onEdit, onRemove, onClear }: FilterBarProps): ReactNode {
  if (!filters.length) return null
  return (
    <div className="filter-bar" role="toolbar" aria-label="Active filters">
      {filters.map(f => {
        const { labels } = f
        const text = labels.length > MAX_NAMED ?
          `${labels.slice(0, MAX_NAMED).join(', ')} +${labels.length - MAX_NAMED}`
          : labels.join(', ')
        return (
          <span key={f.column} className="filter-chip">
            <button type="button" className="filter-chip-edit" title={`${f.column}: ${labels.join(', ')}`} onClick={() => { onEdit(f.column) }}>
              <strong>{f.column}</strong> = {text}
            </button>
            <button type="button" className="filter-chip-remove" aria-label={`Remove filter on ${f.column}`} onClick={() => { onRemove(f.column) }}>×</button>
          </span>
        )
      })}
      {filters.length > 1 && <button type="button" className="filter-clear" onClick={onClear}>Clear all</button>}
    </div>
  )
}
