import path from 'node:path';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { z } from 'zod';

export type AppEnv = 'test' | 'production';
export type CsltEnv = 'demo' | 'production';
export type LogLevel = 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export const CSLT_DEFAULT_BASE_URLS: Readonly<Record<CsltEnv, string>> = {
  demo: 'https://api-kbtt.ai-vlab.com',
  production: 'https://api-tbltkbtt.bocongan.gov.vn',
};

export interface HisConfig {
  apiServerUrl?: string;
  timeoutMs: number;
  apiKey?: string;
}

export interface CsltConfig {
  env: CsltEnv;
  baseUrl: string;
  basicAuthToken?: string;
  basicAuthRefresh?: string;
  timeoutMs: number;
  tokenRefreshBufferSec: number;
  batchSize: number;
  catalogTtlMs: number;
  sessionIdleTtlMs: number;
}

export interface AppConfig {
  appEnv: AppEnv;
  port: number;
  logLevel: LogLevel;
  db: {
    host: string;
    port: number;
    user: string;
    dbPassword: string;
    name: string;
    encrypt: boolean;
    trustServerCert: boolean;
  };
  gksk: {
    baseUrl: string;
    username: string;
    password: string;
    facilityId: string;
    facilityName: string;
    senderId: string;
    privateKeyPath?: string;
    httpTimeoutMs: number;
  };
  auth: {
    loginUser: string;
    loginPasswordHash: string;
    sessionSecret: string;
    allowInsecureCookie?: boolean;
  };
  his?: HisConfig;
  cslt?: CsltConfig;
}

export interface LoadedAppConfig extends AppConfig {
  his: HisConfig;
  cslt: CsltConfig;
}

export interface PublicConfig {
  appEnv: AppEnv;
  facilityId: string;
  facilityName: string;
  baseUrlHost: string;
}

export interface ConfigIssue {
  variable: string;
  message: string;
}

export class ConfigError extends Error {
  public readonly issues: ConfigIssue[];

