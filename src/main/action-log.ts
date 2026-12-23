import fs from 'node:fs'
import path from 'node:path'

/**
 * 测试产物留痕与一键清理：
 * 非破坏性 PoC 产生的无害探针文件统一落在 Aime 专属目录 `poc-artifacts/`，
 * 与此目录外的用户文件严格隔离，清理时只动这里，避免误删。
 */

export function artifactDir(dataDir: string): string {
  return path.join(dataDir, 'poc-artifacts')
}

export function ensureArtifactDir(dataDir: string): string {
  const dir = artifactDir(dataDir)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** 生成无害探针文件路径（文件名只允许安全字符） */
export function pocArtifactPath(dataDir: string, name: string): string {
  const safe = String(name || 'probe').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80)
  return path.join(ensureArtifactDir(dataDir), `${Date.now().toString(36)}_${safe}.txt`)
}

/** 写入无害探针并登记 */
export function writePocArtifact(dataDir: string, name: string, content: string): string {
  const file = pocArtifactPath(dataDir, name)
  fs.writeFileSync(file, String(content).slice(0, 4096), 'utf8')
  return file
}

/** 列出当前所有测试产物 */
export function listArtifacts(dataDir: string): string[] {
  const dir = artifactDir(dataDir)
  if (!fs.existsSync(dir)) return []
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.join(dir, e.name))
  } catch {
    return []
  }
}

/** 一键清理测试产物：只删除 poc-artifacts 目录内的文件 */
export function cleanupArtifacts(dataDir: string): { removed: number; failed: string[] } {
  const files = listArtifacts(dataDir)
  let removed = 0
  const failed: string[] = []
  const dir = artifactDir(dataDir)
  for (const file of files) {
    const resolved = path.resolve(file)
    if (!resolved.startsWith(path.resolve(dir) + path.sep)) {
      failed.push(file)
      continue
    }
    try {
      fs.unlinkSync(resolved)
      removed++
    } catch {
      failed.push(resolved)
    }
  }
  return { removed, failed }
}
