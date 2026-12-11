import { Link } from 'react-router-dom'
import { ShieldCheck, ShieldX } from 'lucide-react'
import { get } from '../services/api.js'
import { Alert, Card, Kpi, Spinner, useLoad, fmtTime } from '../components/ui.jsx'
import ProofChecker from '../components/ProofChecker.jsx'
import { PackageCheck, Boxes, Users, AlertOctagon } from 'lucide-react'

/** PUBLIC page: aggregate-only. Anyone can verify Merkle inclusion in their own browser. */
export default function Transparency() {
  const { data, loading, error } = useLoad(() => get('/api/public/audit'), [])
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-navy-900 text-white px-5 py-4 flex items-center gap-3"><img src="/icon.svg" className="h-8 w-8" alt="" /><b>Lifeline Ledger – Public Audit</b><Link to="/" className="ml-auto text-sm text-blue-200">Home</Link></header>
      <div className="max-w-4xl mx-auto p-5 space-y-4">
        <Alert type="info">Aggregate figures only – no personal data is ever published. Demonstration data is fictional.</Alert>
        {loading ? <Spinner /> : error ? <Alert type="err">{error}</Alert> : (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Kpi icon={Boxes} label="Kits allocated" value={data.totals.kits_allocated} /><Kpi icon={PackageCheck} label="Kits distributed" value={data.totals.kits_distributed} color="green" />
              <Kpi icon={Users} label="Households registered" value={data.totals.households_registered} color="teal" /><Kpi icon={AlertOctagon} label="Open conflicts" value={data.totals.open_conflicts} color={data.totals.open_conflicts ? 'orange' : 'green'} sub={`${data.totals.resolved_conflicts} resolved`} /></div>
            <Card title="Integrity of the audit log">
              <div className="flex items-center gap-3">{data.integrity.ok ? <ShieldCheck size={32} className="text-emerald-600" /> : <ShieldX size={32} className="text-red-600" />}<div><b>{data.integrity.ok ? 'Hash chain intact' : 'Chain broken – investigate'}</b><div className="text-xs text-slate-500">{data.integrity.checked} chained records · root key fingerprint <code>{data.root_key_fingerprint}</code></div></div></div>
            </Card>
            <Card title="By camp"><table className="w-full"><thead><tr>{['Camp', 'Allocated', 'Distributed'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead><tbody>{data.by_camp.map((c) => <tr key={c.camp_code}><td className="td">{c.camp_code}</td><td className="td">{c.allocated}</td><td className="td">{c.distributed}</td></tr>)}</tbody></table></Card>
            <Card title="Merkle commitments">
              {data.merkle_roots.length ? data.merkle_roots.map((r) => <div key={r.batch_no} className="text-xs py-1.5 border-b last:border-0"><b>Batch #{r.batch_no}</b> · {r.leaf_count} events · {fmtTime(r.created_at)}<div className="font-mono break-all text-slate-500">{r.root}</div></div>) : <p className="text-sm text-slate-500">No batches committed yet.</p>}
              <div className="mt-4 border-t pt-4"><ProofChecker url="/api/public/audit/proof" /></div>
              <p className="text-xs text-slate-500 mt-3">{data.limits}</p>
            </Card>
          </>)}
      </div>
    </div>
  )
}
