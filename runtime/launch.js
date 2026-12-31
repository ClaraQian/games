'use strict'

const splash = document.querySelector('#launch')
const statusLine = document.querySelector('#status')
const notice = document.querySelector('#notice')
const progress = document.querySelector('progress')
const action = document.querySelector('button')
const canvas = document.querySelector('canvas')
const packSize = Number(document.body.dataset.pack)
const wasmSize = Number(document.body.dataset.wasm)
const mb = bytes => (bytes / 1000000).toFixed(1)
const endpoint = new URL('./sw.js', location.href).href
const worker = navigator.serviceWorker
const cancelled = new Set()

// On WebKit a cancelled finger must not purchase or deploy a unit.
canvas.addEventListener('touchstart', event => {
  for (const touch of event.changedTouches) cancelled.delete(touch.identifier)
}, true)
canvas.addEventListener('touchcancel', event => {
  for (const touch of event.changedTouches) cancelled.add(touch.identifier)
}, true)
window.warlineTouchGuard = { take: id => cancelled.delete(id) }

function updateProgress(event) {
  const data = event.data
  if (event.source?.scriptURL !== endpoint || data?.type !== 'progress') return
  progress.value = 0.8 * (data.loaded / data.total)
  statusLine.textContent = '准备离线游戏　' + mb(data.loaded) + ' / ' + mb(data.total) + ' MB'
}

function controlled() {
  return worker?.controller?.scriptURL === endpoint
}

function untilControlled(registration) {
  if (controlled()) return Promise.resolve(true)
  return new Promise(resolve => {
    const pending = registration.installing || registration.waiting
    if (!pending && registration.active?.state === 'activated') return resolve(controlled())
    const changed = () => {
      if (controlled()) finish(true)
      else if (pending?.state === 'redundant') finish(false)
    }
    function finish(value) {
      clearTimeout(limit)
      clearTimeout(offer)
      worker.removeEventListener('controllerchange', changed)
      pending?.removeEventListener('statechange', changed)
      action.hidden = true
      resolve(value)
    }
    const limit = setTimeout(() => finish(false), 180000)
    const offer = setTimeout(() => {
      action.textContent = '先在线玩'
      action.hidden = false
      action.onclick = () => finish(false)
    }, 12000)
    worker.addEventListener('controllerchange', changed)
    pending?.addEventListener('statechange', changed)
    changed()
  })
}

async function offlineReady() {
  if (!controlled()) return false
  const channel = new MessageChannel()
  return new Promise(resolve => {
    function finish(value) {
      clearTimeout(timeout)
      channel.port1.close()
      resolve(value)
    }
    const timeout = setTimeout(() => finish(false), 3500)
    channel.port1.onmessage = event => finish(event.data.ready === true)
    worker.controller.postMessage('check', [channel.port2])
  })
}

async function prepare() {
  if (!worker || !window.isSecureContext) return false
  if (controlled()) return offlineReady()
  statusLine.textContent = '首次准备约 ' + mb(packSize + wasmSize) + ' MB，请保持联网'
  worker.addEventListener('message', updateProgress)
  try {
    const registration = await worker.register(endpoint, { scope: './', updateViaCache: 'none' })
    return await untilControlled(registration) && await offlineReady()
  } finally {
    worker.removeEventListener('message', updateProgress)
  }
}

function loadRuntime() {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '../runtime/godot.js'
    script.onload = resolve
    script.onerror = () => reject(Error('引擎加载失败'))
    document.head.append(script)
  })
}

async function play() {
  if (!window.WebAssembly || !window.WebGL2RenderingContext) {
    throw Error('请使用支持 WebGL 2 和 WebAssembly 的 Safari 或 Chrome。')
  }
  const ready = await prepare().catch(() => false)
  statusLine.textContent = ready ? '已可离线游玩，正在启动…' : '正在在线启动…'
  progress.value = ready ? 0.8 : 0
  await loadRuntime()
  if (!Engine.isWebGLAvailable(2)) throw Error('无法启动 WebGL 2，请关闭其他游戏后重试。')
  const engine = new Engine({
    canvas, canvasResizePolicy: 2, executable: '../runtime/godot', mainPack: 'game.pck',
    args: [], focusCanvas: true, experimentalVK: false, gdextensionLibs: [],
    ensureCrossOriginIsolationHeaders: false,
    fileSizes: { 'game.pck': packSize, '../runtime/godot.wasm': wasmSize },
    onExit: () => location.reload(),
  })
  await engine.startGame({
    onProgress(loaded, total) {
      if (total) progress.value = (ready ? 0.8 : 0) + (ready ? 0.2 : 1) * loaded / total
      if (!ready && loaded) statusLine.textContent = '正在载入　' + mb(loaded) + ' MB'
    },
  })
  document.body.classList.add('playing')
  splash.remove()
  canvas.focus({ preventScroll: true })
  const cached = ready || await offlineReady().catch(() => false)
  document.body.dataset.offline = cached ? 'ready' : 'online'
  notice.textContent = cached ? '已可离线游玩' : '本次在线运行，离线前请联网重新打开'
  setTimeout(() => { notice.textContent = '' }, cached ? 3200 : 6000)
}

play().catch(error => {
  console.error(error)
  statusLine.textContent = /WebGL/.test(error.message) ? error.message : '加载未完成，请联网后重试。'
  progress.hidden = true
  action.hidden = false
  action.textContent = '重新加载'
  action.onclick = () => location.reload()
})
