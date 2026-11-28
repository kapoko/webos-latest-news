const assert = require('node:assert/strict');
const { endpoint, resolverPrefix, defaultHeaders, nosHeaders } = require('../service/nos-api');
const { latestNosEpisodes } = require('../service/catalog');

function validateCatalogue(broadcasts, timestamp) {
  assert.ok(Array.isArray(broadcasts), 'Expected a JSON array of NOS broadcasts.');
  assert.ok(broadcasts.length > 0, 'NOS returned an empty catalogue.');
  assert.ok(broadcasts.every((item) => item && typeof item === 'object'),
    'Expected broadcast objects, not null or primitive values.');
  const now = Math.floor(timestamp / 1000);
  const episodes = latestNosEpisodes(broadcasts, now);
  assert.ok(episodes.length > 0, 'No available NOS Journaal editions with HLS assets were returned.');
  const recent = episodes.filter((episode) => now - episode.firstBroadcastDate <= 48 * 3600);
  assert.ok(recent.length > 0, 'No NOS Journaal edition from the past 48 hours was returned.');
  for (const episode of recent) {
    assert.match(episode.nosId, /^\d{1,10}$/, 'Expected a numeric NOS broadcast ID.');
    assert.ok(Number.isFinite(episode.durationInSeconds) && episode.durationInSeconds > 0,
      `Broadcast ${episode.nosId} has no positive numeric duration.`);
    const broadcast = broadcasts.find((item) => String(item.id) === episode.nosId);
    assert.ok(broadcast.urls.some((asset) =>
      asset.profile === 'hls_unencrypted' && typeof asset.url === 'string' &&
      asset.url.startsWith(resolverPrefix)),
    `Broadcast ${episode.nosId} has no supported unencrypted NOS HLS resolver.`);
  }
  return recent;
}

async function checkEndpoint({ fetchImpl = fetch, timestamp = Date.now() } = {}) {
  const url = `${endpoint}?refresh=${timestamp}`;
  const response = await fetchImpl(url, {
    headers: Object.assign({}, defaultHeaders, nosHeaders(timestamp)),
    signal: AbortSignal.timeout(15000)
  });
  assert.ok(response.ok, `NOS catalogue request failed: HTTP ${response.status}.`);
  const broadcasts = await response.json();
  const episodes = validateCatalogue(broadcasts, timestamp);
  return { broadcasts: broadcasts.length, episodes: episodes.length };
}

async function main({ timestamp = Date.now(), fetchImpl = fetch, log = console.log } = {}) {
  const result = await checkEndpoint({ timestamp, fetchImpl });
  log(`NOS endpoint OK: ${result.broadcasts} broadcasts, ${result.episodes} recent playable Journaal editions.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`NOS endpoint check failed: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { validateCatalogue, checkEndpoint, main };
