import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { resolveBooleanSetting } from '../../core/utils/settings';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { t } from '../../ui/i18n';
import {
  cleanupSublistPagination,
  classifyNativePaginationCapability,
  createAdHocPaginationPill,
  extractPaginationInfo,
  isPaginatedSelect,
  mountAdHocPaginationPill,
  mutationMayAffectSublistPagination,
  selectSublistPageSize,
  SUBLIST_AUTO_EXPANDED_ATTR,
} from './sublist-pagination-dom';
import { mountScriptNoteRangeProbe } from './script-note-range-probe';

export interface SublistPaginationEnhancerOptions {
  autoExpand: boolean;
  defaultPageSize: 'all' | '100' | '50' | '25' | string;
  maxSafeLines: number;
  showAdHocControl: boolean;
}

let nextObservationOwner = 0;

export class SublistPaginationEnhancerEntry implements FeatureEntry {
  private targetDocument: Document | undefined;
  private targetUrl = '';
  private stopObservation: (() => void) | undefined;
  private stopScriptNoteRangeProbe: (() => void) | undefined;
  private readonly observationOwner = `sublist-pagination-enhancer-${++nextObservationOwner}`;
  private scheduled = false;
  private timeouts = new Map<number, number>();
  private options: SublistPaginationEnhancerOptions = {
    autoExpand: true,
    defaultPageSize: 'all',
    maxSafeLines: 500,
    showAdHocControl: true,
  };

  private scheduleReconcile(delayMs = 0): void {
    if (delayMs === 0) {
      if (this.scheduled) return;
      this.scheduled = true;
      queueMicrotask(() => {
        this.scheduled = false;
        if (this.targetDocument) {
          this.reconcile();
        }
      });
      return;
    }

    if (this.timeouts.has(delayMs)) return;
    const timer = window.setTimeout(() => {
      this.timeouts.delete(delayMs);
      if (this.targetDocument) {
        this.reconcile();
      }
    }, delayMs);
    this.timeouts.set(delayMs, timer);
  }

