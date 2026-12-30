import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, REDACT_PATHS } from './logger.js';

function createMemoryStream() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString('utf8'));
      callback();
    },
  });
  return {
    stream,
    getRawOutput: () => chunks.join(''),
    getParsedLines: () =>
      chunks
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('logger redact', () => {
  it('bao gồm đủ các khóa bắt buộc trong REDACT_PATHS', () => {
    for (const key of ['authorization', 'password', 'dbPassword', 'token', 'fields', 'data']) {
      expect(REDACT_PATHS).toContain(key);
      expect(REDACT_PATHS).toContain(`*.${key}`);
      expect(REDACT_PATHS).toContain(`*.*.${key}`);
    }
  });

  it('che toàn bộ mật khẩu, token, authorization, fields và data ở cấp gốc', () => {
    const mem = createMemoryStream();
    const log = createLogger({ level: 'info', destination: mem.stream });

    log.info(
      {
        msgId: '75001261123abcdef0123456789abcdef',
        authorization: 'Bearer TOP_SECRET_BEARER_TOKEN',
        password: 'CSYT_PASSWORD_SECRET',
        dbPassword: 'MSSQL_PASSWORD_SECRET',
        token: 'JWT_TOKEN_SECRET_XYZ',
        fields: { HOTEN: 'NGUYEN VAN A', SOCMND_PASSPORT: '079000012345' },
        data: 'PD94bWwgdmVyc2lvbj0iMS4wIj8+PHJvb3Q+U0VDUkVUPC9yb290Pg==',
      },
      'test top-level redact',
    );

    const raw = mem.getRawOutput();
    expect(raw).not.toContain('TOP_SECRET_BEARER_TOKEN');
    expect(raw).not.toContain('CSYT_PASSWORD_SECRET');
    expect(raw).not.toContain('MSSQL_PASSWORD_SECRET');
    expect(raw).not.toContain('JWT_TOKEN_SECRET_XYZ');
    expect(raw).not.toContain('NGUYEN VAN A');
    expect(raw).not.toContain('079000012345');
    expect(raw).not.toContain('PD94bWwg');

    const lines = mem.getParsedLines();
    expect(lines).toHaveLength(1);
    const entry = lines[0]!;
    expect(entry.msgId).toBe('75001261123abcdef0123456789abcdef');
    expect(entry.authorization).toBe('[Redacted]');
    expect(entry.password).toBe('[Redacted]');
    expect(entry.dbPassword).toBe('[Redacted]');
    expect(entry.token).toBe('[Redacted]');
    expect(entry.fields).toBe('[Redacted]');
    expect(entry.data).toBe('[Redacted]');
  });

  it('che bí mật và PII ở các object lồng nhau nhiều cấp', () => {
    const mem = createMemoryStream();
    const log = createLogger({ level: 'info', destination: mem.stream });

    log.info(
      {
        http: {
          request: {
            headers: {
              authorization: 'Bearer NESTED_TOKEN_111',
              Authorization: 'Bearer NESTED_TOKEN_222',
              'set-cookie': 'sid=SECRET_COOKIE_333',
            },
          },
          response: {
            body: {
              data: 'BASE64_PII_PAYLOAD_444',
              token: 'NESTED_JWT_555',
            },
          },
        },
        db: {
          config: {
            dbPassword: 'NESTED_DB_PASS_666',
          },
        },
        cert: {
          record: {
            fields: {
              HOTEN: 'TRAN THI B',
              MATUY: '1',
            },
          },
        },
        meta: {
          facilityId: '75001',
          httpStatus: 200,
        },
      },
      'test nested redact',
    );

    const raw = mem.getRawOutput();
    expect(raw).not.toContain('NESTED_TOKEN_111');
    expect(raw).not.toContain('NESTED_TOKEN_222');
    expect(raw).not.toContain('SECRET_COOKIE_333');
    expect(raw).not.toContain('BASE64_PII_PAYLOAD_444');
    expect(raw).not.toContain('NESTED_JWT_555');
    expect(raw).not.toContain('NESTED_DB_PASS_666');
    expect(raw).not.toContain('TRAN THI B');

    const entry = mem.getParsedLines()[0] as {
      http: {
        request: { headers: Record<string, unknown> };
        response: { body: Record<string, unknown> };
      };
      db: { config: Record<string, unknown> };
      cert: { record: Record<string, unknown> };
      meta: { facilityId: string; httpStatus: number };
    };

    expect(entry.http.request.headers.authorization).toBe('[Redacted]');
    expect(entry.http.request.headers.Authorization).toBe('[Redacted]');
    expect(entry.http.request.headers['set-cookie']).toBe('[Redacted]');
    expect(entry.http.response.body.data).toBe('[Redacted]');
    expect(entry.http.response.body.token).toBe('[Redacted]');
    expect(entry.db.config.dbPassword).toBe('[Redacted]');
    expect(entry.cert.record.fields).toBe('[Redacted]');
    expect(entry.meta).toEqual({ facilityId: '75001', httpStatus: 200 });
  });

  it('che toàn bộ bí mật và PII của Phân hệ 2 (CSLT & HIS) theo CSLT-SPEC.md §8 #1', () => {
    const mem = createMemoryStream();
    const log = createLogger({ level: 'info', destination: mem.stream });

    const requiredCsltKeys = [
      'AccessToken',
      'RefreshToken',
      'accessToken',
      'refreshToken',
      'refresh_token',
      'access_token',
      'basicAuthToken',
      'basicAuthRefresh',
      'hisApiKey',
      'CSLT_BASIC_AUTH_TOKEN',
      'CSLT_BASIC_AUTH_REFRESH',
      'HIS_API_KEY',
      'CSHARP_API_KEY',
      'caseFields',
      'case_fields_json',
      'anhHoChieuB64',
      'anhTruocB64',
      'anhSauB64',
      'hoTen',
      'TenBenhNhan',
      'soGiayTo',
      'SoGiayTo',
      'soHoChieu',
      'SoHoChieu',
      'soHc',
      'soDienThoai',
      'SoDienThoai',
      'diaChi',
      'DiaChiChiTiet',
    ];
    for (const key of requiredCsltKeys) {
      expect(REDACT_PATHS).toContain(key);
      expect(REDACT_PATHS).toContain(`*.${key}`);
    }
    expect(REDACT_PATHS).toContain('["x-api-key"]');
    expect(REDACT_PATHS).toContain('["X-Api-Key"]');
    expect(REDACT_PATHS).toContain('*["x-api-key"]');
    expect(REDACT_PATHS).toContain('*["X-Api-Key"]');

    log.info(
      {
        actorUsername: 'staff01',
        csltId: '1000227',
        env: 'demo',
        action: 'declare',
        dryRun: false,
        AccessToken: 'SECRET_CSLT_ACCESS_001',
        RefreshToken: 'SECRET_CSLT_REFRESH_002',
        refresh_token: 'SECRET_QUERY_REFRESH_003',
        access_token: 'SECRET_QUERY_ACCESS_004',
        basicAuthToken: 'Basic SECRET_API1_005',
        basicAuthRefresh: 'Basic SECRET_API23_006',
        hisApiKey: 'SECRET_HIS_KEY_007',
        'x-api-key': 'SECRET_HEADER_LOWER_008',
        'X-Api-Key': 'SECRET_HEADER_TITLE_009',
        caseFields: { hoTen: 'TEST SECRET PERSON', soGiayTo: '075085000999' },
        case_fields_json: '{"hoTen":"TEST SECRET JSON"}',
        anhHoChieuB64: 'B64_PASSPORT_IMAGE_SECRET',
        anhTruocB64: 'B64_FRONT_IMAGE_SECRET',
        anhSauB64: 'B64_BACK_IMAGE_SECRET',
        nested: {
          headers: {
            'x-api-key': 'SECRET_NESTED_APIKEY_010',
            'X-Api-Key': 'SECRET_NESTED_APIKEY_011',
          },
          patient: {
            hoTen: 'TEST NGUYEN VAN SECRET',
            TenBenhNhan: 'TEST HIS PATIENT SECRET',
            soGiayTo: '075085000777',
            soHoChieu: 'TESTP999888',
            soHc: 'TESTHC777666',
            soDienThoai: '0909888777',
            diaChi: '123 Duong Bi Mat',
            DiaChiChiTiet: '456 Duong Bi Mat HIS',
          },
        },
      },
      'test cslt redact',
    );

    const raw = mem.getRawOutput();
    const forbidden = [
      'SECRET_CSLT_ACCESS_001',
      'SECRET_CSLT_REFRESH_002',
      'SECRET_QUERY_REFRESH_003',
      'SECRET_QUERY_ACCESS_004',
      'SECRET_API1_005',
      'SECRET_API23_006',
      'SECRET_HIS_KEY_007',
      'SECRET_HEADER_LOWER_008',
      'SECRET_HEADER_TITLE_009',
      'SECRET_NESTED_APIKEY_010',
      'SECRET_NESTED_APIKEY_011',
      'TEST SECRET PERSON',
      '075085000999',
      'TEST SECRET JSON',
      'B64_PASSPORT_IMAGE_SECRET',
      'B64_FRONT_IMAGE_SECRET',
      'B64_BACK_IMAGE_SECRET',
      'TEST NGUYEN VAN SECRET',
      'TEST HIS PATIENT SECRET',
      '075085000777',
      'TESTP999888',
      'TESTHC777666',
      '0909888777',
      '123 Duong Bi Mat',
      '456 Duong Bi Mat HIS',
    ];
    for (const secret of forbidden) {
      expect(raw).not.toContain(secret);
    }

    const entry = mem.getParsedLines()[0] as Record<string, unknown>;
    expect(entry.actorUsername).toBe('staff01');
    expect(entry.csltId).toBe('1000227');
    expect(entry.env).toBe('demo');
    expect(entry.AccessToken).toBe('[Redacted]');
    expect(entry.RefreshToken).toBe('[Redacted]');
    expect(entry['x-api-key']).toBe('[Redacted]');
    expect(entry['X-Api-Key']).toBe('[Redacted]');
    expect(entry.caseFields).toBe('[Redacted]');
  });

  it('che toàn bộ các thẻ PII GKSK viết hoa (HOTEN, SOCMND_PASSPORT, NONGDOCON, MATUY, LYDO, TINHTRANGBENH)', () => {
    const mem = createMemoryStream();
    const log = createLogger({ level: 'info', destination: mem.stream });

    log.info(
      {
        HOTEN: 'PII_TOP_HOTEN',
        SOCMND_PASSPORT: 'PII_TOP_CCCD',
        nested: {
          NONGDOCON: '0.45',
          MATUY: '1',
          LYDO: 'PII_SECRET_REASON',
          TINHTRANGBENH: 'PII_SECRET_DIAGNOSIS',
          BACSYKETLUAN: 'PII_SECRET_DOCTOR',
        },
        safeSo: 'TEST.75001.1',
      },
      'test uppercase gksk pii redact',
    );

    const raw = mem.getRawOutput();
    for (const secret of [
      'PII_TOP_HOTEN',
      'PII_TOP_CCCD',
      '0.45',
      'PII_SECRET_REASON',
      'PII_SECRET_DIAGNOSIS',
      'PII_SECRET_DOCTOR',
    ]) {
      expect(raw).not.toContain(secret);
    }

    const entry = mem.getParsedLines()[0] as {
      HOTEN: unknown;
      SOCMND_PASSPORT: unknown;
      safeSo: unknown;
      nested: Record<string, unknown>;
    };
    expect(entry.HOTEN).toBe('[Redacted]');
    expect(entry.SOCMND_PASSPORT).toBe('[Redacted]');
    expect(entry.nested.NONGDOCON).toBe('[Redacted]');
    expect(entry.nested.MATUY).toBe('[Redacted]');
    expect(entry.nested.LYDO).toBe('[Redacted]');
    expect(entry.nested.TINHTRANGBENH).toBe('[Redacted]');
    expect(entry.safeSo).toBe('TEST.75001.1');
  });
});
