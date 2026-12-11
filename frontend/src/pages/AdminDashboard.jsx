import { Users, PackageCheck, Boxes, RefreshCcw, AlertOctagon, Tent, RefreshCw } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, PieChart, Pie, Cell } from 'recharts'
import { get } from '../services/api.js'
import { Alert, Btn, Card, Empty, Kpi, PageHeader, Spinner, useLoad, Badge } from '../components/ui.jsx'
import MapView from '../components/MapView.jsx'
import { Link } from 'react-router-dom'
import { useApp } from '../components/AppContext.jsx'

const C = { navy: '#19376d', teal: '#14b8a6', orange: '#f97316', red: '#dc2626', slate: '#94a3b8' }

export default function AdminDashboard() {
  const { user } = useApp()
  const { data, loading, error, reload } = useLoad(() => get('/api/dashboard/summary'), [])
  if (loading) return <Spinner />
  if (error) return <Alert type="err">{error}</Alert>
  const k = data.kpis
  const flagged = data.camp_stock.filter((r) => !r.ok)
  const open = data.conflicts.filter((c) => c.status === 'open')
  const conflictChart = Object.values(data.conflicts.reduce((a, c) => { a[c.type] = a[c.type] || { type: c.type.replace('_', ' '), open: 0, resolved: 0 }; a[c.type][c.status] += c.count; return a }, {}))
  return (
    <div>
      <PageHeader title={user.role === 'admin' ? 'Relief Command Center' : `Camp Dashboard · ${user.camp_code}`} sub="Chennai flood relief – SIMULATED demonstration data"
        right={<Btn variant="ghost" size="sm" onClick={reload}><RefreshCw size={14} />Refresh</Btn>} />
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-5">
        <Kpi icon={Users} label="Registered households" value={k.households} color="blue" />
        <Kpi icon={PackageCheck} label="Relief kits distributed" value={k.kits_distributed} color="green" />
        <Kpi icon={Boxes} label="Remaining stock" value={k.remaining_stock} color="teal" />
        <Kpi icon={RefreshCcw} label="Pending sync events" value={k.pending_sync_events} sub="reported by devices" color="orange" />
        <Kpi icon={AlertOctagon} label="Open duplicate conflicts" value={k.open_conflicts} color={k.open_conflicts ? 'red' : 'green'} />
        <Kpi icon={Tent} label="Active camps" value={k.active_camps} color="blue" />
      </div>
      {(open.length > 0 || flagged.length > 0) && (
        <Alert type="warn" className="mb-5" title="Needs attention">
          {open.length > 0 && <div>{open.reduce((a, c) => a + c.count, 0)} unresolved conflict(s). <Link className="underline font-semibold" to="/conflicts">Review →</Link></div>}
          {flagged.map((r) => <div key={r.camp_code}>{r.camp_code}: {r.flags.map((f) => f.replaceAll('_', ' ').toLowerCase()).join(', ')}</div>)}
        </Alert>)}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Daily distribution trend (kits)">
          {data.daily_distribution.length ? <ResponsiveContainer width="100%" height={240}><LineChart data={data.daily_distribution}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Line type="monotone" dataKey="kits" stroke={C.teal} strokeWidth={3} dot /></LineChart></ResponsiveContainer> : <Empty title="No distributions yet" />}
        </Card>
        <Card title="Camp-wise stock">
          <ResponsiveContainer width="100%" height={240}><BarChart data={data.camp_stock}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="camp_code" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} /><Tooltip /><Legend />
            <Bar dataKey="allocated" fill={C.navy} name="Allocated" radius={[4, 4, 0, 0]} /><Bar dataKey="distributed" fill={C.teal} name="Distributed" radius={[4, 4, 0, 0]} /><Bar dataKey="remaining" fill={C.slate} name="Remaining" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </Card>
        <Card title="Relief by area (households vs kits delivered)">
          <ResponsiveContainer width="100%" height={240}><BarChart data={data.allocation_by_area}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="area" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Legend />
            <Bar dataKey="households" fill={C.navy} name="Households" radius={[4, 4, 0, 0]} /><Bar dataKey="kits" fill={C.teal} name="Kits delivered" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer>
        </Card>
        <Card title="Volunteer distribution activity">
          {data.volunteer_activity.length ? <ResponsiveContainer width="100%" height={240}><BarChart data={data.volunteer_activity} layout="vertical"><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="volunteer" width={70} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="redemptions" fill={C.navy} radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer> : <Empty />}
        </Card>
        <Card title="Conflicts by type">
          {conflictChart.length ? <ResponsiveContainer width="100%" height={240}><BarChart data={conflictChart}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="type" tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Legend />
            <Bar dataKey="open" stackId="a" fill={C.orange} name="Unresolved" /><Bar dataKey="resolved" stackId="a" fill={C.teal} name="Resolved" /></BarChart></ResponsiveContainer> : <Empty title="No conflicts" hint="Good news – or devices have not synced yet." />}
        </Card>
        <Card title="Camps, affected areas & priority" action={<div className="flex gap-1"><Badge color="red">High</Badge><Badge color="orange">Medium</Badge><Badge color="teal">Low</Badge></div>}>
          <MapView camps={data.map} height={240} />
        </Card>
      </div>
      <p className="text-xs text-slate-400 mt-4">{data.simulated_data_notice} Charts use device-reported timestamps, which are untrusted; server receipt times are kept separately in the audit log.</p>
    </div>
  )
}
