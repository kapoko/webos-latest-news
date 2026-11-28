const crypto = require('crypto');

// Shared by the TV service and the scheduled endpoint check.
const endpoint = 'https://api.nos.nl/smarttv/v3/broadcasts';
const resolverPrefix = 'https://resolver.streaming.api.nos.nl/stream?';
const defaultHeaders = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0',
  Referer: 'https://smarttv.nos.nl/webos/'
};

function nosHeaders(timestamp = Date.now()) {
  const identity = `twc;${Math.floor(timestamp / 1000)};core/LG;NA/webOS;nl.nos.app.tv/`;
  return { 'X-NOS': crypto.createHash('md5')
    .update('b8x9VqfZnCxcPg' + identity).digest('hex') +
    Buffer.from(identity).toString('base64') };
}

module.exports = { endpoint, resolverPrefix, defaultHeaders, nosHeaders };
