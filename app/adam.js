// Local Blue TTS V3, 24 kHz mono PCM16. No server or temporary audio files.
const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { existsSync } = require("node:fs");
const { createInterface } = require("node:readline");

function phrases(input) {
  const clean = String(input)
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/^[#>-]+\s*/gm, "")
    .replace(/[*_`|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const result = [];
  for (let line of clean.split(/(?<=[.!?…])\s+/u)) {
    while (line.length > 160) {
      const at = line.lastIndexOf(" ", 160);
      if (at < 1) {
        line = line.slice(160);
        continue;
      }
      result.push(line.slice(0, at));
      line = line.slice(at + 1);
    }
    if (/[\p{L}\p{N}]/u.test(line)) result.push(line);
  }
  return result;
}

function adamWorker() {
  if (process.platform !== "win32" || !process.env.LOCALAPPDATA) return;
  const root = join(process.env.LOCALAPPDATA, "VersaillesBasalt");
  const exe = join(root, "voices-onnx", "Scripts", "python.exe");
  const script = join(root, "voice_worker.py");
  if (
    ![
      exe,
      script,
      join(root, "speech-models", "blue", "voices", "adam.json"),
    ].every((f) => existsSync(f))
  )
    return;
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(?:localappdata|appdata|systemroot|windir|temp|tmp|userprofile|path|programfiles|programdata|systemdrive)$/i.test(
        k,
      ),
    ),
  );
  return () =>
    spawn(exe, ["-I", "-B", "-X", "utf8", script, "blue"], {
      windowsHide: true,
      cwd: root,
      env,
      stdio: ["pipe", "pipe", "ignore"],
    });
}

class Adam {
  constructor(start, emit) {
    this.start = start;
    this.emit = emit;
    this.queue = [];
    this.serial = 0;
  }
  // Initialise the ONNX graphs before the first reply. The warm-up never
  // enters the playback queue and cannot displace a real request.
  prime() {
    if (this.child || this.pending || this.queue.length) return;
    this.queue.push("Привет.");
    this.pump();
    this.pending.serial = -1;
  }
  warm() {
    if (this.child) return;
    const child = (this.child = this.start());
    const fail = () => {
      if (child !== this.child) return;
      this.close();
      console.warn("Blue TTS V3: нет ответа от локального синтезатора");
    };
    child.once("error", fail);
    child.once("exit", fail);
    child.stdin.on("error", fail);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (child !== this.child || !this.pending) return;
      clearTimeout(this.timer);
      const { serial } = this.pending;
      this.pending = null;
      if (serial === this.serial) {
        const pcm = Buffer.from(line, "base64");
        if (
          line !== "error" &&
          pcm.length >= 3840 &&
          pcm.length % 2 === 0 &&
          pcm.length <= 5760000
        )
          this.emit("adamAudio", pcm);
        else console.warn("Blue TTS V3: ошибка синтеза фразы");
      }
      this.pump();
    });
  }
  pump() {
    if (this.pending || !this.queue.length) return;
    this.warm();
    const text = this.queue.shift();
    this.pending = { serial: this.serial };
    this.timer = setTimeout(() => this.close(), 30000);
    this.child.stdin.write(JSON.stringify([text, "adam"]) + "\n");
  }
  // Cumulative SSE text. Remember exactly what has been submitted to Adam.
  preview(text) {
    if (this.muted || !text.startsWith(this.prefix ?? "")) return;
    let tail = text.slice(this.prefix?.length ?? 0);
    while (tail) {
      if (
        /^\s*(?:[<{\x60\[]|(?:Done|Готово|Выполнено|Сделано)(?!\p{L}))/iu.test(
          tail,
        )
      )
        return;
      const full = /[.!?…]+[»”"]?(?=\s)/u.exec(tail);
      const clause =
        !full && tail.length >= 74 && /[,;:]\s/u.exec(tail.slice(32));
      if (!full && !clause) return;
      const n = full ? full.index + full[0].length : clause.index + 33;
      const sentence = tail.slice(0, n);
      if (
        /[\x60{}<>]|https?:|\[[^\]]*$|(?:^|\s)(?:руб|ул|им|т|д|е|г|др)\.$/iu.test(
          sentence,
        )
      )
        return;
      this.prefix = (this.prefix ?? "") + sentence;
      this.queue.push(...phrases(sentence));
      this.pump();
      tail = tail.slice(n);
    }
  }
  finish(text) {
    if (this.muted) return;
    const previous = this.prefix ?? "";
    this.prefix = "";
    if (previous && !text.startsWith(previous)) {
      this.stop();
      return;
    }
    this.queue.push(...phrases(text.slice(previous.length)));
    this.pump();
  }
  silence() {
    this.stop();
    this.muted = true;
  }
  speak(text) {
    this.stop();
    this.queue = phrases(text);
    this.pump();
  }
  stop() {
    this.prefix = "";
    this.muted = false;
    this.serial++;
    this.queue = [];
    this.emit("adamStop");
  }
  close() {
    this.stop();
    clearTimeout(this.timer);
    const child = this.child;
    this.child = null;
    this.pending = null;
    child?.kill();
  }
}
module.exports = { Adam, adamWorker, phrases };
