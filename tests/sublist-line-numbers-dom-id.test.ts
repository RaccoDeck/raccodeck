// @vitest-environment happy-dom

import { afterEach, expect, it } from 'vitest';
import {
  applySublistLineNumbers,
  cleanupSublistLineNumbers,
  mutationMayAffectSublistLineNumbers,
} from '../src/modules/sublist-line-numbers/module.entry';

afterEach(() => {
  cleanupSublistLineNumbers(document);
  document.body.innerHTML = '';
});

it('ignores an unrelated SVG attribute mutation without treating its id as animated data', () => {
  document.body.innerHTML = '<svg id="record-icon"><path></path></svg>';
  const svg = document.querySelector('svg')!;
  const observer = new MutationObserver(() => {});
  observer.observe(svg, { attributes: true });
  svg.setAttribute('aria-label', 'Record');
  const [record] = observer.takeRecords();
  observer.disconnect();

  expect(mutationMayAffectSublistLineNumbers(record)).toBe(false);
});

it('ignores an SVG added to a form whose named id control shadows the form property and still numbers native rows', () => {
  document.body.innerHTML = `<form id="main_form">
    <input type="hidden" name="id" value="42">
    <table id="item_splits"><tbody>
      <tr><th>Item</th></tr><tr><td>Widget</td></tr>
    </tbody></table>
  </form>`;
  const form = document.querySelector('form')!;
  const input = form.querySelector('input')!;
  // HTMLFormElement has [LegacyOverrideBuiltIns]: a native control named "id"
  // shadows form.id in browsers. happy-dom's proxy prioritizes inherited
  // properties instead, so supply only that missing platform behavior here.
  // The property returns the real associated DOM control, never a fabricated
  // SVGAnimatedString or an arbitrary non-DOM value.
  Object.defineProperty(form, 'id', { configurable: true, get: () => input });

  const observer = new MutationObserver(() => {});
  observer.observe(form, { childList: true });
  form.append(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  const [record] = observer.takeRecords();
  observer.disconnect();

  expect(record.target).toBe(form);
  expect(mutationMayAffectSublistLineNumbers(record)).toBe(false);
  expect(applySublistLineNumbers(document)).toBe(2);
  expect(document.querySelector('.pt-line-number-cell')?.textContent).toBe('1');
  expect(input.value).toBe('42');
});
