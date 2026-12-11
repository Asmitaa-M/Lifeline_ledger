import { useState } from 'react'
import { get, errMsg } from '../services/api.js'
import { verifyMerkleProof } from '../services/crypto.js'
import { Alert, Btn } from './ui.jsx'

/** Fetch a Merkle inclusion proof and verify it IN THE BROWSER (you do not have to trust the server's answer). */
export default function ProofChecker({ url }) {
  const [h, setH] = useState(''), [res, setRes] = useState(null), [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true); setRes(null)
    try {
      const p = await get(`${url}/${h.trim().toLowerCase()}`)
      setRes({ ok: verifyMerkleProof(p.leaf, p.proof, p.root), p })
    } catch (e) { setRes({ err: errMsg(e) }) } finally { setBusy(false) }
  }
  return (
    <div>
      <label className="lbl">Redemption event hash (64 hex characters – printed on receipts)</label>
      <div className="flex gap-2"><input className="inp font-mono text-xs" value={h} onChange={(e) => setH(e.target.value)} placeholder="e.g. 9f2c…" /><Btn onClick={run} loading={busy} disabled={h.trim().length !== 64}>Verify</Btn></div>
      {res?.err && <Alert type="err" className="mt-3">{res.err}</Alert>}
      {res?.p && <Alert type={res.ok ? 'ok' : 'err'} className="mt-3" title={res.ok ? `Verified: this record is committed in Merkle batch #${res.p.batch_no}` : 'Proof FAILED'}>
        <div className="font-mono text-[11px] break-all">root {res.p.root}</div><div className="text-xs mt-1">{res.p.proof.length} proof step(s) recomputed locally. {res.p.note}</div></Alert>}
    </div>
  )
}
