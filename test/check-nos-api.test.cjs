const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { endpoint, resolverPrefix, defaultHeaders, nosHeaders } = require('../service/nos-api');
const { validateCatalogue, checkEndpoint, main } = require('../scripts/check-nos-api.cjs');

const timestamp = Date.parse('2026-11-28T09:00:00+01:00');
function broadcast(overrides = {}) {
  return {
    id: '105800',
    date_scheduled: '2026-11-28T07:00:00+0100',
    duration_seconds: 540,
    programs: [{ name: 'NOS Journaal', system_name: 'nos-journaal' }],
    urls: [{ profile: 'hls_unencrypted', url: `${resolverPrefix}stream=test` }],
    ...overrides
  };
}

test('endpoint check uses the shared URL and headers and makes just one request', async () => {
  const calls = [];
  const result = await checkEndpoint({
    timestamp,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => [broadcast()] };
    }
  });
  assert.deepEqual(result, { broadcasts: 1, episodes: 1 });
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(`${url.origin}${url.pathname}`, endpoint);
  assert.equal(url.searchParams.get('refresh'), String(timestamp));
  assert.deepEqual(calls[0].options.headers, { ...defaultHeaders, ...nosHeaders(timestamp) });
  assert.ok(calls[0].options.signal instanceof AbortSignal);
});

test('header identity uses the supplied clock so app and monitor share the client format', () => {
  const header = nosHeaders(timestamp)['X-NOS'];
  const identity = Buffer.from(header.slice(32), 'base64').toString();
  assert.equal(identity, `twc;${Math.floor(timestamp / 1000)};core/LG;NA/webOS;nl.nos.app.tv/`);
  assert.notEqual(header, nosHeaders(timestamp + 1000)['X-NOS']);
});

test('catalogue validation accepts ordinary and eight oclock Journaal editions', () => {
  const evening = broadcast({
    date_scheduled: '2026-11-27T20:00:00+0100',
    programs: [
      { name: 'NOS Journaal', system_name: 'nos-journaal' },
      { name: 'NOS Achtuurjournaal', system_name: 'nos-achtuurjournaal' }
    ]
  });
  assert.equal(validateCatalogue([broadcast()], timestamp).length, 1);
  assert.equal(validateCatalogue([evening], timestamp)[0].programType, 'nos-achtuurjournaal');
});

test('unexpected, empty, stale, future, or unusable catalogue responses fail the check', () => {
  const cases = [
    [{ broadcasts: [] }, /JSON array/],
    [[], /empty catalogue/],
    [[null], /broadcast objects/],
    [[broadcast({ programs: [] })], /No available/],
    [[broadcast({ urls: [] })], /No available/],
    [[broadcast({ date_scheduled: 'invalid' })], /No available/],
    [[broadcast({ date_scheduled: '2026-11-29T07:00:00+0100' })], /No available/],
    [[broadcast({ date_scheduled: '2026-11-25T07:00:00+0100' })], /past 48 hours/],
    [[broadcast({ id: 'not-numeric' })], /numeric NOS broadcast ID/],
    [[broadcast({ duration_seconds: undefined })], /positive numeric duration/],
    [[broadcast({ duration_seconds: 0 })], /positive numeric duration/],
    [[broadcast({ urls: [{ profile: 'hls_encrypted', url: `${resolverPrefix}stream=test` }] })],
      /no supported unencrypted/],
    [[broadcast({ urls: [{ profile: 'hls_unencrypted', url: 'https://example.org/stream' }] })],
      /no supported unencrypted/]
  ];
  for (const [data, expected] of cases) {
    assert.throws(() => validateCatalogue(data, timestamp), expected);
  }
});

test('HTTP, malformed JSON, network, and timeout failures are not converted into successes', async () => {
  await assert.rejects(checkEndpoint({
    timestamp, fetchImpl: async () => ({ ok: false, status: 403 })
  }), /HTTP 403/);
  await assert.rejects(checkEndpoint({
    timestamp, fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError('Invalid JSON'); } })
  }), /Invalid JSON/);
  for (const message of ['Network error', 'Request timed out']) {
    await assert.rejects(checkEndpoint({
      timestamp, fetchImpl: async () => { throw new Error(message); }
    }), new RegExp(message));
  }
});

test('main checks the endpoint and reports the result on every invocation', async () => {
  const logs = [];
  let calls = 0;
  const options = {
    timestamp,
    fetchImpl: async () => { calls++; return { ok: true, json: async () => [broadcast()] }; },
    log: (text) => logs.push(text)
  };
  await main(options);
  await main(options);
  assert.equal(calls, 2);
  assert.match(logs[0], /NOS endpoint OK/);
  assert.match(logs[1], /NOS endpoint OK/);
});

test('the CLI exits nonzero on an unexpected response so GitHub Actions marks it failed', () => {
  const stub = 'globalThis.fetch = async () => ({ ok: false, status: 503 });';
  const result = spawnSync(process.execPath, [
    '--import', `data:text/javascript,${encodeURIComponent(stub)}`, 'scripts/check-nos-api.cjs'
  ], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /NOS endpoint check failed:.*HTTP 503/);
});
