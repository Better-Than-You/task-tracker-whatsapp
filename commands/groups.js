export default {
  name: 'groups',
  pattern: /^[#!]groups$/i,
  description: 'List all groups the bot is in with their JIDs',
  adminOnly: false,
  groupOnly: true,

  async execute(sock, ctx) {
    const { chatId, log } = ctx
    log('Fetching group list…')

    const allGroups = await sock.groupFetchAllParticipating()
    const entries = Object.entries(allGroups)

    if (entries.length === 0) {
      await sock.sendMessage(chatId, { text: 'The bot is not in any groups.' })
      return
    }

    let reply = `*📋 Groups (${entries.length})*\n\n`
    for (const [jid, meta] of entries) {
      reply += `• *${meta.subject || '(no name)'}*\n  \`${jid}\`\n\n`
    }

    await sock.sendMessage(chatId, { text: reply.trim() })
    log(`Group list sent (${entries.length} groups)`)
    ctx.logger.info({ count: entries.length }, 'Group list sent')
  },
}
