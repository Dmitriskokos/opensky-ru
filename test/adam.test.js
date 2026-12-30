const test = require("node:test");
const assert = require("node:assert/strict");
const { PassThrough } = require("node:stream");
const { EventEmitter } = require("node:events");
const { phrases, Adam } = require("../app/adam");
const { setOption } = require("../app/options");
test("Adam ignores markdown code and URLs, preserves phrases and limits each chunk", () => {
  const lines = phrases(
    "**Привет!** Ответ [здесь](https://example.org).\n```js\nalert(1)\n```\n" +
      "слово ".repeat(100),
  );
  assert.deepEqual(lines.slice(0, 2), ["Привет!", "Ответ здесь."]);
  assert.ok(lines.every((s) => s.length <= 160));
  assert.equal(lines.slice(2).join(" "), "слово ".repeat(100).trim());
});
test("New replies discard stale PCM and stop cancels queued sentences", () => {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {},
  });
  const sent = [],
    played = [];
  child.stdin.on("data", (buf) => sent.push(JSON.parse(buf)));
  const voice = new Adam(
    () => child,
    (name, data) => {
      if (name === "adamAudio") played.push(data[0]);
    },
  );
  try {
    const pcm = (n) =>
      child.stdout.write(Buffer.alloc(4800, n).toString("base64") + "\n");
    voice.speak("Первый ответ. Старый хвост.");
    voice.speak("Новый ответ. Ещё одна фраза.");
    pcm(1);
    pcm(2);
    voice.stop();
    pcm(3);
    assert.deepEqual(played, [2]);
    assert.deepEqual(sent, [
      ["Первый ответ.", "adam"],
      ["Новый ответ.", "adam"],
      ["Ещё одна фраза.", "adam"],
    ]);
  } finally {
    voice.close();
  }
});
test("Speech output is independent of microphone settings", () => {
  assert.deepEqual(setOption({ voice: true }, "spokenReplies", false), {
    voice: true,
    spokenReplies: false,
  });
  assert.throws(() => setOption({}, "spokenReplies", "true"));
});
