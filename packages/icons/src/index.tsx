import { forwardRef, type ReactNode, type SVGProps } from 'react';

export interface IconProps extends SVGProps<SVGSVGElement> {
  /** Pixel size for both width and height (defaults to 16) */
  size?: number | string;
  /** Stroke width (defaults to 1.45) */
  strokeWidth?: number;
}

export function createIcon(displayName: string, body: ReactNode) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(
    ({ size = 16, strokeWidth = 1.45, className, ...props }, ref) => (
      <svg
        ref={ref}
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className={className}
        {...props}
      >
        {body}
      </svg>
    ),
  );
  Icon.displayName = displayName;
  return Icon;
}

// ── Brand & Workspaces ───────────────────────────────────────────────────────
export const OrbisMarkIcon = createIcon(
  'OrbisMarkIcon',
  <>
    <circle cx="8" cy="8" r="5.5" />
    <ellipse cx="8" cy="8" rx="7" ry="2.6" transform="rotate(-24 8 8)" />
    <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
  </>,
);

export const WorldIcon = createIcon(
  'WorldIcon',
  <>
    <circle cx="8" cy="8" r="5.75" />
    <ellipse cx="8" cy="8" rx="2.7" ry="5.75" />
    <path d="M2.5 8h11" />
  </>,
);

export const LoomGraphIcon = createIcon(
  'LoomGraphIcon',
  <>
    <circle cx="3.2" cy="4.2" r="1.7" />
    <circle cx="3.2" cy="11.8" r="1.7" />
    <circle cx="12.8" cy="8" r="1.9" />
    <path d="M4.9 4.7C8 5.2 8.2 7.5 10.9 7.8" />
    <path d="M4.9 11.3C8 10.8 8.2 8.5 10.9 8.2" />
  </>,
);

export const ForgeIcon = createIcon(
  'ForgeIcon',
  <>
    <path d="M8 2.2 13 5v6l-5 2.8L3 11V5l5-2.8Z" />
    <path d="M8 13.8V8M13 5 8 8 3 5" />
  </>,
);

export const CastIcon = createIcon(
  'CastIcon',
  <>
    <circle cx="8" cy="4.8" r="2.3" />
    <path d="M3.5 13.3c.6-2.5 2.2-3.8 4.5-3.8s3.9 1.3 4.5 3.8" />
  </>,
);

export const CodeIcon = createIcon(
  'CodeIcon',
  <>
    <path d="m5.3 4.5-3 3.5 3 3.5" />
    <path d="m10.7 4.5 3 3.5-3 3.5" />
    <path d="m9 3.2-2 9.6" />
  </>,
);

// ── Playback & Simulation ────────────────────────────────────────────────────
export const PlayIcon = createIcon(
  'PlayIcon',
  <path d="M5 3.3 12.6 8 5 12.7V3.3Z" fill="currentColor" strokeLinejoin="round" />,
);

export const PauseIcon = createIcon(
  'PauseIcon',
  <>
    <rect x="4.2" y="3.2" width="2.4" height="9.6" rx="0.8" fill="currentColor" stroke="none" />
    <rect x="9.4" y="3.2" width="2.4" height="9.6" rx="0.8" fill="currentColor" stroke="none" />
  </>,
);

export const StepForwardIcon = createIcon(
  'StepForwardIcon',
  <>
    <path d="M3.5 3.8 9.2 8l-5.7 4.2V3.8Z" fill="currentColor" />
    <path d="M11.8 3.6v8.8" />
  </>,
);

export const UndoIcon = createIcon(
  'UndoIcon',
  <>
    <path d="M4.2 6.2H10a3.3 3.3 0 0 1 0 6.6H7.2" />
    <path d="M6.4 3.8 4 6.2l2.4 2.4" />
  </>,
);

export const RedoIcon = createIcon(
  'RedoIcon',
  <>
    <path d="M11.8 6.2H6a3.3 3.3 0 0 0 0 6.6h2.8" />
    <path d="M9.6 3.8 12 6.2 9.6 8.6" />
  </>,
);

// ── 3D Primitives & Scene ────────────────────────────────────────────────────
export const BoxIcon = createIcon(
  'BoxIcon',
  <>
    <path d="M8 2.2 13.2 5v6L8 13.8 2.8 11V5L8 2.2Z" />
    <path d="M8 8v5.8M13.2 5 8 8 2.8 5" />
  </>,
);

