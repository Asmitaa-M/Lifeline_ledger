import { useState } from 'react'
import { Scale, Check } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, PageHeader, Spinner, statusColor, useLoad } from '../components/ui.jsx'

export default function Allocation() {
  const { user } = useApp()
  const { data, loading, error, reload } = useLoad(() => get('/api/stock/allocation'), [])
  const [busy, setBusy] = useState(''), [msg, setMsg] = useState(null)
  const approve = async (r) => {
    if (!window.confirm(`Approve +${r.suggested_additional} kits for ${r.camp_code}?`)) return
    setBusy(r.camp_code)
    try { await post('/api/stock/allocation/approve', { camp_code: r.camp_code, quantity: r.suggested_additional }); setMsg({ t: 'ok', m: `Approved +${r.suggested_additional} kits for ${r.camp_code}. Logged in the audit trail.` }); reload() } catch (e) { setMsg({ t: 'err', m: errMsg(e) }) } finally { setBusy('') }
  }
  if (loading) return <Spinner />
  if (error) return <Alert type="err">{error}</Alert>
  const labels = { shortage: 'Stock shortage', coverage_gap: 'Unmet need', vulnerability: 'Vulnerable households', population: 'People affected', distance: 'Distance from depot' }
  return (
    <div>
      <PageHeader title="Smart relief allocation" sub={`${data.method} – advisory only`} />
      <Alert type="info" className="mb-4">{data.disclaimer} Weights (max points): {Object.entries(data.weights).map(([k, v]) => `${labels[k]} ${v}`).join(' · ')}.</Alert>
      {msg && <Alert type={msg.t} className="mb-4">{msg.m}</Alert>}
      <div className="grid lg:grid-cols-2 gap-4">
        {data.recommendations.map((r, i) => (
          <Card key={r.camp_code}>
            <div className="flex justify-between items-start"><div><div className="text-xs text-slate-500">Rank #{i + 1}</div><div className="font-extrabold text-navy-900">{r.camp_name}</div><div className="text-xs text-slate-500">{r.camp_code} · {r.area}</div></div>
              <div className="text-right"><div className="text-3xl font-extrabold text-navy-900">{r.priority_score}</div><Badge color={statusColor(r.priority)}>{r.priority} priority</Badge></div></div>
            <div className="mt-3 space-y-1.5">{Object.entries(r.breakdown).map(([k, v]) => (
              <div key={k} className="text-xs"><div className="flex justify-between"><span>{labels[k]}</span><span className="font-mono">{v} / {data.weights[k]}</span></div><div className="h-1.5 bg-slate-100 rounded-full"><div className="h-full bg-teal-500 rounded-full" style={{ width: `${(v / data.weights[k]) * 100}%` }} /></div></div>))}</div>
            <ul className="mt-3 text-xs text-slate-600 list-disc pl-4 space-y-0.5">{r.explanation.map((x, j) => <li key={j}>{x}</li>)}</ul>
            <div className="mt-4 flex items-center justify-between gap-2"><div className="text-sm">Estimated shortage <b>{r.estimated_shortage}</b> · suggested <b className="text-teal-700">+{r.suggested_additional}</b></div>
              {user.role === 'admin' && r.suggested_additional > 0 && <Btn size="sm" variant="teal" loading={busy === r.camp_code} onClick={() => approve(r)}><Check size={14} />Approve</Btn>}</div>
          </Card>))}
      </div>
      <p className="text-xs text-slate-400 mt-4 flex items-center gap-1"><Scale size={12} />Scores rank camps for resupply. They are never used to deny an individual household.</p>
    </div>
  )
}
