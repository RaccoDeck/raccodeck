export const COLOR_THEME_STYLE_ID = 'nsp-color-theme-style';
export const COLOR_THEME_ACTIVE_CLASS = 'nsp-color-theme-active';
export const COLOR_THEME_EARLY_STYLE_ID = 'nsp-color-theme-early-style';
export const COLOR_THEME_EARLY_CLASS = 'nsp-color-theme-early';
export const COLOR_THEME_DOCUMENT_ATTRIBUTE = 'data-nsp-color-theme';

import {
  getPairedBuiltInColorThemeId,
  normalizeColorThemePalette,
  resolveColorTheme,
  documentThemeTokenBlock,
  type CustomColorTheme,
  type ResolvedColorTheme,
  type ThemePaletteKey,
} from './theme-registry';

export { normalizeColorThemePalette, type ThemePaletteKey };

export type ColorThemeScheme = 'dark' | 'light';

export function getColorThemePreferredScheme(
  settings?: Record<string, unknown>,
  matchMedia: typeof window.matchMedia | undefined = window.matchMedia?.bind(window),
): ColorThemeScheme {
  const mode = String(settings?.themeMode ?? 'system');
  if (mode === 'dark' || mode === 'light') return mode;
  return matchMedia?.('(prefers-color-scheme: dark)').matches === true ? 'dark' : 'light';
}

export function shouldUseColorThemeDarkMode(
  settings?: Record<string, unknown>,
  matchMedia: typeof window.matchMedia | undefined = window.matchMedia?.bind(window),
): boolean {
  return getColorThemePreferredScheme(settings, matchMedia) === 'dark';
}

export function resolveColorThemeForSettings(
  settings?: Record<string, unknown>,
  customThemes: readonly CustomColorTheme[] = [],
  matchMedia: typeof window.matchMedia | undefined = window.matchMedia?.bind(window),
): ResolvedColorTheme {
  const scheme = getColorThemePreferredScheme(settings, matchMedia);
  const paletteId = normalizeColorThemePalette(settings?.themePalette);
  const resolved = resolveColorTheme(paletteId, customThemes);
  if (resolved.scheme === scheme) return resolved;

  const customTheme = customThemes.find((theme) => theme.id === paletteId);
  const pairedId = getPairedBuiltInColorThemeId(customTheme?.baseThemeId ?? paletteId, scheme);
  return resolveColorTheme(pairedId, customThemes);
}

export function isColorThemeIncompatiblePage(url: string): boolean {
  try {
    const path = new URL(url).pathname;
    return [
      '/app/accounting/print/NLSPrintForm.nl',
      '/app/accounting/print/hotprint.nl',
      '/app/accounting/print/barcodeprinter.nl',
      '/core/media/media.nl',
      '/app/common/media/media.nl',
    ].some((blockedPath) => path.includes(blockedPath));
  } catch {
    return false;
  }
}

