import { useCallback, useEffect, useState } from 'react'
import { Loader2, AlertTriangle, CheckCircle2, XCircle, Info, Inbox } from 'lucide-react'
import { errMsg } from '../services/api.js'

export const cx = (...a) => a.filter(Boolean).join(' ')

export function Btn({ children, variant = 'primary', size = 'md', loading, className, ...p }) {
  const v = { primary: 'bg-navy-900 text-white hover:bg-navy-700', teal: 'bg-teal-600 text-white hover:bg-teal-700', danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50', warn: 'bg-orange-500 text-white hover:bg-orange-600' }[variant]
  const s = { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2.5 text-sm', lg: 'px-5 py-3 text-base' }[size]
  return (
    <button {...p} disabled={p.disabled || loading} className={cx('inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed', v, s, className)}>
      {loading && <Loader2 size={14} className="animate-spin" />}{children}
    </button>
  )
}

export const Card = ({ children, className, title, action }) => (
  <div className={cx('card p-5', className)}>
    {(title || action) && <div className="flex items-center justify-between mb-3"><h3 className="font-bold text-navy-900">{title}</h3>{action}</div>}
    {children}
  </div>
)

const tone = { green: 'bg-emerald-50 text-emerald-700 border-emerald-200', orange: 'bg-orange-50 text-orange-700 border-orange-200', red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200', gray: 'bg-slate-100 text-slate-600 border-slate-200', teal: 'bg-teal-50 text-teal-700 border-teal-200' }
export const Badge = ({ children, color = 'gray' }) => <span className={cx('inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold', tone[color])}>{children}</span>
export const statusColor = (s) => ({ accepted: 'green', conflict: 'orange', rejected: 'red', pending: 'blue', deferred: 'gray', issued: 'blue', redeemed: 'green', revoked: 'red', open: 'orange', resolved: 'green', active: 'green', rotated: 'gray', HIGH: 'red', MEDIUM: 'orange', LOW: 'green' }[s] || 'gray')

export function Kpi({ icon: Icon, label, value, sub, color = 'blue' }) {
  const c = { blue: 'bg-blue-50 text-blue-700', green: 'bg-emerald-50 text-emerald-700', orange: 'bg-orange-50 text-orange-700', red: 'bg-red-50 text-red-700', teal: 'bg-teal-50 text-teal-700' }[color]
  return (
    <div className="card p-4 flex items-center gap-3">
      <div className={cx('h-11 w-11 rounded-xl flex items-center justify-center shrink-0', c)}><Icon size={22} /></div>
      <div className="min-w-0"><div className="text-2xl font-extrabold text-navy-900 leading-none">{value ?? '–'}</div><div className="text-xs text-slate-500 mt-1 truncate">{label}</div>{sub && <div className="text-[11px] text-slate-400">{sub}</div>}</div>
    </div>
  )
}

export function Alert({ type = 'info', title, children, className }) {
  const m = { info: ['bg-blue-50 border-blue-200 text-blue-900', Info], ok: ['bg-emerald-50 border-emerald-200 text-emerald-900', CheckCircle2],
    warn: ['bg-orange-50 border-orange-200 text-orange-900', AlertTriangle], err: ['bg-red-50 border-red-200 text-red-900', XCircle] }[type]
  const Icon = m[1]
  return <div className={cx('rounded-xl border p-3 text-sm flex gap-2.5', m[0], className)}><Icon size={18} className="shrink-0 mt-0.5" /><div className="min-w-0">{title && <div className="font-semibold">{title}</div>}{children}</div></div>
}

export const Spinner = ({ label = 'Loading…' }) => <div className="flex items-center justify-center gap-2 py-10 text-slate-500 text-sm"><Loader2 className="animate-spin" size={18} />{label}</div>
export const Empty = ({ title = 'Nothing here yet', hint }) => <div className="text-center py-10 text-slate-500"><Inbox className="mx-auto mb-2 text-slate-300" size={36} /><div className="font-semibold">{title}</div>{hint && <div className="text-xs mt-1">{hint}</div>}</div>

export const Field = ({ label, error, hint, children }) => <div><label className="lbl">{label}</label>{children}{hint && !error && <div className="text-[11px] text-slate-400 mt-1">{hint}</div>}{error && <div className="text-[11px] text-red-600 mt-1">{error}</div>}</div>

export function PageHeader({ title, sub, right }) {
  return <div className="flex flex-wrap items-start justify-between gap-3 mb-5"><div><h1 className="text-2xl font-extrabold text-navy-900">{title}</h1>{sub && <p className="text-sm text-slate-500 mt-0.5">{sub}</p>}</div>{right}</div>
}

export function Modal({ open, onClose, title, children, wide }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-navy-950/60 p-0 sm:p-4 no-print" onClick={onClose}>
      <div className={cx('bg-white w-full rounded-t-2xl sm:rounded-2xl max-h-[92vh] overflow-auto p-5', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3"><h3 className="font-bold text-lg text-navy-900">{title}</h3><button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none" aria-label="Close">×</button></div>
        {children}
      </div>
    </div>
  )
}

/** Load data from the API with loading + error state. */
export function useLoad(fn, deps = []) {
  const [state, set] = useState({ data: null, loading: true, error: null })
  const run = useCallback(async () => {
    set((s) => ({ ...s, loading: true, error: null }))
    try { set({ data: await fn(), loading: false, error: null }) } catch (e) { set({ data: null, loading: false, error: errMsg(e) }) }
  }, deps) // eslint-disable-line
  useEffect(() => { run() }, [run])
  return { ...state, reload: run }
}

export const fmtTime = (s) => { if (!s) return '–'; const d = new Date(s); return isNaN(d) ? s : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }
export const short = (h, n = 10) => (h ? `${h.slice(0, n)}…` : '–')
