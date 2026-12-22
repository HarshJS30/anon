const { randomBytes } = require('node:crypto');

const CODE_LENGTH = 12;
const ROOM_TTL_SECONDS = 7 * 24 * 60 * 60;
const EMPTY_ROOM_TTL_SECONDS = 10 * 60;
const HISTORY_LIMIT = 50;
const SLOW_MODE_MS = 3000;
const LIVE_ROOMS_KEY = 'anon:rooms:live';
const MOMENT_BUCKET_SECONDS = 5;
const MAX_PLAYBACK_SECONDS = 6 * 60 * 60;
const PLAYBACK_EVENTS_PER_SECOND = 8;
const WATCH_LIBRARY = ['big-buck-bunny', 'sintel', 'elephants-dream', 'tears-of-steel-hls', 'spring', 'llamigos'];
const REACTIONS = ['❤️', '😂', '👏', '🔥', '👀'];
const userNames = [
  'QuantumPioneer', 'NebulaWhisper', 'StellarVoyager', 'CosmicDreamer', 'LunarEcho',
  'SolarFlare', 'GalacticNomad', 'AstralWanderer', 'CelestialGuardian', 'OrionHunter',
  'PhantomRider', 'MysticTraveler', 'EtherealBeing', 'ShadowWalker', 'CrimsonTide',
  'AzureKnight', 'EmeraldSage', 'GoldenPhoenix', 'SilverWolf', 'CobaltStorm',
  'VioletDawn', 'AmberLight', 'ObsidianBlade', 'PearlDiver', 'RubyHeart',
  'SapphireEye', 'TopazMind', 'JadeTiger', 'OnyxRaven', 'IvoryTower',
  'MidnightRider', 'DuskWhisper', 'DawnBreaker', 'TwilightSeeker', 'EclipseChaser',
  'FrostGiant', 'FlameSpirit', 'ThunderLord', 'OceanDepth', 'MountainPeak',
  'ForestGuardian', 'DesertWind', 'RiverFlow', 'SkyDancer', 'EarthShaker',
  'TimeTraveler', 'SpaceExplorer', 'DimensionHopper', 'RealityBender', 'DreamWeaver',
];

// Redis TIME gives every Node instance the same clock for playback math.
const LUA_NOW_MS = `
local function now_ms()
  local t = redis.call('TIME')
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end
local function has_source(state)
  return state ~= nil and state.source ~= nil and state.source ~= cjson.null
end
local function live_position(state, now)
  if state.paused then return state.position end
  return state.position + (now - state.updatedAt) / 1000
end
`;

const JOIN_ROOM_SCRIPT = `${LUA_NOW_MS}
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local room = cjson.decode(raw)
local alias = redis.call('GET', KEYS[7])
if not alias then
  local sequence = redis.call('INCR', KEYS[3])
  local names = cjson.decode(ARGV[2])
  local index = ((sequence - 1) % #names) + 1
  alias = names[index]
  if sequence > #names then alias = alias .. sequence end
end
redis.call('SET', KEYS[7], alias, 'EX', ARGV[3])
redis.call('HSET', KEYS[2], ARGV[1], alias)
room.everJoined = true
room.emptyToken = cjson.null
redis.call('SET', KEYS[1], cjson.encode(room), 'EX', ARGV[3])
redis.call('EXPIRE', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[3], ARGV[3])
redis.call('EXPIRE', KEYS[4], ARGV[3])
redis.call('SADD', KEYS[5], ARGV[4])
redis.call('EXPIRE', KEYS[5], ARGV[3])
local host = redis.call('HGET', KEYS[6], 'host')
local away = redis.call('HGET', KEYS[6], 'away')
local waiting = away and now_ms() <= tonumber(redis.call('HGET', KEYS[6], 'awayUntil') or '0')
if waiting and away == alias then
  -- The host dropped and came back within the grace period: give the remote back.
  redis.call('HSET', KEYS[6], 'host', ARGV[1])
  redis.call('HDEL', KEYS[6], 'away', 'awayUntil')
elseif (not host or redis.call('HEXISTS', KEYS[2], host) == 0) and not waiting then
  redis.call('HSET', KEYS[6], 'host', ARGV[1])
  redis.call('HDEL', KEYS[6], 'away', 'awayUntil')
end
redis.call('EXPIRE', KEYS[6], ARGV[3])
return alias
`;

const RESERVE_MESSAGE_SLOT_SCRIPT = `
local alias = redis.call('HGET', KEYS[1], ARGV[1])
if not alias then return {0, false} end
local allowed = redis.call('SET', KEYS[2], '1', 'PX', ARGV[2], 'NX')
if not allowed then return {2, redis.call('PTTL', KEYS[2])} end
return {1, alias}
`;

