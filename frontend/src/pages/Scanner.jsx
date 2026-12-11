import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ScanLine, CheckCircle2, XCircle, Camera, ClipboardPaste, ShieldAlert, PackageCheck, Database } from 'lucide-react'
import offline from '../services/offline.js'
import { get } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Btn, Card, PageHeader, Badge } from '../components/ui.jsx'
import QRScanner from '../components/QRScanner.jsx'

export default function Scanner() {
  const { user, net, syncNow, refreshPending } = useApp()
  const [campId, setCampId] = useState(user.camp_code || localStorage.getItem('ll_camp') || 'CAMP-A')
  const [mode, setMode] = useState('camera'), [paste, setPaste] = useState('')
  const [raw, setRaw] = useState(null), [res, setRes] = useState(null), [done, setDone] = useState(null), [busy, setBusy] = useState(false)
  const [campList, setCampList] = useState(['CAMP-A', 'CAMP-B', 'CAMP-C'])
  useEffect(() => { if (user.role === 'admin') get('/api/camps').then((c) => setCampList(c.map((x) => x.code))).catch(() => {}) }, [user.role])
  const volunteerId = user.volunteer_code || user.username.toUpperCase()

  const verify = async (text) => { setRaw(text); setDone(null); setRes(await offline.verifyScan(text, campId)) }
  const redeem = async () => {
    setBusy(true)
    try {
      const out = await offline.redeem(raw, { volunteerId, campId })
      if (out.ok) { setDone(out.event); setRes(null); window.dispatchEvent(new Event('ll-changed')); refreshPending(); if (net === 'online') syncNow() }
      else setRes(out.result)
    } finally { setBusy(false) }
  }
  const tamper = () => { try { const e = JSON.parse(raw); e.p.quantity = (e.p.quantity || 1) + 4; verify(JSON.stringify(e)) } catch { setRes({ ok: false, code: 'MALFORMED', message: 'Scan or paste a voucher first.', checks: [] }) } }
  const reset = () => { setRaw(null); setRes(null); setDone(null); setPaste('') }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Scan & redeem" sub="Verification runs on this phone using cached public keys – no internet needed."
        right={<div className="flex items-center gap-2"><label className="text-xs text-slate-500">Camp</label>
          {user.role === 'admin' ? <select className="inp !w-auto" value={campId} onChange={(e) => { setCampId(e.target.value); localStorage.setItem('ll_camp', e.target.value); reset() }}>{campList.map((c) => <option key={c}>{c}</option>)}</select> : <Badge color="teal">{campId}</Badge>}</div>} />

      {done ? (
        <Card className="text-center">
          <CheckCircle2 size={64} className="mx-auto text-emerald-500" />
          <h2 className="text-2xl font-extrabold text-emerald-700 mt-2">Redemption recorded</h2>
          <p className="text-slate-600 text-sm mt-1">{done.quantity} × {done.package?.replaceAll('_', ' ')} for household <b>{done.household_id}</b> (voucher {done.token_id})</p>
          <div className="mt-3 inline-block"><Badge color="blue"><Database size={11} className="mr-1" />Verified with cached keys · stored on this device · {net === 'online' ? 'syncing…' : 'will sync when online'}</Badge></div>
          <div className="flex gap-2 justify-center mt-5 flex-wrap">
            <Link to={`/receipt/${done.event_id}`}><Btn variant="teal">Receipt & beneficiary confirmation</Btn></Link>
            <Btn variant="ghost" onClick={reset}><ScanLine size={16} />Scan next</Btn>
          </div>
        </Card>
      ) : (
        <>
          {!res && (
            <Card>
              <div className="flex gap-2 mb-3">
                <Btn size="sm" variant={mode === 'camera' ? 'primary' : 'ghost'} onClick={() => setMode('camera')}><Camera size={14} />Camera</Btn>
                <Btn size="sm" variant={mode === 'paste' ? 'primary' : 'ghost'} onClick={() => setMode('paste')}><ClipboardPaste size={14} />Paste QR data</Btn>
              </div>
              {mode === 'camera' ? <QRScanner onScan={verify} /> : null}
              <div className={mode === 'camera' ? 'mt-3' : ''}>
                <label className="lbl">Or paste voucher data (for demos / no camera)</label>
                <textarea className="inp font-mono text-xs" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder='{"k":"KEY-2026-01","p":{…},"s":"…","v":1}' />
                <Btn className="mt-2" size="sm" onClick={() => verify(paste.trim())} disabled={!paste.trim()}><ScanLine size={14} />Verify</Btn>
              </div>
            </Card>)}

          {res && (
            <Card className={res.ok ? 'border-emerald-300' : 'border-red-300'}>
              <div className="flex items-start gap-3">
                {res.ok ? <CheckCircle2 size={40} className="text-emerald-500 shrink-0" /> : <XCircle size={40} className="text-red-500 shrink-0" />}
                <div className="min-w-0"><h2 className={`text-xl font-extrabold ${res.ok ? 'text-emerald-700' : 'text-red-700'}`}>{res.ok ? 'VALID VOUCHER' : `REJECTED – ${res.code.replaceAll('_', ' ')}`}</h2><p className="text-sm text-slate-700">{res.message}</p></div>
              </div>
              {res.payload && res.payload.household_id && <div className="mt-3 text-sm rounded-xl bg-slate-50 p-3 grid grid-cols-2 gap-1"><span className="text-slate-500">Voucher</span><b>{res.payload.token_id}</b><span className="text-slate-500">Household</span><b>{res.payload.household_id}</b>
                <span className="text-slate-500">Entitlement</span><b>{res.payload.quantity} × {String(res.payload.package).replaceAll('_', ' ')}</b><span className="text-slate-500">Camp</span><b>{res.payload.assigned_camp}</b></div>}
              {res.checks?.length > 0 && <ul className="mt-3 space-y-1 text-sm">{res.checks.map((c) => <li key={c.name} className="flex items-center gap-2">{c.pass ? <CheckCircle2 size={15} className="text-emerald-500" /> : <XCircle size={15} className="text-red-500" />}<span className={c.pass ? '' : 'font-semibold text-red-700'}>{c.name}</span></li>)}</ul>}
              <div className="mt-3">{res.usedCache ? <Alert type="info"><b>Verified using cached information</b> – {res.cacheAgeNote}. Revocations issued after that time are not known on this phone until you sync. Camp-bound vouchers and the local spent list limit misuse, but cannot see other offline phones.</Alert> : <Alert type="warn">{res.message}</Alert>}</div>
              <div className="flex flex-wrap gap-2 mt-4">
                {res.ok && <Btn variant="teal" size="lg" loading={busy} onClick={redeem}><PackageCheck size={18} />Hand over & redeem</Btn>}
                <Btn variant="ghost" onClick={reset}>Scan another</Btn>
                {raw && res.code !== 'MALFORMED' && <Btn variant="ghost" size="sm" onClick={tamper} title="Demo: change the quantity inside the QR and re-verify"><ShieldAlert size={14} />Demo: tamper with this QR</Btn>}
              </div>
            </Card>)}
        </>)}
    </div>
  )
}
