const { randomBytes } = require('node:crypto');

const CODE_LENGTH = 12;
const ROOM_TTL_SECONDS = 7 * 24 * 60 * 60;
const EMPTY_ROOM_TTL_SECONDS = 10 * 60;
const HISTORY_LIMIT = 50;
const SLOW_MODE_MS = 3000;
const LIVE_ROOMS_KEY = 'anon:rooms:live';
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

const JOIN_ROOM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local room = cjson.decode(raw)
local sequence = redis.call('INCR', KEYS[3])
local names = cjson.decode(ARGV[2])
local index = ((sequence - 1) % #names) + 1
local alias = names[index]
if sequence > #names then alias = alias .. sequence end
redis.call('HSET', KEYS[2], ARGV[1], alias)
room.everJoined = true
room.emptyToken = cjson.null
redis.call('SET', KEYS[1], cjson.encode(room), 'EX', ARGV[3])
redis.call('EXPIRE', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[3], ARGV[3])
redis.call('EXPIRE', KEYS[4], ARGV[3])
redis.call('SADD', KEYS[5], ARGV[4])
redis.call('EXPIRE', KEYS[5], ARGV[3])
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
return item
`;

const ADD_REACTION_SCRIPT = `
if not redis.call('HGET', KEYS[1], ARGV[1]) then return 0 end
redis.call('HINCRBY', KEYS[2], ARGV[2], 1)
redis.call('EXPIRE', KEYS[2], ARGV[3])
redis.call('EXPIRE', KEYS[3], ARGV[3])
redis.call('EXPIRE', KEYS[4], ARGV[3])
redis.call('EXPIRE', KEYS[5], ARGV[3])
return 1
`;

const FLUSH_REACTIONS_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return false end
local counts = redis.call('HGETALL', KEYS[2])
redis.call('DEL', KEYS[2], KEYS[1])
return counts
`;

const REMOVE_PARTICIPANT_SCRIPT = `
redis.call('HDEL', KEYS[2], ARGV[1])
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
  end
end
return users
`;

const REMOVE_EMPTY_ROOM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local room = cjson.decode(raw)
if room.emptyToken ~= ARGV[1] then return 0 end
if redis.call('HLEN', KEYS[2]) > 0 then return 0 end
redis.call('SREM', KEYS[7], ARGV[2])
return redis.call('DEL', KEYS[1], KEYS[2], KEYS[3], KEYS[4], KEYS[5], KEYS[6])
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
  };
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

  async joinRoom(code, socketId) {
    const keys = keysForRoom(code);
    const alias = await this.redis.eval(JOIN_ROOM_SCRIPT, {
      keys: [keys.room, keys.participants, keys.aliasSequence, keys.messages, LIVE_ROOMS_KEY],
      arguments: [socketId, JSON.stringify(userNames), String(ROOM_TTL_SECONDS), code],
    });
    return alias || null;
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
      keys: [keys.participants, keys.messages, keys.room, keys.aliasSequence, LIVE_ROOMS_KEY],
      arguments: [socketId, text, String(timeStamp), String(HISTORY_LIMIT), String(ROOM_TTL_SECONDS)],
    });
    return item ? JSON.parse(item) : null;
  }

  async addReaction(code, socketId, reaction) {
    const keys = keysForRoom(code);
    return Number(await this.redis.eval(ADD_REACTION_SCRIPT, {
      keys: [keys.participants, keys.reactions, keys.room, keys.aliasSequence, LIVE_ROOMS_KEY],
      arguments: [socketId, reaction, String(ROOM_TTL_SECONDS)],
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

  async removeParticipant(code, socketId) {
    const keys = keysForRoom(code);
    const emptyToken = makeEmptyToken();
    const users = await this.redis.eval(REMOVE_PARTICIPANT_SCRIPT, {
      keys: [keys.room, keys.participants, keys.messages, keys.aliasSequence, keys.reactions, LIVE_ROOMS_KEY],
      arguments: [socketId, emptyToken, String(EMPTY_ROOM_TTL_SECONDS), code],
    });
    if (!users) return [];
    if (users.length === 0) {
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
      keys: [keys.room, keys.participants, keys.messages, keys.aliasSequence, keys.reactions, `${keys.room}:reaction-flush-lock`, LIVE_ROOMS_KEY],
      arguments: [emptyToken, code],
    });
  }
}

module.exports = {
  ADD_REACTION_SCRIPT,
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
