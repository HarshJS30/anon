// Vercel entrypoint. Vercel serves the exported HTTP server (Socket.IO
// included) on Fluid compute, so this must not call listen(). There is no
// long-lived process for a BullMQ worker, so empty rooms are left to Redis
// key expiry instead.
const { createServerStack } = require('./index');

const { server } = createServerStack({ cleanupWorker: false });

module.exports = server;
