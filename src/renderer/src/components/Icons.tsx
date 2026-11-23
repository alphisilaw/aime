import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 16, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    ...props
  }
}

export function PlusIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function AssistantIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="8" r="3.2" />
      <path d="M5.5 19.5c.9-3.1 3.4-4.8 6.5-4.8s5.6 1.7 6.5 4.8" />
    </svg>
  )
}

export function EmployeeIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.2" y="7.5" width="17.6" height="12" rx="2.2" />
      <path d="M9 7.5V6a1.8 1.8 0 0 1 1.8-1.8h2.4A1.8 1.8 0 0 1 15 6v1.5" />
      <path d="M3.2 12.4h17.6M10.2 12.4v1.8h3.6v-1.8" />
    </svg>
  )
}

export function SkillIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M9 4.5a2 2 0 0 1 4 0v1a1 1 0 0 0 1 1h3.5a1 1 0 0 1 1 1V11a1 1 0 0 1-1 1h-1a2 2 0 0 0 0 4h1a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H14a1 1 0 0 1-1-1v-1a2 2 0 0 0-4 0v1a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V17a1 1 0 0 1 1-1h1a2 2 0 0 0 0-4h-1a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1H8a1 1 0 0 0 1-1z" />
    </svg>
  )
}

export function ClockIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 1.8" />
    </svg>
  )
}

export function LibraryIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10v16H5.5A1.5 1.5 0 0 1 4 18.5z" />
      <path d="M10 4h8.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H10" />
      <path d="M13 8h4M13 11.5h4" />
    </svg>
  )
}

export function MoreIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function SearchIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 3.5 3.5" />
    </svg>
  )
}

export function ShareIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M14 4h6v6" />
      <path d="M20 4l-8.5 8.5" />
      <path d="M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5" />
    </svg>
  )
}

export function EditIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17z" />
      <path d="M13.5 6.5 17 10" />
    </svg>
  )
}

export function SettingsIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 8.5h9M17.5 8.5H20M4 15.5h3.5M12 15.5h8" />
      <circle cx="15.2" cy="8.5" r="2.1" />
      <circle cx="9.6" cy="15.5" r="2.1" />
    </svg>
  )
}

export function SendIcon(p: IconProps) {
  return (
    <svg {...base(p)} strokeWidth={2}>
      <path d="M12 19V6" />
      <path d="m6 12 6-6 6 6" />
    </svg>
  )
}

export function StopIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="8" y="8" width="8" height="8" rx="1.6" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function MicIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="9.2" y="3.5" width="5.6" height="10" rx="2.8" />
      <path d="M5.8 11.5a6.2 6.2 0 0 0 12.4 0M12 17.7V20.5" />
    </svg>
  )
}

export function ChevronDown(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="m6 9.5 6 6 6-6" />
    </svg>
  )
}

export function ChevronRight(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="m9.5 6 6 6-6 6" />
    </svg>
  )
}

export function CloseIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}

export function FileIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M13.5 3.5H7a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8.5z" />
      <path d="M13.5 3.5v5h5" />
    </svg>
  )
}

export function FolderIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M3.5 7.5a1.5 1.5 0 0 1 1.5-1.5h4l1.8 2h7.7a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 18.5 19H5a1.5 1.5 0 0 1-1.5-1.5z" />
    </svg>
  )
}

export function TrashIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M4.5 7h15M9.5 7V4.8c0-.7.5-1.3 1.2-1.3h2.6c.7 0 1.2.6 1.2 1.3V7" />
      <path d="M6.5 7l.8 12.2c0 .7.6 1.3 1.3 1.3h6.8c.7 0 1.3-.6 1.3-1.3L17.5 7" />
    </svg>
  )
}

export function CheckIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  )
}

export function SparkIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 3.5 13.7 9l5.5 1.7-5.5 1.7L12 18l-1.7-5.6L4.8 10.7 10.3 9z" />
    </svg>
  )
}

export function BoltIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M13.5 3 6 13.5h5l-1 7.5L18 10.5h-5z" />
    </svg>
  )
}

export function RefreshIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.3" />
      <path d="M20 4v4.5h-4.5" />
    </svg>
  )
}

export function PanelRightIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M15 4.5v15" />
    </svg>
  )
}

export function PinIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M9 3.5h6l-1 5.5 3.5 3.2H6.5L10 9z" />
      <path d="M12 12.2V20.5" />
    </svg>
  )
}

export function AimeMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="brand-mark">
      <path
        d="M12 4.2 5 19.6h3.6l1.3-3.1h4.2l1.3 3.1H19L12 4.2Z"
        fill="currentColor"
        stroke="none"
      />
      <circle cx="12" cy="13.6" r="1.9" fill="#fff" />
      <circle cx="12" cy="13.6" r="0.85" fill="currentColor" opacity="0.55" />
    </svg>
  )
}

export function ShieldIcon(p: IconProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 3.5l6.5 2.6v4.6c0 4.2-2.7 7.9-6.5 9.3-3.8-1.4-6.5-5.1-6.5-9.3V6.1z" />
      <path d="M9.3 12.1l1.9 1.9 3.5-3.7" />
    </svg>
  )
}