const SAVE_MESSAGE_SCRIPT = `
local alias = redis.call('HGET', KEYS[1], ARGV[1])
if not alias then return false end
local item = cjson.encode({ text = ARGV[2], username = alias, timeStamp = tonumber(ARGV[3]) })
redis.call('XADD', KEYS[2], 'MAXLEN', '=', ARGV[4], '*', 'message', item)
redis.call('EXPIRE', KEYS[2], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[5])
redis.call('EXPIRE', KEYS[4], ARGV[5])
redis.call('EXPIRE', KEYS[5], ARGV[5])
redis.call('EXPIRE', KEYS[6], ARGV[5])
return item
`;

const ADD_REACTION_SCRIPT = `${LUA_NOW_MS}
if not redis.call('HGET', KEYS[1], ARGV[1]) then return 0 end
redis.call('HINCRBY', KEYS[2], ARGV[2], 1)
local raw = redis.call('HGET', KEYS[6], 'state')
if raw then
  local state = cjson.decode(raw)
  if has_source(state) then
    local position = live_position(state, now_ms())
    if position >= 0 and position <= tonumber(ARGV[5]) then
      redis.call('HINCRBY', KEYS[6], 'm:' .. math.floor(position / tonumber(ARGV[4])), 1)
    end
  end
end
redis.call('EXPIRE', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[3], ARGV[3])
redis.call('EXPIRE', KEYS[4], ARGV[3])
redis.call('EXPIRE', KEYS[5], ARGV[3])
redis.call('EXPIRE', KEYS[6], ARGV[3])
return 1
`;

const FLUSH_REACTIONS_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return false end
local counts = redis.call('HGETALL', KEYS[2])
redis.call('DEL', KEYS[2], KEYS[1])
return counts
`;

const REMOVE_PARTICIPANT_SCRIPT = `${LUA_NOW_MS}
local leaving = redis.call('HGET', KEYS[2], ARGV[1])
redis.call('HDEL', KEYS[2], ARGV[1])
local grace = tonumber(ARGV[5] or '0')
if leaving and grace > 0 and redis.call('HGET', KEYS[7], 'host') == ARGV[1] then
  redis.call('HSET', KEYS[7], 'away', leaving, 'awayUntil', now_ms() + grace)
elseif redis.call('HGET', KEYS[7], 'host') == ARGV[1] then
  local remaining = redis.call('HKEYS', KEYS[2])
  if #remaining > 0 then
    redis.call('HSET', KEYS[7], 'host', remaining[1])
  else
    redis.call('HDEL', KEYS[7], 'host')
  end
  local raw = redis.call('HGET', KEYS[7], 'state')
  if raw then
    local state = cjson.decode(raw)
    if has_source(state) and not state.paused then
      local now = now_ms()
      state.position = live_position(state, now)
      state.paused = true
      state.updatedAt = now
      state.rev = state.rev + 1
      redis.call('HSET', KEYS[7], 'state', cjson.encode(state))
    end
  end
end
local users = redis.call('HVALS', KEYS[2])
if #users == 0 then
  redis.call('SREM', KEYS[6], ARGV[4])
  local raw = redis.call('GET', KEYS[1])
  if raw then
    local room = cjson.decode(raw)
    room.emptyToken = ARGV[2]
    redis.call('SET', KEYS[1], cjson.encode(room), 'EX', ARGV[3])
    redis.call('EXPIRE', KEYS[2], ARGV[3])
    redis.call('EXPIRE', KEYS[3], ARGV[3])
    redis.call('EXPIRE', KEYS[4], ARGV[3])
    redis.call('EXPIRE', KEYS[5], ARGV[3])
    redis.call('EXPIRE', KEYS[7], ARGV[3])
  end
end
return users
`;

const SETTLE_HOST_SCRIPT = `${LUA_NOW_MS}
local away = redis.call('HGET', KEYS[1], 'away')
if not away then return 0 end
local now = now_ms()
if now <= tonumber(redis.call('HGET', KEYS[1], 'awayUntil') or '0') then return 0 end
redis.call('HDEL', KEYS[1], 'away', 'awayUntil')
local host = redis.call('HGET', KEYS[1], 'host')
if host and redis.call('HEXISTS', KEYS[2], host) == 1 then return 0 end
local remaining = redis.call('HKEYS', KEYS[2])
if #remaining > 0 then
  redis.call('HSET', KEYS[1], 'host', remaining[1])
else
  redis.call('HDEL', KEYS[1], 'host')
