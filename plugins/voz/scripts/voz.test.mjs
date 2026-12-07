import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "voz.mjs");

// Fake `say` copies its text into the audio file, so a test can read what was spoken.
// Only Claude Code uses a summarizer; Codex and Antigravity audio reads plain text.
const FAKES = {
  say: '#!/bin/sh\nwhile [ $# -gt 0 ]; do case "$1" in -f) in="$2"; shift 2;; -o) out="$2"; shift 2;; *) shift;; esac; done\ncp "$in" "$out"\n',
  claude: '#!/bin/sh\n[ -n "$FAKE_FAIL" ] && exit 1\ncat >/dev/null\necho "resumen de claude"\n',
  afinfo: '#!/bin/sh\n[ "$FAKE_AUDIO_ERROR" != invalid_m4a ] || exit 1\nprintf "File type ID:   m4af\\n"\n',
  afconvert: '#!/bin/sh\nfor output do :; done\ncase "$FAKE_AUDIO_ERROR" in audio_decode_failed) exit 1;; silent_audio) input=silent;; *) input=audible;; esac\ncp "$HOME/$input.wav" "$output"\n',
};

function wave(amplitude) {
  const sampleRate = 16_000;
  const samples = sampleRate / 4;
  const data = Buffer.alloc(44 + 2 * samples);
  data.write("RIFF", 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); // PCM
  data.writeUInt16LE(1, 22); // Mono
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    data.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / sampleRate)), 44 + i * 2);
  }
  return data;
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), "voz-test-"));
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const [name, body] of Object.entries(FAKES)) {
    writeFileSync(join(bin, name), body);
    chmodSync(join(bin, name), 0o755);
  }
  writeFileSync(join(root, "audible.wav"), wave(1000));
  writeFileSync(join(root, "silent.wav"), wave(0));
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    HOME: root,
    VOZ_HOME: join(root, "voz"),
    VOZ_AFINFO: join(bin, "afinfo"),
    VOZ_AFCONVERT: join(bin, "afconvert"),
    T3CODE_THREAD_ID: "thread-1",
  };
  return { root, env };
}

