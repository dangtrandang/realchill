import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

export interface EnvConfig {
  port: number;
  dbPath: string;
  contentDir: string;
  displayTz: string;
  ownerPassword: string;
  cookieSecure: boolean;
  bootstrapDeviceToken: string;
}

export function loadEnv(): EnvConfig {
  const port = Number(process.env.PORT ?? '3000');
  const dbPath = process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.join(repoRoot, 'data', 'game.db');
  const contentDir = process.env.CONTENT_DIR
    ? path.resolve(process.env.CONTENT_DIR)
    : path.join(repoRoot, 'content', 'world');
  const displayTz = process.env.DISPLAY_TZ ?? 'Asia/Ho_Chi_Minh';
  const ownerPassword = process.env.OWNER_PASSWORD ?? 'realchill-dev-password';
  const cookieSecure = (process.env.COOKIE_SECURE ?? 'false').toLowerCase() === 'true';
  const bootstrapDeviceToken = (process.env.BOOTSTRAP_DEVICE_TOKEN ?? '').trim();

  if (!Number.isFinite(port) || port <= 0) {
    throw new Error(`Invalid PORT: ${process.env.PORT}`);
  }
  if (!ownerPassword) {
    throw new Error('OWNER_PASSWORD must not be empty');
  }

  return {
    port,
    dbPath,
    contentDir,
    displayTz,
    ownerPassword,
    cookieSecure,
    bootstrapDeviceToken,
  };
}
