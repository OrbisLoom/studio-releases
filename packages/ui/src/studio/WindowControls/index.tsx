import {
  WindowCloseIcon,
  WindowMaximizeIcon,
  WindowMinimizeIcon,
  WindowRestoreIcon,
} from '@orbisloom/icons';
import { memo } from 'react';

import { cn } from '../../utils/cn';
import type { DesktopPlatform } from '../../utils/platform';

export interface WindowControlsProps {
  /** Target OS chrome style. */
  platform: Exclude<DesktopPlatform, 'web'>;
  /** Whether the window is currently maximized (switches Maximize -> Restore icon). */
  maximized?: boolean;
  /** Whether the window is currently in native fullscreen (collapses macOS traffic-light spacer). */
  fullScreen?: boolean;
  /** Whether the OS window currently has focus (subtly dims chrome when unfocused). */
  focused?: boolean;
  /** Visual container style: `pill` matches Studio floating glass islands; `flush` fits solid titlebars. */
  variant?: 'pill' | 'flush';
  /**
   * Renders visual macOS traffic-light preview dots (for Web preview / Workbench docs).
   * In real Electron on macOS (`titleBarStyle: 'hiddenInset'`), leave false so native OS
   * traffic lights occupy the reserved inset without doubling.
   */
  showMacPreviewLights?: boolean;
  /** Localized button labels for accessibility & hover tooltips. */
  labels?: {
    minimize?: string;
    maximize?: string;
    restore?: string;
    close?: string;
  };
  onMinimize?: () => void;
  onToggleMaximize?: () => void;
  onClose?: () => void;
  className?: string;
}

/**
 * Cross-platform Desktop Shell window controls (`macOS` / `Windows` / `Linux`).
 *
 * - **macOS (`darwin`)**: Reserves exact safe-area inset for native `hiddenInset`
 *   traffic lights (automatically collapsing in fullscreen), with optional preview dots
 *   for browser/Workbench simulation.
 * - **Windows (`win32`)**: Fluent-aligned Minimize / Maximize-Restore / Crimson-Close
 *   buttons inside a specular frosted glass pill (or flush titlebar strip).
 * - **Linux (`linux`)**: Adwaita/GNOME-aligned circular hover controls inside a matching
 *   frosted glass pill.
 */
