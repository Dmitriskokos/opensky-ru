// Main process only. Never pass the ElevenLabs credential to the renderer.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { Adam } = require("./adam");
const WebSocket = require("ws");
const { cloudIds: voices } = require("./reply-voices");
const service =
  "wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input?model_id=eleven_v4_turbo&language_code=ru&output_format=pcm_24000";

function loadKey() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return;
  try {
    const bytes = readFileSync(
      join(process.env.LOCALAPPDATA, "OpenSkyTrial", "eleven.dpapi"),
    );
    const ffi = require("koffi");
    const blob = ffi.struct({ size: "uint32_t", data: "void *" });
    const unprotect = ffi
      .load("crypt32.dll")
      .func("CryptUnprotectData", "int", [
        ffi.pointer(blob),
        "void *",
        "void *",
        "void *",
        "void *",
        "uint32_t",
        ffi.out(ffi.pointer(blob)),
      ]);
    const free = ffi
      .load("kernel32.dll")
      .func("LocalFree", "void *", ["void *"]);
    const out = {};
    if (
      !unprotect(
        { size: bytes.length, data: bytes },
        null,
        null,
        null,
        null,
        1,
        out,
      )
    )
      return;
    try {
      // Electron's sandboxed V8 heap rejects external ArrayBuffers (ffi.view).
      const value = ffi.decode(out.data, "char", out.size);
      if (/^sk_[A-Za-z0-9_-]{26,170}$/.test(value)) return value;
    } finally {
      free(out.data);
    }
  } catch (e) {
    if (e.code !== "ENOENT")
      console.warn("ElevenLabs — не удалось прочитать ключ Windows");
  }
}

// Use the existing SSE sentence filter, interruption and PCM playback path.
// One generation per batch, never a remote warm-up or a microphone upload.
class Speech extends Adam {
  constructor(
    start,
    emit,
    key,
    selection,
    connect = (url, opts) => new WebSocket(url, opts),
  ) {
    super(start, emit);
    this.key = key;
    this.selection = selection;
    this.connect = connect;
    this.retryAt = 0;
  }
  prime() {
    if (this.remote) return;
    this.warming = true;
    try {
      super.prime();
    } finally {
      this.warming = false;
    }
  }
  speak(text) {
    this.testing = true;
    try {
      super.speak(text);
    } finally {
      this.testing = false;
    }
  }
  stop() {
    const current = this.remote;
    this.remote = null;
    if (current) {
      clearTimeout(current.timeout);
      current.socket?.terminate();
    }
    super.stop();
  }
  pump() {
    if (this.pending || this.remote || !this.queue.length) return;
    const voice = this.selection();
    if (
      this.warming ||
      !this.key ||
      !Object.hasOwn(voices, voice) ||
      Date.now() < this.retryAt
    ) {
      return super.pump();
    }
    const batch = [this.queue.shift()];
    let length = batch[0].length;
    while (this.queue.length && length + this.queue[0].length < 650) {
      length += this.queue[0].length + 1;
      batch.push(this.queue.shift());
    }
    const run = (this.remote = { started: Date.now(), bytes: 0 });
    const end = (ok) => {
      if (this.remote !== run) return;
      this.remote = null;
      clearTimeout(run.timeout);
      run.socket?.terminate();
      if (!ok || !run.bytes) {
        // Never replay a phrase after any part of it has reached the speakers.
        if (!run.bytes) this.queue.unshift(...batch);
        this.retryAt = Date.now() + 30000;
        console.warn("ElevenLabs — поток недоступен, резервный голос Адам");
      }
      this.pump();
    };
    const watchdog = (ms) => {
      clearTimeout(run.timeout);
      run.timeout = setTimeout(() => end(false), ms);
    };
    try {
      watchdog(
        this.testing && ["stanislav", "nikolay", "denis"].includes(voice)
          ? 18000
          : 4500,
      );
      const socket = (run.socket = this.connect(service, {
        headers: { "xi-api-key": this.key },
        handshakeTimeout: 3500,
        followRedirects: false,
        maxPayload: 2 * 1024 * 1024,
        perMessageDeflate: false,
      }));
      socket.on("error", () => end(false));
      socket.on("close", () => end(false));
      socket.on("open", () => {
        if (this.remote !== run) return;
        const voice_id = voices[voice];
        try {
          socket.send(JSON.stringify({ voices: [voice_id] }));
          socket.send(
            JSON.stringify({ inputs: [{ voice_id, text: batch.join(" ") }] }),
          );
          socket.send(JSON.stringify({ flush: true }));
        } catch {
          end(false);
        }
      });
      socket.on("message", (data) => {
        if (this.remote !== run) return;
        try {
          const msg = JSON.parse(data);
          if (msg.error || msg.detail) return end(false);
          if (msg.audio) {
            const pcm = Buffer.from(msg.audio, "base64");
            if (
              !pcm.length ||
              pcm.length % 2 ||
              run.bytes + pcm.length > 12000000
            )
              return end(false);
            if (!run.bytes)
              console.log(
                "ElevenLabs v4 Turbo",
                voice,
                Date.now() - run.started,
                "ms",
              );
            run.bytes += pcm.length;
            watchdog(5000);
            this.emit("adamAudio", pcm);
          }
          if (msg.is_final_audio_for_turn) end(true);
        } catch {
          end(false);
        }
      });
    } catch {
      end(false);
    }
  }
}
module.exports = { Speech, loadKey };
