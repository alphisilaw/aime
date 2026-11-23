import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { renderAsync } from 'docx-preview'

/** Word 预览：优先 docx-preview 保版面，失败退回 mammoth 取内容 */
export default function DocxPreview({
  data,
  legacy,
  name
}: {
  data?: string
  legacy?: boolean
  name: string
}): ReactElement {
  const hostRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'docx' | 'fallback' | 'error'>('loading')
  const [message, setMessage] = useState('')

  // 页面按 A4 宽度渲染，面板窄时等比缩放，避免横向裁切
  useEffect(() => {
    const host = hostRef.current
    if (!host || state === 'error' || state === 'loading') return
    const fit = (): void => {
      const wrapper = host.querySelector('.docx-wrapper') as HTMLElement | null
      const page = host.querySelector('.docx-wrapper > section.docx') as HTMLElement | null
      if (!wrapper || !page) return
      const available = host.clientWidth - 24
      const pageWidth = page.offsetWidth || 794
      const zoom = Math.min(1, Math.max(0.4, available / pageWidth))
      wrapper.style.zoom = String(zoom)
      wrapper.style.width = 'fit-content'
      wrapper.style.margin = '0 auto'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    return () => observer.disconnect()
  }, [state])

  useEffect(() => {
    let alive = true
    setState('loading')
    setMessage('')

    if (legacy) {
      setState('error')
      setMessage('这是老版 .doc 二进制格式，无法内嵌渲染。请用底部「打开所在位置」交给 Word 打开。')
      return
    }
    if (!data) {
      setState('error')
      setMessage('文件内容为空')
      return
    }

    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const buffer = bytes.buffer as ArrayBuffer

    const run = async (): Promise<void> => {
      const host = hostRef.current
      if (!host) return
      host.innerHTML = ''
      try {
        await renderAsync(buffer.slice(0), host, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          experimental: false
        })
        if (alive) setState('docx')
      } catch (error) {
        console.warn('[docx] 版面渲染失败，改用内容提取', error)
        try {
          const mammoth = await import('mammoth/mammoth.browser.js')
          const result = await mammoth.convertToHtml({ arrayBuffer: buffer.slice(0) })
          if (!alive) return
          host.innerHTML = `<div class="docx-fallback">${result.value}</div>`
          setState('fallback')
        } catch (inner) {
          if (!alive) return
          setState('error')
          setMessage('这个 Word 文件解析失败：' + (inner as Error).message)
        }
      }
    }

    void run()
    return () => {
      alive = false
    }
  }, [data, legacy, name])

  return (
    <div className="docx-preview">
      {state === 'loading' && <div className="preview-note">正在渲染 {name}…</div>}
      {state === 'fallback' && (
        <div className="preview-note">
          版面渲染失败，已降级为内容视图：排版、页眉页脚与图表可能丢失。
        </div>
      )}
      {state === 'error' && <div className="preview-note err">{message}</div>}
      <div ref={hostRef} className="docx-host" />
    </div>
  )
}
