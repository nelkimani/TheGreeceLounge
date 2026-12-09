// Shared by "Issue to store" and "Issue to counter": sort choices, paging size and the Enter-key jump between quantity boxes.
import type { KeyboardEvent } from 'react'

export type StockRow = { product_id: string; name: string; category: string | null; store_qty: number; counter_qty: number }

export const SORTS = [
  ['az', 'A to Z'],
  ['counter_low', 'Counter: lowest first'],
  ['store_low', 'Store: lowest first'],
  ['store_high', 'Store: highest first'],
  ['category', 'By category'],
] as const
export type SortId = typeof SORTS[number][0]

// Each screen remembers its own choice on the device.
export const readSort = (key: string): SortId => {
  try { const v = localStorage.getItem(key); return SORTS.some(s => s[0] === v) ? v as SortId : 'az' } catch { return 'az' }
}
export const saveSort = (key: string, v: SortId) => { try { localStorage.setItem(key, v) } catch { /* not remembered */ } }

export const PAGE = 40   // rows drawn at a time; more are added as the list is scrolled

const byName = (a: StockRow, b: StockRow) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
export const sorters: Record<SortId, (a: StockRow, b: StockRow) => number> = {
  az: byName,
  counter_low: (a, b) => Number(a.counter_qty) - Number(b.counter_qty) || byName(a, b),
  store_low: (a, b) => Number(a.store_qty) - Number(b.store_qty) || byName(a, b),
  store_high: (a, b) => Number(b.store_qty) - Number(a.store_qty) || byName(a, b),
  category: (a, b) => (a.category ?? '￿').localeCompare(b.category ?? '￿', 'en', { sensitivity: 'base' }) || byName(a, b),
}

// Enter in a quantity box jumps to the next drink, so a whole delivery can be typed without touching the screen.
export function nextBox(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== 'Enter') return
  e.preventDefault()
  const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-qty]'))
  const i = all.indexOf(e.currentTarget)
  if (all[i + 1]) { all[i + 1].focus(); all[i + 1].scrollIntoView({ block: 'center' }) } else e.currentTarget.blur()
}