  constructor(issues: ConfigIssue[]) {
    const lines = issues.map((issue) => `  - ${issue.variable}: ${issue.message}`);
    super(`Cấu hình môi trường (.env) không hợp lệ:\n${lines.join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string' && value.trim() === '') {
    return undefined;
  }
  return value;
}

function requiredString(varName: string, minLength = 1) {
  return z.preprocess(
    emptyToUndefined,
    z
      .string({
        error: (issue) =>
          issue.input === undefined
            ? `Thiếu biến bắt buộc ${varName}`
            : `Biến ${varName} phải là chuỗi`,
      })
      .trim()
      .min(
        minLength,
        minLength === 1
          ? `Biến ${varName} không được để trống`
          : `Biến ${varName} phải có ít nhất ${minLength} ký tự`,
      ),
  );
}

function optionalPort(varName: string, defaultValue: number) {
  return z.preprocess(
    emptyToUndefined,
    z
      .string()
      .default(String(defaultValue))
      .refine((v) => /^\d+$/.test(v.trim()), {
        message: `Biến ${varName} phải là số nguyên dương`,
      })
      .transform((v) => Number.parseInt(v.trim(), 10))
      .refine((n) => n >= 1 && n <= 65535, {
        message: `Biến ${varName} phải nằm trong khoảng 1–65535`,
      }),
  );
}

function optionalPositiveInt(varName: string, defaultValue: number, min = 1000, max = 300000) {
  return z.preprocess(
    emptyToUndefined,
    z
      .string()
      .default(String(defaultValue))
      .refine((v) => /^\d+$/.test(v.trim()), {
        message: `Biến ${varName} phải là số nguyên dương`,
      })
      .transform((v) => Number.parseInt(v.trim(), 10))
      .refine((n) => n >= min && n <= max, {
        message: `Biến ${varName} phải nằm trong khoảng ${min}–${max}`,
      }),
  );
}

function optionalBoolean(varName: string, defaultValue: boolean) {
  return z.preprocess(
    emptyToUndefined,
    z
      .string()
      .default(defaultValue ? 'true' : 'false')
      .transform((v) => v.trim().toLowerCase())
      .refine((v) => v === 'true' || v === 'false' || v === '1' || v === '0', {
        message: `Biến ${varName} chỉ chấp nhận true/false`,
      })
      .transform((v) => v === 'true' || v === '1'),
  );
}

/**
 * Kiểm tra hostname có phải loopback nội bộ (`127.0.0.1`, `localhost`, `::1`) hay không.
 */
export function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

/**
 * Kiểm tra tính hợp lệ của `GKSK_BASE_URL` theo `APP_ENV`.
 * Trả `null` nếu hợp lệ, hoặc chuỗi thông báo lỗi tiếng Việt nếu vi phạm.
 */
export function validateGkskBaseUrl(
  rawUrl: string,
  appEnv: AppEnv,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'GKSK_BASE_URL phải là URL hợp lệ (bắt đầu bằng http:// hoặc https://)';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'GKSK_BASE_URL chỉ hỗ trợ giao thức http:// hoặc https://';
  }

  if (appEnv === 'production' && parsed.protocol !== 'https:') {
    return 'Khi APP_ENV=production, GKSK_BASE_URL bắt buộc phải dùng https://';
  }

  return null;
}

/**
 * Kiểm tra tính hợp lệ của `CSLT_BASE_URL` theo `CSLT_ENV` và `APP_ENV` (Q26).
 * Trả `null` nếu hợp lệ, hoặc chuỗi thông báo lỗi tiếng Việt nếu vi phạm.
 */
export function validateCsltBaseUrl(
  rawUrl: string,
  csltEnv: CsltEnv,
  appEnv: AppEnv,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'CSLT_BASE_URL phải là URL hợp lệ (bắt đầu bằng http:// hoặc https://)';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'CSLT_BASE_URL chỉ hỗ trợ giao thức http:// hoặc https://';
  }

  const normalizedHost = parsed.hostname.trim().toLowerCase();
  const demoHost = new URL(CSLT_DEFAULT_BASE_URLS.demo).hostname.toLowerCase();
  const prodHost = new URL(CSLT_DEFAULT_BASE_URLS.production).hostname.toLowerCase();

  if (csltEnv === 'production' && normalizedHost === demoHost) {
    return `CSLT_ENV=production không được trỏ vào host demo (${demoHost}). Hãy để trống CSLT_BASE_URL hoặc dùng ${CSLT_DEFAULT_BASE_URLS.production}.`;
  }

  if (csltEnv === 'demo' && normalizedHost === prodHost) {
    return `CSLT_ENV=demo không được trỏ vào host production (${prodHost}). Hãy để trống CSLT_BASE_URL hoặc dùng ${CSLT_DEFAULT_BASE_URLS.demo}.`;
  }

  if (csltEnv === 'production' && parsed.protocol !== 'https:') {
    if (appEnv === 'test' && isLoopbackHost(normalizedHost)) {
      return null;
    }
    return 'Khi CSLT_ENV=production, CSLT_BASE_URL bắt buộc phải dùng https:// (chỉ cho phép http:// loopback khi APP_ENV=test)';
  }

  return null;
}

const envSchema = z
  .object({
    APP_ENV: z.preprocess(
      emptyToUndefined,
      z
        .enum(['test', 'production'], {
          error: 'APP_ENV chỉ chấp nhận "test" hoặc "production"',
        })
        .default('test'),
    ),
    PORT: optionalPort('PORT', 3001),
    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z
        .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'], {
          error: 'LOG_LEVEL phải là một trong: fatal, error, warn, info, debug, trace, silent',
        })
        .default('info'),
    ),

    // MSSQL
    DB_HOST: requiredString('DB_HOST'),
    DB_PORT: optionalPort('DB_PORT', 1433),
    DB_USER: requiredString('DB_USER'),
    DB_PASSWORD: requiredString('DB_PASSWORD'),
    DB_NAME: requiredString('DB_NAME'),
    DB_ENCRYPT: optionalBoolean('DB_ENCRYPT', false),
    DB_TRUST_SERVER_CERT: optionalBoolean('DB_TRUST_SERVER_CERT', true),

    // CSYT / GKSK API
    GKSK_BASE_URL: requiredString('GKSK_BASE_URL').transform((raw) => raw.replace(/\/+$/, '')),
    GKSK_USERNAME: requiredString('GKSK_USERNAME'),
    GKSK_PASSWORD: requiredString('GKSK_PASSWORD'),
    GKSK_FACILITY_ID: requiredString('GKSK_FACILITY_ID'),
    GKSK_FACILITY_NAME: requiredString('GKSK_FACILITY_NAME'),
    GKSK_SENDER_ID: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    GKSK_PRIVATE_KEY_PATH: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    GKSK_HTTP_TIMEOUT_MS: optionalPositiveInt('GKSK_HTTP_TIMEOUT_MS', 30000),

    // Đăng nhập nội bộ ứng dụng
    APP_LOGIN_USER: requiredString('APP_LOGIN_USER'),
    APP_LOGIN_PASSWORD_HASH: z.preprocess(
      emptyToUndefined,
      z.string().trim().optional(),
    ),
    APP_LOGIN_PASSWORD: z.preprocess(
      emptyToUndefined,
      z.string().trim().optional(),
    ),
    SESSION_SECRET: requiredString('SESSION_SECRET', 16),
    ALLOW_INSECURE_COOKIE: optionalBoolean('ALLOW_INSECURE_COOKIE', false),

    // Phân hệ 2 (Tùy chọn) — Nguồn HIS/C# & Cổng CSLT Bộ Công An
    HIS_API_SERVER_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .transform((raw) => raw.replace(/\/+$/, ''))
        .optional(),
    ),
    API_SERVER_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .transform((raw) => raw.replace(/\/+$/, ''))
        .optional(),
    ),
    HIS_TIMEOUT_MS: optionalPositiveInt('HIS_TIMEOUT_MS', 60000, 1000, 600000),
    HIS_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CSHARP_API_KEY: z.preprocess(emptyToUndefined, z.string().trim().optional()),

    CSLT_ENV: z.preprocess(
      emptyToUndefined,
      z
        .enum(['demo', 'production'], {
          error: 'CSLT_ENV chỉ chấp nhận "demo" hoặc "production"',
        })
        .default('demo'),
    ),
    CSLT_BASE_URL: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .transform((raw) => raw.replace(/\/+$/, ''))
        .optional(),
    ),
    CSLT_BASIC_AUTH_TOKEN: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CSLT_BASIC_AUTH_REFRESH: z.preprocess(emptyToUndefined, z.string().trim().optional()),
    CSLT_TIMEOUT_MS: optionalPositiveInt('CSLT_TIMEOUT_MS', 30000, 1000, 300000),
    CSLT_TOKEN_REFRESH_BUFFER_SEC: optionalPositiveInt(
      'CSLT_TOKEN_REFRESH_BUFFER_SEC',
      60,
      0,
      3600,
    ),
    CSLT_BATCH_SIZE: optionalPositiveInt('CSLT_BATCH_SIZE', 50, 1, 200),
    CSLT_CATALOG_TTL_MS: optionalPositiveInt(
      'CSLT_CATALOG_TTL_MS',
      21_600_000,
      1000,
      604_800_000,
    ),
    CSLT_SESSION_IDLE_TTL_MS: optionalPositiveInt(
      'CSLT_SESSION_IDLE_TTL_MS',
      7_200_000,
      1000,
      86_400_000,
    ),
  })
  .superRefine((data, ctx) => {
    if (!data.APP_LOGIN_PASSWORD_HASH && !data.APP_LOGIN_PASSWORD) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['APP_LOGIN_PASSWORD_HASH'],
        message:
          'Thiếu biến bắt buộc APP_LOGIN_PASSWORD_HASH (hoặc APP_LOGIN_PASSWORD)',
      });
    }

    // Kiểm tra GKSK_BASE_URL
    const gkskUrlError = validateGkskBaseUrl(data.GKSK_BASE_URL, data.APP_ENV);
    if (gkskUrlError) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GKSK_BASE_URL'],
        message: gkskUrlError,
      });
    }

    // Kiểm tra HIS_API_SERVER_URL / API_SERVER_URL (tùy chọn)
    const effectiveHisUrl = data.HIS_API_SERVER_URL ?? data.API_SERVER_URL;
    if (effectiveHisUrl !== undefined) {
      const hisVarName =
        data.HIS_API_SERVER_URL !== undefined ? 'HIS_API_SERVER_URL' : 'API_SERVER_URL';
      let parsedHisUrl: URL | null = null;
      try {
        parsedHisUrl = new URL(effectiveHisUrl);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [hisVarName],
          message: `${hisVarName} phải là URL hợp lệ (bắt đầu bằng http:// hoặc https://)`,
        });
      }
      if (
        parsedHisUrl &&
        parsedHisUrl.protocol !== 'http:' &&
        parsedHisUrl.protocol !== 'https:'
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [hisVarName],
          message: `${hisVarName} chỉ hỗ trợ giao thức http:// hoặc https://`,
        });
      }
    }

    // Kiểm tra CSLT_BASE_URL (tự suy theo CSLT_ENV nếu để trống; ép HTTPS khi CSLT_ENV=production trừ loopback ở APP_ENV=test)
    const effectiveCsltUrl = data.CSLT_BASE_URL ?? CSLT_DEFAULT_BASE_URLS[data.CSLT_ENV];
    const csltUrlError = validateCsltBaseUrl(effectiveCsltUrl, data.CSLT_ENV, data.APP_ENV);
    if (csltUrlError) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CSLT_BASE_URL'],
        message: csltUrlError,
      });
    }
  });

