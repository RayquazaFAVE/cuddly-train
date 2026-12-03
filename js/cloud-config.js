/*
 * Where the account server lives.
 *
 * Leave `url` empty to keep accounts local to this browser (the default, and
 * what the game does when it has no network). To turn on real, cross-device
 * accounts, deploy server/worker.mjs (see server/README.md), then paste its
 * URL here — for example:
 *
 *   window.MINING_CLOUD = { url: 'https://mining-simulator-accounts.you.workers.dev' };
 *
 * No secret goes in this file. The Worker is safe to expose publicly.
 */
window.MINING_CLOUD = { url: 'https://mining-simulator-accounts.30kaschube-logan.workers.dev' };
