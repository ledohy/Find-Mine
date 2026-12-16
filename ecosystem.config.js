// pm2 실행 설정: pm2 start ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'jbnu-lost-found',
      script: 'src/server.js',
      node_args: '--disable-warning=ExperimentalWarning',
      instances: 1, // SQLite 단일 파일이므로 프로세스 하나로 운영
      autorestart: true,
      max_memory_restart: '300M',
      env: { NODE_ENV: 'production' },
    },
  ],
};
