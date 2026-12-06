#!/usr/bin/env node
// Makes a signed DLC file for one account. TEST use only.
// It signs with the TEST key at ~/.cuddly-train-dlc-test-key.pem (or DLC_PRIVATE_KEY),
// which is never stored in the repository. The game only accepts files signed
// by the key whose public half is DLC_TEST_PUBLIC_KEY in js/game.js.
//
//   node tools/make-dlc-file.mjs frozen-abyss <username> [outDir]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [dlc, username, outDir = 'generated-dlc'] = process.argv.slice(2);
if (!dlc || !username) {
  console.error('usage: node tools/make-dlc-file.mjs <dlc-id> <username> [outDir]');
  process.exit(1);
}
const keyPath = process.env.DLC_PRIVATE_KEY || path.join(os.homedir(), '.cuddly-train-dlc-test-key.pem');
const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
const payload = JSON.stringify({ dlc, account: username, keyId: 'test-2026', issued: new Date().toISOString() });
const signature = crypto.sign('sha256', Buffer.from(payload, 'utf8'),
  { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `${dlc}-${username}.dlc.json`);
fs.writeFileSync(out, JSON.stringify({ format: 'cuddly-train-dlc', version: 1, payload, signature }, null, 2) + '\n');
console.log(`wrote ${out}`);
