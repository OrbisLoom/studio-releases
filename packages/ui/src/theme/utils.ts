import type { ResolvedThemeMode } from '@orbisloom/design-system/theme/ts';

export type ThemeMode = 'light' | 'dark' | 'auto';

export const DEFAULT_THEME_STORAGE_KEY = 'orbisloom-theme';

export function getSystemTheme(): ResolvedThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function resolveTheme(theme: ThemeMode, systemTheme: ResolvedThemeMode = getSystemTheme()): ResolvedThemeMode {
  return theme === 'auto' ? systemTheme : theme;
}

export function getStoredTheme(storageKey = DEFAULT_THEME_STORAGE_KEY): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setStoredTheme(theme: ThemeMode, storageKey = DEFAULT_THEME_STORAGE_KEY): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, theme);
  } catch {
    // ignore storage errors
  }
}

export function applyThemeToDom(resolved: ResolvedThemeMode, element?: HTMLElement | null): void {
  if (typeof document === 'undefined') return;
  const target = element ?? document.documentElement;
  target.classList.add('ol-theme-switching');
  target.classList.toggle('dark', resolved === 'dark');
  target.dataset.theme = resolved;
  // Force style flush so all components snap atomically without mixed transition frames
  void target.offsetHeight;
  window.requestAnimationFrame(() => {
    target.classList.remove('ol-theme-switching');
  });
}

export function watchSystemTheme(onChange: (mode: ResolvedThemeMode) => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = (ev: MediaQueryListEvent) => onChange(ev.matches ? 'dark' : 'light');
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
