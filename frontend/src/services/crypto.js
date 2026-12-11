// Pure crypto helpers shared by the app and the tests. NO network, NO DOM, NO private keys of the authority.
// Rules must match backend/security.py exactly: canonical JSON = sorted keys, no spaces, ASCII only.
import nacl from 'tweetnacl'
import { sha256 } from '@noble/hashes/sha256'

export const HASH_GENESIS = '0'.repeat(64)
const enc = new TextEncoder()

export const toHex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('')
export const fromHex = (hex) => {
  if (typeof hex !== 'string' || hex.length % 2 || /[^0-9a-f]/i.test(hex)) throw new Error('bad hex')
  return Uint8Array.from(hex.match(/../g) || [], (h) => parseInt(h, 16))
}

/** Deterministic JSON (same bytes as Python json.dumps(sort_keys, separators=(',',':'), ensure_ascii=True)). */
export function canonical(value) {
  const walk = (v) => {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return v
    if (typeof v === 'number') {
      if (!Number.isInteger(v)) throw new Error('canonical JSON: only integers allowed')
      return v
    }
    if (Array.isArray(v)) return v.map(walk)
    if (typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, walk(v[k])]))
    throw new Error('canonical JSON: unsupported type')
  }
  // escape non-ASCII like Python does (\u00e9, lowercase hex)
  return JSON.stringify(walk(value)).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}
export const canonicalBytes = (v) => enc.encode(canonical(v))
export const sha256Hex = (bytesOrString) => toHex(sha256(typeof bytesOrString === 'string' ? enc.encode(bytesOrString) : bytesOrString))

export function verifyDetached(pubHex, msgBytes, sigHex) {
  try {
    return nacl.sign.detached.verify(msgBytes, fromHex(sigHex), fromHex(pubHex))
  } catch { return false }
}

export function newDeviceKeys() {
  const kp = nacl.sign.keyPair()
  return { publicKey: toHex(kp.publicKey), secretKey: toHex(kp.secretKey) }
}
export const randomId = (prefix) => `${prefix}-${toHex(nacl.randomBytes(8))}`

/** First 16 hex of SHA-256(pubkey), grouped - show it to humans to compare root keys out-of-band. */
export function fingerprint(pubHex) {
  const h = sha256Hex(fromHex(pubHex)).slice(0, 16).toUpperCase()
  return h.match(/.{4}/g).join('-')
}

// ------------------------------------------------------------------ voucher verification (works OFFLINE)
const ENV_FIELDS = ['token_id', 'household_id', 'package', 'quantity', 'assigned_camp', 'issued_at', 'valid_until', 'issuer', 'version']

export function parseEnvelope(raw) {
  let env = raw
  if (typeof raw === 'string') {
    try { env = JSON.parse(raw) } catch { return null }
  }
  if (!env || typeof env !== 'object' || typeof env.p !== 'object' || env.p === null) return null
  if (typeof env.s !== 'string' || !/^[0-9a-f]{128}$/.test(env.s) || typeof env.k !== 'string') return null
  if (!ENV_FIELDS.every((f) => f in env.p)) return null
  return env
}

/**
 * Verify a scanned voucher using ONLY cached material.
 * ctx = { keys:{root,delegates,revoked_keys}, revokedTokens:Set, campId, now:Date, isSpent:(id)=>null|{source,...} }
 * Returns { ok, code, message, payload, checks:[{name,pass}] } - checks lists every step so the UI can show it.
 */
