import { useApp } from '../store'
import Modal from './Modal'
import { BoltIcon, CheckIcon, CloseIcon } from './Icons'

const TOOL_LABEL: Record<string, string> = {
  write_file: '写入文件',
  run_command: '执行命令'
}

export default function ApprovalDialog() {
  const approval = useApp((s) => s.approval)
  const resolve = useApp((s) => s.resolveApproval)
  if (!approval) return null

  let command = ''
  let target = ''
  try {
    const parsed = JSON.parse(approval.args || '{}')
    command = parsed.command ?? ''
    target = parsed.path ?? parsed.cwd ?? ''
  } catch {
    command = approval.args
  }

  return (
    <Modal
      title="需要你确认这次操作"
      onClose={() => void resolve(false)}
      footer={
        <>
          <button className="btn ghost" onClick={() => void resolve(false)}>
            拒绝
          </button>
          <button className="btn" onClick={() => void resolve(true, true)}>
            本任务内都允许
          </button>
          <button className="btn primary" onClick={() => void resolve(true)}>
            允许这一次
          </button>
        </>
      }
    >
      <div className="approval">
        <div className="approval-head">
          <span className="card-emoji">
            <BoltIcon size={14} />
          </span>
          <div>
            <div className="title">{TOOL_LABEL[approval.tool] ?? approval.tool}</div>
            <div className="sub">这条指令会真实改动你的电脑，执行前请你确认。</div>
          </div>
        </div>
        {target && (
          <div className="approval-block">
            <div className="k">目标</div>
            <div className="v mono">{target}</div>
          </div>
        )}
        {command && (
          <div className="approval-block">
            <div className="k">命令</div>
            <pre className="v mono">{command}</pre>
          </div>
        )}
        {approval.tool === 'write_file' && (
          <div className="hint">
            <CheckIcon size={12} /> 文件内容由模型生成，请在允许前确认路径是你预期的位置。
          </div>
        )}
        <div className="hint">
          <CloseIcon size={12} /> 拒绝后模型会收到「用户未允许」，它会换一种做法或直接说明原因。
        </div>
      </div>
    </Modal>
  )
}
