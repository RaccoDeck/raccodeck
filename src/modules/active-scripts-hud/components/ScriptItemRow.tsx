import React, { useEffect, useRef, useState } from 'react';
import { copyTextToClipboard } from '../../../core/dom/clipboard';
import type { ScriptItem } from '../services/script-introspection';
import { ChevronRight, Code, Copy, ExternalLink, Script, Workflow } from '../../../ui/icons';

export interface ScriptItemRowProps {
  item: ScriptItem;
  onCopy?: (text: string) => void | boolean | Promise<boolean>;
}

export const ScriptItemRow: React.FC<ScriptItemRowProps> = ({ item, onCopy }) => {
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const latestItem = useRef(item); latestItem.current = item;
  const sequence = useRef(0);
  const activity = useRef(new AbortController());
  const timer = useRef<{ window: Window; id: number } | undefined>(undefined);
  useEffect(() => {
    activity.current = new AbortController();
    setCopied(false); setPending(false);
    return () => {
      sequence.current++; activity.current.abort();
      if (timer.current) timer.current.window.clearTimeout(timer.current.id);
      timer.current = undefined;
    };
  }, [item]);
  const [expanded, setExpanded] = useState(false);

  const handleCopyId = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const button = e.currentTarget;
    const doc = button.ownerDocument;
    const request = ++sequence.current;
    const signal = activity.current.signal;
    const textToCopy = item.scriptId || item.id;
    const current = () => button.isConnected && !signal.aborted && sequence.current === request && latestItem.current === item && (item.scriptId || item.id) === textToCopy;
    setPending(true); setCopied(false);
    try {
      const confirmed = onCopy ? await onCopy(textToCopy) : await copyTextToClipboard(textToCopy, doc, { allowFallback: false, signal, timeoutMs: 5000 }).then(() => true);
      if (!current()) return;
      if (confirmed === true) {
        setCopied(true);
        if (timer.current) timer.current.window.clearTimeout(timer.current.id);
        const ownerWindow = doc.defaultView ?? window;
        timer.current = { window: ownerWindow, id: ownerWindow.setTimeout(() => { if (current()) setCopied(false); }, 2000) };
      }
    } catch { /* A failed copy cannot confirm success. The drawer owns feedback. */ }
    finally { if (current()) setPending(false); }
  };

  const isReleased = /^released$/i.test(item.status);
  const isTesting = /^testing$/i.test(item.status);
  const isInactive = /^(?:not deployed|inactive|false)$/i.test(item.status);

  // Status tone styles
  const statusBg = isReleased ? '#f0fdf4' : isTesting ? '#fffbeb' : '#f8fafc';
  const statusBorder = isReleased ? '#bbf7d0' : isTesting ? '#fde68a' : '#e2e8f0';
  const statusColor = isReleased ? '#15803d' : isTesting ? '#b45309' : '#64748b';

  // Version tone styles
  const isV1 = item.version?.startsWith('1.');
  const isV2 = item.version?.startsWith('2.0');
  const isV21 = item.version?.startsWith('2.1') || item.version?.startsWith('2.x');
  const versionBg = isV1 ? '#fef2f2' : isV2 ? '#eff6ff' : isV21 ? '#f0fdf4' : '#f1f5f9';
  const versionColor = isV1 ? '#b91c1c' : isV2 ? '#1d4ed8' : isV21 ? '#15803d' : '#475569';

  return (
    <div
      className="nsp-script-item-row"
      style={{
        padding: '10px 12px',
        borderBottom: '1px solid #e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        background: '#ffffff',
        transition: 'background-color 0.15s ease',
      }}
      data-testid={`script-row-${item.id}`}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
          <span style={{ color: '#2f6678', display: 'inline-flex', flexShrink: 0 }}>
            {item.type === 'workflow' ? <Workflow size={15} /> : item.type === 'user-event' ? <Code size={15} /> : <Script size={15} />}
          </span>
          {item.url ? (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                fontSize: '13px',
                fontWeight: 600,
                color: '#1d4ed8',
                textDecoration: 'none',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={item.name}
            >
              {item.name}
            </a>
          ) : (
            <span
              style={{
                fontSize: '13px',
                fontWeight: 600,
                color: '#0f172a',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={item.name}
            >
              {item.name}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
          {item.version && (
            <span
              style={{
                fontSize: '11px',
                fontWeight: 600,
                padding: '2px 6px',
                borderRadius: '4px',
                background: versionBg,
                color: versionColor,
                border: '1px solid rgba(0, 0, 0, 0.05)',
              }}
              title={`SuiteScript API ${item.version}`}
              data-testid="script-version-badge"
            >
              {item.version}
            </span>
          )}

          <span
            style={{
              fontSize: '11px',
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: '999px',
              background: statusBg,
              border: `1px solid ${statusBorder}`,
              color: statusColor,
            }}
            data-testid="script-status-badge"
          >
            {item.status}
          </span>

          {item.url && (
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: '#64748b',
                display: 'inline-flex',
                padding: '2px',
              }}
              title="Open script record in NetSuite"
            >
              <ExternalLink size={13} />
            </a>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: '#64748b' }}>
          <span>ID:</span>
          <code
            style={{
              background: '#f1f5f9',
              padding: '1px 5px',
              borderRadius: '3px',
              fontSize: '11px',
              color: '#334155',
              fontFamily: 'Consolas, Monaco, "Courier New", monospace',
            }}
            data-testid="script-id-text"
          >
            {item.scriptId || item.id}
          </code>
          <button
            type="button"
            onClick={handleCopyId}
            title="Copy script ID"
            style={{
              background: 'transparent',
              border: 'none',
              padding: '2px 4px',
              cursor: 'pointer',
              color: copied ? '#15803d' : '#64748b',
              display: 'inline-flex',
              alignItems: 'center',
              borderRadius: '3px',
            }}
            data-testid="copy-script-id-btn"
            disabled={pending}
            aria-busy={pending}
          >
            <Copy size={12} />
            {copied && <span style={{ fontSize: '10px', marginLeft: '3px' }}>Copied</span>}
          </button>
        </div>

        {item.functions && item.functions.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            style={{
              background: 'transparent',
              border: 'none',
              padding: '2px 4px',
              cursor: 'pointer',
              color: '#2f6678',
              fontSize: '11px',
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
            }}
            data-testid="toggle-functions-btn"
          >
            <span>{item.functions.length} function{item.functions.length > 1 ? 's' : ''}</span>
            <span style={{ transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s ease', display: 'inline-flex' }}>
              <ChevronRight size={11} />
            </span>
          </button>
        )}
      </div>

      {expanded && item.functions && item.functions.length > 0 && (
        <div
          style={{
            marginTop: '4px',
            padding: '6px 8px',
            background: '#f8fafc',
            borderRadius: '4px',
            border: '1px solid #e2e8f0',
            fontSize: '11px',
            color: '#334155',
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
          }}
          data-testid="script-functions-list"
        >
          {item.functions.map((fn, idx) => (
            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span style={{ color: '#2f6678', fontWeight: 600 }}>•</span>
              <span>{fn}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
