// Vercel entrypoint. Vercel serves the exported HTTP server (Socket.IO
// included) on Fluid compute, so this must not call listen(). There is no
// long-lived process for a BullMQ worker, so empty rooms are left to Redis
// key expiry instead.
const { createServer } = require('node:http');

let server;
try {
  const { createServerStack } = require('./index');
  ({ server } = createServerStack({ cleanupWorker: false }));
} catch (error) {
  // Report startup failures as a readable 503 instead of crashing the function.
  // Connection strings are redacted in case one appears in the message.
  const reason = String(error?.message || error).replace(/\S+:\/\/\S+/g, '[redacted-url]');
  console.error('Backend failed to start:', reason);
  server = createServer((req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'startup-failed', reason }));
  });
}

module.exports = server;
