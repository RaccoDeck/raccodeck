const RETIRED_MY_ROLES_HOST_ID = 'nsp-role-finder-myroles-host';
const RETIRED_GROUPING_STYLE_ID = 'nsp-account-switcher-grouping-style';
const RETIRED_GROUP_HEADER_SELECTOR =
  '[data-nsp-switcher-group-header="1"][data-nsp-switcher-group-owner="grouping"]';

/** Remove only artifacts owned by the retired role-menu modules. */
export function purgeRetiredRoleMenuArtifacts(documentRef: Document): void {
  documentRef.getElementById(RETIRED_MY_ROLES_HOST_ID)?.remove();
  documentRef.querySelectorAll(RETIRED_GROUP_HEADER_SELECTOR).forEach((node) => node.remove());
  documentRef.getElementById(RETIRED_GROUPING_STYLE_ID)?.remove();
}
