import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { supabase, Profile, can } from './supabase'
import { Btn, HomeBtn } from './ui'
import { confirmDialog, toast } from './feedback'
import { uid } from './lib'
import EntryHistory, { Entry } from './EntryHistory'

// Stock flow: new drinks are put into the STORE here first. Then "Issue to counter" moves part of it to the counter,
// which is what the waiters sell from. Quantities only; use Purchasing when the prices paid must be recorded.

type Row = { product_id: string; name: string; category: string | null; base_unit: string; store_qty: number; counter_qty: number; reorder_level: number | null }
const input = 'h-12 rounded-lg border border-slate-500 bg-slate-900 px-3 text-lg'
const n = (x: number) => Number(x).toLocaleString('en-KE', { maximumFractionDigits: 3 })

// Sorting. Typing a quantity never re-orders the list (rows must not jump under the finger).
const SORTS = [
  ['az', 'A to Z'],
  ['counter_low', 'Counter: lowest first'],
  ['store_low', 'Store: lowest first'],
  ['store_high', 'Store: highest first'],
  ['category', 'By category'],
] as const
type SortId = typeof SORTS[number][0]
const SORT_KEY = 'issue-to-store-sort'
const readSort = (): SortId => { try { const v = localStorage.getItem(SORT_KEY); return SORTS.some(s => s[0] === v) ? v as SortId : 'az' } catch { return 'az' } }
const PAGE = 40                       // rows drawn at a time; more are added as you scroll
const byName = (a: Row, b: Row) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
const sorters: Record<SortId, (a: Row, b: Row) => number> = {
  az: byName,
  counter_low: (a, b) => Number(a.counter_qty) - Number(b.counter_qty) || byName(a, b),
  store_low: (a, b) => Number(a.store_qty) - Number(b.store_qty) || byName(a, b),
  store_high: (a, b) => Number(b.store_qty) - Number(a.store_qty) || byName(a, b),
  category: (a, b) => (a.category ?? '\uffff').localeCompare(b.category ?? '\uffff', 'en', { sensitivity: 'base' }) || byName(a, b),
}

