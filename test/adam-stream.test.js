const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Adam } = require("../app/adam");
const { CustomGateway } = require("../app/vercel");
const { complete } = require("../app/complete");
function fake() {
  const a = new Adam(assert.fail, () => {});
  a.pump = () => {};
  return a;
}
test("Local Basalt: first sentence reaches Adam while SSE is still open", async () => {
  const a = fake();
  let writer;
  const body = new ReadableStream({
    start(c) {
      writer = c;
    },
  });
  const event = (delta, finish_reason = null) =>
    writer.enqueue(
      Buffer.from(
        "data: " +
          JSON.stringify({ choices: [{ delta, finish_reason }] }) +
          "\n\n",
      ),
    );
  const gateway = new CustomGateway("", {
    model: "basalt",
    baseUrl: "http://127.0.0.1:8080/v1",
    previewReply: (t) => a.preview(t),
  });
  assert.equal(gateway.options().stream, true);
  const read = gateway.read(
    new Response(body, { headers: { "content-type": "text/event-stream" } }),
    new AbortController().signal,
    () => {},
  );
  event({ reasoning_content: "Не читать. Мысли." });
  event({ content: "Первая фраза. Вто" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(a.queue, ["Первая фраза."]);
  event({ content: "рая фраза." }, "stop");
  writer.close();
  a.finish((await read).content);
  assert.deepEqual(a.queue, ["Первая фраза.", "Вторая фраза."]);
});
test("Interrupt discards late speech and tools stay silent", () => {
  const a = fake();
  a.preview("Первая. Вторая");
  a.silence();
  a.preview("Первая. Вторая. Продолжение");
  a.finish("Первая. Вторая.");
  assert.deepEqual(a.queue, []);
  a.stop();
  a.preview("<tool_call> Сделано. Да.");
  assert.deepEqual(a.queue, []);
  a.preview("Цена 3.14 рубля. Дальше");
  assert.deepEqual(a.queue, ["Цена 3.14 рубля."]);
  assert.equal(complete("Стоп.", null, "ru"), true);
});
test("An existing JSON-only remote gateway keeps its request shape", () => {
  const c = new CustomGateway("", {
    model: "basalt",
    baseUrl: "https://example.org/v1",
  });
  assert.deepEqual(c.options(), {});
});
test("Silent warmup cannot eat the first reply", () => {
  const { PassThrough } = require("node:stream");
  const { EventEmitter } = require("node:events");
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill() {},
  });
  let played = 0;
  const a = new Adam(
    () => child,
    (name) => {
      if (name === "adamAudio") played++;
    },
  );
  try {
    a.prime();
    a.preview("Тест. Ответ.");
    const result = Buffer.alloc(4800, 1).toString("base64") + "\n";
    child.stdout.write(result);
    assert.equal(played, 0);
    child.stdout.write(result);
    assert.equal(played, 1);
  } finally {
    a.close();
  }
});
