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
      composer: 'rich-textarea .ql-editor[contenteditable="true"]',
      // The send button is a <gem-icon-button> now (formerly <button>). Never match the ".stop" button,
      // which shares the class and would cancel a running answer.
      sendButtons: ["gem-icon-button.send-button.submit", "button.send-button.submit", "button.send-button:not(.stop)"],
    },
  ];

  function siteForHost(host) {
    return SITES.find((s) => s.hosts.some((h) => host === h || host.endsWith("." + h))) || null;
  }

  const api = { SITES, siteForHost };
  root.AICE = Object.assign(root.AICE || {}, api);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
