import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import {
  CSLT_DEFAULT_BASE_URLS,
  getPublicConfig,
  type AppConfig,
  type AppEnv,
  type CsltEnv,
  type PublicConfig,
} from './config.js';
import { createCsltClient, type CsltClient } from './cslt/csltClient.js';
import {
  createCsltSessionStore,
  type CsltSessionStore,
} from './cslt/csltSessionStore.js';
import { createHisClient, type HisClient } from './cslt/hisClient.js';
import { createRepositories } from './db/connection.js';
import type { DbRepositories } from './db/types.js';
import { createGkskClient, type GkskClient } from './gksk/client.js';
import { logger as defaultLogger } from './logger.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import {
  createLoginRateLimiter,
  type LoginRateLimiter,
} from './middleware/rateLimit.js';
import {
  createCsrfMiddleware,
  createRequireAnyPermissionMiddleware,
  createRequireAuthMiddleware,
  createRequirePermissionMiddleware,
  createSessionStore,
  type RequireAnyPermissionFn,
  type RequirePermissionFn,
  type SessionStore,
} from './middleware/requireAuth.js';
import { createAuthRouter, createConfigRouter } from './routes/auth.js';
import { createCertificatesRouter } from './routes/certificates.js';
import { createCsltRouter } from './routes/cslt.js';
import { healthRouter } from './routes/health.js';
import { createImportRouter } from './routes/import.js';
import { createRolesRouter } from './routes/roles.js';
import { createSendRouter } from './routes/send.js';
import { createSystemRouter } from './routes/system.js';
import { createUsersRouter } from './routes/users.js';
import {
  createCertificateService,
  type CertificateService,
} from './services/certificateService.js';
import {
  createCsltPortalService,
  type CsltPortalService,
} from './services/csltPortalService.js';
import {
  createCsltSyncService,
  type CsltSyncService,
} from './services/csltSyncService.js';
import {
  createImportService,
  type ImportService,
} from './services/importService.js';
import { createJobService, type JobService } from './services/jobService.js';
import {
  createRbacService,
  type RbacService,
} from './services/rbacService.js';
import { createSendService, type SendService } from './services/sendService.js';

export const DEFAULT_TEST_LOGIN_USER = 'admin';
export const DEFAULT_TEST_LOGIN_PASSWORD = 'gksk-test-password';
export const DEFAULT_TEST_SESSION_SECRET =
  'gksk-test-session-secret-do-not-use-in-production-32chars';

let cachedTestPasswordHash: string | null = null;
function getDefaultTestPasswordHash(): string {
  if (!cachedTestPasswordHash) {
    cachedTestPasswordHash = bcrypt.hashSync(DEFAULT_TEST_LOGIN_PASSWORD, 4);
  }
  return cachedTestPasswordHash;
}

export interface AuthAppOptions {
  loginUser: string;
  loginPasswordHash: string;
  sessionSecret: string;
  allowInsecureCookie?: boolean;
}

