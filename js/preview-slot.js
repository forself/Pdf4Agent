// Keep at most one parsed document per pane. A new view of the same PDF
// supersedes pending page work but can share a still-loading document.
export function createPreviewSlot() {
  let current, render;
  function reset() {
    render?.abort();
    if (!current) return;
    current.loading.abort();
    current.ready.then(doc => doc.close()).catch(() => {});
    current = null;
  }
  function start(bytes) {
    if (current?.bytes !== bytes) reset();
    if (!current) {
      const loading = new AbortController();
      const ready = PDFTools.openPreview(bytes, loading.signal);
      current = {bytes, loading, ready};
      ready.catch(() => {
        if (current?.ready === ready) current = null;
      });
    }
    render?.abort();
    render = new AbortController();
    return {ready:current.ready, signal:render.signal};
  }
  return {start, reset};
}

// Compress adjacent runs without changing a manually specified page order.
export function formatPages(indices) {
  const ranges = [];
  for (let i = 0; i < indices.length; i++) {
    const first = indices[i] + 1;
    while (indices[i + 1] === indices[i] + 1) i++;
    const last = indices[i] + 1;
    ranges.push(first === last ? String(first) : first + '-' + last);
  }
  return ranges.join(',');
}