end
local raw = redis.call('HGET', KEYS[1], 'state')
if raw then
  local state = cjson.decode(raw)
  if has_source(state) and not state.paused then
    state.position = live_position(state, now)
    state.paused = true
    state.updatedAt = now
    state.rev = state.rev + 1
    redis.call('HSET', KEYS[1], 'state', cjson.encode(state))
  end
end
return 1
`;

const REMOVE_EMPTY_ROOM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local room = cjson.decode(raw)
if room.emptyToken ~= ARGV[1] then return 0 end
if redis.call('HLEN', KEYS[2]) > 0 then return 0 end
redis.call('SREM', KEYS[7], ARGV[2])
return redis.call('DEL', KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6], KEYS[8])
`;

// Only the current host may change playback. Every change is stamped with
// Redis TIME so viewers on any instance can extrapolate the live position.
const SET_PLAYBACK_SCRIPT = `${LUA_NOW_MS}
if redis.call('HGET', KEYS[1], 'host') ~= ARGV[1] then return {0} end
local used = redis.call('INCR', KEYS[3])
if used == 1 then redis.call('PEXPIRE', KEYS[3], 1000) end
if used > tonumber(ARGV[6]) then return {2} end
local raw = redis.call('HGET', KEYS[1], 'state')
local state
if raw then
  state = cjson.decode(raw)
else
  state = { source = cjson.null, paused = true, position = 0, rev = 0 }
end
local action = ARGV[2]
if action == 'load' then
  state.source = cjson.decode(ARGV[4])
  state.position = 0
  state.paused = true
  for _, field in ipairs(redis.call('HKEYS', KEYS[1])) do
    if string.sub(field, 1, 2) == 'm:' then redis.call('HDEL', KEYS[1], field) end
  end
else
  if not has_source(state) then return {3} end
  state.position = tonumber(ARGV[3])
  if action == 'play' then state.paused = false end
  if action == 'pause' then state.paused = true end
end
state.updatedAt = now_ms()
state.rev = state.rev + 1
local encoded = cjson.encode(state)
redis.call('HSET', KEYS[1], 'state', encoded)
redis.call('EXPIRE', KEYS[1], ARGV[5])
return {1, encoded, redis.call('HGET', KEYS[2], ARGV[1]) or ''}
`;

const TRANSFER_HOST_SCRIPT = `
if redis.call('HGET', KEYS[1], 'host') ~= ARGV[1] then return 0 end
local entries = redis.call('HGETALL', KEYS[2])
for index = 1, #entries, 2 do
  if entries[index + 1] == ARGV[2] and entries[index] ~= ARGV[1] then
    redis.call('HSET', KEYS[1], 'host', entries[index])
    return 1
  end
end
return 0
`;

const GET_PLAYBACK_SCRIPT = `
local host = redis.call('HGET', KEYS[1], 'host')
local alias = ''
if host then alias = redis.call('HGET', KEYS[2], host) or '' end
if alias == '' then alias = redis.call('HGET', KEYS[1], 'away') or '' end
return {redis.call('HGET', KEYS[1], 'state') or '', alias}
`;

const ROOM_SUMMARY_SCRIPT = `
local codes = redis.call('SMEMBERS', KEYS[1])
local room_count = 0
local people_count = 0
for _, code in ipairs(codes) do
  local room_key = ARGV[1] .. code
  if redis.call('EXISTS', room_key) == 0 then
    redis.call('SREM', KEYS[1], code)
  else
    local people = redis.call('HLEN', room_key .. ':participants')
    if people == 0 then
      redis.call('SREM', KEYS[1], code)
    else
      room_count = room_count + 1
      people_count = people_count + people
    end
  end
end
redis.call('EXPIRE', KEYS[1], 604800)
return {room_count, people_count}
`;

function validRoomCode(value) {
  return typeof value === 'string' && /^[a-f0-9]{12}$/i.test(value);
}

function keysForRoom(code) {
  const root = `anon:room:${code}`;
  return {
    room: root,
    participants: `${root}:participants`,
    aliasSequence: `${root}:alias-sequence`,
    messages: `${root}:messages`,
    reactions: `${root}:reactions`,
    watch: `${root}:watch`,
    session: (token) => `${root}:session:${token}`,
  };
}

function validSessionToken(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}

function makeEmptyToken() {
  return `${Date.now()}-${randomBytes(8).toString('hex')}`;
}

class RedisRoomStore {
  constructor(redis, cleanupQueue) {
    this.redis = redis;
    this.cleanupQueue = cleanupQueue;
  }

