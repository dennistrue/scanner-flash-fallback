import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const code = await readFile(new URL("../lib/release.ts", import.meta.url), "utf8");
assert.ok(code.includes('RELEASE_BASE = "./firmware/5.4.1"'));
const root = new URL("../public/firmware/5.4.1/", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));

assert.ok(code.includes('RELEASE_ID = "' + manifest.releaseId + '"'));
assert.ok(code.includes('APP_SHA = "' + manifest.payloads.app.sha256 + '"'));
assert.ok(code.includes('BOOTLOADER_SHA = "' + manifest.payloads.bootloader.sha256 + '"'));
assert.equal(manifest.schema, 1);
assert.equal(manifest.releaseId, "scanner-5.4.1-20261218");
assert.equal(manifest.releaseLabel, "Scanner 5.4.1");
assert.equal(manifest.status, "release");
assert.equal(manifest.espVisibleVersion, "5.4.1");
assert.equal(manifest.dsp.version, 220);
assert.equal(manifest.dsp.encrypted, true);
assert.equal(manifest.dsp.sha256, "f3fd7759f952a69c31ec7f03cebe94dbf91c8053bc1a3b7ab0ebc1d979c84f95");
assert.equal(manifest.dsp.crc, "0xa4d8d465");
// Scanner 5.4.1 app and the four verified 5.4 migration files.
const expectedHashes = {
  app: "c64f92acda0958ec57c20376ef40863b55afb608e87e6cbf78a94adefabcf99d",
  bootloader: "67c04cade4ceab3bffd484fbeeb119fc46e285e55461fa77626a031653812ae9",
  partitionTable: "fe3e8296a3d06e0680e6fc2d66bd3115dcef33c9b583d230518f8ee084a379a0",
  otaData: "7d2c7ac4888bfd75cd5f56e8d61f69595121183afc81556c876732fd3782c62f",
  storage: "68087ea5d6bd694c1d5baef12a79eaab2bed049dea9bbbb9c57e2a474cfd68ae",
};
assert.deepEqual(Object.keys(manifest.payloads).sort(), Object.keys(expectedHashes).sort());

for (const [name, spec] of Object.entries(manifest.payloads)) {
  assert.equal(spec.sha256, expectedHashes[name], `${name} release identity`);
  assert.match(spec.file, /^[a-z0-9_-]+\.bin$/u);
  const bytes = await readFile(new URL(spec.file, root));
  if (name === "app") {
    assert.equal(bytes.subarray(0x30, 0x36).toString("ascii"), "5.4.1\0");
    assert.equal(bytes.subarray(0x50, 0x57).toString("ascii"), "readv2\0");
    assert.ok(bytes.length <= 0x200000);
    assert.equal(bytes.includes(Buffer.from("ffmod_v1")), false);
    assert.equal(bytes.includes(Buffer.from("FF_MODULE check disabled")), true);
    assert.equal(bytes.includes(Buffer.from("FF_MODULE retest_queued")), false);
    // Location of the encrypted DSP220 image in this pinned ESP build.
    const dsp = bytes.subarray(141916, 141916 + 45056);
    assert.equal(createHash("sha256").update(dsp).digest("hex"), manifest.dsp.sha256);
  }
  assert.equal(bytes.length, spec.size, `${name} size`);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), spec.sha256, `${name} sha256`);
  assert.equal(createHash("md5").update(bytes).digest("hex"), spec.md5, `${name} md5`);
}

console.log(`Verified ${Object.keys(manifest.payloads).length} pinned scanner payloads.`);
