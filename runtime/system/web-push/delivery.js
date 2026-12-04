const { createHmac, timingSafeEqual } = require('node:crypto');
const webPush = require('web-push');
const { store } = require('./subscriptions');

function config() {
  const {
    THINKIAC_WEB_PUSH_PUBLIC_KEY: publicKey,
    THINKIAC_WEB_PUSH_PRIVATE_KEY: privateKey,
    THINKIAC_WEB_PUSH_CONTACT: subject,
  } = process.env;
  if (!publicKey || !privateKey || !subject || !process.env.THINKIAC_WEB_PUSH_SIGNING_KEY) return null;
  return { publicKey, privateKey, subject };
}

function validSignature(intent, signature, key) {
  if (!key || typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = createHmac('sha256', key).update('thinkiac:web-push:v1\n').update(JSON.stringify(intent)).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

async function deliver(intent, signature) {
  const vapidDetails = config();
  if (!vapidDetails || !validSignature(intent, signature, process.env.THINKIAC_WEB_PUSH_SIGNING_KEY)) return;
  const [id, recipient, title, body, click, issuedAt] = intent;
  if (!recipient || !id || !Number.isFinite(issuedAt) || Math.abs(Date.now() - issuedAt) > 300_000) return;
  const payload = JSON.stringify({ id, title, body, click });
  await Promise.allSettled(store.list(recipient).map(async ({ subscription }) => {
    try {
      await webPush.sendNotification(subscription, payload, { vapidDetails, TTL: 3600, timeout: 10_000 });
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) store.remove(recipient, subscription.endpoint);
      else console.warn('[shell] Web Push delivery failed', error.statusCode || error.code || 'unknown');
    }
  }));
}

async function onWebPush(payload = {}) {
  /** @register_hook shell:web-push */
  if (Array.isArray(payload.intent) && payload.intent.length === 6) await deliver(payload.intent, payload.signature);
  return payload;
}

module.exports = { config, onWebPush, validSignature };
