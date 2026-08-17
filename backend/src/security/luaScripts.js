const redis = require("../config/redis");

/**
 * Atomic Seat Lock Release Lua Script
 * Ensures lock is only released if lockToken matches, preventing accidental unlock of other users' refreshed locks.
 */
const RELEASE_LOCK_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
    return redis.call("del", KEYS[1])
else
    return 0
end
`;

/**
 * Acquire seat lock with TTL
 * @param {string} seatKey e.g. "seat:evt-01:seat-A-01"
 * @param {string} lockToken UUID
 * @param {number} ttlSeconds default 600s (10 min)
 */
async function acquireSeatLock(seatKey, lockToken, ttlSeconds = 600) {
  const result = await redis.set(seatKey, lockToken, "NX", "EX", ttlSeconds);
  return result === "OK";
}

/**
 * Safely release seat lock using Lua script
 * @param {string} seatKey
 * @param {string} lockToken
 */
async function releaseSeatLock(seatKey, lockToken) {
  const result = await redis.eval(RELEASE_LOCK_SCRIPT, 1, seatKey, lockToken);
  return result === 1;
}

module.exports = {
  acquireSeatLock,
  releaseSeatLock,
};
