import React from 'react';
import { Monitor, Moon, Sun } from '../icons';
import { translate } from '../i18n';
import { useUiTheme } from '../theme';
import type { UiThemePreference } from '../../core/storage/ui-theme-preference-schema';

export interface Theme3WaySwitchProps {
  className?: string;
  variant?: 'compact' | 'full';
}

interface ThemeOption {
  icon: React.ReactNode;
  labelKey: 'uiThemeSystem' | 'uiThemeLight' | 'uiThemeDark';
  value: UiThemePreference;
}

const THEME_OPTIONS: readonly ThemeOption[] = [
  { icon: <Monitor aria-hidden="true" size={14} />, labelKey: 'uiThemeSystem', value: 'system' },
  { icon: <Sun aria-hidden="true" size={14} />, labelKey: 'uiThemeLight', value: 'light' },
  { icon: <Moon aria-hidden="true" size={14} />, labelKey: 'uiThemeDark', value: 'dark' },
];

export function Theme3WaySwitch({
  className = '',
  variant = 'compact',
}: Theme3WaySwitchProps) {
  const { busy, error, preference, setPreference } = useUiTheme();
  const group = React.useRef<HTMLDivElement>(null);
  const pendingFocus = React.useRef<UiThemePreference | undefined>(undefined);
  const inFlight = React.useRef(false);
  React.useEffect(() => {
    if (!busy && pendingFocus.current === preference) {
      group.current?.querySelector<HTMLButtonElement>(`[data-testid="theme-switch-${preference}"]`)?.focus();
      pendingFocus.current = undefined;
    }
  }, [busy, preference]);
  const changePreference = (next: UiThemePreference, moveFocus = false) => {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    pendingFocus.current = moveFocus ? next : undefined;
    // useUiTheme retains the visible error; DOM event handlers must handle rejection.
    void setPreference(next).catch(() => { pendingFocus.current = undefined; })
      .finally(() => { inFlight.current = false; });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = THEME_OPTIONS.findIndex((opt) => opt.value === preference);
    if (currentIndex === -1) return;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const nextIndex = (currentIndex + 1) % THEME_OPTIONS.length;
      changePreference(THEME_OPTIONS[nextIndex].value, true);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const prevIndex = (currentIndex - 1 + THEME_OPTIONS.length) % THEME_OPTIONS.length;
      changePreference(THEME_OPTIONS[prevIndex].value, true);
    }
  };

  return (
    <div className={`nsp-theme-switch-container ${variant === 'compact' ? 'is-compact' : 'is-full'} ${className}`}>
      <div
        aria-busy={busy}
        aria-label={translate('uiThemeLabel')}
        className="nsp-theme-segmented-switch"
        data-testid="theme-switch"
        onKeyDown={handleKeyDown}
        role="radiogroup"
        ref={group}
      >
        {THEME_OPTIONS.map((option) => {
          const isActive = preference === option.value;
          const label = translate(option.labelKey);

          return (
            <button
              aria-checked={isActive}
              aria-label={label}
              className={`nsp-theme-segmented-button ${isActive ? 'is-active' : ''}`}
              data-testid={`theme-switch-${option.value}`}
              disabled={busy}
              key={option.value}
              onClick={() => changePreference(option.value)}
              role="radio"
              tabIndex={isActive ? 0 : -1}
              title={label}
              type="button"
            >
              {option.icon}
              {variant === 'full' ? <span>{label}</span> : null}
            </button>
          );
        })}
      </div>
      {error ? (
        <span aria-live="polite" className="nsp-theme-error" role="alert">
          {translate('uiThemeSaveFailure')}
        </span>
      ) : null}
    </div>
  );
}
