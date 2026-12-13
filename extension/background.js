"use strict";
importScripts("lib/version.js", "lib/settings.js");

const REPO = "lisyoen/ai-chat-easy";
const LATEST_URL = "https://raw.githubusercontent.com/" + REPO + "/main/publish/latest.json";
// The releases feed is current right after a release (measured: latest.json and the
// releases/latest redirect both lagged more than a minute). Used when the user asks for a check.
const RELEASES_FEED_URL = "https://github.com/" + REPO + "/releases.atom";
const NATIVE_HOST = "io.github.lisyoen.ai_chat_easy";
const ALARM = "aice-update-check";
const CHECK_MINUTES = 1; // update check interval
const CONTENT_FILES = chrome.runtime.getManifest().content_scripts[0].js;
const SITE_PATTERNS = chrome.runtime.getManifest().content_scripts[0].matches;
const t = (k, s) => chrome.i18n.getMessage(k, s) || k;

function currentVersion() { return chrome.runtime.getManifest().version; }

// Badge, title and popup always follow the comparison against the running version,
// never a flag stored by an earlier install.
async function applyUpdateState(latest, extra) {
  const newer = AICE.isNewer(latest, currentVersion());
  await chrome.storage.local.set(Object.assign({ latestVersion: latest || null, updateAvailable: newer }, extra || {}));
  if (newer) {
    await chrome.action.setBadgeText({ text: "NEW" });
    await chrome.action.setBadgeBackgroundColor({ color: "#E8364F" });
    await chrome.action.setTitle({ title: t("badgeTitleUpdate", [latest]) });
    // While an update is pending, one click on the icon performs the update.
    await chrome.action.setPopup({ popup: "" });
  } else {
    await chrome.action.setBadgeText({ text: "" });
    await chrome.action.setTitle({ title: t("extName") });
    await chrome.action.setPopup({ popup: "popup/popup.html" });
  }
  return { latest, current: currentVersion(), newer };
}

async function refreshFromStorage() {
  const { latestVersion } = await chrome.storage.local.get("latestVersion");
  return applyUpdateState(latestVersion);
}

