import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ResolvedTheme, ThemePreference } from '../hooks/useTheme';

interface ThemeToggleProps {
  preference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  onChange: (next: ThemePreference) => void;
}

const OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'light', label: 'Light mode', Icon: Sun },
  { id: 'dark', label: 'Dark mode', Icon: Moon },
  { id: 'system', label: 'Automatic (System)', Icon: Monitor },
];

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  preference,
  resolvedTheme,
  onChange,
}) => {
  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex items-center gap-0.5 h-9 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 shrink-0"
    >
      {OPTIONS.map(({ id, label, Icon }) => {
        const active = preference === id;
        const tooltip =
          id === 'system'
            ? `Match system setting (currently ${resolvedTheme})`
            : label;
        return (
          <button
            key={id}
            type="button"
            title={tooltip}
            aria-label={tooltip}
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={`h-7 w-7 inline-flex items-center justify-center rounded-md transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
              active
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
};
