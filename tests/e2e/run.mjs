// End-to-end smoke test: loads the unpacked extension in Chromium and drives a fixture page served as claude.ai.
// Requires Playwright (not a project dependency): NODE_PATH=/path/to/node_modules node tests/e2e/run.mjs
import { chromium } from "playwright";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ext = path.resolve("extension");
const fixture = readFileSync("tests/e2e/fixture.html", "utf8");
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "aice-")), {
  headless: true,
  channel: "chromium",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
await ctx.route("https://claude.ai/**", (r) => r.fulfill({ contentType: "text/html", body: fixture }));
await ctx.route("https://raw.githubusercontent.com/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ version: "9.9.9" }) }));

let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
const id = sw.url().split("/")[2];
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name} ${extra}`); };
check("extension id is fixed", id === "emkjegjjbdcpllicplemgbpnmfhbocde", id);

const page = await ctx.newPage();
await page.goto("https://claude.ai/new");
await page.click('[data-testid="chat-input"]');
await page.keyboard.type("hello");
await page.keyboard.press("Enter");
await page.keyboard.press("Enter");
let ev = await page.evaluate(() => window.events.slice());
check("Enter inserts newline, never sends", ev.filter((e) => e === "newline").length === 2 && !ev.some((e) => e.includes("send")), JSON.stringify(ev));
await page.keyboard.press("Control+Enter");
ev = await page.evaluate(() => window.events.slice());
check("Ctrl+Enter clicks send", ev.at(-1) === "button-send", JSON.stringify(ev));
await page.keyboard.press("Shift+Enter");
ev = await page.evaluate(() => window.events.slice());
check("Shift+Enter left to the site", ev.at(-1) === "newline");

await page.keyboard.press("Alt+Slash");
const paletteOpen = await page.locator("aice-palette").count();
check("Alt+/ opens palette", paletteOpen === 1);
// Default snippets follow the browser language, so search for whatever the first one is called.
const snip = await sw.evaluate(async () => (await chrome.storage.sync.get("snippets")).snippets[0]);
await page.keyboard.type(snip.title);
await page.waitForTimeout(300);
await page.keyboard.press("Enter");
await page.waitForTimeout(300);
ev = await page.evaluate(() => window.events.slice());
const text = await page.locator('[data-testid="chat-input"]').innerText();
check("snippet inserted via paste", ev.at(-1) === "paste" && text.includes(snip.text.trim().slice(0, 8)), JSON.stringify(text.slice(0, 60)));

const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${id}/popup/popup.html`);
await popup.waitForTimeout(300);
const toggles = await popup.locator("#tools input[type=checkbox]").count();
check("popup renders 3 tool toggles", toggles === 3, String(toggles));
const ver = await popup.locator("a#version").evaluate((a) => [a.textContent, a.href, a.target]);
check("version opens its release page in a new tab", /^v\d+\.\d+\.\d+$/.test(ver[0]) && ver[1] === "https://github.com/lisyoen/ai-chat-easy/releases/tag/" + ver[0] && ver[2] === "_blank", JSON.stringify(ver));
await popup.locator("#tools input[type=checkbox]").first().evaluate((el) => { el.click(); });
await popup.waitForTimeout(300);
await page.bringToFront();
await page.click('[data-testid="chat-input"]');
await page.keyboard.press("Enter");
ev = await page.evaluate(() => window.events.slice());
check("disabling the tool restores site Enter", ev.at(-1) === "enter-send", ev.at(-1));

// Enter newline back on for the checks below.
await popup.bringToFront();
await popup.locator("#tools input[type=checkbox]").first().evaluate((el) => { el.click(); });
await popup.waitForTimeout(500);
check("popup has no send-to-all section", (await popup.locator("#broadcast").count()) === 0);

// The retired send-to-all tool: a setting left over from an older version must do nothing.
await sw.evaluate(() => chrome.storage.sync.set({ broadcast: { chatgpt: true, gemini: true } }));
await page.bringToFront();
await page.evaluate(() => { document.querySelector('[data-testid="chat-input"]').textContent = ""; window.events.length = 0; });
await page.click('[data-testid="chat-input"]');
await page.keyboard.type("only here");
const pagesBefore = ctx.pages().length;
await page.keyboard.press("Control+Enter");
await page.waitForTimeout(1500);
ev = await page.evaluate(() => window.events.slice());
check("a send stays in its own chatbot: one send, no other tab", ev.filter((e) => e === "button-send").length === 1 && ctx.pages().length === pagesBefore, JSON.stringify({ ev, pages: ctx.pages().length, pagesBefore }));

