// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mountScriptNoteRangeProbeUi } from '../src/modules/sublist-pagination-enhancer/script-note-range-probe-ui';

describe('script-note range probe UI', () => {
  it('mounts after its native data container and releases only its owned host', () => {
    document.body.innerHTML = '<div class="subtabblock"><div id="native-data" class="uir-machine-table-container nsp-fixed-sublist-active"></div><div id="peer">peer</div></div>';
    const data = document.getElementById('native-data')!;
    const ui = mountScriptNoteRangeProbeUi(data, () => undefined)!;
    expect(data.nextElementSibling?.getAttribute('data-nsp-script-note-range-probe')).toBe('1');
    ui.setBusy(true, 'Working');
    expect(document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')?.disabled).toBe(true);
    ui.dispose();
    expect(document.getElementById('native-data')?.classList.contains('nsp-fixed-sublist-active')).toBe(true);
    expect(document.getElementById('peer')?.textContent).toBe('peer');
  });
});
