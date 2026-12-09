import React, { useState } from 'react';
import type { FeaturePanelStatus } from '../../core/feature-contract';
import type { TabPreset } from './storage-schema';
import { openPreset } from './module.entry';
import { RaccoDeckIcon } from '../../ui/feature-icons';

export interface RecordTabPresetsPanelProps {
  initialPresets: TabPreset[];
  sourceUrl: string;
  defaultTitle: string;
  ownerWindow: Pick<Window, 'open' | 'prompt' | 'confirm'>;
  onSavePresets: (presets: TabPreset[]) => Promise<boolean>;
  onStatus: (status: FeaturePanelStatus) => void;
}

export const RecordTabPresetsPanel: React.FC<RecordTabPresetsPanelProps> = ({
  initialPresets,
  sourceUrl,
  defaultTitle,
  ownerWindow,
  onSavePresets,
  onStatus,
}) => {
  const [presets, setPresets] = useState<TabPreset[]>(initialPresets);

  const handleAddActive = async () => {
    const presetName = ownerWindow.prompt('Enter a name for this workspace preset:', defaultTitle);
    if (!presetName) return;

    const newPreset: TabPreset = {
      id: `preset-${Date.now()}`,
      name: presetName,
      createdAt: new Date().toISOString(),
      tabs: [
        {
          id: `tab-${Date.now()}`,
          title: defaultTitle,
          url: sourceUrl,
        },
      ],
    };

    const updated = [newPreset, ...presets];
    setPresets(updated);
    await onSavePresets(updated);
    onStatus({ iconKey: 'check', text: `Preset "${presetName}" saved!`, tone: 'success' });
  };

  const handleOpenPreset = (preset: TabPreset) => {
    const count = openPreset(preset, sourceUrl, ownerWindow);
    onStatus({ iconKey: 'check', text: `Opened ${count} tab(s) for "${preset.name}"`, tone: 'success' });
  };

  const handleDeletePreset = async (preset: TabPreset, index: number) => {
    if (ownerWindow.confirm(`Delete preset "${preset.name}"?`)) {
      const updated = presets.filter((_, i) => i !== index);
      setPresets(updated);
      await onSavePresets(updated);
      onStatus({ text: `Deleted preset "${preset.name}"`, tone: 'warning' });
    }
  };

  return (
    <div
      className="nsp-tab-presets-panel"
      data-testid="record-tab-presets-panel"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        fontFamily: 'sans-serif',
        fontSize: '13px',
        color: '#1e293b',
        maxHeight: '80vh',
        overflowY: 'auto',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          borderBottom: '1px solid #e2e8f0',
          paddingBottom: '8px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600, fontSize: '15px' }}>
          <RaccoDeckIcon name="folder" size={16} />
          <span>Workspace Tab Presets</span>
        </div>
        <div style={{ fontSize: '11px', color: '#64748b' }}>
          {`${presets.length} Presets Saved`}
        </div>
      </div>

      {/* Quick Add current page */}
      <div
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: '6px',
          padding: '8px 10px',
        }}
      >
        <div
          style={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: '12px',
          }}
        >
          <strong>Active: </strong>
          {defaultTitle}
        </div>
        <button
          type="button"
          data-testid="tab-presets-add-active-btn"
          className="nsp-tab-presets-btn is-primary"
          style={{
            padding: '4px 10px',
            fontSize: '11px',
            fontWeight: 600,
            cursor: 'pointer',
            borderRadius: '4px',
            border: 'none',
            background: '#2563eb',
            color: 'white',
            whiteSpace: 'nowrap',
          }}
          onClick={handleAddActive}
        >
          + Add to New Preset
        </button>
      </div>

      {/* Presets List */}
      <div
        data-testid="tab-presets-list"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        {presets.map((preset, index) => (
          <div
            key={preset.id}
            data-testid={`tab-preset-card-${preset.id}`}
            style={{
              border: '1px solid #cbd5e1',
              borderLeft: `4px solid ${preset.color || '#2563eb'}`,
              borderRadius: '6px',
              padding: '10px',
              background: 'white',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: '13px' }}>
                  {preset.name}
                </div>
                {preset.description && (
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    {preset.description}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  data-testid={`tab-preset-open-${preset.id}`}
                  className="nsp-tab-presets-btn is-primary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '4px 8px',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    borderRadius: '4px',
                    border: 'none',
                    background: '#059669',
                    color: 'white',
                  }}
                  onClick={() => handleOpenPreset(preset)}
                >
                  <RaccoDeckIcon name="rocket" size={12} />
                  <span>{`Open (${preset.tabs.length})`}</span>
                </button>

                <button
                  type="button"
                  data-testid={`tab-preset-delete-${preset.id}`}
                  className="nsp-tab-presets-btn is-danger"
                  title="Delete Preset"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px 6px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    borderRadius: '4px',
                    border: '1px solid #cbd5e1',
                    background: 'white',
                    color: '#dc2626',
                  }}
                  onClick={() => handleDeletePreset(preset, index)}
                >
                  <RaccoDeckIcon name="trash" size={12} />
                </button>
              </div>
            </div>

            {/* Tabs summary */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '4px',
                marginTop: '4px',
              }}
            >
              {preset.tabs.map((tab) => (
                <span
                  key={tab.id}
                  style={{
                    fontSize: '10px',
                    background: '#f1f5f9',
                    color: '#475569',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    border: '1px solid #e2e8f0',
                    maxWidth: '200px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tab.title || tab.url}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