  async createRoom() {
    for (let attempts = 0; attempts < 5; attempts += 1) {
      const code = randomBytes(CODE_LENGTH / 2).toString('hex');
      const keys = keysForRoom(code);
      const emptyToken = makeEmptyToken();
      const room = { createdAt: Date.now(), everJoined: false, emptyToken };
      const created = await this.redis.set(keys.room, JSON.stringify(room), { NX: true, EX: EMPTY_ROOM_TTL_SECONDS });
      if (created !== 'OK') continue;
      // Without a queue (serverless), the EX above still removes an unjoined room.
      if (!this.cleanupQueue) return code;
      try {
        await this.cleanupQueue.add('remove-empty-room', { roomCode: code, emptyToken }, {
          delay: EMPTY_ROOM_TTL_SECONDS * 1000,
          jobId: `room-${code}-${emptyToken}`,
          removeOnComplete: true,
          removeOnFail: 100,
        });
      } catch (error) {
        await this.redis.del(keys.room);
        throw error;
      }
      return code;
    }
    throw new Error('Could not allocate a unique room code');
  }

  async getRoom(code) {
    const raw = await this.redis.get(keysForRoom(code).room);
    return raw ? JSON.parse(raw) : null;
  }

  // A session token lets a reconnecting socket keep its alias (and the remote).
  async joinRoom(code, socketId, sessionToken) {
    const keys = keysForRoom(code);
    const token = validSessionToken(sessionToken) ? sessionToken : randomBytes(16).toString('hex');
    const alias = await this.redis.eval(JOIN_ROOM_SCRIPT, {
      keys: [keys.room, keys.participants, keys.aliasSequence, keys.messages, LIVE_ROOMS_KEY, keys.watch, keys.session(token)],
      arguments: [socketId, JSON.stringify(userNames), String(ROOM_TTL_SECONDS), code],
    });
    return alias ? { alias, sessionToken: token } : null;
  }

  // Hands the remote on once a disconnected host's grace period has passed.
  async settleHost(code) {
    const keys = keysForRoom(code);
    return Number(await this.redis.eval(SETTLE_HOST_SCRIPT, { keys: [keys.watch, keys.participants] })) === 1;
  }

  async getParticipants(code) {
    return Object.values(await this.redis.hGetAll(keysForRoom(code).participants));
  }

  async getSummary() {
    const summary = await this.redis.eval(ROOM_SUMMARY_SCRIPT, {
      keys: [LIVE_ROOMS_KEY],
      arguments: ['anon:room:'],
    });
    return { liveRooms: Number(summary[0]), peopleOnline: Number(summary[1]) };
  }

  async getHistory(code) {
    const entries = await this.redis.xRange(keysForRoom(code).messages, '-', '+');
    return entries.map((entry) => JSON.parse(entry.message.message));
  }

  async reserveMessageSlot(code, socketId) {
    const keys = keysForRoom(code);
    const reply = await this.redis.eval(RESERVE_MESSAGE_SLOT_SCRIPT, {
      keys: [keys.participants, `${keys.room}:slow-mode:${socketId}`],
      arguments: [socketId, String(SLOW_MODE_MS)],
    });
    const status = Number(reply?.[0]);
    if (status === 1) return { status: 'allowed' };
    if (status === 2) return { status: 'slow-mode', retryAfterMs: Number(reply[1]) };
    return { status: 'not-member' };
  }

  async saveMessage(code, socketId, text, timeStamp) {
    const keys = keysForRoom(code);
    const item = await this.redis.eval(SAVE_MESSAGE_SCRIPT, {
      keys: [keys.participants, keys.messages, keys.room, keys.aliasSequence, LIVE_ROOMS_KEY, keys.watch],
      arguments: [socketId, text, String(timeStamp), String(HISTORY_LIMIT), String(ROOM_TTL_SECONDS)],
    });
    return item ? JSON.parse(item) : null;
  }

  async addReaction(code, socketId, reaction) {
    const keys = keysForRoom(code);
    return Number(await this.redis.eval(ADD_REACTION_SCRIPT, {
      keys: [keys.participants, keys.reactions, keys.room, keys.aliasSequence, LIVE_ROOMS_KEY, keys.watch],
      arguments: [socketId, reaction, String(ROOM_TTL_SECONDS), String(MOMENT_BUCKET_SECONDS), String(MAX_PLAYBACK_SECONDS)],
    })) === 1;
  }

