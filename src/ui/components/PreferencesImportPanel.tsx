import React, { useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { RedwoodButton, RedwoodField, RedwoodStatus } from './RedwoodPrimitives';

export type PreferencesImportPanelState = 'idle' | 'loading' | 'ready' | 'busy' | 'expired' | 'conflict' | 'error' | 'uncertain';
export type PreferencesImportOutcomeStatus = 'applied-verified' | 'applied-unknown' | 'unchanged' | 'cancelled' | 'conflict' | 'rejected' | 'uncertain';
export type PreferencesImportSettingSource = 'imported' | 'migrated' | 'default' | 'restore';

/** Display projections only. The owner retains tokens, raw guards and storage authority. */
export interface PreferencesImportReview {
  mode: 'import' | 'restore';
  sourceLabel: string;
  expiresAt: number;
  toggleChanges: readonly { featureId: string; before: boolean | null; after: boolean | null }[];
  settingChanges: readonly {
    featureId: string;
    key: string;
    before: { present: boolean; value?: unknown };
    after: { present: boolean; value?: unknown };
    source: PreferencesImportSettingSource;
  }[];
  warnings: readonly string[];
  unknownOwnerIds: readonly string[];
  consentFeatureIds?: readonly string[];
  permissionIds?: readonly string[];
  enableFeatureIds?: readonly string[];
  disableFeatureIds?: readonly string[];
  unsupportedFeatureIds?: readonly string[];
}

export interface PreferencesImportOutcome {
  status: PreferencesImportOutcomeStatus;
  /** True only when the real owner has a verified, currently restorable receipt. */
  canRestore: boolean;
  details?: string;
  warnings?: readonly string[];
  sourceLabel?: string;
  unknownOwnerIds?: readonly string[];
}

export interface PreferencesImportPanelProps {
  review: PreferencesImportReview | null;
  outcome: PreferencesImportOutcome | null;
  state: PreferencesImportPanelState;
  generation: number;
  isCurrent: () => boolean;
  /** Invoked synchronously in the click stack. The owner reports every result via props. */
  onApply: () => void;
  onRestore: () => void;
  onRefresh: () => void;
  /** Dismisses this inline panel only; the owner controls focus restoration. */
  onDismiss: () => void;
  featureName?: (featureId: string) => string;
  /** Internal display projection only; persisted keys and values remain unchanged. */
  settingName?: (featureId: string, key: string) => string;
  focusOnOpen?: boolean;
  trigger?: HTMLElement | null;
}

const tableStyle: React.CSSProperties = { width: '100%', minWidth: '24rem', tableLayout: 'fixed', borderCollapse: 'collapse', font: 'inherit' };
const cellStyle: React.CSSProperties = { padding: '8px', textAlign: 'left', verticalAlign: 'top', overflowWrap: 'anywhere', borderBottom: '1px solid var(--nsp-rds-border-divider)' };
const tableContainerStyle: React.CSSProperties = { minWidth: 0, maxWidth: '100%', overflow: 'auto' };

function settingText(slot: { present: boolean; value?: unknown }): string {
  if (!slot.present) return t('presetAbsentChoice', 'Not saved; default');
  try {
    return JSON.stringify(slot.value) ?? t('observedValueUnknown', 'Unknown');
  } catch {
    return t('observedValueUnknown', 'Unknown');
  }
}

function toggleText(value: boolean | null): string {
  return value === null ? t('presetAbsentChoice', 'Not saved; default')
    : value ? t('presetChoiceOn', 'On') : t('presetChoiceOff', 'Off');
}

function sourceText(source: PreferencesImportSettingSource): string {
  switch (source) {
    case 'imported': return t('preferencesImportImported', 'Explicitly imported');
    case 'migrated': return t('preferencesImportMigrated', 'Migrated imported key');
    case 'default': return t('preferencesImportDefault', 'Inferred default; absent keys only');
    case 'restore': return t('preferencesImportRestoreSource', 'Verified receipt');
  }
}

function stateText(state: PreferencesImportPanelState): string {
  switch (state) {
    case 'loading': return t('preferencesImportLoading', 'Reading the import review… No changes have been applied.');
    case 'busy': return t('preferencesImportBusy', 'Applying reviewed changes… Closing this page cannot cancel a dispatched write.');
    case 'expired': return t('preferencesImportExpired', 'This review expired. Refresh it before applying.');
    case 'conflict': return t('preferencesImportConflict', 'Preferences changed. Refresh the review before applying.');
    case 'error': return t('preferencesImportError', 'Review unavailable or operation rejected. No success was confirmed.');
    case 'uncertain': return t('preferencesImportUncertain', 'The final stored result is unconfirmed. Do not retry or restore automatically. Refresh preferences before a new review.');
    default: return '';
  }
}

function outcomeText(status: PreferencesImportOutcomeStatus): string {
  switch (status) {
    case 'applied-verified': return t('preferencesImportVerified', 'The owner confirmed the reviewed changes by reading them back.');
    case 'unchanged': return t('preferencesImportUnchanged', 'No preferences changed.');
    case 'cancelled': return t('preferencesImportCancelled', 'Cancelled before dispatch. No write was sent.');
    case 'conflict': return stateText('conflict');
    case 'rejected': return stateText('error');
    case 'applied-unknown':
    case 'uncertain': return stateText('uncertain');
  }
}

/** No file parser, clipboard, service, storage, replay or optimistic outcome lives here. */
export function PreferencesImportPanel(props: PreferencesImportPanelProps) {
  const { review, outcome, state, generation, isCurrent } = props;
  const [search, setSearch] = useState('');
  const [clockRevision, refreshClock] = useState(0);
  const panelRef = useRef<HTMLFieldSetElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const dispatched = useRef<{ apply: number | null; restore: number | null }>({ apply: null, restore: null });

  useEffect(() => {
    if (!review || !Number.isFinite(review.expiresAt) || review.expiresAt <= Date.now()) return;
    const ownerWindow = panelRef.current?.ownerDocument.defaultView;
    if (!ownerWindow) return;
    const timer = ownerWindow.setTimeout(() => refreshClock(value => value + 1), Math.min(2_147_483_647, Math.max(0, review.expiresAt - Date.now())));
    return () => ownerWindow.clearTimeout(timer);
  }, [generation, review?.expiresAt, clockRevision]);

  useEffect(() => {
    if (!props.focusOnOpen || !isCurrent()) return;
    const ownerDocument = panelRef.current?.ownerDocument;
    if (ownerDocument && (ownerDocument.activeElement === props.trigger || ownerDocument.activeElement === ownerDocument.body)) {
      titleRef.current?.focus({ preventScroll: true });
    }
    // Keep an existing search/editor focus and caret when a new generation arrives.
  }, [generation, props.focusOnOpen]);

  if (!review && !outcome && state === 'idle') return null;
  const current = isCurrent();
  const expired = Boolean(review && (!Number.isFinite(review.expiresAt) || review.expiresAt <= Date.now()));
  const effectiveState = state === 'ready' && !current ? 'conflict' : state === 'ready' && expired ? 'expired' : state;
  const uncertain = effectiveState === 'uncertain' || outcome?.status === 'uncertain' || outcome?.status === 'applied-unknown';
  const busy = effectiveState === 'busy' || effectiveState === 'loading';
  const canApply = Boolean(review && !outcome && effectiveState === 'ready' && current && !expired && !uncertain);
  const canRestore = Boolean(outcome?.status === 'applied-verified' && outcome.canRestore && current && !busy && !uncertain && (effectiveState === 'idle' || effectiveState === 'ready'));
  const name = props.featureName ?? ((id: string) => id);
  const settingName = (featureId: string, key: string) => props.settingName?.(featureId, key) || key;
  const query = search.trim().toLocaleLowerCase();
  const matches = (...values: string[]) => !query || values.some(value => value.toLocaleLowerCase().includes(query));
  const toggles = review?.toggleChanges.filter(row => matches(row.featureId, name(row.featureId))) ?? [];
  const settings = review?.settingChanges.filter(row => matches(row.featureId, name(row.featureId), row.key, settingName(row.featureId, row.key), sourceText(row.source))) ?? [];
  const warnings = [...new Set([...(review?.warnings ?? []), ...(outcome?.warnings ?? [])])];
  const unknownOwners = [...new Set([...(review?.unknownOwnerIds ?? []), ...(outcome?.unknownOwnerIds ?? [])])];
  const sourceLabel = review?.sourceLabel ?? outcome?.sourceLabel;
  const invoke = (operation: 'apply' | 'restore') => {
    if (dispatched.current[operation] === generation || !isCurrent()) return;
    if (operation === 'apply' && (!canApply || !review || review.expiresAt <= Date.now())) return;
    if (operation === 'restore' && !canRestore) return;
    dispatched.current[operation] = generation;
    if (operation === 'apply') props.onApply();
    else props.onRestore();
  };

  return (
    <fieldset className="nsp-preferences-import nsp-rds-scope" data-testid="preferences-import-panel" ref={panelRef}
      onKeyDown={event => { if (event.key === 'Escape' && state !== 'busy') { event.stopPropagation(); props.onDismiss(); } }}
      style={{ boxSizing: 'border-box', minWidth: 0, maxWidth: '100%', margin: '16px 0', padding: '16px', color: 'var(--nsp-rds-text-primary)', background: 'var(--nsp-rds-surface-base)', border: '1px solid var(--nsp-rds-border-divider)', borderRadius: 'var(--nsp-rds-radius-md)' }}>
      <legend>{review?.mode === 'restore' ? t('preferencesRestoreTitle', 'Review preference restoration') : t('preferencesImportTitle', 'Review preference import')}</legend>
      <h3 data-testid="preferences-import-title" ref={titleRef} tabIndex={-1} style={{ marginTop: 0 }}>
        {review?.mode === 'restore' ? t('preferencesRestoreTitle', 'Review preference restoration') : t('preferencesImportTitle', 'Review preference import')}
      </h3>
      {sourceLabel !== undefined ? <p style={{ overflowWrap: 'anywhere' }}>{t('preferencesImportSource', 'Source')}: {sourceLabel}</p> : null}
      <RedwoodField label={t('preferencesImportSearch', 'Search reviewed changes')}>
        <input data-testid="preferences-import-search" onChange={event => setSearch(event.target.value)} style={{ boxSizing: 'border-box', minWidth: 0, maxWidth: '100%', width: '100%' }} type="search" value={search} />
      </RedwoodField>
      {stateText(effectiveState) ? <RedwoodStatus busy={busy} data-testid="preferences-import-notice" data-state={effectiveState} tone={busy ? 'info' : 'warning'}>{stateText(effectiveState)}</RedwoodStatus> : null}
      {outcome ? <RedwoodStatus data-outcome={outcome.status} data-testid="preferences-import-outcome" tone={outcome.status === 'applied-verified' ? 'success' : uncertain ? 'warning' : 'neutral'}>
        {outcomeText(outcome.status)}{outcome.details ? <span style={{ display: 'block', overflowWrap: 'anywhere' }}>{outcome.details}</span> : null}
      </RedwoodStatus> : null}
      {warnings.length ? <section aria-label={t('preferencesImportWarnings', 'Warnings')}>
        <h4>{t('preferencesImportWarnings', 'Warnings')}</h4><ul>{warnings.map((warning, index) => <li key={index} style={{ overflowWrap: 'anywhere' }}>{warning}</li>)}</ul>
      </section> : null}
      {unknownOwners.length ? <section aria-label={t('preferencesImportUnknownOwners', 'Unrecognized owners were not applied')}>
        <h4>{t('preferencesImportUnknownOwners', 'Unrecognized owners were not applied')}</h4>
        <ul>{unknownOwners.map(id => <li key={id} style={{ overflowWrap: 'anywhere' }}>{name(id)}</li>)}</ul>
      </section> : null}
      {review?.consentFeatureIds?.length ? <p style={{ overflowWrap: 'anywhere' }}>{t('presetConsentEffects', 'Sensitive activations requiring consent')}: {review.consentFeatureIds.map(name).join(', ')}</p> : null}
      {review?.permissionIds?.length ? <p style={{ overflowWrap: 'anywhere' }}>{t('presetPermissionEffects', 'Optional browser permissions')}: {review.permissionIds.join(', ')}</p> : null}
      {review?.enableFeatureIds?.length ? <p>{t('presetEnabledEffects', 'Effective activations')}: {review.enableFeatureIds.map(name).join(', ')}</p> : null}
      {review?.disableFeatureIds?.length ? <p>{t('presetDisabledEffects', 'Effective deactivations')}: {review.disableFeatureIds.map(name).join(', ')}</p> : null}
      {review?.unsupportedFeatureIds?.length ? <p>{t('presetUnsupportedEffects', 'Unsupported saved intent retained')}: {review.unsupportedFeatureIds.map(name).join(', ')}</p> : null}
      {review ? <>
        {!review.toggleChanges.length && !review.settingChanges.length ? <p>{t('preferencesImportNoChanges', 'No preference changes are proposed.')}</p>
          : !toggles.length && !settings.length ? <p>{t('preferencesImportNoMatches', 'No reviewed changes match this search.')}</p> : null}
        {toggles.length ? <div style={tableContainerStyle}><table style={tableStyle}>
          <caption style={{ textAlign: 'left', padding: '8px' }}>{t('preferencesImportToggles', 'Saved module choices')}</caption>
          <thead><tr>{[t('presetFeatureColumn', 'Module'), t('presetBeforeColumn', 'Before'), t('presetAfterColumn', 'After')].map(label => <th key={label} scope="col" style={cellStyle}>{label}</th>)}</tr></thead>
          <tbody>{toggles.map(row => <tr key={row.featureId}><th scope="row" style={cellStyle}>{name(row.featureId)}</th><td style={cellStyle}>{toggleText(row.before)}</td><td style={cellStyle}>{toggleText(row.after)}</td></tr>)}</tbody>
        </table></div> : null}
        {settings.length ? <div style={tableContainerStyle}><table style={{ ...tableStyle, minWidth: '40rem' }}>
          <caption style={{ textAlign: 'left', padding: '8px' }}>{t('preferencesImportSettings', 'Module settings')}</caption>
          <thead><tr>{[t('presetFeatureColumn', 'Module'), t('preferencesImportSetting', 'Setting'), t('presetBeforeColumn', 'Before'), t('presetAfterColumn', 'After'), t('preferencesImportOrigin', 'Value source')].map(label => <th key={label} scope="col" style={cellStyle}>{label}</th>)}</tr></thead>
          <tbody>{settings.map(row => <tr key={`${row.featureId}:${row.key}`}><th scope="row" style={cellStyle}>{name(row.featureId)}</th><td style={cellStyle}>{settingName(row.featureId, row.key)}</td><td style={cellStyle}>{settingText(row.before)}</td><td style={cellStyle}>{settingText(row.after)}</td><td style={cellStyle}>{sourceText(row.source)}</td></tr>)}</tbody>
        </table></div> : null}
      </> : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '12px' }}>
        {review ? <RedwoodButton data-testid="preferences-import-apply" disabled={!canApply} busy={state === 'busy'} icon={review.mode === 'restore' ? 'history' : 'check'} variant="primary" onClick={() => invoke('apply')}>
          {review.mode === 'restore' ? t('preferencesImportRestore', 'Restore reviewed preferences') : t('preferencesImportApply', 'Apply reviewed import')}
        </RedwoodButton> : null}
        {outcome?.canRestore && outcome.status === 'applied-verified' ? <RedwoodButton data-testid="preferences-import-restore" disabled={!canRestore} icon="history" onClick={() => invoke('restore')}>{t('preferencesImportReviewRestore', 'Review restoration')}</RedwoodButton> : null}
        {!uncertain && (effectiveState === 'expired' || effectiveState === 'conflict' || effectiveState === 'error' || outcome?.status === 'conflict' || outcome?.status === 'rejected') ? <RedwoodButton data-testid="preferences-import-refresh" disabled={busy} icon="refresh" onClick={() => { if (!busy) props.onRefresh(); }}>{t('preferencesImportRefresh', 'Refresh review')}</RedwoodButton> : null}
        <RedwoodButton data-testid="preferences-import-dismiss" disabled={state === 'busy'} icon="close" onClick={() => { if (state !== 'busy') props.onDismiss(); }}>{t('preferencesImportDismiss', 'Close review')}</RedwoodButton>
      </div>
    </fieldset>
  );
}