function run(args, { env, stdin = "" }) {
  const result = spawnSync(process.execPath, [script, ...args], { input: stdin, encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const hook = (event, harness, payload, env) =>
  run(["hook", event, "--harness", harness], { env, stdin: JSON.stringify(payload) });

// Runs a hook under a short-lived node process that stands in for another agent,
// so the test process is not that agent's ancestor.
function hookFromOtherAgent(event, harness, payload, env) {
  const wrapper = `const r = require("node:child_process").spawnSync(process.execPath, ${JSON.stringify([script, "hook", event, "--harness", harness])}, { input: ${JSON.stringify(JSON.stringify(payload))}, encoding: "utf8" }); process.stdout.write(r.stdout);`;
  const result = spawnSync(process.execPath, ["-e", wrapper], { encoding: "utf8", env });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const pathFrom = (text) => text.match(/!\[Audio\]\(([^)]+)\)/)?.[1];

function waitFor(file, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (existsSync(file)) return true;
    spawnSync("sleep", ["0.1"]);
  }
  return false;
}

function state(env, key = "t3-thread-1") {
  return JSON.parse(readFileSync(join(env.VOZ_HOME, "conversations", key, "state.json"), "utf8"));
}

test("hooks stay silent while voice mode is off", () => {
  const { env } = setup();
  assert.equal(hook("prompt", "claude", { session_id: "a", prompt: "hi" }, env), "");
  assert.equal(hook("stop", "codex", { session_id: "a", last_assistant_message: "hi" }, env), "{}");
  assert.equal(hook("prompt", "antigravity", { conversationId: "a", invocationNum: 0 }, env), "{}");
  assert.equal(hook("stop", "antigravity", { conversationId: "a" }, env), '{"decision":"stop"}');
  assert.equal(existsSync(join(env.VOZ_HOME, "conversations")), false);
});

test("on, then a full Claude turn renders a summary at the announced path", () => {
  const { env } = setup();
  const onOut = run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  assert.match(onOut, /Voice mode is on/);
  assert.match(onOut, /provider switch/);
  const first = pathFrom(onOut);
  hook("stop", "claude", { session_id: "a", cwd: "/tmp", last_assistant_message: `Hecho.\n![Audio](${first})` }, env);
  assert.ok(waitFor(first), "activation turn audio");
  assert.equal(readFileSync(first, "utf8").trim(), "resumen de claude");

  const ctx = JSON.parse(hook("prompt", "claude", { session_id: "a", prompt: "sigue" }, env));
  const second = pathFrom(ctx.hookSpecificOutput.additionalContext);
  assert.notEqual(second, first);
  hook("stop", "claude", { session_id: "a", last_assistant_message: `Listo.\n![Audio](${second})` }, env);
  assert.ok(waitFor(second));
  const index = readFileSync(join(env.VOZ_HOME, "index.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(index.length, 2);
  assert.deepEqual([index[1].conversation, index[1].harness, index[1].summarizer], ["t3-thread-1", "claude", "haiku"]);
});

test("a provider switch in the same T3 thread keeps voice mode on, even after an interrupted turn", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  hookFromOtherAgent("stop", "claude", { session_id: "a", last_assistant_message: "sin audio" }, env);
  hookFromOtherAgent("prompt", "claude", { session_id: "a", prompt: "una tarea que interrumpo" }, env);
  const out = JSON.parse(hook("prompt", "codex", { session_id: "b", prompt: "hola" }, env));
  const path = pathFrom(out.hookSpecificOutput.additionalContext);
  assert.equal(state(env).owner, "codex:b");
  hook("stop", "codex", { session_id: "b", last_assistant_message: `Listo, **todo** quedó.\n![Audio](${path})` }, env);
  assert.ok(waitFor(path));
  assert.equal(readFileSync(path, "utf8").trim(), "Listo, todo quedó.");
});

test("an agent launched during the owner's turn stays quiet", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  hook("stop", "claude", { session_id: "a", last_assistant_message: "x" }, env);
  hook("prompt", "claude", { session_id: "a", prompt: "revisa con codex" }, env);
  assert.equal(hook("prompt", "codex", { session_id: "nested", prompt: "review" }, env), "");
  assert.equal(hook("stop", "codex", { session_id: "nested", last_assistant_message: "x" }, env), "{}");
  assert.equal(state(env).owner, "claude:a");
  assert.ok(state(env).pending, "owner's pending audio survives");
});

test("Antigravity injects a system message once per turn and reads the reply from the transcript", () => {
  const { root, env } = setup();
  const agyEnv = { ...env, ANTIGRAVITY_CONVERSATION_ID: "g" };
  run(["on", "--harness", "antigravity"], { env: agyEnv });
  hook("stop", "antigravity", { conversationId: "g" }, env);
  const out = JSON.parse(hook("prompt", "antigravity", { conversationId: "g", invocationNum: 0 }, env));
  const path = pathFrom(out.inject_steps[0].system_message.system_message);
  assert.equal(hook("prompt", "antigravity", { conversationId: "g", invocationNum: 1 }, env), "{}");
  const transcript = join(root, "transcript.jsonl");
  writeFileSync(
    transcript,
    [
      JSON.stringify({ source: "USER_EXPLICIT", type: "USER_INPUT", content: "hola" }),
      JSON.stringify({ source: "MODEL", type: "PLANNER_RESPONSE", content: `Hola.\n![Audio](${path})` }),
      JSON.stringify({ source: "MODEL", type: "PLANNER_RESPONSE", content: "Una respuesta más nueva." }),
    ].join("\n"),
  );
  assert.equal(hook("stop", "antigravity", { conversationId: "g", transcriptPath: transcript }, env), '{"decision":"stop"}');
  assert.ok(waitFor(path));
  assert.equal(readFileSync(path, "utf8").trim(), "Hola.");
});

test("a reply without its audio line renders nothing", () => {
  const { env } = setup();
  const path = pathFrom(run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } }));
  hook("stop", "claude", { session_id: "a", last_assistant_message: "Olvidé la línea." }, env);
  const result = spawnSync(process.execPath, [script, "verify", "--file", path], { env, encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).code, "missing_audio_link");
  assert.equal(existsSync(path), false);
  assert.equal(state(env).pending, null);
});

