import HighTable, { ColumnConfiguration, DataFrame, OrderBy, sortableDataFrame } from 'hightable'
import { FileMetaData } from 'hyparquet'
import { Dropdown } from 'hyperparam'
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import FilterBar from './FilterBar.js'
import FilterPopup from './FilterPopup.js'
import ParquetMetadata from './ParquetMetadata.js'
import { ColumnFilter, ValueCount, columnValues, filteredDataFrame, matchingRows, valueCounts } from './filter.js'

type Lens = 'table' | 'metadata'

export interface PageProps {
  metadata: FileMetaData
  /** The rows of the file, unsorted and unfiltered. */
  df: DataFrame
  name: string
  byteLength?: number
  setError: (e: unknown) => void
}

interface OpenPopup {
  column: string
  position: { left: number, top: number }
  values?: ValueCount[]
}

/** Width of the filter popup in pixels (see index.scss). */
const POPUP_WIDTH = 320

/**
 * Hyparquet demo viewer page
 * @param {Object} props
 * @returns {ReactNode}
 */
export default function Page({ metadata, df, name, byteLength, setError }: PageProps): ReactNode {
  const [lens, setLens] = useState<Lens>('table')
  const [orderBy, setOrderBy] = useState<OrderBy>([])
  const [filters, setFilters] = useState<ColumnFilter[]>([])
  const [computedView, setView] = useState<{ data: DataFrame, filters: ColumnFilter[] }>()
  const [popup, setPopup] = useState<OpenPopup>()
  const tableRef = useRef<HTMLDivElement>(null)

  // The values of the filtered columns, read once per column.
  const loaded = useRef(new Map<string, Promise<unknown[]>>())
  const values = useRef(new Map<string, unknown[]>())
  const loadColumn = useCallback((column: string): Promise<unknown[]> => {
    let promise = loaded.current.get(column)
    if (!promise) {
      promise = columnValues(df, column).then(v => {
        values.current.set(column, v)
        return v
      })
      promise.catch(() => loaded.current.delete(column))
      loaded.current.set(column, promise)
    }
    return promise
  }, [df])

  const sortedAll = useMemo(() => sortableDataFrame(df), [df])

  // Recompute the shown rows when the filters change.
  useEffect(() => {
    if (!filters.length) return
    let cancelled = false
    Promise.all(filters.map(f => loadColumn(f.column)))
      .then(() => {
        if (cancelled) return
        const rows = matchingRows(df.numRows, filters, values.current)
        setView({ data: sortableDataFrame(filteredDataFrame(df, rows)), filters })
      })
      .catch((e: unknown) => { if (!cancelled) setError(e) })
    return () => { cancelled = true }
  }, [df, filters, loadColumn, setError])

  // Until the rows of new filters are known, the table keeps showing the previous ones.
  const view = filters.length ? computedView : undefined
  const filtering = filters.length > 0 && computedView?.filters !== filters
  const data = view?.data ?? sortedAll

  const openFilter = useCallback((column: string) => {
    const header = tableRef.current?.querySelector(`th[aria-label="${CSS.escape(column)}"]`)
    const rect = header?.getBoundingClientRect()
    const left = Math.max(4, Math.min(rect?.left ?? 8, window.innerWidth - POPUP_WIDTH - 8))
    const top = rect ? rect.bottom + 2 : 40
    setPopup({ column, position: { left, top } })
    Promise.all([column, ...filters.map(f => f.column)].map(loadColumn))
      .then(() => {
        const columnData = values.current.get(column)
        if (!columnData) return
        // Count the rows that pass the filters on the other columns.
        const rows = matchingRows(df.numRows, filters, values.current, column)
        const counts = valueCounts(columnData, rows)
        setPopup(p => p?.column === column ? { ...p, values: counts } : p)
      })
      .catch((e: unknown) => {
        setPopup(undefined)
        setError(e)
      })
  }, [df, filters, loadColumn, setError])

  const setColumnFilter = useCallback((column: string, keys: Set<string>, labels: string[] = []) => {
    setFilters(previous => {
      const others = previous.filter(f => f.column !== column)
      if (!keys.size) return others
      // Keep the position of an existing filter in the bar.
      const index = previous.findIndex(f => f.column === column)
      const next = { column, keys, labels }
      return index < 0 ? [...others, next] : [...others.slice(0, index), next, ...others.slice(index)]
    })
  }, [])

  const columnConfiguration = useMemo((): ColumnConfiguration => {
    const filtered = new Set(filters.map(f => f.column))
    return Object.fromEntries(df.columnDescriptors.map(({ name: column }) => [column, {
      className: filtered.has(column) ? 'filtered-column' : undefined,
      menuGroups: [{
        title: 'Filter',
        items: filtered.has(column) ?
          [
            { label: 'Change filter…', onClick: openFilter },
            { label: 'Remove filter', onClick: (c: string) => { setColumnFilter(c, new Set()) } },
          ]
          : [{ label: 'Filter…', onClick: openFilter }],
      }],
    }]))
  }, [df, filters, openFilter, setColumnFilter])

  const closePopup = useCallback(() => { setPopup(undefined) }, [])

  // The filter bar shows the filters of the rows on screen, not ones that are still being applied.
  const shownFilters = view?.filters ?? []

  return <>
    <div className='view-header'>
      {byteLength !== undefined && <span title={byteLength.toLocaleString() + ' bytes'}>{formatFileSize(byteLength)}</span>}
      <span>
        {view ? `${view.data.numRows.toLocaleString()} of ${df.numRows.toLocaleString()} rows` : `${df.numRows.toLocaleString()} rows`}
      </span>
      {filtering && <span className="filter-status">Filtering…</span>}
      <Dropdown label={lens}>
        <button onClick={() => { setLens('table') }}>Table</button>
        <button onClick={() => { setLens('metadata') }}>Metadata</button>
      </Dropdown>
    </div>
    {lens === 'table' && <>
      <FilterBar
        filters={shownFilters}
        onEdit={openFilter}
        onRemove={column => { setColumnFilter(column, new Set()) }}
        onClear={() => { setFilters([]) }}
      />
      <div ref={tableRef} className="table-container">
        <HighTable
          cacheKey={name}
          styled={true}
          data={data}
          onError={setError}
          className="parquet-hightable"
          columnConfiguration={columnConfiguration}
          orderBy={orderBy}
          onOrderByChange={setOrderBy}
          maxRowNumber={df.numRows}
        />
      </div>
      {popup && <FilterPopup
        key={popup.column}
        column={popup.column}
        values={popup.values}
        selected={filters.find(f => f.column === popup.column)?.keys ?? new Set()}
        position={popup.position}
        onApply={keys => {
          const labels = (popup.values ?? []).filter(v => keys.has(v.key)).map(v => v.label)
          setColumnFilter(popup.column, keys, labels)
          setPopup(undefined)
        }}
        onClose={closePopup}
      />}
    </>}
    {lens === 'metadata' && <ParquetMetadata metadata={metadata} />}
  </>
}

/**
 * Returns the file size in human readable format.
 *
 * @param {number} bytes file size in bytes
 * @returns {string} formatted file size string
 */
function formatFileSize(bytes: number): string {
  const sizes = ['b', 'kb', 'mb', 'gb', 'tb']
  if (bytes === 0) return '0 b'
  const i = Math.floor(Math.log2(bytes) / 10)
  if (i === 0) return `${bytes} b`
  const base = bytes / Math.pow(1024, i)
  return `${base < 10 ? base.toFixed(1) : Math.round(base)} ${sizes[i]}`
}