export const SphereIcon = createIcon(
  'SphereIcon',
  <>
    <circle cx="8" cy="8" r="5.6" />
    <path d="M3 9.2c1.6 1.2 8.4 1.2 10 0" />
    <path d="M8 2.4c1.8 1.8 1.8 9.4 0 11.2" />
  </>,
);

export const CylinderIcon = createIcon(
  'CylinderIcon',
  <>
    <ellipse cx="8" cy="4.2" rx="4.5" ry="1.8" />
    <path d="M3.5 4.2v7.6c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8V4.2" />
  </>,
);

export const ConeIcon = createIcon(
  'ConeIcon',
  <>
    <path d="M8 2.4 12.6 11.8c0 1-2.1 1.7-4.6 1.7s-4.6-.7-4.6-1.7L8 2.4Z" />
    <ellipse cx="8" cy="11.8" rx="4.6" ry="1.5" />
  </>,
);

export const TorusIcon = createIcon(
  'TorusIcon',
  <>
    <circle cx="8" cy="8" r="5.5" />
    <circle cx="8" cy="8" r="2.2" />
  </>,
);

export const LayersIcon = createIcon(
  'LayersIcon',
  <>
    <path d="m8 2.5 5.5 3L8 8.5 2.5 5.5 8 2.5Z" />
    <path d="m2.5 8.2 5.5 3 5.5-3" />
    <path d="m2.5 10.9 5.5 3 5.5-3" />
  </>,
);

export const EyeIcon = createIcon(
  'EyeIcon',
  <>
    <path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4Z" />
    <circle cx="8" cy="8" r="1.8" />
  </>,
);

export const EyeOffIcon = createIcon(
  'EyeOffIcon',
  <>
    <path d="M2.2 2.2 13.8 13.8" />
    <path d="M6.4 4.2A6.5 6.5 0 0 1 8 4c3.9 0 6.2 4 6.2 4a10.6 10.6 0 0 1-2 2.4" />
    <path d="M9.7 11.7A6.5 6.5 0 0 1 8 12c-3.9 0-6.2-4-6.2-4a10.6 10.6 0 0 1 2.2-2.6" />
  </>,
);

export const LockIcon = createIcon(
  'LockIcon',
  <>
    <rect x="3.4" y="7.2" width="9.2" height="6.4" rx="1.6" />
    <path d="M5.4 7.2V5.3a2.6 2.6 0 0 1 5.2 0v1.9" />
  </>,
);

export const UnlockIcon = createIcon(
  'UnlockIcon',
  <>
    <rect x="3.4" y="7.2" width="9.2" height="6.4" rx="1.6" />
    <path d="M5.4 7.2V5.3a2.6 2.6 0 0 1 4.9-1.2" />
  </>,
);

// ── AI, Lovart, Media & Agents ───────────────────────────────────────────────
export const SparklesIcon = createIcon(
  'SparklesIcon',
  <>
    <path d="m8 1.8 1.2 3.8L13 6.8 9.2 8 8 11.8 6.8 8 3 6.8l3.8-1.2L8 1.8Z" />
    <path d="m12.8 10.6.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5.5-1.5Z" />
  </>,
);

export const ImageIcon = createIcon(
  'ImageIcon',
  <>
    <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.8" />
    <circle cx="5.7" cy="6.1" r="1.1" />
    <path d="m13.5 10.5-3.1-3-3.6 3.5-1.5-1.4-2.8 2.8" />
  </>,
);

export const VideoIcon = createIcon(
  'VideoIcon',
  <>
    <rect x="1.8" y="3.8" width="8.8" height="8.4" rx="1.6" />
    <path d="m10.6 6.7 3.6-2v6.6l-3.6-2" />
  </>,
);

export const TerminalIcon = createIcon(
  'TerminalIcon',
  <>
    <rect x="2" y="2.8" width="12" height="10.4" rx="1.8" />
    <path d="m4.8 6.2 2.1 1.8-2.1 1.8" />
    <path d="M8.4 9.8h2.8" />
  </>,
);

export const BotIcon = createIcon(
  'BotIcon',
  <>
    <rect x="2.6" y="4.5" width="10.8" height="8.5" rx="2.2" />
    <path d="M8 2v2.5" />
    <circle cx="6" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="10" cy="8.5" r="0.9" fill="currentColor" stroke="none" />
    <path d="M6.2 11h3.6" />
  </>,
);

