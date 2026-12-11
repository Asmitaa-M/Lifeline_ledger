import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { QrCode, Ticket } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import offline from '../services/offline.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Empty, Modal, PageHeader, Spinner, statusColor, useLoad, fmtTime } from '../components/ui.jsx'
import VoucherCard from '../components/VoucherCard.jsx'

export default function Vouchers() {
  const { user, online } = useApp()
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState(null), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [q, setQ] = useState('')
  const { data, loading, error, reload } = useLoad(async () => {
    const [hh, toks] = await Promise.all([get('/api/households', { limit: 300 }), get('/api/tokens')])
    const tm = Object.fromEntries(toks.map((t) => [t.household_id, t]))
    return hh.map((h) => ({ ...h, token: tm[h.household_id] }))
  }, [])

  const issue = async (hid) => {
    setBusy(hid); setErr('')
    try { const t = await post('/api/tokens/issue', { household_id: hid, package_code: 'FLOOD_RELIEF_KIT', quantity: 1, valid_days: 14 }); setView(t.envelope); reload()
      if (online) offline.refreshBundle(user.camp_code || t.camp_code).catch(() => {}) }   // keep the offline cache current
    catch (e) { setErr(errMsg(e)) } finally { setBusy('') }
  }
  const open = async (token) => {
    try { setView((await get(`/api/tokens/${token.token_id}`)).envelope) } catch (e) {
      const c = await offline.store.getVoucher(token.token_id)   // works offline from the cached bundle
      if (c) setView(c.envelope); else setErr(errMsg(e))
    }
  }
  useEffect(() => { const hid = params.get('issue'); if (hid && online) { setParams({}, { replace: true }); issue(hid) } }, [online]) // eslint-disable-line

  const rows = (data || []).filter((h) => !q || `${h.household_id} ${h.ref_name}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <div>
      <PageHeader title="Relief vouchers" sub="Digitally signed QR vouchers – one active voucher per household" />
      <Alert type="info" className="mb-4">Issuing needs a connection (the authority key signs on the server). Existing vouchers can be viewed and printed offline from this phone's cache.</Alert>
      {err && <Alert type="err" className="mb-3">{err}</Alert>}
      <input className="inp mb-3 max-w-sm" placeholder="Filter households…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Card className="!p-0 overflow-x-auto">
        {loading ? <Spinner /> : error ? <Alert type="err">{error}</Alert> : !rows.length ? <Empty title="No households" hint="Register a household first." /> : (
          <table className="w-full min-w-[560px]"><thead><tr>{['Household', 'Name', 'Voucher', 'Status', 'Valid until', ''].map((h) => <th className="th" key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((h) => (
              <tr key={h.household_id}><td className="td font-mono text-xs">{h.household_id}</td><td className="td">{h.ref_name}</td><td className="td font-mono text-xs">{h.token?.token_id || '–'}</td>
                <td className="td">{h.token ? <Badge color={statusColor(h.token.status)}>{h.token.status}</Badge> : <Badge>not issued</Badge>}</td><td className="td text-xs">{h.token ? fmtTime(h.token.valid_until) : '–'}</td>
                <td className="td text-right">{h.token ? <Btn size="sm" variant="ghost" onClick={() => open(h.token)}><QrCode size={14} />View QR</Btn>
                  : <Btn size="sm" variant="teal" loading={busy === h.household_id} disabled={!online} onClick={() => issue(h.household_id)}><Ticket size={14} />Issue</Btn>}</td></tr>))}</tbody></table>)}
      </Card>
      <Modal open={!!view} onClose={() => setView(null)} title="Relief voucher">{view && <VoucherCard envelope={view} />}</Modal>
    </div>
  )
}
