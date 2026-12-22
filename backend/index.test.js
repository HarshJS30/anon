const test = require('node:test');
const assert = require('node:assert/strict');
const {
  attachSocketHandlers, bullConnectionFromUrl, validJoinPayload, validMessagePayload,
  validPlaybackPayload, validReactionPayload, validTransferPayload,
} = require('./index');

function fakeIo() {
  const broadcasts = [];
  return {
    broadcasts,
    on(event, listener) { if (event === 'connection') this.connection = listener; },
    to(room) { return { emit: (event, payload) => broadcasts.push({ room, event, payload }) }; },
    connect(id) {
      const handlers = new Map();
      const outgoing = [];
      const socket = {
        id, handlers, outgoing, joined: new Set(),
        on(event, listener) { handlers.set(event, listener); },
        emit(event, payload) { outgoing.push({ event, payload }); },
        join(room) { this.joined.add(room); },
        leave(room) { this.joined.delete(room); },
        trigger(event, ...args) { return handlers.get(event)(...args); },
      };
      this.connection(socket);
      return socket;
    },
  };
}

function fakeStore() {
  const rooms = new Map([
    ['123456789abc', { participants: new Map(), messages: [] }],
    ['abcdef123456', { participants: new Map(), messages: [] }],
  ]);
  let aliasSequence = 0;
  const cleanupJobs = [];
  const lastSent = new Set();
  const reactions = new Map();
  const watch = new Map();
  const watchFor = (code) => {
    if (!watch.has(code)) watch.set(code, { host: null, state: null });
    return watch.get(code);
  };
  return {
    rooms,
    cleanupJobs,
    watch,
    async serverTime() { return 1_000_000; },
    async getMoments() { return { bucketSeconds: 5, counts: {} }; },
    async getPlayback(code) {
      const room = rooms.get(code);
      const { host, state } = watchFor(code);
      return { state, host: room?.participants.get(host) || null };
    },
    async setPlayback(code, id, { action, position, source }) {
      const entry = watchFor(code);
      if (entry.host !== id) return { status: 'not-host' };
      const state = entry.state || { source: null, paused: true, position: 0, rev: 0 };
      if (action === 'load') Object.assign(state, { source, paused: true, position: 0 });
      else Object.assign(state, { position, paused: action === 'pause' ? true : action === 'play' ? false : state.paused });
      entry.state = { ...state, updatedAt: 1_000_000, rev: state.rev + 1 };
      return { status: 'ok', state: entry.state, host: rooms.get(code).participants.get(id) };
    },
    async transferHost(code, id, alias) {
      const entry = watchFor(code);
      if (entry.host !== id) return false;
      const target = [...rooms.get(code).participants].find(([, name]) => name === alias);
      if (!target) return false;
      entry.host = target[0];
      return true;
    },
    async getRoom(code) { return rooms.get(code) || null; },
    async joinRoom(code, id) {
      const room = rooms.get(code);
      if (!room) return null;
      const alias = `Alias${++aliasSequence}`;
      room.participants.set(id, alias);
      const entry = watchFor(code);
      if (!entry.host || !room.participants.has(entry.host)) entry.host = id;
      return { alias, sessionToken: `token-${alias}` };
    },
    async settleHost() { return false; },
    async getParticipants(code) { return [...rooms.get(code).participants.values()]; },
    async getHistory(code) { return rooms.get(code).messages; },
    async reserveMessageSlot(code, id) {
      if (!rooms.get(code)?.participants.has(id)) return { status: 'not-member' };
      if (lastSent.has(id)) return { status: 'slow-mode', retryAfterMs: 3000 };
      lastSent.add(id);
      return { status: 'allowed' };
    },
    async saveMessage(code, id, text, timeStamp) {
      const username = rooms.get(code)?.participants.get(id);
      if (!username) return null;
      const message = { text, username, timeStamp };
      rooms.get(code).messages.push(message);
      return message;
    },
    async addReaction(code, id, reaction) {
      if (!rooms.get(code)?.participants.has(id)) return false;
      const counts = reactions.get(code) || {};
      counts[reaction] = (counts[reaction] || 0) + 1;
      reactions.set(code, counts);
      return true;
    },
    async flushReactions(code) {
      const counts = reactions.get(code) || {};
      reactions.delete(code);
      return counts;
    },
    async removeParticipant(code, id) {
      const room = rooms.get(code);
      if (!room) return [];
      room.participants.delete(id);
      const entry = watchFor(code);
      if (entry.host === id) {
        entry.host = room.participants.keys().next().value || null;
        if (entry.state) entry.state = { ...entry.state, paused: true };
      }
      const participants = [...room.participants.values()];
      if (participants.length === 0) cleanupJobs.push({ roomCode: code, delayed: true });
      return participants;
    },
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('payload validators reject malformed values and oversized messages', () => {
  assert.equal(validJoinPayload({ roomCode: '123456789abc', name: 'forged' }), true);
  assert.equal(validJoinPayload({ roomCode: 123456789012 }), false);
  assert.equal(validJoinPayload(null), false);
  assert.equal(validMessagePayload({ roomCode: '123456789abc', msg: 'hello' }), true);
  assert.equal(validMessagePayload({ roomCode: '123456789abc', msg: '  ' }), false);
  assert.equal(validMessagePayload({ roomCode: '123456789abc', msg: 'x'.repeat(2001) }), false);
  assert.equal(validReactionPayload({ roomCode: '123456789abc', reaction: '🔥' }), true);
  assert.equal(validReactionPayload({ roomCode: '123456789abc', reaction: 'arbitrary' }), false);
});

test('socket handlers authorize Redis membership and use server-assigned aliases', async () => {
  const io = fakeIo();
  const store = fakeStore();
  attachSocketHandlers(io, store, { moderate: async (text) => ({ allowed: true, text }) });
  const outsider = io.connect('outside');
  outsider.trigger('message', { roomCode: '123456789abc', msg: 'should not broadcast' });
  await flush();
  assert.equal(store.rooms.get('123456789abc').messages.length, 0);
  assert.equal(outsider.outgoing.at(-1).event, 'error');

  const member = io.connect('member');
  member.trigger('join-room', { roomCode: '123456789abc', name: 'forged-name' });
  await flush();
  const alias = member.outgoing.find((item) => item.event === 'joined-room').payload.username;
  assert.notEqual(alias, 'forged-name');
  member.trigger('message', { roomCode: '123456789abc', msg: 'hello' });
  await flush();
  assert.equal(store.rooms.get('123456789abc').messages[0].username, alias);
  assert.equal(io.broadcasts.some((item) => item.event === 'message' && item.payload.text === 'hello'), true);
  member.trigger('message', { roomCode: '123456789abc', msg: 'too soon' });
  await flush();
  assert.equal(member.outgoing.some((item) => item.event === 'slow-mode'), true);
  assert.equal(store.rooms.get('123456789abc').messages.length, 1);
  assert.equal(io.broadcasts.find((item) => item.event === 'viewer-count').payload, 1);

  member.trigger('disconnect');
  await flush();
  assert.deepEqual(store.cleanupJobs, [{ roomCode: '123456789abc', delayed: true }]);
});

test('malformed socket packets do not escape handlers', async () => {
  const io = fakeIo();
  attachSocketHandlers(io, fakeStore());
  const socket = io.connect('bad-packet');
  assert.doesNotThrow(() => socket.trigger('join-room', null));
  assert.doesNotThrow(() => socket.trigger('message', { roomCode: [], msg: {} }));
  await flush();
  assert.equal(socket.outgoing.filter((item) => item.event === 'error').length, 2);
});

test('rapid room changes are serialized and leave only one Redis membership', async () => {
  const io = fakeIo();
  const store = fakeStore();
  attachSocketHandlers(io, store);
  const socket = io.connect('switching-user');
  socket.trigger('join-room', { roomCode: '123456789abc' });
  socket.trigger('join-room', { roomCode: 'abcdef123456' });
  await flush();
  assert.equal(store.rooms.get('123456789abc').participants.size, 0);
  assert.equal(store.rooms.get('abcdef123456').participants.size, 1);
  assert.equal(socket.joined.has('123456789abc'), false);
  assert.equal(socket.joined.has('abcdef123456'), true);
});

test('BullMQ accepts only environment supplied Redis URLs and maps TLS settings', () => {
  assert.throws(() => bullConnectionFromUrl(undefined));
  assert.deepEqual(bullConnectionFromUrl('rediss://anon:secret@redis.example:6380/2'), {
    host: 'redis.example', port: 6380, maxRetriesPerRequest: null,
    username: 'anon', password: 'secret', db: 2, tls: {},
  });
});

test('reactions are server-counted and broadcast in a single batch', async () => {
  const io = fakeIo();
  const store = fakeStore();
  const stop = attachSocketHandlers(io, store, { reactionBatchIntervalMs: 10 });
  const socket = io.connect('reactor');
  socket.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  for (let count = 0; count < 4; count += 1) {
    socket.trigger('reaction', { roomCode: '123456789abc', reaction: '🔥' });
  }
  await new Promise((resolve) => setTimeout(resolve, 40));
  const batches = io.broadcasts.filter((item) => item.event === 'reaction-batch');
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].payload.counts, { '🔥': 4 });
  stop();
});

