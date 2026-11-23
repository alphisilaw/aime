import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import * as XLSX from 'xlsx'

const ROW_H = 30
const COL_W = 132
const MAX_ROWS = 20000
const MAX_COLS = 80

interface SheetData {
  name: string
  rows: string[][]
  cols: number
}

/** Excel 预览：只读网格 + 虚拟滚动，样式/图表/公式结果以文件缓存值为准 */
export default function SheetPreview({ data }: { data?: string }): ReactElement {
  const [error, setError] = useState('')
  const [sheets, setSheets] = useState<SheetData[]>([])
  const [active, setActive] = useState(0)
  const [scrollTop, setScrollTop] = useState(0)
  const [viewport, setViewport] = useState(600)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!data) {
      setError('文件内容为空')
      return
    }
    try {
      const book = XLSX.read(data, { type: 'base64', cellDates: false, cellFormula: false })
      const parsed: SheetData[] = book.SheetNames.map((name) => {
        const sheet = book.Sheets[name]
        const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
          header: 1,
          raw: false,
          defval: '',
          blankrows: false
        })
        const rows = matrix.slice(0, MAX_ROWS).map((row) => {
          const cells = (row ?? []).slice(0, MAX_COLS).map((cell) => (cell === null || cell === undefined ? '' : String(cell)))
          return cells
        })
        const cols = rows.reduce((max, row) => Math.max(max, row.length), 0)
        return { name, rows, cols: Math.min(cols, MAX_COLS) }
      })
      setSheets(parsed)
      setActive(0)
      setError('')
    } catch (err) {
      setSheets([])
      setError('这个表格解析失败：' + (err as Error).message)
    }
  }, [data])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = (): void => setViewport(el.clientHeight || 600)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [sheets.length])

  const sheet = sheets[active]
  const rows = sheet?.rows ?? []
  const cols = sheet?.cols ?? 0

  const range = useMemo(() => {
    const start = Math.max(0, Math.floor(scrollTop / ROW_H) - 8)
    const count = Math.ceil(viewport / ROW_H) + 16
    return { start, end: Math.min(rows.length, start + count) }
  }, [scrollTop, viewport, rows.length])

  if (error) return <div className="preview-note err">{error}</div>
  if (!sheet) return <div className="preview-note">正在解析表格…</div>

  return (
    <div className="sheet-preview">
      {sheets.length > 1 && (
        <div className="sheet-tabs">
          {sheets.map((item, index) => (
            <button
              key={item.name}
              className={'sheet-tab' + (index === active ? ' active' : '')}
              onClick={() => {
                setActive(index)
                setScrollTop(0)
                if (scrollRef.current) scrollRef.current.scrollTop = 0
              }}
            >
              {item.name}
            </button>
          ))}
        </div>
      )}
      <div className="sheet-meta">
        {sheet.name} · {rows.length} 行 × {cols} 列
        {rows.length >= MAX_ROWS && '（已截断到前 20000 行）'}
      </div>
      <div
        className="sheet-scroll"
        ref={scrollRef}
        onScroll={(e) => setScrollTop((e.target as HTMLDivElement).scrollTop)}
      >
        <div style={{ width: 46 + cols * COL_W, minWidth: '100%' }}>
          <div className="sheet-head">
            <div className="sheet-corner" />
            {Array.from({ length: cols }).map((_, index) => (
              <div className="sheet-col" key={index} style={{ width: COL_W }}>
                {XLSX.utils.encode_col(index)}
              </div>
            ))}
          </div>
          <div style={{ position: 'relative', height: rows.length * ROW_H }}>
            <div style={{ transform: `translateY(${range.start * ROW_H}px)` }}>
              {rows.slice(range.start, range.end).map((row, offset) => (
                <div className="sheet-row" key={range.start + offset} style={{ height: ROW_H }}>
                  <div className="sheet-rownum">{range.start + offset + 1}</div>
                  {Array.from({ length: cols }).map((_, cellIndex) => {
                    const value = row[cellIndex] ?? ''
                    return (
                      <div
                        className={'sheet-cell' + (range.start + offset === 0 ? ' header' : '')}
                        key={cellIndex}
                        style={{ width: COL_W }}
                        title={value}
                      >
                        {value}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
