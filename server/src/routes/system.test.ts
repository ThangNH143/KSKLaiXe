import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createApp,
  DEFAULT_TEST_LOGIN_PASSWORD,
  DEFAULT_TEST_LOGIN_USER,
} from '../app.js';
import { createCsltClient } from '../cslt/csltClient.js';
import { createCsltSessionStore } from '../cslt/csltSessionStore.js';
import { createHisClient } from '../cslt/hisClient.js';
import { createRepositories } from '../db/connection.js';
import { GKSK_TABLE_NAMES } from '../db/types.js';
import { createGkskClient } from '../gksk/client.js';
import { CSRF_HEADER_VALUE } from '../middleware/requireAuth.js';
import { createRbacService } from '../services/rbacService.js';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createTempEnvFile(initialContent: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gksk-system-test-'));
  tempDirs.push(dir);
  const envPath = path.join(dir, '.env');
  fs.writeFileSync(envPath, initialContent, 'utf8');
  return envPath;
}

async function loginAsAdmin(app: Express) {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .set('X-Requested-With', CSRF_HEADER_VALUE)
    .send({
      username: DEFAULT_TEST_LOGIN_USER,
      password: DEFAULT_TEST_LOGIN_PASSWORD,
    });
  expect(res.status).toBe(200);
  return agent;
}

