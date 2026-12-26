const IORedis = require('ioredis');

function createRedisConnection() {
  const options = {
    maxRetriesPerRequest: null,
    enableReadyCheck: true
  };

  if (process.env.REDIS_PASSWORD) {
    options.password = process.env.REDIS_PASSWORD;
  }

  if (process.env.REDIS_URL) {
    return new IORedis(process.env.REDIS_URL, options);
  }

  return new IORedis({
    ...options,
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT || 6379)
  });
}

module.exports = { createRedisConnection };
