const path = require('path');

module.exports = {
  apps: [
    {
      name: 'ecm-api',
      script: path.join(__dirname, 'server.js'),
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 4000
      },
      env_development: {
        NODE_ENV: 'development',
        PORT: 4000
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
      error_file: path.join(__dirname, 'logs/error.log'),
      out_file: path.join(__dirname, 'logs/out.log'),
      merge_logs: true
    }
  ]
};
