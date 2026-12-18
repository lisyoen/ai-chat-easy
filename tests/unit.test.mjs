import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { decideAction, matchShortcut, filterItems } = require("../extension/content/keys.js");
const { siteForHost } = require("../extension/content/sites.js");
const { compareVersions } = require("../extension/lib/version.js");
const S = require("../extension/lib/settings.js");

const E = (o = {}) => ({ key: "Enter", code: "Enter", keyCode: 13, isComposing: false, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...o });

test("Enter alone = newline", () => assert.equal(decideAction(E(), true), "newline"));
test("Ctrl+Enter = send", () => assert.equal(decideAction(E({ ctrlKey: true }), true), "send"));
test("Cmd+Enter = send", () => assert.equal(decideAction(E({ metaKey: true }), true), "send"));
test("Shift+Enter passes", () => assert.equal(decideAction(E({ shiftKey: true }), true), "pass"));
test("Alt+Enter passes", () => assert.equal(decideAction(E({ altKey: true }), true), "pass"));
test("IME composing Enter passes", () => assert.equal(decideAction(E({ isComposing: true }), true), "pass"));
test("keyCode 229 passes", () => assert.equal(decideAction(E({ keyCode: 229 }), true), "pass"));
test("outside the input passes", () => assert.equal(decideAction(E(), false), "pass"));
test("other keys pass", () => assert.equal(decideAction(E({ key: "a", keyCode: 65 }), true), "pass"));

test("shortcuts", () => {
  assert.equal(matchShortcut({ code: "Slash", altKey: true }), "palette");
  assert.equal(matchShortcut({ code: "KeyI", altKey: true }), "focusInput");
  assert.equal(matchShortcut({ code: "Slash", altKey: true, ctrlKey: true }), null);
  assert.equal(matchShortcut({ code: "Slash" }), null);
  assert.equal(matchShortcut({ code: "KeyI", altKey: true, isComposing: true }), null);
});

test("palette filter", () => {
  const items = [{ label: "Summarize", detail: "5 bullets" }, { label: "Ask ChatGPT" }, { label: "코드 리뷰" }];
  assert.equal(filterItems(items, "").length, 3);
  assert.deepEqual(filterItems(items, "chat").map((i) => i.label), ["Ask ChatGPT"]);
  assert.deepEqual(filterItems(items, "bullets").map((i) => i.label), ["Summarize"]);
  assert.deepEqual(filterItems(items, "리뷰").map((i) => i.label), ["코드 리뷰"]);
});

test("host mapping", () => {
  assert.equal(siteForHost("claude.ai").id, "claude");
  assert.equal(siteForHost("chatgpt.com").id, "chatgpt");
  assert.equal(siteForHost("chat.openai.com").id, "chatgpt");
  assert.equal(siteForHost("gemini.google.com").id, "gemini");
  assert.equal(siteForHost("example.com"), null);
});

test("update available only when published version is newer than the running one", () => {
  const { isNewer } = require("../extension/lib/version.js");
  assert.equal(isNewer("0.3.1", "0.3.1"), false);
  assert.equal(isNewer("0.3.1", "0.4.0"), false);
  assert.equal(isNewer("0.4.0", "0.3.1"), true);
  assert.equal(isNewer(null, "0.3.1"), false);
});

test("newest version from the releases feed", () => {
  const { versionFromReleaseFeed } = require("../extension/lib/version.js");
  const feed = '<feed><link href="https://github.com/lisyoen/ai-chat-easy/releases"/>'
    + '<entry><link href="https://github.com/lisyoen/ai-chat-easy/releases/tag/v0.6.2"/></entry>'
    + '<entry><link href="https://github.com/lisyoen/ai-chat-easy/releases/tag/v0.10.0"/></entry>'
    + '<entry><link href="https://github.com/lisyoen/ai-chat-easy/releases/tag/v0.6.1"/></entry></feed>';
  assert.equal(versionFromReleaseFeed(feed), "0.10.0");
  assert.equal(versionFromReleaseFeed("<feed></feed>"), null);
  assert.equal(versionFromReleaseFeed(undefined), null);
});

test("version compare", () => {
  assert.equal(compareVersions("0.2.0", "0.1.0"), 1);
  assert.equal(compareVersions("0.10.0", "0.9.9"), 1);
  assert.equal(compareVersions("1.0", "1.0.0"), 0);
  assert.equal(compareVersions("0.1.9", "0.2.0"), -1);
});

test("settings merge keeps user values and adds new tools", () => {
  const m = S.merge({ tools: { enterNewline: false }, snippets: [] }, (k) => k);
  assert.equal(m.tools.enterNewline, false);
  assert.equal(m.tools.palette, true);
  assert.equal(m.sites.gemini, true);
  assert.deepEqual(m.snippets, []);
  assert.equal(S.merge({}, (k) => k).snippets.length, 4);
});

test("locales en/ko have identical keys and placeholders", () => {
  const en = JSON.parse(readFileSync(new URL("../extension/_locales/en/messages.json", import.meta.url)));
  const ko = JSON.parse(readFileSync(new URL("../extension/_locales/ko/messages.json", import.meta.url)));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const k of Object.keys(en)) assert.deepEqual(en[k].placeholders, ko[k].placeholders, k);
});

test("manifest version matches publish/latest.json not ahead", () => {
  const m = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url)));
  const l = JSON.parse(readFileSync(new URL("../publish/latest.json", import.meta.url)));
  assert.ok(compareVersions(l.version, m.version) <= 0, "latest.json must never announce a version newer than the code");
});

test("retired askOthers tool and send-to-all setting are dropped", () => {
  const m = S.merge({ tools: { askOthers: true, palette: false }, broadcast: { gemini: true } });
  assert.equal("broadcast" in m, false);
  assert.equal("askOthers" in m.tools, false);
  assert.equal(m.tools.palette, false);
  assert.equal(m.tools.enterNewline, true);
});

test("Gemini adapter covers both input UIs (Quill and Lexical) and never a stop button", () => {
  const g = siteForHost("gemini.google.com");
  assert.ok(g.composer.includes("rich-textarea .ql-editor"));
  assert.ok(g.composer.includes('[data-test-id="prompt-input"]'));
  assert.ok(g.sendButtons.includes("gem-icon-button.send-button.submit"));
  assert.ok(g.sendButtons.includes('button[data-test-id="send-button"]'));
  assert.ok(!g.sendButtons.some((s) => /stop-button/.test(s)));
});
