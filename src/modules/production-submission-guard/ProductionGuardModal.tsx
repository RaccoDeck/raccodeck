import React, { useEffect, useRef } from 'react';
import { CircleAlert, ShieldCheck, X } from '../../ui/icons';

export interface ProductionGuardModalProps {
  actionLabel: string;
  accountId?: string;
  isDestructive?: boolean;
  recordTitle?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ProductionGuardModal: React.FC<ProductionGuardModalProps> = ({
  actionLabel,
  accountId,
  isDestructive = false,
  recordTitle,
  onConfirm,
  onCancel,
}) => {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Focus Cancel button by default to prevent accidental submission via Enter
    cancelBtnRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onCancel]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: '"Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="nsp-prod-guard-title"
        style={{
          background: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '8px',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
          maxWidth: '500px',
          width: 'calc(100% - 32px)',
          overflow: 'hidden',
          animation: 'nspModalFadeIn 0.15s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 18px',
            borderBottom: '1px solid #e2e8f0',
            background: isDestructive ? '#fef2f2' : '#fffbf0',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '32px',
                height: '32px',
                borderRadius: '6px',
                background: isDestructive ? '#fee2e2' : '#fef3c7',
                color: isDestructive ? '#b91c1c' : '#b45309',
              }}
            >
              {isDestructive ? <CircleAlert size={20} /> : <ShieldCheck size={20} />}
            </div>
            <div>
              <h3
                id="nsp-prod-guard-title"
                style={{
                  margin: 0,
                  fontSize: '15px',
                  fontWeight: 700,
                  color: isDestructive ? '#991b1b' : '#92400e',
                }}
              >
                Production Safeguard
              </h3>
              <div
                style={{
                  fontSize: '11px',
                  fontWeight: 600,
                  color: isDestructive ? '#b91c1c' : '#b45309',
                  textTransform: 'uppercase',
                  letterSpacing: '0.5px',
                  marginTop: '1px',
                }}
              >
                Environment: PRODUCTION {accountId ? `(${accountId})` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            title="Cancel"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#64748b',
              padding: '4px',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '18px', color: '#1e293b', fontSize: '13px', lineHeight: '1.5' }}>
          <p style={{ margin: '0 0 12px 0' }}>
            You are about to execute a critical action on live <strong>Production</strong> data:
          </p>

          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '6px',
              padding: '12px',
              marginBottom: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ color: '#64748b', fontSize: '12px' }}>Action:</span>
              <strong style={{ color: isDestructive ? '#b91c1c' : '#0f172a' }}>{actionLabel}</strong>
            </div>
            {recordTitle && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b', fontSize: '12px' }}>Target:</span>
                <span style={{ fontWeight: 600, color: '#334155', maxWidth: '300px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {recordTitle}
                </span>
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              gap: '8px',
              alignItems: 'flex-start',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '6px',
              padding: '10px 12px',
              fontSize: '12px',
              color: '#991b1b',
            }}
          >
            <CircleAlert size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span>
              This action directly modifies production records. Active User Event scripts, Client Scripts, and Workflows will execute immediately.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: '10px',
            padding: '14px 18px',
            borderTop: '1px solid #e2e8f0',
            background: '#f8fafc',
          }}
        >
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            style={{
              padding: '7px 14px',
              fontSize: '13px',
              fontWeight: 600,
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              cursor: 'pointer',
              color: '#334155',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            style={{
              padding: '7px 16px',
              fontSize: '13px',
              fontWeight: 600,
              background: isDestructive ? '#b91c1c' : '#b45309',
              border: `1px solid ${isDestructive ? '#991b1b' : '#92400e'}`,
              borderRadius: '4px',
              cursor: 'pointer',
              color: '#ffffff',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <ShieldCheck size={14} />
            Confirm &amp; Proceed
          </button>
        </div>
      </div>
    </div>
  );
};
