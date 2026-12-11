import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { loadGameConfig } from './config/yaml-loader.js';
import { openDatabase } from './db/client.js';
import { startWeatherScheduler } from './services/weather-scheduler.js';

async function main() {
  const env = loadEnv();
  const config = loadGameConfig(env.contentDir);
  const db = openDatabase(env.dbPath);

  const app = await buildApp({ db, config, env, logger: true });
  const stopWeatherScheduler = startWeatherScheduler(db, config);

  const shutdown = async () => {
    stopWeatherScheduler();
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: env.port, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error('Failed to start Realchill server:', err);
  process.exit(1);
});
