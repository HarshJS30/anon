const express = require('express');
const cors = require('cors');
const { createServer } = require('node:http');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const { Queue, Worker } = require('bullmq');
const {
  MAX_PLAYBACK_SECONDS, REACTIONS, RedisRoomStore, WATCH_LIBRARY, validRoomCode,
} = require('./room-store');
const { moderateMessage } = require('./moderation');

const QUEUE_NAME = 'anon-room-cleanup';
const MAX_MESSAGE_LENGTH = 2000;

function validJoinPayload(data) {
  return data !== null && typeof data === 'object' && !Array.isArray(data) && validRoomCode(data.roomCode);
}

function validMessagePayload(data) {
  return data !== null && typeof data === 'object' && !Array.isArray(data)
    && validRoomCode(data.roomCode)
    && typeof data.msg === 'string'
    && data.msg.trim().length > 0
    && data.msg.length <= MAX_MESSAGE_LENGTH;
}

function validReactionPayload(data) {
  return data !== null && typeof data === 'object' && !Array.isArray(data)
    && validRoomCode(data.roomCode)
    && typeof data.reaction === 'string'
    && REACTIONS.includes(data.reaction);
}

const PLAYBACK_ACTIONS = ['play', 'pause', 'seek', 'load'];
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function validPlaybackSource(source) {
  if (source === null || typeof source !== 'object' || Array.isArray(source)) return false;
  if (Object.keys(source).length !== 2 || typeof source.id !== 'string') return false;
  if (source.kind === 'library') return WATCH_LIBRARY.includes(source.id);
  if (source.kind === 'youtube') return YOUTUBE_ID.test(source.id);
  return false;
}

function validPlaybackPayload(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return false;
  if (!validRoomCode(data.roomCode) || !PLAYBACK_ACTIONS.includes(data.action)) return false;
  if (data.action === 'load') return validPlaybackSource(data.source);
  return typeof data.position === 'number' && Number.isFinite(data.position)
    && data.position >= 0 && data.position <= MAX_PLAYBACK_SECONDS;
}

function validTransferPayload(data) {
  return data !== null && typeof data === 'object' && !Array.isArray(data)
    && validRoomCode(data.roomCode)
    && typeof data.alias === 'string' && data.alias.length > 0 && data.alias.length <= 64;
}

function emitError(socket, message) {
  socket.emit('error', { message });
}

