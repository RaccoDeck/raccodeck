import { describe, expect, it } from 'vitest';
import { buildDependencyGraph, describeNode, dynamicReferencesTo, referencesTo, routingRules, sectionGroups } from '../src/modules/nextservice-config-json/studio-model';

const fixture = () => ({
  config: { preview: true }, dependencies: {}, accounting: {}, asset: { inheritFields: ['serial'] },
  'models/unfamiliar': { prototype: { defaults: { customform: 12 } } },
  program: { projectrules: [] }, recurrence: {}, billing: {}, status: {},
  'routes/scheduler': { views: {} }, 'views/schedule': {}, notification: {}, script: {},
  'reports/site': {}, 'future/extension': { value: true },
  'routes/mobile': {
    event: { article: {
      task: { resources: [
        { '//': 'Site rule', project: [true], case: [7], task: [3], assettype: 1, resources: {
          array: true, parent: ['work', 'contact'],
          child: { record: 'customrecord_asset', filters: [['id', 'anyof', '${event.asset}']], map: [
            { id: 'formulatext:\'work-\'||{internalid}', parent: 'formulatext:\'asset-\'||{internalid}', label: 'Ignore this label' },
          ] }, parent2: ['signoff'],
        } },
        { '//': 'Fallback', project: true, case: true, task: true, resources: ['work', 'contact'] },
      ] },
      projecttask: { resources: [{ task: true, resources: ['signoff'] }] },
      futuretask: { resources: [{ resources: [] }] },
    } },
    work: { label: 'Work report', enable: 'commenced', element: { note: { label: 'Note' } } },
    signoff: { label: 'Work report', enable: ['work', '${ event.site == "work" ? "contact" : "commenced" }'] },
    guarded: { enable: '${ event.flag ? "work" : "contact" }' },
    opaque: { enable: '${ pick("work") }' },
    display: { label: 'work', element: { value: { value: 'work' } }, article: { map: { work: 'work' } } },
  },
});

