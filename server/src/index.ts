import fs from 'node:fs';
import { ping } from '@gksk/shared';
import { createApp } from './app.js';
import { ConfigError, loadConfigFromEnvFile } from './config.js';
import { createCsltClient } from './cslt/csltClient.js';
import { createCsltSessionStore } from './cslt/csltSessionStore.js';
import {
  createMssqlPool,
  createRepositories,
  runMigrations,
} from './db/connection.js';
import type { DbRepositories } from './db/types.js';
import { createLogger } from './logger.js';
import {
  createRbacService,
  ensureBootstrapRbac,
} from './services/rbacService.js';

async function start(): Promise<void> {
  let config;
  try {
    config = loadConfigFromEnvFile();
  } catch (err) {
    if (err instanceof ConfigError) {
      process.stderr.write(`${err.message}\n`);
    } else {
      process.stderr.write(
        `Lỗi khởi động cấu hình: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
    process.exit(1);
  }

  const logger = createLogger({ level: config.logLevel });

  let repos: DbRepositories;
  if (process.env.GKSK_USE_IN_MEMORY_DB === '1') {
    repos = createRepositories();
    await repos.users.upsertByUsername({
      username: config.auth.loginUser,
      passwordHash: config.auth.loginPasswordHash,
      fullName: 'Quản trị viên CSYT',
      isActive: true,
    });
    // BẮT BUỘC gọi ensureBootstrapRbac SAU bước seed user .env vào dbo.gksk_users
    await ensureBootstrapRbac({
      repos,
      envLoginUser: config.auth.loginUser,
      logger,
    });
    logger.info(
      { dbKind: repos.kind },
      'Đang sử dụng InMemoryRepositories (GKSK_USE_IN_MEMORY_DB=1)',
    );
  } else {
    try {
      const pool = await createMssqlPool(config.db);
      const appliedMigrations = await runMigrations(pool);
      repos = createRepositories(pool);
      const recoveredCount = await repos.certificates.recoverOnStartup();
      const csltRecovered = await repos.csltCases.recoverCsltOnStartup();

      // Tự động seed tài khoản cấu hình trong .env vào bảng dbo.gksk_users nếu chưa tồn tại
      const existingEnvUser = await repos.users.findByUsername(
        config.auth.loginUser,
      );
      let seededDefaultUser = false;
      if (!existingEnvUser) {
        await repos.users.upsertByUsername({
          username: config.auth.loginUser,
          passwordHash: config.auth.loginPasswordHash,
          fullName: 'Quản trị viên CSYT',
          isActive: true,
        });
        seededDefaultUser = true;
      }

      // BẮT BUỘC gọi ensureBootstrapRbac SAU bước seed user .env vào dbo.gksk_users
      const rbacBootstrap = await ensureBootstrapRbac({
        repos,
        envLoginUser: config.auth.loginUser,
        logger,
      });

      logger.info(
        {
          dbKind: repos.kind,
          dbHost: config.db.host,
          dbPort: config.db.port,
          dbName: config.db.name,
          appliedMigrations,
          recoveredStuckSendingCount: recoveredCount,
          recoveredCsltSendingCount: csltRecovered.totalRecovered,
          recoveredCsltRestoredPreviousCount: csltRecovered.restoredPreviousCount,
          recoveredCsltMarkedFailedCount: csltRecovered.markedFailedCount,
          seededDefaultUser,
          rbacOneTimeBootstrapped: rbacBootstrap.oneTimeBootstrapExecuted,
          defaultLoginUser: config.auth.loginUser,
        },
        'Đã kết nối MSSQL và khởi tạo an toàn 12 bảng gksk_*',
      );
    } catch (err) {
      logger.error(
        {
          dbHost: config.db.host,
          dbPort: config.db.port,
          dbName: config.db.name,
          errorMessage: err instanceof Error ? err.message : String(err),
        },
        'Không thể kết nối hoặc chạy migration trên MSSQL Server',
      );
      process.exit(1);
    }
  }

  let privateKeyPem: string | undefined;
  if (config.gksk.privateKeyPath) {
    try {
      privateKeyPem = fs.readFileSync(config.gksk.privateKeyPath, 'utf8');
    } catch (err) {
      logger.error(
        {
          errorMessage: err instanceof Error ? err.message : String(err),
        },
        'Không thể đọc file khóa riêng RSA (GKSK_PRIVATE_KEY_PATH)',
      );
      process.exit(1);
    }
  }

  const csltClient = createCsltClient({
    baseUrl: config.cslt.baseUrl,
    ...(config.cslt.basicAuthToken
      ? { basicAuthToken: config.cslt.basicAuthToken }
      : {}),
    ...(config.cslt.basicAuthRefresh
      ? { basicAuthRefresh: config.cslt.basicAuthRefresh }
      : {}),
    timeoutMs: config.cslt.timeoutMs,
    batchSize: config.cslt.batchSize,
    catalogTtlMs: config.cslt.catalogTtlMs,
    logger,
  });

  const csltSessionStore = createCsltSessionStore({
    client: csltClient,
    refreshBufferSec: config.cslt.tokenRefreshBufferSec,
    idleTtlMs: config.cslt.sessionIdleTtlMs,
    logger,
  });

  const rbacService = createRbacService({
    repos,
    envLoginUser: config.auth.loginUser,
    logger,
  });

  const app = createApp({
    config,
    repos,
    rbacService,
    csltClient,
    csltSessionStore,
    ...(privateKeyPem !== undefined ? { privateKeyPem } : {}),
    logger,
  });

  const server = app.listen(config.port, '127.0.0.1', () => {
    logger.info(
      {
        port: config.port,
        appEnv: config.appEnv,
        csltEnv: config.cslt.env,
        facilityId: config.gksk.facilityId,
        dbKind: repos.kind,
        shared: ping(),
      },
      'GKSKLaiXe server listening',
    );
  });

  // Gắn shutdown hook SIGINT / SIGTERM: thu hồi toàn bộ phiên CSLT trên RAM trước khi thoát tiến trình
  let shuttingDown = false;
  const handleShutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'Đang dừng máy chủ và thu hồi các phiên CSLT trên RAM...');
    const forceExitTimer = setTimeout(() => {
      process.exit(0);
    }, 5000);
    forceExitTimer.unref?.();

    try {
      const revokedCount = await csltSessionStore.clearAllWithRevoke('process_shutdown');
      logger.info({ signal, revokedCount }, 'Đã thu hồi các phiên CSLT khi tắt máy chủ');
    } catch {
      // best-effort
    } finally {
      csltSessionStore.dispose();
    }

    server.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
  };

  process.once('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
}

void start();
