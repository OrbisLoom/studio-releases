import { MonitorIcon, MoonIcon, SunIcon } from '@orbisloom/icons';
import { memo } from 'react';

import { IconButton } from '../../components/IconButton';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Tooltip } from '../../components/Tooltip';
import { type ThemeMode, useTheme } from '../../theme';

export interface ThemeToggleProps {
  mode?: 'button' | 'segmented';
  className?: string;
}

export const ThemeToggle = memo(function ThemeToggle({ mode = 'button', className }: ThemeToggleProps) {
  const { theme, resolvedTheme, setTheme, cycleTheme } = useTheme();

  if (mode === 'segmented') {
    return (
      <SegmentedControl<ThemeMode>
        size="sm"
        value={theme}
        onChange={setTheme}
        className={className}
        aria-label="Theme mode"
        options={[
          { value: 'light', label: 'Light', icon: <SunIcon /> },
          { value: 'dark', label: 'Dark', icon: <MoonIcon /> },
          { value: 'auto', label: 'Auto', icon: <MonitorIcon /> },
        ]}
      />
    );
  }

  const icon =
    theme === 'auto' ? <MonitorIcon /> : resolvedTheme === 'dark' ? <MoonIcon /> : <SunIcon />;
  const tip =
    theme === 'auto'
      ? `Theme: System (${resolvedTheme})`
      : theme === 'dark'
        ? 'Theme: Dark (click to switch)'
        : 'Theme: Light (click to switch)';

  return (
    <Tooltip content={tip}>
      <IconButton
        size="sm"
        variant="ghost"
        aria-label={tip}
        onClick={cycleTheme}
        className={className}
      >
        {icon}
      </IconButton>
    </Tooltip>
  );
});
