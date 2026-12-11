import 'fake-indexeddb/auto'
import { describe, it, expect, vi } from 'vitest'
import nacl from 'tweetnacl'
import { verifyMerkleProof, canonical, sha256Hex, canonicalBytes, toHex, verifyChain, HASH_GENESIS, signEvent } from './crypto.js'
import { createClient } from './offline.js'

// ---- build a tiny fake authority (root -> delegate -> voucher) entirely in the test ----
const enc = new TextEncoder()
const root = nacl.sign.keyPair(), del = nacl.sign.keyPair()
const certObj = { key_id: 'KEY-T', public_key: toHex(del.publicKey), type: 'delegate', name: 't', valid_until: '2099-01-01T00:00:00Z' }
const certPayload = canonical(certObj)
const keys = { root: { public_key: toHex(root.publicKey), fingerprint: 'X' }, revoked_keys: [],
  delegates: [{ key_id: 'KEY-T', public_key: toHex(del.publicKey), cert_payload: certPayload, cert_signature: toHex(nacl.sign.detached(enc.encode(certPayload), root.secretKey)), status: 'active' }] }

function voucher(id, over = {}) {
  const p = { token_id: id, household_id: 'HH-1', package: 'FLOOD_RELIEF_KIT', quantity: 1, assigned_camp: 'CAMP-A',
    issued_at: '2026-12-01T00:00:00Z', valid_until: '2099-01-01T00:00:00Z', issuer: 'KEY-T', version: 1, ...over }
  return { v: 1, p, s: toHex(nacl.sign.detached(canonicalBytes(p), del.secretKey)), k: 'KEY-T' }
}

let n = 0
async function offlineDevice({ revoked_tokens = [], k = keys } = {}) {
  const calls = []
  const api = { get: async (u) => { calls.push(u); return { server_time: 'x', camp: { code: 'CAMP-A' }, keys: k, revoked_tokens, vouchers: [], spent: [] } },
                post: async (u) => { calls.push(u); throw new Error('offline') } }
  const c = createClient({ dbName: 'unit-' + n++, api })
  await c.ensureDevice()
  return { c, calls }
}

describe('canonical JSON matches Python', () => {
  it('same bytes and hash as backend/security.py', () => {
    const v = { b: 1, a: 'é€', c: [{ z: 1, y: 'x' }], t: true, n: null }
    expect(canonical(v)).toBe('{"a":"\\u00e9\\u20ac","b":1,"c":[{"y":"x","z":1}],"n":null,"t":true}')
    expect(sha256Hex(canonicalBytes(v))).toBe('c7ea5e79458e9b2d921dc09a77d4bf0c1014167026d96be819cec72ad230baa0')
  })
})

