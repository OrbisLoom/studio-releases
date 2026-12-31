import { type DesktopPlatform, setPlatformOverride, toast } from '@orbisloom/ui';
import { useCallback, useEffect, useState } from 'react';

import type { DesktopUpdateState, DesktopWindowState } from '../host/daemonClient';

export interface DesktopShellController {
  /** True inside Electron Desktop Shell (or when `?shell=win32|darwin|linux` preview query is set). */
  isDesktop: boolean;
  /** True when simulating an OS desktop shell in a normal browser via `?shell=`. */
  isSimulated: boolean;
  /** Active OS platform. */
  platform: DesktopPlatform;
  /** `custom` renders integrated OrbisLoom frameless chrome; `native` defers to OS window frame. */
  frameMode: 'custom' | 'native';
  /** Convenience: `isDesktop && frameMode === 'custom'`. */
  customChrome: boolean;
  maximized: boolean;
  fullScreen: boolean;
  focused: boolean;
  updateState: DesktopUpdateState | null;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  checkForUpdates: () => Promise<void>;
  applyUpdate: () => Promise<void>;
}

function readSimulatedPlatform(): Exclude<DesktopPlatform, 'web'> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('shell');
    if (raw === 'darwin' || raw === 'mac' || raw === 'macos') return 'darwin';
    if (raw === 'win32' || raw === 'win' || raw === 'windows') return 'win32';
    if (raw === 'linux') return 'linux';
  } catch {
    // ignore URL parse issues
  }
  return null;
}

/**
 * Bridges Electron's cross-platform Desktop Shell (`window.orbisDesktop`) into React:
 * - Syncs window state (`maximized`, `fullScreen`, `focused`, `platform`, `frameMode`)
 * - Syncs OrbisLoom Light/Dark theme to Electron `nativeTheme` + window backgroundColor
 * - Updates `@orbisloom/ui` platform shortcut formatting (`⌘` on macOS vs `Ctrl+` on Win/Linux)
 * - Supports `?shell=win32|darwin|linux` in Web preview for instant cross-OS visual inspection
 */
export function useDesktopShell(resolvedTheme: 'dark' | 'light'): DesktopShellController {
  const realBridge = typeof window !== 'undefined' ? window.orbisDesktop : undefined;
  const simulatedPlatform = !realBridge ? readSimulatedPlatform() : null;
  const isSimulated = Boolean(simulatedPlatform);
  const isDesktop = Boolean(realBridge || simulatedPlatform);

  const initialPlatform: DesktopPlatform =
    realBridge?.platform ?? simulatedPlatform ?? 'web';

  const [state, setState] = useState<DesktopWindowState>({
    platform: initialPlatform === 'web' ? 'win32' : initialPlatform,
    frameMode: 'custom',
    maximized: false,
    fullScreen: false,
    focused: true,
  });
  const [updateState, setUpdateState] = useState<DesktopUpdateState | null>(null);

  // Keep global UI shortcut formatter aligned with detected/simulated OS
  useEffect(() => {
    setPlatformOverride(isDesktop ? state.platform : null);
    return () => setPlatformOverride(null);
  }, [isDesktop, state.platform]);

  // Subscribe to real Electron main-process window state updates
  useEffect(() => {
    if (!realBridge) return;
    let cancelled = false;

    if (realBridge.getWindowState) {
      void realBridge
        .getWindowState()
        .then((next) => {
          if (!cancelled && next) setState(next);
        })
        .catch(() => {});
    }

    const unsub = realBridge.onWindowStateChange?.((next) => {
      if (!cancelled && next) setState(next);
    });

    if (realBridge.getUpdateState) {
      void realBridge
        .getUpdateState()
        .then((next) => {
          if (!cancelled && next) setUpdateState(next);
        })
        .catch(() => {});
    }

    const unsubUpdate = realBridge.onUpdateStateChange?.((next) => {
      if (!cancelled && next) setUpdateState(next);
    });

    return () => {
      cancelled = true;
      unsub?.();
      unsubUpdate?.();
    };
  }, [realBridge]);

  // Keep Electron native chrome / dialogs / cold-boot background aligned with UI theme
  useEffect(() => {
    void realBridge?.setTheme?.(resolvedTheme);
  }, [realBridge, resolvedTheme]);

  // Track browser focus in simulated preview mode
  useEffect(() => {
    if (!isSimulated) return;
    const onFocus = () => setState((s) => ({ ...s, focused: true }));
    const onBlur = () => setState((s) => ({ ...s, focused: false }));
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
    };
  }, [isSimulated]);

  const minimize = useCallback(() => {
    if (realBridge?.minimizeWindow) {
      void realBridge.minimizeWindow();
    } else if (isSimulated) {
      toast.info('Window minimized (Desktop preview)');
    }
  }, [realBridge, isSimulated]);

  const toggleMaximize = useCallback(() => {
    if (realBridge?.toggleMaximizeWindow) {
      void realBridge.toggleMaximizeWindow();
    } else if (isSimulated) {
      setState((s) => ({ ...s, maximized: !s.maximized }));
    }
  }, [realBridge, isSimulated]);

  const close = useCallback(() => {
    if (realBridge?.closeWindow) {
      void realBridge.closeWindow();
    } else if (isSimulated) {
      toast.info('Window close requested (Desktop preview)');
    }
  }, [realBridge, isSimulated]);

  const checkForUpdates = useCallback(async () => {
    if (!realBridge?.checkForUpdates) return;
    const next = await realBridge.checkForUpdates();
    if (next) {
      setUpdateState(next);
      if (next.phase === 'up-to-date') {
        toast.success(`当前已是最新版本 (v${next.currentVersion})`);
      } else if (next.phase === 'error' && next.error) {
        toast.error(`检查更新失败：${next.error}`);
      }
    }
  }, [realBridge]);

  const applyUpdate = useCallback(async () => {
    if (!realBridge?.applyUpdate) return;
    const res = await realBridge.applyUpdate();
    if (!res.ok && res.error) {
      toast.error(`应用更新失败：${res.error}`);
    }
  }, [realBridge]);

  const platform: DesktopPlatform = isDesktop ? state.platform : 'web';
  const customChrome = isDesktop && state.frameMode === 'custom';

  return {
    isDesktop,
    isSimulated,
    platform,
    frameMode: state.frameMode,
    customChrome,
    maximized: state.maximized,
    fullScreen: state.fullScreen,
    focused: state.focused,
    updateState,
    minimize,
    toggleMaximize,
    close,
    checkForUpdates,
    applyUpdate,
  };
}
