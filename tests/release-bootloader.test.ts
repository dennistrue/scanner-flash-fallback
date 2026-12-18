import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fetchPayloads, loadManifest, RELEASE_BASE } from "../lib/release";
import current from "../public/firmware/5.4.1/manifest.json";
import old from "../public/firmware/ep17/manifest.json";

const bootHash = "67c04cade4ceab3bffd484fbeeb119fc46e285e55461fa77626a031653812ae9";
const publicFiles = new URL("../public/", import.meta.url);

test("public 5.4.1 downloads the verified early-power bootloader on both layouts", async (t) => {
  t.mock.method(globalThis, "fetch", async (path: string) => {
    assert.ok(path.startsWith(RELEASE_BASE + "/"));
    return new Response(new Uint8Array(await readFile(new URL(path, publicFiles))));
  });
  const manifest = await loadManifest();
  await assert.rejects(fetchPayloads(manifest, "unknown", () => {}), /Nothing was written/);
  for (const layout of ["production", "legacy"] as const) {
    const files = await fetchPayloads(manifest, layout, () => {}, undefined);
    const plan = files.map(({ name, address }) => [name, address]);
    assert.deepEqual(plan, layout === "production"
      ? [["bootloader", 0x1000], ["app", 0x10000], ["otaData", 0x610000]]
      : [["bootloader", 0x1000], ["partitionTable", 0x8000], ["app", 0x10000],
         ["otaData", 0x610000], ["storage", 0x612000]]);
    const boot = files[0];
    assert.equal(createHash("sha256").update(boot.data).digest("hex"), bootHash);
    assert.ok(boot.address + Math.ceil(boot.data.length / 4096) * 4096 <= 0x8000);
    for (const { data, spec } of files) {
      assert.equal(createHash("md5").update(data).digest("hex"), spec.md5);
    }
  }
});

test("5.4.1 refuses a missing or old bootloader and corrupted boot bytes before writing", async (t) => {
  let response = () => Response.json(current);
  t.mock.method(globalThis, "fetch", async () => response());
  for (const candidate of [old, { ...current, payloads: { ...current.payloads, app: old.payloads.app } }]) {
    response = () => Response.json(candidate);
    await assert.rejects(loadManifest(), /not supported/);
  }
  for (const bootloader of [undefined, old.payloads.bootloader]) {
    response = () => Response.json({ ...current, payloads: { ...current.payloads, bootloader } });
    await assert.rejects(loadManifest(), /not supported/);
  }
  response = () => Response.json(current);
  const manifest = await loadManifest();
  response = () => new Response(new Uint8Array(current.payloads.bootloader.size));
  await assert.rejects(fetchPayloads(manifest, "production", () => {}), /bootloader.bin failed its integrity check/);
});
