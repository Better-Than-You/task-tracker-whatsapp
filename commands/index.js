import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CONFIG_DIR = resolve(__dirname, '..')
const CONFIG_FILE = resolve(CONFIG_DIR, 'config.json')

dotenv.config({ path: resolve(CONFIG_DIR, '.env') })

// ── Runtime config (enabled/disabled state, persisted to config.json) ──
function loadConfig() {
  try {
    if (existsSync(CONFIG_FILE)) {
      return JSON.parse(readFileSync(CONFIG_FILE, 'utf-8'))
    }
  } catch { /* ignore */ }
  return { commands: {} }
}

function saveConfig(config) {
  if (!existsSync(CONFIG_DIR)) mkdirSync(CONFIG_DIR, { recursive: true })
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2))
}

// ── Parse owner numbers from .env ──
function getOwnerNumbers() {
  const raw = process.env.OWNER_NUMBERS || ''
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((n) => (n.includes('@') ? n : n + '@s.whatsapp.net'))
}

// ── Resolve which commands are enabled ──
function getEnabledSet(cmdNames, overrides) {
  const envVal = (process.env.ENABLED_COMMANDS || 'all').toLowerCase().trim()
  if (envVal === 'all') return new Set(cmdNames)

  const overridden = new Set()
  for (const [name, enabled] of Object.entries(overrides)) {
    if (enabled === false) overridden.add(name)
  }

  const parsed = envVal
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

  const enabled = new Set()
  for (const name of cmdNames) {
    if (overridden.has(name)) continue
    if (parsed.includes(name)) enabled.add(name)
  }
  return enabled
}

// ── Command registry ──
let commands = []
let enabledCommands = new Set()
let commandMap = new Map() // pattern → handler

export function registerCommand(cmd) {
  commands.push(cmd)
}

export async function loadCommands() {
  commands = []

  // Dynamic import all command modules
  const cmdModules = ['groups', 'task-action', 'task', 'tasks', 'ping', 'settings', 'me']
  for (const name of cmdModules) {
    try {
      const mod = await import(`./${name}.js`)
      const cmd = mod.default
      if (cmd && cmd.name && cmd.pattern) {
        cmd.filename = name
        registerCommand(cmd)
      }
    } catch (err) {
      console.error(`Failed to load command "${name}":`, err.message)
    }
  }

  const cfg = loadConfig()
  const cmdNames = commands.map((c) => c.name)
  enabledCommands = getEnabledSet(cmdNames, cfg.commands)

  commandMap.clear()
  for (const cmd of commands) {
    if (enabledCommands.has(cmd.name)) {
      commandMap.set(cmd.pattern, cmd)
    }
  }

  return { commands, commandMap, enabledCommands }
}

export function isOwner(jid) {
  // Extract just the numeric prefix (before @) — works for both @s.whatsapp.net and @lid JIDs
  const num = jid.split(':')[0].replace(/\.\d+$/, '').split('@')[0]
  return getOwnerNumbers().some((o) => o.split('@')[0] === num)
}

export function toggleCommand(name, enabled) {
  const cfg = loadConfig()
  if (!cfg.commands) cfg.commands = {}
  cfg.commands[name] = enabled
  saveConfig(cfg)
  // Reload command map
  return loadCommands()
}

export function getOwners() {
  return getOwnerNumbers()
}

export function getEnabledList() {
  return commands.map((c) => ({
    name: c.name,
    description: c.description || '',
    enabled: enabledCommands.has(c.name),
    adminOnly: c.adminOnly || false,
    groupOnly: c.groupOnly || false,
  }))
}

// ── Bot-wide settings (stored in config.json under "settings") ──
export function getBotSettings() {
  const cfg = loadConfig()
  const s = cfg.settings || {}
  return {
    processOwnCommands: s.processOwnCommands !== false, // default true
  }
}

export function toggleBotSetting(key, value) {
  const cfg = loadConfig()
  if (!cfg.settings) cfg.settings = {}
  cfg.settings[key] = value
  saveConfig(cfg)
}