describe('System routes — /api/system/gksk-config, /check-connection, /cslt-config & HTTPS production guard', () => {
  it('1. GET / PUT /api/system/gksk-config cập nhật nóng, bọc ngoặc kép ký tự #/$ vào .env và đồng bộ ngay GET /api/config', async () => {
    const envPath = createTempEnvFile(
      [
        'APP_ENV=production',
        'GKSK_BASE_URL=https://old-syt.dongnai.gov.vn',
        'GKSK_USERNAME=75001',
        'GKSK_PASSWORD=old-pass',
        'GKSK_FACILITY_ID=75001',
        'GKSK_SENDER_ID=',
        '',
      ].join('\n'),
    );

    const testPasswordHash = bcrypt.hashSync(DEFAULT_TEST_LOGIN_PASSWORD, 4);
    const repos = createRepositories();
    const rbacService = createRbacService({
      repos,
      envLoginUser: DEFAULT_TEST_LOGIN_USER,
      bcryptRounds: 4,
    });
    const appWithRepo = createApp({
      appEnv: 'production',
      baseUrl: 'https://old-syt.dongnai.gov.vn',
      facilityId: '75001',
      facilityName: 'BV Da khoa Dong Nai',
      repos,
      rbacService,
      auth: {
        loginUser: DEFAULT_TEST_LOGIN_USER,
        loginPasswordHash: testPasswordHash,
        sessionSecret: 'test-session-secret-production-system-routes-012345',
        allowInsecureCookie: true,
      },
      envFilePath: envPath,
      bcryptRounds: 4,
    });

    const agent = await loginAsAdmin(appWithRepo);

    const initialGet = await agent.get('/api/system/gksk-config');
    expect(initialGet.status).toBe(200);
    expect(initialGet.body.config).toEqual({
      baseUrl: 'https://old-syt.dongnai.gov.vn',
      baseUrlHost: 'old-syt.dongnai.gov.vn',
      username: '75001',
      facilityId: '75001',
      facilityName: 'BV Da khoa Dong Nai',
      senderId: '75001',
      hasPassword: true,
      passwordLength: 4,
    });
    expect(JSON.stringify(initialGet.body)).not.toContain('mock');

    const newSecret = 'Pass#With$SpecialChars!2026';
    const putRes = await agent
      .put('/api/system/gksk-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'update',
        baseUrl: 'https://ksktd.dongnai.gov.vn/',
        username: '75009',
        password: newSecret,
        senderId: '75009_API',
        persistToEnv: true,
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.ok).toBe(true);
    expect(putRes.body.envPersisted).toBe(true);
    expect(putRes.body.config.baseUrl).toBe('https://ksktd.dongnai.gov.vn');
    expect(putRes.body.config.baseUrlHost).toBe('ksktd.dongnai.gov.vn');
    expect(putRes.body.config.username).toBe('75009');
    expect(putRes.body.config.senderId).toBe('75009_API');
    expect(putRes.body.config.passwordLength).toBe(newSecret.length);
    expect(JSON.stringify(putRes.body)).not.toContain(newSecret);

    // GET /api/config công khai phải phản ánh ngay baseUrlHost mới sau cấu hình nóng
    const pubRes = await request(appWithRepo).get('/api/config');
    expect(pubRes.status).toBe(200);
    expect(Object.keys(pubRes.body).sort()).toEqual([
      'appEnv',
      'baseUrlHost',
      'facilityId',
      'facilityName',
    ]);
    expect(pubRes.body.baseUrlHost).toBe('ksktd.dongnai.gov.vn');

    // Kiểm tra file .env tạm đã bọc ngoặc kép an toàn cho ký tự # và $
    const savedEnvText = fs.readFileSync(envPath, 'utf8');
    expect(savedEnvText).toContain('GKSK_PASSWORD="Pass#With$SpecialChars!2026"');
    expect(savedEnvText).toContain('GKSK_BASE_URL=https://ksktd.dongnai.gov.vn');

    // Chỉnh trực tiếp file .env rồi gọi action: 'reload_env' phải đọc đúng cả mật khẩu có dấu #
    fs.writeFileSync(
      envPath,
      [
        'APP_ENV=production',
        'GKSK_BASE_URL=https://reloaded-syt.dongnai.gov.vn',
        'GKSK_USERNAME=75011',
        'GKSK_PASSWORD="Reload#Pass$2026"',
        'GKSK_FACILITY_ID=75001',
        'GKSK_SENDER_ID=75011_S',
        '',
      ].join('\n'),
      'utf8',
    );
    const reloadRes = await agent
      .put('/api/system/gksk-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'reload_env' });
    expect(reloadRes.status).toBe(200);
    expect(reloadRes.body.reloadedFromEnv).toBe(true);
    expect(reloadRes.body.config.baseUrlHost).toBe('reloaded-syt.dongnai.gov.vn');
    expect(reloadRes.body.config.username).toBe('75011');
    expect(reloadRes.body.config.senderId).toBe('75011_S');
    expect(reloadRes.body.config.passwordLength).toBe('Reload#Pass$2026'.length);
  });

  it('2. Chặn 400 INVALID_GKSK_BASE_URL khi APP_ENV=production mà cập nhật/reload http:// (không ghi đè .env)', async () => {
    const initialEnv = [
      'APP_ENV=production',
      'GKSK_BASE_URL=https://ksktd.dongnai.gov.vn',
      'GKSK_USERNAME=75001',
      'GKSK_PASSWORD=secret-pass',
      'GKSK_FACILITY_ID=75001',
      '',
    ].join('\n');
    const envPath = createTempEnvFile(initialEnv);
    const repos = createRepositories();

    const testPasswordHash = bcrypt.hashSync(DEFAULT_TEST_LOGIN_PASSWORD, 4);
    const app = createApp({
      appEnv: 'production',
      baseUrl: 'https://ksktd.dongnai.gov.vn',
      facilityId: '75001',
      repos,
      auth: {
        loginUser: DEFAULT_TEST_LOGIN_USER,
        loginPasswordHash: testPasswordHash,
        sessionSecret: 'test-session-secret-production-https-guard-012345',
        allowInsecureCookie: true,
      },
      envFilePath: envPath,
      bcryptRounds: 4,
    });

    const agent = await loginAsAdmin(app);

    const badUpdate = await agent
      .put('/api/system/gksk-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        action: 'update',
        baseUrl: 'http://ksktd.dongnai.gov.vn',
        persistToEnv: true,
      });

    expect(badUpdate.status).toBe(400);
    expect(badUpdate.body.error.code).toBe('INVALID_GKSK_BASE_URL');
    expect(badUpdate.body.error.message).toContain('https://');
    expect(fs.readFileSync(envPath, 'utf8')).toBe(initialEnv);

    // Reload .env chứa http:// ở chế độ production cũng bị từ chối sạch sẽ
    const badEnvContent = initialEnv.replace(
      'https://ksktd.dongnai.gov.vn',
      'http://ksktd.dongnai.gov.vn',
    );
    fs.writeFileSync(envPath, badEnvContent, 'utf8');

    const badReload = await agent
      .put('/api/system/gksk-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ action: 'reload_env' });
    expect(badReload.status).toBe(400);
    expect(badReload.body.error.code).toBe('INVALID_GKSK_BASE_URL');
  });

  it('3. POST /api/system/check-connection báo đủ 12 bảng gksk_* và chẩn đoán đúng cả 3 kịch bản Bước 1/Bước 2', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const gkskClient = createGkskClient({
      baseUrl: 'https://ksktd.dongnai.gov.vn',
      username: '75001',
      password: 'csyt-password',
      fetchImpl: fetchMock,
    });

    const repos = createRepositories();
    const app = createApp({
      appEnv: 'test',
      baseUrl: 'https://ksktd.dongnai.gov.vn',
      facilityId: '75001',
      repos,
      gkskClient,
      bcryptRounds: 4,
    });

    const agent = await loginAsAdmin(app);

    // Kịch bản A: Bước 1 Login sai mật khẩu (403)
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          header: { res_code: 'CM_AUTH_FAIL', res_msg: 'Sai mat khau CSYT' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const resA = await agent
      .post('/api/system/check-connection')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(resA.status).toBe(200);
    expect(resA.body.ok).toBe(false);
    expect(resA.body.database.ok).toBe(true);
    expect(resA.body.database.tables).toEqual([...GKSK_TABLE_NAMES]);
    expect(resA.body.database.tables).toHaveLength(12);
    expect(resA.body.sytGateway.loginStep.ok).toBe(false);
    expect(resA.body.sytGateway.apiPermissionStep).toBeNull();

    // Kịch bản B: Bước 1 Login OK (200), Bước 2 /status bị 403 CM_PERMISSION_DENY
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            header: { res_code: 'CM_SUCCESS', res_msg: 'OK' },
            data: { token: 'fake-syt-jwt', duration: 720 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'CM_PERMISSION_DENY',
            message: 'Khong co quyen sync_gksk_lai_xe',
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    const resB = await agent
      .post('/api/system/check-connection')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(resB.status).toBe(200);
    expect(resB.body.ok).toBe(false);
    expect(resB.body.sytGateway.loginStep.ok).toBe(true);
    expect(resB.body.sytGateway.apiPermissionStep.ok).toBe(false);
    expect(resB.body.sytGateway.apiPermissionStep.httpStatus).toBe(403);
    expect(resB.body.sytGateway.message).toContain('sender_id');

    // Kịch bản C: Bước 1 Login OK (200), Bước 2 /status trả 404 (chứng minh có quyền gọi endpoint)
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            header: { res_code: 'CM_SUCCESS', res_msg: 'OK' },
            data: { token: 'fake-syt-jwt-2', duration: 720 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: 'CM_INVALID_REQUEST',
            message: 'Khong tim thay msg_id',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    const resC = await agent
      .post('/api/system/check-connection')
      .set('X-Requested-With', CSRF_HEADER_VALUE);
    expect(resC.status).toBe(200);
    expect(resC.body.ok).toBe(true);
    expect(resC.body.sytGateway.loginStep.ok).toBe(true);
    expect(resC.body.sytGateway.apiPermissionStep.ok).toBe(true);
    expect(JSON.stringify(resC.body)).not.toContain('fake-syt-jwt-2');
  });

  it('4. GET / PUT /api/system/cslt-config đổi nóng cấu hình, thu hồi phiên CSLT, xóa cache và bảo vệ RBAC', async () => {
    const envPath = createTempEnvFile(
      [
        'APP_ENV=test',
        'HIS_API_SERVER_URL=http://127.0.0.1:4010',
        'CSLT_ENV=demo',
        'CSLT_BASE_URL=https://api-kbtt.ai-vlab.com',
        'CSLT_BASIC_AUTH_TOKEN="Basic OLD_TOK"',
        'CSLT_BASIC_AUTH_REFRESH="Basic OLD_REF"',
        '',
      ].join('\n'),
    );

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/oauth/token')) {
        return new Response(
          JSON.stringify({
            code: '200',
            message: 'OK',
            data: {
              AccessToken: 'mock-access-tok',
              RefreshToken: 'mock-refresh-tok',
              TokenType: 'Bearer',
              Exp: Math.floor(Date.now() / 1000) + 3600,
              Authorities: ['kbtt:create-3th'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/oauth/revoke')) {
        return new Response(
          JSON.stringify({ code: '200', message: 'Revoked' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ code: '200', data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const hisClient = createHisClient({
      apiServerUrl: 'http://127.0.0.1:4010',
      fetchImpl: fetchMock,
    });
    const csltClient = createCsltClient({
      baseUrl: 'https://api-kbtt.ai-vlab.com',
      basicAuthToken: 'Basic OLD_TOK',
      basicAuthRefresh: 'Basic OLD_REF',
      fetchImpl: fetchMock,
    });
    const csltSessionStore = createCsltSessionStore({
      client: csltClient,
      idleSweepIntervalMs: 0,
    });

    await csltSessionStore.login('u:admin', 'cslt_user_1', 'cslt_pass_1');
    expect(csltSessionStore.activeSessionCount).toBe(1);
    const clearCacheSpy = vi.spyOn(csltClient, 'clearCatalogCache');

    const repos = createRepositories();
    const rbacService = createRbacService({
      repos,
      envLoginUser: DEFAULT_TEST_LOGIN_USER,
      bcryptRounds: 4,
    });
    const app = createApp({
      appEnv: 'test',
      repos,
      rbacService,
      hisClient,
      csltClient,
      csltSessionStore,
      csltEnv: 'demo',
      envFilePath: envPath,
      bcryptRounds: 4,
    });

    const adminAgent = await loginAsAdmin(app);

    // Chặn http:// phi-loopback khi csltEnv=production
    const badCsltPut = await adminAgent
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        csltEnv: 'production',
        csltBaseUrl: 'http://api-tbltkbtt.bocongan.gov.vn',
      });
    expect(badCsltPut.status).toBe(400);
    expect(badCsltPut.body.error.code).toBe('INVALID_CSLT_BASE_URL');
    expect(csltSessionStore.activeSessionCount).toBe(1);

    // Cập nhật hợp lệ sang production + Basic Auth mới (có dấu cách nên phải bọc ngoặc kép vào .env)
    const okCsltPut = await adminAgent
      .put('/api/system/cslt-config')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        hisApiServerUrl: 'http://192.168.1.140:3870/',
        hisApiKey: 'HIS#KEY$2026',
        csltEnv: 'production',
        basicAuthToken: 'Basic NEW_API1_TOKEN',
        basicAuthRefresh: 'Basic NEW_API23_REFRESH',
        csltBatchSize: 25,
        persistToEnv: true,
      });

    expect(okCsltPut.status).toBe(200);
    expect(okCsltPut.body.sessionsRevokedCount).toBe(1);
    expect(okCsltPut.body.catalogCacheCleared).toBe(true);
    expect(okCsltPut.body.config.csltEnv).toBe('production');
    expect(okCsltPut.body.config.csltBaseUrl).toBe(
      'https://api-tbltkbtt.bocongan.gov.vn',
    );
    expect(okCsltPut.body.config.hisApiServerUrl).toBe('http://192.168.1.140:3870');
    expect(okCsltPut.body.config.hasHisApiKey).toBe(true);
    expect(okCsltPut.body.config.csltBatchSize).toBe(25);
    expect(csltSessionStore.activeSessionCount).toBe(0);
    expect(clearCacheSpy).toHaveBeenCalled();

    const envText = fs.readFileSync(envPath, 'utf8');
    expect(envText).toContain('CSLT_ENV=production');
    expect(envText).toContain('HIS_API_KEY="HIS#KEY$2026"');
    expect(envText).toContain('CSLT_BASIC_AUTH_TOKEN="Basic NEW_API1_TOKEN"');

    // Tạo user thường chỉ có quyền cslt.view (không có system.*) -> 403 FORBIDDEN_PERMISSION ở cả 5 endpoint system
    const csltRole = await repos.roles.findByCode('cslt_staff');
    expect(csltRole).toBeTruthy();
    await adminAgent
      .post('/api/users')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({
        username: 'staff_only',
        password: 'StaffPassword@123',
        fullName: 'Nhân viên CSLT',
        roleIds: [csltRole!.id],
      });

    const staffAgent = request.agent(app);
    await staffAgent
      .post('/api/auth/login')
      .set('X-Requested-With', CSRF_HEADER_VALUE)
      .send({ username: 'staff_only', password: 'StaffPassword@123' });

    const staffSystemChecks = [
      await staffAgent.get('/api/system/gksk-config'),
      await staffAgent
        .put('/api/system/gksk-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ action: 'update', username: '75002' }),
      await staffAgent
        .post('/api/system/check-connection')
        .set('X-Requested-With', CSRF_HEADER_VALUE),
      await staffAgent.get('/api/system/cslt-config'),
      await staffAgent
        .put('/api/system/cslt-config')
        .set('X-Requested-With', CSRF_HEADER_VALUE)
        .send({ csltBatchSize: 10 }),
    ];
    for (const r of staffSystemChecks) {
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe('FORBIDDEN_PERMISSION');
    }
  });
});
