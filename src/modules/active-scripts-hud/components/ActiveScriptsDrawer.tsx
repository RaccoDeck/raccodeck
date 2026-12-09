import React, { useMemo, useState } from 'react';
import type { ActiveScriptsData, ScriptItem, ScriptType } from '../services/script-introspection';
import { ScriptItemRow } from './ScriptItemRow';
import { Code, RefreshCw, Script, Search, Workflow, Wrench, X } from '../../../ui/icons';

export interface ActiveScriptsDrawerProps {
  data: ActiveScriptsData;
  loading?: boolean;
  onRefresh?: () => void;
  onClose: () => void;
  onCopy?: (text: string) => void | boolean | Promise<boolean>;
  copyStatus?: string;
}

export const ACTIVE_SCRIPTS_HUD_SHADOW_CSS = `
:host {
  all: initial;
  display: block;
  box-sizing: border-box;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: #0f172a;
}
*, *::before, *::after {
  box-sizing: border-box;
}
.nsp-hud-drawer-container {
  width: min(440px, 100vw);
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: #ffffff;
  box-shadow: -4px 0 24px rgba(0, 0, 0, 0.15);
  border-left: 1px solid #cbd5e1;
  overflow: hidden;
}
.nsp-hud-header {
  padding: 14px 16px;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.nsp-hud-search-bar {
  padding: 10px 16px;
  border-bottom: 1px solid #e2e8f0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #ffffff;
}
.nsp-hud-search-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
}
.nsp-hud-search-input-wrap input {
  border: none;
  background: transparent;
  outline: none;
  width: 100%;
  font-size: 13px;
  color: #0f172a;
}
.nsp-hud-tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
}
.nsp-hud-tab {
  padding: 4px 10px;
  border-radius: 4px;
  border: 1px solid transparent;
  background: transparent;
  font-size: 12px;
  font-weight: 500;
  color: #64748b;
  cursor: pointer;
  white-space: nowrap;
}
.nsp-hud-tab.active {
  background: #eff6ff;
  border-color: #bfdbfe;
  color: #1d4ed8;
  font-weight: 600;
}
.nsp-hud-kpi-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background: #f1f5f9;
  border-bottom: 1px solid #e2e8f0;
  font-size: 11px;
  flex-wrap: wrap;
}
.nsp-hud-content {
  flex: 1;
  overflow-y: auto;
  padding: 0;
}
.nsp-hud-section-title {
  padding: 8px 16px;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
  border-bottom: 1px solid #e2e8f0;
  font-size: 11px;
  font-weight: 700;
  color: #475569;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.nsp-hud-footer {
  padding: 10px 16px;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #64748b;
}
`;