describe('FSM document-derived navigation model', () => {
  it('flags formula and template references when field or model identifiers change', () => {
    const data = { fields: { notes: { label: 'notes' }, next: { hidden: '${event.notes !== null}' } }, sql: 'SELECT notes FROM task', html: '<span>${notes}</span>', similar: '${event.notes2}', '//old': '${notes}' };
    expect(dynamicReferencesTo(data, 'notes').map(ref => ref.path)).toEqual([['fields','next','hidden'],['sql'],['html']]);
    expect(data.fields.next.hidden).toBe('${event.notes !== null}');
    expect(dynamicReferencesTo({ rule: '${event.a+b}' }, 'a+b')[0]?.path).toEqual(['rule']);
  });
  it('keeps every top-level namespace reachable including unfamiliar ones', () => {
    const value = fixture();
    const groups = sectionGroups(value);
    const paths = groups.flatMap(group => group.paths);
    for (const key of Object.keys(value)) expect(paths).toContainEqual([key]);
    expect(groups.find(group => group.id === 'other')?.paths).toContainEqual(['future/extension']);
    expect(groups.find(group => group.id === 'models')?.paths).toContainEqual(['models/unfamiliar']);
    expect(groups.find(group => group.id === 'routing')?.paths).toContainEqual(['routes/mobile', 'event', 'article', 'projecttask', 'resources']);
    expect(groups.find(group => group.id === 'conditions')?.paths).toContainEqual(['routes/mobile', 'guarded', 'enable']);
    expect(sectionGroups(null)).toEqual([]);
  });

  it('uses configured plain labels and comments without conflating identifiers', () => {
    expect(describeNode(['routes/mobile', 'work'], { label: 'Work report' })).toBe('Work report');
    expect(describeNode(['resources', 4], { '//': 'Maintenance every month' })).toBe('Maintenance every month');
    expect(describeNode(['models/unfamiliar'], {})).toBe('models/unfamiliar');
    expect(describeNode(['field_id'], { label: '${event.label}' })).toBe('field_id');
    expect(describeNode(['field_id'], { label: 'formulatext:{name}' })).toBe('field_id');
    expect(describeNode(['field_id'], { label: '<script>alert(1)</script>' })).toBe('field_id');
  });

  it('discovers ordered resources for every event article and both route shapes', () => {
    const rules = routingRules(fixture());
    expect(rules.map(rule => rule.path)).toEqual([
      ['routes/mobile', 'event', 'article', 'task', 'resources', 0],
      ['routes/mobile', 'event', 'article', 'task', 'resources', 1],
      ['routes/mobile', 'event', 'article', 'projecttask', 'resources', 0],
      ['routes/mobile', 'event', 'article', 'futuretask', 'resources', 0],
    ]);
    expect(rules[0].selectors).toEqual({ project: [true], case: [7], task: [3], assettype: 1 });
    expect(rules[0].lanes.map(lane => lane.label)).toEqual(['parent', 'child', 'parent2']);
    expect(rules[0].lanes[0].refs.map(ref => ref.key)).toEqual(['work', 'contact']);
    expect(rules[0].lanes[1].refs).toEqual([
      { key: 'formulatext:\'work-\'||{internalid}', dynamic: true, path: ['routes/mobile', 'event', 'article', 'task', 'resources', 0, 'resources', 'child', 'map', 0, 'id'] },
    ]);
    expect(rules[1].lanes[0].refs.map(ref => ref.key)).toEqual(['work', 'contact']);
    const value = fixture();
    value['routes/mobile'].event.article.task.resources.reverse();
    expect(routingRules(value).slice(0, 2).map(rule => rule.label)).toEqual(['Fallback', 'Site rule']);
  });

  it('returns only proven literal reference locations for safe renaming', () => {
    const refs = referencesTo(fixture(), 'work');
    expect(refs.filter(ref => ref.kind === 'literal').map(ref => ref.path)).toEqual([
      ['routes/mobile', 'event', 'article', 'task', 'resources', 0, 'resources', 'parent', 0],
      ['routes/mobile', 'event', 'article', 'task', 'resources', 1, 'resources', 0],
      ['routes/mobile', 'signoff', 'enable', 0],
    ]);
    expect(refs.filter(ref => ref.kind === 'dynamic').map(ref => ref.path)).toContainEqual(['routes/mobile', 'guarded', 'enable']);
    expect(refs.filter(ref => ref.kind === 'dynamic').map(ref => ref.path)).toContainEqual(['routes/mobile', 'opaque', 'enable']);
    expect(refs.some(ref => ref.path.includes('label'))).toBe(false);
    expect(refs.some(ref => ref.path.includes('element'))).toBe(false);
    expect(refs.some(ref => ref.path.includes('article') && ref.path.includes('display'))).toBe(false);
    expect(referencesTo(fixture(), '')).toEqual([]);
  });

  it('builds dependency edges from enable outputs without inferring comparison literals or calls', () => {
    const graph = buildDependencyGraph(fixture());
    expect(graph.nodes.filter(node => node.label === 'Work report').map(node => node.id)).toEqual(['work', 'signoff']);
    expect(graph.nodes).toContainEqual({ id: 'contact', label: 'contact', inherited: true });
    expect(graph.nodes).toContainEqual({ id: 'commenced', label: 'commenced', inherited: true });
    expect(graph.edges.filter(edge => edge.to === 'signoff')).toEqual([
      { from: 'work', to: 'signoff', conditional: false, path: ['routes/mobile', 'signoff', 'enable', 0] },
      { from: 'contact', to: 'signoff', conditional: true, path: ['routes/mobile', 'signoff', 'enable', 1] },
      { from: 'commenced', to: 'signoff', conditional: true, path: ['routes/mobile', 'signoff', 'enable', 1] },
    ]);
    expect(graph.edges.filter(edge => edge.to === 'opaque')).toEqual([]);
    expect(graph.edges.filter(edge => edge.to === 'guarded').map(edge => edge.from)).toEqual(['work', 'contact']);
    expect(graph.edges.some(edge => edge.from === 'event.flag')).toBe(false);
    expect(graph.edges.some(edge => edge.from === 'event.site')).toBe(false);
  });

  it('ignores comment-prefixed routing and dependency settings', () => {
    const value = { 'routes/mobile': {
      '//old': { enable: 'work' }, work: { '//enable': 'other' },
      event: { article: { task: { '//resources': [{ resources: ['work'] }] } } },
    } };
    expect(routingRules(value)).toEqual([]);
    expect(referencesTo(value, 'work')).toEqual([]);
    expect(buildDependencyGraph(value).edges).toEqual([]);
  });

  it('does not mistake boolean literals or unreachable logical operands for dependencies', () => {
    const value = { 'routes/mobile': {
      first: { enable: 'true' }, second: { enable: '${event.flag && "work" && false}' },
      third: { enable: '${(event.flag ? "work" : "contact") || "unreachable"}' },
      fourth: { enable: '${event.flag && "discarded" && "work"}' },
      fifth: { enable: '${false ? "unreachable" : event.flag ? "work" : "contact"}' },
    } };
    const graph = buildDependencyGraph(value);
    expect(graph.edges.filter(edge => ['first', 'second'].includes(edge.to))).toEqual([]);
    expect(graph.edges.filter(edge => edge.to === 'third').map(edge => edge.from)).toEqual(['work', 'contact']);
    expect(graph.edges.filter(edge => edge.to === 'fourth').map(edge => edge.from)).toEqual(['work']);
    expect(graph.edges.filter(edge => edge.to === 'fifth').map(edge => edge.from)).toEqual(['work', 'contact']);
  });
});