export const CameraIcon = createIcon(
  'CameraIcon',
  <>
    <path d="M2.2 5.4A1.4 1.4 0 0 1 3.6 4h1.7l1-1.4h3.4l1 1.4h1.7a1.4 1.4 0 0 1 1.4 1.4v6.2A1.4 1.4 0 0 1 12.4 13H3.6a1.4 1.4 0 0 1-1.4-1.4V5.4Z" />
    <circle cx="8" cy="8.4" r="2.2" />
  </>,
);

export const PlugIcon = createIcon(
  'PlugIcon',
  <>
    <path d="M6 2.2v3M10 2.2v3" />
    <path d="M4.2 5.2h7.6v2.1a3.8 3.8 0 0 1-7.6 0V5.2Z" />
    <path d="M8 11.1v2.7" />
  </>,
);

// ── Common Controls & Navigation ─────────────────────────────────────────────
export const PlusIcon = createIcon(
  'PlusIcon',
  <>
    <path d="M8 3.2v9.6" />
    <path d="M3.2 8h9.6" />
  </>,
);

export const MinusIcon = createIcon('MinusIcon', <path d="M3.2 8h9.6" />);

export const CloseIcon = createIcon(
  'CloseIcon',
  <>
    <path d="m4 4 8 8" />
    <path d="m12 4-8 8" />
  </>,
);

export const CheckIcon = createIcon('CheckIcon', <path d="m3.4 8.4 3 3 6.2-6.6" />);

export const ChevronDownIcon = createIcon('ChevronDownIcon', <path d="m4.2 6.2 3.8 3.8 3.8-3.8" />);
export const ChevronRightIcon = createIcon('ChevronRightIcon', <path d="m6.2 4.2 3.8 3.8-3.8 3.8" />);
export const ChevronLeftIcon = createIcon('ChevronLeftIcon', <path d="m9.8 4.2-3.8 3.8 3.8 3.8" />);

export const SearchIcon = createIcon(
  'SearchIcon',
  <>
    <circle cx="7.2" cy="7.2" r="4.4" />
    <path d="m10.5 10.5 3.1 3.1" />
  </>,
);

export const FolderIcon = createIcon(
  'FolderIcon',
  <path d="M2.2 4.4A1.2 1.2 0 0 1 3.4 3.2h3l1.3 1.5h4.9a1.2 1.2 0 0 1 1.2 1.2v5.7a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V4.4Z" />,
);

export const RefreshIcon = createIcon(
  'RefreshIcon',
  <>
    <path d="M13.2 8A5.2 5.2 0 1 1 11.7 4.3" />
    <path d="M13.2 2.8v2.7h-2.7" />
  </>,
);

export const TrashIcon = createIcon(
  'TrashIcon',
  <>
    <path d="M3 4.4h10" />
    <path d="M6.2 4.4V3a.8.8 0 0 1 .8-.8h2a.8.8 0 0 1 .8.8v1.4" />
    <path d="M4.4 4.4 5 12.6a1.1 1.1 0 0 0 1.1 1h3.8a1.1 1.1 0 0 0 1.1-1l.6-8.2" />
  </>,
);

export const CopyIcon = createIcon(
  'CopyIcon',
  <>
    <rect x="5.4" y="5.4" width="8" height="8" rx="1.4" />
    <path d="M10.6 5.4V3.8A1.2 1.2 0 0 0 9.4 2.6H3.8A1.2 1.2 0 0 0 2.6 3.8v5.6a1.2 1.2 0 0 0 1.2 1.2h1.6" />
  </>,
);

export const ExternalLinkIcon = createIcon(
  'ExternalLinkIcon',
  <>
    <path d="M9.4 2.8h3.8v3.8" />
    <path d="m13.2 2.8-5.8 5.8" />
    <path d="M11.6 9.4v2.6a1.2 1.2 0 0 1-1.2 1.2H4a1.2 1.2 0 0 1-1.2-1.2V5.6A1.2 1.2 0 0 1 4 4.4h2.6" />
  </>,
);

export const SidebarLeftIcon = createIcon(
  'SidebarLeftIcon',
  <>
    <rect x="2" y="2.8" width="12" height="10.4" rx="1.6" />
    <path d="M6 2.8v10.4" />
  </>,
);

export const SidebarRightIcon = createIcon(
  'SidebarRightIcon',
  <>
    <rect x="2" y="2.8" width="12" height="10.4" rx="1.6" />
    <path d="M10 2.8v10.4" />
  </>,
);

