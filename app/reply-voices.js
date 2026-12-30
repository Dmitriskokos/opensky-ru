const voices = [
  ["brian", "Брайан", "низкий, спокойный", "nPczCjzI2devNBz1zQrb"],
  ["george", "Джордж", "тёплый, выразительный", "JBFqnCBsd6RMkjVDRZzb"],
  [
    "adamCloud",
    "Адам · ElevenLabs",
    "уверенный, энергичный",
    "pNInz6obpgDQGcFmaJgB",
  ],
  [
    "stanislav",
    "Станислав",
    "русский · глубокий, мягкий",
    "ogi2DyUAKJb7CEdqqvlU",
  ],
  ["nikolay", "Николай", "русский · чёткий, уверенный", "3EuKHIEZbSzrHGNmdYsx"],
  ["denis", "Денис", "русский · дружелюбный", "0BcDz9UPwL3MpsnTeUlO"],
];
const cloudIds = Object.freeze(
  Object.fromEntries(voices.map(([id, , , code]) => [id, code])),
);
const replyVoices = voices.map(([value, title, detail]) => ({
  value,
  title,
  detail: "ElevenLabs · " + detail,
}));
replyVoices.push({
  value: "adam",
  title: "Адам · локально",
  detail: "Blue TTS V3 · без интернета",
});
module.exports = { cloudIds, replyVoices };
