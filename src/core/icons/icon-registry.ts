/** Runtime-safe icon definitions. Native NetSuite geometry is never shipped. */
export type IconSize = 12 | 16 | 18 | 20 | 24;
export type IconName =
  | 'badge' | 'braces' | 'clipboard' | 'columns' | 'command' | 'database' | 'file-code' | 'file-search' | 'folder-code' | 'history' | 'keyboard' | 'layout' | 'list-tree' | 'paintbrush' | 'panel' | 'route' | 'search' | 'shield' | 'sparkles' | 'table' | 'terminal' | 'text-cursor' | 'wrench' | 'download' | 'upload' | 'code' | 'save' | 'activity' | 'external-link' | 'list-ordered' | 'copy' | 'eye-off' | 'list' | 'star'
  | 'check' | 'close' | 'edit' | 'eye' | 'function' | 'globe' | 'lock' | 'warning' | 'spinner' | 'book-open' | 'settings' | 'power' | 'panels' | 'panel-open' | 'refresh' | 'trash' | 'buy-me-a-coffee'
  | 'bolt' | 'chevron-down' | 'chevron-right' | 'chevron-left' | 'pin' | 'tag' | 'compass' | 'rocket' | 'package' | 'tree' | 'timer' | 'file-diff' | 'file-csv' | 'file-tsv' | 'file-excel' | 'star-filled' | 'folder' | 'target' | 'link' | 'filter' | 'share'
  | 'script' | 'workflow' | 'fold' | 'unfold' | 'plus' | 'sun' | 'moon' | 'monitor';
