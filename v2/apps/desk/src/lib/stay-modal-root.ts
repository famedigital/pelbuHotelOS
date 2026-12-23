import { STAY_SHEET_MODAL_ROOT_ID } from "@hos-v2/ui";

/**
 * On phones StayHub is a modal Vaul sheet: anything portaled to <body> is outside its
 * focus/scroll scope, so taps read as "outside" and inputs never keep focus. Mount
 * nested bills inside the sheet's modal root when it exists.
 */
export function stayModalPortalTarget(isPhone: boolean): HTMLElement {
  if (isPhone) {
    const root = document.getElementById(STAY_SHEET_MODAL_ROOT_ID);
    if (root) return root;
  }
  return document.body;
}
