const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { Speech } = require("../app/eleven");
const { setOption } = require("../app/options");
function make() {
  const sockets = [],
    events = [],
    local = [];
  const s = new Speech(
    assert.fail,
    (name, b) => events.push([name, b]),
    "test-key",
    () => "brian",
    (url, opts) => {
      assert.equal(new URL(url).hostname, "api.elevenlabs.io");
      assert.equal(
        new URL(url).searchParams.get("model_id"),
        "eleven_v4_turbo",
      );
      assert.equal(opts.headers["xi-api-key"], "test-key");
      const ws = new EventEmitter();
      ws.sent = [];
      ws.send = (x) => ws.sent.push(JSON.parse(x));
      ws.terminate = () => {
        ws.stopped = true;
      };
      sockets.push(ws);
      return ws;
    },
  );
  s.warm = () =>
    (s.child = {
      stdin: { write: (x) => local.push(JSON.parse(x)) },
      kill() {},
    });
  return { s, sockets, events, local };
}
test("ElevenLabs: preview, completion, late packets after barge-in", () => {
  const { s, sockets, events } = make();
  s.preview("Я рядом. С чего");
  const w = sockets[0];
  w.emit("open");
  assert.equal(w.sent[1].inputs[0].text, "Я рядом.");
  s.finish("Я рядом. С чего начнём?");
  w.emit("message", '{"audio":"AAE="}');
  assert.deepEqual(events[0][1], Buffer.from([0, 1]));
  w.emit("message", '{"is_final_audio_for_turn":true}');
  sockets[1].emit("open");
  assert.equal(sockets[1].sent[1].inputs[0].text, "С чего начнём?");
  s.silence();
  sockets[1].emit("message", '{"audio":"AAE="}');
  assert.deepEqual(
    events.map((e) => e[0]),
    ["adamAudio", "adamStop"],
  );
  assert.ok(sockets.every((w) => w.stopped));
});
test("ElevenLabs: offline fallback before first audio only", () => {
  for (const started of [false, true]) {
    const { s, sockets, local } = make();
    s.finish("Привет!");
    if (started) sockets[0].emit("message", '{"audio":"AAE="}');
    sockets[0].emit("error", new Error("offline"));
    assert.deepEqual(local, started ? [] : [["Привет!", "adam"]]);
    s.close();
  }
});
test("ElevenLabs: warm-up and local mode never transmit", () => {
  const { s, sockets, local } = make();
  s.prime();
  assert.equal(local.length, 1);
  s.close();
  s.selection = () => "adam";
  s.speak("Только локально.");
  assert.equal(local.length, 2);
  assert.equal(sockets.length, 0);
  assert.throws(() => setOption({}, "replyVoice", "unknown"));
  s.close();
});