describe('offline verification + redemption', () => {
  const who = { volunteerId: 'VOL-A1', campId: 'CAMP-A' }
  it('accepts a valid voucher with no network after the bundle is cached', async () => {
    const { c, calls } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    const before = calls.length
    const r = await c.redeem(JSON.stringify(voucher('LL-1')), who)
    expect(r.ok).toBe(true); expect(r.result.usedCache).toBe(true); expect(r.event.sync_status).toBe('pending')
    expect(calls.length).toBe(before)                                    // verification/redemption made ZERO requests
  })
  it('rejects a modified payload', async () => {
    const { c } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    const v = voucher('LL-2'); v.p.quantity = 9
    const r = await c.redeem(JSON.stringify(v), who)
    expect(r.ok).toBe(false); expect(r.result.code).toBe('BAD_SIGNATURE')
  })
  it('rejects expired, wrong camp, malformed, forged-key vouchers', async () => {
    const { c } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    expect((await c.redeem(JSON.stringify(voucher('LL-3', { valid_until: '2020-01-01T00:00:00Z' })), who)).result.code).toBe('EXPIRED')
    expect((await c.redeem(JSON.stringify(voucher('LL-4', { assigned_camp: 'CAMP-B' })), who)).result.code).toBe('WRONG_CAMP')
    expect((await c.redeem('not json', who)).result.code).toBe('MALFORMED')
    const evil = nacl.sign.keyPair(); const v = voucher('LL-5'); v.s = toHex(nacl.sign.detached(canonicalBytes(v.p), evil.secretKey))
    expect((await c.redeem(JSON.stringify(v), who)).result.code).toBe('BAD_SIGNATURE')
    const v2 = voucher('LL-6'); v2.k = 'KEY-FAKE'
    expect((await c.redeem(JSON.stringify(v2), who)).result.code).toBe('UNKNOWN_KEY')
  })
  it('rejects a delegate key not certified by the root', async () => {
    const evilDel = nacl.sign.keyPair()
    const cert = canonical({ key_id: 'KEY-T', public_key: toHex(evilDel.publicKey), type: 'delegate', name: 't', valid_until: '2099-01-01T00:00:00Z' })
    const bad = { ...keys, delegates: [{ ...keys.delegates[0], public_key: toHex(evilDel.publicKey), cert_payload: cert }] }   // cert signature no longer matches
    const { c } = await offlineDevice({ k: bad }); await c.refreshBundle('CAMP-A')
    const p = voucher('LL-7').p
    const v = { v: 1, p, s: toHex(nacl.sign.detached(canonicalBytes(p), evilDel.secretKey)), k: 'KEY-T' }
    expect((await c.redeem(JSON.stringify(v), who)).result.code).toBe('BAD_CERT')
  })
  it('rejects a second redemption of the same token on the same device', async () => {
    const { c } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    const raw = JSON.stringify(voucher('LL-8'))
    expect((await c.redeem(raw, who)).ok).toBe(true)
    const again = await c.redeem(raw, who)
    expect(again.ok).toBe(false); expect(again.result.code).toBe('ALREADY_REDEEMED')
    expect((await c.listEvents()).length).toBe(1)
  })
  it('honours revoked tokens/keys from the last sync, and says when there is no cache', async () => {
    const { c } = await offlineDevice({ revoked_tokens: ['LL-9'] }); await c.refreshBundle('CAMP-A')
    expect((await c.redeem(JSON.stringify(voucher('LL-9')), who)).result.code).toBe('TOKEN_REVOKED')
    const revKeys = { ...keys, revoked_keys: ['KEY-T'] }
    const d2 = await offlineDevice({ k: revKeys }); await d2.c.refreshBundle('CAMP-A')
    expect((await d2.c.redeem(JSON.stringify(voucher('LL-10')), who)).result.code).toBe('KEY_REVOKED')
    const d3 = await offlineDevice()
    expect((await d3.c.redeem(JSON.stringify(voucher('LL-11')), who)).result.code).toBe('NO_CACHE')
  })
  it('keeps a valid hash chain, and detects local tampering', async () => {
    const { c } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    for (const id of ['LL-21', 'LL-22', 'LL-23']) await c.redeem(JSON.stringify(voucher(id)), who)
    const rep = await c.localChainReport()
    expect(rep.ok).toBe(true); expect(rep.events).toBe(3)
    const evs = await c.listEvents()
    expect(evs[1].prev_hash).toBe(evs[0].hash); expect(evs[0].prev_hash).toBe(HASH_GENESIS)
    const dev = await c.ensureDevice()
    const tampered = evs.map((e) => (e.counter === 2 ? { ...e, camp_id: 'CAMP-Z' } : e))
    expect(verifyChain(tampered, dev.publicKey).ok).toBe(false)
    expect(verifyChain(evs.filter((e) => e.counter !== 2), dev.publicKey).ok).toBe(false)   // deleting an event is detected too
  })
  it('handover confirmation validates input and stores a PIN hash, never the PIN', async () => {
    const { c } = await offlineDevice(); await c.refreshBundle('CAMP-A')
    const r = await c.redeem(JSON.stringify(voucher('LL-31')), who)
    await expect(c.confirmHandover(r.event.event_id, { method: 'PIN', pin: '12' })).rejects.toThrow()
    const conf = await c.confirmHandover(r.event.event_id, { method: 'PIN', pin: '4821' })
    expect(JSON.stringify(conf)).not.toContain('4821'); expect(conf.pin_hash).toMatch(/^[0-9a-f]{64}$/)
    await expect(c.confirmHandover(r.event.event_id, { method: 'WITNESS', witnessName: ' ' })).rejects.toThrow()
  })
})

describe('Merkle proof parity with Python', () => {
  const leaf = '2e7d2c03a9507ae265ecf5b5356885a53393a2029d241394997265a1a25aefc6', root = '4dc1abc938a0141a3c7cd1fed88948c35c4452e7e8aff9b1503eb5100a2c77b3'
  const proof = [{"hash": "de22f76c222682c331f7dda7349654b6a9f4f710077025e9b29130023712780f", "side": "right"}, {"hash": "ad5ca6cddc0b27c6a83e332bf28011769236e6c6a1f786ebf7b5267b37a5bd22", "side": "left"}, {"hash": "ccfa4ba2b7ea0f00e2ab8e295f288befbfd9f316b854edaccb5bfdca87970fc6", "side": "right"}]
  it('verifies a Python-generated inclusion proof in the browser code', () => {
    expect(verifyMerkleProof(leaf, proof, root)).toBe(true)
    expect(verifyMerkleProof('18ac3e7343f016890c510e93f935261169d9e3f565436429830faf0934f4f8e4', proof, root)).toBe(false)
    expect(verifyMerkleProof(leaf, proof.slice(1), root)).toBe(false)
  })
})
