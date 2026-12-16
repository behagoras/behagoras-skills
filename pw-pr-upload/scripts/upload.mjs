#!/usr/bin/env node
// Uploads images to a GitHub or Forgejo pull request and prints the Markdown that embeds them.
// gh has no attachment upload (cli/cli#1895), so GitHub goes through the PR's own comment box in Chromium.
// Forgejo has an attachment API; its web upload stays visible only to the uploader until a browser form links it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

export const GITHUB_PR = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
export const FORGEJO_PR = /^(https?:\/\/[^/]+)\/([\w.-]+)\/([\w.-]+)\/pulls\/(\d+)$/;
const ACCOUNT = /^[\w-]+$/;
const USAGE = 'Usage: upload.mjs [--account GITHUB_LOGIN] (https://github.com/OWNER/REPO/pull/N | FORGEJO_URL/OWNER/REPO/pulls/N) image...';

// Ready once GitHub has swapped its "Uploading…" placeholder, which has no URL, for the asset link.
export const uploadedSnippet = value => /https:\/\/github\.com\/user-attachments\/assets\/[\w-]+/.test(value) ? value.trim() : null;

// shortcut: line-based read of the YAML tea writes itself; switch to a YAML parser if tea changes the format.
export function teaToken(yaml, origin) {
  for (const login of yaml.split(/^\s*- name: /m).slice(1)) {
    const field = key => login.match(new RegExp(`^\\s*${key}: ["']?([^\\s"']+)`, 'm'))?.[1];
    if (field('url') && field('token') && new URL(field('url')).origin === origin) return field('token');
  }
  return null;
}

const STATE = path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'pw-pr-upload');
const COMMENT_BOX = '#new_comment_field, textarea[name="comment[body]"]';

function loadChromium() {
  try { return createRequire(import.meta.url)('playwright-core').chromium; } catch {}
  try {
    const cli = fs.realpathSync(execFileSync('which', ['playwright-cli'], { encoding: 'utf8' }).trim());
    return createRequire(cli)('playwright-core').chromium;
  } catch {
    throw new Error('playwright-core not found. Install it with `npm install -g @playwright/cli`.');
  }
}

async function until(check, ms, message) {
  for (const end = Date.now() + ms; ; await new Promise(resolve => setTimeout(resolve, 500))) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(message);
  }
}

async function github(pr, files, account, log, screenshot) {
  let context, page;
  const launch = async headless => {
    log('launch', { headless, account });
    // Playwright's Chromium, because managed Google Chrome can block DevTools remote debugging by policy.
    context = await loadChromium().launchPersistentContext(path.join(STATE, account ? `profile-${account}` : 'profile'), { channel: 'chromium', headless });
    // A tab of our own, because a headed relaunch can replace its startup tab and detach it.
    page = await context.newPage();
  };
  const go = url => (log('goto', { url }), page.goto(url));
  // Cookies survive the SSO redirects that leave the page DOM half-loaded.
  const user = async () => {
    const cookies = await context.cookies('https://github.com');
    return cookies.some(c => c.name === 'logged_in' && c.value === 'yes') && cookies.find(c => c.name === 'dotcom_user')?.value;
  };

  try {
    await launch(true);
    await go(pr);
    if (!await user()) {
      log('sign-in needed');
      await context.close();
      await launch(false);
      await go('https://github.com/login');
      await until(user, 5 * 60_000, 'Timed out after 5 minutes waiting for GitHub sign-in.');
      await go(pr);
    }
    const login = await user();
    log('signed in', { user: login });
    if (account && login !== account) throw new Error(`This profile is signed in as ${login}, not ${account}.`);

    const box = page.locator(COMMENT_BOX).first();
    await box.waitFor({ timeout: 30_000 }).catch(() => {
      throw new Error(`No comment box on the PR page. ${login} may not see or comment on this repository; pass --account with a login that can.`);
    });
    const input = box.locator('xpath=ancestor::*[.//input[@type="file"]][1]//input[@type="file"]').first();
    const snippets = [];
    for (const file of files) {
      // The profile belongs to this script, so the box only ever holds a previous run's snippet.
      await box.fill('');
      log('set file', { file: path.resolve(file) });
      await input.setInputFiles(file);
      const snippet = await until(async () => uploadedSnippet(await box.inputValue()), 60_000, `Upload timed out: ${file}`);
      log('uploaded', { file: path.resolve(file), snippet });
      snippets.push(snippet);
    }
    return snippets;
  } finally {
    if (page && await page.screenshot({ path: screenshot }).then(() => true, () => false)) log('screenshot', { path: screenshot });
    await context?.close();
  }
}

async function forgejo(pr, files, log) {
  const [, origin, owner, repo, index] = pr.match(FORGEJO_PR);
  const configs = [process.env.XDG_CONFIG_HOME, path.join(os.homedir(), 'Library', 'Application Support'), path.join(os.homedir(), '.config')]
    .filter(Boolean).map(dir => path.join(dir, 'tea', 'config.yml')).filter(file => fs.existsSync(file));
  const token = configs.map(file => teaToken(fs.readFileSync(file, 'utf8'), origin)).find(Boolean);
  if (!token) throw new Error(`No tea login for ${origin}. Add one with \`tea login add --url ${origin}\`.`);

  const snippets = [];
  for (const file of files) {
    log('upload', { file: path.resolve(file) });
    // Attaching to the PR itself links the file, so everyone who can read the repository can see it.
    const body = new FormData();
    body.append('attachment', await fs.openAsBlob(file), path.basename(file));
    const response = await fetch(`${origin}/api/v1/repos/${owner}/${repo}/issues/${index}/assets`, {
      method: 'POST', headers: { Authorization: `token ${token}` }, body, signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Forgejo upload failed for ${file}: ${response.status} ${await response.text()}`);
    const { name, browser_download_url: url } = await response.json();
    const snippet = `![${name}](${url})`;
    log('uploaded', { file: path.resolve(file), snippet });
    snippets.push(snippet);
  }
  return snippets;
}

async function main(args) {
  const account = args[0] === '--account' ? args.splice(0, 2)[1] : undefined;
  const [pr, ...files] = args;
  const started = Date.now();
  fs.mkdirSync(path.join(STATE, 'logs'), { recursive: true, mode: 0o700 });
  const logFile = path.join(STATE, 'logs', `${new Date(started).toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const log = (step, detail) => fs.appendFileSync(logFile, `${JSON.stringify({ ms: Date.now() - started, step, ...detail })}\n`);
  log('start', { at: new Date(started).toISOString(), pr, account, files });

  let snippets, failure;
  try {
    if (!(GITHUB_PR.test(pr ?? '') || FORGEJO_PR.test(pr ?? '')) || !files.length || (account !== undefined && !ACCOUNT.test(account))) throw new Error(USAGE);
    for (const file of files) if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`Not a file: ${file}`);
    snippets = GITHUB_PR.test(pr) ? await github(pr, files, account, log, logFile.replace(/\.jsonl$/, '.png')) : await forgejo(pr, files, log);
  } catch (error) {
    failure = error;
  } finally {
    log('done', { ok: !failure, totalMs: Date.now() - started, ...failure && { error: failure.message } });
    console.error(`log: ${logFile} (${Date.now() - started} ms)`);
  }
  if (failure) throw failure;
  process.stdout.write(`${snippets.join('\n\n')}\n`);
}

if (import.meta.main) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exit(1); });