  async flushReactions(code) {
    const keys = keysForRoom(code);
    const lockKey = `${keys.room}:reaction-flush-lock`;
    const token = randomBytes(12).toString('hex');
    if (await this.redis.set(lockKey, token, { NX: true, PX: 900 }) !== 'OK') return null;
    const flatCounts = await this.redis.eval(FLUSH_REACTIONS_SCRIPT, {
      keys: [lockKey, `${keys.room}:reactions`],
      arguments: [token],
    });
    if (flatCounts === null || flatCounts === false) return null;
    const counts = {};
    for (let index = 0; index < (flatCounts || []).length; index += 2) {
      counts[flatCounts[index]] = Number(flatCounts[index + 1]);
    }
    return counts;
  }

  async serverTime() {
    const [seconds, micros] = await this.redis.sendCommand(['TIME']);
    return Number(seconds) * 1000 + Math.floor(Number(micros) / 1000);
  }

  async setPlayback(code, socketId, { action, position = 0, source = null }) {
    const keys = keysForRoom(code);
    const reply = await this.redis.eval(SET_PLAYBACK_SCRIPT, {
      keys: [keys.watch, keys.participants, `${keys.room}:playback-rate:${socketId}`],
      arguments: [
        socketId, action, String(position), JSON.stringify(source),
        String(ROOM_TTL_SECONDS), String(PLAYBACK_EVENTS_PER_SECOND),
      ],
    });
    const status = Number(reply?.[0]);
    if (status === 1) return { status: 'ok', state: JSON.parse(reply[1]), host: reply[2] || null };
    if (status === 2) return { status: 'rate-limited' };
    if (status === 3) return { status: 'no-source' };
    return { status: 'not-host' };
  }

  async transferHost(code, socketId, alias) {
    const keys = keysForRoom(code);
    return Number(await this.redis.eval(TRANSFER_HOST_SCRIPT, {
      keys: [keys.watch, keys.participants],
      arguments: [socketId, alias],
    })) === 1;
  }

  async getPlayback(code) {
    const keys = keysForRoom(code);
    const [state, host] = await this.redis.eval(GET_PLAYBACK_SCRIPT, {
      keys: [keys.watch, keys.participants],
      arguments: [],
    });
    return { state: state ? JSON.parse(state) : null, host: host || null };
  }

  async getMoments(code) {
    const fields = await this.redis.hGetAll(keysForRoom(code).watch);
    const counts = {};
    for (const [field, value] of Object.entries(fields)) {
      if (field.startsWith('m:')) counts[field.slice(2)] = Number(value);
    }
    return { bucketSeconds: MOMENT_BUCKET_SECONDS, counts };
  }

  async removeParticipant(code, socketId, { graceMs = 0 } = {}) {
    const keys = keysForRoom(code);
    const emptyToken = makeEmptyToken();
    const users = await this.redis.eval(REMOVE_PARTICIPANT_SCRIPT, {
      keys: [keys.room, keys.participants, keys.messages, keys.aliasSequence, keys.reactions, LIVE_ROOMS_KEY, keys.watch],
      arguments: [socketId, emptyToken, String(EMPTY_ROOM_TTL_SECONDS), code, String(Math.max(0, Math.floor(graceMs)))],
    });
    if (!users) return [];
    if (users.length === 0 && this.cleanupQueue) {
      await this.cleanupQueue.add('remove-empty-room', { roomCode: code, emptyToken }, {
        delay: EMPTY_ROOM_TTL_SECONDS * 1000,
        jobId: `room-${code}-${emptyToken}`,
        removeOnComplete: true,
        removeOnFail: 100,
      });
    }
    return users;
  }

  async removeIfStillEmpty(code, emptyToken) {
    const keys = keysForRoom(code);
    return this.redis.eval(REMOVE_EMPTY_ROOM_SCRIPT, {
      keys: [keys.room, keys.participants, keys.messages, keys.aliasSequence, keys.reactions, `${keys.room}:reaction-flush-lock`, LIVE_ROOMS_KEY, keys.watch],
      arguments: [emptyToken, code],
    });
  }
}

module.exports = {
  SETTLE_HOST_SCRIPT,
  ADD_REACTION_SCRIPT,
  GET_PLAYBACK_SCRIPT,
  MAX_PLAYBACK_SECONDS,
  SET_PLAYBACK_SCRIPT,
  TRANSFER_HOST_SCRIPT,
  WATCH_LIBRARY,
  FLUSH_REACTIONS_SCRIPT,
  JOIN_ROOM_SCRIPT,
  REACTIONS,
  RESERVE_MESSAGE_SLOT_SCRIPT,
  REMOVE_EMPTY_ROOM_SCRIPT,
  REMOVE_PARTICIPANT_SCRIPT,
  ROOM_SUMMARY_SCRIPT,
  SAVE_MESSAGE_SCRIPT,
  RedisRoomStore,
  keysForRoom,
  validRoomCode,
};
