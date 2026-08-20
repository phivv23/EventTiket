const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if count == 1 or ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {count, ttl}
`;

class RedisRateLimitStore {
  constructor({ redis, prefix = "rate-limit:" }) {
    this.redis = redis;
    this.prefix = prefix;
    this.windowMs = 60000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async increment(key) {
    const [totalHits, ttl] = await this.redis.eval(INCREMENT_SCRIPT, 1, `${this.prefix}${key}`, this.windowMs);
    return { totalHits: Number(totalHits), resetTime: new Date(Date.now() + Number(ttl)) };
  }

  async decrement(key) {
    await this.redis.decr(`${this.prefix}${key}`);
  }

  async resetKey(key) {
    await this.redis.del(`${this.prefix}${key}`);
  }
}

module.exports = { RedisRateLimitStore, INCREMENT_SCRIPT };
