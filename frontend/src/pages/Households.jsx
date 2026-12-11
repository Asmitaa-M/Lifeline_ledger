import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Empty, PageHeader, Spinner, useLoad, fmtTime } from '../components/ui.jsx'

export default function Households() {
  const { user } = useApp()
  const [q, setQ] = useState(''), [camp, setCamp] = useState(''), [rev, setRev] = useState(false), [err, setErr] = useState('')
  const { data, loading, error, reload } = useLoad(() => get('/api/households', { q, camp, needs_review: rev || undefined }), [q, camp, rev])
  const { data: camps } = useLoad(() => (user.role === 'admin' ? get('/api/camps') : Promise.resolve([])), [])
  const clear = async (id) => { try { await post(`/api/households/${id}/clear-review`); reload() } catch (e) { setErr(errMsg(e)) } }
  return (
    <div>
      <PageHeader title="Households" sub={user.role === 'admin' ? 'All camps' : `Camp ${user.camp_code}`} right={<Link to="/register"><Btn size="sm">+ Register</Btn></Link>} />
      <Card className="mb-4"><div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input className="inp pl-9" placeholder="Search name or HH-ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {user.role === 'admin' && <select className="inp w-auto" value={camp} onChange={(e) => setCamp(e.target.value)}><option value="">All camps</option>{(camps || []).map((c) => <option key={c.code}>{c.code}</option>)}</select>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rev} onChange={(e) => setRev(e.target.checked)} />Needs duplicate review</label>
      </div></Card>
      {err && <Alert type="err" className="mb-3">{err}</Alert>}
      <Card className="!p-0 overflow-x-auto">
        {loading ? <Spinner /> : error ? <Alert type="err">{error}</Alert> : !data.length ? <Empty title="No households match" hint="Try a different search." /> : (
          <table className="w-full min-w-[640px]"><thead><tr>{['ID', 'Name / reference', 'Size', 'Area', 'Camp', 'Needs', 'Voucher', 'Registered', ''].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
            <tbody>{data.map((h) => (
              <tr key={h.household_id}><td className="td font-mono text-xs">{h.household_id}</td><td className="td font-medium">{h.ref_name}{h.needs_review && <> <Badge color="orange">review</Badge></>}</td><td className="td">{h.size}</td><td className="td">{h.area}</td><td className="td">{h.camp_code}</td>
                <td className="td">{h.special_needs !== 'NONE' ? <Badge color="blue">{h.special_needs}</Badge> : '–'}</td><td className="td">{h.token_id ? <Badge color="green">{h.token_id}</Badge> : <Badge>none</Badge>}</td><td className="td text-xs text-slate-500">{fmtTime(h.registered_at)}</td>
                <td className="td">{h.needs_review && user.role !== 'volunteer' && <Btn size="sm" variant="ghost" onClick={() => clear(h.household_id)}>Clear flag</Btn>}</td></tr>))}</tbody></table>)}
      </Card>
    </div>
  )
}
