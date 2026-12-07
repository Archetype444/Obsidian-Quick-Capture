// SPDX-License-Identifier: MIT
'use strict'

const fs = require('node:fs')
const fsp = fs.promises
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { execFile } = require('node:child_process')
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads')
const readline = require('node:readline')

const DEFAULTS = {
  vaultPath: '', configFolder: '.obsidian', dailyRoot: '333/daily life',
  dailyFolder: 'MMMM YYYY', dailyName: 'DD-MM-YYYY-dddd',
  taskPreview: 'true', searchLimit: '40', notifySuccess: 'false',
  taskBackend: 'markdown', defaultProject: 't', taskNotesTokenEnv: 'OQC_TASKNOTES_TOKEN',
  taskNotesTokenFile: '', logTimeFormat: 'HH:mm', logHeading: '6', logIndent: 'tab',
  paragraphGap: '1', appendMode: 'continue', newNoteTemplate: '', createDaily: 'true'
}
const ICON = { ImageType: 'emoji', ImageData: '📝' }
const ACTION_ICONS = {"execute": {"ImageType": "svg", "ImageData": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"var(--wox-theme-icon-color)\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M13 2 4.5 13.5h5.5L9 22l10-13h-6z\"/></svg>"}, "open": {"ImageType": "svg", "ImageData": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"var(--wox-theme-icon-color)\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 5h5v5M19 5l-9 9\"/><path d=\"M13 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7\"/></svg>"}, "copy": {"ImageType": "svg", "ImageData": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"var(--wox-theme-icon-color)\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"8\" y=\"8\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2\"/></svg>"}} // Build inserts Wox's theme-aware action SVGs here.
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const singleLine = text => String(text).replace(/\s+/g, ' ').trim()
const writeQueues = new Map()

function requireText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Type something to capture first.')
  return text
}

// Use the user's local calendar, including when UTC is already on another day.
function dateFormat(date, format) {
  const tokens = {
    YYYY: String(date.getFullYear()), MMMM: date.toLocaleString('en-GB', { month: 'long' }),
    MM: String(date.getMonth() + 1).padStart(2, '0'), DD: String(date.getDate()).padStart(2, '0'),
    dddd: date.toLocaleString('en-GB', { weekday: 'long' }),
    HH: String(date.getHours()).padStart(2, '0'), mm: String(date.getMinutes()).padStart(2, '0')
  }
  return format.replace(/\[([^\]]*)\]|YYYY|MMMM|dddd|MM|DD|HH|mm/g, (m, literal) => literal ?? tokens[m])
}

