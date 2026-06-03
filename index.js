import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  isJidGroup,
  Browsers,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import qrcode from 'qrcode-terminal'
import { mkdirSync, existsSync } from 'fs'
import dotenv from 'dotenv'
import TaskStore from './store.js'
import { loadCommands, isOwner, getBotSettings } from './commands/index.js'

dotenv.config()

//
// Logger – JSON file only.  All terminal output goes through plain
// console.log so there is never any duplication.
//
const logger = pino(
  { level: 'info' },
  pino.destination('./bot.log'),
)

// ── Timestamped terminal helper ──────────────────────────────────────
function log(line = '') {
  const ts = new Date().toLocaleTimeString('en-US', { hour12: false })
  console.log(`\x1b[2m[${ts}]\x1b[0m ${line}`)
}

const taskStore = new TaskStore()
const SESSION_DIR = 'auth_info'

// ---------------------------------------------------------------------------
// Lightweight in-memory cache for group metadata to avoid redundant API calls
// ---------------------------------------------------------------------------
class GroupCache {
  constructor() {
    this._cache = new Map()
  }

  /** Async getter – implements the cachedGroupMetadata signature */
  get(jid) {
    return Promise.resolve(this._cache.get(jid))
  }

  set(jid, meta) {
    this._cache.set(jid, meta)
  }

  del(jid) {
    this._cache.delete(jid)
  }
}

const groupCache = new GroupCache()

// ---------------------------------------------------------------------------
// Chat & contact caches – used to display messages nicely and skip archived
// ---------------------------------------------------------------------------
const chatCache = new Map()    // jid → { isArchived, name? }
const contactCache = new Map() // jid → { name?, notify? }

function getDisplayName(jid) {
  const c = contactCache.get(jid)
  return c?.name || c?.notify || jid.split('@')[0].slice(0, 12)
}

function getChatLabel(jid) {
  if (isJidGroup(jid)) {
    const g = groupCache.get(jid)
    return g?.subject || jid.split('@')[0].slice(0, 16)
  }
  return getDisplayName(jid)
}

// ---------------------------------------------------------------------------
// Simple message display with a clean separator line
// ---------------------------------------------------------------------------
function logMessage(msg, isMe) {
  const isGroup = isJidGroup(msg.key.remoteJid)
  const chatLabel = getChatLabel(msg.key.remoteJid)
  const sender = msg.key.participant || msg.key.remoteJid
  const senderName = isGroup ? getDisplayName(sender) : ''
  const text = getMessageText(msg) || ''
  const mediaIcon = getMessageTypeLabel(msg)

  const content = (mediaIcon ? mediaIcon + ' ' : '') + (text || '(media)')

  if (isMe) {
    log(`\x1b[32m✎ ${chatLabel}\x1b[0m \x1b[2m│\x1b[0m ${content}`)
  } else if (isGroup) {
    log(`\x1b[36m${chatLabel}\x1b[0m \x1b[33m← ${senderName}\x1b[0m \x1b[2m│\x1b[0m ${content}`)
  } else {
    log(`\x1b[36m${chatLabel}\x1b[0m \x1b[2m│\x1b[0m ${content}`)
  }
}

// ---------------------------------------------------------------------------
// Helper: extract plain text from a WAMessage
// ---------------------------------------------------------------------------
function getMessageText(msg) {
  if (!msg.message) return null
  return (
    msg.message.conversation ||
    msg.message.extendedTextMessage?.text ||
    msg.message.imageMessage?.caption ||
    msg.message.videoMessage?.caption ||
    null
  )
}

function getMessageTypeLabel(msg) {
  if (!msg.message) return ''
  const m = msg.message
  if (m.imageMessage) return '📷'
  if (m.videoMessage) return '🎥'
  if (m.audioMessage) return '🎵'
  if (m.stickerMessage) return '🏷️'
  if (m.documentMessage) return '📄'
  if (m.contactMessage) return '👤'
  if (m.locationMessage) return '📍'
  if (m.pollCreationMessage) return '📊'
  return ''
}

