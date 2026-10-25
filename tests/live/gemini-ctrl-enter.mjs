// Live check against the real gemini.google.com (signed out): Ctrl+Enter right after Korean IME input
// must send on the first press. Gemini ignores a synthetic Enter there, so the extension has to click
// its send button. Run: NODE_PATH=/path/to/node_modules node tests/live/gemini-ctrl-enter.mjs
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ext = path.resolve("extension");
const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "aice-live-")), {
  headless: true, channel: "chromium", locale: "ko-KR",
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const page = await ctx.newPage();
await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded", timeout: 45000 });
const editor = page.locator('rich-textarea .ql-editor[contenteditable="true"]');
await editor.waitFor({ timeout: 30000 });
await editor.click();
await page.keyboard.type("say hi ");

// Korean IME: Chrome on Windows sends keydown 229 while composing, then keydown 13 after the commit.
const cdp = await ctx.newCDPSession(page);
const key = (type, vk, extra = {}) => cdp.send("Input.dispatchKeyEvent", { type, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...extra });
await cdp.send("Input.imeSetComposition", { text: "안녕", selectionStart: 2, selectionEnd: 2 });
await key("rawKeyDown", 17, { key: "Control", code: "ControlLeft" });
await key("rawKeyDown", 229, { key: "Process", code: "Enter", modifiers: 2 });
await cdp.send("Input.insertText", { text: "안녕" });
await key("rawKeyDown", 13, { key: "Enter", code: "Enter", modifiers: 2 });
await key("keyUp", 13, { key: "Enter", code: "Enter", modifiers: 2 });
await key("keyUp", 17, { key: "Control", code: "ControlLeft" });

await page.waitForTimeout(4000);
const sent = await page.evaluate(() => [...document.querySelectorAll("user-query")].map((q) => q.innerText.replace(/\s+/g, " ").trim()));
const ok = sent.length === 1 && sent[0].endsWith("say hi 안녕");
console.log(`${ok ? "PASS" : "FAIL"} Gemini Ctrl+Enter after IME sends on the first press ${JSON.stringify(sent)}`);
await ctx.close();
process.exit(ok ? 0 : 1);
