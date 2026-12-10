import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyDirection, extractContent, identityFromKey, enrichIdentity, isIgnoredJid, extractContextInfo } from '../src/wa/message.js'
import { decideReconnect } from '../src/wa/reconnect.js'
import { rememberBotId, isBotSentId } from '../src/wa/send.js'

test('isIgnoredJid: grup, status, broadcast, newsletter diabaikan; chat pribadi tidak', () => {
  assert.equal(isIgnoredJid('123456789-123345@g.us'), true)
  assert.equal(isIgnoredJid('status@broadcast'), true)
  assert.equal(isIgnoredJid('1234567890@broadcast'), true)
  assert.equal(isIgnoredJid('12345@newsletter'), true)
  assert.equal(isIgnoredJid('13135550002@bot'), true)
  assert.equal(isIgnoredJid(undefined), true)
  assert.equal(isIgnoredJid('6281234567890@s.whatsapp.net'), false)
  assert.equal(isIgnoredJid('123456789012345@lid'), false)
})

test('identityFromKey: remoteJid LID + remoteJidAlt PN → id kanonik LID', () => {
  const id = identityFromKey({ remoteJid: '123456789012345@lid', remoteJidAlt: '6281234567890@s.whatsapp.net' })
  assert.equal(id.id, '123456789012345@lid')
  assert.equal(id.lid, '123456789012345@lid')
  assert.equal(id.pn, '6281234567890@s.whatsapp.net')
  assert.equal(id.phone, '6281234567890')
  assert.equal(id.replyJid, '123456789012345@lid')
})

test('identityFromKey: hanya PN (dengan suffix device) → dinormalisasi', () => {
  const id = identityFromKey({ remoteJid: '6281234567890:2@s.whatsapp.net' })
  assert.equal(id.id, '6281234567890@s.whatsapp.net')
  assert.equal(id.lid, null)
  assert.equal(id.phone, '6281234567890')
})

test('enrichIdentity: melengkapi LID dari pemetaan dan id pindah ke LID', async () => {
  const lidMapping = {
    getLIDForPN: async (pn) => (pn === '6281234567890@s.whatsapp.net' ? '999@lid' : null),
    getPNForLID: async () => null
  }
  const id = await enrichIdentity(identityFromKey({ remoteJid: '6281234567890@s.whatsapp.net' }), lidMapping)
  assert.equal(id.id, '999@lid')
  assert.equal(id.pn, '6281234567890@s.whatsapp.net')
  assert.equal(id.replyJid, '6281234567890@s.whatsapp.net')
})

test('enrichIdentity: error pemetaan tidak membuat gagal', async () => {
  const lidMapping = { getLIDForPN: async () => { throw new Error('x') }, getPNForLID: async () => null }
  const id = await enrichIdentity(identityFromKey({ remoteJid: '628111@s.whatsapp.net' }), lidMapping)
  assert.equal(id.id, '628111@s.whatsapp.net')
})

test('classifyDirection: masuk / dari bot / dari manusia di HP', () => {
  rememberBotId('BOT123')
  const isBot = (id) => isBotSentId(id)
  assert.equal(classifyDirection({ fromMe: false, id: 'A' }, isBot), 'inbound')
  assert.equal(classifyDirection({ fromMe: true, id: 'BOT123' }, isBot), 'outbound_bot')
  assert.equal(classifyDirection({ fromMe: true, id: 'HP456' }, isBot), 'outbound_human')
})

test('extractContent: berbagai jenis pesan', () => {
  assert.deepEqual(extractContent({ conversation: 'ping' }), { type: 'conversation', text: 'ping', isChat: true })
  assert.equal(extractContent({ extendedTextMessage: { text: 'halo kak' } }).text, 'halo kak')
  assert.equal(extractContent({ imageMessage: { caption: 'ini barangnya' } }).text, 'ini barangnya')
  // pesan ephemeral dibungkus, harus tetap terbaca
  assert.equal(extractContent({ ephemeralMessage: { message: { conversation: 'rahasia' } } }).text, 'rahasia')
  assert.equal(extractContent({ protocolMessage: { type: 0 } }).isChat, false)
  assert.equal(extractContent({ reactionMessage: { text: '👍' } }).isChat, false)
  assert.equal(extractContent(null).isChat, false)
})

test('extractContextInfo: membaca contextInfo (calon metadata iklan)', () => {
  const ctx = extractContextInfo({ extendedTextMessage: { text: 'Halo', contextInfo: { externalAdReply: { sourceId: '1' } } } })
  assert.equal(ctx.externalAdReply.sourceId, '1')
  assert.equal(extractContextInfo({ conversation: 'x' }), null)
})

test('decideReconnect: sesuai tabel status code v7.2.0', () => {
  assert.deepEqual(decideReconnect(401), { action: 'relogin', reason: 'logout' })
  assert.equal(decideReconnect(440).action, 'stop')
  assert.equal(decideReconnect(403).action, 'stop')
  assert.equal(decideReconnect(411).action, 'stop')
  assert.deepEqual(decideReconnect(515), { action: 'reconnect', delayMs: 0 })
  assert.deepEqual(decideReconnect(408, 0), { action: 'reconnect', delayMs: 2000 })
  assert.deepEqual(decideReconnect(500, 2), { action: 'reconnect', delayMs: 8000 })
  assert.deepEqual(decideReconnect(undefined, 10), { action: 'reconnect', delayMs: 60000 })
})
