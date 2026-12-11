import { useState } from 'react'
import { Plus, Pencil } from 'lucide-react'
import { get, post, put, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { Alert, Badge, Btn, Card, Field, Modal, PageHeader, Spinner, useLoad } from '../components/ui.jsx'

const blank = { code: '', name: '', area: '', latitude: 13.0, longitude: 80.2, distance_km: 5, affected_people: 0, active: true }
export default function Camps() {
  const { user } = useApp()
  const { data, loading, error, reload } = useLoad(() => get('/api/camps'), [])
  const [f, setF] = useState(null), [isNew, setIsNew] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k, num) => (e) => setF({ ...f, [k]: num ? e.target.value : e.target.value })
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const body = { ...f, latitude: +f.latitude, longitude: +f.longitude, distance_km: +f.distance_km, affected_people: +f.affected_people }
      isNew ? await post('/api/camps', body) : await put(`/api/camps/${f.code}`, body); setF(null); reload()
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  if (loading) return <Spinner />
  if (error) return <Alert type="err">{error}</Alert>
  return (
    <div>
      <PageHeader title="Relief camps" sub="Simulated Chennai flood operation" right={user.role === 'admin' && <Btn size="sm" onClick={() => { setF(blank); setIsNew(true); setErr('') }}><Plus size={14} />New camp</Btn>} />
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {data.map((c) => (
          <Card key={c.code}>
            <div className="flex justify-between"><div><b className="text-navy-900">{c.name}</b><div className="text-xs text-slate-500">{c.code} · {c.area}</div></div><Badge color={c.active ? 'green' : 'gray'}>{c.active ? 'active' : 'inactive'}</Badge></div>
            <div className="grid grid-cols-3 gap-2 text-center mt-4">{[['Households', c.households], ['Volunteers', c.volunteers], ['Kits out', `${c.distributed}/${c.allocated}`]].map(([l, v]) => <div key={l} className="bg-slate-50 rounded-xl p-2"><div className="font-extrabold">{v}</div><div className="text-[10px] text-slate-500">{l}</div></div>)}</div>
            <div className="text-xs text-slate-500 mt-3">~{c.affected_people} affected (simulated) · {c.distance_km} km from depot · {c.latitude.toFixed(3)}, {c.longitude.toFixed(3)}</div>
            {user.role === 'admin' && <Btn size="sm" variant="ghost" className="mt-3" onClick={() => { setF({ ...c }); setIsNew(false); setErr('') }}><Pencil size={12} />Edit</Btn>}
          </Card>))}
      </div>
      <Modal open={!!f} onClose={() => setF(null)} title={isNew ? 'New camp' : `Edit ${f?.code}`}>
        {f && <div className="grid grid-cols-2 gap-3">
          <Field label="Code (A-Z, 0-9, -)"><input className="inp" value={f.code} disabled={!isNew} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Area"><input className="inp" value={f.area} onChange={set('area')} /></Field>
          <div className="col-span-2"><Field label="Name"><input className="inp" value={f.name} onChange={set('name')} /></Field></div>
          <Field label="Latitude"><input className="inp" type="number" step="any" value={f.latitude} onChange={set('latitude')} /></Field>
          <Field label="Longitude"><input className="inp" type="number" step="any" value={f.longitude} onChange={set('longitude')} /></Field>
          <Field label="Distance from depot (km)"><input className="inp" type="number" step="any" value={f.distance_km} onChange={set('distance_km')} /></Field>
          <Field label="Affected people (estimate)"><input className="inp" type="number" value={f.affected_people} onChange={set('affected_people')} /></Field>
          <label className="col-span-2 text-sm flex items-center gap-2"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active</label>
          {err && <div className="col-span-2"><Alert type="err">{err}</Alert></div>}
          <div className="col-span-2 flex justify-end gap-2"><Btn variant="ghost" onClick={() => setF(null)}>Cancel</Btn><Btn loading={busy} onClick={save}>Save</Btn></div></div>}
      </Modal>
    </div>
  )
}
