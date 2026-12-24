import { execFileSync } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'

/**
 * 活跃子进程登记表：
 * - 任务中止时按 taskId 杀掉整棵子进程树（Windows 用 taskkill /T /F，POSIX 用 SIGKILL）
 * - Aime 退出时兜底清理，避免关掉应用后 shell 子进程仍在后台继续执行
 */
interface Entry {
  child: ChildProcess
  taskId?: string
}

const active = new Set<Entry>()

export function registerChild(child: ChildProcess, taskId?: string): () => void {
  const entry: Entry = { child, taskId }
  active.add(entry)
  const unregister = () => active.delete(entry)
  child.once('exit', unregister)
  child.once('error', unregister)
  return unregister
}

export function killChild(child: ChildProcess): void {
  if (child.exitCode !== null || child.signalCode !== null) return
  try {
    if (process.platform === 'win32' && child.pid) {
      // /T 连子孙进程一起终止，防止 cmd /c 启动的命令继续存活；同步执行保证中止立即生效
      execFileSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 3000
      })
    } else {
      child.kill('SIGKILL')
    }
  } catch {
    try { child.kill('SIGKILL') } catch { /* 进程已退出 */ }
  }
}

export function killTaskChildren(taskId: string): number {
  let n = 0
  for (const entry of [...active]) {
    if (entry.taskId === taskId) {
      killChild(entry.child)
      active.delete(entry)
      n += 1
    }
  }
  return n
}

export function killAllChildren(): number {
  let n = 0
  for (const entry of [...active]) {
    killChild(entry.child)
    active.delete(entry)
    n += 1
  }
  return n
}

export function activeChildCount(): number {
  return active.size
}
