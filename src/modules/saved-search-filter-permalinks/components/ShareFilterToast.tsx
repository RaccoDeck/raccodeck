import React from 'react';
import { Check, Filter, X } from '../../../ui/icons';

export interface ShareFilterToastProps {
  type: 'copied' | 'applied';
  title: string;
  message: string;
  filterCount?: number;
  onClose: () => void;
}

export const SHARE_FILTER_TOAST_SHADOW_CSS = `
:host {
  all: initial;
  display: block;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  box-sizing: border-box;
}

.nsp-filter-toast {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 280px;
  max-width: 400px;
  padding: 10px 12px;
  background: var(--nsp-rds-surface-base, #ffffff);
  border: 1px solid var(--nsp-rds-border-divider, #d8e2e6);
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08);
  color: var(--nsp-rds-text-primary, #161514);
  box-sizing: border-box;
  animation: nsp-toast-fade-in 0.2s ease-out;
}

@keyframes nsp-toast-fade-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.nsp-toast-icon-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  flex-shrink: 0;
  margin-top: 1px;
}

.nsp-toast-icon-wrap.is-copied {
  background: #d1f0d9;
  color: #0f7a43;
}

.nsp-toast-icon-wrap.is-applied {
  background: #e0f2fe;
  color: #0369a1;
}

.nsp-toast-body {
  flex: 1;
  min-width: 0;
}

.nsp-toast-title {
  font-size: 12px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--nsp-rds-text-primary, #161514);
}

.nsp-toast-msg {
  margin-top: 2px;
  font-size: 11px;
  color: var(--nsp-rds-text-secondary, #49535a);
  line-height: 1.4;
  word-break: break-word;
}

.nsp-toast-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: none;
  background: transparent;
  color: var(--nsp-rds-text-secondary, #616e77);
  border-radius: 3px;
  cursor: pointer;
  padding: 0;
  margin-left: 4px;
  flex-shrink: 0;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.nsp-toast-close:hover {
  background: var(--nsp-rds-surface-subtle, #f0f5f7);
  color: var(--nsp-rds-text-primary, #161514);
}
`;

export function ShareFilterToast({
  type,
  title,
  message,
  onClose,
}: ShareFilterToastProps): React.JSX.Element {
  return (
    <div
      className="nsp-filter-toast"
      role="status"
      aria-live="polite"
      data-testid="share-filter-toast"
      data-toast-type={type}
    >
      <div className={`nsp-toast-icon-wrap is-${type}`}>
        {type === 'copied' ? <Check size={14} /> : <Filter size={14} />}
      </div>
      <div className="nsp-toast-body">
        <div className="nsp-toast-title">{title}</div>
        <div className="nsp-toast-msg">{message}</div>
      </div>
      <button
        type="button"
        className="nsp-toast-close"
        onClick={onClose}
        aria-label="Close notification"
        data-testid="share-filter-toast-close"
      >
        <X size={12} />
      </button>
    </div>
  );
}
