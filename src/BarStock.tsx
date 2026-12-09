import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { supabase, Profile, can } from './supabase'
import { Btn, Keypad, HomeBtn } from './ui'
import { isNetworkError, uid } from './lib'

type Row = { product_id: string; name: string; base_unit: string; category: string | null; reorder_level: number | null; on_hand: number; low: boolean; negative: boolean }
type Mode = 'menu' | 'count' | 'in' | 'out'

const OUT_TYPES: [string, string][] = [['wastage', 'Wastage'], ['breakage', 'Breakage'], ['complimentary', 'Complimentary'], ['staff_meal', 'Staff meal']]
const OUT_REASONS = ['Broken bottle', 'Spilled', 'Expired', 'Customer complaint', 'Manager sample', 'Other']
const COUNT_REASONS = ['Miscount earlier', 'Breakage not recorded', 'Spillage', 'Unknown', 'Other']

export default function BarStock({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [rows, setRows] = useState<Row[]>([])
  const [selId, setSelId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<'all' | 'low'>('all')
  const [cat, setCat] = useState('')
  const [order, setOrder] = useState<'name' | 'lowest'>('name')
  const [sheetH, setSheetH] = useState(0)
  const panel = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>('menu')
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const [outType, setOutType] = useState('wastage')
  const [inType, setInType] = useState('opening')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [bad, setBad] = useState(false)
  const key = useState(() => ({ k: uid() }))[0]

  const load = useCallback(async () => {
    const { data } = await supabase.from('bar_stock').select('*').order('name')
    if (data) setRows(data as Row[])
  }, [])
  useEffect(() => { load() }, [load])
  const sel = rows.find(r => r.product_id === selId) ?? null   // always the latest figures, also after saving

  const cats = useMemo(() => [...new Set(rows.map(r => r.category).filter((c): c is string => !!c))].sort(), [rows])
  const lowCount = rows.filter(r => r.low || r.negative).length
  const shown = useMemo(() => rows.filter(r =>
    (!cat || (cat === '__none' ? !r.category : r.category === cat))
    && (filter === 'all' || r.low || r.negative)
    && (!search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase())))
    .sort(order === 'lowest' ? (a, b) => Number(a.on_hand) - Number(b.on_hand) || a.name.localeCompare(b.name) : (a, b) => a.name.localeCompare(b.name)),
    [rows, cat, filter, search, order])

  // On phones the panel is a sheet at the bottom of the screen; the list gets matching space so nothing hides behind it
  useEffect(() => {
    const el = panel.current
    if (!el || !selId) { setSheetH(0); return }
    const ro = new ResizeObserver(() => setSheetH(el.offsetHeight))
    ro.observe(el); setSheetH(el.offsetHeight)
    return () => ro.disconnect()
  }, [selId])

  const reset = () => { setQty(''); setReason(''); key.k = uid() }
  const open = (m: Mode) => { setMode(m); reset(); setMsg('') }
  const q = qty === '' ? 0 : Number(qty)
  const canIn = can(profile, 'goods.receive') || can(profile, 'stock.adjust')
  const direct = can(profile, 'stock.adjust')

  const run = async () => {
    if (!sel || busy) return
    setBusy(true); setMsg(''); setBad(false)
    let error: { code?: string; message: string } | null = null
    let ok = ''
    if (mode === 'count') {
      ({ error } = await supabase.rpc('record_stock_count', { p_product: sel.product_id, p_counted: q, p_explanation: reason || null }))
      ok = 'Count recorded.'
    } else if (mode === 'in') {
      ({ error } = await supabase.rpc('stock_in', { p_product: sel.product_id, p_qty: q, p_type: inType, p_note: reason || null, p_key: key.k }))
      ok = 'Stock added.'
    } else if (mode === 'out') {
      if (direct) {
        ({ error } = await supabase.rpc('post_stock_out', { p_product: sel.product_id, p_qty: q, p_type: outType, p_reason: reason, p_key: key.k }))
        ok = 'Recorded.'
      } else {
        ({ error } = await supabase.rpc('request_stock_out', { p_product: sel.product_id, p_qty: q, p_type: outType, p_reason: reason, p_key: key.k }))
        ok = 'Sent to the manager for approval. Stock changes only after they approve.'
      }
    }
    setBusy(false)
    if (error) { setBad(true); setMsg(isNetworkError(error) ? 'No connection – NOT recorded. Try again.' : error.message); return }
    setMsg(ok); reset(); setMode('menu'); load()
  }

  const chip = (t: string, on: boolean, f: () => void) => (
    <button key={t} onClick={f} className={`h-[3.75rem] rounded-xl px-4 text-lg font-semibold ${on ? 'bg-amber-500 text-on-accent' : 'bg-slate-700'}`}>{t}</button>
  )

  const diff = mode === 'count' && qty !== '' && sel ? q - Number(sel.on_hand) : null
  const inputCls = 'h-12 rounded-lg border border-slate-500 bg-slate-900 px-3 text-lg'

  return (
    <div className="grid grid-cols-1 gap-4 p-3 lg:grid-cols-[1fr_460px] lg:p-4" style={{ '--sheet': `${sheetH}px` } as CSSProperties}>
      <div className="min-w-0 max-lg:pb-[var(--sheet)]">
        <div className="mb-2 flex items-center gap-3">
          <h2 className="mr-auto text-3xl font-bold">Bar stock</h2>
          <HomeBtn onClick={onDone} />
        </div>

        {/* search, filters and sort stay pinned while the list scrolls */}
        <div className="sticky top-0 z-20 -mx-3 mb-2 space-y-2 border-b border-slate-700 bg-slate-900 px-3 pb-2 pt-1 lg:-mx-4 lg:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <input className={inputCls + ' min-w-0 flex-1 md:max-w-md'} type="search" placeholder="Search products" value={search}
                   onChange={e => setSearch(e.target.value)} aria-label="Search products" />
            {search && <Btn kind="ghost" onClick={() => setSearch('')}>Clear</Btn>}
            <label className="flex items-center gap-2 text-base text-slate-300">Sort
              <select className={inputCls} value={order} onChange={e => setOrder(e.target.value as 'name' | 'lowest')} aria-label="Sort products">
                <option value="name">A to Z</option><option value="lowest">Lowest stock first</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filters">
            <button type="button" onClick={() => setFilter(f => f === 'low' ? 'all' : 'low')} aria-pressed={filter === 'low'}
              className={`h-11 shrink-0 rounded-full border-2 px-4 text-base font-semibold ${filter === 'low' ? 'border-amber-500 bg-amber-500 text-on-accent' : 'border-amber-500 text-amber-300'}`}>
              Needs attention <span className="opacity-80">{lowCount}</span></button>
            {[['', 'All', rows.length] as const, ...cats.map(c => [c, c, rows.filter(r => r.category === c).length] as const)].map(([id, label, count]) => (
              <button key={id} type="button" onClick={() => setCat(id)} aria-pressed={cat === id}
                className={`h-11 shrink-0 rounded-full px-4 text-base font-semibold ${cat === id ? 'bg-amber-500 text-on-accent' : 'bg-slate-700'}`}>{label} <span className="opacity-70">{count}</span></button>))}
          </div>
        </div>
        <div className="mb-2 text-sm text-slate-400">Showing {shown.length} of {rows.length} products</div>

        <div className="space-y-2">
          {shown.map(r => (
            <button key={r.product_id} onClick={() => { setSelId(r.product_id); open('menu') }} aria-pressed={selId === r.product_id}
              className={`flex w-full items-center gap-3 rounded-xl p-3 text-left text-xl ${selId === r.product_id ? 'bg-amber-600 text-on-accent ring-2 ring-amber-300' : 'bg-slate-800 hover:bg-slate-700'}`}>
              <span className="min-w-0 flex-1">{r.name}<span className="ml-2 text-base opacity-70">{r.category}</span></span>
              {r.negative && <span className="rounded bg-red-700 px-2 py-1 text-base font-bold text-white">NEGATIVE</span>}
              {r.low && !r.negative && <span className="rounded bg-amber-500 px-2 py-1 text-base font-bold text-on-accent">LOW</span>}
              <span className="w-32 shrink-0 text-right text-3xl font-bold tabular-nums">{Number(r.on_hand)} <span className="text-base font-normal">{r.base_unit}</span></span>
            </button>
          ))}
          {rows.length === 0 && <div className="text-xl text-slate-400">No bar products yet.</div>}
          {rows.length > 0 && shown.length === 0 && <div className="text-xl text-slate-400">No products match.</div>}
        </div>
      </div>

      {/* Action panel: pinned beside the list on wide screens, a sheet at the bottom on phones */}
      <div ref={panel} className={`rounded-xl bg-slate-800 p-4 lg:sticky lg:top-3 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto
        max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:max-h-[88dvh] max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:border-t-2 max-lg:border-amber-500 max-lg:shadow-[0_-8px_24px_rgb(0_0_0/0.45)] ${sel ? '' : 'max-lg:hidden'}`}>
        {msg && <div className={`mb-3 rounded-lg p-3 text-lg font-semibold ${bad ? 'bg-red-700' : 'bg-green-700'}`} role="status">{msg}</div>}
        {!sel && <div className="text-xl text-slate-400">Choose a product to count it, add stock or record wastage.</div>}
        {sel && (
          <div className="mb-3 flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-2xl font-bold">{sel.name}</div>
              <div className="text-lg text-slate-300">In the bar now: <b className="text-2xl tabular-nums text-slate-100">{Number(sel.on_hand)}</b> {sel.base_unit}
                {sel.reorder_level != null && <span className="ml-2 text-sm text-slate-400">(reorder at {Number(sel.reorder_level)})</span>}</div>
            </div>
            <button type="button" onClick={() => { setSelId(null); open('menu') }} aria-label="Close"
              className="h-12 w-12 shrink-0 rounded-xl bg-slate-700 text-2xl">✕</button>
          </div>)}
        {sel && mode === 'menu' && (
          <div className="flex flex-col gap-3">
            {can(profile, 'stock.count') && <Btn onClick={() => open('count')}>Count stock</Btn>}
            {direct && <Btn kind="ghost" onClick={() => open('in')}>Add opening stock</Btn>}
            {canIn && <div className="text-sm text-slate-400">New deliveries go into the store first: use Issue to store, then Issue to counter.</div>}
            {(direct || can(profile, 'station.bar')) && <Btn kind="ghost" onClick={() => open('out')}>{direct ? 'Wastage / breakage / complimentary' : 'Request wastage / breakage'}</Btn>}
          </div>
        )}
        {sel && mode !== 'menu' && (
          <div className="flex flex-col gap-3">
            <div className="text-xl font-semibold text-amber-300">{mode === 'count' ? 'Count stock' : mode === 'in' ? 'Add stock' : direct ? 'Stock out' : 'Request stock out'}</div>
            {mode === 'out' && <div className="flex flex-wrap gap-2">{OUT_TYPES.map(([c, n]) => chip(n, outType === c, () => setOutType(c)))}</div>}
            {mode === 'in' && <div className="flex gap-2">{chip('Opening stock', true, () => setInType('opening'))}</div>}
            <div className="h-btn rounded-xl border-2 border-amber-500 bg-slate-900 px-4 text-4xl font-bold leading-[var(--btn-h)]">
              {qty ? `${q} ${sel.base_unit}` : <span className="text-xl font-normal text-slate-500">{mode === 'count' ? 'Quantity counted' : 'Quantity'}</span>}</div>
            {diff !== null && (
              <div className={`rounded-lg px-3 py-2 text-lg font-semibold ${diff === 0 ? 'bg-green-800' : 'bg-amber-700'}`}>
                Book {Number(sel.on_hand)} · Counted {q} · {diff === 0 ? 'Matches' : `Difference ${diff > 0 ? '+' : ''}${diff}`}</div>)}
            <Keypad onDigit={d => setQty(v => (v + d).replace(/^0+(?=\d)/, '').slice(0, 6))} onBack={() => setQty(v => v.slice(0, -1))} onClear={() => setQty('')} />
            {(mode === 'out' || mode === 'count') && (
              <div className="flex flex-wrap gap-2">{(mode === 'out' ? OUT_REASONS : COUNT_REASONS).map(r => chip(r, reason === r, () => setReason(r)))}</div>
            )}
            <div className="flex gap-3">
              <Btn kind="ghost" onClick={() => open('menu')}>Cancel</Btn>
              <Btn onClick={run} disabled={busy || (mode !== 'count' && q <= 0) || (mode === 'count' && qty === '') || (mode === 'out' && !reason)}>
                {busy ? 'Saving…' : mode === 'count' ? 'Save count' : mode === 'out' && !direct ? 'Send for approval' : 'Save'}</Btn>
            </div>
            {mode === 'count' && <div className="text-sm text-slate-400">If your count differs from the book, pick a reason. The difference is recorded and the book is corrected.</div>}
          </div>
        )}
      </div>
    </div>
  )
}
