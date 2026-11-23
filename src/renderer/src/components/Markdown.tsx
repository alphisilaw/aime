import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { MouseEvent, ReactNode } from 'react'
import { openPathPreview } from '../store'

/** 拦截正文里的链接：本地文件进右侧预览面板，网页链接交给系统浏览器 */
function Link({ href, children }: { href?: string; children?: ReactNode }) {
  const handleClick = (event: MouseEvent): void => {
    event.preventDefault()
    if (!href) return
    if (/^https?:\/\//i.test(href)) {
      void window.aime.openExternal(href)
      return
    }
    if (/^(mailto:|#)/i.test(href)) return
    void openPathPreview(href)
  }
  return (
    <a href={href} onClick={handleClick} title={href}>
      {children}
    </a>
  )
}

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: Link }}>
        {text}
      </ReactMarkdown>
    </div>
  )
}