export const SlidersIcon = createIcon(
  'SlidersIcon',
  <>
    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    <circle cx="5.5" cy="4.5" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="10.5" cy="8" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="6.5" cy="11.5" r="1.4" fill="currentColor" stroke="none" />
  </>,
);

export const SunIcon = createIcon(
  'SunIcon',
  <>
    <circle cx="8" cy="8" r="2.8" />
    <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
  </>,
);

export const MoonIcon = createIcon(
  'MoonIcon',
  <path d="M12.8 9.6A5.2 5.2 0 0 1 6.4 3.2 5.4 5.4 0 1 0 12.8 9.6Z" />,
);

export const MonitorIcon = createIcon(
  'MonitorIcon',
  <>
    <rect x="2" y="2.8" width="12" height="8.2" rx="1.4" />
    <path d="M5.6 13.4h4.8M8 11v2.4" />
  </>,
);

export const StarIcon = createIcon(
  'StarIcon',
  <path d="m8 2.2 1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 10.9l-3.4 1.8.7-3.8-2.8-2.7 3.8-.5L8 2.2Z" />,
);

export const AlertTriangleIcon = createIcon(
  'AlertTriangleIcon',
  <>
    <path d="M7.1 2.9a1 1 0 0 1 1.8 0l5 8.8a1 1 0 0 1-.9 1.5H3a1 1 0 0 1-.9-1.5l5-8.8Z" />
    <path d="M8 6.4v3" />
    <circle cx="8" cy="11.2" r="0.6" fill="currentColor" stroke="none" />
  </>,
);

export const CheckCircleIcon = createIcon(
  'CheckCircleIcon',
  <>
    <circle cx="8" cy="8" r="5.75" />
    <path d="m5.5 8.2 1.7 1.7 3.4-3.7" />
  </>,
);

export const PaletteIcon = createIcon(
  'PaletteIcon',
  <>
    <path d="M8 2.2a5.8 5.8 0 1 0 0 11.6h.8a1.4 1.4 0 0 0 1.1-2.3 1.4 1.4 0 0 1 1.1-2.2h1.2a1.6 1.6 0 0 0 1.6-1.6A5.5 5.5 0 0 0 8 2.2Z" />
    <circle cx="5.5" cy="7" r="0.7" fill="currentColor" stroke="none" />
    <circle cx="8" cy="5.2" r="0.7" fill="currentColor" stroke="none" />
    <circle cx="10.6" cy="6.6" r="0.7" fill="currentColor" stroke="none" />
  </>,
);

export const SaveIcon = createIcon(
  'SaveIcon',
  <>
    <path d="M3.2 2.4h7.8l2.6 2.6v7.6a1 1 0 0 1-1 1H3.4a1 1 0 0 1-1-1V3.4a1 1 0 0 1 .8-1Z" />
    <path d="M5.4 2.4v3.4h4.8V2.4" />
    <rect x="5" y="9" width="6" height="4.6" rx="0.6" />
  </>,
);

export const CommandIcon = createIcon(
  'CommandIcon',
  <path d="M5.5 5.5A1.7 1.7 0 1 1 5.5 2a1.7 1.7 0 0 1 1.7 1.7v8.6A1.7 1.7 0 1 1 5.5 14a1.7 1.7 0 0 1-1.7-1.7M10.5 5.5A1.7 1.7 0 1 0 10.5 2a1.7 1.7 0 0 0-1.7 1.7v8.6A1.7 1.7 0 1 0 10.5 14a1.7 1.7 0 0 0 1.7-1.7M3.8 5.5h8.4M3.8 10.5h8.4" />,
);

export const HistoryIcon = createIcon(
  'HistoryIcon',
  <>
    <path d="M2.6 8A5.4 5.4 0 1 0 4.3 4.1" />
    <path d="M2.6 2.8v2.8h2.8" />
    <path d="M8 5.2V8l2 1.2" />
  </>,
);

export const GitBranchIcon = createIcon(
  'GitBranchIcon',
  <>
    <circle cx="4.6" cy="3.8" r="1.6" />
    <circle cx="4.6" cy="12.2" r="1.6" />
    <circle cx="11.4" cy="5.2" r="1.6" />
    <path d="M4.6 5.4v5.2" />
    <path d="M11.4 6.8a3.2 3.2 0 0 1-3.2 3.2H4.6" />
  </>,
);

