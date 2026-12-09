export type SemanticBadgeTone = 'danger' | 'warning' | 'success' | 'info' | 'neutral';

const BADGE_TONES: Record<SemanticBadgeTone, { background: string; color: string }> = {
  danger: { background: '#b91c1c', color: '#ffffff' },
  warning: { background: '#f59e0b', color: '#3a2000' },
  success: { background: '#15803d', color: '#ffffff' },
  info: { background: '#2563eb', color: '#ffffff' },
  neutral: { background: '#52606d', color: '#ffffff' },
};

export interface SemanticBadgeOptions {
  compact?: boolean;
  title?: string;
}

/**
 * Creates the compact rectangular status marker used by RaccoDeck account and
 * role surfaces. Semantic colors communicate state; the label always remains
 * visible so color is never the only signal.
 */
export function createSemanticBadge(
  document: Document,
  label: string,
  tone: SemanticBadgeTone = 'neutral',
  options: SemanticBadgeOptions = {},
): HTMLSpanElement {
  const badge = document.createElement('span');
  const palette = BADGE_TONES[tone];
  badge.textContent = label;
  badge.dataset.nspSemanticBadge = tone;
  badge.style.cssText = [
    'box-sizing:border-box',
    'display:inline-flex',
    'align-items:center',
    'justify-content:center',
    'min-height:20px',
    `padding:${options.compact ? '1px 6px' : '2px 8px'}`,
    'border:0',
    'border-radius:4px',
    `background:${palette.background}`,
    `color:${palette.color}`,
    'font-size:12px',
    'font-weight:700',
    'line-height:16px',
    'white-space:nowrap',
  ].join(';');
  if (options.title) badge.title = options.title;
  return badge;
}
