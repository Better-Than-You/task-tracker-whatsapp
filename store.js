import Database from 'better-sqlite3'
import { existsSync, mkdirSync, writeFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = resolve(__dirname, 'data')
const DB_FILE = resolve(DATA_DIR, 'task-tracker.db')
const MEDIA_DIR = resolve(DATA_DIR, 'media')

if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
if (!existsSync(MEDIA_DIR)) mkdirSync(MEDIA_DIR, { recursive: true })

const db = new Database(DB_FILE)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id      TEXT,
    name            TEXT    NOT NULL,
    description     TEXT    DEFAULT '',
    group_jid       TEXT    NOT NULL,
    group_name      TEXT    DEFAULT '',
    created_by_jid  TEXT    NOT NULL,
    created_by_name TEXT    DEFAULT '',
    assigned_to_jid TEXT,
    assigned_to_name TEXT,
    status          TEXT    DEFAULT 'pending' CHECK(status IN ('pending','done')),
    created_at      TEXT    NOT NULL,
    updated_at      TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS media (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id  INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    filename TEXT    NOT NULL,
    mimetype TEXT    DEFAULT '',
    filepath TEXT    NOT NULL
  );
`)

const stmts = {
  insertTask: db.prepare(`
    INSERT INTO tasks (message_id, name, description, group_jid, group_name,
                       created_by_jid, created_by_name, assigned_to_jid, assigned_to_name,
                       created_at, updated_at)
    VALUES (@message_id, @name, @description, @group_jid, @group_name,
            @created_by_jid, @created_by_name, @assigned_to_jid, @assigned_to_name,
            @created_at, @updated_at)
  `),
  getTaskById: db.prepare('SELECT * FROM tasks WHERE id = ?'),
  getTaskByMsgId: db.prepare('SELECT * FROM tasks WHERE message_id = ?'),
  updateStatus: db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?'),
  listGroupTasks: db.prepare('SELECT * FROM tasks WHERE group_jid = ? ORDER BY id DESC'),
  allTasks: db.prepare('SELECT * FROM tasks ORDER BY id DESC'),
  countTasks: db.prepare('SELECT COUNT(*) as c FROM tasks'),
  insertMedia: db.prepare('INSERT INTO media (task_id, filename, mimetype, filepath) VALUES (?, ?, ?, ?)'),
  getMedia: db.prepare('SELECT * FROM media WHERE task_id = ?'),
}

function now() { return new Date().toISOString() }

function rowToObj(r) {
  if (!r) return null
  const media = stmts.getMedia.all(r.id)
  return {
    id: r.id,
    messageId: r.message_id,
    name: r.name,
    description: r.description,
    groupJid: r.group_jid,
    groupName: r.group_name,
    createdBy: { jid: r.created_by_jid, name: r.created_by_name },
    assignedTo: r.assigned_to_jid ? { jid: r.assigned_to_jid, name: r.assigned_to_name } : null,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    media: media.map((m) => ({ filename: m.filename, mimetype: m.mimetype, filepath: m.filepath })),
  }
}

export default class TaskStore {
  addTask({ messageId, name, description, groupJid, groupName, createdBy, assignedTo, mediaFiles }) {
    const info = stmts.insertTask.run({
      message_id: messageId || null,
      name,
      description: description || '',
      group_jid: groupJid,
      group_name: groupName || '',
      created_by_jid: createdBy.jid,
      created_by_name: createdBy.name || '',
      assigned_to_jid: assignedTo?.jid || null,
      assigned_to_name: assignedTo?.name || null,
      created_at: now(),
      updated_at: now(),
    })

    const taskId = info.lastInsertRowid

    if (mediaFiles?.length) {
      const taskMediaDir = resolve(MEDIA_DIR, String(taskId))
      if (!existsSync(taskMediaDir)) mkdirSync(taskMediaDir, { recursive: true })
      for (const m of mediaFiles) {
        const fp = resolve(taskMediaDir, m.filename)
        stmts.insertMedia.run(taskId, m.filename, m.mimetype || '', fp)
        if (m.data) writeFileSync(fp, m.data)
      }
    }

    return this.getTask(taskId)
  }

  getTask(idOrMsgId) {
    const isId = typeof idOrMsgId === 'number' || /^\d+$/.test(String(idOrMsgId))
    const row = isId ? stmts.getTaskById.get(idOrMsgId) : stmts.getTaskByMsgId.get(idOrMsgId)
    return rowToObj(row)
  }

  addReceipt(messageId, _userJid, _timestamp) {
    return !!this.getTask(messageId)
  }

  hasTask(idOrMsgId) {
    return !!this.getTask(idOrMsgId)
  }

  count() {
    return stmts.countTasks.get().c
  }

  getAll() {
    return stmts.allTasks.all().map(rowToObj)
  }

  getGroupTasks(groupJid) {
    return stmts.listGroupTasks.all(groupJid).map(rowToObj)
  }

  updateStatus(taskId, status) {
    stmts.updateStatus.run(status, now(), taskId)
    return this.getTask(taskId)
  }
}