export interface CreateAppOptions {
  config?: AppConfig;
  appEnv?: AppEnv;
  baseUrl?: string;
  auth?: Partial<AuthAppOptions>;
  sessionStore?: SessionStore;
  rateLimiter?: LoginRateLimiter;
  repos?: DbRepositories;
  rbacService?: RbacService;
  rbacCacheTtlMs?: number;
  bcryptRounds?: number;
  gkskClient?: GkskClient;
  certificateService?: CertificateService;
  importService?: ImportService;
  sendService?: SendService;
  jobService?: JobService;
  csltEnv?: CsltEnv;
  hisClient?: HisClient;
  csltClient?: CsltClient;
  csltSessionStore?: CsltSessionStore;
  csltSyncService?: CsltSyncService;
  csltPortalService?: CsltPortalService;
  csltTemplatesDir?: string;
  envFilePath?: string;
  installCsltShutdownHooks?: boolean;
  facilityId?: string;
  facilityName?: string;
  senderId?: string;
  privateKeyPem?: string;
  today?: string | Date;
  now?: () => number;
  logger?: Logger;
  /** Bật phục vụ giao diện tĩnh `client/dist` (mặc định tự bật khi `NODE_ENV=production`). */
  serveClientDist?: boolean;
  /** Đường dẫn tùy chỉnh tới thư mục `client/dist` (mặc định tự dò tương đối theo monorepo). */
  clientDistDir?: string;
  /** Tiền tố Subpath tùy chọn khi chạy dưới thư mục con của IIS (vd: `"/KSKLaiXe"`). */
  basePath?: string;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Chuẩn hóa tiền tố subpath (ví dụ `"KSKLaiXe/"` -> `"/KSKLaiXe"`, `"/"` hoặc `""` -> `""`).
 */
export function normalizeSubpathPrefix(rawPath?: string): string {
  const trimmed = (rawPath ?? '').trim();
  if (!trimmed || trimmed === '/') {
    return '';
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, '');
}

export function resolveClientDistDir(customDir?: string): string | null {
  const candidates = [
    ...(customDir ? [path.resolve(customDir)] : []),
    path.resolve(__dirname, '..', '..', '..', 'client', 'dist'),
    path.resolve(__dirname, '..', '..', 'client', 'dist'),
    path.resolve(process.cwd(), 'client', 'dist'),
    path.resolve(process.cwd(), '..', 'client', 'dist'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function resolveHostSafely(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

export function createApp(options?: CreateAppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  // Tin cậy proxy loopback (IIS ARR / Caddy trên cùng máy chủ) để req.ip phản ánh đúng IP máy trạm LAN
  app.set('trust proxy', 'loopback');

  const cfg = options?.config;
  const log = options?.logger ?? defaultLogger;
  const repos = options?.repos ?? createRepositories();

  const allowInsecureCookie =
    options?.auth?.allowInsecureCookie ??
    cfg?.auth.allowInsecureCookie ??
    (process.env.ALLOW_INSECURE_COOKIE === 'true' ||
      process.env.ALLOW_INSECURE_COOKIE === '1');

  // Khi chạy mạng LAN nội bộ qua HTTP (ALLOW_INSECURE_COOKIE=true, vd http://192.168.1.140/KSKLaiXe):
  // tắt upgrade-insecure-requests, HSTS, COOP và Origin-Agent-Cluster để trình duyệt không tự động ép
  // nâng cấp tài nguyên .js/.css sang https:// (gây lỗi ERR_CERT_AUTHORITY_INVALID & màn hình trắng),
  // trong khi vẫn giữ nguyên toàn bộ các directive CSP chống XSS khác.
  if (allowInsecureCookie) {
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            'upgrade-insecure-requests': null,
          },
        },
        hsts: false,
        crossOriginOpenerPolicy: false,
        originAgentCluster: false,
      }),
    );
  } else {
    app.use(helmet());
  }

  app.use(express.json({ limit: '5mb' }));

  const appEnv: AppEnv =
    options?.appEnv ??
    cfg?.appEnv ??
    (process.env.APP_ENV === 'production' ? 'production' : 'test');

  const facilityId = (
    options?.facilityId ??
    cfg?.gksk.facilityId ??
    process.env.GKSK_FACILITY_ID ??
    '75001'
  ).trim();

  const facilityName = (
    options?.facilityName ??
    cfg?.gksk.facilityName ??
    process.env.GKSK_FACILITY_NAME ??
    'Benh vien Da khoa Dong Nai'
  ).trim();

  const senderId = (
    options?.senderId ??
    cfg?.gksk.senderId ??
    process.env.GKSK_SENDER_ID ??
    facilityId
  ).trim();

  const baseUrl = (
    options?.baseUrl ??
    cfg?.gksk.baseUrl ??
    process.env.GKSK_BASE_URL ??
    'http://127.0.0.1:4010'
  )
    .trim()
    .replace(/\/+$/, '');

  const loginUser = (
    options?.auth?.loginUser ??
    cfg?.auth.loginUser ??
    process.env.APP_LOGIN_USER ??
    DEFAULT_TEST_LOGIN_USER
  ).trim();

  const rawLoginPasswordHash =
    options?.auth?.loginPasswordHash ??
    cfg?.auth.loginPasswordHash ??
    process.env.APP_LOGIN_PASSWORD_HASH ??
    (process.env.APP_LOGIN_PASSWORD &&
    process.env.APP_LOGIN_PASSWORD.trim().length > 0
      ? bcrypt.hashSync(process.env.APP_LOGIN_PASSWORD.trim(), 10)
      : undefined);

