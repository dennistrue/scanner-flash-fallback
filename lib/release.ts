import type { LayoutKind } from "./scanner-layout";

export type PayloadName = "app" | "bootloader" | "partitionTable" | "otaData" | "storage";

export type PayloadSpec = {
  file: string;
  size: number;
  sha256: string;
  md5: string;
};

export type ReleaseManifest = {
  schema: number;
  releaseId: string;
  releaseLabel: string;
  status: "test" | "release";
  espVisibleVersion: string;
  dsp: { version: number; encrypted: boolean; sha256: string };
  flash: { chip: string; flashSize: string; flashMode: "dio"; flashFrequency: "40m" };
  payloads: Record<PayloadName, PayloadSpec>;
};

export const RELEASE_ID = "scanner-5.4.1-20261218";
export const APP_SHA = "c64f92acda0958ec57c20376ef40863b55afb608e87e6cbf78a94adefabcf99d";

// 5.4.1 relies on early power hold before the application starts, even on an
// existing production partition table. Pin the boot image alongside the app.
const BOOTLOADER_SHA = "67c04cade4ceab3bffd484fbeeb119fc46e285e55461fa77626a031653812ae9";
export const RELEASE_BASE = "./firmware/5.4.1";

export async function sha256(data: Uint8Array): Promise<string> {
  const buffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(buffer).set(data);
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function loadManifest(): Promise<ReleaseManifest> {
  const response = await fetch(`${RELEASE_BASE}/manifest.json`, { cache: "no-store" });
  if (!response.ok) throw new Error("The firmware manifest could not be downloaded.");
  const manifest = (await response.json()) as ReleaseManifest;
  assertRelease(manifest);
  return manifest;
}

export async function loadPayload(spec: PayloadSpec): Promise<Uint8Array> {
  if (!/^[a-z0-9_-]+\.bin$/u.test(spec.file)) throw new Error("The firmware filename is invalid.");
  const response = await fetch(`${RELEASE_BASE}/${spec.file}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`The firmware file ${spec.file} could not be downloaded.`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.length !== spec.size) throw new Error(`The firmware file ${spec.file} has the wrong size.`);
  if (await sha256(data) !== spec.sha256.toLowerCase()) {
    throw new Error(`The firmware file ${spec.file} failed its integrity check.`);
  }
  return data;
}

function assertRelease(manifest: ReleaseManifest): void {
  if (
    manifest.schema !== 1 || manifest.status !== "release" || manifest.releaseId !== RELEASE_ID ||
    manifest.payloads?.app?.sha256 !== APP_SHA || manifest.payloads?.bootloader?.sha256 !== BOOTLOADER_SHA
  ) {
    throw new Error("The firmware manifest is not supported.");
  }
}

type LoadedPayload = {
  name: PayloadName;
  spec: PayloadSpec;
  data: Uint8Array;
  address: number;
};

function payloadAddresses(): Record<PayloadName, number> {
  return {
    bootloader: 0x1000,
    partitionTable: 0x8000,
    app: 0x10000,
    otaData: 0x610000,
    storage: 0x612000,
  };
}

export async function fetchPayloads(
  manifest: ReleaseManifest,
  layout: LayoutKind,
  onProgress: (value: number) => void,
  diagnostic?: (message: string) => void,
): Promise<LoadedPayload[]> {
  assertRelease(manifest);
  if (layout === "unknown") throw new Error("Unrecognized scanner layout. Nothing was written.");

  const names: PayloadName[] = layout === "production"
    ? ["bootloader", "app", "otaData"]
    : ["bootloader", "partitionTable", "app", "otaData", "storage"];
  const addresses = payloadAddresses();
  const loaded: LoadedPayload[] = [];

  for (let index = 0; index < names.length; index += 1) {
    const name = names[index];
    const spec = manifest.payloads[name];
    diagnostic?.(`Downloading ${spec.file} (${spec.size} bytes).`);
    const data = await loadPayload(spec);
    loaded.push({ name, spec, data, address: addresses[name] });
    diagnostic?.(`Downloaded and SHA-256 verified ${spec.file}; target 0x${addresses[name].toString(16)}.`);
    onProgress(18 + Math.round(((index + 1) / names.length) * 12));
  }
  return loaded;
}