test("invalid generated audio exits verification with a reason and is never published or indexed", () => {
  for (const code of ["invalid_m4a", "audio_decode_failed", "silent_audio"]) {
    const { env } = setup();
    const settings = { ...env, FAKE_AUDIO_ERROR: code, CODEX_THREAD_ID: "c" };
    const path = pathFrom(run(["on", "--harness", "codex"], { env: settings }));
    hook("stop", "codex", { session_id: "c", last_assistant_message: `Hola.\n![Audio](${path})` }, settings);
    const result = spawnSync(process.execPath, [script, "verify", "--file", path, "--wait-seconds", "5"], {
      env: settings, encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).code, code);
    assert.equal(existsSync(path), false);
    assert.equal(existsSync(join(env.VOZ_HOME, "index.jsonl")), false);
  }
});

test("verify returns a failure when invoked through a symlink", () => {
  const directory = mkdtempSync(join(tmpdir(), "voz-cli-link-"));
  try {
    const link = join(directory, "voz.mjs");
    symlinkSync(script, link);
    const result = spawnSync(process.execPath, [link, "verify", "--file", join(directory, "missing.m4a")], {
      encoding: "utf8",
    });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).code, "missing_audio");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("verify distinguishes a missing Stop hook from a queued render and accepts validated output", () => {
  const { env } = setup();
  const path = pathFrom(run(["on", "--harness", "codex"], { env: { ...env, CODEX_THREAD_ID: "c" } }));
  const verify = () => spawnSync(process.execPath, [script, "verify", "--file", path], { env, encoding: "utf8" });
  const missing = verify();
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).code, "missing_audio");
  writeFileSync(`${path}.job.json`, "{}");
  const timedOut = verify();
  assert.equal(timedOut.status, 1);
  assert.equal(JSON.parse(timedOut.stdout).code, "render_timeout");
  hook("stop", "codex", { session_id: "c", last_assistant_message: `Hola.\n![Audio](${path})` }, env);
  assert.ok(waitFor(path));
  const valid = verify();
  assert.equal(valid.status, 0);
  assert.deepEqual(JSON.parse(valid.stdout), { ok: true, durationSeconds: 0.25, peak: 1000 });
});

test("the native macOS inspector verifies real M4A and rejects silence or corrupt media", { skip: process.platform !== "darwin" }, () => {
  const { root, env } = setup();
  const options = { env: { ...env, VOZ_AFINFO: "/usr/bin/afinfo", VOZ_AFCONVERT: "/usr/bin/afconvert" }, encoding: "utf8" };
  for (const name of ["audible", "silent"]) {
    const path = join(root, `${name}.m4a`);
    const encode = spawnSync("/usr/bin/afconvert", ["-f", "m4af", "-d", "aac", join(root, `${name}.wav`), path]);
    assert.equal(encode.status, 0, encode.stderr?.toString());
    const result = spawnSync(process.execPath, [script, "verify", "--file", path], options);
    assert.equal(result.status, name === "audible" ? 0 : 1, result.stdout);
    const report = JSON.parse(result.stdout);
    if (name === "audible") assert.ok(report.durationSeconds > 0);
    else assert.equal(report.code, "silent_audio");
  }
  const corrupt = join(root, "corrupt.m4a");
  writeFileSync(corrupt, "not audio");
  const result = spawnSync(process.execPath, [script, "verify", "--file", corrupt], options);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).code, "invalid_m4a");
});

test("a failed summarizer falls back to the reply's plain text", () => {
  const { env } = setup();
  const failEnv = { ...env, FAKE_FAIL: "1" };
  const path = pathFrom(run(["on", "--harness", "claude"], { env: { ...failEnv, CLAUDE_CODE_SESSION_ID: "a" } }));
  hook("stop", "claude", { session_id: "a", last_assistant_message: `## Resultado\nTodo **bien**.\n\`\`\`js\ncode()\n\`\`\`\n![Audio](${path})` }, failEnv);
  assert.ok(waitFor(path));
  assert.equal(readFileSync(path, "utf8").trim(), "Resultado Todo bien.");
});