export const PackageIcon = createIcon(
  'PackageIcon',
  <>
    <path d="M8 2.2 13.4 5v6L8 13.8 2.6 11V5L8 2.2Z" />
    <path d="M8 13.8V8M13.4 5 8 8 2.6 5M5.3 3.6l5.4 2.8" />
  </>,
);

export const DatabaseIcon = createIcon(
  'DatabaseIcon',
  <>
    <ellipse cx="8" cy="4.2" rx="5" ry="1.8" />
    <path d="M3 4.2v7.6c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V4.2" />
    <path d="M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8" />
  </>,
);

export const WorkflowIcon = createIcon(
  'WorkflowIcon',
  <>
    <rect x="2" y="2.6" width="4.2" height="4.2" rx="1" />
    <rect x="9.8" y="2.6" width="4.2" height="4.2" rx="1" />
    <rect x="5.9" y="9.4" width="4.2" height="4.2" rx="1" />
    <path d="M6.2 4.7h3.6M4.1 6.8v2c0 1 .8 1.8 1.8 1.8M11.9 6.8v2c0 1-.8 1.8-1.8 1.8" />
  </>,
);

export const DiceIcon = createIcon(
  'DiceIcon',
  <>
    <rect x="2.4" y="2.4" width="11.2" height="11.2" rx="2" />
    <circle cx="5.6" cy="5.6" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="10.4" cy="5.6" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="8" cy="8" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="5.6" cy="10.4" r="0.8" fill="currentColor" stroke="none" />
    <circle cx="10.4" cy="10.4" r="0.8" fill="currentColor" stroke="none" />
  </>,
);

export const UploadIcon = createIcon(
  'UploadIcon',
  <>
    <path d="M8 10.6V3.2" />
    <path d="m5.2 6 2.8-2.8L10.8 6" />
    <path d="M2.6 10.6v1.6a1.2 1.2 0 0 0 1.2 1.2h8.4a1.2 1.2 0 0 0 1.2-1.2v-1.6" />
  </>,
);

export const StopIcon = createIcon(
  'StopIcon',
  <rect x="3.8" y="3.8" width="8.4" height="8.4" rx="1.4" fill="currentColor" stroke="none" />,
);

export const ForkIcon = createIcon(
  'ForkIcon',
  <>
    <circle cx="4.5" cy="3.6" r="1.4" />
    <circle cx="11.5" cy="3.6" r="1.4" />
    <circle cx="8" cy="12.4" r="1.4" />
    <path d="M4.5 5v1.6A2.2 2.2 0 0 0 6.7 8.8h2.6a2.2 2.2 0 0 0 2.2-2.2V5M8 8.8V11" />
  </>,
);

export const MoveIcon = createIcon(
  'MoveIcon',
  <>
    <path d="M8 2.2v11.6M2.2 8h11.6" />
    <path d="m6.2 4 1.8-1.8L9.8 4M6.2 12 8 13.8 9.8 12M4 6.2 2.2 8 4 9.8M12 6.2 13.8 8 12 9.8" />
  </>,
);

export const RotateIcon = createIcon(
  'RotateIcon',
  <>
    <path d="M13 8a5 5 0 1 1-1.5-3.5" />
    <path d="M13 2.5v2.6h-2.6" />
  </>,
);

export const ScaleIcon = createIcon(
  'ScaleIcon',
  <>
    <path d="M9.6 2.6h3.8v3.8M6.4 13.4H2.6V9.6" />
    <path d="M13.4 2.6 9.2 6.8M2.6 13.4l4.2-4.2" />
  </>,
);

export const MagnetIcon = createIcon(
  'MagnetIcon',
  <>
    <path d="M4 3v5a4 4 0 0 0 8 0V3" />
    <path d="M4 5.5h2.2M9.8 5.5H12" />
  </>,
);

export const FocusIcon = createIcon(
  'FocusIcon',
  <>
    <path d="M2.5 5.2V3.4A.9.9 0 0 1 3.4 2.5h1.8M10.8 2.5h1.8a.9.9 0 0 1 .9.9v1.8M13.5 10.8v1.8a.9.9 0 0 1-.9.9h-1.8M5.2 13.5H3.4a.9.9 0 0 1-.9-.9v-1.8" />
    <circle cx="8" cy="8" r="1.8" />
  </>,
);

export const MoreHorizontalIcon = createIcon(
  'MoreHorizontalIcon',
  <>
    <circle cx="3.8" cy="8" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="12.2" cy="8" r="1.1" fill="currentColor" stroke="none" />
  </>,
);

