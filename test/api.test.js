import assert from 'node:assert/strict';
import test from 'node:test';
import { canReconnectAutomatically, normalizeServer, requestQueue, validateName } from '../src/api.js';

const emptyQueue = { service: 'kebuzmicdrop', current: null, waiting: [] };
const masha = { id: '32bb908e-93cd-474a-a4f4-7bc315a91c97', name: 'Маша' };
const origin = 'http://127.0.0.1:3000';

test('bare loopback address, IPv6 and absolute HTTPS addresses are normalized', () => {
  assert.equal(normalizeServer(' localhost:3000 '), 'http://localhost:3000');
  assert.equal(normalizeServer('[::1]:3000'), 'http://[::1]:3000');
  assert.equal(normalizeServer('https://Example.com:443/'), 'https://example.com');
});

test('empty, ambiguous or non-HTTP addresses are rejected before contacting the server', () => {
  for (const address of [
    '', 'ftp://example.com', 'https://user:pass@example.com', 'https://example.com/api',
    'https://example.com/?x=1', 'https://example.com/#fragment', '127.0.0.1:99999',
    'http://local host:3000', 'http://localhost\\queue', 'javascript:alert(1)',
    'https://example.com/.', 'https:///example.com', '//example.com', 'https://@example.com',
  ]) {
    assert.throws(() => normalizeServer(address), /адрес/iu);
  }
});

test('name validation normalizes Unicode and enforces the 60-character limit', () => {
  assert.equal(validateName('  Cafe\u0301 🎙️  '), 'Café 🎙️');
  assert.equal(validateName('李'), '李');
  assert.equal(validateName('𠀋'.repeat(60)), '𠀋'.repeat(60));
  for (const name of ['', '   ', '123', 'М\nаша', 'М\u202Eаша', '𠀋'.repeat(61)]) {
    assert.throws(() => validateName(name));
  }
});

test('a saved loopback address reconnects automatically only when appropriate', async () => {
  const permissions = (state) => ({
    query: async ({ name }) => {
      assert.equal(name, 'loopback-network');
      return { state };
    },
  });
  const page = 'https://kebuzya.github.io/KebuzMicDrop-Web/';
  assert.equal(await canReconnectAutomatically('http://localhost:5173', origin), true);
  assert.equal(await canReconnectAutomatically(page, origin, permissions('granted')), true);
  assert.equal(await canReconnectAutomatically(page, origin, permissions('prompt')), false);
  assert.equal(await canReconnectAutomatically(page, origin), false);
  assert.equal(await canReconnectAutomatically(page, 'https://example.com', permissions('granted')), false);
});

test('a registration POST sends JSON and returns the queue from the server', async () => {
  const response = { ...emptyQueue, waiting: [masha] };
  const state = await requestQueue(origin, {
    method: 'POST',
    body: { name: 'Маша' },
    fetcher: async (url, options) => {
      assert.equal(url, `${origin}/api/queue`);
      assert.equal(options.method, 'POST');
      assert.equal(options.targetAddressSpace, 'loopback');
      assert.equal(options.headers['Content-Type'], 'application/json');
      assert.deepEqual(JSON.parse(options.body), { name: 'Маша' });
      return Response.json(response, { status: 201 });
    },
  });
  assert.deepEqual(state, response);
});

test('a stale transition carries the fresh state without disconnecting the interface', async () => {
  const state = { ...emptyQueue, current: masha };
  await assert.rejects(requestQueue(origin, {
    path: '/api/next',
    method: 'POST',
    body: { expectedCurrentId: null },
    fetcher: async () => Response.json({
      code: 'stale_queue', message: 'Очередь обновлена.', state,
    }, { status: 409 }),
  }), { message: 'Очередь обновлена.', connection: false, state });
});

test('a non-KebuzMicDrop response or a connection failure cannot be treated as a successful connection', async () => {
  for (const fetcher of [
    async () => new Response('<h1>Another server</h1>', { headers: { 'Content-Type': 'text/html' } }),
    async () => Response.json({ service: 'kebuzmicdrop', current: null, waiting: [{}] }),
    async () => { throw new TypeError('Fetch failed'); },
  ]) {
    await assert.rejects(requestQueue(origin, { fetcher }), { connection: true });
  }
});
