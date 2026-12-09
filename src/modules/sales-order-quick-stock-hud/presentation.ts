import { createSvgIcon } from '../../core/icons/svg-icon';
import { createSemanticBadge } from '../../core/ui-kit/semantic-badge';
import { applySharedShadowStyles } from '../../core/ui-kit/shared-shadow-styles';
import { bindShadowTheme } from '../../core/ui-kit/shadow-theme';
import { createRedwoodButton, redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { formatNumber, t } from '../../ui/i18n';
import type { EvaluatedStockHud } from './stock-calculator';
import { HUD_CLASS } from './row-reader';
import { attachStockHudDetails } from './details';
import { createStockHudDetailModel } from './detail-card';

const css = `${redwoodPrimitiveCss}
  :host { display: block; inline-size: fit-content; max-inline-size: 100%; margin-block-start: var(--nsp-rds-space-xs); }
  .nsp-stock-trigger { max-inline-size: 100%; min-height: 0; padding: 0; border: 0; border-radius: var(--nsp-rds-radius-md); }
  .nsp-stock-badge { max-inline-size: 100%; flex-wrap: wrap; column-gap: var(--nsp-rds-space-xs); row-gap: 0; text-align: start; }
  .nsp-stock-label, .nsp-stock-value { white-space: nowrap; overflow-wrap: normal; word-break: normal; }
  .nsp-stock-value { flex: 0 0 auto; font-variant-numeric: tabular-nums; }
`;
const cleanups = new WeakMap<HTMLElement, () => void>();
const detailsBindings = new WeakMap<HTMLElement, ReturnType<typeof attachStockHudDetails>>();

export function renderStockHudElement(doc: Document, evaluated: EvaluatedStockHud): HTMLElement {
  const hud = doc.createElement('span');
  hud.className = HUD_CLASS;
  hud.dataset.nspInjected = 'sales-order-quick-stock-hud';
  hud.dataset.nspShadowSurface = 'sales-order-quick-stock-hud';
  hud.dataset.stockStatus = evaluated.status;
  hud.dataset.stockLocationSource = evaluated.locationSource ?? 'unknown';
  const root = hud.attachShadow({ mode: 'open' });
  applySharedShadowStyles(root, css);
  const unknown = t('observedValueUnknown', 'Unknown');
  const observed = (value?: number) => value === undefined || !Number.isFinite(value) ? unknown : formatNumber(value, { maximumSignificantDigits: 21 });
  const details = createStockHudDetailModel(evaluated);
  const tone = details.tone;
  let label = `${t('quickStockPageAvailable', 'Page avail')}: ${observed(evaluated.quantityAvailable)}`;
  if (evaluated.status === 'unknown') label = t('quickStockUnavailableShort', 'Stock: unknown');
  else if (evaluated.status === 'limited-stock') label = `${t('quickStockPartialLabel', 'Partial')}: ${observed(evaluated.quantityAvailable)}/${observed(evaluated.quantityRequested)}`;
  else if (evaluated.status === 'out-of-stock') label = `${t('quickStockOutOfStockLabel', 'Out of Stock')}: ${observed(evaluated.quantityAvailable)}`;
  const badge = createSemanticBadge(doc, '', tone, { compact: true });
  badge.classList.add('nsp-stock-badge');
  badge.style.background = `var(--nsp-rds-surface-${tone === 'neutral' ? 'subtle' : tone})`;
  badge.style.color = `var(--nsp-rds-text-${tone === 'neutral' ? 'secondary' : tone})`;
  badge.style.border = '1px solid var(--nsp-rds-border-divider)';
  badge.style.whiteSpace = 'normal';
  badge.style.font = 'var(--nsp-rds-type-badge)';
  badge.style.padding = '1px var(--nsp-rds-space-xs)';
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-live', 'polite');
  badge.setAttribute('aria-atomic', 'true');
  badge.setAttribute('aria-label', label);
  const compactLabel = doc.createElement('span'); compactLabel.className = 'nsp-stock-label'; compactLabel.dataset.stockLabel = '';
  compactLabel.textContent = evaluated.status === 'unknown' ? unknown : t('quickStockPageAvailable', 'Page avail');
  const value = doc.createElement('span'); value.className = 'nsp-stock-value'; value.dataset.stockValue = '';
  value.textContent = evaluated.status === 'unknown' ? '' : evaluated.status === 'limited-stock'
    ? `${observed(evaluated.quantityAvailable)}/${observed(evaluated.quantityRequested)}` : observed(evaluated.quantityAvailable);
  badge.append(createSvgIcon(doc, tone === 'danger' || tone === 'warning' ? 'warning' : 'package', { size: 12 }), compactLabel, value);
  const trigger = createRedwoodButton(doc, { label, variant: 'ghost', className: 'nsp-stock-trigger' });
  trigger.dataset.stockTrigger = '';
  trigger.setAttribute('aria-label', `${label}. ${t('quickStockDetailsAction', 'Show stock details')}`);
  trigger.replaceChildren(badge); root.append(trigger);
  detailsBindings.set(hud, attachStockHudDetails(hud, trigger, details));
  return hud;
}

export function mountStockHudTheme(hud: HTMLElement): void {
  cleanups.get(hud)?.();
  cleanups.set(hud, bindShadowTheme(hud));
}

export function removeStockHud(hud: HTMLElement): void {
  detailsBindings.get(hud)?.destroy();
  detailsBindings.delete(hud);
  cleanups.get(hud)?.();
  cleanups.delete(hud);
  hud.remove();
}

export function stockHudHasFocus(hud: HTMLElement): boolean {
  return hud.ownerDocument.activeElement === hud || Boolean(detailsBindings.get(hud)?.hasFocus());
}
