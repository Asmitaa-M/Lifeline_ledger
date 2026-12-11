import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogIn } from 'lucide-react'
import { get, errMsg } from '../services/api.js'
import { useApp } from '../components/AppContext.jsx'
import { homeFor } from '../components/Layout.jsx'
import { Alert, Btn, Card, Field, useLoad, Badge } from '../components/ui.jsx'

export default function Login() {
  const { login } = useApp(), nav = useNavigate()
  const [u, setU] = useState(''), [p, setP] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const { data: demo } = useLoad(() => get('/api/auth/demo-accounts'), [])
  const submit = async (e) => {
    e?.preventDefault(); setBusy(true); setErr('')
    try { nav(homeFor((await login(u.trim(), p)).role), { replace: true }) } catch (x) { setErr(errMsg(x)) } finally { setBusy(false) }
  }
  return (
    <div className="min-h-screen bg-gradient-to-br from-navy-950 to-navy-700 flex items-center justify-center p-4">
      <div className="w-full max-w-3xl grid md:grid-cols-2 gap-4">
        <Card className="!p-6">
          <Link to="/" className="flex items-center gap-2 mb-5"><img src="/icon.svg" className="h-9 w-9" alt="" /><b className="text-navy-900 text-lg">Lifeline Ledger</b></Link>
          <h1 className="text-xl font-extrabold text-navy-900 mb-4">Sign in</h1>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Username"><input className="inp" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" required autoFocus /></Field>
            <Field label="Password"><input className="inp" type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required /></Field>
            {err && <Alert type="err">{err}</Alert>}
            <Btn type="submit" loading={busy} className="w-full"><LogIn size={16} />Sign in</Btn>
          </form>
          <p className="text-xs text-slate-500 mt-4">Sign-in needs a connection. Once signed in, volunteers keep working offline.</p>
        </Card>
        <Card className="!p-6" title="Demo accounts (fictional)">
          {!demo ? <div className="text-sm text-slate-500">Start the backend to list demo accounts.</div> : (
            <div className="space-y-2">
              {demo.map((d) => (
                <button key={d.username} onClick={() => { setU(d.username); setP(d.password) }} className="w-full text-left rounded-xl border border-slate-200 hover:border-teal-500 hover:bg-teal-50 px-3 py-2 transition">
                  <div className="flex items-center justify-between"><b className="text-sm">{d.username}</b><Badge color="teal">{d.role}</Badge></div><div className="text-xs text-slate-500">{d.full_name}</div>
                </button>))}
              <p className="text-[11px] text-slate-400">Click an account to fill the form. Demo password is shown only because LL_DEMO_MODE=1.</p>
            </div>)}
        </Card>
      </div>
    </div>
  )
}
