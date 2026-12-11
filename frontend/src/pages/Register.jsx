import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { UserPlus, CheckCircle2, QrCode } from 'lucide-react'
import { get, post, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Btn, Card, Field, Modal, PageHeader, useLoad, Badge } from '../components/ui.jsx'

const NEEDS = ['NONE', 'ELDERLY', 'DISABLED', 'PREGNANT', 'INFANT', 'MEDICAL', 'SINGLE_PARENT']
const blank = (camp) => ({ ref_name: '', size: 4, area: '', camp_code: camp || '', contact: '', special_needs: 'NONE' })

export default function Register() {
  const { user, online } = useApp(), nav = useNavigate()
  const { data: camps } = useLoad(() => get('/api/camps'), [])
  const [f, setF] = useState(blank(user.camp_code)), [errs, setErrs] = useState({}), [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null), [dups, setDups] = useState(null), [done, setDone] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const camp = camps?.find((c) => c.code === f.camp_code)

  const validate = () => {
    const e = {}
    if (f.ref_name.trim().length < 2) e.ref_name = 'Enter a household name or reference (min 2 characters)'
    if (!(+f.size >= 1 && +f.size <= 30)) e.size = 'Household size must be 1–30'
    if (f.area.trim().length < 2) e.area = 'Enter the village / area'
    if (!f.camp_code) e.camp_code = 'Choose a camp'
    if (f.contact && !/^\+?[\d\s-]{7,16}$/.test(f.contact)) e.contact = 'Enter a valid phone number or leave blank'
    setErrs(e); return !Object.keys(e).length
  }
  const submit = async (force = false) => {
    if (!validate()) return
    setBusy(true); setMsg(null)
    try {
      const body = { ...f, size: +f.size, contact: f.contact || null, force }
      const h = await post('/api/households', body)
      setDone(h); setDups(null); setF(blank(user.camp_code))
    } catch (e) {
      if (e.response?.status === 409 && e.response.data.detail?.candidates) setDups(e.response.data.detail.candidates)
      else setMsg(errMsg(e))
    } finally { setBusy(false) }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Register household" sub="Collect the minimum needed. No national ID is required." />
      {!online && <Alert type="warn" className="mb-4">Registration is saved on the server, so it needs a connection. You can still scan and redeem existing vouchers offline.</Alert>}
      {done && (
        <Alert type="ok" className="mb-4" title={`Registered ${done.household_id}`}>
          {done.needs_review && <div>Flagged for duplicate review by a coordinator.</div>}
          <div className="mt-2 flex gap-2"><Btn size="sm" variant="teal" onClick={() => nav(`/vouchers?issue=${done.household_id}`)}><QrCode size={14} />Issue voucher now</Btn><Btn size="sm" variant="ghost" onClick={() => setDone(null)}>Register another</Btn></div>
        </Alert>)}
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); submit(false) }} className="grid sm:grid-cols-2 gap-4" noValidate>
          <Field label="Household name / reference *" error={errs.ref_name} hint="A reference is enough, e.g. “Selvam family”"><input className="inp" value={f.ref_name} onChange={set('ref_name')} maxLength={100} /></Field>
          <Field label="Household size *" error={errs.size}><input className="inp" type="number" min="1" max="30" value={f.size} onChange={set('size')} /></Field>
          <Field label="Village / area *" error={errs.area}><input className="inp" value={f.area} onChange={set('area')} maxLength={80} placeholder={camp?.area || 'e.g. Velachery'} /></Field>
          <Field label="Assigned relief camp *" error={errs.camp_code}>
            <select className="inp" value={f.camp_code} onChange={set('camp_code')} disabled={user.role !== 'admin' && !!user.camp_code}>
              <option value="">Select…</option>{(camps || []).map((c) => <option key={c.code} value={c.code}>{c.code} – {c.name}</option>)}</select></Field>
          <Field label="Special assistance" hint="Used for prioritisation advice only – never to deny relief"><select className="inp" value={f.special_needs} onChange={set('special_needs')}>{NEEDS.map((n) => <option key={n}>{n}</option>)}</select></Field>
          <Field label="Contact (optional)" error={errs.contact} hint="Stored as a keyed hash for duplicate checks; only the last 2 digits are shown."><input className="inp" inputMode="tel" value={f.contact} onChange={set('contact')} placeholder="optional" /></Field>
          <Field label="Registration date"><input className="inp" value={new Date().toLocaleDateString()} disabled /></Field>
          <Field label="Registered by (volunteer ID)"><input className="inp" value={user.volunteer_code || user.username} disabled /></Field>
          <div className="sm:col-span-2">{msg && <Alert type="err" className="mb-3">{msg}</Alert>}
            <Btn type="submit" loading={busy} disabled={!online}><UserPlus size={16} />Register household</Btn></div>
        </form>
      </Card>
      <Modal open={!!dups} onClose={() => setDups(null)} title="Possible duplicate – please review">
        <p className="text-sm text-slate-600 mb-3">These existing households look similar. This is a prompt for human judgement – genuine families are never auto-rejected.</p>
        <div className="space-y-2 mb-4">{(dups || []).map((d) => (
          <div key={d.household_id} className="rounded-xl border border-orange-200 bg-orange-50 p-3 text-sm"><div className="flex justify-between"><b>{d.household_id} · {d.ref_name}</b><Badge color="orange">{Math.round(d.similarity * 100)}% similar</Badge></div>
            <div className="text-xs text-slate-600">{d.area} · size {d.size} · {d.reasons.join('; ')}</div></div>))}</div>
        <div className="flex gap-2 justify-end"><Btn variant="ghost" onClick={() => setDups(null)}>Go back and check</Btn><Btn variant="warn" loading={busy} onClick={() => submit(true)}>It's a different family – register</Btn></div>
      </Modal>
    </div>
  )
}
