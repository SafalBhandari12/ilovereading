const triesFor = 60;

/**
 * Focuses the first of the selectors that exists. The list is only drawn again after the device has
 * answered, and may be another one by then, so this looks again for about a second. It stops when the
 * focus went somewhere else in the meantime.
 */
export function focusWhenThere(root: Element | null | undefined, selectors: readonly string[], tries = triesFor, before = document.activeElement) {
  const active = document.activeElement;
  if (!root?.isConnected || (active !== before && active !== document.body)) return;
  const [wanted, ...others] = selectors;
  const target = root.querySelector<HTMLElement>(wanted ?? '') ?? (tries === 0 ? others.map((other) => root.querySelector<HTMLElement>(other)).find(Boolean) : null);
  if (target) target.focus();
  else if (tries > 0) requestAnimationFrame(() => focusWhenThere(root, selectors, tries - 1, before));
}
