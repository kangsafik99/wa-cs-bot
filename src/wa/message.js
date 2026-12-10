// Fungsi murni untuk membaca pesan Baileys: filter, identitas kontak (LID/PN),
// isi teks, dan jenis pesan (masuk / keluar dari bot / keluar dari manusia).
// Sengaja tanpa efek samping supaya mudah dites.
import {
  getContentType,
  normalizeMessageContent,
  isJidGroup,
  isJidBroadcast,
  isJidStatusBroadcast,
  isJidNewsletter,
  isJidMetaAI,
  isLidUser,
  isPnUser,
  isHostedLidUser,
  isHostedPnUser,
  jidNormalizedUser,
  jidDecode
} from 'baileys'

/** JID yang tidak pernah diproses: grup, status/broadcast, newsletter, bot Meta AI. */
export function isIgnoredJid(jid) {
  if (!jid) return true
  return Boolean(
    isJidGroup(jid) ||
      isJidStatusBroadcast(jid) ||
      isJidBroadcast(jid) ||
      isJidNewsletter(jid) ||
      isJidMetaAI(jid)
  )
}

const isLid = (jid) => Boolean(isLidUser(jid) || isHostedLidUser(jid))
const isPn = (jid) => Boolean(isPnUser(jid) || isHostedPnUser(jid))

/**
 * Identitas kontak dari key pesan chat pribadi.
 * Baileys v7 bisa memberi `remoteJid` dalam bentuk LID atau PN, dan bentuk
 * lainnya (jika diketahui) di `remoteJidAlt`. ID kanonik = LID jika ada
 * (sesuai anjuran docs v7), jika tidak ada pakai PN.
 * `replyJid` = JID persis seperti yang diterima, dipakai untuk membalas.
 */
export function identityFromKey(key) {
  const raw = key?.remoteJid
  if (!raw) return null
  const jid = jidNormalizedUser(raw)
  const alt = key.remoteJidAlt ? jidNormalizedUser(key.remoteJidAlt) : null
  let lid = null
  let pn = null
  for (const j of [jid, alt]) {
    if (!j) continue
    if (!lid && isLid(j)) lid = j
    else if (!pn && isPn(j)) pn = j
  }
  return {
    id: lid || pn || jid,
    lid,
    pn,
    phone: pn ? jidDecode(pn)?.user || null : null,
    replyJid: jid
  }
}

/** Melengkapi identitas dengan pemetaan LID↔PN yang disimpan Baileys. */
export async function enrichIdentity(identity, lidMapping) {
  if (!identity || !lidMapping) return identity
  const out = { ...identity }
  try {
    if (!out.lid && out.pn) out.lid = (await lidMapping.getLIDForPN(out.pn)) || null
    if (!out.pn && out.lid) out.pn = (await lidMapping.getPNForLID(out.lid)) || null
  } catch {
    // Pemetaan tidak wajib ada; abaikan error.
  }
  if (out.lid) out.lid = jidNormalizedUser(out.lid)
  if (out.pn) {
    out.pn = jidNormalizedUser(out.pn)
    out.phone = jidDecode(out.pn)?.user || null
  }
  out.id = out.lid || out.pn || out.id
  return out
}

// Jenis konten yang bukan "pesan chat" (sinyal protokol, reaksi, dll.).
const NON_CHAT_TYPES = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'messageContextInfo',
  'reactionMessage',
  'pollUpdateMessage',
  'keepInChatMessage',
  'encReactionMessage',
  'encEventResponseMessage'
])

/** Ambil jenis konten dan teks (atau caption) dari pesan. */
export function extractContent(message) {
  const content = normalizeMessageContent(message)
  if (!content) return { type: null, text: '', isChat: false }
  const type = getContentType(content) || null
  const c = type ? content[type] : null
  let text = ''
  switch (type) {
    case 'conversation':
      text = content.conversation || ''
      break
    case 'extendedTextMessage':
      text = c?.text || ''
      break
    case 'imageMessage':
    case 'videoMessage':
    case 'documentMessage':
      text = c?.caption || ''
      break
    case 'buttonsResponseMessage':
      text = c?.selectedDisplayText || c?.selectedButtonId || ''
      break
    case 'listResponseMessage':
      text = c?.title || c?.singleSelectReply?.selectedRowId || ''
      break
    case 'templateButtonReplyMessage':
      text = c?.selectedDisplayText || c?.selectedId || ''
      break
    default:
      text = ''
  }
  return { type, text: String(text), isChat: Boolean(type) && !NON_CHAT_TYPES.has(type) }
}

/**
 * Arah pesan:
 * - `inbound`            : dari pelanggan
 * - `outbound_bot`       : dikirim agen/bot lewat aplikasi ini
 * - `outbound_dashboard` : diketik admin di dashboard, dikirim lewat aplikasi ini
 * - `outbound_human`     : `fromMe` yang tidak dikirim aplikasi ini, yaitu diketik CS di HP/WA lain
 * @param {(id: string) => string|null} getSentKind mengembalikan 'bot' | 'human_dashboard' | null
 */
export function classifyDirection(key, getSentKind) {
  if (!key?.fromMe) return 'inbound'
  const kind = getSentKind(key.id)
  if (kind === 'bot') return 'outbound_bot'
  if (kind === 'human_dashboard') return 'outbound_dashboard'
  return 'outbound_human'
}

/** Pengirim (kolom messages.sender) untuk setiap arah. */
export const SENDER_BY_DIRECTION = {
  inbound: 'customer',
  outbound_bot: 'bot',
  outbound_dashboard: 'human_dashboard',
  outbound_human: 'human_phone'
}

/** Timestamp pesan Baileys (number atau Long) → detik. */
export function messageTimestamp(msg) {
  const t = msg?.messageTimestamp
  if (t == null) return Math.floor(Date.now() / 1000)
  if (typeof t === 'object') return typeof t.toNumber === 'function' ? t.toNumber() : Number(t.low ?? t)
  return Number(t)
}

/** Ambil metadata konteks (termasuk calon metadata iklan) dari konten pesan. */
export function extractContextInfo(message) {
  const content = normalizeMessageContent(message)
  if (!content) return null
  const type = getContentType(content)
  return (type && content[type]?.contextInfo) || null
}
