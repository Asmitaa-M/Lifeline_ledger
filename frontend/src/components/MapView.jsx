import { useEffect, useRef } from 'react'
import L from 'leaflet'

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))   // camp names are admin-entered: never inject raw HTML
const COLORS = { HIGH: '#dc2626', MEDIUM: '#f97316', LOW: '#0d9488' }

/** Camps + affected-area circles, colour-coded by allocation priority. Tiles need internet; markers still draw offline. */
export default function MapView({ camps = [], height = 340 }) {
  const el = useRef(null), map = useRef(null), layer = useRef(null)
  useEffect(() => {
    if (!map.current) {
      map.current = L.map(el.current, { scrollWheelZoom: false }).setView([13.03, 80.23], 11)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 18 }).addTo(map.current)
      layer.current = L.layerGroup().addTo(map.current)
    }
    layer.current.clearLayers()
    const pts = []
    camps.forEach((c) => {
      const col = COLORS[c.priority] || COLORS.LOW
      L.circle([c.lat, c.lng], { radius: Math.max(600, Math.sqrt(c.affected_people || 100) * 55), color: col, fillColor: col, fillOpacity: 0.15, weight: 1 }).addTo(layer.current)
      L.circleMarker([c.lat, c.lng], { radius: 9, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 })
        .bindPopup(`<b>${esc(c.name)}</b><br/>${esc(c.area)}<br/>Priority: <b>${esc(c.priority)}</b> (${esc(c.score)})<br/>~${esc(c.affected_people)} affected (simulated)`).addTo(layer.current)
      pts.push([c.lat, c.lng])
    })
    if (pts.length) map.current.fitBounds(pts, { padding: [50, 50], maxZoom: 13 })
    setTimeout(() => map.current && map.current.invalidateSize(), 200)
  }, [camps])
  useEffect(() => () => { map.current?.remove(); map.current = null }, [])
  return <div ref={el} style={{ height }} className="rounded-xl overflow-hidden border border-slate-200 z-0" />
}
