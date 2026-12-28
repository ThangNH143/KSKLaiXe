import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { createMockGkskApp } from '../../tools/mock-gksk-api/src/app.js';
import {
  createApp,
  DEFAULT_TEST_LOGIN_USER,
} from '../../server/src/app.js';
import { createInMemoryRepositories } from '../../server/src/db/inMemoryRepo.js';
import { createGkskClient } from '../../server/src/gksk/client.js';
import { createLogger } from '../../server/src/logger.js';
import { createRbacService } from '../../server/src/services/rbacService.js';
import { createSendService } from '../../server/src/services/sendService.js';
import { DEFAULT_E2E_PORTS, parseValidPort } from './e2ePorts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');
const EVIDENCE_S17_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'S17');
const LOG_FILE_PATH = path.join(EVIDENCE_S17_DIR, 'e2e-server.log');

async function main(): Promise<void> {
  const mockPort =
    parseValidPort(process.env.E2E_MOCK_PORT) ?? DEFAULT_E2E_PORTS.mockPort;
  const serverPort =
    parseValidPort(process.env.E2E_SERVER_PORT) ?? DEFAULT_E2E_PORTS.serverPort;
  const clientPort =
    parseValidPort(process.env.E2E_CLIENT_PORT) ?? DEFAULT_E2E_PORTS.clientPort;

  process.env.CLIENT_PORT = String(clientPort);
  process.env.VITE_API_PROXY_TARGET = `http://127.0.0.1:${serverPort}`;
  process.env.VITE_BASE_PATH = '/';

  fs.mkdirSync(EVIDENCE_S17_DIR, { recursive: true });
  const logFileStream = fs.createWriteStream(LOG_FILE_PATH, {
    flags: 'a',
    encoding: 'utf8',
  });

  const teeStream = new Writable({
    write(chunk, _encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      process.stdout.write(buf);
      logFileStream.write(buf, callback);
    },
  });

  const logger = createLogger({
    level: 'info',
    destination: teeStream,
  });

  const repos = createInMemoryRepositories();
  const rbacService = createRbacService({
    repos,
    envLoginUser: DEFAULT_TEST_LOGIN_USER,
    logger,
  });

  // 1. Khởi chạy Mock GKSK API
  const mockApp = createMockGkskApp({ verifySignature: false });
  mockApp.post('/__e2e/reset', (_req, res) => {
    repos.resetAll();
    rbacService.invalidateAll();
    logger.info(
      { event: 'e2e_reset' },
      'Đã làm sạch InMemoryRepositories và cache RBAC cho lượt chạy E2E',
    );
    res.status(200).json({ ok: true });
  });

  const mockServer = await new Promise<ReturnType<typeof mockApp.listen>>(
    (resolve, reject) => {
      const server = mockApp.listen(mockPort, '127.0.0.1', () => {
        logger.info({ port: mockPort }, 'E2E Mock GKSK API listening');
        resolve(server);
      });
      server.once('error', reject);
    },
  );

  // 2. Khởi tạo GKSKLaiXe Express Server
  const facilityId = '75001';
  const facilityName = 'Benh vien Da khoa Dong Nai';
  const baseUrl = `http://127.0.0.1:${mockPort}`;

  const gkskClient = createGkskClient({
    baseUrl,
    username: facilityId,
    password: 'mock',
    httpTimeoutMs: 5000,
    logger,
  });

  const sendService = createSendService({
    repos,
    gkskClient,
    facilityId,
    senderId: facilityId,
    today: '2026-11-25',
    retryOptions: {
      maxRetries: 3,
      retryDelaysMs: [20, 40, 60],
    },
    logger,
  });

  const app = createApp({
    appEnv: 'test',
    baseUrl,
    facilityId,
    facilityName,
    repos,
    rbacService,
    gkskClient,
    sendService,
    today: '2026-11-25',
    logger,
  });

  const apiServer = await new Promise<ReturnType<typeof app.listen>>(
    (resolve, reject) => {
      const server = app.listen(serverPort, '127.0.0.1', () => {
        logger.info({ port: serverPort }, 'E2E GKSKLaiXe API Server listening');
        resolve(server);
      });
      server.once('error', reject);
    },
  );

  // 3. Khởi chạy Vite Client
  const vite = await createViteServer({
    root: path.join(ROOT_DIR, 'client'),
    configFile: path.join(ROOT_DIR, 'client', 'vite.config.ts'),
    server: {
      host: '127.0.0.1',
      port: clientPort,
      strictPort: true,
    },
  });
  await vite.listen();
  logger.info({ port: clientPort }, 'E2E Vite Client listening');

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    await Promise.allSettled([
      vite.close(),
      new Promise<void>((resolve) => apiServer.close(() => resolve())),
      new Promise<void>((resolve) => mockServer.close(() => resolve())),
    ]);
    await new Promise<void>((resolve) => logFileStream.end(() => resolve()));
    process.exit(0);
  };

  process.once('SIGINT', () => {
    void shutdown();
  });
  process.once('SIGTERM', () => {
    void shutdown();
  });
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