  const rawSessionSecret =
    options?.auth?.sessionSecret ??
    cfg?.auth.sessionSecret ??
    process.env.SESSION_SECRET;

  if (appEnv === 'production' && (!rawLoginPasswordHash || !rawSessionSecret)) {
    throw new Error(
      'Khi APP_ENV=production, bắt buộc phải cấu hình APP_LOGIN_PASSWORD_HASH (hoặc APP_LOGIN_PASSWORD) và SESSION_SECRET.',
    );
  }

  const loginPasswordHash = rawLoginPasswordHash ?? getDefaultTestPasswordHash();
  const sessionSecret = rawSessionSecret ?? DEFAULT_TEST_SESSION_SECRET;

  const subpathPrefix = normalizeSubpathPrefix(
    options?.basePath ?? process.env.VITE_BASE_PATH,
  );

  const publicConfig: PublicConfig = cfg
    ? {
        ...getPublicConfig(cfg),
        appEnv,
        facilityId,
        facilityName,
        baseUrlHost: resolveHostSafely(baseUrl),
      }
    : {
        appEnv,
        facilityId,
        facilityName,
        baseUrlHost: resolveHostSafely(baseUrl),
      };

  const sessionStore =
    options?.sessionStore ??
    createSessionStore({
      sessionSecret,
      allowInsecureCookie,
      ...(options?.now !== undefined ? { now: options.now } : {}),
    });

  const rateLimiter =
    options?.rateLimiter ??
    createLoginRateLimiter({
      ...(options?.now !== undefined ? { now: options.now } : {}),
    });

  const csrfMiddleware = createCsrfMiddleware();
  const requireAuth = createRequireAuthMiddleware(sessionStore);

  const gkskClient =
    options?.gkskClient ??
    createGkskClient({
      baseUrl,
      username: cfg?.gksk.username ?? process.env.GKSK_USERNAME ?? facilityId,
      password: cfg?.gksk.password ?? process.env.GKSK_PASSWORD ?? 'mock',
      ...(cfg?.gksk.httpTimeoutMs !== undefined
        ? { httpTimeoutMs: cfg.gksk.httpTimeoutMs }
        : {}),
      logger: log,
    });

