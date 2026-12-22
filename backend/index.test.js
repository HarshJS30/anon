const test = require('node:test');
const assert = require('node:assert/strict');
const { attachSocketHandlers, bullConnectionFromUrl, validJoinPayload, validMessagePayload, validReactionPayload } = require('./index');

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
        trigger(event, payload) { return handlers.get(event)(payload); },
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
  return {
    rooms,
    cleanupJobs,
    async getRoom(code) { return rooms.get(code) || null; },
    async joinRoom(code, id) {
      const room = rooms.get(code);
      if (!room) return null;
      const alias = `Alias${++aliasSequence}`;
      room.participants.set(id, alias);
      return alias;
    },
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
