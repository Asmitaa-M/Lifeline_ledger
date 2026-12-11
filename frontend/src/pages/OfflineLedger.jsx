import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck, ShieldX, RefreshCw, Link2, DownloadCloud } from 'lucide-react'
import offline from '../services/offline.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Empty, PageHeader, short, statusColor, fmtTime } from '../components/ui.jsx'

export default function OfflineLedger() {
  const { user, net, syncNow, syncing, pending, prepareOffline } = useApp()
  const [events, setEvents] = useState([]), [confs, setConfs] = useState({}), [chain, setChain] = useState(null), [dev, setDev] = useState(null), [info, setInfo] = useState(null), [msg, setMsg] = useState(null)
  const load = async () => {
    const evs = await offline.listEvents(); setEvents([...evs].reverse())
    setConfs(Object.fromEntries((await offline.store.listConfirmations()).map((c) => [c.event_id, c])))
    setDev(await offline.ensureDevice()); setInfo(await offline.bundleInfo()); setChain(await offline.localChainReport())
  }
  useEffect(() => { load() }, [pending, syncing])
  const doSync = async () => { const s = await syncNow(); await load(); if (s) setMsg(s) }
  return (
    <div>
      <PageHeader title="Offline ledger" sub="Every redemption on this phone, signed by this phone and chained to the one before it."
        right={<div className="flex gap-2"><Btn size="sm" variant="ghost" onClick={async () => { await prepareOffline(); load() }} disabled={net !== 'online'}><DownloadCloud size={14} />Refresh offline cache</Btn>
          <Btn size="sm" variant="teal" loading={syncing} onClick={doSync} disabled={net !== 'online'}><RefreshCw size={14} />Sync now</Btn></div>} />
      <div className="grid md:grid-cols-3 gap-3 mb-4">
        <Card><div className="text-xs text-slate-500">Device</div><div className="font-mono text-sm font-bold">{dev?.deviceId}</div><div className="text-xs text-slate-500 mt-1">Signing key: {dev?.publicKey.slice(0, 16)}… (private key never leaves this phone)</div><div className="mt-1">{dev?.registered ? <Badge color="green">registered with authority</Badge> : <Badge color="orange">not registered – sync once online</Badge>}</div></Card>
        <Card><div className="text-xs text-slate-500">Hash-chain integrity (local check)</div>
          <div className="flex items-center gap-2 mt-1">{chain?.ok ? <ShieldCheck className="text-emerald-600" /> : <ShieldX className="text-red-600" />}<b className={chain?.ok ? 'text-emerald-700' : 'text-red-700'}>{chain ? (chain.ok ? `Intact · ${chain.events} event(s)` : `BROKEN at ${chain.brokenAt}`) : '…'}</b></div>
          <div className="text-xs text-slate-500 mt-1">Recomputes every hash, signature and link on this device.</div></Card>
        <Card><div className="text-xs text-slate-500">Offline cache</div>{info ? <><div className="text-sm font-semibold">{info.vouchers} vouchers · {info.keys} key(s)</div><div className="text-xs text-slate-500">Fetched {fmtTime(info.fetched_at)}</div></> : <Alert type="warn">Not prepared yet</Alert>}</Card>
      </div>
      {msg && <Alert type={msg.conflict ? 'warn' : 'ok'} className="mb-4" title="Last synchronisation">{msg.accepted} accepted · {msg.conflict} conflict(s) · {msg.rejected} rejected · {msg.duplicate_upload} already known · {msg.remaining} pending{msg.conflicts?.length ? ` · see ${msg.conflicts.map((c) => c.conflict_id).join(', ')}` : ''}</Alert>}
      <Card className="!p-0 overflow-x-auto" title={undefined}>
        {!events.length ? <Empty title="No redemptions on this device yet" hint="Scan a voucher to create the first link in the chain." /> : (
          <table className="w-full min-w-[720px]"><thead><tr>{['#', 'Voucher', 'Household', 'Time (device clock)', 'Hash → prev', 'Sync', 'Handover', ''].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
            <tbody>{events.map((e) => (
              <tr key={e.event_id}><td className="td font-bold">{e.counter}</td><td className="td font-mono text-xs">{e.token_id}</td><td className="td font-mono text-xs">{e.household_id}</td><td className="td text-xs">{fmtTime(e.ts)}</td>
                <td className="td font-mono text-[11px]"><Link2 size={11} className="inline mr-1" />{short(e.hash, 8)} ← {short(e.prev_hash, 8)}</td>
                <td className="td"><Badge color={statusColor(e.sync_status)}>{e.sync_status}</Badge>{e.sync_reason && <div className="text-[10px] text-red-600">{e.sync_reason}</div>}{e.conflict_id && <div className="text-[10px] text-orange-600">{e.conflict_id}</div>}</td>
                <td className="td">{confs[e.event_id] ? <Badge color="green">{confs[e.event_id].method}{confs[e.event_id].sync_status === 'accepted' ? ' ✓' : ' (queued)'}</Badge> : <Badge>none</Badge>}</td>
                <td className="td"><Link className="text-teal-700 text-xs font-semibold underline" to={`/receipt/${e.event_id}`}>Receipt</Link></td></tr>))}</tbody></table>)}
      </Card>
      <p className="text-xs text-slate-500 mt-3">Device clocks are not trusted: the authority records its own receipt time at sync. Volunteer: {user.volunteer_code || user.username}.</p>
    </div>
  )
}