  const certificateService =
    options?.certificateService ??
    createCertificateService({
      repos,
      facilityId,
      facilityName,
      ...(options?.today !== undefined ? { today: options.today } : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
    });

  const importService =
    options?.importService ??
    createImportService({
      repos,
      facilityId,
      facilityName,
      ...(options?.today !== undefined ? { today: options.today } : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const sendService =
    options?.sendService ??
    createSendService({
      repos,
      gkskClient,
      facilityId,
      senderId,
      ...(options?.privateKeyPem !== undefined
        ? { privateKeyPem: options.privateKeyPem }
        : {}),
      ...(options?.today !== undefined ? { today: options.today } : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const jobService =
    options?.jobService ??
    createJobService({
      sendService,
      logger: log,
    });

  // Phân hệ 2 — Khai báo Lưu trú & Tạm trú CSLT Bộ Công An (cô lập độc lập với GKSK)
  let currentCsltEnv: CsltEnv =
    options?.csltEnv ??
    cfg?.cslt?.env ??
    (process.env.CSLT_ENV === 'production' ? 'production' : 'demo');
  const getCsltEnv = (): CsltEnv => currentCsltEnv;
  const setCsltEnv = (nextEnv: CsltEnv): void => {
    currentCsltEnv = nextEnv;
  };

  const resolvedHisUrl = (
    cfg?.his?.apiServerUrl ??
    process.env.HIS_API_SERVER_URL ??
    process.env.API_SERVER_URL ??
    ''
  ).trim();
  const resolvedHisApiKey = (
    cfg?.his?.apiKey ??
    process.env.HIS_API_KEY ??
    process.env.CSHARP_API_KEY ??
    ''
  ).trim();

  const hisClient =
    options?.hisClient ??
    createHisClient({
      ...(resolvedHisUrl ? { apiServerUrl: resolvedHisUrl } : {}),
      ...(cfg?.his?.timeoutMs !== undefined ? { timeoutMs: cfg.his.timeoutMs } : {}),
      ...(resolvedHisApiKey ? { apiKey: resolvedHisApiKey } : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const resolvedCsltBaseUrl = (
    cfg?.cslt?.baseUrl ??
    process.env.CSLT_BASE_URL ??
    CSLT_DEFAULT_BASE_URLS[currentCsltEnv]
  )
    .trim()
    .replace(/\/+$/, '');
  const resolvedBasicAuthToken =
    cfg?.cslt?.basicAuthToken ?? process.env.CSLT_BASIC_AUTH_TOKEN;
  const resolvedBasicAuthRefresh =
    cfg?.cslt?.basicAuthRefresh ?? process.env.CSLT_BASIC_AUTH_REFRESH;

  const csltClient =
    options?.csltClient ??
    createCsltClient({
      baseUrl: resolvedCsltBaseUrl,
      ...(resolvedBasicAuthToken ? { basicAuthToken: resolvedBasicAuthToken } : {}),
      ...(resolvedBasicAuthRefresh
        ? { basicAuthRefresh: resolvedBasicAuthRefresh }
        : {}),
      ...(cfg?.cslt?.timeoutMs !== undefined ? { timeoutMs: cfg.cslt.timeoutMs } : {}),
      ...(cfg?.cslt?.batchSize !== undefined ? { batchSize: cfg.cslt.batchSize } : {}),
      ...(cfg?.cslt?.catalogTtlMs !== undefined
        ? { catalogTtlMs: cfg.cslt.catalogTtlMs }
        : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const csltSessionStore =
    options?.csltSessionStore ??
    createCsltSessionStore({
      client: csltClient,
      ...(cfg?.cslt?.tokenRefreshBufferSec !== undefined
        ? { refreshBufferSec: cfg.cslt.tokenRefreshBufferSec }
        : {}),
      ...(cfg?.cslt?.sessionIdleTtlMs !== undefined
        ? { idleTtlMs: cfg.cslt.sessionIdleTtlMs }
        : {}),
      idleSweepIntervalMs: options?.config ? 60_000 : 0,
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  if (options?.installCsltShutdownHooks === true) {
    csltSessionStore.installShutdownHooks(['SIGINT', 'SIGTERM']);
  }

  const csltSyncService =
    options?.csltSyncService ??
    createCsltSyncService({
      repos,
      hisClient,
      csltClient,
      getCsltEnv,
      ...(options?.csltTemplatesDir
        ? { templatesDir: options.csltTemplatesDir }
        : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const csltPortalService =
    options?.csltPortalService ??
    createCsltPortalService({
      repos,
      csltClient,
      csltSessionStore,
      getCsltEnv,
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  // Dịch vụ phân quyền động RBAC (lazy single-flight ensureReady() nên createApp vẫn đồng bộ)
  const rbacService =
    options?.rbacService ??
    createRbacService({
      repos,
      envLoginUser: loginUser,
      ...(options?.rbacCacheTtlMs !== undefined
        ? { cacheTtlMs: options.rbacCacheTtlMs }
        : {}),
      ...(options?.bcryptRounds !== undefined
        ? { bcryptRounds: options.bcryptRounds }
        : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    });

  const permissionGuardOptions = {
    sessionStore,
    appEnv,
    csltSessionStore,
  };
  const requirePermission: RequirePermissionFn = (permission) =>
    createRequirePermissionMiddleware(
      rbacService,
      permission,
      permissionGuardOptions,
    );
  const requireAnyPermission: RequireAnyPermissionFn = (permissions) =>
    createRequireAnyPermissionMiddleware(
      rbacService,
      permissions,
      permissionGuardOptions,
    );

  // Các route công khai / xác thực (miễn requireAuth)
  const configRouter = createConfigRouter(() => {
    const cred = gkskClient.getCredentialsSummary();
    const senderCfg = sendService.getSenderConfig();
    return {
      appEnv: publicConfig.appEnv,
      facilityId: senderCfg.facilityId || publicConfig.facilityId,
      facilityName: publicConfig.facilityName,
      baseUrlHost: resolveHostSafely(cred.baseUrl) || publicConfig.baseUrlHost,
    };
  });
  const authRouter = createAuthRouter({
    appEnv,
    loginUser,
    loginPasswordHash,
    usersRepo: repos.users,
    rbacService,
    sessionStore,
    csltSessionStore,
    rateLimiter,
    csrfMiddleware,
    ...(options?.bcryptRounds !== undefined
      ? { bcryptRounds: options.bcryptRounds }
      : {}),
    logger: log,
  });

  // Toàn bộ các route nghiệp vụ & quản trị bắt buộc phải đăng nhập (401), có CSRF header khi ghi (403)
  // và kiểm tra quyền RBAC trực tiếp trên từng route handler (tuyệt đối không dùng adminOnlyApi / root router.use)
  const protectedApi = Router();
  protectedApi.use(requireAuth);
  protectedApi.use(csrfMiddleware);
  protectedApi.use(createImportRouter({ importService, requirePermission }));
  protectedApi.use(
    createCertificatesRouter({ certificateService, requirePermission }),
  );
  protectedApi.use(
    createSendRouter({ sendService, jobService, requirePermission }),
  );
  protectedApi.use(
    createCsltRouter({
      repos,
      hisClient,
      csltClient,
      csltSessionStore,
      csltSyncService,
      csltPortalService,
      getCsltEnv,
      requirePermission,
      ...(options?.csltTemplatesDir
        ? { templatesDir: options.csltTemplatesDir }
        : {}),
      ...(options?.now !== undefined ? { now: options.now } : {}),
      logger: log,
    }),
  );
  protectedApi.use(
    createUsersRouter({
      rbacService,
      requirePermission,
      logger: log,
    }),
  );
  protectedApi.use(
    createRolesRouter({
      rbacService,
      requirePermission,
      requireAnyPermission,
    }),
  );
  protectedApi.use(
    createSystemRouter({
      repos,
      gkskClient,
      sendService,
      appEnv,
      facilityId,
      facilityName,
      baseUrlHost: publicConfig.baseUrlHost,
      hisClient,
      csltClient,
      csltSessionStore,
      getCsltEnv,
      setCsltEnv,
      ...(options?.envFilePath ? { envFilePath: options.envFilePath } : {}),
      requirePermission,
      logger: log,
    }),
  );

  const apiMountPoints = subpathPrefix
    ? ['/api', `${subpathPrefix}/api`]
    : ['/api'];
  for (const apiMount of apiMountPoints) {
    app.use(apiMount, healthRouter);
    app.use(apiMount, configRouter);
    app.use(apiMount, authRouter);
    app.use(apiMount, protectedApi);
  }

  // Chế độ production: phục vụ luôn giao diện tĩnh React (`client/dist`) trên cùng 1 tiến trình & 1 cổng
  // Hỗ trợ cả truy cập ở gốc `/` lẫn dưới Subpath IIS (vd `/KSKLaiXe`)
  const shouldServeClient =
    options?.serveClientDist ?? process.env.NODE_ENV === 'production';
  if (shouldServeClient) {
    const clientDistDir = resolveClientDistDir(options?.clientDistDir);
    if (clientDistDir) {
      const indexHtmlPath = path.join(clientDistDir, 'index.html');
      const staticOptions = {
        index: false,
        redirect: false,
        maxAge: '1d',
      };
      app.use(express.static(clientDistDir, staticOptions));
      if (subpathPrefix) {
        app.use(subpathPrefix, express.static(clientDistDir, staticOptions));
      }

      app.get('*', (req, res, next) => {
        if (
          req.path === '/api' ||
          req.path.startsWith('/api/') ||
          (subpathPrefix !== '' &&
            (req.path === `${subpathPrefix}/api` ||
              req.path.startsWith(`${subpathPrefix}/api/`)))
        ) {
          next();
          return;
        }
        res.sendFile(indexHtmlPath);
      });
    } else {
      log.warn(
        { nodeEnv: process.env.NODE_ENV },
        'Không tìm thấy thư mục client/dist/index.html để phục vụ giao diện tĩnh',
      );
    }
  }

  app.use(createErrorHandler(log));

  return app;
}