function attachSocketHandlers(io, store, {
  reactionBatchIntervalMs = 1000,
  moderate = moderateMessage,
} = {}) {
  const pendingReactionRooms = new Set();
  const flushTimer = setInterval(() => {
    for (const roomCode of [...pendingReactionRooms]) {
      pendingReactionRooms.delete(roomCode);
      void store.flushReactions(roomCode).then((counts) => {
        if (counts === null) {
          pendingReactionRooms.add(roomCode);
        } else if (Object.keys(counts).length > 0) {
          io.to(roomCode).emit('reaction-batch', { roomCode, counts });
        }
      }).catch(() => {
        pendingReactionRooms.add(roomCode);
      });
    }
  }, reactionBatchIntervalMs);
  flushTimer.unref?.();

  function emitAudience(roomCode, participants) {
    io.to(roomCode).emit('total-participants', participants);
    io.to(roomCode).emit('viewer-count', participants.length);
  }

  async function broadcastPlayback(roomCode) {
    io.to(roomCode).emit('playback-state', { roomCode, ...await store.getPlayback(roomCode) });
  }

  io.on('connection', (socket) => {
    let roomOperations = Promise.resolve();
    function enqueueRoomOperation(operation, onError) {
      roomOperations = roomOperations.then(operation).catch(onError);
    }

    async function leaveCurrentRoom() {
      const roomCode = socket.currentRoom;
      if (!roomCode) return;
      const username = socket.username;
      socket.currentRoom = null;
      socket.username = null;
      socket.leave(roomCode);
      const participants = await store.removeParticipant(roomCode, socket.id);
      emitAudience(roomCode, participants);
      if (participants.length > 0) {
        io.to(roomCode).emit('user-left', { username });
        await broadcastPlayback(roomCode);
      }
    }

    socket.on('join-room', (data) => {
      enqueueRoomOperation(async () => {
        try {
          if (!validJoinPayload(data)) return emitError(socket, 'Invalid room code');
          if (!await store.getRoom(data.roomCode)) return emitError(socket, 'Room not found');
          if (socket.currentRoom === data.roomCode) {
            socket.emit('joined-room', { username: socket.username });
            return;
          }

          await leaveCurrentRoom();
          const username = await store.joinRoom(data.roomCode, socket.id);
          if (!username) return emitError(socket, 'Room not found');
          socket.username = username;
          socket.currentRoom = data.roomCode;
          socket.join(data.roomCode);
          socket.emit('joined-room', { username });
          socket.emit('previous-messages', await store.getHistory(data.roomCode));
          socket.emit('moments', { roomCode: data.roomCode, ...await store.getMoments(data.roomCode) });
          emitAudience(data.roomCode, await store.getParticipants(data.roomCode));
          await broadcastPlayback(data.roomCode);
        } catch {
          emitError(socket, 'Unable to join room');
        }
      }, () => emitError(socket, 'Unable to join room'));
    });

    socket.on('message', (data) => {
      void (async () => {
        try {
          if (!validMessagePayload(data)) return emitError(socket, 'Invalid message');
          if (socket.currentRoom !== data.roomCode) return emitError(socket, 'Join this room before sending messages');
          const slot = await store.reserveMessageSlot(data.roomCode, socket.id);
          if (slot.status === 'slow-mode') {
            socket.emit('slow-mode', { retryAfterMs: slot.retryAfterMs });
            return;
          }
          if (slot.status !== 'allowed') return emitError(socket, 'Join this room before sending messages');
          const moderation = await moderate(data.msg.trim(), {
            onBreakerOpen: () => console.error('Toxicity classifier failing; pausing calls for 5s'),
          });
          if (!moderation.allowed) {
            socket.emit('message-rejected', { reason: moderation.reason });
            return;
          }
          const message = await store.saveMessage(data.roomCode, socket.id, moderation.text, Date.now());
          if (!message) return emitError(socket, 'Join this room before sending messages');
          io.to(data.roomCode).emit('message', message);
        } catch {
          emitError(socket, 'Unable to send message');
        }
      })();
    });

    socket.on('reaction', (data) => {
      void (async () => {
        try {
          if (!validReactionPayload(data)) return emitError(socket, 'Invalid reaction');
          if (socket.currentRoom !== data.roomCode) return emitError(socket, 'Join this room before reacting');
          const counted = await store.addReaction(data.roomCode, socket.id, data.reaction);
          if (!counted) return emitError(socket, 'Join this room before reacting');
          pendingReactionRooms.add(data.roomCode);
        } catch {
          emitError(socket, 'Unable to record reaction');
        }
      })();
    });

    socket.on('time-sync', (ack) => {
      if (typeof ack !== 'function') return;
      store.serverTime().then((now) => ack(now), () => ack(null));
    });

    socket.on('playback-control', (data) => {
      void (async () => {
        try {
          if (!validPlaybackPayload(data)) return emitError(socket, 'Invalid playback command');
          if (socket.currentRoom !== data.roomCode) return emitError(socket, 'Join this room before controlling playback');
          const result = await store.setPlayback(data.roomCode, socket.id, data);
          if (result.status === 'ok') {
            io.to(data.roomCode).emit('playback-state', { roomCode: data.roomCode, state: result.state, host: result.host });
          } else if (result.status === 'not-host') {
            emitError(socket, 'Only the host can control playback');
          } else {
            socket.emit('playback-state', { roomCode: data.roomCode, ...await store.getPlayback(data.roomCode) });
          }
        } catch {
          emitError(socket, 'Unable to update playback');
        }
      })();
    });

    socket.on('transfer-host', (data) => {
      void (async () => {
        try {
          if (!validTransferPayload(data)) return emitError(socket, 'Invalid host transfer');
          if (socket.currentRoom !== data.roomCode) return emitError(socket, 'Join this room first');
          if (!await store.transferHost(data.roomCode, socket.id, data.alias)) {
            return emitError(socket, 'Only the host can pass the remote to someone in this room');
          }
          await broadcastPlayback(data.roomCode);
        } catch {
          emitError(socket, 'Unable to pass the remote');
        }
      })();
    });

    socket.on('disconnect', () => {
      enqueueRoomOperation(() => leaveCurrentRoom(), () => {
        // Disconnect cleanup is retried by Redis TTLs if Redis is unavailable.
      });
    });
  });
  return () => clearInterval(flushTimer);
}

