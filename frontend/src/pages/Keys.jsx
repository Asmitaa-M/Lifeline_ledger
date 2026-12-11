import { useState } from 'react'
import { KeyRound, RotateCw, Ban, Smartphone } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Modal, PageHeader, Spinner, statusColor, useLoad, fmtTime } from '../components/ui.jsx'

export default function Keys() {
  const { user } = useApp()
  const admin = user.role === 'admin'
  const keys = useLoad(() => (admin ? get('/api/keys') : Promise.resolve(null)), [])
  const devs = useLoad(() => get('/api/devices'), [])
  const [target, setTarget] = useState(null), [reason, setReason] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const act = async (fn) => { setBusy(true); setErr(''); try { await fn(); setTarget(null); setReason(''); keys.reload(); devs.reload() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) } }
  return (
    <div>
      <PageHeader title={admin ? 'Keys & devices' : 'Devices'} sub="Root key signs delegate keys; delegates sign vouchers; each phone has its own signing key." />
      {admin && (keys.loading ? <Spinner /> : keys.data && (
        <Card className="mb-4" title="Issuing keys" action={<Btn size="sm" variant="ghost" loading={busy} onClick={() => { if (window.confirm('Rotate: a new delegate key will sign new vouchers. Old vouchers stay valid.')) act(() => post('/api/keys/rotate')) }}><RotateCw size={14} />Rotate key</Btn>}>
          <div className="text-sm mb-3 flex items-center gap-2"><KeyRound size={16} />Root public key fingerprint: <code className="bg-slate-100 px-2 py-0.5 rounded font-bold">{keys.data.root.fingerprint}</code></div>
          <p className="text-xs text-slate-500 mb-3">Read this fingerprint out to volunteers / print it on the camp poster so phones can confirm they cached the real root key. The private root key never leaves the server keyring.</p>
          <div className="space-y-2">{keys.data.delegates.map((d) => (
            <div key={d.key_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"><div><b className="text-sm">{d.key_id}</b> <Badge color={statusColor(d.status)}>{d.status}</Badge><div className="font-mono text-[10px] text-slate-500 break-all">{d.public_key}</div></div>
              {d.status !== 'revoked' && <Btn size="sm" variant="danger" onClick={() => { setTarget({ kind: 'key', id: d.key_id }); setErr('') }}><Ban size={12} />Revoke</Btn>}</div>))}</div>
        </Card>))}
      <Card title="Registered signing devices" className="!p-0 overflow-x-auto">
        {devs.loading ? <Spinner /> : devs.error ? <Alert type="err">{devs.error}</Alert> : (
          <table className="w-full min-w-[600px]"><thead><tr>{['Device', 'Volunteer', 'Camp', 'Chain #', 'Pending', 'Last seen', 'Status', ''].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
            <tbody>{devs.data.map((d) => <tr key={d.device_id}><td className="td font-mono text-xs"><Smartphone size={12} className="inline mr-1" />{d.device_id}</td><td className="td">{d.volunteer_code}</td><td className="td">{d.camp_code}</td><td className="td">{d.chain_counter}</td><td className="td">{d.pending_events}</td><td className="td text-xs">{fmtTime(d.last_seen)}</td><td className="td"><Badge color={statusColor(d.status)}>{d.status}</Badge></td>
              <td className="td">{admin && d.status === 'active' && <Btn size="sm" variant="danger" onClick={() => { setTarget({ kind: 'device', id: d.device_id }); setErr('') }}>Revoke</Btn>}</td></tr>)}</tbody></table>)}
      </Card>
      <Modal open={!!target} onClose={() => setTarget(null)} title={`Revoke ${target?.kind} ${target?.id}`}>
        <p className="text-sm text-slate-600 mb-2">{target?.kind === 'key' ? 'Vouchers signed by this key stop verifying on phones after their next sync.' : 'Events from this device will be rejected on upload.'}</p>
        <input className="inp" placeholder="Reason (min 3 characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Alert type="err" className="mt-2">{err}</Alert>}
        <div className="flex justify-end gap-2 mt-3"><Btn variant="ghost" onClick={() => setTarget(null)}>Cancel</Btn><Btn variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={() => act(() => post(target.kind === 'key' ? `/api/keys/${target.id}/revoke` : `/api/devices/${target.id}/revoke`, { reason }))}>Revoke</Btn></div>
      </Modal>
    </div>
  )
}
