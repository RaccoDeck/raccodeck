/**
 * RaccoDeck' namespaced projection of the public Oracle Redwood token language.
 *
 * The variables are deliberately namespaced because content surfaces coexist
 * with NetSuite and other extensions. Oracle Sans is referenced as an optional
 * system font only; the extension does not package proprietary font assets.
 */
// Dark values complete the existing extension/FSM projection; the bundled
// Oracle token catalogue supplies only dark CTA, so this is not certification.
const lightColorCss = `
    --nsp-rds-text-primary: #161513;
    --nsp-rds-text-secondary: #161513b2;
    --nsp-rds-text-disabled: #16151366;
    --nsp-rds-text-inverse: #ffffff;
    --nsp-rds-text-link: #00688c;
    --nsp-rds-text-success: #436b1d;
    --nsp-rds-text-info: #00688c;
    --nsp-rds-text-warning: #8f520a;
    --nsp-rds-text-danger: #b3311f;

    --nsp-rds-surface-base: #ffffff;
    --nsp-rds-surface-page: #fbf9f8;
    --nsp-rds-surface-subtle: #f5f4f2;
    --nsp-rds-surface-muted: #f1efed;
    --nsp-rds-surface-selected: #e4f1f7;
    --nsp-rds-surface-disabled: #1615130a;
    --nsp-rds-surface-success: #f4fceb;
    --nsp-rds-surface-info: #f6fafc;
    --nsp-rds-surface-warning: #fef9f2;
    --nsp-rds-surface-danger: #fff8f7;

    --nsp-rds-border-enabled: #16151380;
    --nsp-rds-border-disabled: #16151333;
    --nsp-rds-border-divider: #1615131f;
    --nsp-rds-border-selected: #227e9e;
    --nsp-rds-border-focus: #161513;
    --nsp-rds-border-warning: #8f520a;
    --nsp-rds-border-danger: #b3311f;

    --nsp-rds-overlay-hover: #16151314;
    --nsp-rds-overlay-active: #16151329;
    --nsp-rds-overlay-scrim: #16151366;

    --nsp-rds-button-primary-surface: #312d2a;
    --nsp-rds-button-primary-text: #ffffff;
    --nsp-rds-button-secondary-surface: #16151314;
    --nsp-rds-button-secondary-text: #161513;
    --nsp-rds-button-danger-surface: #b3311f;
    --nsp-rds-button-danger-text: #ffffff;
    --nsp-rds-field-surface: #ffffff;
    --nsp-rds-field-border: #16151380;
`;
const darkColorCss = `
    --nsp-rds-text-primary: #f4f1ec;
    --nsp-rds-text-secondary: #c1bcb5;
    --nsp-rds-text-disabled: #9d9790;
    --nsp-rds-text-inverse: #161513;
    --nsp-rds-text-link: #8dd8f2;
    --nsp-rds-text-success: #aed786;
    --nsp-rds-text-info: #8dd8f2;
    --nsp-rds-text-warning: #ffd39a;
    --nsp-rds-text-danger: #ffb3a9;
    --nsp-rds-surface-base: #262522;
    --nsp-rds-surface-page: #1b1b19;
    --nsp-rds-surface-subtle: #32312d;
    --nsp-rds-surface-muted: #32312d;
    --nsp-rds-surface-selected: #25434e;
    --nsp-rds-surface-disabled: #ffffff0a;
    --nsp-rds-surface-success: #263721;
    --nsp-rds-surface-info: #25434e;
    --nsp-rds-surface-warning: #463522;
    --nsp-rds-surface-danger: #482622;
    --nsp-rds-border-enabled: #948c81;
    --nsp-rds-border-disabled: #77716a;
    --nsp-rds-border-divider: #77716a;
    --nsp-rds-border-selected: #8dd8f2;
    --nsp-rds-border-focus: #e9e0d2;
    --nsp-rds-border-warning: #ffd39a;
    --nsp-rds-border-danger: #ffb3a9;
    --nsp-rds-overlay-hover: #ffffff18;
    --nsp-rds-overlay-active: #ffffff29;
    --nsp-rds-overlay-scrim: #00000099;
    --nsp-rds-button-primary-surface: #ffffff;
    --nsp-rds-button-primary-text: #000000;
    --nsp-rds-button-secondary-surface: #ffffff15;
    --nsp-rds-button-secondary-text: #f4f1ec;
    --nsp-rds-button-danger-surface: #ffb3a9;
    --nsp-rds-button-danger-text: #161513;
    --nsp-rds-field-surface: #22221f;
    --nsp-rds-field-border: #948c81;
`;
const inheritedColorCss = lightColorCss.replace(/(--nsp-rds-[a-z-]+):[^;]+;/g, '$1: inherit;');