test("inside a sandbox, on goes through the spool and the Stop hook applies it", () => {
  const { root, env } = setup();
  const spoolEnv = { ...env, VOZ_SPOOL: join(root, "spool") };
  mkdirSync(spoolEnv.VOZ_HOME, { recursive: true });
  chmodSync(spoolEnv.VOZ_HOME, 0o555);
  const onOut = run(["on", "--harness", "codex"], { env: { ...spoolEnv, CODEX_THREAD_ID: "c" } });
  chmodSync(spoolEnv.VOZ_HOME, 0o755);
  assert.match(onOut, /sandbox blocked the state folder/);
  assert.equal(existsSync(join(spoolEnv.VOZ_HOME, "conversations")), false);
  const path = pathFrom(onOut);
  hook("stop", "codex", { session_id: "c", last_assistant_message: `ok\n![Audio](${path})` }, spoolEnv);
  assert.ok(waitFor(path));
  assert.equal(state(spoolEnv).owner, "codex:c");
  assert.deepEqual(readdirSync(spoolEnv.VOZ_SPOOL), []);
});

test("on needs the agent's session, and a repeated on keeps the turn's audio path", () => {
  const { env } = setup();
  const bare = spawnSync(process.execPath, [script, "on"], { encoding: "utf8", env });
  assert.equal(bare.status, 1);
  assert.match(bare.stdout, /Pass --harness/);
  const sessionEnv = { ...env, CLAUDE_CODE_SESSION_ID: "a" };
  const first = pathFrom(run(["on", "--harness", "claude"], { env: sessionEnv }));
  assert.equal(pathFrom(run(["on", "--harness", "claude"], { env: sessionEnv })), first);
});

test("a spool folder other users can write to is ignored", () => {
  const { root, env } = setup();
  const spool = join(root, "spool");
  mkdirSync(spool);
  chmodSync(spool, 0o777);
  writeFileSync(join(spool, "t3-thread-1.json"), JSON.stringify({ active: true, owner: "claude:x" }));
  const spoolEnv = { ...env, VOZ_SPOOL: spool, TMPDIR: join(root, "none") };
  assert.equal(hook("prompt", "claude", { session_id: "x", prompt: "hola" }, spoolEnv), "");
  assert.equal(existsSync(join(env.VOZ_HOME, "conversations")), false);
});

test("Stop prunes expired audio even while voice mode is off", () => {
  const { env } = setup();
  const dir = join(env.VOZ_HOME, "conversations", "t3-old");
  mkdirSync(dir, { recursive: true });
  const old = join(dir, "a.m4a");
  writeFileSync(old, "x");
  const longAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
  utimesSync(old, longAgo, longAgo);
  hook("stop", "claude", { session_id: "z", last_assistant_message: "hola" }, env);
  assert.equal(existsSync(old), false);
});

test("a late Stop from the previous owner leaves the new owner's turn alone", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  hookFromOtherAgent("stop", "claude", { session_id: "a", last_assistant_message: "x" }, env);
  hookFromOtherAgent("prompt", "claude", { session_id: "a", prompt: "turno largo" }, env);
  const out = JSON.parse(hook("prompt", "codex", { session_id: "b", prompt: "hola" }, env));
  const path = pathFrom(out.hookSpecificOutput.additionalContext);
  hookFromOtherAgent("stop", "claude", { session_id: "a", last_assistant_message: "tarde" }, env);
  assert.deepEqual([state(env).owner, state(env).pending], ["codex:b", path]);
  hook("stop", "codex", { session_id: "b", last_assistant_message: `ok\n![Audio](${path})` }, env);
  assert.ok(waitFor(path));
});

