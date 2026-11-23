import { useApp } from '../store'
import Modal from './Modal'

export default function ConfirmDialog() {
  const confirmState = useApp((s) => s.confirmState)
  const settleConfirm = useApp((s) => s.settleConfirm)
  if (!confirmState) return null

  return (
    <Modal
      title={confirmState.title}
      onClose={() => settleConfirm(false)}
      width={420}
      footer={
        <>
          <button className="btn ghost" onClick={() => settleConfirm(false)}>
            取消
          </button>
          <button
            className={'btn ' + (confirmState.danger === false ? 'primary' : 'danger')}
            onClick={() => settleConfirm(true)}
          >
            {confirmState.okText ?? '删除'}
          </button>
        </>
      }
    >
      <p style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--text-2)' }}>{confirmState.desc}</p>
    </Modal>
  )
}
