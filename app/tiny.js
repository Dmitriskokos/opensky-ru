const path = require("node:path");
const fs = require("node:fs");

// One native process for the session. A failed process is retired for good;
// the bundled Whisper path remains available, including for other languages.
function startTiny(folder, utilityProcess) {
  if (
    !["tinyasr.dll", "en-ru-uk.tzf", "silero_vad.onnx"].every((f) =>
      fs.existsSync(path.join(folder, f)),
    )
  )
    return;
  let child;
  try {
    child = utilityProcess.fork(
      path.join(__dirname, "tiny-worker.js"),
      [folder],
      { serviceName: "TinyASR" },
    );
  } catch {
    console.warn("TinyASR: запуск не удался. Используется Whisper.");
    return;
  }
  let serial = 0,
    closed = false;
  const pending = new Map();
  function close() {
    if (closed) return;
    closed = true;
    for (const complete of [...pending.values()]) complete();
    child.kill();
  }
  function fail() {
    if (!closed) console.warn("TinyASR недоступен. Используется Whisper.");
    close();
  }
  function request(id, bytes, signal) {
    return new Promise((resolve) => {
      if (closed || signal?.aborted) return resolve();
      const timer = setTimeout(fail, 30000);
      function cancel() {
        complete();
      }
      function complete(value) {
        clearTimeout(timer);
        pending.delete(id);
        signal?.removeEventListener("abort", cancel);
        resolve(value);
      }
      pending.set(id, complete);
      signal?.addEventListener("abort", cancel, { once: true });
      if (id)
        try {
          child.postMessage({ id, bytes });
        } catch {
          fail();
        }
    });
  }
  const ready = request(0);
  child.on("exit", fail);
  child.on("error", fail);
  child.on("message", ({ id, text, failed }) => {
    if (failed) return fail();
    pending.get(id)?.(id === 0 ? true : text);
  });
  return {
    close,
    available: async () => !!(await ready) && !closed,
    get active() {
      return !closed;
    },
    recognize: (pcm, signal) => request(++serial, pcm, signal),
  };
}
module.exports = { startTiny };