function createApp({ io, store, app = express() }) {
  app.use(express.json({ limit: '16kb' }));
  app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
  app.get('/', (req, res) => res.send('Anon chat server is running'));
  app.get('/health', async (req, res) => {
    try {
      await store.serverTime();
      res.json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'redis-unavailable' });
    }
  });
  app.get('/api/rooms/summary', async (req, res) => {
    try {
      res.json(await store.getSummary());
    } catch {
      res.status(503).json({ error: 'Room summary temporarily unavailable' });
    }
  });
  app.get('/api/create-room', async (req, res) => {
    try {
      const code = await store.createRoom();
      res.json({ code });
    } catch {
      res.status(503).json({ error: 'Room service temporarily unavailable' });
    }
  });
  app.locals.stopSocketHandlers = attachSocketHandlers(io, store);
  return app;
}

function bullConnectionFromUrl(redisUrl) {
  const parsed = new URL(redisUrl);
  if (!['redis:', 'rediss:'].includes(parsed.protocol)) throw new Error('REDIS_URL must use redis:// or rediss://');
  const connection = {
    host: parsed.hostname,
    port: Number(parsed.port) || 6379,
    maxRetriesPerRequest: null,
  };
  if (parsed.username) connection.username = decodeURIComponent(parsed.username);
  if (parsed.password) connection.password = decodeURIComponent(parsed.password);
  if (parsed.pathname.length > 1) connection.db = Number(parsed.pathname.slice(1));
  if (parsed.protocol === 'rediss:') connection.tls = {};
  return connection;
}

async function startServer({ redisUrl = process.env.REDIS_URL, port = Number(process.env.PORT) || 3000 } = {}) {
  if (!redisUrl) throw new Error('REDIS_URL is required');
  const bullConnection = bullConnectionFromUrl(redisUrl);
  const redis = createClient({ url: redisUrl });
  const pubClient = redis.duplicate();
  const subClient = redis.duplicate();
  for (const client of [redis, pubClient, subClient]) {
    client.on('error', () => console.error('Redis connection error'));
  }
  await Promise.all([redis.connect(), pubClient.connect(), subClient.connect()]);

  const cleanupQueue = new Queue(QUEUE_NAME, { connection: bullConnection });
  const store = new RedisRoomStore(redis, cleanupQueue);
  const worker = new Worker(QUEUE_NAME, async (job) => {
    if (job.name !== 'remove-empty-room' || !validRoomCode(job.data.roomCode) || typeof job.data.emptyToken !== 'string') return;
    await store.removeIfStillEmpty(job.data.roomCode, job.data.emptyToken);
  }, { connection: bullConnection });
  worker.on('error', () => console.error('Room cleanup worker error'));

  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    cors: { origin: process.env.CLIENT_ORIGIN || '*', methods: ['GET', 'POST'] },
  });
  io.adapter(createAdapter(pubClient, subClient));
  createApp({ io, store, app });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, resolve);
  });
  console.log(`Server listening on port ${port}`);

  async function close() {
    app.locals.stopSocketHandlers?.();
    await new Promise((resolve) => io.close(resolve));
    await Promise.allSettled([worker.close(), cleanupQueue.close()]);
    await Promise.allSettled([redis.quit(), pubClient.quit(), subClient.quit()]);
  }
  return { server, io, redis, pubClient, subClient, cleanupQueue, worker, close };
}

if (require.main === module) {
  startServer().then(({ close }) => {
    const shutdown = () => { void close().then(() => process.exit(0)); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  }).catch(() => {
    console.error('Server startup failed; check REDIS_URL and Redis availability');
    process.exitCode = 1;
  });
}

module.exports = {
  attachSocketHandlers,
  bullConnectionFromUrl,
  createApp,
  startServer,
  validJoinPayload,
  validMessagePayload,
  validPlaybackPayload,
  validReactionPayload,
  validTransferPayload,
};