let currentSock = null

// ---------------------------------------------------------------------------
// Main bot entry point
// ---------------------------------------------------------------------------
async function startBot() {
  // Close previous socket to avoid duplicate listeners
  if (currentSock) {
    currentSock.ev.removeAllListeners()
    currentSock.ws?.close()
    currentSock.end?.()
    currentSock = null
  }

  if (!existsSync(SESSION_DIR)) {
    mkdirSync(SESSION_DIR, { recursive: true })
  }

  let state, saveCreds
  try {
    const auth = await useMultiFileAuthState(SESSION_DIR)
    state = auth.state
    saveCreds = auth.saveCreds
    if (state.creds?.registered) {
      log('Resuming existing WhatsApp session')
      logger.info('Resuming existing WhatsApp session')
    } else {
      log('No saved session – QR code will be shown')
      logger.info('No saved session – QR code will be shown')
    }
  } catch (authErr) {
    log('\x1b[31mAuth state init failed – retrying in 5s\x1b[0m')
    logger.error({ err: authErr }, 'Auth state init failed – retrying in 5s')
    setTimeout(() => startBot(), 5000)
    return
  }

  const sock = makeWASocket({
    auth: state,
    syncFullHistory: false,
    browser: Browsers.macOS('Chrome'),
    logger: pino({ level: 'silent' }),
    cachedGroupMetadata: (jid) => groupCache.get(jid),

    getMessage: async (key) => {
      const task = taskStore.getTask(key.id)
      if (task) {
        return { conversation: task.description }
      }
      return undefined
    },
  })

  currentSock = sock

  // ==================================================================
  // connection.update
  //
  // Emitted during every phase of the connection lifecycle:
  //   - { qr: '...' }  → scan this QR to authenticate
  //   - { connection: 'connecting' }
  //   - { connection: 'open' }
  //   - { connection: 'close', lastDisconnect: ... }
  // ==================================================================
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      log('📱 Scan the QR code below with WhatsApp > Linked Devices:\n')
      logger.info('QR code generated')
      qrcode.generate(qr, { small: true })
      return
    }

    if (connection === 'connecting') {
      log('⏳ Connecting to WhatsApp…')
      logger.info('Connecting')
    }

    if (connection === 'open') {
      log('✅ WhatsApp connection established')
      logger.info('Connected')
      const { commands, commandMap } = await loadCommands()
      log(`\x1b[2mCommands: ${commands.length} loaded, ${commandMap.size} enabled\x1b[0m`)
      logger.info({ count: commands.length, enabled: commandMap.size }, 'Commands loaded')
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut

      log('\x1b[31m❌ Connection closed\x1b[0m')
      logger.info({ statusCode, shouldReconnect }, 'Connection closed')

      if (shouldReconnect) {
        log('🔁 Reconnecting in 3 seconds…')
        logger.info('Reconnecting')
        setTimeout(() => startBot(), 3000)
      } else {
        log('🚪 Logged out – delete auth_info/ to re-pair')
        logger.info('Logged out')
        process.exit(0)
      }
    }
  })

  // ==================================================================
  // creds.update – persist auth credentials automatically
  // ==================================================================
  sock.ev.on('creds.update', saveCreds)

  // ==================================================================
  // groups.upsert / groups.update – cache group metadata
  // ==================================================================
  sock.ev.on('groups.upsert', (groups) => {
    for (const g of groups) {
      groupCache.set(g.id, g)
    }
  })

  sock.ev.on('groups.update', (updates) => {
    for (const u of updates) {
      if (u.id) groupCache.set(u.id, u)
    }
  })

  // ==================================================================
  // chats.upsert / chats.update – track archive status
  // ==================================================================
  sock.ev.on('chats.upsert', (chats) => {
    for (const c of chats) {
      chatCache.set(c.id, c)
    }
  })

  sock.ev.on('chats.update', (updates) => {
    for (const u of updates) {
      const existing = chatCache.get(u.id) || {}
      chatCache.set(u.id, { ...existing, ...u })
    }
  })

  // ==================================================================
  // contacts.upsert – cache contact names
  // ==================================================================
  sock.ev.on('contacts.upsert', (contacts) => {
    for (const c of contacts) {
      contactCache.set(c.id, c)
    }
  })

  // ==================================================================
  // messages.upsert – display messages, dispatch commands
  // ==================================================================
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      if (!msg.key) continue
      if (type !== 'notify') continue

      const chatId = msg.key.remoteJid
      const isMe = msg.key.fromMe
      const sender = msg.key.participant || chatId

      // ── Skip archived chats ────────────────────────────────────
      const chat = chatCache.get(chatId)
      if (chat?.isArchived) continue

      // ── Display every message ──────────────────────────────────
      logMessage(msg, isMe)

      // ── Optionally skip own messages ───────────────────────────
      if (isMe) {
        const { processOwnCommands } = getBotSettings()
        if (!processOwnCommands) continue
      }

      const text = getMessageText(msg) || ''
      if (!text) continue

      // ── Reload command map fresh each time (picks up toggles) ──
      const { commandMap } = await loadCommands()

      // ── Match against registered commands ──────────────────────
      for (const [pattern, cmd] of commandMap) {
        const match = text.match(pattern)
        if (!match) continue

        const ctx = {
          msg,
          chatId,
          sender,
          text,
          isOwner: isOwner(sender),
          logger,
          log,
          taskStore,
          groupCache,
          contactCache,
          chatCache,
          isJidGroup,
        }

        if (cmd.groupOnly && !isJidGroup(chatId)) {
          await sock.sendMessage(chatId, {
            text: `❌ *${cmd.name}* can only be used inside a group chat.`,
          })
          break
        }

        try {
          await cmd.execute(sock, ctx)
        } catch (err) {
          log(`\x1b[31mCommand "${cmd.name}" failed: ${err.message}\x1b[0m`)
          logger.warn({ err, command: cmd.name }, 'Command execution failed')
          await sock.sendMessage(chatId, {
            text: `❌ Command \`${cmd.name}\` failed: ${err.message}`,
          }).catch(() => {})
        }
        break // only first matching command
      }
    }
  })

  // ==================================================================
  // message-receipt.update – track who read task messages
  // ==================================================================
  //
  // WhatsApp emits this event whenever delivery / read / played receipts
  // arrive for outgoing OR incoming messages. Each array element contains:
  //
  //   { key: WAMessageKey, receipt: MessageUserReceipt }
  //
  // The receipt object may carry:
  //   - receiptTimestamp – when the message was delivered to this user
  //   - readTimestamp    – when the user opened & read the message
  //   - playedTimestamp  – when voice notes / videos were played
  //
  // In groups, `key.participant` identifies the sender of the ORIGINAL
  // message (not the reader). The reader JID lives in `receipt.userJid`.
  //
  // Reference: lib/Socket/messages-recv.js around line 1189
  // ==================================================================
  sock.ev.on('message-receipt.update', (receipts) => {
    for (const { key, receipt } of receipts) {
      // ── Guard: group-only ──────────────────────────────────────
      if (!isJidGroup(key.remoteJid)) continue

      const task = taskStore.getTask(key.id)
      if (!task) continue

      const userJid = receipt.userJid
      const timestamp =
        receipt.readTimestamp ||
        receipt.receiptTimestamp ||
        Date.now()

      if (userJid) {
        taskStore.addReceipt(key.id, userJid, Number(timestamp))
        logger.debug(
          { messageId: key.id, userJid, timestamp },
          'Read receipt recorded',
        )
      }
    }
  })

  return sock
}

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
startBot().catch((err) => {
  log(`\x1b[31mFatal error: ${err.message}\x1b[0m`)
  logger.error(err, 'Fatal error – exiting')
  process.exit(1)
})