export const GlobeIcon = createIcon(
  'GlobeIcon',
  <>
    <circle cx="8" cy="8" r="5.6" />
    <ellipse cx="8" cy="8" rx="2.5" ry="5.6" />
    <path d="M2.8 6h10.4M2.8 10h10.4" />
  </>,
);

export const ArrowDownToLineIcon = createIcon(
  'ArrowDownToLineIcon',
  <>
    <path d="M8 2.5v7.6M5.2 7.5 8 10.3l2.8-2.8M3 13.2h10" />
  </>,
);

export const WindowMinimizeIcon = createIcon(
  'WindowMinimizeIcon',
  <path d="M3.2 8.2h9.6" strokeWidth="1.35" />,
);

export const WindowMaximizeIcon = createIcon(
  'WindowMaximizeIcon',
  <rect x="3.5" y="3.5" width="9" height="9" rx="1.2" strokeWidth="1.35" />,
);

export const WindowRestoreIcon = createIcon(
  'WindowRestoreIcon',
  <>
    <rect x="3.2" y="5" width="7.6" height="7.6" rx="1.1" strokeWidth="1.3" />
    <path d="M5.4 5V3.9a.9.9 0 0 1 .9-.9h5.8a.9.9 0 0 1 .9.9v5.8a.9.9 0 0 1-.9.9H10.8" strokeWidth="1.3" />
  </>,
);

export const WindowCloseIcon = createIcon(
  'WindowCloseIcon',
  <path d="m4.1 4.1 7.8 7.8M11.9 4.1l-7.8 7.8" strokeWidth="1.35" />,
);

export const ICON_REGISTRY = {
  orbis: OrbisMarkIcon,
  world: WorldIcon,
  loom: LoomGraphIcon,
  forge: ForgeIcon,
  cast: CastIcon,
  code: CodeIcon,
  play: PlayIcon,
  pause: PauseIcon,
  stepForward: StepForwardIcon,
  undo: UndoIcon,
  redo: RedoIcon,
  box: BoxIcon,
  sphere: SphereIcon,
  cylinder: CylinderIcon,
  cone: ConeIcon,
  torus: TorusIcon,
  layers: LayersIcon,
  eye: EyeIcon,
  eyeOff: EyeOffIcon,
  lock: LockIcon,
  unlock: UnlockIcon,
  sparkles: SparklesIcon,
  image: ImageIcon,
  video: VideoIcon,
  terminal: TerminalIcon,
  bot: BotIcon,
  camera: CameraIcon,
  plug: PlugIcon,
  plus: PlusIcon,
  minus: MinusIcon,
  close: CloseIcon,
  check: CheckIcon,
  chevronDown: ChevronDownIcon,
  chevronRight: ChevronRightIcon,
  chevronLeft: ChevronLeftIcon,
  search: SearchIcon,
  folder: FolderIcon,
  refresh: RefreshIcon,
  trash: TrashIcon,
  copy: CopyIcon,
  externalLink: ExternalLinkIcon,
  sidebarLeft: SidebarLeftIcon,
  sidebarRight: SidebarRightIcon,
  sliders: SlidersIcon,
  sun: SunIcon,
  moon: MoonIcon,
  monitor: MonitorIcon,
  star: StarIcon,
  alertTriangle: AlertTriangleIcon,
  checkCircle: CheckCircleIcon,
  palette: PaletteIcon,
  save: SaveIcon,
  command: CommandIcon,
  history: HistoryIcon,
  gitBranch: GitBranchIcon,
  package: PackageIcon,
  database: DatabaseIcon,
  workflow: WorkflowIcon,
  dice: DiceIcon,
  upload: UploadIcon,
  stop: StopIcon,
  fork: ForkIcon,
  move: MoveIcon,
  rotate: RotateIcon,
  scale: ScaleIcon,
  magnet: MagnetIcon,
  focus: FocusIcon,
  moreHorizontal: MoreHorizontalIcon,
  globe: GlobeIcon,
  arrowDownToLine: ArrowDownToLineIcon,
  windowMinimize: WindowMinimizeIcon,
  windowMaximize: WindowMaximizeIcon,
  windowRestore: WindowRestoreIcon,
  windowClose: WindowCloseIcon,
} as const;

export type IconName = keyof typeof ICON_REGISTRY;

export function OrbisIcon({ name, ...props }: IconProps & { name: IconName }) {
  const Component = ICON_REGISTRY[name];
  return <Component {...props} />;
}
