import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { auth, post, API_BASE, errMsg, isNetworkError } from '../services/api.js'
import offline from '../services/offline.js'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)
const STAFF = ['admin', 'coordinator', 'volunteer']

/** Real connectivity = browser says online AND our API answers /api/health (captive portals / dead mobile data lie). */
async function pingServer() {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 4000)
  try { const r = await fetch(`${API_BASE}/api/health?ts=${Date.now()}`, { signal: ctl.signal, cache: 'no-store' }); return r.ok } catch { return false } finally { clearTimeout(t) }
}

export function AppProvider({ children }) {
  const [user, setUser] = useState(auth.user())
  const [net, setNet] = useState(navigator.onLine ? 'checking' : 'offline')   // online | offline | unreachable | checking
  const [pending, setPending] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState(null)
  const [syncMsg, setSyncMsg] = useState(null)
  const prevNet = useRef(net)

  const refreshPending = useCallback(async () => { try { setPending((await offline.pending()).count) } catch { /* idb unavailable */ } }, [])

  useEffect(() => {
    let alive = true
    const check = async () => {
      if (!navigator.onLine) return alive && setNet('offline')
      const ok = await pingServer()
      if (alive) setNet(ok ? 'online' : 'unreachable')
    }
    check()
    const id = setInterval(check, 8000)
    const on = () => check(), off = () => setNet('offline')
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { alive = false; clearInterval(id); window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  useEffect(() => { refreshPending(); const id = setInterval(refreshPending, 3000); window.addEventListener('ll-changed', refreshPending); return () => { clearInterval(id); window.removeEventListener('ll-changed', refreshPending) } }, [refreshPending])
  useEffect(() => { const h = () => setUser(null); window.addEventListener('ll-logout', h); return () => window.removeEventListener('ll-logout', h) }, [])

  // tell the authority how many events are queued on this device (feeds the dashboard's "pending sync" KPI)
  useEffect(() => {
    if (net !== 'online' || !user || !STAFF.includes(user.role)) return
    offline.ensureDevice().then((d) => d.registered && post('/api/sync/heartbeat', { device_id: d.deviceId, pending_count: pending })).catch(() => {})
  }, [pending, net]) // eslint-disable-line

  const syncNow = useCallback(async () => {
    if (syncing) return null
    setSyncing(true); setSyncMsg(null)
    try {
      const s = await offline.syncNow()
      setLastSync(new Date()); setSyncMsg({ type: s.conflict ? 'warn' : 'ok', summary: s })
      if (user?.camp_code) await offline.refreshBundle(user.camp_code).catch(() => {})
      window.dispatchEvent(new Event('ll-changed'))
      return s
    } catch (e) { setSyncMsg({ type: 'err', text: errMsg(e) }); return null } finally { setSyncing(false); refreshPending() }
  }, [syncing, user, refreshPending])

  // auto-sync the moment connectivity returns
  useEffect(() => {
    if (prevNet.current !== 'online' && net === 'online' && user && STAFF.includes(user.role) && pending > 0) syncNow()
    prevNet.current = net
  }, [net]) // eslint-disable-line

  /** "Prepare for offline": register device key + cache public keys, vouchers, revocations. */
  const prepareOffline = useCallback(async () => {
    const camp = user?.camp_code || localStorage.getItem('ll_camp') || 'CAMP-A'
    await offline.registerDevice()
    return offline.refreshBundle(camp)
  }, [user])

  const login = async (username, password) => {
    const d = await post('/api/auth/login', { username, password })
    auth.save(d.access_token, d.user); setUser(d.user)
    if (STAFF.includes(d.user.role)) {
      const camp = d.user.camp_code || 'CAMP-A'
      offline.registerDevice().then(() => offline.refreshBundle(camp)).catch(() => {})   // best effort, in background
    }
    return d.user
  }
  const logout = () => { auth.clear(); setUser(null) }

  return <Ctx.Provider value={{ user, login, logout, net, online: net === 'online', pending, syncing, lastSync, syncMsg, setSyncMsg, syncNow, prepareOffline, refreshPending, isNetworkError }}>{children}</Ctx.Provider>
}