// latest.json on raw.githubusercontent.com is cached for up to 5 minutes (CDN, company proxies),
// so it can still name the previous version right after a release.
async function latestFromJson() {
  const res = await fetch(LATEST_URL + "?t=" + Date.now(), { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return String((await res.json()).version || "");
}
async function latestFromReleases() {
  const res = await fetch(RELEASES_FEED_URL, { cache: "no-store" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const v = AICE.versionFromReleaseFeed(await res.text());
  if (!v) throw new Error("no release in the releases feed");
  return v;
}

// fresh: the user asked (popup opened, "Check for updates"). Then also ask GitHub Releases directly
// and take the newer answer; the periodic background check stays on the cheap latest.json.
async function checkForUpdate(fresh) {
  try {
    const answers = await Promise.allSettled(fresh ? [latestFromJson(), latestFromReleases()] : [latestFromJson()]);
    const found = answers.filter((a) => a.status === "fulfilled" && a.value).map((a) => a.value);
    if (!found.length) throw answers[0].reason || new Error("no version");
    const latest = found.reduce((a, b) => (AICE.compareVersions(a, b) >= 0 ? a : b));
    return await applyUpdateState(latest, { checkedAt: Date.now(), checkError: null });
  } catch (err) {
    console.warn("AI Chat Easy update check failed:", err);
    const r = await refreshFromStorage();
    await chrome.storage.local.set({ checkError: String(err && err.message || err) });
    return Object.assign(r, { error: String(err && err.message || err) });
  }
}

function notify(message) {
  chrome.notifications.create({ type: "basic", iconUrl: "icons/icon128.png", title: t("extName"), message });
}

function nativeUpdate(version) {
  return new Promise((resolve) => {
    chrome.runtime.sendNativeMessage(NATIVE_HOST, { action: "update", version: version || "" }, (response) => {
      if (chrome.runtime.lastError) resolve({ ok: false, missing: true, message: chrome.runtime.lastError.message });
      else resolve(response || { ok: false, message: "no response" });
    });
  });
}

async function runUpdate() {
  await chrome.action.setBadgeText({ text: "..." });
  const { latestVersion } = await chrome.storage.local.get("latestVersion");
  const r = await nativeUpdate(latestVersion);
  if (r.missing) {
    await chrome.storage.local.set({ helperMissing: true });
    notify(t("updateHelperMissing"));
    await refreshFromStorage();
    return r;
  }
  await chrome.storage.local.set({ helperMissing: false });
  if (!r.ok) {
    notify(t("updateFailed", [String(r.message || "").slice(-200)]));
    await refreshFromStorage();
    return r;
  }
  // Files on disk may already be newer than the running code (e.g. a zip unpacked over the
  // folder without pressing reload). Then the helper has nothing to download, but a reload is due.
  if (r.upToDate && !(r.mode === "zip" && AICE.isNewer(r.after, currentVersion()))) {
    await checkForUpdate();
    return r;
  }
  // New files are on disk: reload the unpacked extension so the new version runs
  // (same as pressing the reload button on chrome://extensions).
  await chrome.storage.local.set({ justUpdatedFrom: currentVersion() });
  chrome.runtime.reload();
  return r;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_r, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);
}

// Make sure every open chatbot tab has a live copy of the content scripts.
// Tabs opened before an install, update, reload or disable/enable keep only an orphaned copy
// (onInstalled does not fire on enable), so ping each tab and inject where nobody answers.
// Runs whenever the service worker starts, so any gap heals within about a minute.
let healing = null;
function healTabs() {
  if (!healing) healing = doHealTabs().finally(() => { healing = null; });
  return healing;
}
async function doHealTabs() {
  const tabs = (await chrome.tabs.query({ url: SITE_PATTERNS })).filter((tab) => !tab.discarded);
  await Promise.allSettled(tabs.map(async (tab) => {
    try {
      const r = await withTimeout(chrome.tabs.sendMessage(tab.id, { type: "aice:ping" }), 2000);
      if (r && r.ok) return;
    } catch (_e) { /* no live copy */ }
    try {
      await withTimeout(chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES }), 5000);
    } catch (_e) { /* tab not ready or not allowed; it gets the scripts on its next load */ }
  }));
}

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.alarms.create(ALARM, { periodInMinutes: CHECK_MINUTES });
  // Clear a stale "update available" left by the previous version before anything else.
  await refreshFromStorage();
  // Setting of the retired "send to all" tool.
  await chrome.storage.sync.remove("broadcast");
  if (details.reason === "install") {
    await chrome.storage.sync.set(AICE.merge(await chrome.storage.sync.get(null), t));
  }
  const { justUpdatedFrom } = await chrome.storage.local.get("justUpdatedFrom");
  if (justUpdatedFrom && justUpdatedFrom !== currentVersion()) {
    notify(t("updatedTo", [currentVersion()]));
  }
  await chrome.storage.local.remove("justUpdatedFrom");
  await healTabs();
  await checkForUpdate();
});

// Every service worker start (install, update, enable, browser start, wake-up by the alarm).
healTabs();

chrome.runtime.onStartup.addListener(async () => {
  chrome.alarms.create(ALARM, { periodInMinutes: CHECK_MINUTES });
  await refreshFromStorage();
  checkForUpdate();
});

chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) checkForUpdate(); });

// Only fires while no popup is set, i.e. when an update is pending.
chrome.action.onClicked.addListener(() => { runUpdate(); });

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === "checkUpdate") { checkForUpdate(!!msg.fresh).then(sendResponse); return true; }
  if (msg && msg.type === "runUpdate") { runUpdate().then(sendResponse); return true; }
  return false;
});
