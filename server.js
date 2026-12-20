require('dotenv').config();
const app = require('./src/app');
const logger = require('./src/utils/logger');

const PORT = Number(process.env.PORT || 4000);

const server = app.listen(PORT, () => {
  logger.info(`ECM API server running on port ${PORT} [${process.env.NODE_ENV || 'development'}]`);
});

function shutdown(signal) {
  logger.info(`Received ${signal}; shutting down HTTP server`);
  server.close((err) => {
    if (err) {
      logger.error('HTTP server shutdown failed', { error: err.message });
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', {
    error: reason instanceof Error ? reason.message : String(reason)
  });
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception', { error: err.message, stack: err.stack });
  shutdown('uncaughtException');
});
