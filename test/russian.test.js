const { test } = require("node:test");
const assert = require("node:assert/strict");
const { language, tables, translate } = require("../app/i18n");
const { local } = require("../app/commands");
const { numberCommand } = require("../app/controls/numbers");
const { spokenAnswer } = require("../app/controls/answer");
const { wave } = require("../app/speech");
const api = require("../app/local-services");
const { settingsCommand } = require("../app/languages");
test("Russian settings and numbered approvals stay unambiguous", () => {
  assert.equal(settingsCommand("Открой свои настройки."), true);
  assert.equal(settingsCommand("Настройки Опен Скай"), true);
  assert.equal(settingsCommand("Открой настройки Windows"), false);
  const opts = { yes: "Разрешить", no: "Отмена", number: 47, strict: true };
  assert.equal(
    spokenAnswer(translate("ru", "Allow {number}", opts), opts),
    true,
  );
  assert.equal(spokenAnswer("Разрешить", opts), null);
  assert.equal(spokenAnswer("Разрешить 48", opts), null);
  assert.equal(spokenAnswer("Не разрешаю", opts), false);
});
test("Russian UI keeps all messages and parameters", () => {
  for (const tag of ["ru", "RU-ru", "ru_BY"]) assert.equal(language(tag), "ru");
  assert.equal(language("rum"), "en");
  assert.deepEqual(
    Object.keys(tables.ru).sort(),
    Object.keys(tables.ko).sort(),
  );
  assert.equal(
    translate("ru", "Step {now} of {total}", { now: 2, total: 3 }),
    "Шаг 2 из 3",
  );
});
test("Russian examples map to one bounded action", () => {
  for (const [text, expected] of [
    ["Открой калькулятор.", "calculator"],
    ["Следующая вкладка", "ctrl+tab"],
    ["Выдели адрес", "primary+l"],
    ["Напечатай Привет!", "Привет!"],
    ["Нажми Ctrl A", "ctrl+a"],
    ["Открой хром", "chrome"],
  ])
    assert.equal(local(text, "ru").text, expected);
  assert.equal(local("не открывай хром", "ru"), undefined);
  assert.equal(local("следующая вкладка и напечатай да", "ru"), undefined);
  assert.equal(numberCommand("Покажи номера.", false, "ru"), "show");
  assert.equal(numberCommand("нажми шесть", true, "ru"), 6);
  assert.equal(numberCommand("нажми 6 и 7", true, "ru"), 0);
  const opts = { yes: "Разрешить", no: "Не отправлять" };
  assert.equal(spokenAnswer("Не разрешаю", opts), false);
  assert.equal(spokenAnswer("Разрешить?", opts), true);
  assert.equal(spokenAnswer("да", opts), null);
});
test("TinyASR receives only local Russian PCM and respects cancellation", async (t) => {
  let count = 0;
  const pcm = Buffer.alloc(640);
  const tiny = {
    available: async () => true,
    recognize: async (b) => {
      count++;
      assert.deepEqual(b, pcm);
      return "Стоп";
    },
  };
  api.usePackagedWhisper({
    tiny,
    russianVoice: () => true,
    start: async () => "whisper",
  });
  t.after(() => api.usePackagedWhisper(null));
  assert.equal(await api.ready("whisper"), "tinyasr");
  assert.equal(await api.ready("whisper", fetch, undefined, false), "whisper");
  const decode = (signal) =>
    api.transcribe(wave(pcm, 16000), assert.fail, signal, "ru");
  assert.equal(await decode(), "Стоп");
  await assert.rejects(decode(AbortSignal.abort()), { name: "AbortError" });
  assert.equal(count, 1);
});