export const redwoodTokenCss = `
  :host, .nsp-rds-scope, :root[data-nsp-extension-surface] {
    color-scheme: light;

    --nsp-rds-font-primary: "Oracle Sans", Arial, Helvetica, sans-serif;
    --nsp-rds-font-display: Georgia, "Times New Roman", serif;
    --nsp-rds-type-page-title: 700 28px/36px var(--nsp-rds-font-primary);
    --nsp-rds-type-section-title: 700 20px/28px var(--nsp-rds-font-primary);
    --nsp-rds-type-subsection-title: 700 16px/24px var(--nsp-rds-font-primary);
    --nsp-rds-type-body: 400 13.75px/20px var(--nsp-rds-font-primary);
    --nsp-rds-type-body-strong: 600 13.75px/20px var(--nsp-rds-font-primary);
    --nsp-rds-type-caption: 600 12px/16px var(--nsp-rds-font-primary);
    --nsp-rds-type-control: 600 13.75px/16px var(--nsp-rds-font-primary);
    --nsp-rds-type-badge: 700 11px/16px var(--nsp-rds-font-primary);

    --nsp-rds-space-xs: 4px;
    --nsp-rds-space-sm: 8px;
    --nsp-rds-space-md: 12px;
    --nsp-rds-space-lg: 16px;
    --nsp-rds-space-xl: 20px;
    --nsp-rds-space-2xl: 24px;
    --nsp-rds-space-3xl: 28px;
    --nsp-rds-space-4xl: 32px;
    --nsp-rds-space-5xl: 36px;
    --nsp-rds-space-6xl: 40px;
    --nsp-rds-space-7xl: 44px;
    --nsp-rds-space-8xl: 48px;

    --nsp-rds-radius-sm: 2px;
    --nsp-rds-radius-md: 4px;
    --nsp-rds-radius-lg: 6px;
    --nsp-rds-radius-xl: 8px;

    --nsp-rds-shadow-xs: 0 1px 4px 0 #0000001f;
    --nsp-rds-shadow-sm: 0 4px 8px 0 #00000029;
    --nsp-rds-shadow-md: 0 6px 12px 0 #00000033;
    --nsp-rds-shadow-lg: 0 8px 16px 0 #0000003d;
    --nsp-rds-shadow-xl: 0 12px 20px 0 #00000047;

    ${lightColorCss}
  }
  @media (prefers-color-scheme: dark) {
    .nsp-rds-scope:not([data-theme]), :root[data-nsp-extension-surface]:not([data-theme]) { color-scheme: dark; ${darkColorCss} }
    :host:not([data-theme]) { color-scheme: dark; ${darkColorCss} }
  }
  [data-theme="dark"] .nsp-rds-scope, :root[data-nsp-extension-surface][data-theme="dark"] { color-scheme: dark; ${darkColorCss} }
  [data-theme="light"] .nsp-rds-scope, :root[data-nsp-extension-surface][data-theme="light"] { color-scheme: light; ${lightColorCss} }
  :host-context([data-theme="dark"]) { color-scheme: dark; ${darkColorCss} }
  :host-context([data-theme="light"]) { color-scheme: light; ${lightColorCss} }
  .nsp-rds-scope[data-theme="dark"] { color-scheme: dark; ${darkColorCss} }
  :host([data-theme="dark"]) { color-scheme: dark; ${darkColorCss} }
  .nsp-rds-scope[data-theme="light"] { color-scheme: light; ${lightColorCss} }
  :host([data-theme="light"]) { color-scheme: light; ${lightColorCss} }
  .nsp-rds-scope .nsp-rds-scope:not([data-theme]) { color-scheme: inherit; ${inheritedColorCss} }
  :host .nsp-rds-scope:not([data-theme]) { color-scheme: inherit; ${inheritedColorCss} }
  .nsp-rds-scope[data-theme="inherit"] { color-scheme: inherit; ${inheritedColorCss} }
  :host([data-theme="inherit"]) { color-scheme: inherit; ${inheritedColorCss} }

`;
