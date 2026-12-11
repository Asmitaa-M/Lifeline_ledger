import { useEffect, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'
import { Alert } from './ui.jsx'

/** Camera QR scanner. Needs https:// or http://localhost (browser rule for camera access). */
export default function QRScanner({ onScan, active = true }) {
  const ref = useRef(null)
  const [err, setErr] = useState(null)
  const last = useRef({ text: '', at: 0 })

  useEffect(() => {
    if (!active) return
    if (!window.isSecureContext) { setErr('Camera needs HTTPS or localhost. Use the paste box below, or open the app over https.'); return }
    const id = 'qr-reader'
    const scanner = new Html5Qrcode(id)
    let started = false
    scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 240, height: 240 } },
      (text) => { const n = Date.now(); if (text === last.current.text && n - last.current.at < 2500) return; last.current = { text, at: n }; onScan(text) }, () => {})
      .then(() => { started = true }).catch((e) => setErr(`Camera unavailable: ${e?.message || e}. Use the paste box instead.`))
    return () => { if (started) scanner.stop().then(() => scanner.clear()).catch(() => {}) }
  }, [active]) // eslint-disable-line

  return (
    <div>
      {err ? <Alert type="warn">{err}</Alert> : <div id="qr-reader" ref={ref} className="rounded-xl overflow-hidden bg-black/5 min-h-[260px]" />}
    </div>
  )
}