export const WindowControls = memo(function WindowControls({
  platform,
  maximized = false,
  fullScreen = false,
  focused = true,
  variant = 'pill',
  showMacPreviewLights = false,
  labels,
  onMinimize,
  onToggleMaximize,
  onClose,
  className,
}: WindowControlsProps) {
  const minLabel = labels?.minimize ?? 'Minimize';
  const maxLabel = maximized ? (labels?.restore ?? 'Restore') : (labels?.maximize ?? 'Maximize');
  const closeLabel = labels?.close ?? 'Close';

  if (platform === 'darwin') {
    if (fullScreen) return null;

    if (!showMacPreviewLights) {
      // Reserve exact safe-area width for macOS native hiddenInset traffic lights (x: 16, y: 24)
      return <div aria-hidden="true" className={cn('w-[74px] h-10 shrink-0 pointer-events-none', className)} />;
    }

    return (
      <div
        className={cn(
          'ol-window-controls ol-app-no-drag inline-flex items-center gap-2 pl-2 pr-3 h-10 shrink-0 group/mac',
          className,
        )}
        aria-label="Window Controls"
      >
        <button
          type="button"
          aria-label={closeLabel}
          title={closeLabel}
          onClick={onClose}
          className={cn(
            'size-3 rounded-full border transition-colors cursor-pointer flex items-center justify-center p-0',
            focused
              ? 'bg-[#ff5f57] border-[#e0443e]/80'
              : 'bg-ol-bg-overlay-active border-ol-border-l2 group-hover/mac:bg-[#ff5f57] group-hover/mac:border-[#e0443e]/80',
          )}
        >
          <WindowCloseIcon
            size={7}
            className="text-[#4d0000] opacity-0 group-hover/mac:opacity-100 transition-opacity"
          />
        </button>
        <button
          type="button"
          aria-label={minLabel}
          title={minLabel}
          onClick={onMinimize}
          className={cn(
            'size-3 rounded-full border transition-colors cursor-pointer flex items-center justify-center p-0',
            focused
              ? 'bg-[#febc2e] border-[#d89e24]/80'
              : 'bg-ol-bg-overlay-active border-ol-border-l2 group-hover/mac:bg-[#febc2e] group-hover/mac:border-[#d89e24]/80',
          )}
        >
          <WindowMinimizeIcon
            size={7}
            className="text-[#784800] opacity-0 group-hover/mac:opacity-100 transition-opacity"
          />
        </button>
        <button
          type="button"
          aria-label={maxLabel}
          title={maxLabel}
          onClick={onToggleMaximize}
          className={cn(
            'size-3 rounded-full border transition-colors cursor-pointer flex items-center justify-center p-0',
            focused
              ? 'bg-[#28c840] border-[#1aab29]/80'
              : 'bg-ol-bg-overlay-active border-ol-border-l2 group-hover/mac:bg-[#28c840] group-hover/mac:border-[#1aab29]/80',
          )}
        >
          {maximized ? (
            <WindowRestoreIcon
              size={7}
              className="text-[#004d0d] opacity-0 group-hover/mac:opacity-100 transition-opacity"
            />
          ) : (
            <WindowMaximizeIcon
              size={7}
              className="text-[#004d0d] opacity-0 group-hover/mac:opacity-100 transition-opacity"
            />
          )}
        </button>
      </div>
    );
  }

  const isLinux = platform === 'linux';

  const containerCls =
    variant === 'pill'
      ? cn(
          'ol-window-controls ol-app-no-drag inline-flex items-center h-10 shrink-0 select-none overflow-hidden',
          'rounded-ol-12 border border-ol-border-l1 bg-ol-bg-float-glass-strong',
          'backdrop-blur-2xl backdrop-saturate-150 shadow-ol-200',
          isLinux ? 'px-1.5 gap-1' : 'p-0',
          !focused && 'opacity-75',
        )
      : cn(
          'ol-window-controls ol-app-no-drag inline-flex items-center h-full shrink-0 select-none',
          isLinux ? 'px-1.5 gap-1' : 'p-0',
          !focused && 'opacity-75',
        );

  const btnBase = isLinux
    ? 'size-7 rounded-full inline-flex items-center justify-center text-ol-icon-secondary hover:text-ol-icon-default hover:bg-ol-bg-overlay-hover active:scale-95 transition-all duration-100 cursor-pointer border-0 bg-transparent'
    : 'w-[38px] h-full inline-flex items-center justify-center text-ol-icon-secondary hover:text-ol-icon-default hover:bg-ol-bg-overlay-hover active:bg-ol-bg-overlay-active transition-colors duration-100 cursor-pointer border-0 bg-transparent';

  const closeCls = isLinux
    ? 'size-7 rounded-full inline-flex items-center justify-center text-ol-icon-secondary hover:bg-[#e81123] hover:text-white active:scale-95 transition-all duration-100 cursor-pointer border-0 bg-transparent'
    : 'w-[40px] h-full inline-flex items-center justify-center text-ol-icon-secondary hover:bg-[#e81123] hover:text-white active:bg-[#c50f1f] transition-colors duration-100 cursor-pointer border-0 bg-transparent';

  return (
    <div className={cn(containerCls, className)} role="group" aria-label="Window Controls">
      <button type="button" aria-label={minLabel} title={minLabel} onClick={onMinimize} className={btnBase}>
        <WindowMinimizeIcon size={13} />
      </button>
      <button type="button" aria-label={maxLabel} title={maxLabel} onClick={onToggleMaximize} className={btnBase}>
        {maximized ? <WindowRestoreIcon size={12} /> : <WindowMaximizeIcon size={12} />}
      </button>
      <button type="button" aria-label={closeLabel} title={closeLabel} onClick={onClose} className={closeCls}>
        <WindowCloseIcon size={13} />
      </button>
    </div>
  );
});

export interface DesktopWindowFrameProps {
  /** Renders a crisp 1px inset perimeter hairline for borderless non-maximized Windows/Linux frames. */
  active: boolean;
  focused?: boolean;
}

export const DesktopWindowFrame = memo(function DesktopWindowFrame({
  active,
  focused = true,
}: DesktopWindowFrameProps) {
  if (!active) return null;
  return (
    <div
      aria-hidden="true"
      className={cn(
        'fixed inset-0 z-[80] pointer-events-none border transition-colors duration-150',
        focused ? 'border-ol-border-l2' : 'border-ol-border-l1/60',
      )}
    />
  );
});
