/** Hands a file to the browser. Nobody can tell from here whether it was saved in the end. */
export function startDownload(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // A browser that asks where to put the file reads it later.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
