// Live check against the real gemini.google.com (signed out). Gemini serves two input UIs at random
// (Quill inside <rich-textarea>, Lexical with data-test-id="prompt-input"); in both, Enter must add a
// line and Ctrl+Enter must send. Loads the page until both UIs were seen (or TRIES runs out).
// Run: NODE_PATH=/path/to/node_modules node tests/live/gemini-enter.mjs
import { chromium } from "playwright";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ext = path.resolve("extension");
const tries = Number(process.env.TRIES || 8);
const seen = {};
let failed = false;

for (let i = 0; i < tries && !(seen.quill && seen.lexical); i++) {
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "aice-live-")), {
    headless: true, channel: "chromium", locale: "ko-KR",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    const page = await ctx.newPage();
    await page.goto("https://gemini.google.com/app", { waitUntil: "domcontentloaded", timeout: 45000 });
    const editor = page.locator('[contenteditable="true"][role="textbox"]').first();
    await editor.waitFor({ timeout: 30000 });
    const ui = await editor.evaluate((e) => (e.closest("rich-textarea") ? "quill" : e.dataset.lexicalEditor ? "lexical" : "unknown"));
    if (seen[ui]) continue;
    await editor.click();
    await page.keyboard.type("say hi");
    await page.keyboard.press("Enter");
    await page.keyboard.type("in one word");
    await page.waitForTimeout(1500);
    const draft = await editor.evaluate((e) => e.innerText.replace(/\n+/g, "\n").trim());
    const newlineOk = draft === "say hi\nin one word";
    await page.keyboard.press("Control+Enter");
    await page.waitForTimeout(4000);
    const left = await editor.evaluate((e) => e.innerText.trim());
    const sentOk = left === "" && (await page.evaluate(() => document.body.innerText.includes("in one word")));
    seen[ui] = true;
    if (!newlineOk || !sentOk) failed = true;
    console.log(`${newlineOk ? "PASS" : "FAIL"} Gemini (${ui}) Enter adds a line ${JSON.stringify(draft)}`);
    console.log(`${sentOk ? "PASS" : "FAIL"} Gemini (${ui}) Ctrl+Enter sends (input left: ${JSON.stringify(left)})`);
  } finally {
    await ctx.close();
  }
}
for (const ui of ["quill", "lexical"]) if (!seen[ui]) console.log(`SKIP Gemini (${ui}) UI was not served in ${tries} loads`);
process.exit(failed || !Object.keys(seen).length ? 1 : 0);
