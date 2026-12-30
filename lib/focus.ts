/** Where the keyboard goes when windows and menus open and close. */

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [contenteditable="true"], [tabindex]';

function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
}

/** Tab goes around inside `box` instead of out to the page behind it. */
export function keepTabInside(box: HTMLElement, e: Pick<KeyboardEvent, "key" | "shiftKey" | "preventDefault">): void {
  if (e.key !== "Tab") return;
  const items = focusables(box);
  const at = document.activeElement;
  const first = items[0] ?? box;
  const last = items[items.length - 1] ?? box;
  const leaving = !box.contains(at) || at === (e.shiftKey ? first : last) || (e.shiftKey && at === box) || items.length === 0;
  if (!leaving) return;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
}

/** What had the keyboard before each open menu. */
const openers = new WeakMap<Element, HTMLElement | null>();

export function rememberOpener(menu: HTMLElement, opener: HTMLElement | null): void {
  openers.set(menu, opener);
}

/** What has the keyboard now. For something in a menu, which is about to
 *  close, that's what the menu was opened from. */
export function currentFocus(): HTMLElement | null {
  const at = document.activeElement as HTMLElement | null;
  if (!at || at === document.body) return null;
  const menu = at.closest('[role="menu"]');
  return menu && openers.has(menu) ? openers.get(menu)! : at;
}

/** Gives the keyboard back, unless something else already took it. */
export function giveFocusBack(to: HTMLElement | null): void {
  const at = document.activeElement;
  if ((!at || at === document.body) && to?.isConnected) to.focus({ preventScroll: true });
}
