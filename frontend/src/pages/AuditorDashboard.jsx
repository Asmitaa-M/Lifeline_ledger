import { Link } from 'react-router-dom'
import { ShieldCheck, ShieldX, PackageCheck, Boxes, AlertOctagon, FileCheck2 } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { get } from '../services/api.js'
import { Alert, Card, Kpi, PageHeader, Spinner, useLoad, Btn } from '../components/ui.jsx'

export default function AuditorDashboard() {
  const { data, loading, error } = useLoad(() => get('/api/dashboard/auditor'), [])
  if (loading) return <Spinner />
  if (error) return <Alert type="err">{error}</Alert>
  const t = data.totals
  return (
    <div>
      <PageHeader title="Auditor / donor view" sub="Read-only, aggregate figures. No beneficiary names, contacts, or household-level records are shown here." right={<Link to="/audit"><Btn size="sm"><ShieldCheck size={14} />Verify integrity</Btn></Link>} />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <Kpi icon={Boxes} label="Kits allocated" value={t.kits_allocated} />
        <Kpi icon={PackageCheck} label="Kits distributed" value={t.kits_distributed} color="green" />
        <Kpi icon={FileCheck2} label="Handover confirmations" value={t.handover_confirmations} color="teal" />
        <Kpi icon={AlertOctagon} label="Open conflicts" value={t.open_conflicts} color={t.open_conflicts ? 'orange' : 'green'} sub={`${t.resolved_conflicts} resolved`} />
        <Kpi icon={data.integrity.ok ? ShieldCheck : ShieldX} label="Audit chain" value={data.integrity.ok ? 'Intact' : 'BROKEN'} color={data.integrity.ok ? 'green' : 'red'} sub={`${data.integrity.checked} records · ${data.merkle_batches} Merkle batch(es)`} />
      </div>
      <Card title="Distribution by camp">
        <ResponsiveContainer width="100%" height={260}><BarChart data={data.by_camp}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="camp_code" /><YAxis allowDecimals={false} /><Tooltip /><Legend /><Bar dataKey="allocated" fill="#19376d" name="Allocated" radius={[4, 4, 0, 0]} /><Bar dataKey="distributed" fill="#14b8a6" name="Distributed" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        {data.by_camp.filter((c) => c.flags.length).map((c) => <Alert key={c.camp_code} type="warn" className="mt-2">{c.camp_code}: {c.flags.map((f) => f.replaceAll('_', ' ').toLowerCase()).join(', ')}</Alert>)}
      </Card>
      <p className="text-xs text-slate-500 mt-3">Demo figures are fictional. Integrity checks prove records were not altered after writing; they do not prove the original data was truthful.</p>
    </div>
  )
}
