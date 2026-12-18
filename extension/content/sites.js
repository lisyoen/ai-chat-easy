// Site adapters: where the chat input and the send button live.
// Selectors come from saved pages of each site (see docs/analysis.md).
(function (root) {
  "use strict";

  const SITES = [
    {
      id: "claude",
      name: "Claude",
      hosts: ["claude.ai"],
      composer: '[data-testid="chat-input"]',
      sendButtons: ['button[data-testid="chat-input-send"]'],
    },
    {
      id: "chatgpt",
      name: "ChatGPT",
      hosts: ["chatgpt.com", "chat.openai.com"],
      composer: '#prompt-textarea, div.ProseMirror[contenteditable="true"][role="textbox"]',
      sendButtons: ["#composer-submit-button", 'button[data-testid="send-button"]'],
    },
    {
      id: "gemini",
      name: "Gemini",
      hosts: ["gemini.google.com"],
      // Gemini serves two input UIs at the same time (gradual rollout): the Quill editor inside
      // <rich-textarea>, and a Lexical editor (data-test-id="prompt-input") inside a <form>.
      // The last selector is a safety net for the next redesign: an unrecognised input would
      // silently turn Enter back into "send".
      composer: 'rich-textarea .ql-editor[contenteditable="true"], [data-test-id="prompt-input"][contenteditable="true"], '
        + '[data-lexical-editor="true"][role="textbox"], [contenteditable="true"][role="textbox"]',
      // Quill UI: a <gem-icon-button> (formerly <button>). Lexical UI: button[data-test-id="send-button"].
      // Never match a stop button, which would cancel a running answer.
      sendButtons: ["gem-icon-button.send-button.submit", "button.send-button.submit", "button.send-button:not(.stop)",
        'button[data-test-id="send-button"]'],
    },
  ];

  function siteForHost(host) {
    return SITES.find((s) => s.hosts.some((h) => host === h || host.endsWith("." + h))) || null;
  }

  const api = { SITES, siteForHost };
  root.AICE = Object.assign(root.AICE || {}, api);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