export const ActiveScriptsDrawer: React.FC<ActiveScriptsDrawerProps> = ({
  data,
  loading = false,
  onRefresh,
  onClose,
  onCopy,
  copyStatus,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | ScriptType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'released' | 'testing'>('all');

  const allItems: ScriptItem[] = useMemo(() => {
    return [
      ...data.clientScripts,
      ...data.userEventScripts,
      ...data.workflows,
    ];
  }, [data]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      // Type filter
      if (activeTab !== 'all' && item.type !== activeTab) return false;

      // Status filter
      if (statusFilter === 'released' && !/^released$/i.test(item.status)) return false;
      if (statusFilter === 'testing' && !/^testing$/i.test(item.status)) return false;

      // Search query
      if (!q) return true;
      const matchName = item.name.toLowerCase().includes(q);
      const matchId = (item.scriptId || item.id).toLowerCase().includes(q);
      const matchOwner = (item.owner || '').toLowerCase().includes(q);
      const matchFunctions = (item.functions || []).some((f) => f.toLowerCase().includes(q));

      return matchName || matchId || matchOwner || matchFunctions;
    });
  }, [allItems, activeTab, statusFilter, searchQuery]);

  const clientScriptsFiltered = useMemo(
    () => filteredItems.filter((i) => i.type === 'client'),
    [filteredItems],
  );
  const userEventsFiltered = useMemo(
    () => filteredItems.filter((i) => i.type === 'user-event'),
    [filteredItems],
  );
  const workflowsFiltered = useMemo(
    () => filteredItems.filter((i) => i.type === 'workflow'),
    [filteredItems],
  );

  const testingCount = useMemo(
    () => allItems.filter((i) => /^testing$/i.test(i.status)).length,
    [allItems],
  );

  return (
    <div className="nsp-hud-drawer-container" data-testid="active-scripts-drawer">
      {/* Header */}
      <div className="nsp-hud-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ color: '#2f6678', display: 'inline-flex' }}>
            <Wrench size={18} />
          </span>
          <div>
            <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: '#0f172a' }}>
              Active Scripts & Workflows
            </h2>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '1px' }}>
              {data.recordType ? (
                <span>
                  Record: <strong>{data.recordType}</strong>
                  {data.recordId ? ` (#${data.recordId})` : ''}
                </span>
              ) : (
                <span>Active NetSuite Page</span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '4px',
            cursor: 'pointer',
            color: '#64748b',
            display: 'inline-flex',
            alignItems: 'center',
            borderRadius: '4px',
          }}
          title="Close HUD drawer"
          data-testid="hud-close-btn"
        >
          <X size={18} />
        </button>
      </div>

      {/* KPI Bar */}
      <div className="nsp-hud-kpi-bar" data-testid="hud-kpi-bar">
        <span style={{ fontWeight: 600, color: '#334155' }}>Total: {allItems.length}</span>
        <span>•</span>
        <span style={{ color: '#1d4ed8' }}>{data.clientScripts.length} Client</span>
        <span>•</span>
        <span style={{ color: '#0f766e' }}>{data.userEventScripts.length} User Event</span>
        <span>•</span>
        <span style={{ color: '#7c3aed' }}>{data.workflows.length} Workflow</span>
        {testingCount > 0 && (
          <>
            <span>•</span>
            <span
              style={{
                color: '#b45309',
                background: '#fef3c7',
                padding: '1px 6px',
                borderRadius: '4px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              onClick={() => setStatusFilter(statusFilter === 'testing' ? 'all' : 'testing')}
              title="Click to filter testing scripts"
              data-testid="hud-kpi-testing"
            >
              {testingCount} Testing
            </span>
          </>
        )}
      </div>

      {/* Search & Tabs */}
      <div className="nsp-hud-search-bar">
        <div className="nsp-hud-search-input-wrap">
          <span style={{ color: '#94a3b8', display: 'inline-flex' }}>
            <Search size={14} />
          </span>
          <input
            type="text"
            placeholder="Filter scripts, workflows, functions, IDs…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            data-testid="hud-search-input"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{ background: 'transparent', border: 'none', padding: '0', cursor: 'pointer', color: '#94a3b8' }}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="nsp-hud-tabs" data-testid="hud-type-tabs">
          <button
            type="button"
            className={`nsp-hud-tab ${activeTab === 'all' ? 'active' : ''}`}
            onClick={() => setActiveTab('all')}
            data-testid="tab-all"
          >
            All ({allItems.length})
          </button>
          <button
            type="button"
            className={`nsp-hud-tab ${activeTab === 'client' ? 'active' : ''}`}
            onClick={() => setActiveTab('client')}
            data-testid="tab-client"
          >
            Client ({data.clientScripts.length})
          </button>
          <button
            type="button"
            className={`nsp-hud-tab ${activeTab === 'user-event' ? 'active' : ''}`}
            onClick={() => setActiveTab('user-event')}
            data-testid="tab-user-event"
          >
            User Event ({data.userEventScripts.length})
          </button>
          <button
            type="button"
            className={`nsp-hud-tab ${activeTab === 'workflow' ? 'active' : ''}`}
            onClick={() => setActiveTab('workflow')}
            data-testid="tab-workflow"
          >
            Workflows ({data.workflows.length})
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="nsp-hud-content" data-testid="hud-content-list">
        {loading ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
            <div style={{ marginBottom: '8px' }}>
              <RefreshCw size={24} />
            </div>
            <div style={{ fontSize: '13px', fontWeight: 500 }}>Introspecting active scripts…</div>
          </div>
        ) : data.error ? (
          <div style={{ padding: '20px', color: '#b91c1c', background: '#fef2f2', margin: '12px', borderRadius: '6px', fontSize: '13px' }}>
            <strong>Introspection notice:</strong> {data.error}
          </div>
        ) : filteredItems.length === 0 ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }} data-testid="hud-empty-state">
            No scripts or workflows match your criteria.
          </div>
        ) : activeTab === 'all' ? (
          <>
            {clientScriptsFiltered.length > 0 && (
              <div>
                <div className="nsp-hud-section-title">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Script size={13} /> Client Scripts
                  </span>
                  <span>{clientScriptsFiltered.length}</span>
                </div>
                {clientScriptsFiltered.map((item) => (
                  <ScriptItemRow key={item.id} item={item} onCopy={onCopy} />
                ))}
              </div>
            )}

            {userEventsFiltered.length > 0 && (
              <div>
                <div className="nsp-hud-section-title">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Code size={13} /> User Event Scripts
                  </span>
                  <span>{userEventsFiltered.length}</span>
                </div>
                {userEventsFiltered.map((item) => (
                  <ScriptItemRow key={item.id} item={item} onCopy={onCopy} />
                ))}
              </div>
            )}

            {workflowsFiltered.length > 0 && (
              <div>
                <div className="nsp-hud-section-title">
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Workflow size={13} /> Workflows
                  </span>
                  <span>{workflowsFiltered.length}</span>
                </div>
                {workflowsFiltered.map((item) => (
                  <ScriptItemRow key={item.id} item={item} onCopy={onCopy} />
                ))}
              </div>
            )}
          </>
        ) : (
          filteredItems.map((item) => (
            <ScriptItemRow key={item.id} item={item} onCopy={onCopy} />
          ))
        )}
      </div>

      {/* Footer */}
      <div className="nsp-hud-footer">
        <span>RaccoDeck Clean-Room HUD</span>
        <span role="status" aria-live="polite">{copyStatus}</span>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              background: '#f1f5f9',
              border: '1px solid #cbd5e1',
              borderRadius: '4px',
              fontSize: '11px',
              color: '#334155',
              cursor: 'pointer',
            }}
            data-testid="hud-refresh-btn"
          >
            <RefreshCw size={12} />
            <span>Refresh</span>
          </button>
        )}
      </div>
    </div>
  );
};
