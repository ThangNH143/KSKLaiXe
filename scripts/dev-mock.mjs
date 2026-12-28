import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

/** Khóa Basic Auth GIẢ chỉ dùng nội bộ khi chạy mock (`dev:mock`) — khớp mặc định `tools/mock-gksk-api`. */
export const DEV_MOCK_CSLT_BASIC_AUTH_TOKEN = `Basic ${Buffer.from(
  'MOCK_CSLT_TOKEN_CLIENT:mock-token-secret',
  'utf8',
).toString('base64')}`;

/** Khóa Basic Auth GIẢ cho API 2/3 khi chạy mock (`dev:mock`) — khác khóa API 1. */
export const DEV_MOCK_CSLT_BASIC_AUTH_REFRESH = `Basic ${Buffer.from(
  'MOCK_CSLT_REFRESH_CLIENT:mock-refresh-secret',
  'utf8',
).toString('base64')}`;

export const DEV_MOCK_HIS_API_KEY = 'mock-his-api-key-test-only';

/**
 * Tạo tập biến môi trường cô lập tuyệt đối cho `npm run dev:mock` (`Q26`).
 * Dù `.env` đang trỏ tới HIS/CSLT/MSSQL thật, `dotenv.config()` sẽ không ghi đè các biến đã đặt sẵn ở đây.
 * Chỉ cho phép ghi đè `CSLT_ENV=production` (vẫn trỏ loopback mock `127.0.0.1:4010`) để chụp banner S6.
 */
export function buildDevMockEnv(baseEnv = process.env) {
  const portRaw = (baseEnv.MOCK_PORT ?? '4010').trim();
  const mockPort = /^\d+$/.test(portRaw) ? portRaw : '4010';
  const serverPortRaw = (baseEnv.PORT ?? '3001').trim();
  const serverPort = /^\d+$/.test(serverPortRaw) ? serverPortRaw : '3001';
  const clientPortRaw = (baseEnv.CLIENT_PORT ?? '5173').trim();
  const clientPort = /^\d+$/.test(clientPortRaw) ? clientPortRaw : '5173';
  const mockUrl = `http://127.0.0.1:${mockPort}`;
  const csltEnv =
    (baseEnv.CSLT_ENV ?? '').trim().toLowerCase() === 'production'
      ? 'production'
      : 'demo';

  return {
    ...baseEnv,
    // Cưỡng bức chạy test + InMemory DB (tuyệt đối không chạm MSSQL thật)
    APP_ENV: 'test',
    GKSK_USE_IN_MEMORY_DB: '1',
    MOCK_PORT: mockPort,
    PORT: serverPort,
    CLIENT_PORT: clientPort,
    VITE_API_PROXY_TARGET: `http://127.0.0.1:${serverPort}`,

    // Cưỡng bức 3 cổng HTTP (GKSK / HIS / CSLT) về loopback mock
    GKSK_BASE_URL: mockUrl,
    HIS_API_SERVER_URL: mockUrl,
    API_SERVER_URL: mockUrl,
    HIS_API_KEY: DEV_MOCK_HIS_API_KEY,
    CSHARP_API_KEY: DEV_MOCK_HIS_API_KEY,
    MOCK_HIS_API_KEY: DEV_MOCK_HIS_API_KEY,

    CSLT_ENV: csltEnv,
    CSLT_BASE_URL: mockUrl,
    CSLT_BASIC_AUTH_TOKEN: DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
    CSLT_BASIC_AUTH_REFRESH: DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,
    MOCK_CSLT_BASIC_AUTH_TOKEN: DEV_MOCK_CSLT_BASIC_AUTH_TOKEN,
    MOCK_CSLT_BASIC_AUTH_REFRESH: DEV_MOCK_CSLT_BASIC_AUTH_REFRESH,

    // Chặn nạp khóa riêng RSA thật hoặc thông số DB thật từ .env
    GKSK_PRIVATE_KEY_PATH: '',
    DB_HOST: '127.0.0.1',
    DB_PORT: '1433',
    DB_USER: 'mock_unused',
    DB_PASSWORD: 'mock_unused_password',
    DB_NAME: 'mock_in_memory',
    DB_ENCRYPT: 'false',
    DB_TRUST_SERVER_CERT: 'true',

    // Thông tin CSYT giả khớp tài khoản mặc định của mock-gksk-api
    GKSK_USERNAME: '75001',
    GKSK_PASSWORD: 'mock',
    GKSK_FACILITY_ID: '75001',
    GKSK_FACILITY_NAME: 'CSYT Mau (Mock)',
    GKSK_SENDER_ID: '75001',

    // Giá trị dự phòng để chạy được trên máy mới chưa có .env
    // (Nếu .env có APP_LOGIN_PASSWORD_HASH, server config vẫn ưu tiên hash đó.)
    APP_LOGIN_USER: baseEnv.APP_LOGIN_USER || 'admin',
    APP_LOGIN_PASSWORD: baseEnv.APP_LOGIN_PASSWORD || 'mock1234',
    SESSION_SECRET:
      baseEnv.SESSION_SECRET || 'gksk-dev-mock-session-secret-only-32chars',
  };
}

function prefixStream(stream, label, target) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`[${label}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function startDevMockStack() {
  const env = buildDevMockEnv(process.env);
  const tsxCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const viteCli = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');

  process.stdout.write(
    `[dev:mock] Isolated env active: APP_ENV=${env.APP_ENV}, CSLT_ENV=${env.CSLT_ENV}, GKSK_USE_IN_MEMORY_DB=${env.GKSK_USE_IN_MEMORY_DB}, mockUrl=${env.CSLT_BASE_URL}\n`,
  );

  const specs = [
    {
      label: 'mock',
      cwd: path.join(ROOT_DIR, 'tools', 'mock-gksk-api'),
      args: [tsxCli, 'watch', 'src/index.ts'],
    },
    {
      label: 'server',
      cwd: path.join(ROOT_DIR, 'server'),
      args: [tsxCli, 'watch', 'src/index.ts'],
    },
    {
      label: 'client',
      cwd: path.join(ROOT_DIR, 'client'),
      args: [viteCli, '--host', '127.0.0.1', '--port', env.CLIENT_PORT, '--strictPort'],
    },
  ];

  const children = [];
  let shuttingDown = false;

  const shutdown = (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const child of children) {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGTERM');
      }
    }
    setTimeout(() => process.exit(exitCode), 300).unref();
  };

  for (const spec of specs) {
    const child = spawn(process.execPath, spec.args, {
      cwd: spec.cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    prefixStream(child.stdout, spec.label, process.stdout);
    prefixStream(child.stderr, spec.label, process.stderr);
    child.on('exit', (code) => {
      if (!shuttingDown) {
        process.stderr.write(
          `[dev:mock] Process "${spec.label}" exited unexpectedly (code=${code ?? 'null'}). Stopping stack.\n`,
        );
        shutdown(code ?? 1);
      }
    });
    children.push(child);
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  startDevMockStack();
}
