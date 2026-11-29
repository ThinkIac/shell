import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import subscriptions from '../../runtime/system/web-push/subscriptions.js';
import delivery from '../../runtime/system/web-push/delivery.js';

const { createStore, normaliseSubscription } = subscriptions;
const input = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/browser',
  keys: { p256dh: 'a'.repeat(87), auth: 'b'.repeat(22) },
};

test('only accepts subscriptions addressed to supported push providers', () => {
  assert.deepEqual(normaliseSubscription(input), input);
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/browser',
    'https://fcm.googleapis.com:8443/fcm/send/browser',
    'https://fcm.googleapis.com/other',
    'https://fcm.googleapis.com@internal.example/fcm/send/browser',
    'https://127.0.0.1/fcm/send/browser',
  ]) assert.equal(normaliseSubscription({ ...input, endpoint }), null);
});

test('persists subscriptions by account and moves a browser on explicit opt-in', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'shell-web-push-'));
  try {
    const file = path.join(directory, 'subscriptions.json');
    const store = createStore(file);
    assert.equal(store.save('alice', input), true);
    assert.deepEqual(createStore(file).list('alice'), [{ subject: 'alice', subscription: input }]);
    assert.deepEqual(store.list('bob'), []);
    assert.equal(store.save('bob', input), true);
    store.remove('alice', input.endpoint);
    assert.deepEqual(store.list('alice'), []);
    assert.equal(store.list('bob').length, 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('changing the recipient invalidates a signed notification', () => {
  const key = 'test signing secret';
  const intent = ['chat:1', 'alice', 'Resposta concluída', '', '/view/shell/Index', Date.now()];
  const signature = createHmac('sha256', key)
    .update('thinkiac:web-push:v1\n')
    .update(JSON.stringify(intent))
    .digest('hex');
  assert.equal(delivery.validSignature(intent, signature, key), true);
  intent[1] = 'bob';
  assert.equal(delivery.validSignature(intent, signature, key), false);
});

test('service worker shows the notification and opens the same-origin chat', async () => {
  const listeners = new Map();
  const show = [];
  const opened = [];
  const self = {
    location: { origin: 'https://thinkiac.example' },
    addEventListener(type, listener) { listeners.set(type, listener); },
    registration: { showNotification: async (...args) => show.push(args) },
    clients: { matchAll: async () => [], openWindow: async url => opened.push(url) },
  };
  const worker = new URL('../../runtime/system/web-push/worker.js', import.meta.url);
  runInNewContext(readFileSync(worker, 'utf8'), { self, URL });

  const link = '/view/shell/Index?open=chat&session=example';
  let completion;
  const waitUntil = promise => { completion = promise; };
  listeners.get('push')({ waitUntil, data: { json: () => ({ id: '1', title: 'Ready', click: link }) } });
  await completion;
  assert.equal(show[0][0], 'Ready');
  assert.equal(show[0][1].tag, '1');
  listeners.get('notificationclick')({
    waitUntil, notification: { close() {}, data: show[0][1].data },
  });
  await completion;
  assert.deepEqual(opened, ['https://thinkiac.example' + link]);

  listeners.get('notificationclick')({
    waitUntil, notification: { close() {}, data: { url: 'https://other.example/' } },
  });
  await completion;
  assert.equal(opened[1], 'https://thinkiac.example/view/shell/Index');
});
