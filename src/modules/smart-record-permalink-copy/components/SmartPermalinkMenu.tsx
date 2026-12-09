import React, { useState } from 'react';
import { Check, Copy, Link } from '../../../ui/icons';

export interface SmartPermalinkData {
  recordType?: string;
  documentNumber?: string;
  internalId?: string;
  entityName?: string;
  cleanUrl: string;
  rawUrl: string;
}

export interface SmartPermalinkMenuProps {
  data: SmartPermalinkData;
  onCopy: (format: 'markdown' | 'html' | 'url') => Promise<void>;
  onClose: () => void;
}

export function formatRecordLabel(data: SmartPermalinkData): string {
  const parts: string[] = [];
  if (data.recordType) {
    parts.push(data.recordType);
  }
  if (data.documentNumber) {
    parts.push(`#${data.documentNumber.replace(/^#/, '')}`);
  } else if (data.internalId && !data.recordType) {
    parts.push(`#${data.internalId}`);
  } else if (data.internalId) {
    parts.push(`#${data.internalId}`);
  }

  if (data.entityName) {
    parts.push(`- ${data.entityName}`);
  }

  const label = parts.join(' ').trim();
  return label || 'NetSuite Record';
}

export function formatMarkdown(data: SmartPermalinkData): string {
  const label = formatRecordLabel(data);
  return `[${label}](${data.cleanUrl})`;
}

export function formatRichText(data: SmartPermalinkData): string {
  const label = formatRecordLabel(data);
  const escaped = label
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<a href="${data.cleanUrl}">${escaped}</a>`;
}

export const SMART_PERMALINK_SHADOW_CSS = `
:host {
  all: initial;
  display: block;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 13px;
  line-height: 1.4;
  color: var(--nsp-rds-text-primary, #161514);
}

.nsp-smart-permalink-menu {
  background: var(--nsp-rds-surface-base, #ffffff);
  border: 1px solid var(--nsp-rds-border-divider, #d8e2e6);
  border-radius: 6px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.08);
  width: 360px;
  max-width: calc(100vw - 32px);
  padding: 10px;
  box-sizing: border-box;
  overflow: hidden;
}

.nsp-menu-header {
  border-bottom: 1px solid var(--nsp-rds-border-divider, #e5eaec);
  padding-bottom: 8px;
  margin-bottom: 8px;
}

.nsp-menu-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.nsp-menu-title {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--nsp-rds-text-secondary, #49535a);
}

.nsp-menu-preview {
  margin-top: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--nsp-blue, #2f6678);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nsp-menu-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.nsp-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.12s ease, border-color 0.12s ease;
  box-sizing: border-box;
}

.nsp-menu-item:hover,
.nsp-menu-item:focus-visible {
  background: var(--nsp-rds-surface-subtle, #f0f5f7);
  border-color: var(--nsp-rds-border-divider, #d8e2e6);
  outline: none;
}

.nsp-menu-item.is-copied {
  background: #eaf7ed;
  border-color: #a3d9b1;
}

.nsp-item-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  background: #f0f4f6;
  color: var(--nsp-blue, #2f6678);
  flex-shrink: 0;
}

.nsp-menu-item.is-copied .nsp-item-icon {
  background: #d1f0d9;
  color: #0f7a43;
}

.nsp-item-content {
  flex: 1;
  min-width: 0;
}

.nsp-item-label {
  font-weight: 600;
  font-size: 12px;
  color: var(--nsp-rds-text-primary, #161514);
}

.nsp-item-desc {
  font-size: 11px;
  color: var(--nsp-rds-text-secondary, #616e77);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}

.nsp-copied-badge {
  font-size: 11px;
  font-weight: 700;
  color: #0f7a43;
  padding: 2px 6px;
  background: #d1f0d9;
  border-radius: 3px;
  flex-shrink: 0;
}
`;

export function SmartPermalinkMenu({ data, onCopy, onClose }: SmartPermalinkMenuProps): React.JSX.Element {
  const [activeCopy, setActiveCopy] = useState<'markdown' | 'html' | 'url' | null>(null);

  const label = formatRecordLabel(data);
  const markdownText = formatMarkdown(data);

  const handleCopy = async (format: 'markdown' | 'html' | 'url') => {
    setActiveCopy(format);
    await onCopy(format);
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div
      className="nsp-smart-permalink-menu"
      role="menu"
      aria-label="Smart Record Permalink Copy"
      data-testid="smart-permalink-menu"
    >
      <div className="nsp-menu-header">
        <div className="nsp-menu-title-row">
          <span className="nsp-menu-title">Smart Record Permalink</span>
        </div>
        <div className="nsp-menu-preview" title={label}>
          {label}
        </div>
      </div>

      <div className="nsp-menu-list">
        {/* 1. Markdown */}
        <button
          type="button"
          role="menuitem"
          className={`nsp-menu-item ${activeCopy === 'markdown' ? 'is-copied' : ''}`}
          onClick={() => handleCopy('markdown')}
          data-testid="copy-permalink-markdown"
        >
          <span className="nsp-item-icon">
            {activeCopy === 'markdown' ? <Check size={16} /> : <Copy size={16} />}
          </span>
          <span className="nsp-item-content">
            <div className="nsp-item-label">Markdown</div>
            <div className="nsp-item-desc" title={markdownText}>
              {markdownText}
            </div>
          </span>
          {activeCopy === 'markdown' && <span className="nsp-copied-badge">Copied!</span>}
        </button>

        {/* 2. Rich Text (HTML) */}
        <button
          type="button"
          role="menuitem"
          className={`nsp-menu-item ${activeCopy === 'html' ? 'is-copied' : ''}`}
          onClick={() => handleCopy('html')}
          data-testid="copy-permalink-html"
        >
          <span className="nsp-item-icon">
            {activeCopy === 'html' ? <Check size={16} /> : <Copy size={16} />}
          </span>
          <span className="nsp-item-content">
            <div className="nsp-item-label">Rich Text (HTML)</div>
            <div className="nsp-item-desc">Ready to paste into Slack, Teams, Outlook</div>
          </span>
          {activeCopy === 'html' && <span className="nsp-copied-badge">Copied!</span>}
        </button>

        {/* 3. Clean URL */}
        <button
          type="button"
          role="menuitem"
          className={`nsp-menu-item ${activeCopy === 'url' ? 'is-copied' : ''}`}
          onClick={() => handleCopy('url')}
          data-testid="copy-permalink-url"
        >
          <span className="nsp-item-icon">
            {activeCopy === 'url' ? <Check size={16} /> : <Link size={16} />}
          </span>
          <span className="nsp-item-content">
            <div className="nsp-item-label">Clean URL</div>
            <div className="nsp-item-desc" title={data.cleanUrl}>
              {data.cleanUrl}
            </div>
          </span>
          {activeCopy === 'url' && <span className="nsp-copied-badge">Copied!</span>}
        </button>
      </div>
    </div>
  );
}
