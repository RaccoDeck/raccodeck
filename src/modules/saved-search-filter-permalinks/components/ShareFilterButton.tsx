import React, { useEffect, useRef, useState } from 'react';
import { Check, Share } from '../../../ui/icons';
import { t } from '../../../ui/i18n';

export interface ShareFilterButtonProps {
  onShare: () => Promise<boolean>;
  signal?: AbortSignal;
  filterCount?: number;
  disabled?: boolean;
}

export const SHARE_FILTER_BUTTON_SHADOW_CSS = `
:host {
  all: initial;
  display: inline-block;
  vertical-align: middle;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
}

.nsp-share-filter-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  margin: 0 4px;
  height: 28px;
  background: var(--nsp-rds-surface-base, #ffffff);
  border: 1px solid var(--nsp-rds-border-divider, #d8e2e6);
  border-radius: 4px;
  color: var(--nsp-blue, #2f6678);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
  white-space: nowrap;
  box-sizing: border-box;
}

.nsp-share-filter-btn:hover:not(:disabled) {
  background: var(--nsp-rds-surface-subtle, #f0f5f7);
  border-color: var(--nsp-blue, #2f6678);
}

.nsp-share-filter-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.nsp-share-filter-btn.is-copied {
  background: #eaf7ed;
  border-color: #a3d9b1;
  color: #0f7a43;
}

.nsp-btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.nsp-btn-label {
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}

.nsp-filter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--nsp-blue, #2f6678);
  color: #ffffff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  box-sizing: border-box;
}

.nsp-share-filter-btn.is-copied .nsp-filter-badge {
  background: #0f7a43;
}
`;

export function ShareFilterButton({
  onShare,
  filterCount = 0,
  disabled = false,
  signal,
}: ShareFilterButtonProps): React.JSX.Element {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(resetTimer.current);
    };
  }, []);

  const handleClick = async (event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (pending.current || disabled || signal?.aborted) return;

    pending.current = true;
    clearTimeout(resetTimer.current);
    setBusy(true);
    setFailed(false);
    setCopied(false);
    try {
      const success = await onShare();
      if (!mounted.current || signal?.aborted) return;
      setFailed(!success);
      setCopied(success);
      if (success) {
        clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => { if (mounted.current && !signal?.aborted) setCopied(false); }, 2000);
      }
    } catch {
      if (mounted.current && !signal?.aborted) setFailed(true);
    } finally {
      pending.current = false;
      if (mounted.current && !signal?.aborted) setBusy(false);
    }
  };

  const title = filterCount > 0
    ? `Share Filtered View: Copy permalink with ${filterCount} active filter${filterCount > 1 ? 's' : ''}`
    : 'Share Filtered View: Copy search permalink';

  return (
    <><button
      type="button"
      className={`nsp-share-filter-btn ${copied ? 'is-copied' : ''}`}
      onClick={handleClick}
      disabled={disabled || busy}
      aria-busy={busy}
      title={title}
      aria-label={title}
      data-testid="share-filter-button"
    >
      <span className="nsp-btn-icon">
        {copied ? <Check size={14} /> : <Share size={14} />}
      </span>
      <span className="nsp-btn-label">
        {copied ? 'Copied!' : 'Share Filtered View'}
      </span>
      {filterCount > 0 && !copied && (
        <span className="nsp-filter-badge" title={`${filterCount} filters`}>
          {filterCount}
        </span>
      )}
    </button>
    <span role="status" aria-live="polite" aria-atomic="true">
      {failed ? t('savedSearchPermalinkCopyFailed', 'Copy failed. Please try again.') : ''}
    </span></>
  );
}
