export default {
  name: 'tasks',
  pattern: /^[#!]tasks$/i,
  description: 'List all tasks in the current group',
  adminOnly: false,
  groupOnly: true,

  async execute(sock, ctx) {
    const { chatId, taskStore, log } = ctx

    const tasks = taskStore.getGroupTasks(chatId)
    if (!tasks.length) {
      await sock.sendMessage(chatId, { text: '📭 No tasks in this group.' })
      return
    }

    log(`\x1b[2m── Tasks (${tasks.length}) ─────────────────\x1b[0m`)
    let reply = `*📋 Tasks (${tasks.length})*\n\n`
    for (const t of tasks) {
      const statusEmoji = t.status === 'done' ? '✅' : '⏳'
      const assignee = t.assignedTo ? ` → ${t.assignedTo.name}` : ''
      reply += `${statusEmoji} #${t.id} *${t.name}*${assignee}\n\n`
      log(`${statusEmoji} #${t.id} "${t.name}"${assignee} [${t.status}]`)
    }

    await sock.sendMessage(chatId, { text: reply.trim() })
  },
}