test("cleanup removes render files abandoned for over an hour", () => {
  const { env } = setup();
  const dir = join(env.VOZ_HOME, "conversations", "t3-stale");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "state.json"), JSON.stringify({ active: false }));
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const name of ["x.m4a.job.json", "summary-123.txt", ".lock"]) {
    const file = join(dir, name);
    if (name === ".lock") mkdirSync(file);
    else writeFileSync(file, "texto viejo");
    utimesSync(file, twoHoursAgo, twoHoursAgo);
  }
  run(["clean"], { env });
  assert.equal(existsSync(dir), false);
});

test("a lock left by a dead process does not block the hooks", () => {
  const { env } = setup();
  const sessionEnv = { ...env, CLAUDE_CODE_SESSION_ID: "a" };
  run(["on", "--harness", "claude"], { env: sessionEnv });
  hook("stop", "claude", { session_id: "a", last_assistant_message: "x" }, env);
  const lock = join(env.VOZ_HOME, "conversations", "t3-thread-1", ".lock");
  mkdirSync(lock);
  const old = new Date(Date.now() - 60 * 1000);
  utimesSync(lock, old, old);
  const out = JSON.parse(hook("prompt", "claude", { session_id: "a", prompt: "hola" }, env));
  assert.ok(pathFrom(out.hookSpecificOutput.additionalContext));
  assert.equal(existsSync(lock), false);
});

test("a hook that cannot get the lock from a live holder changes nothing", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  hook("stop", "claude", { session_id: "a", last_assistant_message: "x" }, env);
  const before = state(env);
  const lock = join(env.VOZ_HOME, "conversations", "t3-thread-1", ".lock");
  mkdirSync(lock);
  writeFileSync(join(lock, "pid"), String(process.pid));
  assert.equal(hook("prompt", "codex", { session_id: "b", prompt: "hola" }, env), "");
  assert.deepEqual([state(env).owner, state(env).pending], [before.owner, before.pending]);
});

test("clean reports a permission error instead of passing silently", () => {
  const { env } = setup();
  const dir = join(env.VOZ_HOME, "conversations", "t3-ro");
  mkdirSync(dir, { recursive: true });
  const job = join(dir, "x.m4a.job.json");
  writeFileSync(job, "{}");
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  utimesSync(job, old, old);
  chmodSync(dir, 0o555);
  const result = spawnSync(process.execPath, [script, "clean"], { encoding: "utf8", env });
  chmodSync(dir, 0o755);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /blocked deleting/);
  assert.equal(existsSync(job), true);
});

test("two on calls in one sandboxed turn hand out the same audio path", () => {
  const { root, env } = setup();
  const spoolEnv = { ...env, VOZ_SPOOL: join(root, "spool"), CODEX_THREAD_ID: "c" };
  mkdirSync(spoolEnv.VOZ_HOME, { recursive: true });
  chmodSync(spoolEnv.VOZ_HOME, 0o555);
  const first = pathFrom(run(["on", "--harness", "codex"], { env: spoolEnv }));
  const second = pathFrom(run(["on", "--harness", "codex"], { env: spoolEnv }));
  chmodSync(spoolEnv.VOZ_HOME, 0o755);
  assert.equal(second, first);
});

test("cleanup keeps a folder whose first audio is still rendering", () => {
  const { env } = setup();
  const dir = join(env.VOZ_HOME, "conversations", "t3-busy");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "state.json"), JSON.stringify({ active: false }));
  writeFileSync(join(dir, "x.m4a.job.json"), "{}");
  run(["clean"], { env });
  assert.equal(existsSync(join(dir, "x.m4a.job.json")), true);
});

