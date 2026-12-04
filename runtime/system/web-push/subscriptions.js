const fs = require('node:fs');
const path = require('node:path');

const PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
]);

function normaliseSubscription(input) {
  const { endpoint, keys } = input || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048) return null;
  let url;
  try { url = new URL(endpoint); } catch { return null; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  const apple = /^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname);
  const windows = /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname);
  if (!PUSH_HOSTS.has(url.hostname) && !apple && !windows) return null;
  if (url.hostname === 'fcm.googleapis.com' && !/^\/fcm\/send\/[A-Za-z0-9_:-]+$/.test(url.pathname)) return null;
  if (!/^[\w-]{87}$/.test(keys?.p256dh || '') || !/^[\w-]{22}$/.test(keys?.auth || '')) return null;
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

function createStore(file = path.join(__dirname, 'data', 'subscriptions.json')) {
  function read() {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  function write(items) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(items), { mode: 0o600 });
    fs.renameSync(temporary, file);
  }

  return {
    list: subject => read().filter(item => item.subject === subject),
    save(subject, subscription) {
      const remaining = read().filter(item => item.subscription.endpoint !== subscription.endpoint);
      if (remaining.filter(item => item.subject === subject).length >= 20) return false;
      write([...remaining, { subject, subscription }]);
      return true;
    },
    remove(subject, endpoint) {
      write(read().filter(item => item.subject !== subject || item.subscription.endpoint !== endpoint));
    },
  };
}

module.exports = { createStore, normaliseSubscription, store: createStore() };
