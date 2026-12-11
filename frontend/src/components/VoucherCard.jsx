import { useRef, useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { Download, Printer, Copy, Check } from 'lucide-react'
import { Btn, fmtTime } from './ui.jsx'

/** Printable voucher. The QR contains the signed envelope: {v, p:payload, s:signature, k:key id}. NO names, NO private keys. */
export default function VoucherCard({ envelope }) {
  const canvasWrap = useRef(null)
  const [copied, setCopied] = useState('')
  const p = envelope.p
  const text = JSON.stringify(envelope)
  const copy = async (what, val) => { try { await navigator.clipboard.writeText(val); setCopied(what); setTimeout(() => setCopied(''), 1500) } catch { window.prompt('Copy:', val) } }
  const download = () => {
    const c = canvasWrap.current.querySelector('canvas'), a = document.createElement('a')
    a.href = c.toDataURL('image/png'); a.download = `${p.token_id}.png`; a.click()
  }
  return (
    <div>
      <div className="print-area border-2 border-navy-900 rounded-2xl p-5 bg-white max-w-sm mx-auto">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2 mb-3"><b className="text-navy-900">LIFELINE LEDGER</b><span className="text-[10px] text-slate-500">RELIEF VOUCHER · DEMO</span></div>
        <div ref={canvasWrap} className="flex justify-center"><QRCodeCanvas value={text} size={260} level="M" includeMargin /></div>
        <dl className="text-xs grid grid-cols-2 gap-x-3 gap-y-1 mt-3">
          <dt className="text-slate-500">Voucher</dt><dd className="font-bold">{p.token_id}</dd>
          <dt className="text-slate-500">Household</dt><dd className="font-bold">{p.household_id}</dd>
          <dt className="text-slate-500">Entitlement</dt><dd>{p.quantity} × {p.package.replaceAll('_', ' ')}</dd>
          <dt className="text-slate-500">Camp</dt><dd>{p.assigned_camp}</dd>
          <dt className="text-slate-500">Valid until</dt><dd>{fmtTime(p.valid_until)}</dd>
          <dt className="text-slate-500">Signed by</dt><dd>{envelope.k}</dd>
        </dl>
        <p className="text-[10px] text-slate-400 mt-3">Valid only at the assigned camp. Do not photograph or share this code – a copy could be used by someone else.</p>
      </div>
      <div className="flex flex-wrap gap-2 justify-center mt-4 no-print">
        <Btn size="sm" variant="ghost" onClick={download}><Download size={14} />Download QR</Btn>
        <Btn size="sm" variant="ghost" onClick={() => window.print()}><Printer size={14} />Print voucher</Btn>
        <Btn size="sm" variant="ghost" onClick={() => copy('id', p.token_id)}>{copied === 'id' ? <Check size={14} /> : <Copy size={14} />}Copy ID</Btn>
        <Btn size="sm" variant="ghost" onClick={() => copy('env', text)} title="Demo: paste into the scanner on another device">{copied === 'env' ? <Check size={14} /> : <Copy size={14} />}Copy QR data</Btn>
      </div>
    </div>
  )
}