  private onDocumentClick = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest || target.closest('[data-nsp-injected]')) return;
    if (event.type === 'change' && isPaginatedSelect(target)) {
      this.scheduleReconcile(0);
      return;
    }
    // Check if interaction was on or inside a tab, sublist header, or control bar
    const isInteractive = target.closest(
      '.uir-tabs, .uir-tab-bar, [role="tablist"], [data-widget="TabBar"], .uir-tab-selectable, .uir-tab, .uir-subtab, [role="tab"], .tabtitle, [id*="tab"], [id*="layer"], [id*="note"], [data-tab-id], .uir-list-control-bar, .uir-machine-table-container, table.uir-list-table, [id*="splits"]',
    );
    if (isInteractive) {
      this.scheduleReconcile(0);
      this.scheduleReconcile(150);
      this.scheduleReconcile(400);
      this.scheduleReconcile(800);
      this.scheduleReconcile(1500);
      this.scheduleReconcile(2500);
    }
  };

  private readOptions(context: FeatureContext): SublistPaginationEnhancerOptions {
    const autoExpand = resolveBooleanSetting(context.settings, 'autoExpand', true);
    const rawSize = context.settings?.defaultPageSize;
    const defaultPageSize = typeof rawSize === 'string' && rawSize.trim() ? rawSize.trim() : 'all';
    const rawSafe = Number(context.settings?.maxSafeLines);
    const maxSafeLines = Number.isFinite(rawSafe) && rawSafe > 0 ? rawSafe : 500;
    const showAdHocControl = resolveBooleanSetting(context.settings, 'showAdHocControl', true);

    return {
      autoExpand,
      defaultPageSize,
      maxSafeLines,
      showAdHocControl,
    };
  }

  private reconcile(): void {
    if (!this.targetDocument) return;
    const doc = this.targetDocument;
    const adapter = resolveNetSuiteUiAdapter(doc);
    if (!this.stopScriptNoteRangeProbe) {
      this.stopScriptNoteRangeProbe = mountScriptNoteRangeProbe(doc, this.targetUrl) ?? undefined;
    }

    // INPUT dropdowns are observed only to classify them as unsupported. They
    // never receive guessed SELECT/SDK behavior or an aggregation transport.
    const controls = Array.from(doc.querySelectorAll<HTMLElement>('select, input'));

    for (const control of controls) {
      const capability = classifyNativePaginationCapability(control);
      if (capability.kind === 'unknown' || !isPaginatedSelect(control)) continue;
      const select = control;

      const info = extractPaginationInfo(select);

      // 1. Auto-expand if enabled and conditions met
      const canSelectNativeAll = capability.kind === 'native-all'
        || capability.kind === 'native-page-size-and-all';
      if (this.options.autoExpand && canSelectNativeAll && info.hasAllOption && !info.isCurrentlyAll) {
        const alreadyExpanded = select.getAttribute(SUBLIST_AUTO_EXPANDED_ATTR) === '1';
        if (!alreadyExpanded) {
          const total = info.evidencedTotalCount;
          // Unknown counts cannot establish the automatic expansion safety cap.
          if (total !== undefined && total <= this.options.maxSafeLines) {
            select.setAttribute(SUBLIST_AUTO_EXPANDED_ATTR, '1');
            selectSublistPageSize(select, this.options.defaultPageSize);
            // Refresh info after triggering change
            const updatedInfo = extractPaginationInfo(select);
            if (this.options.showAdHocControl) {
              this.mountPill(select, updatedInfo, adapter.contentMode);
            }
            continue;
          }
        }
      }

      // 2. Ad-hoc live controls if enabled
      if (this.options.showAdHocControl) {
        this.mountPill(select, info, adapter.contentMode);
      }
    }
  }

  private mountPill(select: HTMLSelectElement, info: ReturnType<typeof extractPaginationInfo>, contentMode: string): void {
    const pill = createAdHocPaginationPill(select, info, {
      uiMode: contentMode,
      labels: {
        showAll: t('sublistPaginationShowAll', 'Show all'),
        show25: t('sublistPaginationShow25', 'Show 25'),
        openWorkbench: t('sublistPaginationOpenWorkbench', 'Inspect'),
        prevPage: t('sublistPaginationPrev', 'Previous page'),
        nextPage: t('sublistPaginationNext', 'Next page'),
      },
      // No Inspect action until the real Workbench launch contract is wired.
    });

    mountAdHocPaginationPill(select, pill);
  }

  private mount(context: FeatureContext): void {
    this.options = this.readOptions(context);
    const newDoc = resolveNetSuiteUiAdapter(context.uiAdapter?.contentDocument ?? document).contentDocument;
    if (this.targetDocument === newDoc && this.stopObservation) {
      this.reconcile();
      return;
    }
    this.unmount();
    this.targetDocument = newDoc;
    this.targetUrl = context.url;

    this.reconcile();

    // One pointer interaction produces one click; native keyboard changes need
    // their own notification because selectedIndex need not mutate attributes.
    this.targetDocument.addEventListener('click', this.onDocumentClick, true);
    this.targetDocument.addEventListener('change', this.onDocumentClick, true);

    this.stopObservation = subscribeDomMutations(this.observationOwner, (records) => {
      if (!records.some(mutationMayAffectSublistPagination)) return;
      this.scheduleReconcile(0);
    }, this.targetDocument.documentElement, {
      attributeFilter: ['style', 'class', 'hidden'],
    });
  }

  private unmount(): void {
    this.stopScriptNoteRangeProbe?.();
    this.stopScriptNoteRangeProbe = undefined;
    this.stopObservation?.();
    this.stopObservation = undefined;
    for (const t of this.timeouts.values()) {
      clearTimeout(t);
    }
    this.timeouts.clear();
    if (this.targetDocument) {
      this.targetDocument.removeEventListener('click', this.onDocumentClick, true);
      this.targetDocument.removeEventListener('change', this.onDocumentClick, true);
      cleanupSublistPagination(this.targetDocument);
    }
    this.targetDocument = undefined;
    this.targetUrl = '';
    this.scheduled = false;
  }

  onEnable(context: FeatureContext): void {
    this.mount(context);
  }

  onPageLoad(context: FeatureContext): void {
    this.mount(context);
  }

  onDisable(): void {
    this.unmount();
  }
}

export default new SublistPaginationEnhancerEntry();
