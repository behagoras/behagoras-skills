import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Decode to PCM to catch invalid packets and audio that contains only silence.
// The file header and size alone can look valid when the encoded frames are not.
const NATIVE_OPTIONS = { encoding: "utf8", timeout: 30_000 };
const MINIMUM_PEAK = 16; // Roughly -66 dBFS for signed 16-bit samples.
const MINIMUM_AUDIBLE_SECONDS = 0.01;

function pcmStats(wave) {
  if (wave.toString("ascii", 0, 4) !== "RIFF" || wave.toString("ascii", 8, 12) !== "WAVE") return null;
  let samplesPerSecond;
  let data;
  for (let offset = 12; offset + 8 <= wave.length; ) {
    const type = wave.toString("ascii", offset, offset + 4);
    const size = wave.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > wave.length) return null;
    if (type === "fmt " && size >= 16) samplesPerSecond = wave.readUInt32LE(start + 8) / 2;
    if (type === "data") data = wave.subarray(start, start + size);
    offset = start + size + (size % 2);
  }
  if (!samplesPerSecond || !data || data.length === 0 || data.length % 2) return null;
  let peak = 0;
  let audibleSamples = 0;
  for (let offset = 0; offset < data.length; offset += 2) {
    const level = Math.abs(data.readInt16LE(offset));
    peak = Math.max(peak, level);
    if (level >= MINIMUM_PEAK) audibleSamples += 1;
  }
  return { durationSeconds: data.length / 2 / samplesPerSecond, audible: audibleSamples / samplesPerSecond >= MINIMUM_AUDIBLE_SECONDS, peak };
}

export function inspectAudio(file) {
  const info = spawnSync(process.env.VOZ_AFINFO || "/usr/bin/afinfo", [file], NATIVE_OPTIONS);
  if (info.error) return { ok: false, code: "audio_inspector_failed", detail: info.error.code || info.error.message };
  if (info.status !== 0 || !/^File type ID:\s+m4af\s*$/m.test(info.stdout || "")) {
    return { ok: false, code: "invalid_m4a", detail: "Core Audio did not recognize an M4A container." };
  }

  let temp;
  try {
    temp = mkdtempSync(join(tmpdir(), "voz-decode-"));
    const wave = join(temp, "audio.wav");
    const decode = spawnSync(process.env.VOZ_AFCONVERT || "/usr/bin/afconvert", ["-f", "WAVE", "-d", "LEI16", file, wave], NATIVE_OPTIONS);
    if (decode.error || decode.status !== 0) {
      return { ok: false, code: "audio_decode_failed", detail: decode.error?.code || "Core Audio could not decode the audio track." };
    }
    const stats = pcmStats(readFileSync(wave));
    if (!stats) return { ok: false, code: "empty_audio", detail: "The decoded track contains no usable samples." };
    if (!stats.audible) return { ok: false, code: "silent_audio", detail: "The decoded track is silent or nearly silent." };
    return { ok: true, durationSeconds: stats.durationSeconds, peak: stats.peak };
  } catch (error) {
    return { ok: false, code: "audio_decode_failed", detail: error.code || "Could not read the decoded audio." };
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}
