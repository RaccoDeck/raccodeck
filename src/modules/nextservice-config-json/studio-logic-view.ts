import { parseLogic, printLogic, evaluateLogic, type LogicNode } from './studio-expressions';
import { element, button, field, input, select, at, valueText, parseTyped, type StudioViewContext } from './studio-ui';
import type { StudioCopyKey } from './studio-copy';

const defaults: Record<LogicNode['kind'], () => LogicNode> = {
  literal: () => ({ kind: 'literal', value: true }),
  reference: () => ({ kind: 'reference', path: 'event.subsidiary' }),
  compare: () => ({ kind: 'compare', operator: '==', left: { kind: 'reference', path: 'event.subsidiary' }, right: { kind: 'literal', value: 1 } }),
  group: () => ({ kind: 'group', operator: '&&', children: [{ kind: 'literal', value: true }, { kind: 'literal', value: true }] }),
  not: () => ({ kind: 'not', child: { kind: 'literal', value: true } }),
  branch: () => ({ kind: 'branch', test: { kind: 'literal', value: true }, yes: { kind: 'literal', value: true }, no: { kind: 'literal', value: false } }),
};

export function renderLogicEditor(container: HTMLElement, ctx: StudioViewContext) {
  const { dom, tr } = ctx;
  const current = at(ctx.editor.value, ctx.path);
  if (typeof current !== 'string') { container.append(element(dom, 'p', tr('selectSource'))); return; }
  const parsed = parseLogic(current);
  let node = parsed.node;
  let wrapped = parsed.wrapped;
  const invalidFields = new Set<HTMLInputElement | HTMLTextAreaElement>();
  const expression = input(dom, current, true);
  expression.dataset.testid = 'fsm-expression-source';
  const sourceSave = button(dom, tr('save'), () => ctx.mutate(draft => draft.replace(ctx.path, expression.value)));
  const builder = element(dom, 'div');
  const preview = element(dom, 'pre', undefined, 'nsp-fsm-path');
  const result = element(dom, 'div', undefined, 'nsp-fsm-muted');
  result.setAttribute('role', 'status'); result.setAttribute('aria-live', 'polite');
  const visualSave = button(dom, tr('save'), () => {
    if (node && !invalidFields.size) ctx.mutate(draft => draft.replace(ctx.path, printLogic(node!, wrapped)));
  }, { primary: true, id: 'fsm-save-logic' });
  container.append(field(dom, tr('expression'), expression), sourceSave, builder, preview, result, visualSave);

  function refreshPreview(updateSource = true) {
    sourceSave.disabled = invalidFields.size > 0;
    visualSave.disabled = !node || invalidFields.size > 0;
    if (!node) { preview.textContent = ''; result.textContent = tr('unresolved'); return; }
    const printed = printLogic(node, wrapped);
    if (updateSource) expression.value = printed;
    preview.textContent = printed;
    const evaluated = evaluateLogic(node, ctx.sample);
    result.textContent = tr('conditionResult') + ': ' + (evaluated.resolved ? valueText(evaluated.value) : tr('unresolved'));
  }

  function render(updateSource = true) {
    invalidFields.clear(); builder.replaceChildren();
    if (node) builder.append(renderNode(node, next => { node = next; }, 0));
    else builder.append(element(dom, 'p', tr('unsupported'), 'nsp-fsm-muted'), button(dom, tr('replaceLogic'), () => {
      node = { kind: 'literal', value: true }; wrapped = true; render();
    }));
    refreshPreview(updateSource);
  }

  function changeTree(change: () => void) {
    const previous = node ? structuredClone(node) : undefined;
    try { change(); if (node) printLogic(node, wrapped); render(); }
    catch (error) { node = previous; ctx.status(String(error)); render(false); }
  }

  function validateInput(control: HTMLInputElement | HTMLTextAreaElement, apply: () => void, revert: () => void) {
    try {
      apply(); if (node) printLogic(node, wrapped);
      control.setCustomValidity(''); invalidFields.delete(control); refreshPreview();
    } catch (error) {
      revert(); invalidFields.add(control);
      // Technical validation diagnostics follow the host-independent parser exception.
      control.setCustomValidity(error instanceof Error ? error.message : tr('invalid'));
      sourceSave.disabled = true; visualSave.disabled = true; control.reportValidity();
    }
  }

  function renderNode(value: LogicNode, replace: (node: LogicNode) => void, depth: number): HTMLElement {
    const root = element(dom, 'div', undefined, 'nsp-fsm-logic');
    if (depth > 24) { root.append(element(dom, 'div', tr('unsupported'))); return root; }
    const kind = select(dom, Object.keys(defaults).map(key => [key, tr(key as StudioCopyKey)] as const), value.kind);
    kind.setAttribute('aria-label', tr('type'));
    kind.onchange = () => changeTree(() => replace(defaults[kind.value as LogicNode['kind']]())); root.append(kind);
    const child = (label: StudioCopyKey, childNode: LogicNode, set: (next: LogicNode) => void) => {
      root.append(element(dom, 'div', tr(label), 'nsp-fsm-muted'), renderNode(childNode, set, depth + 1));
    };
    if (value.kind === 'literal') {
      const type = select(dom, ['string', 'number', 'boolean', 'null'].map(key => [key, tr(key as StudioCopyKey)] as const), value.value === null ? 'null' : typeof value.value);
      const control = input(dom, value.value === null ? 'null' : String(value.value));
      type.onchange = () => changeTree(() => { value.value = type.value === 'null' ? null : type.value === 'boolean' ? true : type.value === 'number' ? 0 : ''; });
      control.onchange = () => {
        const previous = value.value;
        validateInput(control, () => {
          const candidate = parseTyped(type.value, control.value);
          if (candidate !== null && !['string', 'number', 'boolean'].includes(typeof candidate)) throw new Error('Expected a primitive literal.');
          value.value = candidate as typeof value.value;
        }, () => { value.value = previous; });
      };
      root.append(field(dom, tr('type'), type), field(dom, tr('value'), control));
    } else if (value.kind === 'reference') {
      const control = input(dom, value.path);
      control.onchange = () => {
        const previous = value.path;
        validateInput(control, () => { value.path = control.value; }, () => { value.path = previous; });
      };
      root.append(field(dom, tr('reference'), control));
    } else if (value.kind === 'compare') {
      const operator = select(dom, ['==', '!=', '===', '!==', '<', '<=', '>', '>='].map(op => [op, op] as const), value.operator);
      operator.onchange = () => changeTree(() => { value.operator = operator.value as typeof value.operator; });
      root.append(field(dom, tr('operator'), operator));
      child('left', value.left, next => { value.left = next; }); child('right', value.right, next => { value.right = next; });
    } else if (value.kind === 'not') child('not', value.child, next => { value.child = next; });
    else if (value.kind === 'branch') {
      child('test', value.test, next => { value.test = next; });
      child('yes', value.yes, next => { value.yes = next; }); child('no', value.no, next => { value.no = next; });
    } else if (value.kind === 'group') {
      const operator = select(dom, [['&&', 'AND'], ['||', 'OR']], value.operator);
      operator.onchange = () => changeTree(() => { value.operator = operator.value as '&&' | '||'; });
      root.append(field(dom, tr('operator'), operator));
      value.children.forEach((childNode, index) => {
        root.append(renderNode(childNode, next => { value.children[index] = next; }, depth + 1));
        root.append(button(dom, tr('remove'), () => changeTree(() => { value.children.splice(index, 1); }), { disabled: value.children.length <= 2 }));
      });
      root.append(button(dom, tr('addCondition'), () => changeTree(() => { value.children.push({ kind: 'literal', value: true }); })));
    }
    return root;
  }

  expression.addEventListener('input', () => {
    const next = parseLogic(expression.value); node = next.node; wrapped = next.wrapped; render(false);
  });
  render(false);
}
