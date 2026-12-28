import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createMockGkskApp,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
  DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
} from './app.js';

function todayVnYmd(): string {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

describe('tools/mock-gksk-api — Mock HIS & 13 API CSLT v1.5', () => {
  let server: Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createMockGkskApp({
      defaultTimeoutMs: 120,
      cslt: {
        hisApiKey: 'test-mock-his-key-01',
        requireHisApiKey: true,
      },
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(async () => {
    await fetch(`${baseUrl}/__mock/reset`, { method: 'POST' });
  });

  it('POST /api/baocaobv/soluutru hỗ trợ khoa_id=0|null, qt=291|0, kiểm X-Api-Key và trả dữ liệu giả TESTBA*', async () => {
    const unauthRes = await fetch(`${baseUrl}/api/baocaobv/soluutru`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tungay: '20261225',
        TuNgay: '20261225',
        denngay: '20261226',
        DenNgay: '20261226',
        khoa_id: 0,
        qt: 291,
      }),
    });
    expect(unauthRes.status).toBe(401);

    const vnAllRes = await fetch(`${baseUrl}/api/baocaobv/soluutru`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': 'test-mock-his-key-01',
        'X-Report-User': 'thangnh',
      },
      body: JSON.stringify({
        tungay: '20261225',
        TuNgay: '20261225',
        denngay: '20261226',
        DenNgay: '20261226',
        khoa_id: 0,
        qt: 291,
      }),
    });
    expect(vnAllRes.status).toBe(200);
    const vnRows = (await vnAllRes.json()) as Array<Record<string, unknown>>;
    expect(vnRows.length).toBeGreaterThanOrEqual(3);
    expect(vnRows.every((r) => String(r.SoBenhAn).startsWith('TESTBA'))).toBe(true);
    expect(vnRows.some((r) => r.GioiTinh === '0')).toBe(true);
    expect(vnRows.some((r) => r.GioiTinh === '1')).toBe(true);

    const nnNullKhoaRes = await fetch(`${baseUrl}/api/baocaobv/soluutru`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': 'test-mock-his-key-01',
      },
      body: JSON.stringify({
        tungay: '20261225',
        TuNgay: '20261225',
        denngay: '20261226',
        DenNgay: '20261226',
        khoa_id: null,
        qt: 0,
      }),
    });
    expect(nnNullKhoaRes.status).toBe(200);
    const nnRows = (await nnNullKhoaRes.json()) as Array<Record<string, unknown>>;
    expect(nnRows.length).toBe(2);
    expect(nnRows[0]?.SoBenhAn).toBe('TESTBANN0001');

    const badQtRes = await fetch(`${baseUrl}/api/baocaobv/soluutru`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': 'test-mock-his-key-01',
      },
      body: JSON.stringify({
        tungay: '20261225',
        denngay: '20261226',
        khoa_id: 0,
        qt: 999,
      }),
    });
    expect(badQtRes.status).toBe(400);
  });

  it('Tách biệt nghiêm ngặt 2 khóa Basic Auth (API 1 ≠ API 2/3) và cấm log query token ở /__mock/cslt/state', async () => {
    const form = new URLSearchParams({
      username: 'test_cslt',
      password: 'mock',
      'grant-type': 'api_cslt',
    });

    // Dùng nhầm khóa API 2/3 cho API 1 -> 401
    const wrongBasic1 = await fetch(`${baseUrl}/authorization-service/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    expect(wrongBasic1.status).toBe(401);

    // Đúng khóa API 1 -> 200
    const ok1 = await fetch(`${baseUrl}/authorization-service/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    expect(ok1.status).toBe(200);
    const body1 = (await ok1.json()) as {
      code: string;
      data: { AccessToken: string; RefreshToken: string };
    };
    expect(body1.code).toBe('200');

    // Dùng nhầm khóa API 1 cho API 2 -> 401
    const wrongBasic2 = await fetch(
      `${baseUrl}/authorization-service/oauth/refresh-token?refresh_token=${encodeURIComponent(body1.data.RefreshToken)}`,
      {
        method: 'POST',
        headers: { Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN },
      },
    );
    expect(wrongBasic2.status).toBe(401);

    // Đúng khóa API 2 -> 200
    const ok2 = await fetch(
      `${baseUrl}/authorization-service/oauth/refresh-token?refresh_token=${encodeURIComponent(body1.data.RefreshToken)}`,
      {
        method: 'POST',
        headers: { Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH },
      },
    );
    expect(ok2.status).toBe(200);
    const body2 = (await ok2.json()) as {
      data: { AccessToken: string; RefreshToken: string };
    };

    // Dùng nhầm khóa API 1 cho API 3 -> 401
    const wrongBasic3 = await fetch(
      `${baseUrl}/authorization-service/oauth/revoke?access_token=${encodeURIComponent(body2.data.AccessToken)}`,
      {
        method: 'DELETE',
        headers: { Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN },
      },
    );
    expect(wrongBasic3.status).toBe(401);

    // Đúng khóa API 3 -> 200
    const ok3 = await fetch(
      `${baseUrl}/authorization-service/oauth/revoke?access_token=${encodeURIComponent(body2.data.AccessToken)}`,
      {
        method: 'DELETE',
        headers: { Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH },
      },
    );
    expect(ok3.status).toBe(200);

    // State log của mock không chứa token hay query string
    const stateText = await (await fetch(`${baseUrl}/__mock/cslt/state`)).text();
    expect(stateText).not.toContain(body1.data.RefreshToken);
    expect(stateText).not.toContain(body2.data.AccessToken);
    expect(stateText).not.toContain('refresh_token=');
    expect(stateText).not.toContain('access_token=');
  });

  it('Kiểm chặt soHoChieu ở API 4 và soHc ở API 13, chặn trường nội bộ SoBenhAn', async () => {
    const tokenRes = await fetch(`${baseUrl}/authorization-service/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        username: 'test_cslt',
        password: 'mock',
        'grant-type': 'api_cslt',
      }).toString(),
    });
    const accessToken = ((await tokenRes.json()) as { data: { AccessToken: string } }).data
      .AccessToken;
    const today = todayVnYmd();

    // API 4 gửi nhầm soHc -> 400
    const badApi4 = await fetch(`${baseUrl}/client-service/kbtt/kbtt-3th`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        {
          hoTen: 'TEST JOHN',
          quocTich: 'USA',
          soHc: 'TESTP001',
          gioiTinh: 'M',
          loaiNgayThangNamSinh: 'D',
          ngayThangNamSinhStr: '1990-01-01',
          ngayDenCsltStr: `${today} 08:00:00`,
          ngayDiDuKienStr: `${today} 20:00:00`,
          soPhong: 'P101',
          thoiHanTamTruStr: '2027-06-30 23:59:59',
        },
      ]),
    });
    expect(badApi4.status).toBe(400);

    // API 4 gửi đúng soHoChieu -> 200
    const okApi4 = await fetch(`${baseUrl}/client-service/kbtt/kbtt-3th`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        {
          hoTen: 'TEST JOHN',
          quocTich: 'USA',
          soHoChieu: 'TESTP001',
          gioiTinh: 'M',
          loaiNgayThangNamSinh: 'D',
          ngayThangNamSinhStr: '1990-01-01',
          ngayDenCsltStr: `${today} 08:00:00`,
          ngayDiDuKienStr: `${today} 20:00:00`,
          soPhong: 'P101',
          thoiHanTamTruStr: '2027-06-30 23:59:59',
        },
      ]),
    });
    expect(okApi4.status).toBe(200);

    // API 13 gửi nhầm soHoChieu -> 400
    const badApi13 = await fetch(
      `${baseUrl}/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          {
            loai: 'TS',
            soHoChieu: 'TESTP001',
            quocTich: 'USA',
          },
        ]),
      },
    );
    expect(badApi13.status).toBe(400);

    // API 13 gửi đúng soHc -> 200
    const okApi13 = await fetch(
      `${baseUrl}/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          {
            loai: 'TS',
            soHc: 'TESTP001',
            quocTich: 'USA',
          },
        ]),
      },
    );
    expect(okApi13.status).toBe(200);

    // API 5 chặn SoBenhAn rò rỉ
    const leakApi5 = await fetch(`${baseUrl}/client-service/kbtt-vn/kbtt-3th`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        {
          SoBenhAn: 'TESTBA999',
          hoTen: 'TEST AN',
          gioiTinh: 'M',
          ngayThangNamSinhStr: '1990-01-01',
          ngayDenCsltStr: `${today} 08:00:00`,
          ngayDiDuKienStr: `${today} 20:00:00`,
          soPhong: 'P101',
          lyDoCuTru: 18,
          loaiGiayTo: 1,
          soGiayTo: '075090000111',
        },
      ]),
    });
    expect(leakApi5.status).toBe(400);
  });
});
