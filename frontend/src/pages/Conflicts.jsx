import { useState } from 'react'
import { AlertOctagon } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Empty, Modal, PageHeader, Spinner, statusColor, useLoad, fmtTime } from '../components/ui.jsx'

const HELP = { DOUBLE_REDEMPTION: 'Same voucher redeemed more than once – typically a copied QR accepted by two offline devices.', WRONG_CAMP: 'Voucher redeemed at a camp it was not assigned to.', REVOKED_TOKEN: 'Redeemed after revocation (revocation had not reached the device).', EXPIRED: 'Device clock claims the voucher had expired.', CHAIN_FORK: 'A device sent a history that does not match its earlier chain.' }
export default function Conflicts() {
  const { user } = useApp()
  const [filter, setFilter] = useState('open')
  const { data, loading, error, reload } = useLoad(() => get('/api/conflicts', filter ? { status: filter } : undefined), [filter])
  const [sel, setSel] = useState(null), [note, setNote] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const resolve = async () => {
    setBusy(true); setErr('')
    try { await post(`/api/conflicts/${sel.conflict_code}/resolve`, { resolution: note }); setSel(null); setNote(''); reload() } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <div>
      <PageHeader title="Conflict management" sub="Nothing is deleted. Conflicts are evidence for human review." right={<div className="flex gap-1">{['open', 'resolved', ''].map((s) => <Btn key={s} size="sm" variant={filter === s ? 'primary' : 'ghost'} onClick={() => setFilter(s)}>{s || 'all'}</Btn>)}</div>} />
      {loading ? <Spinner /> : error ? <Alert type="err">{error}</Alert> : !data.length ? <Card><Empty title="No conflicts" hint="Conflicts appear when devices synchronise duplicate or inconsistent redemptions." /></Card> : (
        <div className="space-y-3">{data.map((c) => (
          <Card key={c.conflict_code}>
            <div className="flex flex-wrap items-center gap-2 justify-between"><div className="flex items-center gap-2"><AlertOctagon className="text-orange-500" size={20} /><b>{c.conflict_code}</b><Badge color="orange">{c.type.replaceAll('_', ' ')}</Badge><Badge color={statusColor(c.status)}>{c.status}</Badge></div>
              {c.status === 'open' && user.role === 'admin' && <Btn size="sm" onClick={() => { setSel(c); setErr('') }}>Resolve…</Btn>}</div>
            <p className="text-sm mt-2">{c.detail}</p><p className="text-xs text-slate-500">{HELP[c.type]}</p>
            <div className="text-xs mt-2 text-slate-600">Voucher <b>{c.token_id}</b> · household <b>{c.household_id}</b> · camp {c.camp_code}</div>
            <div className="mt-3 overflow-x-auto"><table className="w-full text-xs min-w-[480px]"><thead><tr>{['Event', 'Device', 'Volunteer', 'Camp', 'Device time', 'Result'].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
              <tbody>{c.events.map((e) => <tr key={e.event_id}><td className="td font-mono">{e.event_id.slice(0, 12)}</td><td className="td">{e.device_id}</td><td className="td">{e.volunteer_code}</td><td className="td">{e.camp_code}</td><td className="td">{fmtTime(e.event_ts)}</td><td className="td"><Badge color={statusColor(e.status)}>{e.status}</Badge></td></tr>)}</tbody></table></div>
            {c.resolution && <Alert type="ok" className="mt-3">Resolved by {c.resolved_by}: {c.resolution}</Alert>}
          </Card>))}</div>)}
      <Modal open={!!sel} onClose={() => setSel(null)} title={`Resolve ${sel?.conflict_code}`}>
        <p className="text-sm text-slate-600 mb-2">Record what you found (e.g. checked the camp log, spoke to both volunteers). The original events stay on record.</p>
        <textarea className="inp" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Resolution note (min 3 characters)" />
        {err && <Alert type="err" className="mt-2">{err}</Alert>}
        <div className="flex justify-end gap-2 mt-3"><Btn variant="ghost" onClick={() => setSel(null)}>Cancel</Btn><Btn loading={busy} disabled={note.trim().length < 3} onClick={resolve}>Mark resolved</Btn></div>
      </Modal>
    </div>
  )
}
