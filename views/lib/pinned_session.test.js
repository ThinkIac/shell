import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SESSION_ID,
  isDefaultSession,
  isPinnedSession,
  pinnedSessionPlaceholder,
  splitPinnedSession,
} from './pinned_session.js';

test('a sessão fixada reconhece id, kind, pinned e isDefault', () => {
  assert.equal(DEFAULT_SESSION_ID, 'default');
  assert.equal(isDefaultSession({ id: 'default' }), true);
  assert.equal(isDefaultSession({ id: 'x', kind: 'default' }), true);
  assert.equal(isDefaultSession({ id: 'x', pinned: true }), true);
  assert.equal(isDefaultSession({ id: 'x', isDefault: true }), true);
  assert.equal(isPinnedSession({ id: 'default' }), true);
  assert.equal(isDefaultSession({ id: 'x', kind: 'branch', pinned: false }), false);
  assert.equal(isDefaultSession({ id: 'x' }), false);
  assert.equal(isDefaultSession(null), false);
  assert.equal(isDefaultSession(undefined), false);
});

test('splitPinnedSession tira a fixada da lista sem reordenar o resto', () => {
  const a = { id: 'a', title: 'A' };
  const def = { id: 'default', title: 'Sessão default' };
  const b = { id: 'b', title: 'B' };
  const split = splitPinnedSession([a, def, b]);
  assert.equal(split.pinned, def);
  assert.deepEqual(split.rest, [a, b]);

  const none = splitPinnedSession([a, b]);
  assert.equal(none.pinned, null);
  assert.deepEqual(none.rest, [a, b]);

  assert.deepEqual(splitPinnedSession([]), { pinned: null, rest: [] });
  assert.deepEqual(splitPinnedSession(null), { pinned: null, rest: [] });
  assert.deepEqual(splitPinnedSession('não-é-lista'), { pinned: null, rest: [] });
});

test('o placeholder abre a default a pedido', () => {
  const placeholder = pinnedSessionPlaceholder();
  assert.equal(placeholder.id, 'default');
  assert.equal(placeholder.kind, 'default');
  assert.equal(placeholder.pinned, true);
  assert.equal(placeholder.title, 'Sessão default');
  assert.equal(placeholder.placeholder, true);
  assert.equal(isDefaultSession(placeholder), true);
});