test('moderation rejection never stores or broadcasts the message', async () => {
  const io = fakeIo();
  const store = fakeStore();
  const stop = attachSocketHandlers(io, store, {
    moderate: async () => ({ allowed: false, text: '[REDACTED]', reason: 'toxicity' }),
  });
  const socket = io.connect('blocked-user');
  socket.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  socket.trigger('message', { roomCode: '123456789abc', msg: 'content that is blocked' });
  await flush();
  assert.equal(store.rooms.get('123456789abc').messages.length, 0);
  assert.equal(io.broadcasts.some((item) => item.event === 'message'), false);
  assert.equal(socket.outgoing.some((item) => item.event === 'message-rejected'), true);
  stop();
});

test('playback validators accept only allowlisted sources and bounded positions', () => {
  const roomCode = '123456789abc';
  assert.equal(validPlaybackPayload({ roomCode, action: 'load', source: { kind: 'library', id: 'sintel' } }), true);
  assert.equal(validPlaybackPayload({ roomCode, action: 'load', source: { kind: 'youtube', id: 'dQw4w9WgXcQ' } }), true);
  assert.equal(validPlaybackPayload({ roomCode, action: 'load', source: { kind: 'youtube', id: 'https://evil.example' } }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'load', source: { kind: 'url', id: 'https://x.test/a.mp4' } }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'load', source: { kind: 'library', id: 'sintel', url: 'x' } }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'play', position: 12.5 }), true);
  assert.equal(validPlaybackPayload({ roomCode, action: 'seek', position: -1 }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'seek', position: Number.NaN }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'seek', position: 99_999 }), false);
  assert.equal(validPlaybackPayload({ roomCode, action: 'rewind', position: 1 }), false);
  assert.equal(validTransferPayload({ roomCode, alias: 'Alias2' }), true);
  assert.equal(validTransferPayload({ roomCode, alias: '' }), false);
});

