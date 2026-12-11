import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { UserPlus, QrCode, ScanLine, ScrollText, DownloadCloud, CheckCircle2, AlertTriangle } from 'lucide-react'
import { get, errMsg } from '../services/api.js'
import offline from '../services/offline.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Btn, Card, Kpi, PageHeader, Spinner, useLoad, fmtTime } from '../components/ui.jsx'
import { Users, Ticket, PackageCheck } from 'lucide-react'

export default function VolunteerDashboard() {
  const { user, online, prepareOffline, pending } = useApp()
  const { data, loading } = useLoad(() => get('/api/dashboard/volunteer'), [])
  const [info, setInfo] = useState(null), [dev, setDev] = useState(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null)
  const load = async () => { setInfo(await offline.bundleInfo()); setDev(offline.publicDevice(await offline.ensureDevice())) }
  useEffect(() => { load() }, [])
  const prep = async () => { setBusy(true); setMsg(null); try { await prepareOffline(); await load(); setMsg({ t: 'ok', m: 'This phone is ready to work offline.' }) } catch (e) { setMsg({ t: 'err', m: errMsg(e) }) } finally { setBusy(false) } }
  const age = info ? Math.round((Date.now() - new Date(info.fetched_at)) / 60000) : null
  return (
    <div>
      <PageHeader title={`Hello, ${user.full_name.split(' ')[0]}`} sub={`Volunteer ${user.volunteer_code} · ${user.camp_code}`} />
      {loading ? <Spinner /> : data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
          <Kpi icon={Users} label="Households registered by you" value={data.households_registered} />
          <Kpi icon={Ticket} label="Vouchers issued by you" value={data.tokens_issued} color="teal" />
          <Kpi icon={PackageCheck} label="Redemptions synced" value={data.redemptions_synced} color="green" />
          <Kpi icon={Users} label="Households in camp" value={data.camp_households} color="blue" />
        </div>)}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card title="Offline readiness">
          {info ? (
            <div className="space-y-2 text-sm">
              <div className="flex items-center gap-2">{age < 240 ? <CheckCircle2 className="text-emerald-600" size={18} /> : <AlertTriangle className="text-orange-500" size={18} />}<b>{age < 240 ? 'Ready for offline work' : 'Cached data is old – refresh when online'}</b></div>
              <div className="text-slate-600">Cached {fmtTime(info.fetched_at)} · {info.vouchers} vouchers · {info.keys} issuing key(s) · {info.revoked_tokens} revoked token(s)</div>
              <div className="text-slate-600">Root key fingerprint: <code className="bg-slate-100 px-1.5 rounded">{info.root_fingerprint}</code></div>
              <div className="text-slate-600">Device <code className="bg-slate-100 px-1.5 rounded">{dev?.deviceId}</code> · {dev?.registered ? 'registered' : 'not registered yet'} · {pending} event(s) waiting to sync</div>
            </div>) : <Alert type="warn">This phone has no cached keys yet. Connect and press "Prepare for offline" BEFORE going to the field.</Alert>}
          {msg && <Alert className="mt-3" type={msg.t}>{msg.m}</Alert>}
          <Btn className="mt-4" variant="teal" onClick={prep} loading={busy} disabled={!online}><DownloadCloud size={16} />Prepare for offline</Btn>
          {!online && <span className="text-xs text-slate-500 ml-3">needs a connection</span>}
        </Card>
        <Card title="Quick actions">
          <div className="grid grid-cols-2 gap-3">
            {[['/register', UserPlus, 'Register household'], ['/vouchers', QrCode, 'Issue / view voucher'], ['/scan', ScanLine, 'Scan & redeem'], ['/redeem', ScrollText, 'My offline ledger']].map(([to, Icon, l]) => (
              <Link key={to} to={to} className="rounded-2xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50 p-4 flex flex-col items-center gap-2 text-center transition"><Icon className="text-navy-700" size={26} /><span className="text-sm font-semibold">{l}</span></Link>))}
          </div>
          <p className="text-xs text-slate-500 mt-3">Issuing new vouchers needs a connection because the authority's private key signs them. Scanning and redeeming works offline.</p>
        </Card>
      </div>
    </div>
  )
}
