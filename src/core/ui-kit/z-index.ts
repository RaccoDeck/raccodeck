/**
 * Centralized stacking scale for all injected RaccoDeck UI.
 *
 * Why this exists: with many modules enabled at once, ad-hoc `z-index` values
 * (previously ranging from 1 to 2147483647, with several modules tied at the
 * exact 32-bit max) made overlay stacking non-deterministic — whichever element
 * was inserted last "won". Modules must import these tokens instead of
 * hardcoding numbers so injected surfaces layer predictably relative to each
 * other while staying below NetSuite's own chrome. See the local conflict-review notes.
 *
 * Ordering (low -> high). Every regular RaccoDeck layer remains below the
 * NetSuite menu band. Native menus, popovers and dialogs must retain priority
 * over injected UI; a feature that genuinely needs to block NetSuite must use
 * an explicitly reviewed, feature-specific exception rather than a new global
 * high token:
 *   inline   — adornments in normal page flow (badges, field ids, line numbers)
 *   sticky   — sticky headers / frozen sublist columns
 *   panel    — docked panels, side previews, in-page dropdowns
 *   overlay  — full-page overlays / drawers (focus mode, journey map)
 *   modal    — modal dialogs and their floating menus/toolbars
 *   critical — session / security notices that must sit on top of everything
 */
export const Z_INDEX = {
  inline: 1,
  sticky: 2,
  panel: 10,
  overlay: 20,
  modal: 30,
  critical: 40,
} as const;

/** Upper bound for ordinary injected UI: keep NetSuite menus and dialogs on top. */
export const NETSUITE_MENU_SAFE_Z_INDEX_MAX = 99;

export type ZLayer = keyof typeof Z_INDEX;

/** Resolve a layer token to its numeric z-index. */
export function zIndex(layer: ZLayer): number {
  return Z_INDEX[layer];
}
