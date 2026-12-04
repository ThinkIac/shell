const fs = require('node:fs');
const path = require('node:path');
const { config } = require('./delivery');
const { normaliseSubscription, store } = require('./subscriptions');

function account(req) {
  return req.principal?.type === 'user' ? req.principal.subject : null;
}

function routerWebPushConfig(req, res) {
  /**
   * @register_router web-push/config
   * @method GET
   */
  if (!account(req)) return res.status(401).json({ error: 'Sign in to enable notifications.' });
  res.setHeader('Cache-Control', 'no-store');
  return { publicKey: config()?.publicKey || null };
}

function routerWebPushSubscription(req, res) {
  /**
   * @register_router web-push/subscription
   * @method POST
   */
  const subject = account(req);
  if (!subject) return res.status(401).json({ error: 'Sign in to enable notifications.' });
  if (!config()) return res.status(503).json({ error: 'Web Push is unavailable.' });
  const subscription = normaliseSubscription(req.body?.subscription);
  if (!subscription) return res.status(400).json({ error: 'Invalid push subscription.' });
  if (req.body.statusOnly) return { active: store.list(subject).some(item => item.subscription.endpoint === subscription.endpoint) };
  if (!store.save(subject, subscription)) return res.status(409).json({ error: 'Browser subscription limit reached.' });
  return { active: true };
}

function routerWebPushWorker(req, res) {
  /**
   * @register_router web-push/worker.js
   * @method GET
   */
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.end(fs.readFileSync(path.join(__dirname, 'worker.js')));
}

module.exports = { routerWebPushConfig, routerWebPushSubscription, routerWebPushWorker };
