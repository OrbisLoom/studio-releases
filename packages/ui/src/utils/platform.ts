export type DesktopPlatform = 'darwin' | 'win32' | 'linux' | 'web';

let platformOverride: DesktopPlatform | null = null;

/**
 * Allows the host app (e.g. Electron preload or `?shell=` preview) to override
 * platform detection for OS-specific shortcut formatting (`⌘` vs `Ctrl+`).
 */
export function setPlatformOverride(platform: DesktopPlatform | null): void {
  platformOverride = platform;
}

export function detectPlatform(explicit?: DesktopPlatform): DesktopPlatform {
  if (explicit) return explicit;
  if (platformOverride) return platformOverride;

  if (typeof window !== 'undefined') {
    const desk = (window as unknown as { orbisDesktop?: { platform?: string } }).orbisDesktop;
    if (desk?.platform === 'darwin' || desk?.platform === 'win32' || desk?.platform === 'linux') {
      return desk.platform;
    }
  }

  if (typeof navigator !== 'undefined') {
    const uaDataPlatform = (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform;
    const raw = (uaDataPlatform || navigator.platform || navigator.userAgent || '').toLowerCase();
    if (raw.includes('mac') || raw.includes('darwin')) return 'darwin';
    if (raw.includes('win')) return 'win32';
    if (raw.includes('linux')) return 'linux';
  }
  return 'web';
}

export function isMacPlatform(explicit?: DesktopPlatform): boolean {
  return detectPlatform(explicit) === 'darwin';
}

/**
 * Formats a canonical shortcut string (e.g. `Ctrl+K`, `Ctrl+Shift+Z`, `Ctrl+\`)
 * into native macOS glyph notation (`⌘K`, `⇧⌘Z`, `⌘\`) on macOS, while keeping
 * readable `Ctrl+...` notation on Windows, Linux, and Web.
 */
export function formatShortcut(shortcut: string, explicit?: DesktopPlatform): string {
  if (!shortcut) return shortcut;
  if (!isMacPlatform(explicit)) return shortcut;

  const parts = shortcut.split('+').map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return shortcut;

  const modifiers: string[] = [];
  let key = '';
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmd' || lower === 'meta' || lower === 'mod') {
      if (!modifiers.includes('⌘')) modifiers.push('⌘');
    } else if (lower === 'shift') {
      if (!modifiers.includes('⇧')) modifiers.push('⇧');
    } else if (lower === 'alt' || lower === 'option') {
      if (!modifiers.includes('⌥')) modifiers.push('⌥');
    } else {
      key = part;
    }
  }

  // macOS canonical modifier order: ⌃ ⌥ ⇧ ⌘
  const order = ['⌃', '⌥', '⇧', '⌘'];
  modifiers.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return `${modifiers.join('')}${key}`;
}
