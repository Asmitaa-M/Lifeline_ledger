import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Printer, CheckCircle2, ShieldCheck, Hash, UserCheck, Users } from 'lucide-react'
import { get, errMsg } from '../services/api.js'
import offline from '../services/offline.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Spinner, fmtTime } from '../components/ui.jsx'

export default function Receipt() {
  const { eventId } = useParams()
  const { user, net, syncNow } = useApp()
  const [ev, setEv] = useState(null), [source, setSource] = useState(''), [conf, setConf] = useState(null), [err, setErr] = useState(''), [loading, setLoading] = useState(true)
  const [method, setMethod] = useState('PIN'), [pin, setPin] = useState(''), [witness, setWitness] = useState(''), [busy, setBusy] = useState(false), [ok, setOk] = useState('')

  const load = async () => {
    const local = await offline.getEvent(eventId)
    if (local) { setEv(local); setSource('this device'); setConf(await offline.getConfirmation(eventId)); setLoading(false); return }
    try { const r = await get(`/api/public/receipt/${eventId}`); setEv({ ...r, token_id: r.token_id, camp_id: r.camp_code, ts: r.event_ts, hash: r.event_hash, sync_status: r.status }); setConf(r.confirmation ? { method: r.confirmation, sync_status: 'accepted' } : null); setSource('authority server') }
    catch (e) { setErr(errMsg(e)) } finally { setLoading(false) }
  }
  useEffect(() => { load() }, [eventId])
  const staff = user && ['admin', 'coordinator', 'volunteer'].includes(user.role)
  const canConfirm = ev && source === 'this device' && !conf

  const confirm = async () => {
    setBusy(true); setErr('')
    try { await offline.confirmHandover(eventId, { method, pin, witnessName: witness }); setOk('Confirmation saved on this device.'); window.dispatchEvent(new Event('ll-changed')); await load(); if (net === 'online') syncNow() }
    catch (e) { setErr(e.message || errMsg(e)) } finally { setBusy(false) }
  }

  if (loading) return <Spinner />
  return (
    <div className="min-h-screen bg-slate-50 p-4">
      <div className="max-w-lg mx-auto">
        <div className="flex items-center justify-between mb-3 no-print"><Link to={user ? '/redeem' : '/'} className="text-sm text-teal-700 font-semibold">← Back</Link><Btn size="sm" variant="ghost" onClick={() => window.print()}><Printer size={14} />Print receipt</Btn></div>
        {!ev ? <Alert type="err" title="Receipt not found">{err || 'It may not be synchronised yet. Open it on the phone that made the redemption.'}</Alert> : (
          <>
            <div className="print-area card p-6">
              <div className="flex items-center gap-2 border-b pb-3 mb-3"><img src="/icon.svg" className="h-8 w-8" alt="" /><div><b className="text-navy-900">Relief Handover Receipt</b><div className="text-[10px] text-slate-500">Lifeline Ledger · DEMO DATA</div></div></div>
              <div className="flex items-center gap-2 text-emerald-700 font-bold"><CheckCircle2 size={20} />Redemption recorded</div>
              <dl className="grid grid-cols-2 gap-y-2 text-sm mt-3">
                <dt className="text-slate-500">Household</dt><dd className="font-bold">{ev.household_id || '–'}</dd>
                <dt className="text-slate-500">Voucher</dt><dd className="font-mono">{ev.token_id}</dd>
                <dt className="text-slate-500">Relief items</dt><dd>{ev.quantity || 1} × {(ev.package || 'FLOOD_RELIEF_KIT').replaceAll('_', ' ')}</dd>
                <dt className="text-slate-500">Camp</dt><dd>{ev.camp_id || ev.camp_code}</dd>
                <dt className="text-slate-500">Time (device clock)</dt><dd>{fmtTime(ev.ts)}</dd>
                <dt className="text-slate-500">Status</dt><dd><Badge color={ev.sync_status === 'pending' ? 'blue' : ev.sync_status === 'conflict' ? 'orange' : 'green'}>{ev.sync_status === 'pending' ? 'saved offline – awaiting sync' : ev.sync_status}</Badge></dd>
                <dt className="text-slate-500">Handover confirmation</dt><dd>{conf ? <Badge color="green">{conf.method}{conf.sync_status === 'pending' ? ' (queued)' : ''}</Badge> : <Badge>not yet confirmed</Badge>}</dd>
              </dl>
              <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[11px] font-mono break-all"><Hash size={11} className="inline mr-1" />{ev.hash || ev.event_hash}</div>
              <p className="text-[10px] text-slate-500 mt-2"><ShieldCheck size={11} className="inline mr-1" />Receipt data from {source}. Confirmation is supporting evidence, not absolute proof that supplies were physically received.</p>
            </div>

            {canConfirm && staff && (
              <Card className="mt-4 no-print" title="Beneficiary handover confirmation">
                <p className="text-xs text-slate-500 mb-3">Choose the way that suits the family. No phone, smartphone skills or literacy are needed.</p>
                <div className="grid grid-cols-3 gap-2 mb-3">
                  {[['PIN', '4-digit PIN', UserCheck], ['WITNESS', 'Witness', Users], ['VOLUNTEER_ATTESTED', 'Volunteer attests', CheckCircle2]].map(([m, l, Icon]) => (
                    <button key={m} onClick={() => setMethod(m)} className={`rounded-xl border p-2.5 text-xs font-semibold flex flex-col items-center gap-1 ${method === m ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200'}`}><Icon size={18} />{l}</button>))}
                </div>
                {method === 'PIN' && <div><label className="lbl">Beneficiary chooses a 4-digit PIN (volunteer can help enter it)</label><input className="inp tracking-[0.5em] text-center text-xl" inputMode="numeric" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••" /><p className="text-[11px] text-slate-400 mt-1">Only a hash is stored. Do not reuse a bank or phone PIN.</p></div>}
                {method === 'WITNESS' && <div><label className="lbl">Witness name (neighbour, camp elder, other volunteer)</label><input className="inp" value={witness} onChange={(e) => setWitness(e.target.value)} maxLength={80} /></div>}
                {method === 'VOLUNTEER_ATTESTED' && <Alert type="info">Use when the beneficiary cannot use a PIN or a witness is unavailable. The volunteer attests they handed the items over in person. This is the weakest evidence and is labelled as such.</Alert>}
                {err && <Alert type="err" className="mt-3">{err}</Alert>}{ok && <Alert type="ok" className="mt-3">{ok}</Alert>}
                <Btn className="mt-3 w-full" variant="teal" loading={busy} onClick={confirm} disabled={(method === 'PIN' && pin.length !== 4) || (method === 'WITNESS' && !witness.trim())}>Save confirmation (works offline)</Btn>
              </Card>)}
          </>)}
      </div>
    </div>
  )
}