test("a spooled request survives a failed state save and applies on the next hook", () => {
  const { root, env } = setup();
  const spoolEnv = { ...env, VOZ_SPOOL: join(root, "spool"), CODEX_THREAD_ID: "c" };
  mkdirSync(spoolEnv.VOZ_HOME, { recursive: true });
  writeFileSync(join(spoolEnv.VOZ_HOME, ".last-prune"), "");
  chmodSync(spoolEnv.VOZ_HOME, 0o555);
  const path = pathFrom(run(["on", "--harness", "codex"], { env: spoolEnv }));
  chmodSync(spoolEnv.VOZ_HOME, 0o755);
  // A folder where state.json belongs makes the save fail after the claim.
  const blocker = join(spoolEnv.VOZ_HOME, "conversations", "t3-thread-1", "state.json");
  mkdirSync(join(blocker, "x"), { recursive: true });
  hook("stop", "codex", { session_id: "c", last_assistant_message: "x" }, spoolEnv);
  assert.ok(readdirSync(spoolEnv.VOZ_SPOOL).some((name) => name.endsWith(".claim")));
  rmSync(blocker, { recursive: true });
  hook("stop", "codex", { session_id: "c", last_assistant_message: `ok\n![Audio](${path})` }, spoolEnv);
  assert.ok(waitFor(path));
  assert.deepEqual(readdirSync(spoolEnv.VOZ_SPOOL), []);
});

test("a stranded on request never overrides a later off", () => {
  const { root, env } = setup();
  const spoolEnv = { ...env, VOZ_SPOOL: join(root, "spool"), CODEX_THREAD_ID: "c" };
  mkdirSync(spoolEnv.VOZ_HOME, { recursive: true });
  writeFileSync(join(spoolEnv.VOZ_HOME, ".last-prune"), "");
  chmodSync(spoolEnv.VOZ_HOME, 0o555);
  run(["on", "--harness", "codex"], { env: spoolEnv });
  chmodSync(spoolEnv.VOZ_HOME, 0o755);
  const blocker = join(spoolEnv.VOZ_HOME, "conversations", "t3-thread-1", "state.json");
  mkdirSync(join(blocker, "x"), { recursive: true });
  hook("stop", "codex", { session_id: "c", last_assistant_message: "x" }, spoolEnv);
  rmSync(blocker, { recursive: true });
  run(["off", "--harness", "codex"], { env: spoolEnv });
  assert.equal(hook("prompt", "codex", { session_id: "c", prompt: "hola" }, spoolEnv), "");
  assert.equal(state(spoolEnv).active, false);
  assert.deepEqual(readdirSync(spoolEnv.VOZ_SPOOL), []);
});

test("off stops the prompt hook from asking for audio", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  run(["off", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  assert.equal(hook("prompt", "claude", { session_id: "a", prompt: "hola" }, env), "");
});

test("agents launched by the summarizer never run the hooks", () => {
  const { env } = setup();
  run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } });
  assert.equal(hook("prompt", "claude", { session_id: "a", prompt: "hola" }, { ...env, VOZ_INNER: "1" }), "");
});

test("clean deletes audio by age, by conversation, and drops empty idle folders", () => {
  const { env } = setup();
  const conversations = join(env.VOZ_HOME, "conversations");
  for (const key of ["t3-old", "t3-new"]) mkdirSync(join(conversations, key), { recursive: true });
  const oldFile = join(conversations, "t3-old", "a.m4a");
  const newFile = join(conversations, "t3-new", "b.m4a");
  writeFileSync(oldFile, "x");
  writeFileSync(newFile, "y");
  const longAgo = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000);
  utimesSync(oldFile, longAgo, longAgo);

  assert.match(run(["clean"], { env }), /Deleted 1 audio files/);
  assert.equal(existsSync(oldFile), false);
  assert.equal(existsSync(join(conversations, "t3-old")), false);
  assert.equal(existsSync(newFile), true);

  assert.match(run(["clean", "--conversation", "t3-new"], { env }), /Deleted 1 audio files/);
  assert.deepEqual(readdirSync(conversations), []);
});

test("status and list describe the stored audio", () => {
  const { env } = setup();
  const path = pathFrom(run(["on", "--harness", "claude"], { env: { ...env, CLAUDE_CODE_SESSION_ID: "a" } }));
  hook("stop", "claude", { session_id: "a", last_assistant_message: `ok\n![Audio](${path})` }, env);
  assert.ok(waitFor(path));
  assert.match(run(["status", "--harness", "claude"], { env }), /Voice mode is on .* 1 audio files/);
  assert.match(run(["list"], { env }), /^on +t3-thread-1 +1 files/m);
});
