import { toggleCommand, getEnabledList, getOwners, getBotSettings, toggleBotSetting } from './index.js'

export default {
  name: 'settings',
  pattern: /^[#!]settings\b/i,
  description: 'Manage bot settings and toggle commands (owners only)',
  adminOnly: true,

  async execute(sock, ctx) {
    const { chatId, text, isOwner, logger } = ctx

    if (!isOwner) {
      await sock.sendMessage(chatId, {
        text: '❌ Only bot owners can use this command.',
      })
      return
    }

    const args = text.slice(text.match(this.pattern)[0].length).trim().split(/\s+/)
    const sub = args[0]?.toLowerCase()

    // ── !settings list ────────────────────────────────────────────
    if (!sub || sub === 'list') {
      const list = getEnabledList()
      const owners = getOwners()
      const bot = getBotSettings()

      let reply = `*⚙️ Settings*\n\n`
      reply += `*Bot:*\n`
      reply += `${bot.processOwnCommands ? '✅' : '❌'} \`processCommands\` – run commands from own messages\n`
      reply += `\n*Owners:*\n`
      for (const o of owners) reply += `• \`${o.split('@')[0]}\`\n`
      reply += `\n*Commands:*\n`
      for (const c of list) {
        const status = c.enabled ? '✅' : '❌'
        const adminTag = c.adminOnly ? ' 🔒' : ''
        const groupTag = c.groupOnly ? ' 👥' : ''
        reply += `${status} \`${c.name}\`${adminTag}${groupTag} – ${c.description}\n`
      }
      reply += `\n_Use: !settings enable|disable <name>_`

      await sock.sendMessage(chatId, { text: reply.trim() })
      return
    }

    // ── !settings processCommands ──────────────────────────────────
    if (sub === 'processcommands') {
      const bot = getBotSettings()
      const newVal = !bot.processOwnCommands
      toggleBotSetting('processOwnCommands', newVal)
      await sock.sendMessage(chatId, {
        text: `${newVal ? '✅' : '❌'} \`processCommands\` is now ${newVal ? 'enabled' : 'disabled'}.`,
      })
      return
    }

    // ── !settings enable|disable <name> ───────────────────────────
    if ((sub === 'enable' || sub === 'disable') && args[1]) {
      const name = args[1].toLowerCase()
      const enabled = sub === 'enable'

      const result = await toggleCommand(name, enabled)
      const cmd = result.commands.find((c) => c.name === name)

      if (!cmd) {
        await sock.sendMessage(chatId, {
          text: `❌ Unknown command: \`${name}\``,
        })
        return
      }

      await sock.sendMessage(chatId, {
        text:
          `${enabled ? '✅' : '❌'} Command \`${name}\` is now ` +
          `${enabled ? 'enabled' : 'disabled'}.`,
      })

      logger.info({ name, enabled }, 'Command toggled')
      return
    }

    // ── unknown subcommand ────────────────────────────────────────
    await sock.sendMessage(chatId, {
      text:
        `*Usage:*\n` +
        `• \`!settings list\` – show all settings\n` +
        `• \`!settings enable <name>\` – enable a command\n` +
        `• \`!settings disable <name>\` – disable a command\n` +
        `• \`!settings processCommands\` – toggle own-msg command processing`,
    })
  },
}