test('first joiner hosts the watch party and only the host can control playback', async () => {
  const io = fakeIo();
  const store = fakeStore();
  const stop = attachSocketHandlers(io, store);
  const host = io.connect('host');
  host.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  const guest = io.connect('guest');
  guest.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  const latest = () => io.broadcasts.filter((item) => item.event === 'playback-state').at(-1).payload;
  assert.equal(latest().host, 'Alias1');
  assert.equal(guest.outgoing.some((item) => item.event === 'moments'), true);

  guest.trigger('playback-control', { roomCode: '123456789abc', action: 'load', source: { kind: 'library', id: 'sintel' } });
  await flush();
  assert.equal(guest.outgoing.at(-1).payload.message, 'Only the host can control playback');

  host.trigger('playback-control', { roomCode: '123456789abc', action: 'load', source: { kind: 'library', id: 'sintel' } });
  await flush();
  host.trigger('playback-control', { roomCode: '123456789abc', action: 'play', position: 42 });
  await flush();
  assert.deepEqual(latest().state.source, { kind: 'library', id: 'sintel' });
  assert.equal(latest().state.paused, false);
  assert.equal(latest().state.position, 42);
  stop();
});

test('host can pass the remote, and the remote moves on when the host leaves', async () => {
  const io = fakeIo();
  const store = fakeStore();
  const stop = attachSocketHandlers(io, store, { reconnectGraceMs: 0 });
  const first = io.connect('first');
  first.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  const second = io.connect('second');
  second.trigger('join-room', { roomCode: '123456789abc' });
  await flush();
  const latest = () => io.broadcasts.filter((item) => item.event === 'playback-state').at(-1).payload;

  second.trigger('transfer-host', { roomCode: '123456789abc', alias: 'Alias2' });
  await flush();
  assert.equal(second.outgoing.at(-1).event, 'error');

  first.trigger('transfer-host', { roomCode: '123456789abc', alias: 'Alias2' });
  await flush();
  assert.equal(latest().host, 'Alias2');

  second.trigger('disconnect');
  await flush();
  assert.equal(latest().host, 'Alias1');
  stop();
});

test('time-sync acknowledges with the shared server clock', async () => {
  const io = fakeIo();
  const stop = attachSocketHandlers(io, fakeStore());
  const socket = io.connect('clock');
  const now = await new Promise((resolve) => socket.trigger('time-sync', resolve));
  assert.equal(now, 1_000_000);
  assert.doesNotThrow(() => socket.trigger('time-sync', 'not-a-function'));
  stop();
});
