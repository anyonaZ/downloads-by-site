// Runs every case in a real Firefox with the extension and helper loaded:
//
//   node test/firefox.test.mjs                      uses /usr/bin/firefox
//   node test/firefox.test.mjs /path/to/firefox     uses that one
//
// Firefox runs with a temporary home folder, so your profile and your
// Downloads are not touched. No npm packages needed.

import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cases, startServer } from "./server.mjs";

const firefoxPath = process.argv[2] ?? "/usr/bin/firefox";
const root = fileURLToPath(new URL("..", import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const home = mkdtempSync(join(tmpdir(), "downloads-by-site-"));
const downloads = join(home, "Downloads");
const profile = join(home, "profile");
const extension = join(home, "extension");
const hosts = join(home, ".mozilla/native-messaging-hosts");
for (const folder of [downloads, profile, extension, hosts]) mkdirSync(folder, { recursive: true });
writeFileSync(join(downloads, "already-here.txt"), "old file");

// The same files the package installs, with the helper's path pointing here.
for (const file of ["firefox/manifest.json", "firefox/background.js", "extension/site.js", "extension/suffixes.js"]) {
  copyFileSync(join(root, file), join(extension, file.split("/")[1]));
}
const host = JSON.parse(readFileSync(join(root, "firefox/downloads_by_site.json"), "utf8"));
writeFileSync(join(hosts, "downloads_by_site.json"), JSON.stringify({ ...host, path: join(root, "firefox/mover.py") }));

// Ordinary-looking names, all pointed at the local test server.
const sites = { shop: "shop-test.co.ke", other: "other-test.com", cdn: "cdn-test.net" };
const hostnames = Object.values(sites).flatMap((s) => [s, `www.${s}`, `docs.${s}`, `eu.${s}`]);
const server = await startServer({ sites });
const { port } = server.address();

const prefs = {
  "marionette.port": 0,
  "network.dns.localDomains": hostnames.join(","),
  "network.proxy.type": 0,
  "dom.security.https_first": false,
  "dom.security.https_first_schemeless": false,
  "browser.shell.checkDefaultBrowser": false,
  "datareporting.policy.dataSubmissionEnabled": false,
  "browser.aboutwelcome.enabled": false,
  "app.update.enabled": false,
  "extensions.background.idle.timeout": 1000, // sleep after 1 s instead of 30
};
writeFileSync(
  join(profile, "user.js"),
  Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(""),
);

const env = { ...process.env, HOME: home, MOZ_HEADLESS: "1" };
for (const name of Object.keys(env)) if (name.startsWith("XDG_")) delete env[name];
const firefox = spawn(firefoxPath, ["--marionette", "--no-remote", "--profile", profile, "about:blank"], { env, stdio: "ignore" });
let gone = null;
firefox.once("error", (error) => (gone = error.message));
firefox.once("exit", (code) => (gone ??= `Firefox closed early (code ${code}).`));

// Minimal client for Marionette, Firefox's remote control: "<length>:<json>".
let socket;
let lastId = 0;
const waiting = new Map();
async function openMarionette() {
  const portFile = join(profile, "MarionetteActivePort");
  for (let i = 0; i < 300 && !existsSync(portFile); i++) {
    if (gone) throw new Error(gone);
    await sleep(100);
  }
  if (!existsSync(portFile)) throw new Error("Firefox did not start within 30 seconds.");
  await sleep(200);
  socket = connect(Number(readFileSync(portFile, "utf8")), "127.0.0.1");
  let buffer = Buffer.alloc(0);
  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const colon = buffer.indexOf(":");
      if (colon < 0) return;
      const end = colon + 1 + Number(buffer.subarray(0, colon));
      if (buffer.length < end) return;
      const message = JSON.parse(buffer.subarray(colon + 1, end));
      buffer = buffer.subarray(end);
      if (!Array.isArray(message)) continue; // greeting
      const [, id, error, result] = message;
      error ? waiting.get(id).reject(new Error(error.message)) : waiting.get(id).resolve(result);
    }
  });
}
const send = (command, params = {}) =>
  Promise.race([
    sleep(30_000).then(() => Promise.reject(new Error(gone ?? `${command} timed out`))),
    new Promise((resolve, reject) => {
      const id = ++lastId;
      waiting.set(id, { resolve, reject });
      const text = JSON.stringify([0, id, command, params]);
      socket.write(`${Buffer.byteLength(text)}:${text}`);
    }),
  ]);

const filesNow = () =>
  readdirSync(downloads, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? e.path, e.name).slice(downloads.length + 1));

// A file first appears in Downloads itself, then moves to its folder.
async function waitForNewFile(before) {
  let added = [];
  for (let i = 0; i < 100; i++) {
    added = filesNow().filter((f) => !before.includes(f));
    if (added.length && added.every((f) => f.includes("/"))) break;
    await sleep(100);
  }
  return added.join(", ") || "nothing within 10 seconds";
}

let failed = 0;
const report = (ok, what, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}\n      ${detail}`);
};

try {
  await openMarionette();
  const { capabilities } = await send("WebDriver:NewSession");
  console.log(`Firefox ${capabilities.browserVersion}\n`);
  await send("Addon:Install", { path: extension, temporary: true });
  await sleep(1000);

  for (const c of cases(sites, port, true)) {
    const asleep = c.id === "same-site";
    if (asleep) await sleep(4000); // long enough for the extension to go idle
    const before = filesNow();
    if (c.paste) {
      // A download is not a page, so Firefox may report the navigation as failed.
      await send("WebDriver:Navigate", { url: c.paste }).catch(() => {});
    } else {
      await send("WebDriver:Navigate", { url: c.page });
      await send("WebDriver:ExecuteScript", { script: `document.getElementById("${c.id}").click()`, args: [] });
    }
    const got = await waitForNewFile(before);
    const want = `${c.folder}/${c.file}`;
    report(got === want, asleep ? `${c.what} (extension was asleep)` : c.what, got === want ? got : `expected ${want}, got ${got}`);
  }

  const read = (name) => (existsSync(join(downloads, name)) ? readFileSync(join(downloads, name), "utf8") : null);
  const [a, b] = [read(`${sites.shop}/first.txt`), read(`${sites.shop}/first (1).txt`)];
  report(a && b && a !== b, "Same name: the first file was not overwritten", "first.txt and first (1).txt have different contents");
  report(read("already-here.txt") === "old file", "Files already in Downloads are left alone", "already-here.txt is where it was");
} catch (error) {
  failed++;
  console.error(`FAIL  ${error.message}`);
} finally {
  socket?.destroy();
  if (firefox.pid && firefox.exitCode === null) {
    const closed = new Promise((resolve) => firefox.once("exit", resolve));
    firefox.kill();
    await Promise.race([closed, sleep(10_000)]);
  }
  server.close();
  server.closeAllConnections();
  for (let i = 0; i < 20 && existsSync(home); i++) {
    try {
      rmSync(home, { recursive: true, force: true });
    } catch {
      await sleep(250);
    }
  }
}

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
