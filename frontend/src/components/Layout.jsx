import { NavLink, Outlet, Navigate, useLocation, Link } from 'react-router-dom'
import { LayoutDashboard, Users, UserPlus, QrCode, ScanLine, RefreshCw, Boxes, Tent, AlertOctagon, ShieldCheck, KeyRound, Scale, LogOut, Wifi, WifiOff, ServerOff, Menu, X, Home, Eye, ScrollText } from 'lucide-react'
import { useState } from 'react'
import { useApp } from './AppContext.jsx'
import { Btn, cx } from './ui.jsx'

const NAV = {
  admin: [['/admin', 'Command Center', LayoutDashboard], ['/households', 'Households', Users], ['/register', 'Register', UserPlus], ['/vouchers', 'Vouchers', QrCode], ['/scan', 'Scan & Redeem', ScanLine], ['/redeem', 'Offline Ledger', ScrollText],
    ['/stock', 'Stock', Boxes], ['/allocation', 'Allocation', Scale], ['/camps', 'Camps', Tent], ['/conflicts', 'Conflicts', AlertOctagon], ['/audit', 'Audit', ShieldCheck], ['/keys', 'Keys & Devices', KeyRound]],
  coordinator: [['/admin', 'Camp Dashboard', LayoutDashboard], ['/households', 'Households', Users], ['/register', 'Register', UserPlus], ['/vouchers', 'Vouchers', QrCode], ['/scan', 'Scan & Redeem', ScanLine], ['/redeem', 'Offline Ledger', ScrollText],
    ['/stock', 'Stock', Boxes], ['/allocation', 'Allocation', Scale], ['/conflicts', 'Conflicts', AlertOctagon], ['/keys', 'Devices', KeyRound]],
  volunteer: [['/volunteer', 'Home', Home], ['/register', 'Register', UserPlus], ['/vouchers', 'Vouchers', QrCode], ['/scan', 'Scan', ScanLine], ['/redeem', 'Ledger', ScrollText], ['/households', 'Households', Users]],
  auditor: [['/auditor', 'Donor View', Eye], ['/audit', 'Verify Integrity', ShieldCheck], ['/transparency', 'Public Page', Scale]],
}

export function NetPill({ compact }) {
  const { net, pending } = useApp()
  const m = {
    online: ['bg-emerald-500', Wifi, 'Online'], offline: ['bg-orange-500', WifiOff, 'Offline – working locally'],
    unreachable: ['bg-orange-500', ServerOff, 'Server unreachable – working locally'], checking: ['bg-slate-400', Wifi, 'Checking…'],
  }[net]
  const Icon = m[1]
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full text-white text-xs font-semibold px-3 py-1.5', m[0])} role="status" aria-live="polite">
      <Icon size={14} />{compact && net !== 'online' ? 'Offline' : m[2]}{pending > 0 && <span className="bg-white/25 rounded-full px-1.5">{pending} pending</span>}
    </span>
  )
}

export default function Layout() {
  const { user, logout, pending, syncing, syncNow, net, syncMsg, setSyncMsg } = useApp()
  const [open, setOpen] = useState(false)
  const loc = useLocation()
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />
  const items = NAV[user.role] || []
  const mobile = items.slice(0, 5)
  const link = ({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition', isActive ? 'bg-teal-600 text-white' : 'text-blue-100 hover:bg-white/10')
  const showSync = ['admin', 'coordinator', 'volunteer'].includes(user.role)
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-navy-900 text-white p-4 sticky top-0 h-screen no-print">
        <Link to="/" className="flex items-center gap-2 px-2 py-3 mb-2"><img src="/icon.svg" className="h-9 w-9" alt="" /><div><div className="font-extrabold leading-tight">Lifeline Ledger</div><div className="text-[10px] text-teal-300 tracking-wider">TEAM Z SHIELD</div></div></Link>
        <nav className="flex-1 space-y-1 overflow-auto">{items.map(([to, label, Icon]) => <NavLink key={to} to={to} className={link}><Icon size={18} />{label}</NavLink>)}</nav>
        <div className="border-t border-white/10 pt-3 mt-3 text-xs"><div className="font-semibold truncate">{user.full_name}</div><div className="text-blue-200 capitalize">{user.role}{user.camp_code ? ` · ${user.camp_code}` : ''}</div>
          <button onClick={logout} className="mt-2 flex items-center gap-2 text-blue-200 hover:text-white"><LogOut size={14} />Sign out</button></div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 py-2.5 flex items-center gap-3 no-print">
          <button className="lg:hidden p-1" onClick={() => setOpen(true)} aria-label="Menu"><Menu /></button>
          <div className="lg:hidden font-extrabold text-navy-900">Lifeline Ledger</div>
          <div className="ml-auto flex items-center gap-2">
            <NetPill compact />
            {showSync && <Btn size="sm" variant={pending ? 'teal' : 'ghost'} onClick={syncNow} loading={syncing} disabled={net !== 'online' && net !== 'checking'} title={net === 'online' ? 'Upload pending events' : 'Needs a connection'}><RefreshCw size={14} />Sync{pending ? ` (${pending})` : ''}</Btn>}
          </div>
        </header>
        {syncMsg && (
          <div className={cx('px-4 py-2 text-sm flex items-center justify-between no-print', syncMsg.type === 'err' ? 'bg-red-50 text-red-800' : syncMsg.type === 'warn' ? 'bg-orange-50 text-orange-900' : 'bg-emerald-50 text-emerald-900')}>
            <span>{syncMsg.text || (() => { const s = syncMsg.summary; return `Sync complete: ${s.accepted} accepted, ${s.conflict} conflict${s.conflict === 1 ? '' : 's'}, ${s.rejected} rejected, ${s.duplicate_upload} already known, ${s.remaining} still pending.` })()}</span>
            <button onClick={() => setSyncMsg(null)} aria-label="Dismiss"><X size={16} /></button>
          </div>
        )}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto"><Outlet /></main>
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-navy-900 text-white flex justify-around py-1.5 no-print" style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom))' }}>
          {mobile.map(([to, label, Icon]) => <NavLink key={to} to={to} className={({ isActive }) => cx('flex flex-col items-center text-[10px] px-2 py-1 rounded-lg', isActive ? 'text-teal-300' : 'text-blue-200')}><Icon size={20} />{label.split(' ')[0]}</NavLink>)}
        </nav>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <div className="absolute left-0 top-0 bottom-0 w-72 bg-navy-900 text-white p-4 overflow-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3"><b>Lifeline Ledger</b><button onClick={() => setOpen(false)}><X /></button></div>
            <nav className="space-y-1" onClick={() => setOpen(false)}>{items.map(([to, label, Icon]) => <NavLink key={to} to={to} className={link}><Icon size={18} />{label}</NavLink>)}</nav>
            <button onClick={logout} className="mt-4 flex items-center gap-2 text-blue-200"><LogOut size={14} />Sign out ({user.username})</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function RoleGate({ roles, children }) {
  const { user } = useApp()
  if (!user) return <Navigate to="/login" replace />
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />
  return children
}
export const homeFor = (role) => ({ admin: '/admin', coordinator: '/admin', volunteer: '/volunteer', auditor: '/auditor' }[role] || '/login')
