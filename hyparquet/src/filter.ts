import { DataFrame, createEventTarget, stringify } from 'hightable'

/** The values of one column that are kept: a row is shown when its value has one of these keys. */
export interface ColumnFilter {
  column: string
  keys: Set<string>
  /** The labels of the kept values, for the filter bar. */
  labels: string[]
}

/** One distinct value of a column, with the number of rows that have it. */
export interface ValueCount {
  key: string
  label: string
  value: unknown
  count: number
}

/**
 * A key that identifies a cell value, so values can be compared and kept in sets.
 * The type is part of the key, so the number 1 and the string "1" stay apart.
 */
export function valueKey(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (value instanceof Date) return 'd:' + (isNaN(value.getTime()) ? 'invalid' : value.toISOString())
  switch (typeof value) {
  case 'string': return 's:' + value
  case 'number': return 'n:' + String(value)
  case 'bigint': return 'b:' + value.toString()
  case 'boolean': return 'o:' + String(value)
  default: return 'j:' + (stringify(value) ?? '')
  }
}

/** The text shown for a value in the filter list and the filter bar. */
export function valueLabel(value: unknown): string {
  if (value === null || value === undefined) return '(empty)'
  if (typeof value === 'string' && value === '') return '(empty string)'
  return stringify(value) ?? ''
}

/** Orders values like the table sorts them: by value, empty values last. */
function compareValues(a: unknown, b: unknown): number {
  const aEmpty = a === null || a === undefined
  const bEmpty = b === null || b === undefined
  if (aEmpty || bEmpty) return aEmpty === bEmpty ? 0 : aEmpty ? 1 : -1
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  if (typeof a === typeof b && (typeof a === 'string' || typeof a === 'number' || typeof a === 'bigint' || typeof a === 'boolean')) {
    return (a as string) < (b as string) ? -1 : (a as string) > (b as string) ? 1 : 0
  }
  const sa = valueLabel(a)
  const sb = valueLabel(b)
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

/**
 * Reads all values of a column. This reads the whole column of the file once, as sorting does;
 * the data frame keeps the values, so later reads cost nothing.
 */
export async function columnValues(data: DataFrame, column: string, signal?: AbortSignal): Promise<unknown[]> {
  await data.fetch?.({ rowStart: 0, rowEnd: data.numRows, columns: [column], signal })
  const values = new Array<unknown>(data.numRows)
  for (let row = 0; row < data.numRows; row++) {
    const cell = data.getCell({ row, column })
    if (!cell) throw new Error(`Value missing in row ${row} of column ${column}`)
    values[row] = cell.value
  }
  return values
}

/** For each row, whether its value is one of the filter's keys. */
function matchMask(values: unknown[], keys: Set<string>): Uint8Array {
  const mask = new Uint8Array(values.length)
  for (let row = 0; row < values.length; row++) {
    if (keys.has(valueKey(values[row]))) mask[row] = 1
  }
  return mask
}

/**
 * The rows that pass all filters (filters on different columns combine with AND), in file order.
 * `values` must hold the values of every filtered column.
 */
export function matchingRows(numRows: number, filters: ColumnFilter[], values: Map<string, unknown[]>, skipColumn?: string): Uint32Array {
  const masks = filters
    .filter(f => f.column !== skipColumn)
    .map(f => {
      const columnValues = values.get(f.column)
      if (!columnValues) throw new Error(`Values of column ${f.column} are not loaded`)
      return matchMask(columnValues, f.keys)
    })
  const rows = new Uint32Array(numRows)
  let n = 0
  for (let row = 0; row < numRows; row++) {
    if (masks.every(mask => mask[row])) rows[n++] = row
  }
  return rows.slice(0, n)
}

/**
 * The distinct values of a column with their row counts, ordered by value.
 * Only the given rows are counted, so the counts follow the filters on the other columns.
 */
export function valueCounts(values: unknown[], rows: Uint32Array): ValueCount[] {
  const counts = new Map<string, ValueCount>()
  for (const row of rows) {
    const value = values[row]
    const key = valueKey(value)
    const entry = counts.get(key)
    if (entry) entry.count++
    else counts.set(key, { key, label: valueLabel(value), value, count: 1 })
  }
  return [...counts.values()].sort((a, b) => compareValues(a.value, b.value))
}

/**
 * A data frame that shows only the given rows of another data frame.
 *
 * The columns are not marked sortable, so `sortableDataFrame` can sort the filtered rows.
 * Row numbers stay the ones of the file.
 */
export function filteredDataFrame(data: DataFrame, rows: Uint32Array): DataFrame {
  const eventTarget = createEventTarget<{ numrowschange: undefined, resolve: undefined, update: undefined }>()
  const columnDescriptors = data.columnDescriptors.map(({ name, metadata }) => ({ name, metadata }))

  function sourceRow(row: number): number {
    if (!Number.isInteger(row) || row < 0 || row >= rows.length) {
      throw new Error(`Invalid row index: ${row}, numRows: ${rows.length}`)
    }
    return rows[row]
  }

  return {
    numRows: rows.length,
    columnDescriptors,
    metadata: data.metadata,
    eventTarget,
    getRowNumber({ row }) {
      return data.getRowNumber({ row: sourceRow(row) })
    },
    getCell({ row, column }) {
      return data.getCell({ row: sourceRow(row), column })
    },
    async fetch({ rowStart, rowEnd, columns, signal }) {
      if (rowStart < 0 || rowEnd > rows.length || rowStart > rowEnd) {
        throw new Error(`Invalid row range: ${rowStart} - ${rowEnd}, numRows: ${rows.length}`)
      }
      if (!data.fetch || rowStart === rowEnd) return
      function forward() {
        eventTarget.dispatchEvent(new CustomEvent('resolve'))
      }
      data.eventTarget?.addEventListener('resolve', forward)
      try {
        // The rows are in file order, so neighbouring rows of the file become one request.
        const fetches: Promise<void>[] = []
        let start = rows[rowStart]
        let end = start + 1
        for (let i = rowStart + 1; i < rowEnd; i++) {
          if (rows[i] === end) {
            end++
          } else {
            fetches.push(data.fetch({ rowStart: start, rowEnd: end, columns, signal }))
            start = rows[i]
            end = start + 1
          }
        }
        fetches.push(data.fetch({ rowStart: start, rowEnd: end, columns, signal }))
        await Promise.all(fetches)
      } finally {
        data.eventTarget?.removeEventListener('resolve', forward)
      }
    },
  }
}
