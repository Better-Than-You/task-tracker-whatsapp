export default {
  name: 'ping',
  pattern: /^[#!]ping$/i,
  description: 'Simple connectivity check',
  adminOnly: false,

  async execute(sock, ctx) {
    const { chatId } = ctx
    await sock.sendMessage(chatId, { text: '🏓 Pong!' })
  },
}