export type IconNode = readonly ['path' | 'rect' | 'circle' | 'ellipse' | 'text', Readonly<Record<string, string>>, string?];
export interface IconDefinition { readonly fallback: readonly IconNode[]; readonly mode: 'fill' | 'stroke'; readonly nativeId?: string; readonly viewBox: '0 0 24 24'; }
const p = (d: string): IconNode => ['path', { d }];
const c = (cx: string, cy: string, r: string): IconNode => ['circle', { cx, cy, r }];
const text = (x: string, y: string, value: string): IconNode => ['text', { fill: 'currentColor', 'font-family': 'Arial,sans-serif', 'font-size': '5.2', 'font-weight': '700', 'letter-spacing': '-.45', 'stroke': 'none', x, y }, value];
// Independently drawn clockwise arrow following Redwood's refresh metaphor.
// The open arc and explicit head stay legible at button size; no native asset.
const refreshArrows = [
  p('M15 18.93A8 8 0 1 1 19 12'),
  p('m16 9 3 3 3-3'),
];
// This output is compatible with Lucide's ISC visual language. `icons:generate`
// can regenerate selected definitions from Lucide's __iconNode without runtime imports.
const shared: Record<string, readonly IconNode[]> = {
  plus: [p('M12 5v14M5 12h14')],
  badge:[c('12','12','8'),p('M8.8 15.2 7 21l5-2.5L17 21l-1.8-5.8')], braces:[p('M9 3H8a3 3 0 0 0-3 3v3a3 3 0 0 1-2 3 3 3 0 0 1 2 3v3a3 3 0 0 0 3 3h1M15 3h1a3 3 0 0 1 3 3v3a3 3 0 0 0 2 3 3 3 0 0 0-2 3v3a3 3 0 0 1-3 3h-1')],
  clipboard:[p('M9 5h6'),p('M9 3h6v4H9z'),p('M6 5H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1'),p('M8 12h8M8 16h6')], columns:[p('M3 5h18v14H3zM10 5v14M16 5v14')],
  command:[p('M18 9a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3z')], database:[p('M4 6c0-2 16-2 16 0v12c0 2-16 2-16 0zM4 6c0 2 16 2 16 0M4 12c0 2 16 2 16 0')],
  'file-code':[p('M6 2h8l4 4v16H6zM14 2v5h5M10 12l-2 2 2 2M14 12l2 2-2 2')], 'file-search':[p('M6 2h8l4 4v16H6zM14 2v5h5'),c('11','15','3'),p('m13.5 17.5 2 2')], 'folder-code':[p('M3 6h7l2 2h9v12H3zM9 13l-2 2 2 2M15 13l2 2-2 2')],
  history:[p('M3 12a9 9 0 1 0 3-6.7M3 4v6h6M12 7v5l3 2')], keyboard:[p('M4 5h16v14H4zM7 9h.01M10 9h.01M13 9h.01M16 9h.01M8 13h.01M11 13h.01M14 13h.01M8 17h8')], layout:[p('M3 3h18v18H3zM3 9h18M9 9v12')], 'list-tree':[p('M7 4v16M7 8h4M7 16h4M11 8v4h6M11 16v-2h6')],
  paintbrush:[p('M14 4l6 6M4 20c2 0 4-1 4-4 0-2 2-4 4-4l7-7-4-4-7 7c0 2-2 4-4 4-2 0-4 2-4 4z')], panel:[p('M3 4h18v16H3zM3 9h18')], route:[c('6','18','2'),c('18','6','2'),p('M8 18h4a4 4 0 0 0 4-4V8')], search:[c('11','11','6'),p('m20 20-4-4')], shield:[p('M12 3l8 4v5c0 5-3.4 8-8 9-4.6-1-8-4-8-9V7z'),p('m9 12 2 2 4-4')],
  sparkles:[p('m12 3-1.5 5.5L5 10l5.5 1.5L12 17l1.5-5.5L19 10l-5.5-1.5zM19 16l-.6 2.4L16 19l2.4.6L19 22l.6-2.4L22 19l-2.4-.6z')], table:[p('M3 5h18v14H3zM3 10h18M8 5v14M16 5v14')], terminal:[p('m5 7 4 4-4 4M12 17h7')], 'text-cursor':[p('M5 4h14M12 4v16M5 20h14M8 9h8M8 15h8')], wrench:[p('M14 6a5 5 0 0 0-6 6L3 17l4 4 5-5a5 5 0 0 0 6-6l-3 3-3-3z')],
  download:[p('M12 3v12M7 10l5 5 5-5M4 21h16')], upload:[p('M12 21V9M7 14l5-5 5 5M4 3h16')], code:[p('m8 9-3 3 3 3M16 9l3 3-3 3')], save:[p('M5 3h12l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7')], activity:[p('M3 12h4l2-6 4 12 2-6h6')], 'external-link':[p('M14 3h7v7M21 3l-9 9M19 14v6H5V5h6')],
  'list-ordered':[p('M9 6h11M9 12h11M9 18h11M4 5h1v3M3 11h2l-2 3h2M3 17h2l-2 3h2')], copy:[p('M9 9h11v11H9zM4 15H3V4h11v1')], 'eye-off':[p('M3 3l18 18M10.5 10.5a2 2 0 0 0 3 3M9.9 5.1A10.8 10.8 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.1 4.1M6.2 6.2C3.8 8 2.5 12 2.5 12S6 19 12 19c1.3 0 2.5-.3 3.5-.7')], list:[p('M8 6h13M8 12h13M8 18h13'),c('4','6','1'),c('4','12','1'),c('4','18','1')], star:[p('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z')],
  check:[p('m5 12 4 4L19 6')], close:[p('m6 6 12 12M18 6 6 18')], edit:[p('M4 20l4-1 11-11-3-3L5 16zM13 8l3 3')], eye:[p('M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z'),c('12','12','3')], function:[p('M9 5H8c-1.5 0-2.3 1-2.6 2.5L3 18M3.5 11H10M13 10l3 3-3 3M10 13h6')], globe:[c('12','12','9'),p('M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18')], lock:[p('M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3')], warning:[p('M12 3 2.5 20h19zM12 9v4M12 17h.01')], spinner:[p('M12 3a9 9 0 1 0 9 9')],
  'book-open':[p('M4 4h7a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4zM20 4h-7a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h7z')], settings:[c('12','12','3'),p('M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.5-2.4 1a7 7 0 0 0-1.7-1L14.5 3h-5L9.2 6a7 7 0 0 0-1.7 1l-2.4-1-2 3.5L5.1 11A7 7 0 0 0 5 12c0 .3 0 .7.1 1l-2 1.5 2 3.5 2.4-1a7 7 0 0 0 1.7 1l.3 3h5l.3-3a7 7 0 0 0 1.7-1l2.4 1 2-3.5-2-1.5c.1-.3.1-.7.1-1z')], power:[p('M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0')], panels:[p('M3 4h18v16H3zM9 4v16M15 4v16')], 'panel-open':[p('M3 4h18v16H3 9h18M15 13h4M17 11l2 2-2 2')], refresh:refreshArrows, trash:[p('M4 7h16M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6')], 'buy-me-a-coffee':[p('M5 7h12v10H5zM17 9h2a2 2 0 0 1 0 4h-2M8 4h6M12 4v3')],
  bolt:[p('m13 2-9 12h7l-1 8 9-12h-7z')], 'chevron-down':[p('m6 9 6 6 6-6')], 'chevron-right':[p('m9 6 6 6-6 6')], 'chevron-left':[p('m15 18-6-6 6-6')], pin:[p('M8 4h8l-1 5 3 3v2H6v-2l3-3-1-5zm4 10v6')], tag:[p('M4 4h8l8 8-8 8-8-8zM8 8h.01')], compass:[c('12','12','9'),p('m15 9-2 4-4 2 2-4z')], rocket:[p('M14 4c3-2 5-2 6-2 0 1 0 3-2 6l-6 6-4-4zM8 14l-3 1-2 4 4-2 1-3M10 16l-2 3 3 2 2-3')], package:[p('m4 7 8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10')], tree:[p('m12 3-5 7h3l-5 7h4l-3 4h12l-3-4h4l-5-7h3z')], timer:[c('12','13','8'),p('M12 5v8l4 2M12 9h4M12 13h4')], 'file-diff':[p('M6 2h8l4 4v16H6zM14 2v5h5M8 11h4M10 9v4M14 16h4')], 'file-csv':[p('M5 2h9l5 5v15H5zM14 2v5h5'), text('6.5', '16', 'CSV')], 'file-tsv':[p('M5 2h9l5 5v15H5zM14 2v5h5'), text('6.5', '16', 'TSV')], 'file-excel':[p('M5 2h9l5 5v15H5zM14 2v5h5'), text('8.5', '16', 'XLS')], 'star-filled':[p('m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z')], folder:[p('M3 6h7l2 2h9v12H3z')], target:[c('12','12','8'),c('12','12','3'),p('M12 2v3M12 19v3M2 12h3M19 12h3')], link:[p('M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1')],
  filter:[p('M22 3H2l8 9.46V19l4 2v-8.54L22 3z')],
  share:[c('18','5','3'),c('6','12','3'),c('18','19','3'),p('m8.59 13.51 6.83 3.98'),p('m15.41 6.51-6.82 3.98')],
  script:[p('M6 2h8l4 4v16H6zM14 2v5h5M10 12l-2 2 2 2M14 12l2 2-2 2')],
  workflow:[c('6','18','2'),c('18','6','2'),p('M8 18h4a4 4 0 0 0 4-4V8')],
  fold:[p('m7 20 5-5 5 5'),p('m7 4 5 5 5-5')], unfold:[p('m7 9 5-5 5 5'),p('m7 15 5 5 5-5')],
  sun:[c('12','12','4'),p('M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41')],
  moon:[p('M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z')],
  monitor:[p('M20 3H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM8 21h8M12 17v4')],
};
/** Native IDs are opt-in only after a human has verified a local sprite report. */
const VERIFIED_NATIVE_IDS: Readonly<Partial<Record<IconName, string>>> = Object.freeze({});
export const ICON_REGISTRY: Readonly<Record<IconName, IconDefinition>> = Object.freeze(Object.fromEntries(Object.entries(shared).map(([name, fallback]) => [name, Object.freeze({ fallback, mode: name === 'star-filled' ? 'fill' as const : 'stroke' as const, nativeId: VERIFIED_NATIVE_IDS[name as IconName], viewBox: '0 0 24 24' as const })])) as Record<IconName, IconDefinition>);
export function getIconDefinition(name: IconName): IconDefinition { return ICON_REGISTRY[name] ?? ICON_REGISTRY.command; }
