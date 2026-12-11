import { useState } from 'react'
import { ShieldCheck, ShieldX, GitMerge } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, PageHeader, Spinner, short, useLoad, fmtTime } from '../components/ui.jsx'
import ProofChecker from '../components/ProofChecker.jsx'

export default function Audit() {
  const { user } = useApp()
  const [rep, setRep] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [msg, setMsg] = useState('')
  const { data: events, loading, reload } = useLoad(() => get('/api/audit/events', { limit: 40 }), [])
  const { data: roots, reload: reloadRoots } = useLoad(() => get('/api/audit/merkle'), [])
  const verify = async () => { setBusy(true); setErr(''); try { setRep(await get('/api/audit/verify')) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) } }
  const commit = async () => { setErr(''); setMsg(''); try { const r = await post('/api/audit/merkle/commit'); setMsg(`Committed batch #${r.batch_no} with ${r.leaf_count} events.`); reloadRoots(); reload() } catch (e) { setErr(errMsg(e)) } }
  return (
    <div>
      <PageHeader title="Audit & integrity verification" sub="Re-verify every signature, hash chain and Merkle root from scratch." right={<Btn onClick={verify} loading={busy}><ShieldCheck size={16} />Run full verification</Btn>} />
      {err && <Alert type="err" className="mb-3">{err}</Alert>}
      {rep && (
        <Card className="mb-4" title="Verification result">
          <div className="flex items-center gap-3 mb-3">{rep.ok ? <ShieldCheck size={36} className="text-emerald-600" /> : <ShieldX size={36} className="text-red-600" />}<div><div className={`text-xl font-extrabold ${rep.ok ? 'text-emerald-700' : 'text-red-700'}`}>{rep.ok ? 'ALL CHECKS PASSED' : 'INTEGRITY PROBLEM DETECTED'}</div><div className="text-xs text-slate-500">{rep.explain}</div></div></div>
          <div className="grid md:grid-cols-3 gap-3 text-sm">
            <div className="rounded-xl bg-slate-50 p-3"><b>Server audit log</b><div>{rep.audit_chain.ok ? '✓' : '✗'} {rep.audit_chain.checked} linked records</div></div>
            <div className="rounded-xl bg-slate-50 p-3"><b>Device chains</b>{rep.device_chains.map((d) => <div key={d.device_id} className="text-xs">{d.ok ? '✓' : '✗'} {d.device_id}: {d.events} events{d.broken_at ? ` – broken at ${d.broken_at}` : ''}</div>)}</div>
            <div className="rounded-xl bg-slate-50 p-3"><b>Merkle roots & stock</b>{rep.merkle.map((m) => <div key={m.batch_no} className="text-xs">{m.ok ? '✓' : '✗'} batch #{m.batch_no} ({m.leaves})</div>)}{!rep.merkle.length && <div className="text-xs text-slate-500">none committed</div>}{rep.stock_mismatches.map((s) => <div key={s.camp} className="text-xs text-red-700">✗ {s.camp}: {s.flags.join(', ')}</div>)}{!rep.stock_mismatches.length && <div className="text-xs">✓ stock matches redemptions</div>}</div>
          </div>
        </Card>)}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Merkle commitments" action={user.role === 'admin' && <Btn size="sm" variant="teal" onClick={commit}><GitMerge size={14} />Commit new batch</Btn>}>
          {msg && <Alert type="ok" className="mb-2">{msg}</Alert>}
          {!roots?.length ? <p className="text-sm text-slate-500">No batches committed yet.</p> : roots.map((r) => <div key={r.batch_no} className="border-b last:border-0 py-2 text-xs"><b>Batch #{r.batch_no}</b> · {r.leaf_count} events · {fmtTime(r.created_at)}<div className="font-mono break-all text-slate-500">{r.root}</div></div>)}
          <p className="text-[11px] text-slate-400 mt-2">A Merkle root proves the integrity of committed records, not the truthfulness of the original data.</p>
          <div className="mt-4 border-t pt-4"><ProofChecker url="/api/audit/merkle/proof" /></div>
        </Card>
        <Card title="Audit trail (latest, hash-chained)">
          {loading ? <Spinner /> : <div className="max-h-[420px] overflow-auto -mx-2">{events.map((e) => <div key={e.id} className="px-2 py-1.5 border-b border-slate-100 text-xs"><div className="flex justify-between"><b>{e.type}</b><span className="text-slate-400">{fmtTime(e.at)}</span></div><div className="text-slate-500">{e.actor} · <span className="font-mono">{short(e.hash, 12)}</span> ← <span className="font-mono">{short(e.prev_hash, 8)}</span></div></div>)}</div>}
        </Card>
      </div>
    </div>
  )
}
