// Optional local Windows build. Do not distribute model weights with upstream builds.
const {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const files = {
  "tinyasr.dll":
    "10DED21E3AA6808B2C7A8DBBE76C26766645A1FD68A4CC98FBFBE14E9710C1C7",
  "en-ru-uk.tzf":
    "78AB8BFDF294829DCC804EC9403283BB9CE4E69483EA59812C49EA5934B7EE69",
  "silero_vad.onnx":
    "F6F4407B41E05E277E7F5CFD9B9AE957B1DFE763C6076A934734C0B448E09B31",
};
module.exports = (project, root) => {
  const source = join(project, "vendor", "tinyasr", "win-x64");
  if (!existsSync(source)) return;
  const dest = join(root, "tinyasr");
  mkdirSync(dest, { recursive: true });
  for (const [file, hash] of Object.entries(files)) {
    const data = readFileSync(join(source, file));
    if (createHash("sha256").update(data).digest("hex").toUpperCase() !== hash)
      throw Error("TinyASR: неверная контрольная сумма " + file);
    writeFileSync(join(dest, file), data);
  }
};
