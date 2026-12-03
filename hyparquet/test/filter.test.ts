import { DataFrame, arrayDataFrame, sortableDataFrame } from 'hightable'
import { describe, expect, it, vi } from 'vitest'
import { columnValues, filteredDataFrame, matchingRows, valueCounts, valueKey, valueLabel } from '../src/filter.js'

const rows = [
  { country: 'GUF', year: 2024, n: 1 },
  { country: 'FRA', year: 2024, n: 2 },
  { country: 'GUF', year: 2023, n: 3 },
  { country: null, year: 2024, n: 4 },
  { country: 'GUF', year: 2024, n: 5 },
  { country: 'DEU', year: 2023, n: 6 },
]

function data(): DataFrame {
  return arrayDataFrame(rows)
}

async function loadAll(df: DataFrame, columns: string[]) {
  const values = new Map<string, unknown[]>()
  for (const column of columns) values.set(column, await columnValues(df, column))
  return values
}

describe('valueKey', () => {
  it('keeps values of different types apart', () => {
    expect(valueKey(1)).not.toBe(valueKey('1'))
    expect(valueKey(1n)).not.toBe(valueKey(1))
    expect(valueKey(true)).not.toBe(valueKey('true'))
  })
  it('treats null and undefined as the same empty value', () => {
    expect(valueKey(null)).toBe(valueKey(undefined))
  })
  it('compares dates by time', () => {
    expect(valueKey(new Date('2024-03-04'))).toBe(valueKey(new Date('2024-03-04T00:00:00Z')))
  })
})

describe('valueLabel', () => {
  it('names empty values', () => {
    expect(valueLabel(null)).toBe('(empty)')
    expect(valueLabel('')).toBe('(empty string)')
    expect(valueLabel('GUF')).toBe('GUF')
  })
})

describe('matchingRows', () => {
  it('keeps the rows with one of the selected values, in file order', async () => {
    const df = data()
    const values = await loadAll(df, ['country'])
    const filters = [{ column: 'country', keys: new Set([valueKey('GUF')]), labels: ['GUF'] }]
    expect([...matchingRows(df.numRows, filters, values)]).toEqual([0, 2, 4])
  })
  it('combines filters on different columns with AND', async () => {
    const df = data()
    const values = await loadAll(df, ['country', 'year'])
    const filters = [
      { column: 'country', keys: new Set([valueKey('GUF'), valueKey(null)]), labels: [] },
      { column: 'year', keys: new Set([valueKey(2024)]), labels: [] },
    ]
    expect([...matchingRows(df.numRows, filters, values)]).toEqual([0, 3, 4])
  })
  it('can leave out the filter of one column', async () => {
    const df = data()
    const values = await loadAll(df, ['country', 'year'])
    const filters = [
      { column: 'country', keys: new Set([valueKey('FRA')]), labels: [] },
      { column: 'year', keys: new Set([valueKey(2023)]), labels: [] },
    ]
    expect([...matchingRows(df.numRows, filters, values, 'country')]).toEqual([2, 5])
  })
  it('keeps all rows without filters', () => {
    expect([...matchingRows(3, [], new Map())]).toEqual([0, 1, 2])
  })
})

describe('valueCounts', () => {
  it('counts the values of the given rows, ordered by value with empty values last', async () => {
    const df = data()
    const values = await loadAll(df, ['country'])
    const counts = valueCounts(values.get('country') ?? [], matchingRows(df.numRows, [], values))
    expect(counts.map(c => [c.label, c.count])).toEqual([['DEU', 1], ['FRA', 1], ['GUF', 3], ['(empty)', 1]])
  })
  it('orders numbers numerically', () => {
    const counts = valueCounts([10, 9, 100, 9], new Uint32Array([0, 1, 2, 3]))
    expect(counts.map(c => c.value)).toEqual([9, 10, 100])
  })
})

describe('filteredDataFrame', () => {
  it('shows only the given rows, with the row numbers of the file', async () => {
    const filtered = filteredDataFrame(data(), new Uint32Array([0, 2, 4]))
    expect(filtered.numRows).toBe(3)
    await filtered.fetch?.({ rowStart: 0, rowEnd: 3, columns: ['n'] })
    expect([0, 1, 2].map(row => filtered.getCell({ row, column: 'n' })?.value)).toEqual([1, 3, 5])
    expect([0, 1, 2].map(row => filtered.getRowNumber({ row })?.value)).toEqual([0, 2, 4])
  })
  it('fetches neighbouring rows of the file in one request', async () => {
    const df = data()
    const fetch = vi.fn(() => Promise.resolve())
    const filtered = filteredDataFrame({ ...df, fetch }, new Uint32Array([0, 1, 2, 4, 5]))
    await filtered.fetch?.({ rowStart: 1, rowEnd: 5, columns: ['n'] })
    expect(fetch.mock.calls).toEqual([
      [{ rowStart: 1, rowEnd: 3, columns: ['n'], signal: undefined }],
      [{ rowStart: 4, rowEnd: 6, columns: ['n'], signal: undefined }],
    ])
  })
  it('rejects rows outside the filtered rows', () => {
    const filtered = filteredDataFrame(data(), new Uint32Array([1]))
    expect(() => filtered.getCell({ row: 1, column: 'n' })).toThrow()
  })
  it('can be sorted', async () => {
    const sorted = sortableDataFrame(filteredDataFrame(data(), new Uint32Array([0, 2, 4])))
    const orderBy = [{ column: 'n', direction: 'descending' as const }]
    await sorted.fetch?.({ rowStart: 0, rowEnd: 3, columns: ['n', 'country'], orderBy })
    expect([0, 1, 2].map(row => sorted.getCell({ row, column: 'n', orderBy })?.value)).toEqual([5, 3, 1])
    expect([0, 1, 2].map(row => sorted.getRowNumber({ row, orderBy })?.value)).toEqual([4, 2, 0])
  })
})
