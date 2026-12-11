// @vitest-environment jsdom
// Renders EVERY page for the right role against the REAL backend (temp DB, port 8012) and fails on
// crashes, console errors, or red error banners. Not a pixel test - a wiring test.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }   // jsdom lacks it; Recharts needs it

vi.mock('./components/MapView.jsx', () => ({ default: () => <div data-testid="map" /> }))
vi.mock('./components/QRScanner.jsx', () => ({ default: () => <div data-testid="scanner" /> }))

const PORT = 8012, BASE = `http://127.0.0.1:${PORT}`
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backend')
let server, App, AppProvider
const sessions = {}

beforeAll(async () => {
  vi.stubEnv('VITE_API_URL', BASE)
  const tmp = mkdtempSync(path.join(tmpdir(), 'll-ui-'))
  server = spawn('python3', ['-m', 'uvicorn', 'main:app', '--port', String(PORT)], { cwd: backendDir, stdio: 'ignore',
    env: { ...process.env, LL_DATABASE_URL: `sqlite:///${tmp}/ui.db`, LL_KEYS_DIR: `${tmp}/keys`, LL_CORS_ORIGINS: 'http://localhost:3000' } })
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/api/health')).ok) break } catch { /* wait */ } await new Promise((r) => setTimeout(r, 250)) }
  for (const u of ['admin', 'coord_a', 'volunteer_a1', 'auditor']) {
    const d = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'Demo@1234' }) })).json()
    sessions[u] = d
  }
  App = (await import('./App.jsx')).default
  AppProvider = (await import('./components/AppContext.jsx')).AppProvider
}, 40000)
afterAll(() => server?.kill())

async function show(user, route) {
  localStorage.clear()
  if (user) { localStorage.setItem('ll_token', sessions[user].access_token); localStorage.setItem('ll_user', JSON.stringify(sessions[user].user)) }
  const errors = []
  const spy = vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.map(String).join(' ')))
  const view = render(<MemoryRouter initialEntries={[route]}><AppProvider><App /></AppProvider></MemoryRouter>)
  await waitFor(() => expect(view.container.textContent).not.toMatch(/Loading…/), { timeout: 8000 })
  await new Promise((r) => setTimeout(r, 150))
  const text = view.container.textContent
  spy.mockRestore()
  return { text, errors: errors.filter((e) => !/ResponsiveContainer|width\(0\)|act\(|not wrapped in act|Not implemented/i.test(e)), view }
}

const cases = [
  ['/', null, ['Lifeline Ledger', 'tamper-proof']],
  ['/login', null, ['Demo accounts']],
  ['/transparency', null, ['Public Audit', 'Hash chain intact']],
  ['/admin', 'admin', ['Relief Command Center', 'Registered households', 'Relief kits distributed']],
  ['/admin', 'coord_a', ['Camp Dashboard', 'CAMP-A']],
  ['/households', 'admin', ['Households', 'HH-0001']],
  ['/register', 'volunteer_a1', ['Register household', 'Household size']],
  ['/vouchers', 'volunteer_a1', ['Relief vouchers', 'HH-']],
  ['/scan', 'volunteer_a1', ['Scan & redeem', 'CAMP-A']],
  ['/redeem', 'volunteer_a1', ['Offline ledger', 'Hash-chain integrity']],
  ['/stock', 'admin', ['Stock management', 'CAMP-B']],
  ['/stock', 'volunteer_a1', ['Stock management']],
  ['/allocation', 'admin', ['Smart relief allocation', 'Tondiarpet']],
  ['/camps', 'admin', ['Relief camps', 'Velachery']],
  ['/conflicts', 'admin', ['Conflict management', 'DOUBLE REDEMPTION']],
  ['/audit', 'admin', ['Audit & integrity verification', 'Merkle commitments']],
  ['/audit', 'auditor', ['Audit & integrity verification']],
  ['/keys', 'admin', ['Keys & devices', 'KEY-2026-01']],
  ['/volunteer', 'volunteer_a1', ['VOL-A1', 'Offline readiness']],
  ['/auditor', 'auditor', ['Auditor / donor view', 'Audit chain']],
]

describe('every page renders with real API data', () => {
  for (const [route, user, expected] of cases) {
    it(`${user || 'public'} ${route}`, async () => {
      const { text, errors, view } = await show(user, route)
      for (const e of expected) expect(text).toContain(e)
      expect(view.container.querySelector('.bg-red-50.text-red-900'), 'error banner shown').toBeNull()
      expect(errors, errors.join('\n')).toEqual([])
      cleanup()
    }, 15000)
  }
  it('role gating: volunteer cannot open admin pages; auditor cannot see households', async () => {
    let r = await show('volunteer_a1', '/admin'); expect(r.text).toContain('Offline readiness'); cleanup()
    r = await show('auditor', '/households'); expect(r.text).toContain('Auditor / donor view'); expect(r.text).not.toContain('HH-0001'); cleanup()
    r = await show(null, '/admin'); expect(r.text).toContain('Sign in'); cleanup()
  }, 20000)
})
