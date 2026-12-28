// Runs every case in a real browser with the extension loaded:
//
//   node test/chrome.test.mjs                 finds Chromium, Chrome or Brave
//   node test/chrome.test.mjs /usr/bin/brave  uses that one
//
// It uses a temporary profile and a temporary Downloads folder, so your own
// are not touched. No npm packages needed.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cases, startServer } from "./server.mjs";

const KNOWN = ["chromium", "google-chrome-stable", "google-chrome", "brave", "brave-browser"];
const browserPath = process.argv[2] ?? KNOWN.map((n) => `/usr/bin/${n}`).find(existsSync);
if (!browserPath) {
  console.error("No Chromium, Chrome or Brave found in /usr/bin. Pass its path as an argument.");
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const temp = mkdtempSync(join(tmpdir(), "downloads-by-site-"));
const downloads = join(temp, "Downloads");
mkdirSync(join(temp, "profile/Default"), { recursive: true });
mkdirSync(downloads);
writeFileSync(join(downloads, "already-here.txt"), "old file");
writeFileSync(
  join(temp, "profile/Default/Preferences"),
  JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false },
    profile: { default_content_setting_values: { automatic_downloads: 1 } },
  }),
);

// Ordinary-looking names, all pointed at the local test server.
const sites = { shop: "shop-test.co.ke", other: "other-test.com", cdn: "cdn-test.net" };
const server = await startServer({ sites });
const { port } = server.address();

const args = [
  `--user-data-dir=${join(temp, "profile")}`,
  "--headless=new",
  "--no-first-run",
  "--no-default-browser-check",
  "--no-proxy-server",
  "--password-store=basic",
  "--host-resolver-rules=MAP * 127.0.0.1",
  "--remote-debugging-pipe",
  "--enable-unsafe-extension-debugging",
];
if (process.getuid?.() === 0) args.push("--no-sandbox"); // containers only
const browser = spawn(browserPath, args, { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const browserGone = new Promise((_, reject) => {
  browser.once("error", reject);
  browser.once("exit", (code) => reject(new Error(`The browser closed early (code ${code}).`)));
});
browserGone.catch(() => {});

// Minimal DevTools protocol client: JSON messages separated by NUL bytes.
const waiting = new Map();
let lastId = 0;
let buffer = "";
browser.stdio[4].setEncoding("utf8").on("data", (chunk) => {
  const parts = (buffer + chunk).split("\0");
  buffer = parts.pop();
  for (const { id, result, error } of parts.map((p) => JSON.parse(p))) {
    if (!waiting.has(id)) continue;
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    error ? reject(new Error(error.message)) : resolve(result);
  }
});
browser.stdio[3].on("error", () => {});
const send = (method, params = {}, sessionId) =>
  Promise.race([
    browserGone,
    sleep(20_000).then(() => Promise.reject(new Error(`${method} timed out`))),
    new Promise((resolve, reject) => {
      const id = ++lastId;
      waiting.set(id, { resolve, reject });
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    }),
  ]);

let extensionId;
const findWorker = async () =>
  (await send("Target.getTargets")).targetInfos.find((t) => t.type === "service_worker" && t.url.includes(extensionId));

// Right after installing, the extension needs a moment to start listening.
async function extensionReady() {
  for (let i = 0; i < 100; i++) {
    const worker = await findWorker();
    if (worker) {
      const { sessionId } = await send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
      const expression = "chrome.downloads?.onDeterminingFilename.hasListeners()";
      const { result } = await send("Runtime.evaluate", { expression }, sessionId);
      await send("Target.detachFromTarget", { sessionId });
      if (result.value) return;
    }
    await sleep(100);
  }
  throw new Error("The extension did not start.");
}

async function putExtensionToSleep() {
  const worker = await findWorker();
  if (worker) await send("Target.closeTarget", { targetId: worker.targetId });
  for (let i = 0; i < 50 && (await findWorker()); i++) await sleep(100);
  if (await findWorker()) throw new Error("Could not put the extension to sleep.");
}

const filesNow = () =>
  readdirSync(downloads, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? e.path, e.name).slice(downloads.length + 1))
    .filter((name) => !/\.crdownload$|(^|\/)\.(com|org)\./.test(name));

async function waitForNewFile(before) {
  for (let i = 0; i < 100; i++) {
    const added = filesNow().filter((f) => !before.includes(f));
    if (added.length) return added.join(", ");
    await sleep(100);
  }
  return "nothing within 10 seconds";
}

let failed = 0;
const report = (ok, what, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}\n      ${detail}`);
};

try {
  const { product } = await send("Browser.getVersion");
  console.log(`${product}\n`);
  ({ id: extensionId } = await send("Extensions.loadUnpacked", { path: fileURLToPath(new URL("../extension", import.meta.url)) }));
  await extensionReady();

  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  const evaluate = async (expression) =>
    (await send("Runtime.evaluate", { expression, userGesture: true }, sessionId)).result.value;

  for (const c of cases(sites, port)) {
    // The browser puts an idle extension to sleep. Force that before one case.
    if (c.id === "same-site") await putExtensionToSleep();
    const before = filesNow();
    if (c.paste) {
      await send("Page.navigate", { url: c.paste }, sessionId);
    } else {
      await send("Page.navigate", { url: c.page }, sessionId);
      const ready = `location.href === ${JSON.stringify(c.page)} && document.readyState === "complete" && !!document.getElementById("${c.id}")`;
      for (let i = 0; i < 100 && !(await evaluate(ready)); i++) await sleep(50);
      await evaluate(`document.getElementById("${c.id}").click()`);
    }
    const got = await waitForNewFile(before);
    const want = `${c.folder}/${c.file}`;
    report(got === want, c.id === "same-site" ? `${c.what} (extension was asleep)` : c.what, got === want ? got : `expected ${want}, got ${got}`);
  }

  const read = (name) => {
    try {
      return readFileSync(join(downloads, name), "utf8");
    } catch {
      return null;
    }
  };
  const [a, b] = [read(`${sites.shop}/first.txt`), read(`${sites.shop}/first (1).txt`)];
  report(a && b && a !== b, "Same name: the first file was not overwritten", "first.txt and first (1).txt have different contents");
  report(read("already-here.txt") === "old file", "Files already in Downloads are left alone", "already-here.txt is where it was");
} catch (error) {
  failed++;
  console.error(`FAIL  ${error.message}`);
} finally {
  if (browser.exitCode === null && browser.pid) {
    const closed = new Promise((resolve) => browser.once("exit", resolve));
    send("Browser.close").catch(() => {});
    await Promise.race([closed, sleep(5000)]);
    browser.kill();
  }
  server.close();
  server.closeAllConnections();
  // Browser helper processes can hold on to the profile for a moment.
  for (let i = 0; i < 20 && existsSync(temp); i++) {
    try {
      rmSync(temp, { recursive: true, force: true });
    } catch {
      await sleep(250);
    }
  }
}

console.log(failed ? `\n${failed} failed` : "\nAll passed");
process.exit(failed ? 1 : 0);
