// End-to-end "airplane mode" simulation against the REAL FastAPI backend (temp DB, port 8011).
// Two independent simulated phones (separate IndexedDB + keys) share one copied voucher.
import 'fake-indexeddb/auto'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createClient } from './offline.js'

const PORT = 8011, BASE = `http://127.0.0.1:${PORT}`
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../backend')
const net = { offline: false }   // flip to true = airplane mode
let server

function apiFor(token) {
  const h = () => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) })
  const call = async (method, url, body) => {
    if (net.offline) throw Object.assign(new Error('Network Error'), { response: undefined })   // same shape axios gives: no .response
    const r = await fetch(BASE + url, { method, headers: h(), body: body ? JSON.stringify(body) : undefined })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { response: { status: r.status, data } })
    return data
  }
  return { get: (u, params) => call('GET', u + (params ? '?' + new URLSearchParams(params) : '')), post: (u, b) => call('POST', u, b || {}) }
}
const login = async (u) => (await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'Demo@1234' }) })).json()).access_token

beforeAll(async () => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'll-e2e-'))
  server = spawn('python3', ['-m', 'uvicorn', 'main:app', '--port', String(PORT)], {
    cwd: backendDir, env: { ...process.env, LL_DATABASE_URL: `sqlite:///${tmp}/e2e.db`, LL_KEYS_DIR: `${tmp}/keys` }, stdio: 'ignore' })
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) return } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)) }
  throw new Error('backend did not start')
}, 30000)
afterAll(() => server?.kill())

describe('airplane-mode workflow', () => {
  it('register -> issue -> cache -> offline redeem (x2 devices) -> tamper reject -> sync -> conflict -> audit', async () => {
    const t1 = await login('volunteer_a1'), t2 = await login('volunteer_a2'), tAdmin = await login('admin')
    const online1 = apiFor(t1), admin = apiFor(tAdmin)
    const phone1 = createClient({ dbName: 'phone1', api: apiFor(t1) }), phone2 = createClient({ dbName: 'phone2', api: apiFor(t2) })

    // Scene 2: register a family + signed voucher (online)
    const hh = await online1.post('/api/households', { ref_name: 'E2E Flood family', size: 5, area: 'Velachery', camp_code: 'CAMP-A', special_needs: 'ELDERLY', force: true })
    const tok = await online1.post('/api/tokens/issue', { household_id: hh.household_id })
    const qr = JSON.stringify(tok.envelope)

    // Both phones prepare while online
    for (const p of [phone1, phone2]) { await p.registerDevice(); const info = await p.refreshBundle('CAMP-A'); expect(info.keys).toBeGreaterThan(0) }

    // Scene 3: the real server-issued voucher verifies in the BROWSER code (cross-language signature + canonical JSON)
    const check = await phone1.verifyScan(qr, 'CAMP-A')
    expect(check.ok).toBe(true); expect(check.usedCache).toBe(true)

    // ===== AIRPLANE MODE ON =====
    net.offline = true
    // Scene 4: tampered QR is rejected locally
    const tampered = JSON.parse(qr); tampered.p.quantity = 3
    expect((await phone1.redeem(JSON.stringify(tampered), { volunteerId: 'VOL-A1', campId: 'CAMP-A' })).result.code).toBe('BAD_SIGNATURE')
    // wrong camp is rejected locally
    expect((await phone1.verifyScan(qr, 'CAMP-B')).code).toBe('WRONG_CAMP')
    // Scene 5: valid redemption works offline
    const r1 = await phone1.redeem(qr, { volunteerId: 'VOL-A1', campId: 'CAMP-A' })
    expect(r1.ok).toBe(true)
    // same device twice -> rejected
    expect((await phone1.redeem(qr, { volunteerId: 'VOL-A1', campId: 'CAMP-A' })).result.code).toBe('ALREADY_REDEEMED')
    // Scene 6: the copied voucher is (unavoidably) accepted by a second, disconnected phone
    const r2 = await phone2.redeem(qr, { volunteerId: 'VOL-A2', campId: 'CAMP-A' })
    expect(r2.ok).toBe(true)
    // assisted PIN confirmation while offline
    await phone1.confirmHandover(r1.event.event_id, { method: 'PIN', pin: '2468' })
    // sync fails cleanly offline; nothing lost
    await expect(phone1.syncNow()).rejects.toThrow()
    expect((await phone1.pending()).count).toBe(2)   // 1 event + 1 confirmation
    // ===== AIRPLANE MODE OFF =====
    net.offline = false

    // Scene 7: reconnect and synchronise
    const s1 = await phone1.syncNow(); expect(s1.accepted).toBe(1); expect(s1.remaining).toBe(0)
    const s2 = await phone2.syncNow(); expect(s2.conflict).toBe(1); expect(s2.conflicts[0].conflict_id).toMatch(/^CF-/)
    const again = await phone2.syncNow(); expect(again.accepted + again.conflict).toBe(0)   // idempotent: nothing re-sent
    const conflicts = await admin.get('/api/conflicts', { status: 'open' })
    const c = conflicts.find((x) => x.token_id === tok.token_id)
    expect(c.type).toBe('DOUBLE_REDEMPTION'); expect(c.events).toHaveLength(2)
    expect(new Set(c.device_ids).size).toBe(2)

    // Scene 8: stock reconciliation + audit verification are consistent; both local chains valid
    const rec = await admin.get('/api/stock/reconcile')
    expect(rec.rows.find((r) => r.camp_code === 'CAMP-A').duplicate_excess).toBeGreaterThanOrEqual(1)
    expect((await admin.get('/api/audit/verify')).ok).toBe(true)
    expect((await phone1.localChainReport()).ok).toBe(true)
    expect((await phone2.localChainReport()).ok).toBe(true)
    const receipt = await (await fetch(`${BASE}/api/public/receipt/${r1.event.event_id}`)).json()
    expect(receipt.confirmation).toBe('PIN'); expect(JSON.stringify(receipt)).not.toContain('E2E Flood')
    // after sync, a fresh bundle tells phone1 the token is spent elsewhere -> now rejected on phone2's next scan too
    await phone2.refreshBundle('CAMP-A')
    expect((await phone2.verifyScan(qr, 'CAMP-A')).code).toBe('ALREADY_REDEEMED')
  }, 60000)
})