function within(root, file) {
  const relative = path.relative(root, file)
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

function joinInside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || /^[a-z]:/i.test(relative)) {
    throw new Error('Use a path relative to the vault for note folders and filenames.')
  }
  const parts = relative.replace(/\\/g, '/').split('/')
  if (parts.some(p => p === '..' || /[:*?"<>|\x00-\x1f]/.test(p))) throw new Error('Invalid vault-relative path.')
  const file = path.resolve(root, ...parts)
  if (!within(root, file) || file === root) throw new Error('The note path must stay inside the selected vault.')
  return file
}

async function vaultRoot(value) {
  const raw = String(value || '').trim().replace(/^"(.*)"$/, '$1')
  if (!path.isAbsolute(raw)) throw new Error('Set Vault folder to its full Windows path in the plugin settings.')
  let resolved
  try { resolved = await fsp.realpath(raw) } catch { throw new Error('The selected vault folder could not be found.') }
  if (!(await fsp.stat(resolved)).isDirectory()) throw new Error('Vault folder must be a directory.')
  return resolved
}

function dailyRelative(settings, date) {
  return [settings.dailyRoot, dateFormat(date, settings.dailyFolder), dateFormat(date, settings.dailyName) + '.md']
    .filter(Boolean).join('/').replace(/\\/g, '/')
}

// Validate existing ancestors, including Windows junctions, before creating a note.
async function prepareNote(root, relative) {
  const file = joinInside(root, relative)
  const pieces = path.relative(root, file).split(path.sep)
  let current = root
  for (let i = 0; i < pieces.length; i++) {
    current = path.join(current, pieces[i])
    try {
      if ((await fsp.lstat(current)).isSymbolicLink()) throw new Error('Capture does not follow symlinks or junctions.')
      const actual = await fsp.realpath(current)
      if (!within(root, actual)) throw new Error('A note path points outside the selected vault.')
      const stat = await fsp.stat(actual)
      if (i < pieces.length - 1 && !stat.isDirectory()) throw new Error('A daily-note folder is a file.')
      if (i === pieces.length - 1 && !stat.isFile()) throw new Error('The daily-note path is not a regular file.')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      if (i < pieces.length - 1) await fsp.mkdir(current).catch(e => { if (e.code !== 'EEXIST') throw e })
    }
  }
  return file
}

// Parse note-controlled Markdown delimiters without dynamic or suffix-backtracking regexes.
function closesFence(line, fence) {
  let i = 0
  while (line[i] === ' ' || line[i] === '\t') i++
  const start = i
  while (line[i] === fence[0]) i++
  return i - start >= fence.length && !line.slice(i).trim()
}

function horizontalRule(line) {
  let marker = '', count = 0
  for (const char of line) {
    if (char === ' ' || char === '\t') continue
    if (!marker) { if (!'-*_'.includes(char)) return false; marker = char }
    if (char !== marker) return false
    count++
  }
  return count >= 3
}

function trailingLineBreaks(text) {
  let i = text.length, start = i
  while (i > 0) {
    while (text[i - 1] === ' ' || text[i - 1] === '\t') i--
    if (text[i - 1] !== '\n') break
    i--
    if (text[i - 1] === '\r') i--
    start = i
  }
  return text.slice(start)
}

// Follow the final Markdown list, respecting indentation, paragraphs, frontmatter
// and fenced code. Captures never rewrite the existing note to continue a list.
function appendListContext(existing) {
  const lines = existing.replace(/^\uFEFF/, '').split(/\r?\n/)
  const indentation = value => value.replace(/\t/g, '    ').length
  let stack = []
  let blank = false
  let frontmatter = lines[0] === '---'
  let fence = null
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    if (frontmatter) {
      if (index > 0 && /^(---|\.\.\.)\s*$/.test(line)) frontmatter = false
      continue
    }
    if (fence) {
      if (closesFence(line, fence)) fence = null
      stack = []
      continue
    }
    const openingFence = line.match(/^[ \t]*(`{3,}|~{3,})/)
    if (openingFence) { fence = openingFence[1]; stack = []; continue }
    if (!line.trim()) { blank = true; continue }
    if (horizontalRule(line) || /^ {0,3}#{1,6}\s/.test(line)) {
      stack = []; blank = false; continue
    }
    const item = line.match(/^([ \t]*)([-*+]|\d+[.)])(?:[ \t]+(.*)|$)/)
    if (item) {
      const [, indent, marker, body = ''] = item
      const columns = indentation(indent)
      while (stack.length && stack.at(-1).columns >= columns) stack.pop()
      stack.push({ indent, marker, columns, checkbox: /^\[[^\]]\](?:\s|$)/.test(body), timestamp: /^###### \d{2}:\d{2}\s*$/.test(body) })
    } else if (stack.length) {
      const columns = indentation(line.match(/^[ \t]*/)[0])
      const parent = stack.findLastIndex(item => columns >= item.columns + item.marker.length + 1)
      if (parent >= 0) stack = stack.slice(0, parent + 1)
      else if (blank || /^ {0,3}>/.test(line)) stack = []
      // With no blank line, unindented prose can be a Markdown lazy continuation.
    }
    blank = false
  }
  const active = stack.at(-1)
  if (!active) return null
  if (active.timestamp) return { indent: active.indent + '\t', marker: '-', checkbox: false }
  const marker = /^\d/.test(active.marker) ? String(Number.parseInt(active.marker, 10) + 1) + active.marker.slice(-1) : active.marker
  return { indent: active.indent, marker, checkbox: active.checkbox }
}

// Append a single block instead of rewriting the note. Serialize our own captures.
async function appendCapture(root, relative, text, mode, date = new Date(), settings = DEFAULTS) {
  requireText(text)
  const file = joinInside(root, relative)
  const previous = writeQueues.get(file) || Promise.resolve()
  const operation = previous.catch(() => {}).then(async () => {
    if (settings.createDaily === 'false') {
      try { await fsp.access(file) } catch { throw new Error('Today’s note does not exist. Enable automatic daily-note creation in settings.') }
    }
    await prepareNote(root, relative)
    const handle = await fsp.open(file, fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0), 0o600)
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.nlink > 1) throw new Error('Capture requires a regular note without hard links.')
      const head = Buffer.alloc(Math.min(stat.size, 3))
      await handle.read(head, 0, head.length, 0)
      if (head[0] === 0xff || head[0] === 0xfe) throw new Error('This note is UTF-16. Convert it to UTF-8 before capturing.')
      let existing = await handle.readFile('utf8')
      if (!existing && settings.newNoteTemplate) {
        const template = String(settings.newNoteTemplate).replace(/\{date\}/g, dateFormat(date, settings.dailyName)).replace(/\\n/g, '\n')
        await handle.writeFile(template + '\n\n', 'utf8')
        existing = template + '\n\n'
      }
      const newline = existing.includes('\r\n') ? '\r\n' : '\n'
      const content = text.trim().replace(/\r\n?/g, '\n')
      const list = mode === 'a' && settings.appendMode !== 'paragraph' ? appendListContext(existing) : null
      const prefix = list ? list.indent + list.marker + ' ' + (list.checkbox ? '[ ] ' : '') : ''
      const continuation = list ? list.indent + ' '.repeat(list.marker.length + 1) : ''
      const indent = settings.logIndent === 'spaces' ? '    ' : '\t'
      const level = Math.min(6, Math.max(1, Number(settings.logHeading) || 6))
      const block = mode === 'l'
        ? '- ' + '#'.repeat(level) + ' ' + dateFormat(date, settings.logTimeFormat || 'HH:mm') + '\n' + indent + '- ' + content.replace(/\n/g, '\n' + indent + '  ')
        : mode === 'task' ? '- [ ] ' + content.replace(/\n/g, '\n      ')
        : prefix + content.replace(/\n/g, '\n' + continuation)
      const trailing = trailingLineBreaks(existing)
      const count = (trailing.match(/\n/g) || []).length
      const hasContent = existing.replace(/^\uFEFF/, '').trim().length > 0
      const targetBreaks = list || mode === 'task' ? 1 : 1 + Math.min(5, Math.max(0, Number(settings.paragraphGap) || 0))
      const minimumGap = hasContent ? Math.max(0, targetBreaks - count) : 0
      const unfinishedWhitespace = /[\t ]$/.test(existing)
      const gap = newline.repeat(Math.max(minimumGap, unfinishedWhitespace ? 1 : 0))
      await handle.writeFile(gap + block.replace(/\n/g, newline) + newline, 'utf8')
      await handle.sync()
    } finally { await handle.close() }
    return file
  })
  writeQueues.set(file, operation)
  try { return await operation } finally { if (writeQueues.get(file) === operation) writeQueues.delete(file) }
}

async function readTaskNotesToken(settings) {
  const name = String(settings.taskNotesTokenEnv || '').trim()
  if (name && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error('Use a valid environment variable name for the TaskNotes token.')
  let token = name ? process.env[name] || '' : ''
  if (!token && settings.taskNotesTokenFile) {
    try {
      const file = String(settings.taskNotesTokenFile).trim().replace(/^"(.*)"$/, '$1')
      if (!path.isAbsolute(file)) throw new Error('absolute path required')
      const stat = await fsp.lstat(file)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192) throw new Error('invalid token file')
      token = await fsp.readFile(file, 'utf8')
    } catch { throw new Error('Cannot read the private TaskNotes token file. Check its path and permissions.') }
  }
  token = String(token).trim().replace(/^Bearer[ \t]+/i, '')
  if (/[\r\n]/.test(token)) throw new Error('TaskNotes token must be one line.')
  return token
}

class TaskNotesError extends Error {
  constructor(message, uncertain = false) { super(message); this.uncertain = uncertain }
}

class TaskNotesClient {
  constructor(root, configFolder, fetcher = fetch, apiToken = '') {
    this.root = root
    this.configFolder = configFolder
    this.fetcher = fetcher
    this.apiToken = apiToken
  }

  // v5 stores tokens inside Obsidian; accept an explicit Wox setting, with v4 fallback.
  async configuration() {
    const filename = joinInside(this.root, this.configFolder + '/plugins/tasknotes/data.json')
    let config
    try {
      const actual = await fsp.realpath(filename)
      if (!within(this.root, actual)) throw new Error('outside vault')
      config = JSON.parse(await fsp.readFile(actual, 'utf8'))
    } catch { throw new TaskNotesError('Cannot read TaskNotes settings in this vault. Check Vault folder and Obsidian config folder.') }
    if (!config.enableAPI) throw new TaskNotesError('Enable HTTP API in Obsidian → TaskNotes → Advanced (v5) or Integrations (v4), then restart Obsidian.')
    const port = Number(config.apiPort ?? 8080)
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TaskNotesError('TaskNotes has an invalid API port.')
    const token = String(this.apiToken || '').trim().replace(/^Bearer\s+/i, '') || String(config.apiAuthToken || '').trim()
    if (/[\r\n]/.test(token)) throw new TaskNotesError('TaskNotes API token must be one line. Update your private token file or token environment variable.')
    const projectSetting = config.nlpTriggers?.triggers?.find(item => item.propertyId === 'projects')
    return {
      base: 'http://127.0.0.1:' + port, token,
      projectTrigger: projectSetting ? (projectSetting.enabled ? projectSetting.trigger : '') : '+'
    }
  }

  taskText(config, text, defaultProject) {
    requireText(text)
    if (!defaultProject) return text
    if (!config.projectTrigger) throw new TaskNotesError('Enable the projects NLP trigger in TaskNotes (use =) to capture with td.')
    // Prefix the native project token so trailing quotes or escape characters in
    // the user's text cannot swallow it. TaskNotes deduplicates repeated projects.
    return config.projectTrigger + defaultProject + ' ' + text
  }

  async request(config, endpoint, text, signal) {
    const creating = endpoint === '/api/nlp/create'
    const timeout = AbortSignal.timeout(creating ? 15000 : 5000)
    let response
    try {
      response = await this.fetcher(config.base + endpoint, {
        method: text === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(config.token ? { Authorization: 'Bearer ' + config.token } : {}) },
        ...(text === undefined ? {} : { body: JSON.stringify({ text }) }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error'
      })
    } catch (error) {
      if (signal?.aborted) throw error
      if (creating) throw new TaskNotesError('TaskNotes did not confirm creation. Check your tasks before trying again; your text is still here.', true)
      throw new TaskNotesError('Cannot reach TaskNotes. Keep Obsidian running with this vault open and its HTTP API enabled.')
    }
    if (response.status === 401 || response.status === 403) throw new TaskNotesError('TaskNotes API token is missing or was rejected. Save this PC’s token from TaskNotes → Advanced → HTTP API to the configured private token file or environment variable, then retry.')
    if (response.status === 404) throw new TaskNotesError('This TaskNotes version has no NLP API. Update TaskNotes, then try again.')
    let body
    try { body = await response.json() } catch {
      throw new TaskNotesError(creating ? 'Creation could not be confirmed. Check TaskNotes before retrying.' : 'TaskNotes returned an invalid response.', creating)
    }
    if (!response.ok || body.success !== true) {
      const detail = singleLine(body.error || 'Unknown TaskNotes error').slice(0, 300)
      throw new TaskNotesError('TaskNotes: ' + detail, creating && response.status >= 500)
    }
    return body.data
  }

  // A port collision must not send tasks to a different open vault.
  async verify(config, signal) {
    const health = await this.request(config, '/api/health', undefined, signal)
    const reported = health?.vault?.path
    if (!reported) throw new TaskNotesError('TaskNotes did not identify its vault path. Update TaskNotes before using capture.')
    let actual
    try { actual = await fsp.realpath(reported) } catch { throw new TaskNotesError('Could not verify the vault reported by TaskNotes.') }
    if (process.platform === 'win32' ? actual.toLowerCase() !== this.root.toLowerCase() : actual !== this.root) {
      throw new TaskNotesError('That TaskNotes API port belongs to another vault. Give this vault its own API port in TaskNotes → Advanced (v5) or Integrations (v4).')
    }
  }

  async parse(text, signal, defaultProject) {
    const config = await this.configuration()
    const input = this.taskText(config, text, defaultProject)
    await this.verify(config, signal)
    return this.request(config, '/api/nlp/parse', input, signal)
  }

  async create(text, defaultProject) {
    const config = await this.configuration()
    const input = this.taskText(config, text, defaultProject)
    await this.verify(config)
    const result = await this.request(config, '/api/nlp/create', input)
    if (!result?.task?.path) throw new TaskNotesError('TaskNotes replied but did not identify the created task. Check it before retrying.', true)
    return result
  }
}

function normalized(text) {
  return String(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

// Bounded Damerau-Levenshtein accepts adjacent transpositions such as "proejct".
function editDistance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  let beforePrevious
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], beforePrevious[j - 2] + 1)
    }
    if (Math.min(...row) > limit) return limit + 1
    beforePrevious = previous
    previous = row
  }
  return previous[b.length]
}

function matchScore(query, text, title = false) {
  const needle = normalized(query)
  const haystack = normalized(text)
  if (!needle) return 0
  if (needle === haystack) return 100
  if (haystack.includes(needle)) return 95 - Math.min(10, haystack.indexOf(needle) / 100)
  const terms = needle.match(/[\p{L}\p{N}_]+/gu) || []
  const words = haystack.match(/[\p{L}\p{N}_]+/gu) || []
  if (!terms.length) return 0
  let quality = 0
  for (const term of terms) {
    let best = 0
    for (const word of words) {
      if (word === term) { best = 1; break }
      if (term.length >= 3 && word.startsWith(term)) { best = Math.max(best, 0.9); continue }
      const tolerance = term.length >= 8 ? 2 : term.length >= 4 ? 1 : 0
      if (tolerance && Math.abs(term.length - word.length) <= tolerance && editDistance(term, word, tolerance) <= tolerance) best = Math.max(best, 0.65)
    }
    if (!best) {
      if (title && terms.length === 1 && needle.length >= 2) {
        let index = 0
        for (const character of haystack) if (character === needle[index]) index++
        if (index === needle.length) return 25
      }
      return 0
    }
    quality += best
  }
  return 40 + 40 * quality / terms.length
}

// Stream every note; passage windows keep content matching bounded in memory.
async function* readPassages(filename, cancelled) {
  const input = fs.createReadStream(filename, { encoding: 'utf8' })
  const lines = readline.createInterface({ input, crlfDelay: Infinity })
  let previous = []
  let lineNumber = 0
  try {
    for await (const line of lines) {
      if (cancelled()) break
      lineNumber++
      if (line.length > 1600) {
        for (let offset = 0; offset < line.length; offset += 1400) {
          yield { text: line.slice(offset, offset + 1600), line: lineNumber }
          if (cancelled()) break
        }
        previous = [{ text: line.slice(-500), line: lineNumber }]
      } else {
        const window = [...previous, { text: line, line: lineNumber }]
        yield { text: window.map(x => x.text).join('\n'), line: window[0].line }
        previous = window.slice(-2)
      }
    }
  } finally { lines.close(); input.destroy() }
}

class VaultSearch {
  constructor(root, configFolder) {
    this.root = root
    this.configFolder = configFolder.replace(/\\/g, '/')
    this.files = []
    this.dirty = true
    this.scannedAt = 0
    this.scanPromise = null
  }

  async scan() {
    if (this.scanPromise) return this.scanPromise
    if (!this.dirty && Date.now() - this.scannedAt < 5000) return this.files
    this.scanPromise = (async () => {
      const found = []
      const visit = async relative => {
        const directory = relative ? joinInside(this.root, relative) : this.root
        const entries = await fsp.readdir(directory, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
          const name = relative ? relative + '/' + entry.name : entry.name
          if (name === this.configFolder) continue
          if (entry.isDirectory()) await visit(name)
          else if (entry.isFile() && /\.md$/i.test(entry.name)) found.push({ relative: name, title: entry.name.slice(0, -3) })
        }
      }
      await visit('')
      this.files = found.sort((a, b) => a.relative.localeCompare(b.relative))
      this.dirty = false
      this.scannedAt = Date.now()
      return this.files
    })()
    try { return await this.scanPromise } finally { this.scanPromise = null }
  }

  titles(text, limit) {
    return this.files.map(file => ({ ...file, score: matchScore(text, file.title, true) }))
      .filter(file => file.score > 0).sort((a, b) => b.score - a.score || a.relative.localeCompare(b.relative)).slice(0, limit)
  }

  async contents(text, limit, excluded, cancelled, progress) {
    const best = []
    let searched = 0
    let unreadable = 0
    for (const file of this.files) {
      if (cancelled()) return { cancelled: true }
      if (!excluded.has(file.relative)) {
        let match
        try {
          for await (const passage of readPassages(joinInside(this.root, file.relative), cancelled)) {
            const score = matchScore(text, passage.text)
            if (score > (match?.score || 0)) match = { ...file, ...passage, score }
            if (score >= 94) break
          }
        } catch { unreadable++ }
        if (match) {
          best.push(match)
          best.sort((a, b) => b.score - a.score || a.relative.localeCompare(b.relative))
          best.splice(limit)
        }
      }
      searched++
      if (searched % 20 === 0) progress({ searched, total: this.files.length, unreadable })
      // Yield even when cached IO resolves immediately, so a new query can cancel us.
      if (searched % 10 === 0) await new Promise(resolve => setImmediate(resolve))
    }
    return { rows: best, searched, total: this.files.length, unreadable }
  }
}

// File IO and fuzzy matching stay off Wox's shared plugin-host event loop.
async function searchWorker() {
  const root = await vaultRoot(workerData.root)
  const index = new VaultSearch(root, workerData.configFolder)
  let active = 0
  let watcher
  try {
    watcher = fs.watch(root, { recursive: true }, () => { index.dirty = true })
    watcher.on('error', () => { index.dirty = true })
  } catch { /* scan() also refreshes periodically. */ }
  parentPort.on('message', async message => {
    if (message.type === 'cancel') { active = message.seq; return }
    if (message.type === 'invalidate') { index.dirty = true; return }
    try {
      if (message.type === 'titles') {
        active = message.seq
        await index.scan()
        if (active !== message.seq) return
        parentPort.postMessage({ type: 'titles', seq: message.seq, rows: index.titles(message.text, message.limit), total: index.files.length })
      }
      if (message.type === 'contents' && active === message.seq) {
        const result = await index.contents(message.text, message.limit, new Set(message.excluded), () => active !== message.seq,
          info => parentPort.postMessage({ type: 'progress', seq: message.seq, ...info }))
        if (active === message.seq) parentPort.postMessage({ type: 'contents', seq: message.seq, ...result })
      }
    } catch (error) { parentPort.postMessage({ type: 'error', seq: message.seq, message: error.code === 'EACCES' ? 'A vault folder cannot be read.' : error.message }) }
  })
  parentPort.on('close', () => watcher?.close())
  index.scan().catch(() => {})
}

// Format only the display string: never parse date-only values as UTC or change
// the native TaskNotes payload. Keep any time and timezone suffix intact.
function previewDate(value) {
  return String(value).replace(/^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/,
    (_match, year, month, day) => day + '-' + month + '-' + year).replace(/^(\d{2}-\d{2}-\d{4})T/, '$1 ')
}

function taskSummary(data) {
  const task = data.taskData || {}
  const parsed = data.parsed || {}
  const parts = []
  if (task.projects?.length || parsed.projects?.length) parts.push('Project ' + (task.projects || parsed.projects).join(', '))
  if (task.due) parts.push('Due ' + previewDate(task.due))
  if (task.scheduled) parts.push('Scheduled ' + previewDate(task.scheduled))
  if (parsed.priority) parts.push('Priority ' + parsed.priority)
  if (parsed.status) parts.push('Status ' + parsed.status)
  if (task.contexts?.length) parts.push(task.contexts.map(x => '@' + x).join(' '))
  if (task.tags?.length) parts.push(task.tags.map(x => '#' + x).join(' '))
  if (task.timeEstimate) parts.push(task.timeEstimate + ' min')
  if (task.recurrence) parts.push('Repeats ' + task.recurrence)
  for (const [key, value] of Object.entries(task.customFrontmatter || parsed.userFields || {})) parts.push(key + ': ' + previewDate(value))
  return parts.join(' · ') || 'Enter to create in TaskNotes'
}

function obsidianURI(root, relative) {
  return 'obsidian://open?path=' + encodeURIComponent(relative ? joinInside(root, relative) : root)
}

// Encode the URI as data; query text never becomes PowerShell source.
function openURI(uri) {
  return new Promise((resolve, reject) => {
    if (process.platform === 'win32') {
      const encoded = Buffer.from(uri, 'utf8').toString('base64')
      const script = "Start-Process -FilePath ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encoded + "')))"
      const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      execFile(executable, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true }, error => error ? reject(new Error('Windows could not open the Obsidian link. Run Obsidian once to register its links.')) : resolve())
    } else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [uri], error => error ? reject(error) : resolve())
  })
}

class ObsidianQuickCapture {
  constructor() {
    // Wox 2.4.4 detaches these methods before invoking them from its Node host.
    this.init = this.init.bind(this)
    this.query = this.query.bind(this)
    this.settings = { ...DEFAULTS }
    this.seq = 0
    this.worker = null
    this.workerKey = ''
    this.pendingTitles = new Map()
    this.actions = new Map()
    this.previewAbort = null
    this.disposed = false
  }

  async init(ctx, params) {
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Obsidian Quick Capture requires Node.js 22 or newer; Node.js 24 LTS is recommended.')
    this.api = params.API
    for (const key of Object.keys(DEFAULTS)) {
      const value = await this.api.GetSetting(ctx, key)
      if (value !== undefined && value !== null) this.settings[key] = value
    }
    await this.api.OnSettingChanged(ctx, async (_ctx, key, value) => {
      this.settings[key] = value ?? DEFAULTS[key] ?? ''
      this.cancel()
      await this.stopWorker()
    })
    await this.api.OnLeavePluginQuery(ctx, async () => this.cancel())
    await this.api.OnUnload(ctx, async () => { this.disposed = true; this.cancel(); await this.stopWorker() })
    // One-shot captures deliberately skip MRU: replay could duplicate tasks/logs.
  }

  cancel() {
    this.seq++
    this.previewAbort?.abort()
    this.worker?.postMessage({ type: 'cancel', seq: this.seq })
    for (const resolve of this.pendingTitles.values()) resolve({ rows: [], cancelled: true })
    this.pendingTitles.clear()
  }

  async stopWorker() {
    const worker = this.worker
    this.worker = null
    this.workerKey = ''
    if (worker) await worker.terminate()
  }

  async ensureWorker(root) {
    const key = root + '\0' + this.settings.configFolder
    if (this.worker && this.workerKey === key) return
    await this.stopWorker()
    this.workerKey = key
    const worker = new Worker(__filename, { workerData: { taskNotesSearch: true, root, configFolder: this.settings.configFolder } })
    this.worker = worker
    worker.on('message', message => {
      if (message.type === 'titles' || message.type === 'error') {
        const resolve = this.pendingTitles.get(message.seq)
        if (resolve) { this.pendingTitles.delete(message.seq); resolve(message); return }
      }
      if (message.seq === this.seq) Promise.resolve(this.handleSearchMessage?.(message)).catch(() => {})
    })
    worker.on('error', () => {
      for (const resolve of this.pendingTitles.values()) resolve({ type: 'error', message: 'The note-search worker stopped. Try again.' })
      this.pendingTitles.clear()
      if (this.worker === worker) { this.worker = null; this.workerKey = '' }
      Promise.resolve(this.handleSearchMessage?.({ type: 'error', seq: this.seq, message: 'Note search stopped unexpectedly. Try again.' })).catch(() => {})
    })
  }

  action(name, callback, icon = 'execute', extra = {}) {
    return { Id: randomUUID(), Name: name, Icon: ACTION_ICONS[icon], PreventHideAfterAction: true, Action: callback, ...extra }
  }

  copyAction(text) {
    return this.action('Copy text', async ctx => this.api.Copy(ctx, { type: 'text', text }), 'copy', { Hotkey: 'ctrl+shift+c' })
  }

  errorResult(message, text = '') {
    return { Id: randomUUID(), Title: message, SubTitle: 'Your text has not been cleared.', Icon: ICON, Actions: text ? [this.copyAction(text)] : [] }
  }

  async update(ctx, result, seq) {
    if (seq !== this.seq || this.disposed) return false
    try { return await this.api.UpdateResult(ctx, result) } catch { return false }
  }

  // Streaming updates must wait until Wox has cached the initial query response.
  async published(ctx, id, seq) {
    for (let i = 0; i < 40 && seq === this.seq && !this.disposed; i++) {
      try { if (await this.api.GetUpdatableResult(ctx, id)) return true } catch { return false }
      await sleep(25)
    }
    return false
  }

  async query(ctx, query) {
    this.cancel()
    const seq = this.seq
    const keyword = query.TriggerKeyword
    const text = query.Search || ''
    if (!['t', 'td', 'a', 'l', 'o'].includes(keyword)) return { Results: [] }
    // No example task or action until the user supplies their own task text.
    if ((keyword === 't' || keyword === 'td') && !text.trim()) return { Results: [] }
    let root
    try { root = await vaultRoot(this.settings.vaultPath) } catch (error) { return { Results: [this.errorResult(error.message, text)] } }
    if (seq !== this.seq) return { Results: [] }
    if (keyword === 'o') return this.searchQuery(ctx, query, root, text, seq)
    if (!text.trim()) {
      const hints = { a: '', l: '' }
      return { Results: [{ Title: { a: 'Append to today’s note', l: 'Log with the current time' }[keyword], SubTitle: hints[keyword], Icon: ICON, Actions: [] }] }
    }
    const isTask = keyword === 't' || keyword === 'td'
    const defaultProject = keyword === 'td' ? this.settings.defaultProject.trim() || undefined : undefined
    const id = randomUUID()
    const settings = { ...this.settings }
    const nativeTask = isTask && settings.taskBackend === 'tasknotes'
    let client
    if (nativeTask) {
      try { client = new TaskNotesClient(root, settings.configFolder, fetch, await readTaskNotesToken(settings)) }
      catch (error) { return { Results: [this.errorResult(error.message, text)] } }
    }
    const result = {
      Id: id, Title: (isTask ? 'Create task: ' : keyword === 'l' ? 'Log: ' : 'Append: ') + singleLine(text),
      SubTitle: nativeTask ? (defaultProject ? 'Project ' + defaultProject + ' · Enter to create in TaskNotes' : 'Enter to create in TaskNotes') : dailyRelative(settings, new Date()),
      Icon: ICON, Actions: []
    }
    const captureKey = query.Id || id
    const capture = async (actionCtx, keepOpen) => {
      if (this.actions.has(captureKey)) return
      this.actions.set(captureKey, 'pending')
      this.previewAbort?.abort()
      let saved = false
      try {
        if (nativeTask) await client.create(text, defaultProject)
        else {
          const date = new Date()
          await appendCapture(root, dailyRelative(settings, date), isTask && defaultProject ? text + ' [[' + defaultProject.replace(/[\[\]\r\n]/g, '') + ']]' : text, isTask ? 'task' : keyword, date, settings)
          this.worker?.postMessage({ type: 'invalidate' })
        }
        saved = true
        this.actions.set(captureKey, 'done')
        if (seq === this.seq) {
          if (keepOpen) await this.api.ChangeQuery(actionCtx, { QueryType: 'input', QueryText: keyword + ' ' })
          else await this.api.HideApp(actionCtx)
        }
        if (settings.notifySuccess === 'true') await this.api.Notify(actionCtx, nativeTask ? 'Task created in TaskNotes' : 'Added to today’s note')
      } catch (error) {
        if (saved) return // A UI failure must never make a completed capture retryable.
        if (error.uncertain) this.actions.set(captureKey, 'uncertain')
        else this.actions.delete(captureKey)
        await this.update(actionCtx, { Id: id, Title: error.uncertain ? 'Check TaskNotes before retrying' : 'Could not capture', SubTitle: error.message, ...(error.uncertain ? { Actions: [this.copyAction(text)] } : {}) }, seq)
        await this.api.Notify(actionCtx, error.message)
      }
      if (this.actions.size > 100) this.actions.delete(this.actions.keys().next().value)
    }
    result.Actions = [
      this.action(isTask ? 'Create task' : 'Save to daily note', actionCtx => capture(actionCtx, false), 'execute', { IsDefault: true }),
      this.action('Save and capture another', actionCtx => capture(actionCtx, true), 'execute', { Hotkey: 'ctrl+enter' }),
      this.copyAction(text)
    ]
    if (nativeTask && settings.taskPreview === 'true') {
      this.previewAbort = new AbortController()
      this.previewTask(ctx, client, text, id, seq, this.previewAbort.signal, defaultProject).catch(() => {})
    }
    return { Results: [result] }
  }

  async previewTask(ctx, client, text, id, seq, signal, defaultProject) {
    await sleep(180)
    if (seq !== this.seq || signal.aborted || !await this.published(ctx, id, seq)) return
    try {
      const data = await client.parse(text, signal, defaultProject)
      if (signal.aborted) return
      await this.update(ctx, { Id: id, Title: 'Create task: ' + (data.parsed?.title || text), SubTitle: taskSummary(data) }, seq)
    } catch (error) {
      if (!signal.aborted) await this.update(ctx, { Id: id, SubTitle: error.message }, seq)
    }
  }

  searchResult(root, row, kind) {
    const relative = row.relative
    return {
      Id: randomUUID(), Title: row.title,
      SubTitle: kind === 'title' ? relative : 'Line ' + row.line + ' · ' + singleLine(row.text).slice(0, 200),
      Score: Math.round((kind === 'title' ? 10000 : 1000) + row.score),
      Group: kind === 'title' ? 'Note titles' : 'Note contents', GroupScore: kind === 'title' ? 100 : 50,
      Icon: ICON,
      Preview: kind === 'title'
        ? { PreviewType: 'file', PreviewData: joinInside(root, relative) }
        : { PreviewType: 'text', PreviewData: relative + '\nLine ' + row.line + '\n\n' + row.text },
      Actions: [this.action('Open in Obsidian', async ctx => {
        try { await openURI(obsidianURI(root, relative)); await this.api.HideApp(ctx) }
        catch (error) { await this.api.Notify(ctx, error.message) }
      }, 'open', { IsDefault: true }), this.copyAction(kind === 'title' ? relative : row.text)]
    }
  }

  async searchQuery(ctx, query, root, text, seq) {
    if (!text.trim()) return { Results: [{ Title: 'Search note titles and contents', SubTitle: 'o followed by a title, phrase or approximate wording', Icon: ICON, Actions: [] }] }
    await this.ensureWorker(root)
    if (seq !== this.seq) return { Results: [] }
    const limit = Math.max(5, Math.min(200, Number(this.settings.searchLimit) || 40))
    const initial = await new Promise(resolve => {
      this.pendingTitles.set(seq, resolve)
      this.worker.postMessage({ type: 'titles', seq, text, limit })
    })
    if (seq !== this.seq || initial.cancelled) return { Results: [] }
    if (initial.type === 'error') return { Results: [this.errorResult(initial.message)] }
    const rows = initial.rows.map(row => this.searchResult(root, row, 'title'))
    const statusId = randomUUID()
    rows.push({ Id: statusId, Title: 'Searching note contents…', SubTitle: initial.total + ' Markdown notes', Score: -100, Group: 'Search status', GroupScore: -100, Icon: ICON, Actions: [] })
    this.handleSearchMessage = async message => {
      if (seq !== this.seq) return
      if (message.type === 'progress') await this.update(ctx, { Id: statusId, SubTitle: message.searched + ' / ' + message.total + ' notes searched' }, seq)
      if (message.type === 'error') await this.update(ctx, { Id: statusId, Title: 'Content search could not finish', SubTitle: message.message }, seq)
      if (message.type === 'contents') {
        try {
          if (message.rows.length && seq === this.seq) await this.api.PushResults(ctx, query, message.rows.map(row => this.searchResult(root, row, 'content')))
          await this.update(ctx, { Id: statusId, Title: initial.rows.length || message.rows.length ? 'Search complete' : 'No matching notes', SubTitle: message.total + ' notes checked' + (message.unreadable ? ' · ' + message.unreadable + ' could not be read' : '') }, seq)
        } catch { /* A newer Wox query can invalidate the old query ID. */ }
      }
    }
    this.startContent(ctx, statusId, seq, text, limit, initial.rows.map(row => row.relative)).catch(() => {})
    return { Results: rows }
  }

  async startContent(ctx, id, seq, text, limit, excluded) {
    if (await this.published(ctx, id, seq) && seq === this.seq) this.worker?.postMessage({ type: 'contents', seq, text, limit, excluded })
  }
}

if (!isMainThread && workerData?.taskNotesSearch) {
  searchWorker().catch(error => { throw error })
} else {
  module.exports.plugin = new ObsidianQuickCapture()
  module.exports.testing = { closesFence, horizontalRule, trailingLineBreaks, readTaskNotesToken, DEFAULTS, ObsidianQuickCapture, TaskNotesClient, TaskNotesError, VaultSearch, appendCapture, dateFormat, dailyRelative, vaultRoot, joinInside, matchScore, editDistance, obsidianURI, taskSummary, readPassages }
}