export function verifyVoucher(raw, ctx) {
  const checks = []
  const step = (name, pass) => { checks.push({ name, pass }); return pass }
  const bad = (code, message, payload = null) => ({ ok: false, code, message, payload, checks })

  const env = parseEnvelope(raw)
  if (!step('QR content is a well-formed voucher', !!env)) return bad('MALFORMED', 'This QR code is not a Lifeline Ledger voucher.')
  const payload = env.p
  if (!step('Protocol version supported', payload.version === 1)) return bad('UNSUPPORTED_VERSION', 'Unsupported voucher version.', payload)

  const del = (ctx.keys?.delegates || []).find((d) => d.key_id === env.k)
  if (!step('Issuing key is known', !!del)) return bad('UNKNOWN_KEY', `Unknown issuing key ${env.k}. Synchronise while online to refresh keys.`, payload)
  const rootPub = ctx.keys.root.public_key
  const certOk = verifyDetached(rootPub, enc.encode(del.cert_payload), del.cert_signature)
  let certData = null
  try { certData = JSON.parse(del.cert_payload) } catch { /* handled below */ }
  const certMatches = certOk && certData && certData.public_key === del.public_key && certData.key_id === del.key_id
  if (!step('Key certificate signed by root authority', !!certMatches)) return bad('BAD_CERT', 'Issuing key is not certified by the root authority.', payload)
  const revoked = (ctx.keys.revoked_keys || []).includes(env.k) || del.status === 'revoked'
  if (!step('Issuing key not revoked (as of last sync)', !revoked)) return bad('KEY_REVOKED', 'The issuing key has been revoked.', payload)

  if (!step('Ed25519 signature matches payload', verifyDetached(del.public_key, canonicalBytes(payload), env.s)))
    return bad('BAD_SIGNATURE', 'Signature check FAILED. The QR was modified or forged.', payload)

  const now = ctx.now || new Date()
  if (!step('Voucher not expired', new Date(payload.valid_until) >= now)) return bad('EXPIRED', `Voucher expired on ${payload.valid_until}.`, payload)
  if (!step(`Voucher belongs to this camp (${ctx.campId})`, payload.assigned_camp === ctx.campId))
    return bad('WRONG_CAMP', `This voucher is for ${payload.assigned_camp}, not ${ctx.campId}.`, payload)
  if (!step('Voucher not revoked (as of last sync)', !ctx.revokedTokens?.has(payload.token_id))) return bad('TOKEN_REVOKED', 'This voucher was revoked by the authority.', payload)

  const spent = ctx.isSpent ? ctx.isSpent(payload.token_id) : null
  if (!step('Not already redeemed (local + last-sync records)', !spent))
    return { ...bad('ALREADY_REDEEMED', spent.source === 'local' ? 'Already redeemed on THIS device.' : 'Already redeemed elsewhere (known at last sync).', payload), spent }
  return { ok: true, code: 'OK', message: 'Voucher is authentic and unredeemed on this device.', payload, checks }
}

// ------------------------------------------------------------------ hash-chained, device-signed events
export const EVENT_BODY_FIELDS = ['event_id', 'token_id', 'device_id', 'volunteer_id', 'camp_id', 'ts', 'counter', 'prev_hash', 'verification']
export const eventBody = (ev) => ({ v: 1, ...Object.fromEntries(EVENT_BODY_FIELDS.map((k) => [k, ev[k]])) })
export const computeEventHash = (ev) => sha256Hex(canonicalBytes(eventBody(ev)))

export function signEvent(body, secretKeyHex) {
  const ev = { ...body }
  ev.hash = computeEventHash(ev)
  ev.signature = toHex(nacl.sign.detached(fromHex(ev.hash), fromHex(secretKeyHex)))
  return ev
}

/** Re-verify a list of this device's events: hashes, signatures, prev_hash links, counters 1..n. */
export function verifyChain(events, devicePubHex) {
  let prev = HASH_GENESIS, counter = 0
  for (const ev of [...events].sort((a, b) => a.counter - b.counter)) {
    counter += 1
    const ok = ev.counter === counter && ev.prev_hash === prev && computeEventHash(ev) === ev.hash &&
      verifyDetached(devicePubHex, fromHex(ev.hash), ev.signature)
    if (!ok) return { ok: false, checked: counter, brokenAt: ev.event_id }
    prev = ev.hash
  }
  return { ok: true, checked: counter, brokenAt: null }
}

// ------------------------------------------------------------------ misc
export const pinHash = (eventId, pin) => sha256Hex(`${eventId}:${pin}`)   // supporting evidence only; a 4-digit PIN is weak by design

/** Merkle inclusion proof check; mirrors backend/services/merkle.py (0x00 leaf / 0x01 node prefixes). */
export function verifyMerkleProof(leafHex, proof, rootHex) {
  const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; parts.forEach((p) => { out.set(p, o); o += p.length }); return out }
  let cur = sha256(cat(Uint8Array.of(0), fromHex(leafHex)))
  for (const step of proof) {
    const sib = fromHex(step.hash)
    cur = sha256(step.side === 'right' ? cat(Uint8Array.of(1), cur, sib) : cat(Uint8Array.of(1), sib, cur))
  }
  return toHex(cur) === rootHex
}