export function getEarlyColorThemeStyleText(
  theme: ResolvedColorTheme | string | ThemePaletteKey = 'graphite',
  customThemes: readonly CustomColorTheme[] = [],
): string {
  const resolvedTheme = typeof theme === 'string' ? resolveColorTheme(theme, customThemes) : theme;

  return `
    html.${COLOR_THEME_EARLY_CLASS}[${COLOR_THEME_DOCUMENT_ATTRIBUTE}] {
${documentThemeTokenBlock(resolvedTheme.tokens)}
      background: var(--nsp-theme-bg) !important;
      color-scheme: ${resolvedTheme.scheme} !important;
    }

    html.${COLOR_THEME_EARLY_CLASS},
    html.${COLOR_THEME_EARLY_CLASS} body,
    html.${COLOR_THEME_EARLY_CLASS} #body,
    html.${COLOR_THEME_EARLY_CLASS} #body.ns-child-component,
    html.${COLOR_THEME_EARLY_CLASS} #div__body,
    html.${COLOR_THEME_EARLY_CLASS} #pagecontainer,
    html.${COLOR_THEME_EARLY_CLASS} #main_form,
    html.${COLOR_THEME_EARLY_CLASS} .uir-page,
    html.${COLOR_THEME_EARLY_CLASS} .uir-page-body,
    html.${COLOR_THEME_EARLY_CLASS} #ns-dashboard-portlets-container,
    html.${COLOR_THEME_EARLY_CLASS} .ns-dashboard-refresh__body,
    html.${COLOR_THEME_EARLY_CLASS} .ns-dashboard-refresh__layout {
      background: var(--nsp-theme-bg) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} #ns-header,
    html.${COLOR_THEME_EARLY_CLASS} #div__header,
    html.${COLOR_THEME_EARLY_CLASS} #ns_navigation,
    html.${COLOR_THEME_EARLY_CLASS} #ns-header-menu-main,
    html.${COLOR_THEME_EARLY_CLASS} .ns-header,
    html.${COLOR_THEME_EARLY_CLASS} .ns-navbar,
    html.${COLOR_THEME_EARLY_CLASS} .ns-menu,
    html.${COLOR_THEME_EARLY_CLASS} .ns-menuitem,
    html.${COLOR_THEME_EARLY_CLASS} .ns-menuitem > a,
    html.${COLOR_THEME_EARLY_CLASS} .ns-menuitem-selected > a,
    html.${COLOR_THEME_EARLY_CLASS} .ns-portlet,
    html.${COLOR_THEME_EARLY_CLASS} .ns-portlet-body,
    html.${COLOR_THEME_EARLY_CLASS} .portlet,
    html.${COLOR_THEME_EARLY_CLASS} .portletbody,
    html.${COLOR_THEME_EARLY_CLASS} .portletBody,
    html.${COLOR_THEME_EARLY_CLASS} .uir-portlet,
    html.${COLOR_THEME_EARLY_CLASS} .uir-portlet-content,
    html.${COLOR_THEME_EARLY_CLASS} [id*="portlet"],
    html.${COLOR_THEME_EARLY_CLASS} [class*="portlet"],
    html.${COLOR_THEME_EARLY_CLASS} .nltabcontent,
    html.${COLOR_THEME_EARLY_CLASS} .subtabblock,
    html.${COLOR_THEME_EARLY_CLASS} .bdtabblock,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-block,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container,
    html.${COLOR_THEME_EARLY_CLASS} .ns-tasklink-controls,
    html.${COLOR_THEME_EARLY_CLASS} .ns-tasklink-container,
    html.${COLOR_THEME_EARLY_CLASS} .ns-content-panel,
    html.${COLOR_THEME_EARLY_CLASS} .uir-form-header,
    html.${COLOR_THEME_EARLY_CLASS} .uir-summarybox-wrapper,
    html.${COLOR_THEME_EARLY_CLASS} .uir-summarybox,
    html.${COLOR_THEME_EARLY_CLASS} .uir-filters,
    html.${COLOR_THEME_EARLY_CLASS} .uir-filters-header,
    html.${COLOR_THEME_EARLY_CLASS} .uir-filter-panel,
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-controls,
    html.${COLOR_THEME_EARLY_CLASS} .uir-search-results,
    html.${COLOR_THEME_EARLY_CLASS} .uir-pagination,
    html.${COLOR_THEME_EARLY_CLASS} .nrp-header-wrapper,
    html.${COLOR_THEME_EARLY_CLASS} .nrp-body-wrapper,
    html.${COLOR_THEME_EARLY_CLASS} .nrp-content-wrapper,
    html.${COLOR_THEME_EARLY_CLASS} [class^="nrp-"],
    html.${COLOR_THEME_EARLY_CLASS} [class*=" nrp-"],
    html.${COLOR_THEME_EARLY_CLASS} [class*="center-tab" i] {
      background: var(--nsp-theme-surface) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} [class^="nrp-"] div,
    html.${COLOR_THEME_EARLY_CLASS} [class*=" nrp-"] div,
    html.${COLOR_THEME_EARLY_CLASS} [class^="nrp-"] span,
    html.${COLOR_THEME_EARLY_CLASS} [class*=" nrp-"] span {
      background-color: transparent !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .ns-portlet-title,
    html.${COLOR_THEME_EARLY_CLASS} .portletheader,
    html.${COLOR_THEME_EARLY_CLASS} .portletHeader,
    html.${COLOR_THEME_EARLY_CLASS} .uir-portlet-title,
    html.${COLOR_THEME_EARLY_CLASS} .uir-portlet-header,
    html.${COLOR_THEME_EARLY_CLASS} .dashboard-portlet-header,
    html.${COLOR_THEME_EARLY_CLASS} [class*="listheadertd"],
    html.${COLOR_THEME_EARLY_CLASS} [id^="div__lab"] {
      background: var(--nsp-theme-surface-2) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} table,
    html.${COLOR_THEME_EARLY_CLASS} tbody,
    html.${COLOR_THEME_EARLY_CLASS} tr,
    html.${COLOR_THEME_EARLY_CLASS} td,
    html.${COLOR_THEME_EARLY_CLASS} th,
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-row-tr,
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-row-odd,
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-row-even,
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-body-wrapper,
    html.${COLOR_THEME_EARLY_CLASS} .scrollarea,
    html.${COLOR_THEME_EARLY_CLASS} .listtable,
    html.${COLOR_THEME_EARLY_CLASS} .listtexthl,
    html.${COLOR_THEME_EARLY_CLASS} .listtext,
    html.${COLOR_THEME_EARLY_CLASS} .portlettext,
    html.${COLOR_THEME_EARLY_CLASS} .portlettextctr,
    html.${COLOR_THEME_EARLY_CLASS} .portlettextrt {
      background-color: var(--nsp-theme-surface) !important;
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable .uir-list-row-tr > td,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable td.listtext,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable td.listtexthl,
    html.${COLOR_THEME_EARLY_CLASS} .listtable .uir-list-row-tr > td.listtext,
    html.${COLOR_THEME_EARLY_CLASS} .listtable .uir-list-row-tr > td.listtexthl {
      border-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} input:not([type="image"]),
    html.${COLOR_THEME_EARLY_CLASS} textarea,
    html.${COLOR_THEME_EARLY_CLASS} select,
    html.${COLOR_THEME_EARLY_CLASS} button,
    html.${COLOR_THEME_EARLY_CLASS} [role="button"],
    html.${COLOR_THEME_EARLY_CLASS} .dropdownDiv,
    html.${COLOR_THEME_EARLY_CLASS} [nlmultidropdown],
    html.${COLOR_THEME_EARLY_CLASS} [role="menu"],
    html.${COLOR_THEME_EARLY_CLASS} [role="listbox"],
    html.${COLOR_THEME_EARLY_CLASS} [role="option"],
    html.${COLOR_THEME_EARLY_CLASS} [id^="ns-header-menu"],
    html.${COLOR_THEME_EARLY_CLASS} [id*="ns-header-menu"],
    html.${COLOR_THEME_EARLY_CLASS} [class*="ns-header-menu" i] {
      background: var(--nsp-theme-field) !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntG,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntB,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .bntBgB,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .bntBgT,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button input.rndbuttoninpt,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntG .bntBgB,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntG .bntBgT,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntB .bntBgB,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntB .bntBgT,
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntG .bntBgB input[type="button"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntG .bntBgB input[type="submit"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntB .bntBgB input[type="button"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-button .pgBntB .bntBgB input[type="submit"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="button"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-multibutton .pgBntG .bntBgB input[type="submit"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="button"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-multibutton .pgBntB .bntBgB input[type="submit"] {
      background: var(--nsp-theme-border-strong) !important;
      background-color: var(--nsp-theme-border-strong) !important;
      background-image: none !important;
      border-color: var(--nsp-theme-border-strong) !important;
      color: var(--nsp-theme-text) !important;
      fill: var(--nsp-theme-text) !important;
      text-shadow: none !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-print-button-icon {
      filter: brightness(0) invert(86%) !important;
      opacity: 0.96 !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable > tbody > tr:not(.uir-machine-row-last):not(.uir-machine-row-focused) > td,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable td.listtext,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable td.listtexthl,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable .uir-list-row-tr > td,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-row > td,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-totals-row > td {
      border-top-color: var(--nsp-theme-border) !important;
      border-right-color: var(--nsp-theme-border) !important;
      border-bottom-color: var(--nsp-theme-border) !important;
      border-left-color: var(--nsp-theme-border) !important;
      color: var(--nsp-theme-text) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable tr:nth-child(odd) > td.listtext,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable tr:nth-child(odd) > td.listtexthl {
      background: var(--nsp-theme-surface) !important;
      background-color: var(--nsp-theme-surface) !important;
      background-image: none !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable tr:nth-child(even) > td.listtext,
    html.${COLOR_THEME_EARLY_CLASS} .uir-machine-table-container .listtable tr:nth-child(even) > td.listtexthl {
      background: var(--nsp-theme-row-alt) !important;
      background-color: var(--nsp-theme-row-alt) !important;
      background-image: none !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} a,
    html.${COLOR_THEME_EARLY_CLASS} a:visited,
    html.${COLOR_THEME_EARLY_CLASS} .dottedlink,
    html.${COLOR_THEME_EARLY_CLASS} [id^="list-cross-link"],
    html.${COLOR_THEME_EARLY_CLASS} .uir-list-link {
      color: var(--nsp-theme-link) !important;
    }

    html.${COLOR_THEME_EARLY_CLASS} ::placeholder,
    html.${COLOR_THEME_EARLY_CLASS} .text-muted,
    html.${COLOR_THEME_EARLY_CLASS} .smalltext,
    html.${COLOR_THEME_EARLY_CLASS} .uir-label,
    html.${COLOR_THEME_EARLY_CLASS} .fgroup_title,
    html.${COLOR_THEME_EARLY_CLASS} .uir-field-group-title,
    html.${COLOR_THEME_EARLY_CLASS} .uir-summarybox-title {
      color: var(--nsp-theme-muted) !important;
    }
  `;
}
