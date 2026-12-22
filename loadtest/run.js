#!/usr/bin/env node
// Load generator for Anon. Simulates rooms of anonymous users who chat,
// react, and follow a host-controlled watch party, and measures end-to-end
// latency (send -> broadcast received by every room member) in one process,
// so no clock skew enters the numbers.
//
//   node run.js --url http://localhost:8080 --rooms 50 --users 20 --duration 60
const { execFile } = require('node:child_process');
const { parseArgs } = require('node:util');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { io } = require('socket.io-client');

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8080' },
    rooms: { type: 'string', default: '10' },
    users: { type: 'string', default: '20' },
    duration: { type: 'string', default: '60' },
    ramp: { type: 'string', default: '20' },
    'message-interval': { type: 'string', default: '4500' },
    'reaction-interval': { type: 'string', default: '8000' },
    'seek-interval': { type: 'string', default: '5000' },
    label: { type: 'string', default: '' },
    json: { type: 'boolean', default: false },
  },
});

const URL = args.url;
const ROOMS = Number(args.rooms);
const USERS = Number(args.users);
const DURATION_MS = Number(args.duration) * 1000;
const RAMP_MS = Number(args.ramp) * 1000;
const MESSAGE_INTERVAL = Number(args['message-interval']);
const REACTION_INTERVAL = Number(args['reaction-interval']);
const SEEK_INTERVAL = Number(args['seek-interval']);
const REACTIONS = ['❤️', '😂', '👏', '🔥', '👀'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (ms) => ms * (0.75 + Math.random() * 0.5);

// Message tokens are letters only, so PII masking never rewrites them.
function token(n) {
  let out = '';
  do { out = String.fromCharCode(97 + (n % 26)) + out; n = Math.floor(n / 26); } while (n > 0);
  return out;
}

const stats = {
  connected: 0,
  connectFailures: 0,
  unexpectedDisconnects: 0,
  serverErrors: 0,
  slowMode: 0,
  rejected: 0,
  messagesSent: 0,
  expectedDeliveries: 0,
  deliveries: 0,
  messageLatency: [],
  playbackSent: 0,
  playbackLatency: [],
  reactionsSent: 0,
  reactionBatches: 0,
  connectLatency: [],
};

const pendingMessages = new Map(); // token -> sentAt
const pendingPlayback = new Map(); // `${room}:${position}` -> sentAt
let measuring = false;
let messageCounter = 0;

function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function summarize(samples) {
  const sorted = Float64Array.from(samples).sort();
  const round = (v) => (v === null ? null : Math.round(v * 10) / 10);
  return {
    count: sorted.length,
    p50: round(percentile(sorted, 50)),
    p95: round(percentile(sorted, 95)),
    p99: round(percentile(sorted, 99)),
    max: round(sorted.length ? sorted[sorted.length - 1] : null),
  };
}

function connect(roomCode) {
  return new Promise((resolve) => {
    const startedAt = performance.now();
    const socket = io(URL, { transports: ['websocket'], reconnection: false, forceNew: true, timeout: 10000 });
    const user = { socket, roomCode, alias: null, joined: false, closing: false };
    const fail = () => {
      stats.connectFailures += 1;
      socket.close();
      resolve(null);
    };
    const timer = setTimeout(fail, 15000);
    socket.once('connect_error', () => { clearTimeout(timer); fail(); });
    socket.once('joined-room', ({ username }) => {
      clearTimeout(timer);
      user.alias = username;
      user.joined = true;
      stats.connected += 1;
      stats.connectLatency.push(performance.now() - startedAt);
      resolve(user);
    });
    socket.on('connect', () => socket.emit('join-room', { roomCode }));
    socket.on('disconnect', () => { if (!user.closing) stats.unexpectedDisconnects += 1; });
    socket.on('error', () => { stats.serverErrors += 1; });
    socket.on('slow-mode', () => { stats.slowMode += 1; });
    socket.on('message-rejected', () => { stats.rejected += 1; });
    socket.on('message', (message) => {
      const sentAt = pendingMessages.get(message.text);
      if (sentAt === undefined) return;
      stats.deliveries += 1;
      if (measuring) stats.messageLatency.push(performance.now() - sentAt);
    });
    socket.on('playback-state', ({ state }) => {
      if (!state || state.paused) return;
      const sentAt = pendingPlayback.get(`${roomCode}:${state.position}`);
      if (sentAt !== undefined && measuring) stats.playbackLatency.push(performance.now() - sentAt);
    });
    socket.on('reaction-batch', () => { stats.reactionBatches += 1; });
  });
}

// Async on purpose: a blocking call would freeze this event loop and
// inflate every latency sample taken during the snapshot.
function dockerStats() {
  return new Promise((resolve) => {
    execFile('docker', ['stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'], { encoding: 'utf8', timeout: 15000 }, (error, out) => {
      resolve(error ? [] : parseStats(out));
    });
  });
}

function parseStats(out) {
  try {
    return out.trim().split('\n')
      .filter((line) => /backend|redis|lb|toxicity/.test(line))
      .map((line) => {
        const [name, cpu, mem] = line.split('\t');
        return { name: name.replace(/^loadtest-/, '').replace(/-1$/, ''), cpu, mem: mem.split(' / ')[0] };
      });
  } catch {
    return [];
  }
}

async function main() {
  const totalUsers = ROOMS * USERS;
  if (!args.json) console.log(`Load test: ${ROOMS} rooms x ${USERS} users = ${totalUsers} sockets -> ${URL}`);

  const roomCodes = [];
  for (let index = 0; index < ROOMS; index += 1) {
    const response = await fetch(`${URL}/api/create-room`);
    if (!response.ok) throw new Error(`create-room failed: ${response.status}`);
    roomCodes.push((await response.json()).code);
  }

  // Ramp: host first in every room (first joiner gets the remote), then the rest.
  const rooms = roomCodes.map((code) => ({ code, users: [], host: null }));
  const delay = RAMP_MS / totalUsers;
  const connecting = [];
  for (let slot = 0; slot < USERS; slot += 1) {
    for (const room of rooms) {
      const pending = connect(room.code).then((user) => {
        if (user) room.users.push(user);
        return user;
      });
      if (slot === 0) room.host = await pending;
      else connecting.push(pending);
      await sleep(delay);
    }
  }
  await Promise.all(connecting);
  if (!args.json) console.log(`Connected ${stats.connected}/${totalUsers} (failures ${stats.connectFailures})`);

  for (const room of rooms) {
    room.host?.socket.emit('playback-control', { roomCode: room.code, action: 'load', source: { kind: 'library', id: 'sintel' } });
  }
  await sleep(500);
  for (const room of rooms) {
    room.host?.socket.emit('playback-control', { roomCode: room.code, action: 'play', position: 0 });
  }
  await sleep(1000);

  const timers = [];
  const every = (ms, fn) => {
    const schedule = () => timers.push(setTimeout(() => { fn(); schedule(); }, jitter(ms)));
    timers.push(setTimeout(schedule, Math.random() * ms));
  };

  measuring = true;
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  loopDelay.enable();
  const measureStart = performance.now();
  for (const room of rooms) {
    for (const user of room.users) {
      every(MESSAGE_INTERVAL, () => {
        if (!user.socket.connected) return;
        const text = `lt ${token(messageCounter += 1)}`;
        pendingMessages.set(text, performance.now());
        stats.messagesSent += 1;
        stats.expectedDeliveries += room.users.filter((member) => member.socket.connected).length;
        user.socket.emit('message', { roomCode: room.code, msg: text });
      });
      every(REACTION_INTERVAL, () => {
        if (!user.socket.connected) return;
        stats.reactionsSent += 1;
        user.socket.emit('reaction', { roomCode: room.code, reaction: REACTIONS[Math.floor(Math.random() * REACTIONS.length)] });
      });
    }
    let position = 0;
    every(SEEK_INTERVAL, () => {
      if (!room.host?.socket.connected) return;
      position += 1 + Math.random();
      const value = Math.round(position * 1000) / 1000;
      pendingPlayback.set(`${room.code}:${value}`, performance.now());
      stats.playbackSent += 1;
      room.host.socket.emit('playback-control', { roomCode: room.code, action: 'play', position: value });
    });
  }

  await sleep(DURATION_MS / 2);
  const resourcesPromise = dockerStats();
  await sleep(DURATION_MS / 2);
  const resources = await resourcesPromise;
  measuring = false;
  loopDelay.disable();
  const elapsedSeconds = (performance.now() - measureStart) / 1000;
  timers.forEach(clearTimeout);
  await sleep(3000); // drain in-flight broadcasts

  for (const room of rooms) {
    for (const user of room.users) {
      user.closing = true;
      user.socket.close();
    }
  }

  const result = {
    label: args.label,
    sockets: totalUsers,
    rooms: ROOMS,
    usersPerRoom: USERS,
    connected: stats.connected,
    connectFailures: stats.connectFailures,
    unexpectedDisconnects: stats.unexpectedDisconnects,
    serverErrors: stats.serverErrors,
    slowModeHits: stats.slowMode,
    rejected: stats.rejected,
    messagesPerSecond: Math.round(stats.messagesSent / elapsedSeconds),
    deliveriesPerSecond: Math.round(stats.deliveries / elapsedSeconds),
    deliveryRatio: stats.expectedDeliveries ? Number((stats.deliveries / stats.expectedDeliveries).toFixed(4)) : null,
    messageLatencyMs: summarize(stats.messageLatency),
    playbackLatencyMs: summarize(stats.playbackLatency),
    connectLatencyMs: summarize(stats.connectLatency),
    reactionsPerSecond: Math.round(stats.reactionsSent / elapsedSeconds),
    // If the generator's own event loop lags, latencies are partly ours, not the server's.
    generatorLoopLagMs: { p50: Math.round(loopDelay.percentile(50) / 1e6), p99: Math.round(loopDelay.percentile(99) / 1e6) },
    resources,
  };
  console.log(args.json ? JSON.stringify(result) : JSON.stringify(result, null, 2));
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
