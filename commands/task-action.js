function canModify(task, sender) {
  const s = sender.split(':')[0].replace(/\.\d+$/, '')
  const c = task.createdBy.jid.split(':')[0].replace(/\.\d+$/, '')
  const a = task.assignedTo?.jid?.split(':')[0].replace(/\.\d+$/, '')
  return s === c || (a && s === a)
}

export default {
  name: 'task-action',
  pattern: /^[#!]task (done|pending)\b/i,
  description: 'Mark a task done or pending (!task done|pending <id>)',
  adminOnly: false,
  groupOnly: true,

  async execute(sock, ctx) {
    const { chatId, sender, text, taskStore, log } = ctx

    const m = text.match(this.pattern)
    if (!m) return
    const action = m[1].toLowerCase()
    const taskId = parseInt(text.slice(m[0].length).trim(), 10)

    if (!taskId || isNaN(taskId)) {
      await sock.sendMessage(chatId, { text: '❌ Usage: `!task done|pending <task_id>`' })
      return
    }

    const task = taskStore.getTask(taskId)
    if (!task) {
      await sock.sendMessage(chatId, { text: `❌ Task #${taskId} not found.` })
      return
    }

    if (!canModify(task, sender)) {
      await sock.sendMessage(chatId, { text: '❌ Only the task creator or assignee can modify this task.' })
      return
    }

    taskStore.updateStatus(taskId, action)
    const emoji = action === 'done' ? '✅' : '🔄'
    log(`\x1b[32mTask #${taskId} → ${action}\x1b[0m`)
    await sock.sendMessage(chatId, {
      text: `${emoji} Task #${taskId} marked as *${action}*.\n📝 ${task.name}`,
    })
  },
}
