export default {
  name: 'jid',
  pattern: /^[#!]jid$/i,
  description: 'Show your JID and current chat/group JID',
  adminOnly: false,

  async execute(sock, ctx) {
    const { chatId, sender, log } = ctx
    const isGroup = chatId.endsWith('@g.us')

    log(`\x1b[2m── JIDs ─────────────────────────────────────\x1b[0m`)
    log(`your JID:     \x1b[33m${sender}\x1b[0m`)
    log(`chat JID:     \x1b[33m${chatId}\x1b[0m`)

    let reply = `*Your JID:* \`${sender}\`\n`
    reply += `*Chat JID:* \`${chatId}\``

    await sock.sendMessage(chatId, { text: reply })
  },
}
