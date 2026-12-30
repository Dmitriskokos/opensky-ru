// Separate Electron utility process: the model and native threads live here.
// Only the parent can submit audio. No listening socket or transcript files.
const path = require("node:path");
const koffi = require("koffi");
const folder = process.argv[2];
const lib = koffi.load(path.join(folder, "tinyasr.dll"));
if (lib.func("uint32_t tinyasr_version()")() !== 10)
  throw Error(
    "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
  );
const model = lib.func(
  "void *tinyasr_load_file(const char *, const char *, char *, size_t)",
)(
  path.join(folder, "en-ru-uk.tzf"),
  path.join(folder, "silero_vad.onnx"),
  null,
  0,
);
if (!model)
  throw Error(
    "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
  );
lib.func("void tinyasr_set_threads(void *, uint32_t)")(model, 4);
const create = lib.func(
  "void *tinyasr_file_new(void *, const char *, uint32_t, char *, size_t)",
);
const push = lib.func("void tinyasr_file_push(void *,const float *,size_t)");
const finish = lib.func("void tinyasr_file_finish(void *)");
const next = lib.func("const char *tinyasr_file_next(void *)");
const free = lib.func("void tinyasr_file_free(void *)");
function recognize(bytes) {
  const text = decode(bytes);
  // A short clip can start or end inside the VAD window. Retry only a
  // missed, non-silent clip, padding in memory rather than waiting for the mic.
  if (
    text ||
    bytes.length > 48000 ||
    !bytes.length ||
    !bytes.some((b) => b !== 0)
  )
    return text;
  return decode(
    Buffer.concat([
      Buffer.alloc(3200),
      Buffer.from(bytes),
      Buffer.alloc(10240),
    ]),
  );
}
function decode(bytes) {
  const pcm = Buffer.from(bytes);
  if (!pcm.length || pcm.length % 2)
    throw Error(
      "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
    );
  const decoder = create(model, "ru", 4, null, 0);
  if (!decoder)
    throw Error(
      "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
    );
  let text = "";
  function drain() {
    for (let json; (json = next(decoder)) != null;) {
      for (const word of JSON.parse(json)) {
        if (typeof word.text !== "string")
          throw Error(
            "Voice couldn’t start. Try again, or reopen Opensky. You can still type.",
          );
        if (text && !word.join) text += " ";
        text += word.text;
      }
    }
  }
  try {
    for (let i = 0; i < pcm.length; i += 16000) {
      const block = new Float32Array(Math.min(8000, (pcm.length - i) / 2));
      for (let k = 0; k < block.length; k++)
        block[k] = pcm.readInt16LE(i + 2 * k) / 32768;
      push(decoder, block, block.length);
      drain();
    }
    finish(decoder);
    drain();
    return text.trim();
  } finally {
    free(decoder);
  }
}
if (process.parentPort) {
  process.parentPort.on("message", ({ data }) => {
    try {
      process.parentPort.postMessage({
        id: data.id,
        text: recognize(data.bytes),
      });
    } catch {
      process.parentPort.postMessage({ id: data.id, failed: true });
    }
  });
  process.parentPort.postMessage({ id: 0 });
} else module.exports = recognize;
