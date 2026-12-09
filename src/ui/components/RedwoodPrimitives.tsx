import React from 'react';
import type { IconName } from '../../core/icons/icon-registry';
import type { RedwoodButtonVariant, RedwoodStatusTone } from '../../core/ui-kit/redwood-primitives';
import { RaccoDeckIcon } from '../feature-icons';

export interface RedwoodButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  busy?: boolean;
  icon?: IconName;
  iconOnly?: boolean;
  variant?: RedwoodButtonVariant;
}

export function RedwoodButton({
  'aria-label': ariaLabel,
  busy = false,
  children,
  className = '',
  disabled,
  icon,
  iconOnly = false,
  variant = 'secondary',
  ...props
}: RedwoodButtonProps) {
  const accessibleLabel = ariaLabel ?? (typeof children === 'string' ? children : undefined);
  return (
    <button
      {...props}
      aria-busy={busy}
      aria-label={iconOnly ? accessibleLabel : ariaLabel}
      className={['nsp-rds-button', className].filter(Boolean).join(' ')}
      data-icon-only={iconOnly || undefined}
      data-nsp-component="button"
      data-variant={variant}
      disabled={disabled || busy}
      type={props.type ?? 'button'}
    >
      {icon ? <RaccoDeckIcon name={busy ? 'spinner' : icon} size={16} /> : null}
      {iconOnly ? null : <span data-nsp-button-label="1">{children}</span>}
    </button>
  );
}

export interface RedwoodFieldProps {
  children: React.ReactElement;
  className?: string;
  description?: React.ReactNode;
  error?: React.ReactNode;
  label: React.ReactNode;
}

export function RedwoodField({ children, className = '', description, error, label }: RedwoodFieldProps) {
  const control = React.cloneElement(
    children as React.ReactElement<{ 'aria-invalid'?: boolean }>,
    { 'aria-invalid': Boolean(error) },
  );
  return (
    <label className={['nsp-rds-field', className].filter(Boolean).join(' ')} data-invalid={Boolean(error)} data-nsp-component="field">
      <span className="nsp-rds-field-label">{label}</span>
      {control}
      {description ? <span className="nsp-rds-field-help">{description}</span> : null}
      <span aria-live="polite" className="nsp-rds-field-error">{error}</span>
    </label>
  );
}

export interface RedwoodStatusProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'p' | 'span';
  busy?: boolean;
  live?: 'polite' | 'assertive';
  tone?: RedwoodStatusTone;
}

export function RedwoodStatus({
  as: Element = 'p',
  busy = false,
  children,
  className = '',
  live = 'polite',
  tone = 'neutral',
  ...props
}: RedwoodStatusProps) {
  return (
    <Element
      {...props}
      aria-atomic="true"
      aria-busy={busy}
      aria-live={live}
      className={['nsp-rds-status', className].filter(Boolean).join(' ')}
      data-nsp-component="status"
      data-tone={tone}
      role={live === 'assertive' ? 'alert' : 'status'}
    >
      {children}
    </Element>
  );
}

export function RedwoodBadge({ children, className = '', tone = 'neutral' }: {
  children: React.ReactNode;
  className?: string;
  tone?: RedwoodStatusTone;
}) {
  return <span className={['nsp-rds-badge', className].filter(Boolean).join(' ')} data-nsp-component="badge" data-tone={tone}>{children}</span>;
}
