import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Pencil } from 'lucide-react'
import { get, put, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Modal, PageHeader, Spinner, useLoad, fmtTime } from '../components/ui.jsx'

export default function Stock() {
  const { user } = useApp()
  const canRecon = user.role !== 'volunteer'
  const { data, loading, error, reload } = useLoad(async () => (canRecon ? get('/api/stock/reconcile') : { rows: (await get('/api/stock')).map((s) => ({ ...s, flags: [], ok: true })), unusual_patterns: [] }), [])
  const [edit, setEdit] = useState(null), [val, setVal] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true); setErr('')
    try { await put('/api/stock/allocate', { camp_code: edit.camp_code, package_code: edit.package_code, quantity: +val }); setEdit(null); reload() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  if (loading) return <Spinner />
  if (error) return <Alert type="err">{error}</Alert>
  return (
    <div>
      <PageHeader title="Stock management" sub="Allocated vs distributed per camp, reconciled against signed redemptions." />
      {user.role !== 'admin' && <Alert type="info" className="mb-4">Only the Authority Admin can change allocations. You can view stock and flags.</Alert>}
      {data.unusual_patterns?.length > 0 && <Alert type="warn" className="mb-4" title="Unusual distribution pattern">{data.unusual_patterns.map((u) => <div key={u.volunteer + u.hour}>{u.volunteer} recorded {u.events} redemptions in one hour ({u.hour}).</div>)}</Alert>}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {data.rows.map((r) => {
          const pct = r.allocated ? Math.min(100, Math.round((r.distributed / r.allocated) * 100)) : 0
          return (
            <Card key={r.camp_code + r.package_code}>
              <div className="flex justify-between items-start"><div><div className="font-extrabold text-navy-900">{r.camp_code}</div><div className="text-xs text-slate-500">{r.package_code.replaceAll('_', ' ')}</div></div>
                {r.ok ? <Badge color="green"><CheckCircle2 size={11} className="mr-1" />reconciled</Badge> : <Badge color="orange"><AlertTriangle size={11} className="mr-1" />flagged</Badge>}</div>
              <div className="grid grid-cols-3 text-center mt-4"><div><div className="text-2xl font-extrabold">{r.allocated}</div><div className="text-[11px] text-slate-500">Allocated</div></div><div><div className="text-2xl font-extrabold text-teal-700">{r.distributed}</div><div className="text-[11px] text-slate-500">Distributed</div></div>
                <div><div className={`text-2xl font-extrabold ${r.remaining < 0 ? 'text-red-600' : ''}`}>{r.remaining}</div><div className="text-[11px] text-slate-500">Remaining</div></div></div>
              <div className="h-2 bg-slate-100 rounded-full mt-3 overflow-hidden"><div className={`h-full ${pct > 100 || r.remaining < 0 ? 'bg-red-500' : pct > 85 ? 'bg-orange-500' : 'bg-teal-500'}`} style={{ width: `${pct}%` }} /></div>
              {canRecon && <div className="text-[11px] text-slate-500 mt-2">Signed redemptions: {r.redemption_total} · unique vouchers: {r.unique_token_total}{r.duplicate_excess ? ` · duplicate excess: ${r.duplicate_excess}` : ''}</div>}
              {r.flags.map((f) => <div key={f} className="text-xs text-orange-700 mt-1">⚠ {f.replaceAll('_', ' ').toLowerCase()}</div>)}
              <div className="flex items-center justify-between mt-3"><span className="text-[11px] text-slate-400">Updated {fmtTime(r.updated_at)}</span>
                {user.role === 'admin' && <Btn size="sm" variant="ghost" onClick={() => { setEdit(r); setVal(String(r.allocated)); setErr('') }}><Pencil size={12} />Set allocation</Btn>}</div>
            </Card>)
        })}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Set allocation – ${edit?.camp_code}`}>
        <label className="lbl">Total allocated kits</label><input className="inp" type="number" min="0" value={val} onChange={(e) => setVal(e.target.value)} />
        {err && <Alert type="err" className="mt-3">{err}</Alert>}<p className="text-xs text-slate-500 mt-2">This change is written to the hash-chained audit log with your username.</p>
        <div className="flex justify-end gap-2 mt-4"><Btn variant="ghost" onClick={() => setEdit(null)}>Cancel</Btn><Btn loading={busy} onClick={save}>Save</Btn></div>
      </Modal>
    </div>
  )
}
