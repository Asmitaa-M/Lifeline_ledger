import { Link } from 'react-router-dom'
import { WifiOff, ShieldCheck, QrCode, Link2, ArrowRight, Boxes, FileCheck2 } from 'lucide-react'
import { get } from '../services/api.js'
import { useLoad } from '../components/ui.jsx'
import { useApp } from '../components/AppContext.jsx'
import { homeFor, NetPill } from '../components/Layout.jsx'

const F = [
  [QrCode, 'Signed QR vouchers', 'Every voucher carries an Ed25519 signature from the relief authority. Edit one character and it fails.'],
  [WifiOff, 'Verifies with no network', 'Public keys are cached on the phone. Scan, verify, redeem – all in airplane mode.'],
  [Link2, 'Hash-chained device ledger', 'Each redemption is signed by the device and linked to the previous one. Deleting or editing history is detectable.'],
  [ShieldCheck, 'Honest conflict detection', 'Two offline phones can accept a copied voucher. Sync exposes it, attributes it, and never deletes evidence.'],
  [Boxes, 'Stock that reconciles', 'Distributed kits are reconciled against signed redemptions. Over-distribution and leakage are flagged.'],
  [FileCheck2, 'Public, private-by-design audit', 'Donors verify Merkle-committed totals without seeing anyone\'s personal data.'],
]

export default function Landing() {
  const { user } = useApp()
  const { data } = useLoad(() => get('/api/public/audit'), [])
  const t = data?.totals
  return (
    <div className="min-h-screen bg-navy-950 text-white">
      <header className="max-w-6xl mx-auto px-5 py-5 flex items-center gap-3">
        <img src="/icon.svg" className="h-9 w-9" alt="" /><b className="text-lg">Lifeline Ledger</b><span className="text-[10px] text-teal-300 tracking-widest">TEAM Z SHIELD</span>
        <div className="ml-auto flex items-center gap-2"><NetPill compact /><Link to="/transparency" className="hidden sm:block text-sm text-blue-200 hover:text-white px-2">Public audit</Link>
          <Link to={user ? homeFor(user.role) : '/login'} className="bg-teal-600 hover:bg-teal-500 rounded-xl px-4 py-2 text-sm font-semibold">{user ? 'Open app' : 'Sign in'}</Link></div>
      </header>
      <section className="max-w-6xl mx-auto px-5 pt-10 pb-16 grid lg:grid-cols-2 gap-10 items-center">
        <div>
          <div className="inline-block rounded-full bg-white/10 border border-white/20 px-3 py-1 text-xs mb-5">Environment · Disaster Management & Response Security</div>
          <h1 className="text-4xl sm:text-5xl font-extrabold leading-tight">When the network goes down, the fraud goes up.</h1>
          <p className="mt-4 text-lg text-blue-100">Lifeline Ledger makes relief <span className="text-teal-300 font-semibold">tamper-proof, even offline</span> – cryptographically signed vouchers, offline verification, and an audit trail donors can check.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to="/login" className="bg-teal-600 hover:bg-teal-500 rounded-xl px-5 py-3 font-semibold inline-flex items-center gap-2">Try the live demo <ArrowRight size={18} /></Link>
            <Link to="/transparency" className="border border-white/30 hover:bg-white/10 rounded-xl px-5 py-3 font-semibold">Verify the public audit</Link>
          </div>
          <p className="mt-4 text-xs text-blue-300">All names, camps and numbers in this demo are fictional and simulated.</p>
        </div>
        <div className="bg-white/5 border border-white/10 rounded-3xl p-6">
          <div className="text-sm text-blue-200 mb-3">Live (simulated) relief operation – Chennai flood demo</div>
          <div className="grid grid-cols-2 gap-3">
            {[['Kits distributed', t?.kits_distributed], ['Kits allocated', t?.kits_allocated], ['Households registered', t?.households_registered], ['Open conflicts', t?.open_conflicts]].map(([l, v]) => (
              <div key={l} className="rounded-2xl bg-navy-800/70 p-4"><div className="text-3xl font-extrabold">{v ?? '–'}</div><div className="text-xs text-blue-200 mt-1">{l}</div></div>))}
          </div>
          <div className="mt-4 rounded-xl bg-teal-500/10 border border-teal-400/30 p-3 text-xs text-teal-100">Integrity of the audit chain: <b>{data ? (data.integrity.ok ? 'verified ✓' : 'BROKEN ✗') : 'start the backend to see live data'}</b></div>
        </div>
      </section>
      <section className="bg-slate-50 text-slate-800">
        <div className="max-w-6xl mx-auto px-5 py-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {F.map(([Icon, h, p]) => <div key={h} className="card p-5"><div className="h-10 w-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-3"><Icon size={22} /></div><h3 className="font-bold text-navy-900">{h}</h3><p className="text-sm text-slate-600 mt-1">{p}</p></div>)}
        </div>
        <p className="text-center text-sm text-slate-500 pb-10 px-5">Honest limits: two disconnected phones cannot know about each other, so a copied voucher can be accepted twice offline. Lifeline Ledger detects, attributes and reconciles it at sync – it never pretends otherwise.</p>
      </section>
    </div>
  )
}
