export function trackColumnResize(target, event, move, finish) {
  const doc = target.ownerDocument;
  const win = doc.defaultView;
  const body = doc.body;
  if (body.classList.contains("mi-resizing")) return false;
  const { pointerId } = event;
  target.setPointerCapture(pointerId);
  body.classList.add("mi-resizing");
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const end = e => {
    if ("pointerId" in e && e.pointerId !== pointerId) return;
    listeners.abort();
    body.classList.remove("mi-resizing");
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    finish(e.type === "pointerup" && target.isConnected ? e : null);
  };
  target.addEventListener("pointermove", e => {
    if (e.pointerId === pointerId) move(e);
  }, options);
  // Capture loss is delivered to the document if the editor removes the table.
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    doc.addEventListener(type, end, options);
  }
  for (const type of ["blur", "pagehide", "unload"]) win.addEventListener(type, end, { signal: listeners.signal });
  return true;
}
