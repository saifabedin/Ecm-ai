const fs = require('fs');
const path = require('path');

const logsDir = path.join(__dirname, 'logs');
fs.mkdirSync(logsDir, { recursive: true });

const common = {
  cwd: __dirname,
  instances: 1,
  exec_mode: 'fork',
  autorestart: true,
  watch: false,
  log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
  merge_logs: true
};

module.exports = {
  apps: [
    {
      ...common,
      name: 'ecm-api',
      script: path.join(__dirname, 'server.js'),
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 4000
      },
      env_development: {
        NODE_ENV: 'development',
        PORT: 4000
      },
      error_file: path.join(logsDir, 'api-error.log'),
      out_file: path.join(logsDir, 'api-out.log')
    },
    {
      ...common,
      name: 'ecm-worker',
      script: path.join(__dirname, 'backend/queues/worker.cjs'),
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production'
      },
      error_file: path.join(logsDir, 'worker-error.log'),
      out_file: path.join(logsDir, 'worker-out.log')
    }
  ]
};
