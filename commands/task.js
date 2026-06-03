import { downloadMediaMessage } from '@whiskeysockets/baileys'

function displayName(jid, contactCache) {
  const c = contactCache.get(jid)
  return c?.name || c?.notify || jid.split('@')[0].slice(0, 12)
}

function getMessageText(msg) {
  if (!msg.message) return ''
  return (
    msg.message.conversation ||
    msg.message.extendedTextMessage?.text ||
    msg.message.imageMessage?.caption ||
    msg.message.videoMessage?.caption ||
    ''
  )
}

function getMediaInfo(msg) {
  const m = msg.message
  if (m?.imageMessage) return { type: 'image', mimetype: m.imageMessage.mimetype || 'image/jpeg', ext: 'jpg' }
  if (m?.videoMessage) return { type: 'video', mimetype: m.videoMessage.mimetype || 'video/mp4', ext: 'mp4' }
  if (m?.documentMessage) return { type: 'document', mimetype: m.documentMessage.mimetype || 'application/octet-stream', ext: 'bin' }
  if (m?.audioMessage) return { type: 'audio', mimetype: m.audioMessage.mimetype || 'audio/ogg', ext: 'ogg' }
  return null
}

export default {
  name: 'task',
  pattern: /^[#!]task\s+/i,
  description: 'Create a tracked task (#task description, @mentions, replies, media)',
  adminOnly: false,
  groupOnly: true,

  async execute(sock, ctx) {
    const { msg, chatId, sender, text, taskStore, log, contactCache, groupCache } = ctx

    const match = text.match(this.pattern)
    const raw = text.slice(match[0].length).trim()
    if (!raw) {
      await sock.sendMessage(chatId, { text: '❌ Usage: `#task <description>`' })
      return
    }

    // Extract name (first line / first 60 chars) and description
    const name = raw.length > 60 ? raw.slice(0, raw.lastIndexOf(' ', 60)) + '…' : raw
    const description = raw

    // ── Resolve assigned user ──────────────────────────────────────
    let assignedTo = null
    const ext = msg.message?.extendedTextMessage
    const contextInfo = ext?.contextInfo

    if (contextInfo?.mentionedJid?.length) {
      const jid = contextInfo.mentionedJid[0]
      assignedTo = { jid, name: displayName(jid, contactCache) }
    }
    if (!assignedTo && contextInfo?.participant) {
      const jid = contextInfo.participant
      assignedTo = { jid, name: displayName(jid, contactCache) }
    }

    // ── Download media ─────────────────────────────────────────────
    const mediaInfo = getMediaInfo(msg)
    const mediaFiles = []

    if (mediaInfo) {
      try {
        const buffer = await downloadMediaMessage(msg, 'buffer', {}, sock)
        const filename = `0.${mediaInfo.ext}`
        mediaFiles.push({ filename, mimetype: mediaInfo.mimetype, data: buffer })
        log(`\x1b[2mMedia saved: ${filename} (${(buffer.length / 1024).toFixed(1)} KB)\x1b[0m`)
      } catch (err) {
        log(`\x1b[31mMedia download failed: ${err.message}\x1b[0m`)
      }
    }

    // ── Resolve names ──────────────────────────────────────────────
    const g = groupCache.get(chatId)
    const groupName = g?.subject || chatId.split('@')[0]
    const creatorName = displayName(sender, contactCache)

    // ── Save task ──────────────────────────────────────────────────
    const task = taskStore.addTask({
      messageId: msg.key.id,
      name,
      description,
      groupJid: chatId,
      groupName,
      createdBy: { jid: sender, name: creatorName },
      assignedTo,
      mediaFiles,
    })

    let reply = `📋 *Task #${task.id}*\n`
    reply += `📝 ${name}\n`
    if (assignedTo) {
      reply += `👤 → *${assignedTo.name}*\n`
    }
    if (mediaFiles.length) {
      reply += `📎 ${mediaFiles.length} file(s)\n`
    }
    const label = assignedTo ? ` → ${assignedTo.name}` : ''
    log(`\x1b[32mTask #${task.id} "${task.name}"${label}\x1b[0m`)
    await sock.sendMessage(chatId, { text: reply.trim() })
  },
}
