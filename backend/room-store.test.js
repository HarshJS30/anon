const test = require('node:test');
const assert = require('node:assert/strict');
const { RedisRoomStore, keysForRoom, validRoomCode } = require('./room-store');

test('Redis room state uses namespaced keys and TTL backed delayed cleanup', async () => {
  const writes = new Map();
  const jobs = [];
  const redis = {
    async set(key, value, options) {
      if (options.NX && writes.has(key)) return null;
      writes.set(key, { value, options });
      return 'OK';
    },
    async del(key) { writes.delete(key); },
  };
  const queue = { async add(name, data, options) { jobs.push({ name, data, options }); } };
  const store = new RedisRoomStore(redis, queue);
  const code = await store.createRoom();
  assert.equal(validRoomCode(code), true);
  assert.equal(writes.has(keysForRoom(code).room), true);
  assert.equal(writes.get(keysForRoom(code).room).options.EX, 600);
  assert.equal(jobs[0].name, 'remove-empty-room');
  assert.equal(jobs[0].data.roomCode, code);
  assert.equal(jobs[0].options.delay, 600000);
  assert.match(jobs[0].options.jobId, new RegExp(`^room-${code}-`));
});

test('Redis Lua scripts keep membership authorization, moderation storage, bounded history, and stale-job checks atomic', () => {
  const {
    ADD_REACTION_SCRIPT,
    FLUSH_REACTIONS_SCRIPT,
    JOIN_ROOM_SCRIPT,
    REMOVE_EMPTY_ROOM_SCRIPT,
    REMOVE_PARTICIPANT_SCRIPT,
    ROOM_SUMMARY_SCRIPT,
    RESERVE_MESSAGE_SLOT_SCRIPT,
    SAVE_MESSAGE_SCRIPT,
  } = require('./room-store');
  assert.match(JOIN_ROOM_SCRIPT, /HSET/);
  assert.match(JOIN_ROOM_SCRIPT, /SADD/);
  assert.match(RESERVE_MESSAGE_SLOT_SCRIPT, /HGET/);
  assert.match(RESERVE_MESSAGE_SLOT_SCRIPT, /PTTL/);
  assert.match(RESERVE_MESSAGE_SLOT_SCRIPT, /'NX'/);
  assert.match(SAVE_MESSAGE_SCRIPT, /HGET/);
  assert.match(SAVE_MESSAGE_SCRIPT, /XADD/);
  assert.match(SAVE_MESSAGE_SCRIPT, /MAXLEN/);
  assert.match(ADD_REACTION_SCRIPT, /HINCRBY/);
  assert.match(ADD_REACTION_SCRIPT, /HGET/);
  assert.match(FLUSH_REACTIONS_SCRIPT, /HGETALL/);
  assert.match(FLUSH_REACTIONS_SCRIPT, /DEL/);
  assert.match(REMOVE_EMPTY_ROOM_SCRIPT, /emptyToken/);
  assert.match(REMOVE_EMPTY_ROOM_SCRIPT, /HLEN/);
  assert.match(REMOVE_PARTICIPANT_SCRIPT, /SREM/);
  assert.match(ROOM_SUMMARY_SCRIPT, /HLEN/);
});

test('room store maps message slow-mode results and reaction batches', async () => {
  const replies = [
    [2, 1250],
    [1, 'Alias'],
    '{"text":"hello","username":"Alias","timeStamp":12}',
    1,
    ['🔥', '3'],
    [2, 8],
  ];
  const redis = {
    async eval() { return replies.shift(); },
    async set() { return 'OK'; },
  };
  const store = new RedisRoomStore(redis, {});
  assert.deepEqual(await store.reserveMessageSlot('123456789abc', 'socket'), {
    status: 'slow-mode', retryAfterMs: 1250,
  });
  assert.deepEqual(await store.reserveMessageSlot('123456789abc', 'socket'), { status: 'allowed' });
  assert.deepEqual(await store.saveMessage('123456789abc', 'socket', 'hello', 12), {
    text: 'hello', username: 'Alias', timeStamp: 12,
  });
  assert.equal(await store.addReaction('123456789abc', 'socket', '🔥'), true);
  assert.deepEqual(await store.flushReactions('123456789abc'), { '🔥': 3 });
  assert.deepEqual(await store.getSummary(), { liveRooms: 2, peopleOnline: 8 });
});
