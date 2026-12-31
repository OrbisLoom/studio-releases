import {
  resolveThemeTokens,
  type OrbisThemeTokens,
  type ResolvedThemeMode,
} from '@orbisloom/design-system/theme/ts';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import {
  applyThemeToDom,
  DEFAULT_THEME_STORAGE_KEY,
  getStoredTheme,
  getSystemTheme,
  resolveTheme,
  setStoredTheme,
  type ThemeMode,
  watchSystemTheme,
} from './utils';

export interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedThemeMode;
  systemTheme: ResolvedThemeMode;
  tokens: OrbisThemeTokens;
  setTheme: (next: ThemeMode) => void;
  cycleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: ThemeMode;
  storageKey?: string;
  element?: HTMLElement | null;
}

export function ThemeProvider({
  children,
  defaultTheme = 'dark',
  storageKey = DEFAULT_THEME_STORAGE_KEY,
  element,
}: ThemeProviderProps) {
  const [systemTheme, setSystemTheme] = useState<ResolvedThemeMode>(() => getSystemTheme());
  const [theme, setThemeState] = useState<ThemeMode>(() => getStoredTheme(storageKey) ?? defaultTheme);

  const resolvedTheme = resolveTheme(theme, systemTheme);

  useEffect(() => {
    applyThemeToDom(resolvedTheme, element);
  }, [resolvedTheme, element]);

  useEffect(() => watchSystemTheme(setSystemTheme), []);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeState(next);
      setStoredTheme(next, storageKey);
    },
    [storageKey],
  );

  const cycleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : theme === 'light' ? 'auto' : 'dark');
  }, [theme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      systemTheme,
      tokens: resolveThemeTokens(resolvedTheme),
      setTheme,
      cycleTheme,
    }),
    [theme, resolvedTheme, systemTheme, setTheme, cycleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme() must be used inside <ThemeProvider>.');
  }
  return ctx;
}
