import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { acquireScriptLogControls, findScriptLogRefreshButton, type ScriptLogControlsLease } from '../../core/netsuite/script-log-controls';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { t } from '../../ui/i18n';

const CONTAINER_ID = 'nsp-script-log-live-mode';

class ScriptLogLiveModeEntry implements FeatureEntry {
  private container: HTMLDivElement | null = null;
  private controlsLease: ScriptLogControlsLease | null = null;
  private unsubscribeMutations: (() => void) | undefined;
  private toggle: HTMLInputElement | null = null;
  private intervalInput: HTMLInputElement | null = null;
  private countdownLabel: HTMLSpanElement | null = null;
  private refreshInterval: number | null = null;
  private currentCountdown: number = 0;
  private refreshRate: number = 3;
  private isLive: boolean = false;
  private targetDocument: Document | null = null;
  private targetWindow: Window | null = null;

  private clearRefreshInterval(): void {
    if (this.refreshInterval !== null) {
      (this.targetWindow ?? window).clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
  }

  private setupUI(context: FeatureContext) {
    if (!/\/scripting\/(?:script|scriptrecord|scriptdeploy)\.nl/i.test(new URL(context.url).pathname)) return;
    const targetDocument = context.uiAdapter?.contentDocument ?? document;
    const targetWindow = targetDocument.defaultView ?? window;
    this.targetDocument = targetDocument;
    this.targetWindow = targetWindow;

    this.controlsLease = acquireScriptLogControls(targetDocument, 'live');
    if (!this.controlsLease) return;
    this.container = targetDocument.createElement('div');
    this.container.id = CONTAINER_ID;
    this.container.dataset.nspInjected = CONTAINER_ID;
    this.container.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;max-width:100%;box-sizing:border-box;font-size:12px;font-family:inherit;color:#423f3b;';

    const toggleLabel = targetDocument.createElement('label');
    toggleLabel.style.cssText = 'display:inline-flex;align-items:center;min-width:0;overflow-wrap:anywhere;gap:5px;cursor:pointer;user-select:none;margin:0;';

    this.toggle = targetDocument.createElement('input');
    this.toggle.type = 'checkbox';
    this.toggle.style.cssText = 'margin: 0; cursor: pointer; width: 14px; height: 14px; vertical-align: middle;';
    this.toggle.addEventListener('change', () => this.handleToggleChange());

    const spanText = targetDocument.createElement('span');
    spanText.textContent = t('scriptLogLiveModeLabel', 'Live Mode');
    spanText.style.cssText = 'font-weight: 500; font-size: 12px; color: #263b44; vertical-align: middle;';

    toggleLabel.appendChild(this.toggle);
    toggleLabel.appendChild(spanText);

    this.intervalInput = targetDocument.createElement('input');
    this.intervalInput.type = 'number';
    this.intervalInput.min = '1';
    this.intervalInput.max = '300';
    this.intervalInput.step = '1';
    this.intervalInput.value = this.refreshRate.toString();
    this.intervalInput.setAttribute('aria-label', t('scriptLogLiveModeInterval', 'Refresh interval in seconds'));
    this.intervalInput.style.cssText = 'width: 40px; height: 22px; text-align: center; border: 1px solid #d6d4d2; border-radius: 3px; font-size: 12px; color: #263b44; background: #fff; padding: 0 2px; margin-left: 6px; box-sizing: border-box; vertical-align: middle;';
    this.intervalInput.addEventListener('change', () => {
      let val = parseInt(this.intervalInput!.value, 10);
      if (isNaN(val) || val < 1) val = 1;
      if (val > 300) val = 300;
      this.refreshRate = val;
      this.intervalInput!.value = val.toString();
      if (this.isLive) {
        this.currentCountdown = this.refreshRate;
        this.updateCountdownLabel();
      }
    });

    const secondsLabel = targetDocument.createElement('span');
    secondsLabel.textContent = t('scriptLogLiveModeSeconds', 'sec');
    secondsLabel.style.cssText = 'margin-left: 4px; font-size: 11px; color: #73706c; vertical-align: middle;';

    this.countdownLabel = targetDocument.createElement('span');
    this.countdownLabel.setAttribute('aria-live', 'polite');
    this.countdownLabel.setAttribute('aria-atomic', 'true');
    this.countdownLabel.style.cssText = 'margin-left: 6px; font-weight: 600; font-size: 11px; color: #007068; vertical-align: middle; display: none;';

    this.container.appendChild(toggleLabel);
    this.container.appendChild(this.intervalInput);
    this.container.appendChild(secondsLabel);
    this.container.appendChild(this.countdownLabel);

    this.controlsLease.container.append(this.container);
    this.controlsLease.setLiveActivityReader(() => this.isLive);
  }

  private handleToggleChange() {
    // A repeated synthetic/native change event must not orphan the earlier
    // timer. Keep exactly one live refresh loop per mounted control.
    this.clearRefreshInterval();
    this.isLive = !!this.toggle?.checked;
    
    if (this.isLive) {
      if (this.countdownLabel) this.countdownLabel.style.display = 'inline-block';
      this.currentCountdown = this.refreshRate;
      this.updateCountdownLabel();
      
      this.refreshInterval = (this.targetWindow ?? window).setInterval(() => {
        const refreshBtn = this.targetDocument && findScriptLogRefreshButton(this.targetDocument);
        if (!refreshBtn) {
          this.stopLiveMode();
          return;
        }
        this.currentCountdown--;
        if (this.currentCountdown <= 0) {
          refreshBtn.click();
          this.currentCountdown = this.refreshRate;
        }
        this.updateCountdownLabel();
      }, 1000);
    } else {
      this.stopLiveMode();
    }
  }

  private updateCountdownLabel() {
    if (this.countdownLabel && this.isLive) {
      this.countdownLabel.textContent = t('scriptLogLiveModeCountdown', '(Refreshing in {seconds}s)').replace('{seconds}', String(this.currentCountdown));
    }
  }

  private restoreLiveControls(): void {
    if (this.isLive && this.toggle && this.countdownLabel) {
      this.toggle.checked = true;
      this.countdownLabel.style.display = 'inline-block';
      this.updateCountdownLabel();
    }
  }

  private stopLiveMode() {
    this.clearRefreshInterval();
    if (this.countdownLabel) {
      this.countdownLabel.style.display = 'none';
    }
    this.isLive = false;
  }

  private handleVisibilityChange = () => {
    // Pause live mode if page is hidden to save resources
    const targetDocument = this.targetDocument;
    const targetWindow = this.targetWindow ?? window;
    if (targetDocument?.visibilityState === 'hidden' && this.isLive && this.refreshInterval !== null) {
      this.clearRefreshInterval();
    } else if (targetDocument?.visibilityState === 'visible' && this.isLive && !this.refreshInterval) {
      // Resume
      this.currentCountdown = this.refreshRate;
      this.refreshInterval = targetWindow.setInterval(() => {
        const refreshBtn = findScriptLogRefreshButton(targetDocument);
        if (!refreshBtn) {
          this.stopLiveMode();
          return;
        }
        this.currentCountdown--;
        if (this.currentCountdown <= 0) {
          refreshBtn.click();
          this.currentCountdown = this.refreshRate;
        }
        this.updateCountdownLabel();
      }, 1000);
    }
  };

  private async mount(context: FeatureContext): Promise<void> {
    await this.onDisable(context);
    this.setupUI(context);
    this.targetDocument?.addEventListener('visibilitychange', this.handleVisibilityChange);
    const targetDocument = this.targetDocument;
    if (targetDocument) {
      this.unsubscribeMutations = subscribeDomMutations('script-log-live-mode', () => {
        if (this.controlsLease?.isCurrent() && this.container?.parentElement === this.controlsLease.container) return;
        this.controlsLease?.dispose();
        this.controlsLease = null;
        this.container = null;
        this.toggle = null;
        this.intervalInput = null;
        this.countdownLabel = null;
        this.setupUI(context);
        if (!this.controlsLease) {
          this.stopLiveMode();
        } else {
          this.restoreLiveControls();
        }
      }, targetDocument.documentElement);
    }
  }

  async onEnable(context: FeatureContext): Promise<void> {
    await this.mount(context);
  }

  async onPageLoad(context: FeatureContext): Promise<void> {
    await this.mount(context);
  }

  async onDisable(context?: FeatureContext): Promise<void> {
    this.unsubscribeMutations?.();
    this.unsubscribeMutations = undefined;
    this.stopLiveMode();
    this.targetDocument?.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.controlsLease?.dispose();
    this.controlsLease = null;
    if (this.container) {
      this.container.remove();
      this.container = null;
    }
    this.toggle = null;
    this.intervalInput = null;
    this.countdownLabel = null;
    this.targetDocument = null;
    this.targetWindow = null;
  }
}

export default new ScriptLogLiveModeEntry();