const upd = await sw.evaluate(async () => { await new Promise((r) => setTimeout(r, 500)); return [await chrome.action.getBadgeText({}), await chrome.action.getPopup({}), (await chrome.storage.local.get("latestVersion")).latestVersion]; });
check("update badge shown and icon click switches to update", upd[0] === "NEW" && upd[1] === "" && upd[2] === "9.9.9", JSON.stringify(upd));

// Extension disabled and enabled again (no onInstalled): open tabs must keep Enter = newline
// and get a live copy back, so settings apply again without reloading the page.
const mgr = await ctx.newPage();
await mgr.goto("chrome://extensions/");
await mgr.waitForTimeout(800);
const toggle = mgr.locator("#enableToggle:visible").first();
await toggle.click(); await mgr.waitForTimeout(800);
await toggle.click(); await mgr.waitForTimeout(3000);
await page.bringToFront();
await page.evaluate(() => { window.events.length = 0; });
await page.click('[data-testid="chat-input"]');
await page.keyboard.press("Enter");
ev = await page.evaluate(() => window.events.slice());
check("after disable/enable Enter still inserts newline", ev.length === 1 && ev[0] === "newline", JSON.stringify(ev));
const popup2 = await ctx.newPage();
await popup2.goto(`chrome-extension://${id}/popup/popup.html`);
await popup2.waitForTimeout(300);
await popup2.locator("#tools input[type=checkbox]").first().evaluate((el) => { el.click(); });
await popup2.waitForTimeout(500);
await page.bringToFront();
await page.click('[data-testid="chat-input"]');
await page.keyboard.press("Enter");
ev = await page.evaluate(() => window.events.slice());
check("after disable/enable the tab follows settings again (healed)", ev.at(-1) === "enter-send", JSON.stringify(ev));

// A CDN still serving the previous latest.json: the popup asks GitHub Releases directly.
// The disable/enable above started a new service worker.
sw = ctx.serviceWorkers().find((w) => w.url().includes(id)) || await ctx.waitForEvent("serviceworker");
const running = await sw.evaluate(() => chrome.runtime.getManifest().version);
await ctx.unroute("https://raw.githubusercontent.com/**");
await ctx.route("https://raw.githubusercontent.com/**", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ version: running }) }));
await sw.evaluate(() => chrome.storage.local.set({ latestVersion: null }));
const popup3 = await ctx.newPage();
await popup3.goto(`chrome-extension://${id}/popup/popup.html`);
await popup3.waitForTimeout(1500);
let row = await popup3.evaluate(() => [document.getElementById("updateText").textContent, document.getElementById("updateBtn").textContent]);
check("up to date: button checks for updates, no footer duplicate", row[1] === "업데이트 확인" || row[1] === "Check for updates", JSON.stringify(row) + " footer#check=" + await popup3.locator("#check").count());
await ctx.route("https://github.com/lisyoen/ai-chat-easy/releases.atom", (r) => r.fulfill({ contentType: "application/atom+xml",
  body: '<feed><entry><link href="https://github.com/lisyoen/ai-chat-easy/releases/tag/v9.9.10"/></entry></feed>' }));
await popup3.locator("#updateBtn").click();
await popup3.waitForFunction(() => /9\.9\.10/.test(document.getElementById("updateText").textContent), null, { timeout: 8000 }).catch(() => {});
row = await popup3.evaluate(() => [document.getElementById("updateText").textContent, document.getElementById("updateBtn").textContent]);
check("check finds a release the cached latest.json does not show yet", /9\.9\.10/.test(row[0]) && (row[1] === "지금 업데이트" || row[1] === "Update now"), JSON.stringify(row));

// Gemini's Lexical input UI (served to part of the users instead of Quill): same keys, its own send button.
await ctx.route("https://gemini.google.com/**", (r) => r.fulfill({ contentType: "text/html", body: readFileSync("tests/e2e/fixture-gemini-lexical.html", "utf8") }));
await sw.evaluate(() => chrome.storage.sync.set({ tools: { enterNewline: true, palette: true, focusInput: true } })); // switched off above
const gem = await ctx.newPage();
await gem.goto("https://gemini.google.com/app");
await gem.waitForTimeout(500);
await gem.click('[data-test-id="prompt-input"]');
await gem.keyboard.type("hello");
await gem.keyboard.press("Enter");
ev = await gem.evaluate(() => window.events.slice());
check("Gemini Lexical input: Enter inserts newline, never sends", ev.length === 1 && ev[0] === "newline", JSON.stringify(ev));
await gem.keyboard.press("Control+Enter");
ev = await gem.evaluate(() => window.events.slice());
check("Gemini Lexical input: Ctrl+Enter clicks send, not stop", ev.at(-1) === "button-send" && !ev.includes("button-stop"), JSON.stringify(ev));
await gem.close();

await ctx.close();
const failed = results.filter((r) => !r).length;
console.log(`${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
