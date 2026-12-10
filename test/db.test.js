import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { openDb, setDb } from '../src/db/index.js'
import { upsertContact, insertMessage, listMessages, listChats, findOutgoingSender, getContact, markRead, getSetting, setSetting } from '../src/db/repo.js'
import { getSentKind, rememberSentId } from '../src/wa/send.js'

beforeEach(() => setDb(openDb(':memory:')))

const pnOnly = { id: '6281@s.whatsapp.net', lid: null, pn: '6281@s.whatsapp.net', phone: '6281', replyJid: '6281@s.whatsapp.net' }
const lidOnly = { id: '99@lid', lid: '99@lid', pn: null, phone: null, replyJid: '99@lid' }
const both = { id: '99@lid', lid: '99@lid', pn: '6281@s.whatsapp.net', phone: '6281', replyJid: '99@lid' }

test('upsertContact: kontak baru lalu dikenali lagi', () => {
  const a = upsertContact(pnOnly, { name: 'Budi' })
  assert.equal(a.isNew, true)
  assert.equal(a.contact.name, 'Budi')
  const b = upsertContact(pnOnly, { name: null })
  assert.equal(b.isNew, false)
  assert.equal(b.contact.id, a.contact.id)
  assert.equal(b.contact.name, 'Budi') // nama tidak terhapus
})

test('upsertContact: PN dulu, lalu LID+PN → satu kontak, LID dilengkapi', () => {
  const a = upsertContact(pnOnly)
  const b = upsertContact(both)
  assert.equal(b.isNew, false)
  assert.equal(b.contact.id, a.contact.id)
  assert.equal(b.contact.lid, '99@lid')
  assert.equal(b.contact.reply_jid, '99@lid')
})

test('upsertContact: dua baris terpisah (PN & LID) digabung saat pemetaan diketahui', () => {
  const a = upsertContact(pnOnly).contact
  const b = upsertContact(lidOnly).contact
  assert.notEqual(a.id, b.id)
  insertMessage({ contactId: a.id, waId: 'M1', direction: 'in', sender: 'customer', text: 'halo', ts: 100 })
  insertMessage({ contactId: b.id, waId: 'M2', direction: 'in', sender: 'customer', text: 'kak', ts: 200 })
  const merged = upsertContact(both).contact
  assert.equal(merged.id, a.id)
  assert.equal(getContact(b.id), null)
  assert.deepEqual(listMessages(a.id).map((m) => m.wa_id), ['M1', 'M2'])
  assert.equal(merged.unread, 2)
})

test('insertMessage: duplikat (wa_id sama) diabaikan, preview & unread diperbarui', () => {
  const c = upsertContact(pnOnly).contact
  assert.ok(insertMessage({ contactId: c.id, waId: 'X', direction: 'in', sender: 'customer', text: 'ping', ts: 10 }))
  assert.equal(insertMessage({ contactId: c.id, waId: 'X', direction: 'in', sender: 'customer', text: 'ping', ts: 10 }), null)
  let row = getContact(c.id)
  assert.equal(row.unread, 1)
  assert.equal(row.last_message, 'ping')
  insertMessage({ contactId: c.id, waId: 'Y', direction: 'out', sender: 'bot', text: 'pong', ts: 11 })
  row = getContact(c.id)
  assert.equal(row.unread, 1)
  assert.equal(row.last_message, 'pong')
  markRead(c.id)
  assert.equal(getContact(c.id).unread, 0)
  // Balasan CS dari HP menandai chat sudah dibaca.
  insertMessage({ contactId: c.id, waId: 'Z', direction: 'in', sender: 'customer', text: 'kak?', ts: 12 })
  assert.equal(getContact(c.id).unread, 1)
  insertMessage({ contactId: c.id, waId: 'W', direction: 'out', sender: 'human_phone', text: 'pong', ts: 13 })
  assert.equal(getContact(c.id).unread, 0)
  assert.equal(listChats({ search: 'pong' }).length, 1)
  assert.equal(listChats({ search: 'tidakada' }).length, 0)
})

test('getSentKind: dari memori, lalu dari DB setelah "restart"', () => {
  const c = upsertContact(pnOnly).contact
  rememberSentId('MEM1', 'human_dashboard')
  assert.equal(getSentKind('MEM1'), 'human_dashboard')
  insertMessage({ contactId: c.id, waId: 'DB1', direction: 'out', sender: 'bot', text: 'x' })
  insertMessage({ contactId: c.id, waId: 'HP1', direction: 'out', sender: 'human_phone', text: 'y' })
  assert.equal(findOutgoingSender('DB1'), 'bot')
  assert.equal(getSentKind('DB1'), 'bot')
  assert.equal(getSentKind('HP1'), null) // diketik di HP, bukan dari aplikasi
  assert.equal(getSentKind('TIDAKADA'), null)
})

test('settings: simpan dan baca JSON', () => {
  assert.equal(getSetting('x', 'def'), 'def')
  setSetting('x', { a: 1 })
  assert.deepEqual(getSetting('x'), { a: 1 })
})

test('waktu tunggu: dihitung dari pesan pelanggan pertama yang belum dibalas', async () => {
  const { getQueueCounts } = await import('../src/db/repo.js')
  const c = upsertContact(pnOnly).contact
  insertMessage({ contactId: c.id, waId: 'A', direction: 'in', sender: 'customer', text: 'halo', ts: 100 })
  insertMessage({ contactId: c.id, waId: 'B', direction: 'in', sender: 'customer', text: 'kak?', ts: 160 })
  let k = getContact(c.id)
  assert.equal(k.last_direction, 'in')
  assert.equal(k.waiting_since, 100)
  assert.equal(getQueueCounts().perlu_dibalas, 1)

  insertMessage({ contactId: c.id, waId: 'C', direction: 'out', sender: 'human_phone', text: 'iya kak', ts: 200 })
  k = getContact(c.id)
  assert.equal(k.last_direction, 'out')
  assert.equal(k.waiting_since, null)
  assert.equal(getQueueCounts().perlu_dibalas, 0)
  assert.equal(getQueueCounts().selesai, 1)

  // Pesan lama (mis. history sync) tidak mengubah status terakhir.
  insertMessage({ contactId: c.id, waId: 'OLD', direction: 'in', sender: 'customer', text: 'lama', ts: 50 })
  k = getContact(c.id)
  assert.equal(k.last_direction, 'out')
  assert.equal(k.last_message, 'iya kak')
  assert.equal(k.waiting_since, null)
})

test('listChats: filter antrian dan urutan terlama', async () => {
  const { setContactStatus } = await import('../src/db/repo.js')
  const a = upsertContact(pnOnly).contact
  const b = upsertContact(lidOnly).contact
  insertMessage({ contactId: a.id, waId: 'A', direction: 'in', sender: 'customer', text: 'a', ts: 300 })
  insertMessage({ contactId: b.id, waId: 'B', direction: 'in', sender: 'customer', text: 'b', ts: 100 })
  assert.deepEqual(listChats({ queue: 'perlu_dibalas', sort: 'terlama' }).map((c) => c.id), [b.id, a.id])
  assert.deepEqual(listChats({ queue: 'perlu_dibalas' }).map((c) => c.id), [a.id, b.id])
  setContactStatus(b.id, 'human')
  assert.deepEqual(listChats({ queue: 'human' }).map((c) => c.id), [b.id])
  assert.deepEqual(listChats({ queue: 'agent' }).map((c) => c.id), [a.id])
  assert.throws(() => setContactStatus(a.id, 'robot'))
})