export default function IssueToStore({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [tab, setTab] = useState<'issue' | 'history'>('issue')
  const [rows, setRows] = useState<Row[]>([])
  const [history, setHistory] = useState<Entry[]>([])
  const [qty, setQty] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')          // the search that is applied
  const [draft, setDraft] = useState('')   // what is typed in the box
  const [cat, setCat] = useState('')
  const [sort, setSort] = useState<SortId>(readSort)
  const [onlyEntered, setOnlyEntered] = useState(false)
  const [limit, setLimit] = useState(PAGE)
  const [fixOpen, setFixOpen] = useState(false)
  const sentinel = useRef<HTMLDivElement>(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [problems, setProblems] = useState<{ name: string; problem: string }[]>([])
  const key = useRef(uid())
  // a manager edits any entry; anyone else can correct their own entries for 24 hours
  const isManager = can(profile, 'close.approve')
  const canEdit = (e: Entry) => isManager || (e.by === profile.full_name && Date.now() - new Date(e.at).getTime() < 24 * 3600 * 1000)

  const load = useCallback(async () => {
    const [o, h] = await Promise.all([supabase.rpc('stock_overview'), supabase.rpc('store_receipt_history', { p_days: 14 })])
    if (o.error) setErr(o.error.message); else setRows((o.data ?? []) as Row[])
    if (!h.error) setHistory(((h.data ?? []) as (Omit<Entry, 'by'> & Record<string, unknown>)[]).map(x => ({ ...x, by: (x as Record<string, unknown>)['received_by'] as string | null })) as Entry[])
    setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const cats = useMemo(() => [...new Set(rows.map(r => r.category).filter((c): c is string => !!c))].sort(), [rows])
  const catCount = useMemo(() => { const m = new Map<string, number>(); rows.forEach(r => { const k = r.category ?? '__none'; m.set(k, (m.get(k) ?? 0) + 1) }); return m }, [rows])
  const shown = useMemo(() => rows.filter(r =>
    (!cat || (cat === '__none' ? !r.category : r.category === cat))
    && (!onlyEntered || Number(qty[r.product_id]) > 0)
    && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()))).sort(sorters[sort]),
    [rows, cat, q, sort, onlyEntered, qty])
  const visible = shown.slice(0, limit)
  // start from the top again whenever the filter or the sort changes
  useEffect(() => { setLimit(PAGE) }, [cat, q, sort, onlyEntered])
  // infinite scroll: when the end marker comes into view, draw the next page
  useEffect(() => {
    const el = sentinel.current
    if (!el || limit >= shown.length) return
    const io = new IntersectionObserver(es => { if (es[0].isIntersecting) setLimit(l => l + PAGE) }, { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
  }, [limit, shown.length, tab])
  const chooseSort = (v: SortId) => { setSort(v); try { localStorage.setItem(SORT_KEY, v) } catch { /* not remembered */ } }
  // Enter in a quantity box jumps to the next drink, so a whole delivery can be typed without touching the screen
  const nextBox = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-qty]'))
    const i = all.indexOf(e.currentTarget)
    if (all[i + 1]) { all[i + 1].focus(); all[i + 1].scrollIntoView({ block: 'center' }) } else e.currentTarget.blur()
  }

  const recent = history.filter(h => Date.now() - new Date(h.at).getTime() < 24 * 3600 * 1000 && canEdit(h))
  const lines = rows.filter(r => Number(qty[r.product_id]) > 0)
  const units = lines.reduce((s, r) => s + Number(qty[r.product_id]), 0)

  const submit = async () => {
    if (busy || lines.length === 0) return
    const ok = await confirmDialog({
      title: 'Put into the store?',
      message: `${lines.length} drink${lines.length === 1 ? '' : 's'}, ${n(units)} units will be added to the store. They reach the counter, where waiters sell, only after you issue them there.`,
      confirmText: 'Put in store',
    })
    if (!ok) return
    setBusy(true); setErr(''); setProblems([])
    const { data, error } = await supabase.rpc('receive_to_store', {
      p_lines: lines.map(r => ({ product_id: r.product_id, qty: Number(qty[r.product_id]) })), p_note: note || null, p_key: key.current })
    setBusy(false)
    if (error) { setErr(error.message); return }
    const res = data as { ok: boolean; errors?: { name: string; problem: string }[]; units?: number; lines?: number }
    if (!res.ok) { setProblems(res.errors ?? []); return }
    toast(`Added ${n(res.units ?? units)} units (${res.lines ?? lines.length} drinks) to the store.`)
    setQty({}); setNote(''); key.current = uid(); load()
  }

  return (
    <div className="mx-auto max-w-5xl p-3 md:p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-3xl font-bold">Issue to store</h2>
        <HomeBtn onClick={onDone} className="!h-12" />
      </div>
      <p className="mb-3 text-slate-300">When drinks arrive, put them into the <b>store</b> here first. Then use <b>Issue to counter</b> to move what you need to the counter, which is what waiters sell from. This records quantities only; use Purchasing if you want the supplier and prices paid recorded.</p>
      <div className="mb-3 flex gap-2">
        {([['issue', 'Receive'], ['history', 'History']] as const).map(([t, l]) => (
          <button key={t} onClick={() => setTab(t)} className={`h-12 rounded-xl px-6 text-lg font-semibold ${tab === t ? 'bg-amber-500 text-on-accent' : 'bg-slate-700'}`}>{l}</button>))}
      </div>
      {err && <div className="mb-3 rounded-lg bg-red-700 p-3 text-lg font-semibold">{err}</div>}
      {problems.length > 0 && (
        <section className="mb-3 rounded-xl border-2 border-red-500 bg-slate-800 p-3">
          <h3 className="mb-1 text-xl font-bold text-red-300">Nothing was added. Fix these:</h3>
          <ul className="list-disc pl-6 text-lg">{problems.map((p, i) => <li key={i}>{p.name} {p.problem}.</li>)}</ul>
        </section>)}

      {loading ? <div className="text-slate-400">Loading…</div> : tab === 'history' ? (
        <EntryHistory rows={history} canEdit={canEdit} empty="Nothing has been put into the store in the last 14 days." onChanged={load} />
      ) : (
        <>
          {recent.length > 0 && (
            <section className="mb-3 rounded-xl border border-slate-600 bg-slate-800/50">
              <button type="button" onClick={() => setFixOpen(o => !o)} aria-expanded={fixOpen}
                className="flex h-12 w-full items-center gap-2 px-3 text-left text-lg font-semibold">
                <span className="mr-auto">Made a mistake? Fix a recent entry <span className="rounded-full bg-amber-500 px-2 text-base text-on-accent">{recent.length}</span></span>
                <span aria-hidden="true">{fixOpen ? '▲' : '▼'}</span>
              </button>
              {fixOpen && (
                <div className="max-h-[50vh] overflow-y-auto border-t border-slate-700 p-3">
                  <EntryHistory rows={recent} canEdit={canEdit} empty="" onChanged={load} />
                </div>)}
            </section>)}

          {/* search + sort + categories stay pinned while the list scrolls */}
          <div className="sticky top-0 z-20 -mx-3 mb-2 space-y-2 border-b border-slate-700 bg-slate-900 px-3 pb-2 pt-1 md:-mx-4 md:px-4">
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setQ(draft) }}>
              <input className={input + ' min-w-0 flex-1 md:max-w-md'} type="search" placeholder="Search drinks" value={draft}
                     onChange={e => { setDraft(e.target.value); setQ(e.target.value) }} aria-label="Search drinks" />
              {(draft || q) && <Btn kind="ghost" onClick={() => { setDraft(''); setQ('') }}>Clear</Btn>}
              <label className="flex items-center gap-2 text-base text-slate-300">Sort
                <select className={input + ' !h-12'} value={sort} onChange={e => chooseSort(e.target.value as SortId)} aria-label="Sort drinks">
                  {SORTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
            </form>
            <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Categories">
              {lines.length > 0 && (
                <button type="button" onClick={() => setOnlyEntered(o => !o)} aria-pressed={onlyEntered}
                  className={`h-11 shrink-0 rounded-full border-2 px-4 text-base font-semibold ${onlyEntered ? 'border-amber-500 bg-amber-500 text-on-accent' : 'border-amber-500 text-amber-300'}`}>
                  Entered <span className="opacity-80">{lines.length}</span></button>)}
              {[['', 'All', rows.length] as const, ...cats.map(c => [c, c, catCount.get(c) ?? 0] as const),
                ...(catCount.has('__none') ? [['__none', 'No category', catCount.get('__none') ?? 0] as const] : [])].map(([id, label, count]) => (
                <button key={id} type="button" onClick={() => setCat(id)} aria-pressed={cat === id}
                  className={`h-11 shrink-0 rounded-full px-4 text-base font-semibold ${cat === id ? 'bg-amber-500 text-on-accent' : 'bg-slate-700'}`}>{label} <span className="opacity-70">{count}</span></button>))}
            </div>
          </div>
          <div className="mb-2 text-sm text-slate-400">Showing {Math.min(visible.length, shown.length)} of {shown.length}{shown.length !== rows.length ? ` (${rows.length} drinks in all)` : ' drinks'}{lines.length > 0 ? ` · ${lines.length} with a quantity entered (kept while you search)` : ''}</div>
          <div className="hidden grid-cols-[1fr_90px_90px_120px] gap-3 px-3 text-sm text-slate-400 md:grid"><span>Drink</span><span className="text-right">Store</span><span className="text-right">Counter</span><span>Receive</span></div>
          <div className="space-y-2">
            {shown.length === 0 && <div className="text-xl text-slate-400">No drinks match.</div>}
            {visible.map((r, i) => {
              const v = qty[r.product_id] ?? ''
              const low = r.reorder_level != null && Number(r.counter_qty) <= Number(r.reorder_level)
              const newGroup = sort === 'category' && (i === 0 || (visible[i - 1].category ?? '') !== (r.category ?? ''))
              return (
                <div key={r.product_id}>
                  {newGroup && <div className="mb-1 mt-3 text-sm font-bold uppercase tracking-wide text-amber-300">{r.category ?? 'No category'}</div>}
                  <div className={`grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 rounded-xl bg-slate-800 p-3 md:grid-cols-[1fr_90px_90px_120px] ${Number(v) > 0 ? 'ring-2 ring-amber-500' : ''}`}>
                    <div className="min-w-0 text-lg font-semibold">{r.name}
                      {low && <span className="ml-2 rounded bg-amber-500 px-2 text-sm font-bold text-on-accent">COUNTER LOW</span>}
                      {Number(r.counter_qty) < 0 && <span className="ml-2 rounded bg-red-700 px-2 text-sm font-bold">NEGATIVE</span>}
                    </div>
                    <div className="row-span-2 md:row-span-1 md:order-last">
                      <input className={input + ' w-24 scroll-mb-32 md:w-full'} type="number" inputMode="decimal" min="0" placeholder="0" value={v} data-qty
                        enterKeyHint="next" onFocus={e => e.currentTarget.select()} onKeyDown={nextBox}
                        onChange={e => setQty(st => ({ ...st, [r.product_id]: e.target.value }))} aria-label={`Issue ${r.name}`} />
                    </div>
                    <div className="flex gap-4 text-slate-300 md:contents">
                      <span className="md:text-right md:text-lg md:tabular-nums"><span className="md:hidden">Store </span><b className="text-lg tabular-nums text-slate-100">{n(r.store_qty)}</b></span>
                      <span className="md:text-right md:text-lg md:tabular-nums"><span className="md:hidden">Counter </span><b className="text-lg tabular-nums text-slate-100">{n(r.counter_qty)}</b></span>
                    </div>
                  </div>
                </div>)
            })}
          </div>
          {visible.length < shown.length && (
            <div ref={sentinel} className="py-4 text-center">
              <Btn kind="ghost" onClick={() => setLimit(l => l + PAGE)}>Show more ({shown.length - visible.length} left)</Btn>
            </div>)}
          {/* Sits in the page itself (not floating over it), so the last drinks are never hidden behind it */}
          <div className="sticky bottom-0 z-20 mt-3 rounded-xl border border-slate-600 bg-slate-900 p-3 shadow-[0_-6px_16px_rgb(0_0_0/0.35)]">
            <div className="flex flex-wrap items-center gap-3">
              <input className={input + ' min-w-0 flex-1 md:max-w-xs'} placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} />
              <div className="text-lg"><b>{lines.length}</b> drink{lines.length === 1 ? '' : 's'} · <b>{n(units)}</b> units</div>
              {lines.length > 0 && <Btn kind="ghost" onClick={async () => { if (await confirmDialog({ title: 'Clear what you entered?', message: `${lines.length} quantit${lines.length === 1 ? 'y' : 'ies'} will be removed. Nothing has been saved yet.`, confirmText: 'Clear' })) { setQty({}); setOnlyEntered(false) } }}>Clear entries</Btn>}
              <Btn onClick={submit} disabled={busy || lines.length === 0}>{busy ? 'Saving…' : 'Put in store'}</Btn>
            </div>
          </div>
        </>)}
    </div>
  )
}
