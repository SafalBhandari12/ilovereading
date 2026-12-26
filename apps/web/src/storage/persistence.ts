/** Whether the browser keeps files when the device runs low on space. Undefined when it does not say. */
export async function isKeptByBrowser(): Promise<boolean | undefined> {
  try {
    return await navigator.storage.persisted();
  } catch {
    return undefined;
  }
}

let hasAsked = false;

/**
 * Asks once per visit, when a book was just stored and there is something to lose. Some browsers
 * show a question, others decide alone. The answer is shown with the storage use.
 */
export async function askToKeepFiles(): Promise<void> {
  if (hasAsked || await isKeptByBrowser() !== false) return;
  hasAsked = true;
  // The question may stay open for as long as the reader likes, and the book must not wait for it.
  void requestKeeping();
}

export async function requestKeeping(): Promise<boolean> {
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
