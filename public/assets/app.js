// Dashboard WA CS Bot (tanpa framework).
// Semua teks dari pelanggan dirender lewat textContent (aman dari XSS).
;(() => {
  const $ = (id) => document.getElementById(id)
  const el = (tag, cls, text) => {
    const e = document.createElement(tag)
    if (cls) e.className = cls
    if (text != null) e.textContent = text
    return e
  }

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'content-type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined
    })
    if (res.status === 401) {
      location.replace('/login')
      throw new Error('Belum login')
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    return data
  }

  let toastTimer
  function toast(msg) {
    const t = $('toast')
    t.textContent = msg
    t.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (t.hidden = true), 4000)
  }

  // ---------- navigasi ----------
  const PAGES = ['chat', 'koneksi', 'pengaturan']
  function route() {
    const page = (location.hash.match(/^#\/(\w+)/) || [])[1] || 'chat'
    const current = PAGES.includes(page) ? page : 'chat'
    for (const p of PAGES) $(`page-${p}`).hidden = p !== current
    document.querySelectorAll('.sidebar a').forEach((a) => a.classList.toggle('active', a.dataset.page === current))
    const chatMatch = location.hash.match(/^#\/chat\/(\d+)/)
    if (current === 'chat' && chatMatch) openChat(Number(chatMatch[1]))
  }
  window.addEventListener('hashchange', route)

  // ---------- format ----------
  const fmtTime = (ts) => {
    if (!ts) return ''
    const d = new Date(ts * 1000)
    const today = new Date()
    if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  }
  const contactName = (c) => c.name || (c.phone ? '+' + c.phone : c.lid || 'Tanpa nama')
  const SENDER_LABEL = { bot: '🤖 Bot', human_dashboard: '👤 Dashboard', human_phone: '📱 HP' }
  const TYPE_LABEL = {
    imageMessage: '[gambar]', videoMessage: '[video]', audioMessage: '[audio]', documentMessage: '[dokumen]',
    stickerMessage: '[stiker]', locationMessage: '[lokasi]', contactMessage: '[kontak]', liveLocationMessage: '[lokasi live]'
  }

  function contactBadges(c) {
    const wrap = el('div', 'badges')
    if (c.unread > 0) wrap.append(el('span', 'badge unread', String(c.unread)))
    if (c.status === 'human') wrap.append(el('span', 'badge human', 'human'))
    if (c.source === 'ad') wrap.append(el('span', 'badge ad', 'Dari Iklan'))
    return wrap
  }

  // ---------- daftar chat ----------
  const chats = new Map()
  let activeId = null

  async function loadChats() {
    const search = $('chat-search').value
    const list = await api('/api/chats?search=' + encodeURIComponent(search))
    chats.clear()
    for (const c of list) chats.set(c.id, c)
    renderChats()
  }

  function renderChats() {
    const ul = $('chat-items')
    ul.replaceChildren()
    const search = $('chat-search').value.trim().toLowerCase()
    const sorted = [...chats.values()]
      .filter((c) => !search || [c.name, c.phone, c.last_message].some((v) => (v || '').toLowerCase().includes(search)))
      .sort((a, b) => (b.last_message_at || b.first_seen_at) - (a.last_message_at || a.first_seen_at))
    if (!sorted.length) ul.append(el('li', 'muted', 'Belum ada chat.'))
    for (const c of sorted) {
      const li = el('li')
      if (c.id === activeId) li.classList.add('active')
      const top = el('div', 'top')
      top.append(el('span', 'name', contactName(c)), el('span', 'time', fmtTime(c.last_message_at)))
      li.append(top, el('div', 'preview', c.last_message || ''), contactBadges(c))
      li.addEventListener('click', () => (location.hash = `#/chat/${c.id}`))
      ul.append(li)
    }
  }

  let searchTimer
  $('chat-search').addEventListener('input', () => {
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => loadChats().catch((e) => toast(e.message)), 300)
  })

  // ---------- percakapan ----------
  let oldestId = null

  function renderMessage(m) {
    const div = el('div', `msg ${m.direction} ${m.sender}`)
    div.dataset.id = m.id
    if (m.text) div.append(document.createTextNode(m.text))
    else div.append(el('span', 'type', TYPE_LABEL[m.type] || `[${m.type || 'pesan'}]`))
    if (m.text && TYPE_LABEL[m.type]) div.prepend(el('span', 'type', TYPE_LABEL[m.type] + ' '))
    const parts = [fmtTime(m.ts)]
    if (m.direction === 'out') parts.unshift(SENDER_LABEL[m.sender] || m.sender)
    if (m.status === 'pending') parts.push('⏳')
    if (m.status === 'failed') parts.push('gagal terkirim')
    div.append(el('div', `meta ${m.status === 'failed' ? 'failed' : ''}`, parts.join(' · ')))
    return div
  }

  function renderHeader(c) {
    $('conv-name').textContent = contactName(c)
    $('conv-phone').textContent = [c.phone ? '+' + c.phone : null, c.lid].filter(Boolean).join(' · ')
    $('conv-badges').replaceChildren(contactBadges({ ...c, unread: 0 }))
  }

  async function openChat(id) {
    activeId = id
    document.querySelector('.chat-layout').classList.add('has-active')
    $('conv-empty').hidden = true
    $('conv-inner').hidden = false
    const box = $('messages')
    box.replaceChildren()
    try {
      const { contact, messages } = await api(`/api/chats/${id}`)
      if (activeId !== id) return
      chats.set(contact.id, { ...contact, unread: 0 })
      renderHeader(contact)
      oldestId = messages.length ? messages[0].id : null
      if (messages.length >= 50) box.append(loadMoreButton())
      for (const m of messages) box.append(renderMessage(m))
      box.scrollTop = box.scrollHeight
      renderChats()
      if (contact.unread > 0) api(`/api/chats/${id}/read`, { method: 'POST' }).catch(() => {})
      $('composer-text').focus()
    } catch (e) {
      toast(e.message)
    }
  }

  function loadMoreButton() {
    const b = el('button', 'btn load-more', 'Muat pesan sebelumnya')
    b.addEventListener('click', async () => {
      const id = activeId
      const { messages } = await api(`/api/chats/${id}?before=${oldestId}`)
      if (activeId !== id) return
      const box = $('messages')
      const prevHeight = box.scrollHeight
      b.remove()
      const frag = document.createDocumentFragment()
      if (messages.length >= 50) frag.append(loadMoreButton())
      for (const m of messages) frag.append(renderMessage(m))
      box.prepend(frag)
      if (messages.length) oldestId = messages[0].id
      box.scrollTop = box.scrollHeight - prevHeight
    })
    return b
  }

  // Tombol kembali untuk layar kecil.
  $('conv-name').addEventListener('click', () => {
    if (window.innerWidth <= 800) {
      activeId = null
      document.querySelector('.chat-layout').classList.remove('has-active')
      location.hash = '#/chat'
    }
  })

  $('composer').addEventListener('submit', async (e) => {
    e.preventDefault()
    const ta = $('composer-text')
    const text = ta.value.trim()
    if (!text || !activeId) return
    ta.disabled = true
    try {
      await api(`/api/chats/${activeId}/send`, { method: 'POST', body: { text } })
      ta.value = ''
    } catch (err) {
      toast('Gagal kirim: ' + err.message)
    } finally {
      ta.disabled = false
      ta.focus()
    }
  })
  $('composer-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      $('composer').requestSubmit()
    }
  })

  // ---------- koneksi WA ----------
  const WA_LABEL = { open: 'Terhubung', qr: 'Menunggu login', connecting: 'Menghubungkan…', closed: 'Terputus' }
  function renderWa(s) {
    $('wa-status').textContent = WA_LABEL[s.status] || s.status
    $('stat-wa').textContent = WA_LABEL[s.status] || s.status
    $('nav-wa-dot').className = `dot ${s.status}`
    $('wa-me').textContent = s.status === 'open' && s.me ? `(${s.me.id})` : ''
    $('wa-login').hidden = s.status !== 'qr'
    if (s.qrImage) $('wa-qr').src = s.qrImage
    $('pairing-code').textContent = s.pairingCode || ''
    const err = s.status === 'closed' && s.lastError ? `Kode terakhir: ${s.lastError.statusCode ?? '-'} ${s.lastError.message || ''}` : ''
    $('wa-error').textContent = err
    $('wa-error').hidden = !err
  }

  $('pairing-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    try {
      const { code } = await api('/api/wa/pairing', { method: 'POST', body: { phone: $('pairing-phone').value } })
      $('pairing-code').textContent = code
    } catch (err) {
      toast('Gagal minta kode: ' + err.message)
    }
  })
  $('btn-wa-restart').addEventListener('click', () => api('/api/wa/restart', { method: 'POST' }).then(() => toast('Sesi di-restart')).catch((e) => toast(e.message)))
  $('btn-wa-logout').addEventListener('click', () => {
    if (!confirm('Logout WhatsApp? Anda harus scan QR lagi untuk menghubungkan.')) return
    api('/api/wa/logout', { method: 'POST' }).then(() => toast('Logout berhasil, siapkan QR baru')).catch((e) => toast(e.message))
  })

  // ---------- pengaturan ----------
  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault()
    $('pw-error').hidden = true
    try {
      await api('/api/auth/password', { method: 'POST', body: { current: $('pw-current').value, next: $('pw-next').value } })
      alert('Password diganti. Silakan masuk lagi.')
      location.replace('/login')
    } catch (err) {
      $('pw-error').textContent = err.message
      $('pw-error').hidden = false
    }
  })
  $('btn-logout').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    location.replace('/login')
  })

  // ---------- statistik ----------
  let statsTimer
  async function loadStats() {
    try {
      const s = await api('/api/stats')
      $('stat-today').textContent = s.messagesToday
      $('stat-contacts').textContent = s.contacts
      $('stat-human').textContent = s.humanChats
    } catch {}
  }
  const refreshStatsSoon = () => {
    clearTimeout(statsTimer)
    statsTimer = setTimeout(loadStats, 1000)
  }

  // ---------- realtime ----------
  const socket = io({ withCredentials: true })
  socket.on('connect_error', (err) => {
    if (err.message === 'unauthorized') location.replace('/login')
  })
  socket.on('connect', () => loadChats().catch(() => {}))
  socket.on('wa:status', renderWa)
  socket.on('message:new', ({ contact, message }) => {
    if (contact) {
      if (contact.id === activeId && message.direction === 'in') {
        contact.unread = 0
        api(`/api/chats/${contact.id}/read`, { method: 'POST' }).catch(() => {})
      }
      chats.set(contact.id, contact)
      renderChats()
    }
    if (message.contact_id === activeId && !$('messages').querySelector(`[data-id="${message.id}"]`)) {
      const box = $('messages')
      const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80
      box.append(renderMessage(message))
      if (atBottom || message.direction === 'out') box.scrollTop = box.scrollHeight
    }
    refreshStatsSoon()
  })
  socket.on('message:update', ({ contactId, message }) => {
    if (contactId !== activeId) return
    const old = $('messages').querySelector(`[data-id="${message.id}"]`)
    if (old) old.replaceWith(renderMessage(message))
  })
  socket.on('contact:update', ({ contact }) => {
    if (!contact) return
    chats.set(contact.id, contact)
    renderChats()
  })

  route()
  loadStats()
  setInterval(loadStats, 60_000)
})()
