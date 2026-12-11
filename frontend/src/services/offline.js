// The offline-first client. createClient({dbName, api}) -> an isolated "device".
// The app uses one default client; tests create several to simulate two phones.
import { createStore } from './database.js'
import * as defaultApi from './api.js'
import { newDeviceKeys, randomId, verifyVoucher, signEvent, verifyChain, pinHash } from './crypto.js'

const BATCH = 200

export function createClient({ dbName = 'lifeline-ledger', api = defaultApi, now = () => new Date() } = {}) {
  const store = createStore(dbName)
  const iso = (d) => d.toISOString().replace(/\.\d+Z$/, 'Z')

  async function ensureDevice() {
    let dev = await store.getMeta('device')
    if (!dev) {
      // Device-specific signing key. Stored in IndexedDB (a browser cannot give hardware protection;
      // known limitation - see README threat model). The PUBLIC key is registered with the server.
      dev = { deviceId: 'DEV-' + randomId('x').slice(2, 10).toUpperCase(), ...newDeviceKeys(), registered: false }
      await store.setMeta('device', dev)
    }
    return dev
  }
  const publicDevice = (d) => ({ deviceId: d.deviceId, publicKey: d.publicKey, registered: d.registered })

  async function registerDevice() {
    const dev = await ensureDevice()
    await api.post('/api/devices/register', { device_id: dev.deviceId, public_key: dev.publicKey })
    dev.registered = true
    await store.setMeta('device', dev)
    return publicDevice(dev)
  }

  /** Download everything needed to work offline: public keys, revocations, camp, vouchers, spent list. */
  async function refreshBundle(campCode) {
    const b = await api.get('/api/sync/bundle', campCode ? { camp: campCode } : undefined)
    await store.replaceVouchers(b.vouchers, b.spent)
    await store.setMeta('bundle', { keys: b.keys, camp: b.camp, revoked_tokens: b.revoked_tokens, server_time: b.server_time, fetched_at: iso(now()) })
    return bundleInfo()
  }
  async function bundleInfo() {
    const b = await store.getMeta('bundle')
    if (!b) return null
    return { camp: b.camp, fetched_at: b.fetched_at, server_time: b.server_time, root_fingerprint: b.keys.root.fingerprint,
             keys: b.keys.delegates.length, revoked_tokens: b.revoked_tokens.length, vouchers: (await store.listVouchers()).length }
  }

  /** Verify a raw QR string with cached material only. Never touches the network. */
  async function verifyScan(raw, campId) {
    const b = await store.getMeta('bundle')
    if (!b) return { ok: false, code: 'NO_CACHE', message: 'No cached keys on this device. Connect once and press "Prepare for offline".', checks: [], usedCache: false }
    const ctx = { keys: b.keys, revokedTokens: new Set(b.revoked_tokens), campId, now: now(), isSpent: null }
    // look up the scanned token in the local "spent" store (async DB read -> sync callback for the pure verifier)
    let parsedId = null
    try { parsedId = (typeof raw === 'string' ? JSON.parse(raw) : raw)?.p?.token_id } catch { /* malformed -> verifyVoucher reports it */ }
    const spentRow = typeof parsedId === 'string' ? await store.getSpent(parsedId) : null
    ctx.isSpent = (id) => (spentRow && spentRow.token_id === id ? spentRow : null)
    const res = verifyVoucher(raw, ctx)
    return { ...res, usedCache: true, cacheAgeNote: `Verified with keys cached at ${b.fetched_at}`, bundleFetchedAt: b.fetched_at }
  }

  /** Verify + record the redemption locally (works with no network). */
  async function redeem(raw, { volunteerId, campId }) {
    const res = await verifyScan(raw, campId)
    if (!res.ok) return { ok: false, result: res }
    const dev = await ensureDevice()
    const payload = res.payload
    let ev
    try {
      ev = await store.appendEvent((chain) => signEvent({
        event_id: randomId('EV'), token_id: payload.token_id, device_id: dev.deviceId, volunteer_id: volunteerId, camp_id: campId,
        ts: iso(now()), counter: chain.counter + 1, prev_hash: chain.head, verification: 'OFFLINE_CACHED',
      }, dev.secretKey))
    } catch (e) {
      if (e.code === 'ALREADY_REDEEMED') return { ok: false, result: { ...res, ok: false, code: 'ALREADY_REDEEMED', message: 'Already redeemed on THIS device.' } }
      throw e
    }
    const stored = { ...ev, sync_status: 'pending', household_id: payload.household_id, package: payload.package, quantity: payload.quantity }
    await store.putEvent(stored)
    return { ok: true, result: res, event: stored }
  }

  async function confirmHandover(eventId, { method, pin, witnessName }) {
    const ev = await store.getEvent(eventId)
    if (!ev) throw new Error('Unknown receipt')
    if (method === 'PIN' && !/^\d{4}$/.test(pin || '')) throw new Error('PIN must be 4 digits')
    if (method === 'WITNESS' && !(witnessName || '').trim()) throw new Error('Enter the witness name')
    const c = { event_id: eventId, method, confirmed_at: iso(now()), sync_status: 'pending' }
    if (method === 'PIN') c.pin_hash = pinHash(eventId, pin)
    if (method === 'WITNESS') c.witness_name = witnessName.trim().slice(0, 80)
    await store.putConfirmation(c)
    return c
  }

  async function pending() {
    const evs = (await store.listEvents()).filter((e) => e.sync_status === 'pending' || e.sync_status === 'deferred')
    const cs = (await store.listConfirmations()).filter((c) => c.sync_status !== 'accepted')
    return { events: evs, confirmations: cs, count: evs.length + cs.length }
  }

  /** Upload pending events + confirmations. Safe to call repeatedly (server is idempotent). */
  async function syncNow() {
    const dev = await ensureDevice()
    if (!dev.registered) await registerDevice()
    const { events, confirmations } = await pending()
    const SIGNED = ['event_id', 'token_id', 'device_id', 'volunteer_id', 'camp_id', 'ts', 'counter', 'prev_hash', 'verification', 'hash', 'signature']
    const summary = { accepted: 0, conflict: 0, rejected: 0, deferred: 0, duplicate_upload: 0, conflicts: [], confirmations: 0 }
    let sentConfirmations = false
    const chunks = events.length ? Array.from({ length: Math.ceil(events.length / BATCH) }, (_, i) => events.slice(i * BATCH, (i + 1) * BATCH)) : [[]]
    for (const chunk of chunks) {
      const body = {
        device_id: dev.deviceId,
        events: chunk.map((e) => Object.fromEntries(SIGNED.map((k) => [k, e[k]]))),
        confirmations: sentConfirmations ? [] : confirmations.map(({ sync_status, ...c }) => c),
        pending_count: 0,
      }
      sentConfirmations = true
      const out = await api.post('/api/sync/upload', body)
      for (const r of out.results) {
        summary[r.status] = (summary[r.status] || 0) + 1
        const local = await store.getEvent(r.event_id)
        if (!local) continue
        const status = r.status === 'duplicate_upload' ? (r.stored_status || 'accepted') : r.status
        await store.putEvent({ ...local, sync_status: status, sync_reason: r.reason || null, conflict_id: r.conflict_id || null, synced_at: iso(now()) })
        if (r.conflict_id) summary.conflicts.push({ event_id: r.event_id, conflict_id: r.conflict_id, token_id: local.token_id })
      }
      for (const r of out.confirmations || []) {
        if (r.status === 'accepted' || r.status === 'duplicate_upload') {
          const c = await store.getConfirmation(r.event_id)
          if (c) { await store.putConfirmation({ ...c, sync_status: 'accepted' }); summary.confirmations += 1 }
        }
      }
    }
    const left = await pending()
    api.post('/api/sync/heartbeat', { device_id: dev.deviceId, pending_count: left.events.length }).catch(() => {})
    return { ...summary, remaining: left.count }
  }

  async function localChainReport() {
    const dev = await ensureDevice()
    const evs = await store.listEvents()
    return { ...verifyChain(evs, dev.publicKey), events: evs.length, deviceId: dev.deviceId }
  }

  return { store, ensureDevice, publicDevice, registerDevice, refreshBundle, bundleInfo, verifyScan, redeem, confirmHandover,
           pending, syncNow, localChainReport, listEvents: () => store.listEvents(), getEvent: (id) => store.getEvent(id),
           getConfirmation: (id) => store.getConfirmation(id), listVouchers: () => store.listVouchers(), wipe: () => store.wipe() }
}

const offline = createClient()
export default offline
