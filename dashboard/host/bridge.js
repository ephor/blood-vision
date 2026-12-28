// Connects the panel to the dashboard API. `host.js` from `ui.web` owns the instance and hides
// its exports, so they are captured while it instantiates the module.
const TAG_FEED = 9
const TAG_THEME = 12
const TAG_TICK = 14
const TAG_EDIT = 15
const surface = document.getElementById('surface')
const outline = document.getElementById('outline')
const editor = document.getElementById('editor')
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const waiting = new Map()
const pointer = { pointerId: 1, clientX: -1000, clientY: -1000 }
let panel = null, started = false, outlined = '', outlineTimer = 0

function withBytes(length, use) {
  const at = panel.blood_alloc(Math.max(length, 1), 16) >>> 0
  if (!at) throw Error('The panel is out of memory')
  try { return use(at) } finally { panel.blood_free(at, Math.max(length, 1)) }
}

// `host.js` steps the surface on input only; repeating the last pointer position is input
// that changes nothing.
function wake() {
  surface.dispatchEvent(new PointerEvent('pointermove', { ...pointer, isPrimary: true }))
}

function push(tag, status, elapsed, text) {
  const data = encoder.encode(text)
  withBytes(data.length, at => {
    new Uint8Array(panel.memory.buffer, at, data.length).set(data)
    panel.panel_push(panel.handle, tag, status, elapsed, at, data.length)
  })
  wake()
}

function read(name, room = 4096) {
  const [length, text] = withBytes(room, at => {
    const n = panel[name](panel.handle, at, room) >>> 0
    return [n, n <= room ? decoder.decode(new Uint8Array(panel.memory.buffer, at, n)) : '']
  })
  return length > room ? read(name, length) : text
}

function take() {
  const text = read('panel_take')
  return text && JSON.parse(text)
}

function describe() {
  outlineTimer = 0
  const text = read('panel_outline')
  if (!text || text === outlined) return
  outlined = text
  outline.replaceChildren(...JSON.parse(text).map((line, i) => {
    const el = document.createElement(i ? 'p' : 'h1')
    el.textContent = line
    return el
  }))
}

async function call({ tag, method, url, body, contentType, headers }) {
  waiting.get(tag)?.abort()
  const abort = new AbortController()
  waiting.set(tag, abort)
  const hasBody = method !== 'GET' && body.trim() !== ''
  const began = performance.now()
  let status = 0, text
  try {
    const res = await fetch(url, {
      method, signal: abort.signal, body: hasBody ? body : undefined,
      headers: [...headers.map(h => [h.name, h.value]), ...(hasBody ? [['Content-Type', contentType]] : [])],
    })
    text = await res.text()
    status = res.status
  } catch (err) {
    text = `Request failed: ${err.message}\nCheck that the app runs and allows this origin through CORS.`
  }
  if (!abort.signal.aborted) push(tag, status, performance.now() - began, text)
}

const themeKey = 'blood-vision-theme'

function savedTheme() {
  try { return localStorage.getItem(themeKey) } catch { return null }
}

function useTheme(name) {
  document.documentElement.dataset.theme = name
  try { localStorage.setItem(themeKey, name) } catch {}
}

function edit(text) {
  const area = editor.querySelector('textarea')
  try { text = JSON.stringify(JSON.parse(text), null, 2) } catch {}
  area.value = text
  editor.returnValue = ''
  if (!editor.open) editor.showModal()
}

editor.addEventListener('close', () => {
  if (editor.returnValue === 'apply') push(TAG_EDIT, 200, 0, editor.querySelector('textarea').value)
})

function drain() {
  for (let next = take(); next; next = take()) {
    if (next.tag === TAG_THEME) useTheme(next.url)
    else if (next.tag === TAG_EDIT) edit(next.body)
    else call(next)
  }
  outlineTimer ||= setTimeout(describe, 300)
}

function listenToFeed() {
  const stream = new EventSource('/api/stream')
  const live = on => { panel.panel_live(panel.handle, on ? 1 : 0); wake() }
  stream.onopen = () => live(true)
  stream.onerror = () => live(false)
  const timers = {}
  for (const event of ['trace.new', 'log.entry']) {
    stream.addEventListener(event, () => {
      timers[event] ??= setTimeout(() => { timers[event] = 0; push(TAG_FEED, 200, 0, event) }, 250)
    })
  }
}

function begin() {
  if (started) return
  started = true
  const dark = (savedTheme() ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'dark'
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  panel.panel_start(panel.handle, -new Date().getTimezoneOffset(), dark ? 1 : 0)
  wake()
  listenToFeed()
  setInterval(() => { if (!document.hidden) push(TAG_TICK, 200, 0, '') }, 5000)
}

// Without WebGPU `host.js` paints shapes on a 2D canvas, which every browser and webview shows.
Object.defineProperty(navigator, 'gpu', { value: undefined })

const instantiate = WebAssembly.instantiate
WebAssembly.instantiate = async (bytes, imports) => {
  WebAssembly.instantiate = instantiate
  const { module, instance } = await instantiate(bytes, imports)
  const real = instance.exports
  const after = fn => (...args) => { const out = fn(...args); queueMicrotask(started ? drain : begin); return out }
  const exports = {
    ...real,
    open_surface(...args) {
      const handle = real.open_surface(...args)
      panel = { ...real, handle }
      return handle
    },
    step_surface: after(real.step_surface),
    edit_surface: after(real.edit_surface),
  }
  return { module, instance: { exports } }
}

addEventListener('pointermove', e => {
  if (e.isTrusted) Object.assign(pointer, { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY })
}, { capture: true })

await import('./host.js')