/**
 * Đọc và kiểm tra cấu hình từ đối tượng biến môi trường theo cơ chế fail-fast.
 * Không bao giờ in giá trị bí mật trong thông báo lỗi.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): LoadedAppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues: ConfigIssue[] = result.error.issues.map((issue) => {
      const variable = issue.path.length > 0 ? String(issue.path[0]) : 'ENV';
      return {
        variable,
        message: issue.message,
      };
    });
    throw new ConfigError(issues);
  }

  const d = result.data;
  const effectiveHisUrl = d.HIS_API_SERVER_URL ?? d.API_SERVER_URL;
  const effectiveHisApiKey = d.HIS_API_KEY ?? d.CSHARP_API_KEY;
  const effectiveCsltUrl = d.CSLT_BASE_URL ?? CSLT_DEFAULT_BASE_URLS[d.CSLT_ENV];

  return {
    appEnv: d.APP_ENV,
    port: d.PORT,
    logLevel: d.LOG_LEVEL,
    db: {
      host: d.DB_HOST,
      port: d.DB_PORT,
      user: d.DB_USER,
      dbPassword: d.DB_PASSWORD,
      name: d.DB_NAME,
      encrypt: d.DB_ENCRYPT,
      trustServerCert: d.DB_TRUST_SERVER_CERT,
    },
    gksk: {
      baseUrl: d.GKSK_BASE_URL,
      username: d.GKSK_USERNAME,
      password: d.GKSK_PASSWORD,
      facilityId: d.GKSK_FACILITY_ID,
      facilityName: d.GKSK_FACILITY_NAME,
      senderId: d.GKSK_SENDER_ID ?? d.GKSK_FACILITY_ID,
      ...(d.GKSK_PRIVATE_KEY_PATH !== undefined
        ? { privateKeyPath: d.GKSK_PRIVATE_KEY_PATH }
        : {}),
      httpTimeoutMs: d.GKSK_HTTP_TIMEOUT_MS,
    },
    auth: {
      loginUser: d.APP_LOGIN_USER,
      loginPasswordHash:
        d.APP_LOGIN_PASSWORD_HASH ??
        bcrypt.hashSync(d.APP_LOGIN_PASSWORD ?? '', 10),
      sessionSecret: d.SESSION_SECRET,
      allowInsecureCookie: d.ALLOW_INSECURE_COOKIE,
    },
    his: {
      ...(effectiveHisUrl !== undefined ? { apiServerUrl: effectiveHisUrl } : {}),
      timeoutMs: d.HIS_TIMEOUT_MS,
      ...(effectiveHisApiKey !== undefined ? { apiKey: effectiveHisApiKey } : {}),
    },
    cslt: {
      env: d.CSLT_ENV,
      baseUrl: effectiveCsltUrl,
      ...(d.CSLT_BASIC_AUTH_TOKEN !== undefined
        ? { basicAuthToken: d.CSLT_BASIC_AUTH_TOKEN }
        : {}),
      ...(d.CSLT_BASIC_AUTH_REFRESH !== undefined
        ? { basicAuthRefresh: d.CSLT_BASIC_AUTH_REFRESH }
        : {}),
      timeoutMs: d.CSLT_TIMEOUT_MS,
      tokenRefreshBufferSec: d.CSLT_TOKEN_REFRESH_BUFFER_SEC,
      batchSize: d.CSLT_BATCH_SIZE,
      catalogTtlMs: d.CSLT_CATALOG_TTL_MS,
      sessionIdleTtlMs: d.CSLT_SESSION_IDLE_TTL_MS,
    },
  };
}

/**
 * Nạp file `.env` (mặc định tìm ở thư mục hiện tại và thư mục cha cho monorepo) rồi kiểm tra cấu hình.
 */
export function loadConfigFromEnvFile(envPath?: string): LoadedAppConfig {
  if (envPath) {
    dotenv.config({ path: envPath });
  } else {
    // Ưu tiên .env ở cwd; nếu đang chạy từ workspace server/, thử thêm ../.env
    dotenv.config();
    dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });
  }
  return loadConfig(process.env);
}

/**
 * Trích xuất cấu hình công khai an toàn cho `/api/config` (tuyệt đối không có bí mật hay thông tin DB).
 */
export function getPublicConfig(config: AppConfig): PublicConfig {
  const url = new URL(config.gksk.baseUrl);
  return {
    appEnv: config.appEnv,
    facilityId: config.gksk.facilityId,
    facilityName: config.gksk.facilityName,
    baseUrlHost: url.host,
  };
}
