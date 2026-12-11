// IndexedDB wrapper (idb). One store per concern. Everything the device needs offline lives here.
import { openDB } from 'idb'

export function createStore(dbName = 'lifeline-ledger') {
  const dbp = openDB(dbName, 1, {
    upgrade(db) {
      db.createObjectStore('meta')                                   // key/value: device, bundle, chain head, ...
      db.createObjectStore('vouchers', { keyPath: 'token_id' })      // cached signed vouchers for this camp
      db.createObjectStore('spent', { keyPath: 'token_id' })         // tokens known as redeemed (server list + local)
      const ev = db.createObjectStore('events', { keyPath: 'event_id' })
      ev.createIndex('by_counter', 'counter')
      db.createObjectStore('confirmations', { keyPath: 'event_id' })
    },
  })
  return {
    name: dbName,
    getMeta: async (k) => (await dbp).get('meta', k),
    setMeta: async (k, v) => (await dbp).put('meta', v, k),
    async replaceVouchers(list, spentIds) {
      const db = await dbp
      const tx = db.transaction(['vouchers', 'spent'], 'readwrite')
      await tx.objectStore('vouchers').clear()
      for (const v of list) await tx.objectStore('vouchers').put(v)
      const spent = tx.objectStore('spent')
      for (const s of await spent.getAll()) if (s.source === 'server') await spent.delete(s.token_id)   // keep LOCAL records
      for (const id of spentIds) { if (!(await spent.get(id))) await spent.put({ token_id: id, source: 'server' }) }
      await tx.done
    },
    getVoucher: async (id) => (await dbp).get('vouchers', id),
    listVouchers: async () => (await dbp).getAll('vouchers'),
    getSpent: async (id) => (await dbp).get('spent', id),
    listEvents: async () => (await dbp).getAllFromIndex('events', 'by_counter'),
    getEvent: async (id) => (await dbp).get('events', id),
    putEvent: async (ev) => (await dbp).put('events', ev),
    listConfirmations: async () => (await dbp).getAll('confirmations'),
    getConfirmation: async (id) => (await dbp).get('confirmations', id),
    putConfirmation: async (c) => (await dbp).put('confirmations', c),
    /**
     * Append one event to the local hash chain ATOMICALLY: read head -> build+sign -> write event, spent, head
     * in ONE transaction, so two quick scans can never fork the chain. `build(head)` must be synchronous.
     */
    async appendEvent(build) {
      const db = await dbp
      const tx = db.transaction(['meta', 'events', 'spent'], 'readwrite')
      const meta = tx.objectStore('meta')
      const chain = (await meta.get('chain')) || { counter: 0, head: '0'.repeat(64) }
      const ev = build(chain)
      const existing = await tx.objectStore('spent').get(ev.token_id)
      if (existing) { tx.abort(); const e = new Error('ALREADY_REDEEMED'); e.code = 'ALREADY_REDEEMED'; throw e }
      await tx.objectStore('events').put(ev)
      await tx.objectStore('spent').put({ token_id: ev.token_id, source: 'local', event_id: ev.event_id })
      await meta.put({ counter: ev.counter, head: ev.hash }, 'chain')
      await tx.done
      return ev
    },
    async wipe() {
      const db = await dbp
      for (const s of ['meta', 'vouchers', 'spent', 'events', 'confirmations']) await db.clear(s)
    },
  }
}
