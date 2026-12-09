import {redwoodPrimitiveCss} from '../../core/ui-kit/redwood-primitive-styles';
/** Preserve Redwood component scoping while inheriting the owning shell's tokens. */
export const studioInheritedThemeCss=(selector:string)=>`${selector}{color-scheme:inherit;${[...new Set(Array.from(redwoodPrimitiveCss.matchAll(/(--nsp-rds-[a-z0-9-]+)\s*:/g),match=>match[1]))].map(name=>`${name}:inherit;`).join('')}}`;
/** The account host and portable editor share the same resolved dark palette. */
export const studioThemeCss=(selector:string)=>`${selector}{color-scheme:dark;--nsp-rds-text-primary:#f4f1ec;--nsp-rds-text-secondary:#c1bcb5;--nsp-rds-text-disabled:#9d9790;--nsp-rds-text-link:#8dd8f2;--nsp-rds-text-info:#8dd8f2;--nsp-rds-text-success:#aed786;--nsp-rds-text-danger:#ffb3a9;--nsp-rds-text-warning:#ffd39a;--nsp-rds-surface-base:#262522;--nsp-rds-surface-page:#1b1b19;--nsp-rds-surface-subtle:#32312d;--nsp-rds-surface-muted:#32312d;--nsp-rds-surface-selected:#25434e;--nsp-rds-surface-success:#263721;--nsp-rds-surface-danger:#482622;--nsp-rds-border-divider:#77716a;--nsp-rds-border-focus:#e9e0d2;--nsp-rds-button-primary-surface:#f4eadb;--nsp-rds-button-primary-text:#211d18;--nsp-rds-button-secondary-surface:#ffffff15;--nsp-rds-button-secondary-text:#f4f1ec;--nsp-rds-field-surface:#22221f;--nsp-rds-field-border:#948c81;--nsp-rds-overlay-hover:#ffffff18;}`;
export const studioCss=redwoodPrimitiveCss+`
.nsp-fsm-studio{font:var(--nsp-rds-type-body);color:var(--nsp-rds-text-primary);background:var(--nsp-rds-surface-page);min-width:0;padding:16px;}
.nsp-fsm-studio *{box-sizing:border-box;}
${studioThemeCss('.nsp-fsm-studio[data-theme=dark]')}
${studioInheritedThemeCss('.nsp-fsm-studio[data-theme=inherit]')}
.nsp-fsm-studio :focus-visible{outline:2px solid var(--nsp-rds-border-focus);outline-offset:3px;}
.nsp-fsm-studio summary{cursor:pointer;padding:10px 0;font-weight:600;}
.nsp-fsm-studio .nsp-fsm-filter-toggle{display:inline-flex;align-items:center;gap:8px;margin-inline-end:12px;}
.nsp-fsm-studio .nsp-fsm-filters input[type=checkbox]{appearance:auto;width:16px;height:16px;min-height:16px;padding:0;flex:none;}
.nsp-fsm-studio .nsp-fsm-filter-scroll{overflow:auto;max-width:100%;border:1px solid var(--nsp-rds-border-divider);border-radius:6px;}
.nsp-fsm-studio .nsp-fsm-filter-table{border-collapse:collapse;width:100%;min-width:730px;background:var(--nsp-rds-surface-base);}
.nsp-fsm-studio .nsp-fsm-filter-table caption{text-align:left;padding:12px;font-weight:600;}
.nsp-fsm-studio .nsp-fsm-filter-table th{background:var(--nsp-rds-surface-subtle);text-align:left;font-weight:600;}
.nsp-fsm-studio .nsp-fsm-filter-table th,.nsp-fsm-studio .nsp-fsm-filter-table td{padding:10px 12px;border-bottom:1px solid var(--nsp-rds-border-divider);vertical-align:top;}
.nsp-fsm-studio .nsp-fsm-filter-code{display:block;font:12px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-width:420px;max-height:80px;overflow:auto;margin:6px 0 0;}
.nsp-fsm-studio .nsp-fsm-filter-group{background:var(--nsp-rds-surface-subtle);}
.nsp-fsm-studio .nsp-fsm-filter-close{font-weight:600;color:var(--nsp-rds-text-secondary);}
.nsp-fsm-studio .nsp-fsm-filter-actions{display:flex;flex-wrap:wrap;gap:5px;min-width:175px;max-width:245px;}
.nsp-fsm-studio .nsp-fsm-filter-badge{display:inline-block;border:1px solid var(--nsp-rds-border-divider);border-radius:4px;padding:2px 6px;color:var(--nsp-rds-text-info);font-size:12px;}
.nsp-fsm-studio .nsp-fsm-filter-editor{margin:16px 0;padding:16px;border:1px solid var(--nsp-rds-border-divider);border-radius:6px;background:var(--nsp-rds-surface-base);display:grid;gap:12px;max-width:850px;}
.nsp-fsm-studio .nsp-fsm-filters [hidden]{display:none!important;}
.nsp-fsm-studio .nsp-fsm-wide details{margin:12px 0;}
.nsp-fsm-studio .nsp-fsm-header{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:16px;}
.nsp-fsm-studio h1{font:var(--nsp-rds-type-section-title);margin:0;}
.nsp-fsm-studio h2,.nsp-fsm-studio h3{font:var(--nsp-rds-type-subsection-title);margin:10px 0;}
.nsp-fsm-studio .nsp-fsm-muted{color:var(--nsp-rds-text-secondary);font-size:12px;}
.nsp-fsm-studio .nsp-fsm-toolbar{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:10px 0;}
.nsp-fsm-studio .nsp-fsm-tabs{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--nsp-rds-border-divider);padding-bottom:10px;}
.nsp-fsm-studio .nsp-fsm-tabs button[aria-pressed=true]{background:var(--nsp-rds-surface-selected);color:var(--nsp-rds-text-link);}
.nsp-fsm-studio .nsp-fsm-layout{display:grid;grid-template-columns:185px minmax(280px,1fr) minmax(270px,340px);gap:16px;margin-top:16px;align-items:start;}
.nsp-fsm-studio .nsp-fsm-main{min-width:0;}
.nsp-fsm-studio .nsp-fsm-layout[data-overview=true]{grid-template-columns:185px minmax(0,1fr);}
.nsp-fsm-studio .nsp-fsm-layout[data-overview=true] .nsp-fsm-grid{grid-template-columns:repeat(auto-fit,minmax(250px,1fr));align-items:start;}
.nsp-fsm-studio .nsp-fsm-layout[data-overview=true] .nsp-fsm-node h3{padding-bottom:10px;border-bottom:1px solid var(--nsp-rds-border-divider);}
.nsp-fsm-studio .nsp-fsm-layout[data-overview=true] .nsp-fsm-branches{margin-top:12px;}
.nsp-fsm-studio .nsp-fsm-diagram{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);}
.nsp-fsm-studio .nsp-fsm-connector{display:flex;gap:8px;align-items:center;padding:8px;border-bottom:2px solid var(--nsp-rds-text-info);font-size:12px;}
.nsp-fsm-studio .nsp-fsm-diagram[data-conditional=true] .nsp-fsm-connector{border-bottom-style:dashed;}
.nsp-fsm-studio .nsp-fsm-sidebar{display:grid;gap:7px;min-width:0;}
.nsp-fsm-studio .nsp-fsm-sidebar button{justify-content:flex-start;text-align:left;overflow-wrap:anywhere;}
.nsp-fsm-studio .nsp-fsm-sidebar button[aria-current=true]{background:var(--nsp-rds-surface-selected);}
.nsp-fsm-studio .nsp-fsm-inspector{background:var(--nsp-rds-surface-base);padding:14px;border:1px solid var(--nsp-rds-border-divider);border-radius:6px;min-width:0;}
.nsp-fsm-studio .nsp-fsm-inspector .nsp-rds-field{margin-bottom:12px;}
.nsp-fsm-studio textarea{resize:vertical;min-height:75px;width:100%;}
.nsp-fsm-studio input,.nsp-fsm-studio select{max-width:100%;min-width:0;}
.nsp-fsm-studio .nsp-fsm-path{font:12px/1.5 monospace;overflow-wrap:anywhere;color:var(--nsp-rds-text-secondary);margin-bottom:12px;}
.nsp-fsm-studio .nsp-fsm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;}
.nsp-fsm-studio .nsp-fsm-node{background:var(--nsp-rds-surface-base);border:1px solid var(--nsp-rds-border-divider);border-left:3px solid var(--nsp-rds-text-info);border-radius:6px;padding:14px;min-width:0;overflow-wrap:anywhere;}
.nsp-fsm-studio .nsp-fsm-node[data-selected=true]{border-color:var(--nsp-rds-border-focus);background:var(--nsp-rds-surface-selected);}
.nsp-fsm-studio .nsp-fsm-node button{max-width:100%;white-space:normal;text-align:left;}
.nsp-fsm-studio .nsp-fsm-node[draggable=true]{cursor:grab;}
.nsp-fsm-studio .nsp-fsm-branches{border-left:1px solid var(--nsp-rds-border-divider);margin-left:12px;padding-left:18px;display:grid;gap:9px;}
.nsp-fsm-studio .nsp-fsm-node-title{font-weight:600;margin-bottom:4px;}
.nsp-fsm-studio .nsp-fsm-breadcrumb{display:flex;align-items:center;gap:4px;flex-wrap:wrap;}
.nsp-fsm-studio .nsp-fsm-source{width:100%;min-height:550px;font:13px/1.6 monospace;tab-size:2;white-space:pre;border:1px solid var(--nsp-rds-field-border);background:var(--nsp-rds-field-surface);color:var(--nsp-rds-text-primary);padding:14px;}
.nsp-fsm-studio .nsp-fsm-source-banner{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 14px;background:var(--nsp-rds-surface-subtle);border:1px solid var(--nsp-rds-border-divider);border-left:4px solid var(--nsp-rds-text-info);border-radius:6px;margin:8px 0 12px;font-size:13px;}
.nsp-fsm-studio .nsp-fsm-source-banner-body{display:flex;align-items:center;gap:10px;min-width:0;flex:1;}
.nsp-fsm-studio .nsp-fsm-source-banner-icon{flex:none;color:var(--nsp-rds-text-info);}
.nsp-fsm-studio .nsp-fsm-toolbar-divider{width:1px;height:24px;background:var(--nsp-rds-border-divider);margin:0 4px;flex:none;}
.nsp-fsm-studio .nsp-fsm-wide{margin-top:14px;}
.nsp-fsm-studio .nsp-fsm-diff{font:12px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere;}
.nsp-fsm-studio .nsp-fsm-diff-line{padding:2px 8px;}
.nsp-fsm-studio .nsp-fsm-diff-line[data-kind=added]{background:var(--nsp-rds-surface-success);border-left:3px solid var(--nsp-rds-text-success);}
.nsp-fsm-studio .nsp-fsm-diff-line[data-kind=removed]{background:var(--nsp-rds-surface-danger);border-left:3px solid var(--nsp-rds-text-danger);}
.nsp-fsm-studio .nsp-fsm-status{padding:10px 0;overflow-wrap:anywhere;}
.nsp-fsm-studio .nsp-fsm-status[data-error=true]{color:var(--nsp-rds-text-danger);}
.nsp-fsm-studio .nsp-fsm-inline{display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
.nsp-fsm-studio .nsp-fsm-modal{padding:16px;border:1px solid var(--nsp-rds-border-focus);border-radius:6px;background:var(--nsp-rds-surface-base);margin:12px 0;}
.nsp-fsm-studio .nsp-fsm-logic{padding:10px;margin:8px 0;border-left:3px solid var(--nsp-rds-border-divider);background:var(--nsp-rds-surface-subtle);}
.nsp-fsm-studio .nsp-fsm-logic>.nsp-rds-field{margin:6px 0;}
.nsp-fsm-studio .nsp-fsm-phone{width:min(290px,100%);margin:18px auto;border:5px solid var(--nsp-rds-text-primary);border-radius:24px;background:var(--nsp-rds-surface-base);padding:16px;}
.nsp-fsm-studio .nsp-fsm-phone-title{font:var(--nsp-rds-type-subsection-title);padding-bottom:12px;border-bottom:1px solid var(--nsp-rds-border-divider);}
.nsp-fsm-studio .nsp-fsm-phone-field{padding:10px 0;overflow-wrap:anywhere;}
.nsp-fsm-studio .nsp-fsm-phone-control{min-height:36px;border:1px solid var(--nsp-rds-border-divider);border-radius:4px;padding:8px;margin-top:6px;background:var(--nsp-rds-surface-subtle);}
.nsp-fsm-studio .nsp-fsm-phone-control[data-type=textarea]{min-height:60px;}
.nsp-fsm-studio .nsp-fsm-phone-control[data-type=image],.nsp-fsm-studio .nsp-fsm-phone-control[data-type=signature]{min-height:75px;border-style:dashed;display:grid;place-items:center;}
.nsp-fsm-studio .nsp-fsm-hidden-field{opacity:.6;}
.nsp-fsm-studio .nsp-fsm-routing-lanes{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;}
.nsp-fsm-studio .nsp-fsm-graph{position:relative;min-height:260px;margin:12px 0;}
.nsp-fsm-studio .nsp-fsm-graph svg{display:block;width:100%;overflow:visible;}
.nsp-fsm-studio .nsp-fsm-graph svg text{fill:var(--nsp-rds-text-primary);font:12px sans-serif;}
.nsp-fsm-studio .nsp-fsm-edge{border-left:2px solid var(--nsp-rds-text-info);margin:7px 0;padding:8px 12px;background:var(--nsp-rds-surface-base);}
.nsp-fsm-studio .nsp-fsm-edge[data-conditional=true]{border-left-style:dashed;}
.nsp-fsm-studio .nsp-fsm-footer{margin-top:18px;padding-top:12px;border-top:1px solid var(--nsp-rds-border-divider);}
.nsp-fsm-studio [hidden]{display:none!important;}
@media(max-width:1000px){.nsp-fsm-studio .nsp-fsm-layout{grid-template-columns:150px minmax(0,1fr);}.nsp-fsm-studio .nsp-fsm-inspector{grid-column:1/-1;}}
@media(max-width:600px){.nsp-fsm-studio .nsp-fsm-layout{display:flex;flex-direction:column;}.nsp-fsm-studio .nsp-fsm-layout>*{width:100%;}.nsp-fsm-studio .nsp-fsm-sidebar{grid-template-columns:repeat(2,minmax(0,1fr));}.nsp-fsm-studio .nsp-fsm-diagram{grid-template-columns:1fr;}.nsp-fsm-studio{padding:10px;}}
`;
