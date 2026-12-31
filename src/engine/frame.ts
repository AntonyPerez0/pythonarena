// The page inside the hidden frame that holds the run worker (src/engine/runner.ts). A module of its own,
// without imports, because vite.config.ts allows this one script by its hash in every page's policy: a
// srcdoc frame is under its page's policy as well as its own.

/**
 * Starts the worker from the text the page sends, then passes messages both ways. It never looks at them:
 * what comes from the worker may come from the program, and the page checks it (src/engine/messages.ts).
 */
export const FRAME_SCRIPT = `
addEventListener("message", (e) => {
  const port = e.ports[0];
  if (e.source !== parent || !port) return;
  let worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([e.data], { type: "text/javascript" })));
  } catch (err) {
    port.postMessage({ error: String(err) });
    return;
  }
  worker.onmessage = (m) => port.postMessage({ data: m.data });
  worker.onerror = (m) => port.postMessage({ error: String(m.message || "") });
  port.onmessage = (m) => worker.postMessage(m.data.data, m.data.transfer);
});
`;

/**
 * No connection, image, font, style or frame; scripts only from memory (blob:), which is how the worker
 * starts and loads Pyodide. The worker inherits all of it. 'unsafe-inline' is for the script above, which
 * the page's own policy allows only by its hash; it allows nothing in a worker.
 */
const FRAME_POLICY = "default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:";

export const FRAME_HTML = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}"><title>Python</title><script>${FRAME_SCRIPT}</script>`;
