# WhatsApp Task Tracker Bot

Track tasks inside WhatsApp groups using [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys) v7.

## Features

- **Task capture** – messages starting with `#task` or `!task` are recorded automatically.
- **Read-receipt monitoring** – tracks which group members have read each task message.
- **Persistent auth** – QR scan once; credentials survive restarts (stored in `auth_info/`).
- **Group-only** – direct messages are ignored.
- **In-memory group cache** – avoids redundant API calls for group metadata.

## How it works

1. Add the bot's phone number to any WhatsApp group.
2. Group members send `#task Buy milk` or `!task Fix login bug`.
3. The bot replies with a confirmation and stores the task keyed by the WhatsApp message ID.
4. As group members read the task message, WhatsApp sends read receipts. The bot intercepts the `message-receipt.update` event and records which user JID viewed the message and when.

## Prerequisites

- [Node.js](https://nodejs.org/) **v18+** (developed against v22+).
- A phone number that can be used for WhatsApp Web (the number *must* be able to scan QR codes).

## Quick start

```bash
# 1. Clone / enter the project
cd task-tracker-whatsapp

# 2. Install dependencies
npm install

# 3. Launch the bot
npm start
```

On first launch, a QR code is printed to the terminal. Open **WhatsApp > Linked Devices > Link a Device** on your phone and scan the code.

The session is saved inside `auth_info/` – subsequent starts will reconnect without scanning again.

## Usage in groups

| Command | Example | Description |
|---------|---------|-------------|
| `#task <description>` | `#task Buy groceries` | Creates a task |
| `!task <description>` | `!task Refactor auth module` | Same as above |

The bot replies with a confirmation containing the task ID (shortened from the WhatsApp message ID).

## Data storage

```
data/
  tasks.json          – task descriptions + read-receipt records
auth_info/            – WhatsApp session credentials (auto-generated)
bot.log               – structured log file (pino)
```

### Task data shape

```json
{
  "<wa_message_id>": {
    "messageId": "3EB0C…",
    "groupId": "12345-6789@g.us",
    "author": "441234567890@s.whatsapp.net",
    "description": "Buy groceries",
    "createdAt": 1719000000000,
    "readBy": {
      "441234567890@s.whatsapp.net": 1719000001000,
      "449876543210@s.whatsapp.net": 1719000002000
    }
  }
}
```

## How read receipts work

Baileys emits `message-receipt.update` when it receives delivery/read receipts from WhatsApp servers. The event payload is an array of:

```ts
{
  key: { remoteJid: string, fromMe: boolean, id: string, participant?: string },
  receipt: { userJid?: string, receiptTimestamp?: number, readTimestamp?: number }
}
```

- `key.id` is the original WhatsApp message ID (used here as the task ID).
- `receipt.userJid` is the JID of the group member who read the message.
- `receipt.readTimestamp` is the Unix timestamp of when they read it.
- The bot stores the **earliest** read timestamp per user (if a receipt arrives twice, the earlier one is kept).

## Project structure

```
├── index.js        Entry point – socket init, event handlers, reconnect loop
├── store.js        Task persistence layer (JSON file)
├── package.json
├── README.md
├── auth_info/      Created at runtime after QR scan
└── data/
    └── tasks.json  Created at runtime
```

## Logs

Logs are written to `bot.log` with `pino`. Watch them in real-time:

```bash
tail -f bot.log | pino-pretty
```

## Removing the session

Delete the `auth_info/` directory and restart to re-pair:

```bash
rm -rf auth_info/ && npm start
```
