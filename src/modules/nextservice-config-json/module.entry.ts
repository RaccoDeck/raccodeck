import type {FeatureContext,FeatureEntry,FeaturePanelHelpers} from '../../core/feature-contract';
import {openWorkbench} from '../../core/ui-kit/workbench';
import type {FsmAccountHostOptions} from './studio-account-host';

export type NextServicePanelOptions=FsmAccountHostOptions;
/** Account reads begin only when the user opens this panel. No page-load launcher. */
export async function renderNextServiceConfigJsonPanel(
 container:HTMLElement,context:FeatureContext={url:location.href},helpers?:FeaturePanelHelpers,options:FsmAccountHostOptions={},
):Promise<void>{
 const {renderFsmAccountHost}=await import('./studio-account-host');
 if(context.scope?.signal.aborted)return;
 await renderFsmAccountHost(container,context,helpers,options);
}
const entry:FeatureEntry={
 onAction(context){openWorkbench({initialFeatureId:'nextservice-config-json',context});},
 renderPanel:renderNextServiceConfigJsonPanel,
};
export default entry;
