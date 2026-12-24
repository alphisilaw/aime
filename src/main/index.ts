import { app, BrowserWindow, net, protocol, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { store } from './store'
import { broadcastState, createEngine, registerIpc } from './ipc'
import { killAllChildren } from './child-registry'

const isDev = !app.isPackaged

// 默认禁用硬件加速：部分 Windows 环境下 GPU 进程反复崩溃，会导致窗口无法就绪或应用退出。
// Aime 以文本/文档交互为主，软件渲染足以承载，默认关闭硬件加速以保证稳定启动。
app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('disable-software-rasterizer')
app.commandLine.appendSwitch('no-sandbox')

// 本地文件预览通道：PDF 由 Chromium 内置阅读器加载，必须走安全的自定义协议
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'aime-file',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true }
  }
])

let mainWindow: BrowserWindow | null = null
let engine: ReturnType<typeof createEngine> | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1040,
    minHeight: 660,
    show: false,
    backgroundColor: '#ffffff',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#f7f7f5',
      symbolColor: '#5f5f5a',
      height: 40
    },
    trafficLightPosition: { x: 12, y: 13 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()

    if (process.env['AIME_SMOKE'] && engine) {
      setTimeout(() => {
        const task = {
          id: 't_smoke_' + Date.now().toString(36),
          title: '新任务',
          assistantId: 'as-general',
          spaceId: store.data.spaces[0]?.id,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          status: 'idle' as const,
          messages: []
        }
        store.data.tasks.unshift(task)
        store.save()
        broadcastState()
        void engine.run(task.id, process.env['AIME_SMOKE'] as string)
      }, 1500)
    }

    const shot = process.env['AIME_SHOT']
    if (shot) {
      const delay = Number(process.env['AIME_SHOT_DELAY'] || 2500)
      setTimeout(async () => {
        try {
          const image = await mainWindow!.webContents.capturePage()
          const fs = await import('node:fs')
          fs.writeFileSync(shot, image.toPNG())
        } catch (error) {
          console.error('[shot] 截图失败', error)
        } finally {
          app.quit()
        }
      }, delay)
    }
  })

  // 兜底：若 ready-to-show 因渲染异常未触发，强制显示窗口，避免"进程在但界面不可见"
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show()
    }
  }, 3000)

  mainWindow.webContents.setWindowOpenHandler((details) => {
    void shell.openExternal(details.url)
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

function startScheduler(): void {
  engine = createEngine()
  const fired = new Map<string, string>()

  setInterval(() => {
    const now = new Date()
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    const dayKey = `${y}-${m}-${d}`
    const weekday = now.getDay()

    for (const schedule of store.data.schedules) {
      if (!schedule.enabled) continue
      if (schedule.time !== hhmm) continue
      if (schedule.repeat === 'weekly' && !schedule.weekdays.includes(weekday)) continue
      if (schedule.repeat === 'once' && schedule.date && schedule.date !== dayKey) continue
      const key = `${schedule.id}:${dayKey}:${hhmm}`
      if (fired.get(schedule.id) === key) continue
      fired.set(schedule.id, key)

      const task = {
        id: 't_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4),
        title: schedule.name,
        assistantId: schedule.assistantId,
        spaceId: store.data.spaces[0]?.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: 'idle' as const,
        messages: []
      }
      store.data.tasks.unshift(task)
      schedule.lastRunAt = Date.now()
      if (schedule.repeat === 'once') schedule.enabled = false
      store.save()
      broadcastState()
      void engine?.run(task.id, schedule.prompt)
    }
  }, 20_000)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show()
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    app.setAppUserModelId('com.aime.desktop')
    store.init()
    protocol.handle('aime-file', (request) => {
      try {
        const target = decodeURIComponent(new URL(request.url).searchParams.get('path') || '')
        if (!target || !fs.existsSync(target)) {
          return new Response('文件不存在', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
        }
        return net.fetch(pathToFileURL(target).toString())
      } catch (error) {
        return new Response('读取失败：' + (error as Error).message, { status: 500 })
      }
    })
    registerIpc()
    startScheduler()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    killAllChildren()
    store.flush()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    killAllChildren()
    store.flush()
  })
}
