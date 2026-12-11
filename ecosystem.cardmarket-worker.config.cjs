/**
 * Cardmarket queue worker (see scripts/cardmarket-worker.ts and docs/cardmarket-fulfillment-flow.md).
 *
 *   sudo -u packattack pm2 start ecosystem.cardmarket-worker.config.cjs && sudo -u packattack pm2 save
 *
 * Secrets (FULFILLMENT_SCRIPT_KEY, optional CARDMARKET_BROWSER_USERNAME / _PASSWORD) are read
 * from the app .env by the worker itself — never put them in this file.
 */
module.exports = {
  apps: [
    {
      name: 'cardmarket-worker',
      script: 'node_modules/tsx/dist/cli.mjs',
      args: 'scripts/cardmarket-worker.ts',
      cwd: '/var/www/packattack/app',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      restart_delay: 10000,
      max_memory_restart: '400M',
      kill_timeout: 15000,
      env: {
        NODE_ENV: 'production',
        // Talk to the app on this machine, not through nginx.
        PULLFORGE_URL: 'http://127.0.0.1:3000',
        CARDMARKET_CDP_URL: 'http://127.0.0.1:9222',
        // The worker runs from source; leave after a deploy so pm2 starts it with the new code.
        CARDMARKET_WORKER_EXIT_ON_NEW_BUILD: 'true',
      },
      error_file: '/var/log/pm2/cardmarket-worker-error.log',
      out_file: '/var/log/pm2/cardmarket-worker-out.log',
      merge_logs: true,
      time: false,
    },
  ],
};
