import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';

/** Khóa Basic Auth GIẢ mặc định dành riêng cho Mock API 1 (OAuth Token) — KHÔNG phải bí mật thật. */
export const DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN = `Basic ${Buffer.from(
  'MOCK_CSLT_TOKEN_CLIENT:mock-token-secret',
  'utf8',
).toString('base64')}`;

/** Khóa Basic Auth GIẢ mặc định dành riêng cho Mock API 2 (Refresh) & API 3 (Revoke) — khác API 1. */
export const DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH = `Basic ${Buffer.from(
  'MOCK_CSLT_REFRESH_CLIENT:mock-refresh-secret',
  'utf8',
).toString('base64')}`;

export const DEFAULT_MOCK_CSLT_AUTHORITIES = ['kbtt:create-3th', 'CLIENT_API_CSLT'] as const;

export type CsltMockFailTarget =
  | 'any'
  | 'token'
  | 'refresh'
  | 'revoke'
  | 'declare-nn'
  | 'declare-vn'
  | 'checkout-vn'
  | 'checkout-nn'
  | 'catalog';

export type CsltMockFailMode =
  | 'timeout'
  | '500'
  | '502'
  | '401'
  | '400-http'
  | '400-biz-200'
  | 'bad-item-in-batch';

export interface CsltMockFailRule {
  target: CsltMockFailTarget;
  mode: CsltMockFailMode;
  count: number;
  timeoutMs: number;
  message?: string;
  badMatchValue?: string;
}

export type HisMockFailMode = 'timeout' | '500' | '401' | '400';

export interface HisMockFailRule {
  mode: HisMockFailMode;
  count: number;
  timeoutMs: number;
}

export interface CsltMockAccount {
  username: string;
  password: string;
  authorities: string[];
  csltId: string;
  csltKhuVuc: number;
  csltDonVi: number;
  maTTCuaCslt: string;
  maPxCuaCslt: string;
  isCsltChinh: boolean;
  /** Cho phép test giả lập token sắp hết hạn (`Exp - nowSec <= 60`). */
  tokenTtlSec?: number;
}

export interface CsltMockRequestLog {
  method: string;
  /** Chỉ lưu path tĩnh — TUYỆT ĐỐI không lưu query string chứa token! */
  path: string;
  timestampMs: number;
  httpStatus?: number;
  apiCode?: string;
  hasRefreshTokenQuery?: boolean;
  hasAccessTokenQuery?: boolean;
  maTT?: string;
  batchSize?: number;
  note?: string;
}

export interface MockCsltStoredRecord {
  qt: 291 | 0;
  docKey: string;
  docNumber: string;
  loaiGiayTo?: number;
  quocTich?: string;
  ngayDenCsltStr: string;
  ngayDiDuKienStr: string;
  thoiHanTamTruStr: string;
  status: 'sent' | 'extended' | 'checked_out';
  lastUpdatedAtMs: number;
}

export interface CsltMockOptions {
  basicAuthToken?: string;
  basicAuthRefresh?: string;
  hisApiKey?: string;
  requireHisApiKey?: boolean;
  defaultTokenTtlSec?: number;
  defaultTimeoutMs?: number;
  accounts?: CsltMockAccount[];
}

interface CsltTokenSession {
  accessToken: string;
  refreshToken: string;
  account: CsltMockAccount;
  exp: number;
  issuedAtMs: number;
}

interface MockHisRow {
  khoaId: number;
  payload: Record<string, unknown>;
}

const DATETIME_REGEX = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ALNUM_REGEX = /^[A-Za-z0-9]+$/;
const FORBIDDEN_INTERNAL_FIELDS = new Set([
  'soBenhAn',
  'SoBenhAn',
  'recordKey',
  'RecordKey',
  'portalStatus',
  'PortalStatus',
]);

function normalizeBasicHeader(raw?: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return '';
  }
  const match = /^Basic\s+(.+)$/i.exec(trimmed);
  if (match?.[1]) {
    return `Basic ${match[1].trim()}`;
  }
  return `Basic ${trimmed}`;
}

function getVietnamTodayYmd(nowMs: number = Date.now()): string {
  const vn = new Date(nowMs + 7 * 3600 * 1000);
  return vn.toISOString().slice(0, 10);
}

function addCalendarDaysYmd(ymd: string, days: number): string {
  const [yStr, mStr, dStr] = ymd.split('-');
  const y = Number.parseInt(yStr ?? '0', 10);
  const m = Number.parseInt(mStr ?? '0', 10);
  const d = Number.parseInt(dStr ?? '0', 10);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

function buildDefaultCsltAccounts(): CsltMockAccount[] {
  return [
    {
      username: 'demo_tich_hop',
      password: 'Demo@#$12345',
      authorities: [...DEFAULT_MOCK_CSLT_AUTHORITIES],
      csltId: '1000227',
      csltKhuVuc: 86,
      csltDonVi: 1332,
      maTTCuaCslt: '101',
      maPxCuaCslt: '101900256',
      isCsltChinh: true,
    },
    {
      username: 'test_cslt',
      password: 'mock',
      authorities: [...DEFAULT_MOCK_CSLT_AUTHORITIES],
      csltId: '1000227',
      csltKhuVuc: 86,
      csltDonVi: 1332,
      maTTCuaCslt: '713',
      maPxCuaCslt: '713926104',
      isCsltChinh: true,
    },
    {
      username: 'test_cslt_2',
      password: 'mock',
      authorities: [...DEFAULT_MOCK_CSLT_AUTHORITIES],
      csltId: '1000228',
      csltKhuVuc: 86,
      csltDonVi: 1332,
      maTTCuaCslt: '713',
      maPxCuaCslt: '713926104',
      isCsltChinh: false,
    },
    {
      username: 'test_cslt_noperm',
      password: 'mock',
      authorities: ['CLIENT_API_CSLT'],
      csltId: '1000229',
      csltKhuVuc: 86,
      csltDonVi: 1332,
      maTTCuaCslt: '713',
      maPxCuaCslt: '713926104',
      isCsltChinh: true,
    },
    {
      username: 'test_cslt_short_ttl',
      password: 'mock',
      authorities: [...DEFAULT_MOCK_CSLT_AUTHORITIES],
      csltId: '1000227',
      csltKhuVuc: 86,
      csltDonVi: 1332,
      maTTCuaCslt: '713',
      maPxCuaCslt: '713926104',
      isCsltChinh: true,
      tokenTtlSec: 30,
    },
  ];
}

// Dữ liệu giả HIS 100% TESTBA* / TEST* bám sát docs/reference/his_soluutru_sample.json
const MOCK_HIS_VN_ROWS: readonly MockHisRow[] = [
  {
    khoaId: 22,
    payload: {
      SoBenhAn: 'TESTBA260001',
      TenBenhNhan: 'TEST NGUYEN VAN AN',
      NamSinh: '1985-04-12',
      GioiTinh: '0',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      TenGT: '',
      SoGiayTo: '075085000111',
      SoDienThoai: '0900000111',
      LoaiCuTru: 'Thường trú',
      Tinh: '75',
      Xa: '26104',
      DiaChiChiTiet: '123 Duong Mau TEST',
      TuNgay: '2026-12-25 08:15:00',
      DenNgay: '2026-12-28 16:00:00',
      Khoa: 'Khoa Nội tổng hợp',
      LyDoLuuTru: 'Chữa bệnh',
      NhapLyDo: '',
      GhiChu: 'Du lieu gia day du (GioiTinh=0 -> Nam)',
    },
  },
  {
    khoaId: 20,
    payload: {
      SoBenhAn: 'TESTBA260002',
      TenBenhNhan: 'TEST TRAN THI BINH',
      NamSinh: '1992-10-20',
      GioiTinh: '1',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      TenGT: '',
      SoGiayTo: '075192000222',
      SoDienThoai: '0900000222',
      LoaiCuTru: 'Tạm trú',
      Tinh: '75',
      Xa: '26104',
      DiaChiChiTiet: '456 Duong Mau TEST',
      TuNgay: '2026-12-25 10:30:00',
      DenNgay: '',
      Khoa: 'Khoa Ngoại tổng hợp',
      LyDoLuuTru: '',
      NhapLyDo: '',
      GhiChu: 'BN dang nam vien, trong DenNgay (GioiTinh=1 -> Nu)',
    },
  },
  {
    khoaId: 286,
    payload: {
      SoBenhAn: 'TESTBA260003',
      TenBenhNhan: 'TEST LE MINH CUONG',
      NamSinh: '1978-07-05',
      GioiTinh: 0,
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      TenGT: '',
      SoGiayTo: '075078000333',
      SoDienThoai: '0900000333',
      LoaiCuTru: 'Thường trú',
      Tinh: '75',
      Xa: '26104',
      DiaChiChiTiet: '789 Duong Mau TEST',
      TuNgay: '2026-12-26 07:45:00',
      DenNgay: '2026-12-30 12:00:00',
      Khoa: 'Khoa Cấp cứu',
      LyDoLuuTru: 'Chữa bệnh',
      NhapLyDo: '',
      GhiChu: 'Du lieu gia so GioiTinh=0 (number -> Nam)',
    },
  },
];

const MOCK_HIS_FOREIGN_ROWS: readonly MockHisRow[] = [
  {
    khoaId: 286,
    payload: {
      SoBenhAn: 'TESTBANN0001',
      TenBenhNhan: 'TEST JOHN SAMPLE',
      NamSinh: '1988-03-12',
      GioiTinh: 'Nam',
      QuocTich: 'USA',
      SoHoChieu: 'TESTP88123',
      Khoa: 'Khoa Cấp cứu',
      TuNgay: '2026-12-25 09:15:00',
      DenNgay: '2026-12-29 12:00:00',
      NgayTraPhong: '2026-12-29 12:00:00',
      NgaySinhDungDen: 'D',
      TamTruDen: '2027-01-30 23:59:59',
    },
  },
  {
    khoaId: 22,
    payload: {
      SoBenhAn: 'TESTBANN0002',
      TenBenhNhan: 'TEST MARIA EXAMPLE',
      NamSinh: '1985',
      GioiTinh: 'Nữ',
      QuocTich: 'DEU',
      SoHoChieu: '',
      SoGiayTo: 'TESTC12345',
      Khoa: 'Khoa Nội tổng hợp',
      TuNgay: '2026-12-25',
      DenNgay: '2026-12-27',
      NgayTraPhong: '',
      NgaySinhDungDen: '',
      TamTruDen: '',
    },
  },
];

const MOCK_NATIONALITIES = [
  { maQT: 'VNM', tenQT: 'Việt Nam', tenQTEn: 'VIET NAM' },
  { maQT: 'USA', tenQT: 'Hoa Kỳ', tenQTEn: 'UNITED STATES' },
  { maQT: 'RUS', tenQT: 'Nga', tenQTEn: 'RUSSIA' },
  { maQT: 'D', tenQT: 'Đức', tenQTEn: 'GERMANY' },
  { maQT: 'GBR', tenQT: 'Anh', tenQTEn: 'UNITED KINGDOM' },
  { maQT: 'JPN', tenQT: 'Nhật Bản', tenQTEn: 'JAPAN' },
  { maQT: 'KOR', tenQT: 'Hàn Quốc', tenQTEn: 'SOUTH KOREA' },
  { maQT: 'CHN', tenQT: 'Trung Quốc', tenQTEn: 'CHINA' },
  { maQT: 'FRA', tenQT: 'Pháp', tenQTEn: 'FRANCE' },
  { maQT: 'SC-', tenQT: 'Scotland', tenQTEn: 'SCOTLAND' },
];

const MOCK_PROVINCES = [
  { maTT: '101', tenTT: 'TP. Hà Nội', tenTTEn: 'HA NOI', maTTChu: 'HN' },
  { maTT: '103', tenTT: 'TP. Hải Phòng', tenTTEn: 'HAI PHONG', maTTChu: 'HP' },
  { maTT: '223', tenTT: 'Bắc Ninh', tenTTEn: 'BAC NINH', maTTChu: 'BN' },
  { maTT: '501', tenTT: 'TP. Đà Nẵng', tenTTEn: 'DA NANG', maTTChu: 'DN' },
  { maTT: '701', tenTT: 'TP. Hồ Chí Minh', tenTTEn: 'HO CHI MINH', maTTChu: 'HCM' },
  { maTT: '709', tenTT: 'Tây Ninh', tenTTEn: 'TAY NINH', maTTChu: 'TN' },
  { maTT: '713', tenTT: 'Đồng Nai', tenTTEn: 'DONG NAI', maTTChu: 'DNA' },
  { maTT: '805', tenTT: 'An Giang', tenTTEn: 'AN GIANG', maTTChu: 'AG' },
];

const MOCK_WARDS_BY_MATT: Readonly<
  Record<
    string,
    Array<{ maPhuongXa: string; tenPhuongXa: string; tenPhuongXaEn: string; trucThuocTinh: string }>
  >
> = {
  '101': [
    {
      maPhuongXa: '101900256',
      tenPhuongXa: 'Phường Hoàn Kiếm',
      tenPhuongXaEn: 'HOAN KIEM WARD',
      trucThuocTinh: '101',
    },
    {
      maPhuongXa: '101900319',
      tenPhuongXa: 'Phường Ba Đình',
      tenPhuongXaEn: 'BA DINH WARD',
      trucThuocTinh: '101',
    },
  ],
  '223': [
    {
      maPhuongXa: '223907210',
      tenPhuongXa: 'Phường Bắc Giang',
      tenPhuongXaEn: 'BAC GIANG WARD',
      trucThuocTinh: '223',
    },
  ],
  '713': [
    {
      maPhuongXa: '713926104',
      tenPhuongXa: 'Phường Biên Hòa',
      tenPhuongXaEn: 'BIEN HOA WARD',
      trucThuocTinh: '713',
    },
    {
      maPhuongXa: '713926105',
      tenPhuongXa: 'Phường Long Bình',
      tenPhuongXaEn: 'LONG BINH WARD',
      trucThuocTinh: '713',
    },
  ],
};

const MOCK_STAY_REASONS = [
  { id: 1, name: 'Du lịch' },
  { id: 2, name: 'Công tác' },
  { id: 3, name: 'Học tập' },
  { id: 4, name: 'Thăm viếng' },
  { id: 5, name: 'Hội nghị' },
  { id: 6, name: 'Thăm thân' },
  { id: 7, name: 'Từ thiện' },
  { id: 18, name: 'Chữa bệnh' },
  { id: 19, name: 'Lao động' },
  { id: 20, name: 'Mục đích khác' },
];

const MOCK_DOC_TYPES = [
  { id: 1, name: 'Thẻ CCCD' },
  { id: 2, name: 'Thẻ CMND' },
  { id: 3, name: 'Giấy phép lái xe' },
  { id: 4, name: 'Hộ chiếu' },
  { id: 5, name: 'Giấy khai sinh' },
  { id: 6, name: 'Thẻ BHYT' },
  { id: 7, name: 'Thông báo số định danh cá nhân' },
  { id: 8, name: 'Thẻ Căn Cước' },
];

const MOCK_RESIDENCE_TYPES = [
  { id: 1, name: 'Thường trú' },
  { id: 2, name: 'Tạm trú' },
  { id: 3, name: 'Khác' },
];

function extractBearer(req: Request): string | null {
  const auth = req.header('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return match?.[1]?.trim() ?? null;
}

function hasForbiddenInternalKey(obj: Record<string, unknown>): string | null {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_INTERNAL_FIELDS.has(key)) {
      return key;
    }
  }
  return null;
}

function validateVnDocFormat(loaiGiayTo: number, soGiayTo: string): string | null {
  if (!ALNUM_REGEX.test(soGiayTo)) {
    return 'Số giấy tờ không được chứa khoảng trắng hoặc ký tự đặc biệt';
  }
  if ((loaiGiayTo === 1 || loaiGiayTo === 8) && !/^\d{12}$/.test(soGiayTo)) {
    return 'Thẻ CCCD phải gồm đúng 12 chữ số';
  }
  if (loaiGiayTo === 2 && !/^(\d{9}|\d{12})$/.test(soGiayTo)) {
    return 'Thẻ CMND phải gồm 9 hoặc 12 chữ số';
  }
  if ((loaiGiayTo === 3 || loaiGiayTo === 6) && soGiayTo.length > 20) {
    return 'Số giấy tờ tối đa 20 ký tự';
  }
  if (loaiGiayTo === 4 && soGiayTo.length > 10) {
    return 'Hộ chiếu VN tối đa 10 ký tự';
  }
  return null;
}

export interface MountedCsltMockController {
  reset(): void;
}

/**
 * Gắn Mock API HIS/C# (`POST /api/baocaobv/soluutru`) và đầy đủ 13 API CSLT Bộ Công An v1.5
 * vào ứng dụng Express `mock-gksk-api`. Độc lập 100% với `server/`.
 */
export function mountCsltAndHisMockRoutes(
  app: Express,
  options: CsltMockOptions = {},
): MountedCsltMockController {
  const initialBasicAuthToken = normalizeBasicHeader(
    options.basicAuthToken ??
      process.env.MOCK_CSLT_BASIC_AUTH_TOKEN ??
      process.env.CSLT_BASIC_AUTH_TOKEN ??
      DEFAULT_MOCK_CSLT_BASIC_AUTH_TOKEN,
  );
  const initialBasicAuthRefresh = normalizeBasicHeader(
    options.basicAuthRefresh ??
      process.env.MOCK_CSLT_BASIC_AUTH_REFRESH ??
      process.env.CSLT_BASIC_AUTH_REFRESH ??
      DEFAULT_MOCK_CSLT_BASIC_AUTH_REFRESH,
  );
  const initialHisApiKey = (
    options.hisApiKey ??
    process.env.MOCK_HIS_API_KEY ??
    process.env.HIS_API_KEY ??
    ''
  ).trim();
  const initialRequireHisApiKey =
    options.requireHisApiKey ?? initialHisApiKey.length > 0;
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 1500;
  const initialDefaultTokenTtlSec = options.defaultTokenTtlSec ?? 3600;

  const accounts = new Map<string, CsltMockAccount>();
  for (const acc of options.accounts ?? buildDefaultCsltAccounts()) {
    accounts.set(acc.username, { ...acc, authorities: [...acc.authorities] });
  }

  let hisApiKey = initialHisApiKey;
  let requireHisApiKey = initialRequireHisApiKey;
  let hisResponseShape: 'array' | 'Data' | 'data' = 'array';
  let defaultTokenTtlSec = initialDefaultTokenTtlSec;
  let csltFailRule: CsltMockFailRule | null = null;
  let hisFailRule: HisMockFailRule | null = null;

  const sessionsByAccess = new Map<string, CsltTokenSession>();
  const accessByRefresh = new Map<string, string>();
  const vnRecords = new Map<string, MockCsltStoredRecord>();
  const foreignRecords = new Map<string, MockCsltStoredRecord>();
  const requestLog: CsltMockRequestLog[] = [];
  let tokenCallCount = 0;
  let refreshCallCount = 0;
  let revokeCallCount = 0;
  let hisCallCount = 0;
  let lastCatalogHitCount = 0;
  let lastHisHeaders: { hasApiKey: boolean; reportUser: string | null } | null = null;
  let lastHisBody: Record<string, unknown> | null = null;
  const lastApi4Keys = new Set<string>();
  const lastApi13Keys = new Set<string>();

  function reset(): void {
    hisApiKey = initialHisApiKey;
    requireHisApiKey = initialRequireHisApiKey;
    hisResponseShape = 'array';
    defaultTokenTtlSec = initialDefaultTokenTtlSec;
    csltFailRule = null;
    hisFailRule = null;
    sessionsByAccess.clear();
    accessByRefresh.clear();
    vnRecords.clear();
    foreignRecords.clear();
    requestLog.length = 0;
    tokenCallCount = 0;
    refreshCallCount = 0;
    revokeCallCount = 0;
    hisCallCount = 0;
    lastCatalogHitCount = 0;
    lastHisHeaders = null;
    lastHisBody = null;
    lastApi4Keys.clear();
    lastApi13Keys.clear();
  }

  function peekCsltFail(target: CsltMockFailTarget): CsltMockFailRule | null {
    if (!csltFailRule || csltFailRule.count <= 0) {
      return null;
    }
    if (csltFailRule.target !== 'any' && csltFailRule.target !== target) {
      return null;
    }
    return { ...csltFailRule };
  }

  function decrementCsltFail(): void {
    if (!csltFailRule) {
      return;
    }
    csltFailRule.count -= 1;
    if (csltFailRule.count <= 0) {
      csltFailRule = null;
    }
  }

  function consumeHisFail(): HisMockFailRule | null {
    if (!hisFailRule || hisFailRule.count <= 0) {
      return null;
    }
    const snapshot: HisMockFailRule = { ...hisFailRule };
    hisFailRule.count -= 1;
    if (hisFailRule.count <= 0) {
      hisFailRule = null;
    }
    return snapshot;
  }

  function applyFailEffect(
    req: Request,
    res: Response,
    target: CsltMockFailTarget,
    staticPath: string,
    batchItems?: unknown[],
  ): boolean {
    const rule = peekCsltFail(target);
    if (!rule) {
      return false;
    }

    if (rule.mode === 'timeout') {
      decrementCsltFail();
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        note: `mock_fail_timeout_${rule.timeoutMs}ms`,
      });
      const timer = setTimeout(() => {
        if (!res.headersSent) {
          res.socket?.destroy();
        }
      }, rule.timeoutMs);
      req.on('close', () => clearTimeout(timer));
      return true;
    }

    if (rule.mode === '500' || rule.mode === '502') {
      decrementCsltFail();
      const codeNum = rule.mode === '502' ? 502 : 500;
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: codeNum,
        apiCode: String(codeNum),
        note: `mock_fail_${codeNum}`,
      });
      res.status(codeNum).json({
        code: String(codeNum),
        message: rule.message ?? `Lỗi hệ thống cổng CSLT giả lập (${codeNum})`,
        data: null,
      });
      return true;
    }

    if (rule.mode === '401') {
      decrementCsltFail();
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 401,
        apiCode: '401',
        note: 'mock_fail_401',
      });
      res.status(401).json({
        code: '401',
        message: rule.message ?? 'AccessToken hết hạn hoặc không hợp lệ (mock 401)',
        data: null,
      });
      return true;
    }

    if (rule.mode === '400-http') {
      decrementCsltFail();
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 400,
        apiCode: '400',
        note: 'mock_fail_400_http',
      });
      res.status(400).json({
        code: '400',
        message: rule.message ?? 'Bản khai báo 1: Lỗi nghiệp vụ giả lập (HTTP 400)',
        data: null,
      });
      return true;
    }

    if (rule.mode === '400-biz-200') {
      decrementCsltFail();
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 200,
        apiCode: '400',
        note: 'mock_fail_400_biz_in_http_200',
      });
      res.status(200).json({
        code: '400',
        message: rule.message ?? 'Bản khai báo 1: Lỗi nghiệp vụ trả trong HTTP 200',
        data: null,
      });
      return true;
    }

    if (rule.mode === 'bad-item-in-batch' && rule.badMatchValue && Array.isArray(batchItems)) {
      const needle = rule.badMatchValue.toUpperCase();
      const hitIdx = batchItems.findIndex((raw) =>
        JSON.stringify(raw).toUpperCase().includes(needle),
      );
      if (hitIdx >= 0) {
        decrementCsltFail();
        requestLog.push({
          method: req.method,
          path: staticPath,
          timestampMs: Date.now(),
          httpStatus: 400,
          apiCode: '400',
          batchSize: batchItems.length,
          note: `mock_fail_bad_item_idx_${hitIdx + 1}`,
        });
        res.status(400).json({
          code: '400',
          message:
            rule.message ?? `Bản khai báo ${hitIdx + 1}: Lỗi dữ liệu giả lập cho bản ghi`,
          data: null,
        });
        return true;
      }
      return false;
    }

    return false;
  }

  function requireBearerSession(
    req: Request,
    res: Response,
    staticPath: string,
  ): CsltTokenSession | null {
    const token = extractBearer(req);
    const session = token ? sessionsByAccess.get(token) : undefined;
    const nowSec = Math.floor(Date.now() / 1000);

    if (!session || session.exp <= nowSec) {
      if (session) {
        sessionsByAccess.delete(session.accessToken);
        accessByRefresh.delete(session.refreshToken);
      }
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 401,
        apiCode: '401',
        note: 'invalid_or_expired_bearer',
      });
      res.status(401).json({
        code: '401',
        message: 'AccessToken không hợp lệ hoặc đã hết hạn',
        data: null,
      });
      return null;
    }

    if (!session.account.authorities.includes('kbtt:create-3th')) {
      requestLog.push({
        method: req.method,
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 403,
        apiCode: '403',
        note: 'missing_kbtt_create_3th',
      });
      res.status(403).json({
        code: '403',
        message: 'Tài khoản thiếu quyền kbtt:create-3th',
        data: null,
      });
      return null;
    }

    return session;
  }

  // ---------------------------------------------------------------------------
  // Endpoints quản trị Mock HIS & CSLT (/__mock/cslt/*, /__mock/his/*)
  // ---------------------------------------------------------------------------

  app.post('/__mock/cslt/reset', (_req: Request, res: Response) => {
    reset();
    res.status(200).json({ ok: true });
  });

  app.post('/__mock/cslt/config', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      tokenTtlSec?: number;
      hisApiKey?: string;
      requireHisApiKey?: boolean;
      hisResponseShape?: 'array' | 'Data' | 'data';
    };
    if (typeof body.tokenTtlSec === 'number' && Number.isFinite(body.tokenTtlSec)) {
      defaultTokenTtlSec = Math.floor(body.tokenTtlSec);
    }
    if (typeof body.hisApiKey === 'string') {
      hisApiKey = body.hisApiKey.trim();
    }
    if (typeof body.requireHisApiKey === 'boolean') {
      requireHisApiKey = body.requireHisApiKey;
    }
    if (
      body.hisResponseShape === 'array' ||
      body.hisResponseShape === 'Data' ||
      body.hisResponseShape === 'data'
    ) {
      hisResponseShape = body.hisResponseShape;
    }
    res.status(200).json({
      ok: true,
      defaultTokenTtlSec,
      requireHisApiKey,
      hisResponseShape,
    });
  });

  app.post('/__mock/cslt/fail', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      target?: CsltMockFailTarget;
      mode?: CsltMockFailMode | null;
      count?: number;
      timeoutMs?: number;
      message?: string;
      badMatchValue?: string;
    };
    if (!body.mode) {
      csltFailRule = null;
      res.status(200).json({ ok: true, csltFailRule: null });
      return;
    }
    const count =
      typeof body.count === 'number' && Number.isFinite(body.count) && body.count > 0
        ? Math.floor(body.count)
        : 1;
    const timeoutMs =
      typeof body.timeoutMs === 'number' &&
      Number.isFinite(body.timeoutMs) &&
      body.timeoutMs > 0
        ? Math.floor(body.timeoutMs)
        : defaultTimeoutMs;
    csltFailRule = {
      target: body.target ?? 'any',
      mode: body.mode,
      count,
      timeoutMs,
      ...(typeof body.message === 'string' ? { message: body.message } : {}),
      ...(typeof body.badMatchValue === 'string'
        ? { badMatchValue: body.badMatchValue }
        : {}),
    };
    res.status(200).json({ ok: true, csltFailRule });
  });

  app.post('/__mock/his/fail', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      mode?: HisMockFailMode | null;
      count?: number;
      timeoutMs?: number;
    };
    if (!body.mode) {
      hisFailRule = null;
      res.status(200).json({ ok: true, hisFailRule: null });
      return;
    }
    const count =
      typeof body.count === 'number' && Number.isFinite(body.count) && body.count > 0
        ? Math.floor(body.count)
        : 1;
    const timeoutMs =
      typeof body.timeoutMs === 'number' &&
      Number.isFinite(body.timeoutMs) &&
      body.timeoutMs > 0
        ? Math.floor(body.timeoutMs)
        : defaultTimeoutMs;
    hisFailRule = { mode: body.mode, count, timeoutMs };
    res.status(200).json({ ok: true, hisFailRule });
  });

  app.post('/__mock/cslt/seed', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Partial<MockCsltStoredRecord>;
    if (body.qt === 291 && body.docNumber) {
      const key = body.docNumber.trim().toUpperCase();
      vnRecords.set(key, {
        qt: 291,
        docKey: key,
        docNumber: body.docNumber.trim(),
        loaiGiayTo: body.loaiGiayTo ?? 1,
        ngayDenCsltStr: body.ngayDenCsltStr ?? `${getVietnamTodayYmd()} 08:00:00`,
        ngayDiDuKienStr: body.ngayDiDuKienStr ?? `${getVietnamTodayYmd()} 23:59:59`,
        thoiHanTamTruStr: '',
        status: body.status ?? 'sent',
        lastUpdatedAtMs: Date.now(),
      });
      res.status(200).json({ ok: true, docKey: key });
      return;
    }
    if (body.qt === 0 && body.docNumber && body.quocTich) {
      const key = `${body.docNumber.trim().toUpperCase()}|${body.quocTich.trim().toUpperCase()}`;
      foreignRecords.set(key, {
        qt: 0,
        docKey: key,
        docNumber: body.docNumber.trim(),
        quocTich: body.quocTich.trim(),
        ngayDenCsltStr: body.ngayDenCsltStr ?? `${getVietnamTodayYmd()} 08:00:00`,
        ngayDiDuKienStr: body.ngayDiDuKienStr ?? `${getVietnamTodayYmd()} 23:59:59`,
        thoiHanTamTruStr: body.thoiHanTamTruStr ?? '',
        status: body.status ?? 'sent',
        lastUpdatedAtMs: Date.now(),
      });
      res.status(200).json({ ok: true, docKey: key });
      return;
    }
    res.status(400).json({ ok: false, message: 'Dữ liệu seed không hợp lệ' });
  });

  app.get('/__mock/cslt/state', (_req: Request, res: Response) => {
    res.status(200).json({
      activeSessionCount: sessionsByAccess.size,
      tokenCallCount,
      refreshCallCount,
      revokeCallCount,
      hisCallCount,
      lastCatalogHitCount,
      lastHisHeaders,
      lastHisBody,
      lastApi4Keys: Array.from(lastApi4Keys),
      lastApi13Keys: Array.from(lastApi13Keys),
      vnRecords: Array.from(vnRecords.values()),
      foreignRecords: Array.from(foreignRecords.values()),
      requests: requestLog,
    });
  });

  // ---------------------------------------------------------------------------
  // Nguồn HIS/C#: POST /api/baocaobv/soluutru
  // ---------------------------------------------------------------------------

  app.post('/api/baocaobv/soluutru', (req: Request, res: Response) => {
    hisCallCount += 1;
    const rawApiKey = (req.header('x-api-key') ?? '').trim();
    const reportUser = (req.header('x-report-user') ?? '').trim() || null;
    lastHisHeaders = { hasApiKey: rawApiKey.length > 0, reportUser };

    const fail = consumeHisFail();
    if (fail) {
      if (fail.mode === 'timeout') {
        requestLog.push({
          method: 'POST',
          path: '/api/baocaobv/soluutru',
          timestampMs: Date.now(),
          note: `his_fail_timeout_${fail.timeoutMs}ms`,
        });
        const timer = setTimeout(() => {
          if (!res.headersSent) {
            res.socket?.destroy();
          }
        }, fail.timeoutMs);
        req.on('close', () => clearTimeout(timer));
        return;
      }
      const statusNum = fail.mode === '500' ? 500 : fail.mode === '401' ? 401 : 400;
      requestLog.push({
        method: 'POST',
        path: '/api/baocaobv/soluutru',
        timestampMs: Date.now(),
        httpStatus: statusNum,
        note: `his_fail_${fail.mode}`,
      });
      res.status(statusNum).json({
        message: `Giả lập lỗi HIS HTTP ${statusNum}`,
      });
      return;
    }

    if (requireHisApiKey && rawApiKey !== hisApiKey) {
      requestLog.push({
        method: 'POST',
        path: '/api/baocaobv/soluutru',
        timestampMs: Date.now(),
        httpStatus: 401,
        note: 'his_invalid_api_key',
      });
      res.status(401).json({ message: 'X-Api-Key không hợp lệ' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    lastHisBody = {
      tungay: body.tungay,
      TuNgay: body.TuNgay,
      denngay: body.denngay,
      DenNgay: body.DenNgay,
      khoa_id: body.khoa_id,
      qt: body.qt,
    };

    const qtRaw = body.qt;
    if (qtRaw !== 291 && qtRaw !== 0) {
      requestLog.push({
        method: 'POST',
        path: '/api/baocaobv/soluutru',
        timestampMs: Date.now(),
        httpStatus: 400,
        note: 'his_invalid_qt',
      });
      res.status(400).json({ message: 'Tham số qt chỉ chấp nhận 291 (VN) hoặc 0 (NNN)' });
      return;
    }

    const khoaIdRaw = body.khoa_id;
    const isAllDepts =
      khoaIdRaw === 0 || khoaIdRaw === null || khoaIdRaw === undefined;
    const filterKhoaId =
      !isAllDepts && typeof khoaIdRaw === 'number' && Number.isInteger(khoaIdRaw)
        ? khoaIdRaw
        : null;

    if (!isAllDepts && (filterKhoaId === null || filterKhoaId < 0)) {
      res.status(400).json({ message: 'Tham số khoa_id phải là 0, null hoặc số nguyên dương' });
      return;
    }

    const sourceRows = qtRaw === 291 ? MOCK_HIS_VN_ROWS : MOCK_HIS_FOREIGN_ROWS;
    const filtered = (
      isAllDepts ? sourceRows : sourceRows.filter((r) => r.khoaId === filterKhoaId)
    ).map((r) => ({ ...r.payload }));

    requestLog.push({
      method: 'POST',
      path: '/api/baocaobv/soluutru',
      timestampMs: Date.now(),
      httpStatus: 200,
      batchSize: filtered.length,
      note: `his_ok_qt_${qtRaw}_khoa_${isAllDepts ? 'all' : filterKhoaId}`,
    });

    if (hisResponseShape === 'Data') {
      res.status(200).json({ Data: filtered });
      return;
    }
    if (hisResponseShape === 'data') {
      res.status(200).json({ data: filtered });
      return;
    }
    res.status(200).json(filtered);
  });

  // ---------------------------------------------------------------------------
  // API 1 — POST /authorization-service/oauth/token (Basic Auth #1)
  // ---------------------------------------------------------------------------

  app.post(
    '/authorization-service/oauth/token',
    express.urlencoded({ extended: false }),
    (req: Request, res: Response) => {
      tokenCallCount += 1;
      if (applyFailEffect(req, res, 'token', '/authorization-service/oauth/token')) {
        return;
      }

      const authHeader = normalizeBasicHeader(req.header('authorization'));
      if (!authHeader || authHeader !== initialBasicAuthToken) {
        requestLog.push({
          method: 'POST',
          path: '/authorization-service/oauth/token',
          timestampMs: Date.now(),
          httpStatus: 401,
          apiCode: '401',
          note: 'invalid_basic_auth_token',
        });
        res.status(401).json({
          code: '401',
          message: 'Sai khóa Basic Auth cho API 1 (oauth/token)',
          data: null,
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const grantType = typeof body['grant-type'] === 'string' ? body['grant-type'] : '';
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (grantType !== 'api_cslt') {
        res.status(400).json({
          code: '400',
          message: 'grant-type phải là api_cslt',
          data: null,
        });
        return;
      }

      const account = accounts.get(username);
      if (!account || account.password !== password) {
        requestLog.push({
          method: 'POST',
          path: '/authorization-service/oauth/token',
          timestampMs: Date.now(),
          httpStatus: 401,
          apiCode: '401',
          note: 'invalid_cslt_credentials',
        });
        res.status(401).json({
          code: '401',
          message: 'Sai tên đăng nhập hoặc mật khẩu CSLT',
          data: null,
        });
        return;
      }

      const accessToken = `mock-cslt-at-${crypto.randomUUID()}`;
      const refreshToken = `mock-cslt-rt-${crypto.randomUUID()}`;
      const ttlSec = account.tokenTtlSec ?? defaultTokenTtlSec;
      const exp = Math.floor(Date.now() / 1000) + ttlSec;

      const session: CsltTokenSession = {
        accessToken,
        refreshToken,
        account,
        exp,
        issuedAtMs: Date.now(),
      };
      sessionsByAccess.set(accessToken, session);
      accessByRefresh.set(refreshToken, accessToken);

      requestLog.push({
        method: 'POST',
        path: '/authorization-service/oauth/token',
        timestampMs: Date.now(),
        httpStatus: 200,
        apiCode: '200',
        note: 'cslt_token_issued',
      });

      res.status(200).json({
        code: '200',
        message: 'Thành công',
        data: {
          AccessToken: accessToken,
          RefreshToken: refreshToken,
          TokenType: 'bearer',
          Exp: exp,
          Authorities: [...account.authorities],
          ClientId: 7,
          LoaiTK: 'CSLT',
          CsltId: account.csltId,
          CsltKhuVuc: account.csltKhuVuc,
          CsltDonVi: account.csltDonVi,
          MaTTCuaCslt: account.maTTCuaCslt,
          MaPxCuaCslt: account.maPxCuaCslt,
          IsCsltChinh: account.isCsltChinh,
        },
      });
    },
  );

  // ---------------------------------------------------------------------------
  // API 2 — POST /authorization-service/oauth/refresh-token (Basic Auth #2)
  // ---------------------------------------------------------------------------

  app.post('/authorization-service/oauth/refresh-token', (req: Request, res: Response) => {
    refreshCallCount += 1;
    if (
      applyFailEffect(req, res, 'refresh', '/authorization-service/oauth/refresh-token')
    ) {
      return;
    }

    const authHeader = normalizeBasicHeader(req.header('authorization'));
    if (!authHeader || authHeader !== initialBasicAuthRefresh) {
      requestLog.push({
        method: 'POST',
        path: '/authorization-service/oauth/refresh-token',
        timestampMs: Date.now(),
        httpStatus: 401,
        apiCode: '401',
        hasRefreshTokenQuery: typeof req.query.refresh_token === 'string',
        note: 'invalid_basic_auth_refresh',
      });
      res.status(401).json({
        code: '401',
        message: 'Sai khóa Basic Auth cho API 2 (oauth/refresh-token)',
        data: null,
      });
      return;
    }

    const refreshToken =
      typeof req.query.refresh_token === 'string' ? req.query.refresh_token.trim() : '';
    const oldAccessToken = refreshToken ? accessByRefresh.get(refreshToken) : undefined;
    const oldSession = oldAccessToken ? sessionsByAccess.get(oldAccessToken) : undefined;

    if (!oldSession) {
      requestLog.push({
        method: 'POST',
        path: '/authorization-service/oauth/refresh-token',
        timestampMs: Date.now(),
        httpStatus: 401,
        apiCode: '401',
        hasRefreshTokenQuery: refreshToken.length > 0,
        note: 'invalid_refresh_token',
      });
      res.status(401).json({
        code: '401',
        message: 'RefreshToken không hợp lệ hoặc đã bị thu hồi',
        data: null,
      });
      return;
    }

    // Xoay vòng token (thu hồi cặp cũ)
    sessionsByAccess.delete(oldSession.accessToken);
    accessByRefresh.delete(oldSession.refreshToken);

    const newAccessToken = `mock-cslt-at-${crypto.randomUUID()}`;
    const newRefreshToken = `mock-cslt-rt-${crypto.randomUUID()}`;
    const newExp = Math.floor(Date.now() / 1000) + Math.max(defaultTokenTtlSec, 3600);

    sessionsByAccess.set(newAccessToken, {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      account: oldSession.account,
      exp: newExp,
      issuedAtMs: Date.now(),
    });
    accessByRefresh.set(newRefreshToken, newAccessToken);

    requestLog.push({
      method: 'POST',
      path: '/authorization-service/oauth/refresh-token',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
      hasRefreshTokenQuery: true,
      note: 'cslt_token_refreshed',
    });

    res.status(200).json({
      code: '200',
      message: 'Thành công',
      data: {
        AccessToken: newAccessToken,
        RefreshToken: newRefreshToken,
        TokenType: 'bearer',
        Exp: newExp,
        Authorities: [...oldSession.account.authorities],
        ClientId: 7,
        LoaiTK: 'CSLT',
        CsltId: oldSession.account.csltId,
        CsltKhuVuc: oldSession.account.csltKhuVuc,
        CsltDonVi: oldSession.account.csltDonVi,
        MaTTCuaCslt: oldSession.account.maTTCuaCslt,
        MaPxCuaCslt: oldSession.account.maPxCuaCslt,
        IsCsltChinh: oldSession.account.isCsltChinh,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // API 3 — DELETE /authorization-service/oauth/revoke (Basic Auth #2)
  // ---------------------------------------------------------------------------

  app.delete('/authorization-service/oauth/revoke', (req: Request, res: Response) => {
    revokeCallCount += 1;
    if (applyFailEffect(req, res, 'revoke', '/authorization-service/oauth/revoke')) {
      return;
    }

    const authHeader = normalizeBasicHeader(req.header('authorization'));
    if (!authHeader || authHeader !== initialBasicAuthRefresh) {
      requestLog.push({
        method: 'DELETE',
        path: '/authorization-service/oauth/revoke',
        timestampMs: Date.now(),
        httpStatus: 401,
        apiCode: '401',
        hasAccessTokenQuery: typeof req.query.access_token === 'string',
        note: 'invalid_basic_auth_revoke',
      });
      res.status(401).json({
        code: '401',
        message: 'Sai khóa Basic Auth cho API 3 (oauth/revoke)',
        data: null,
      });
      return;
    }

    const accessToken =
      typeof req.query.access_token === 'string' ? req.query.access_token.trim() : '';
    const existing = accessToken ? sessionsByAccess.get(accessToken) : undefined;
    if (existing) {
      sessionsByAccess.delete(existing.accessToken);
      accessByRefresh.delete(existing.refreshToken);
    }

    requestLog.push({
      method: 'DELETE',
      path: '/authorization-service/oauth/revoke',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
      hasAccessTokenQuery: accessToken.length > 0,
      note: existing ? 'cslt_token_revoked' : 'cslt_token_revoke_noop',
    });

    res.status(200).json({
      code: '200',
      message: 'Thành công',
      data: null,
    });
  });

  // ---------------------------------------------------------------------------
  // API 4 — POST /client-service/kbtt/kbtt-3th (Khai báo NNN — dùng soHoChieu)
  // ---------------------------------------------------------------------------

  app.post('/client-service/kbtt/kbtt-3th', (req: Request, res: Response) => {
    const staticPath = '/client-service/kbtt/kbtt-3th';
    const session = requireBearerSession(req, res, staticPath);
    if (!session) return;

    const items = req.body as unknown;
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({
        code: '400',
        message: 'Danh sách khai báo tạm trú người nước ngoài không được để trống',
        data: null,
      });
      return;
    }

    if (applyFailEffect(req, res, 'declare-nn', staticPath, items)) {
      return;
    }

    const errors: string[] = [];
    const seen = new Set<string>();
    const toStore: MockCsltStoredRecord[] = [];

    items.forEach((raw, idx) => {
      const n = idx + 1;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push(`Bản khai báo ${n}: Dữ liệu không phải object JSON`);
        return;
      }
      const item = raw as Record<string, unknown>;
      for (const k of Object.keys(item)) {
        lastApi4Keys.add(k);
      }

      const leaked = hasForbiddenInternalKey(item);
      if (leaked) {
        errors.push(`Bản khai báo ${n}: Không được gửi trường nội bộ ${leaked}`);
        return;
      }
      if ('soHc' in item) {
        errors.push(`Bản khai báo ${n}: API 4 bắt buộc dùng soHoChieu (không phải soHc)`);
      }

      const hoTen = typeof item.hoTen === 'string' ? item.hoTen.trim() : '';
      const quocTich = typeof item.quocTich === 'string' ? item.quocTich.trim() : '';
      const soHoChieu = typeof item.soHoChieu === 'string' ? item.soHoChieu.trim() : '';
      const gioiTinh = typeof item.gioiTinh === 'string' ? item.gioiTinh.trim() : '';
      const loaiDob =
        typeof item.loaiNgayThangNamSinh === 'string'
          ? item.loaiNgayThangNamSinh.trim()
          : '';
      const dob =
        typeof item.ngayThangNamSinhStr === 'string'
          ? item.ngayThangNamSinhStr.trim()
          : '';
      const ngayDen =
        typeof item.ngayDenCsltStr === 'string' ? item.ngayDenCsltStr.trim() : '';
      const ngayDi =
        typeof item.ngayDiDuKienStr === 'string' ? item.ngayDiDuKienStr.trim() : '';
      const soPhong = typeof item.soPhong === 'string' ? item.soPhong.trim() : '';
      const tamTru =
        typeof item.thoiHanTamTruStr === 'string' ? item.thoiHanTamTruStr.trim() : '';

      if (!hoTen) errors.push(`Bản khai báo ${n}: Thiếu hoTen`);
      if (!quocTich) errors.push(`Bản khai báo ${n}: Thiếu quocTich`);
      if (!soHoChieu || !ALNUM_REGEX.test(soHoChieu)) {
        errors.push(`Bản khai báo ${n}: soHoChieu không hợp lệ`);
      }
      if (gioiTinh !== 'M' && gioiTinh !== 'F') {
        errors.push(`Bản khai báo ${n}: gioiTinh chỉ nhận M hoặc F`);
      }
      if (loaiDob !== 'D' && loaiDob !== 'Y') {
        errors.push(`Bản khai báo ${n}: loaiNgayThangNamSinh chỉ nhận D hoặc Y`);
      }
      if (!DATE_REGEX.test(dob)) {
        errors.push(`Bản khai báo ${n}: ngayThangNamSinhStr sai định dạng YYYY-MM-DD`);
      }
      if (!DATETIME_REGEX.test(ngayDen)) {
        errors.push(`Bản khai báo ${n}: ngayDenCsltStr sai định dạng`);
      }
      if (!DATETIME_REGEX.test(ngayDi)) {
        errors.push(`Bản khai báo ${n}: ngayDiDuKienStr sai định dạng`);
      }
      if (DATETIME_REGEX.test(ngayDen) && DATETIME_REGEX.test(ngayDi) && ngayDi < ngayDen) {
        errors.push(`Bản khai báo ${n}: Ngày đi dự kiến phải lớn hơn hoặc bằng ngày đến Cslt`);
      }
      if (!soPhong) {
        errors.push(`Bản khai báo ${n}: Thiếu soPhong (bắt buộc với cơ sở y tế)`);
      }
      if (!DATETIME_REGEX.test(tamTru)) {
        errors.push(`Bản khai báo ${n}: Thiếu hoặc sai thoiHanTamTruStr`);
      }

      if (soHoChieu && quocTich) {
        const key = `${soHoChieu.toUpperCase()}|${quocTich.toUpperCase()}`;
        if (seen.has(key)) {
          errors.push(`Bản khai báo ${n}: Bị trùng số hộ chiếu trong cùng lô`);
        } else {
          seen.add(key);
        }
        toStore.push({
          qt: 0,
          docKey: key,
          docNumber: soHoChieu,
          quocTich,
          ngayDenCsltStr: ngayDen,
          ngayDiDuKienStr: ngayDi,
          thoiHanTamTruStr: tamTru,
          status: 'sent',
          lastUpdatedAtMs: Date.now(),
        });
      }
    });

    if (errors.length > 0) {
      requestLog.push({
        method: 'POST',
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 400,
        apiCode: '400',
        batchSize: items.length,
        note: 'declare_nn_validation_failed',
      });
      res.status(400).json({
        code: '400',
        message: errors.join(', '),
        data: null,
      });
      return;
    }

    for (const rec of toStore) {
      foreignRecords.set(rec.docKey, rec);
    }

    requestLog.push({
      method: 'POST',
      path: staticPath,
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
      batchSize: items.length,
      note: 'declare_nn_ok',
    });

    res.status(200).json({ code: '200', message: 'Thành công', data: null });
  });

  // ---------------------------------------------------------------------------
  // API 5 — POST /client-service/kbtt-vn/kbtt-3th (Khai báo VN)
  // ---------------------------------------------------------------------------

  app.post('/client-service/kbtt-vn/kbtt-3th', (req: Request, res: Response) => {
    const staticPath = '/client-service/kbtt-vn/kbtt-3th';
    const session = requireBearerSession(req, res, staticPath);
    if (!session) return;

    const items = req.body as unknown;
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({
        code: '400',
        message: 'Danh sách khai báo lưu trú Việt Nam không được để trống',
        data: null,
      });
      return;
    }

    if (applyFailEffect(req, res, 'declare-vn', staticPath, items)) {
      return;
    }

    const errors: string[] = [];
    const seen = new Set<string>();
    const toStore: MockCsltStoredRecord[] = [];

    items.forEach((raw, idx) => {
      const n = idx + 1;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push(`Bản khai báo ${n}: Dữ liệu không phải object JSON`);
        return;
      }
      const item = raw as Record<string, unknown>;
      const leaked = hasForbiddenInternalKey(item);
      if (leaked) {
        errors.push(`Bản khai báo ${n}: Không được gửi trường nội bộ ${leaked}`);
        return;
      }

      const hoTen = typeof item.hoTen === 'string' ? item.hoTen.trim() : '';
      const gioiTinh = typeof item.gioiTinh === 'string' ? item.gioiTinh.trim() : '';
      const dob =
        typeof item.ngayThangNamSinhStr === 'string'
          ? item.ngayThangNamSinhStr.trim()
          : '';
      const ngayDen =
        typeof item.ngayDenCsltStr === 'string' ? item.ngayDenCsltStr.trim() : '';
      const ngayDi =
        typeof item.ngayDiDuKienStr === 'string' ? item.ngayDiDuKienStr.trim() : '';
      const soPhong = typeof item.soPhong === 'string' ? item.soPhong.trim() : '';
      const lyDoCuTru = item.lyDoCuTru;
      const lyDoChiTiet =
        typeof item.lyDoChiTiet === 'string' ? item.lyDoChiTiet.trim() : '';
      const loaiGiayTo = item.loaiGiayTo;
      const soGiayTo = typeof item.soGiayTo === 'string' ? item.soGiayTo.trim() : '';

      if (!hoTen) errors.push(`Bản khai báo ${n}: Thiếu hoTen`);
      if (gioiTinh !== 'M' && gioiTinh !== 'F') {
        errors.push(`Bản khai báo ${n}: gioiTinh chỉ nhận M hoặc F`);
      }
      if (!DATE_REGEX.test(dob)) {
        errors.push(`Bản khai báo ${n}: ngayThangNamSinhStr sai định dạng YYYY-MM-DD`);
      }
      if (!DATETIME_REGEX.test(ngayDen)) {
        errors.push(`Bản khai báo ${n}: ngayDenCsltStr sai định dạng`);
      }
      if (!DATETIME_REGEX.test(ngayDi)) {
        errors.push(`Bản khai báo ${n}: ngayDiDuKienStr sai định dạng`);
      }
      if (DATETIME_REGEX.test(ngayDen) && DATETIME_REGEX.test(ngayDi) && ngayDi < ngayDen) {
        errors.push(`Bản khai báo ${n}: Ngày đi dự kiến phải lớn hơn hoặc bằng ngày đến Cslt`);
      }
      if (!soPhong) {
        errors.push(`Bản khai báo ${n}: Thiếu soPhong (bắt buộc với cơ sở y tế)`);
      }
      if (typeof lyDoCuTru !== 'number' || !Number.isInteger(lyDoCuTru) || lyDoCuTru <= 0) {
        errors.push(`Bản khai báo ${n}: lyDoCuTru phải là số nguyên dương`);
      } else if (lyDoCuTru === 20 && !lyDoChiTiet) {
        errors.push(`Bản khai báo ${n}: lyDoCuTru=20 bắt buộc lyDoChiTiet`);
      }
      if (
        typeof loaiGiayTo !== 'number' ||
        !Number.isInteger(loaiGiayTo) ||
        loaiGiayTo < 1 ||
        loaiGiayTo > 8
      ) {
        errors.push(`Bản khai báo ${n}: Loại giấy tờ phải có giá trị từ 1 đến 8`);
      } else if (!soGiayTo) {
        errors.push(`Bản khai báo ${n}: Thiếu soGiayTo`);
      } else {
        const docErr = validateVnDocFormat(loaiGiayTo, soGiayTo);
        if (docErr) {
          errors.push(`Bản khai báo ${n}: ${docErr}`);
        }
      }

      if (soGiayTo) {
        const key = soGiayTo.toUpperCase();
        if (seen.has(key)) {
          errors.push(`Bản khai báo ${n}: Bị trùng giấy tờ trong cùng lô`);
        } else {
          seen.add(key);
        }
        if (typeof loaiGiayTo === 'number') {
          toStore.push({
            qt: 291,
            docKey: key,
            docNumber: soGiayTo,
            loaiGiayTo,
            ngayDenCsltStr: ngayDen,
            ngayDiDuKienStr: ngayDi,
            thoiHanTamTruStr: '',
            status: 'sent',
            lastUpdatedAtMs: Date.now(),
          });
        }
      }
    });

    if (errors.length > 0) {
      requestLog.push({
        method: 'POST',
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 400,
        apiCode: '400',
        batchSize: items.length,
        note: 'declare_vn_validation_failed',
      });
      res.status(400).json({
        code: '400',
        message: errors.join(', '),
        data: null,
      });
      return;
    }

    for (const rec of toStore) {
      vnRecords.set(rec.docKey, rec);
    }

    requestLog.push({
      method: 'POST',
      path: staticPath,
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
      batchSize: items.length,
      note: 'declare_vn_ok',
    });

    res.status(200).json({ code: '200', message: 'Thành công', data: null });
  });

  // ---------------------------------------------------------------------------
  // API 6–11 — Danh mục công khai (không cần token)
  // ---------------------------------------------------------------------------

  app.get('/cms-backend/public/dm-qt/3th/get-all', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    if (applyFailEffect(req, res, 'catalog', '/cms-backend/public/dm-qt/3th/get-all')) {
      return;
    }
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/dm-qt/3th/get-all',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: MOCK_NATIONALITIES });
  });

  app.get('/cms-backend/public/dm-tinh-tp/get-all', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    if (
      applyFailEffect(req, res, 'catalog', '/cms-backend/public/dm-tinh-tp/get-all')
    ) {
      return;
    }
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/dm-tinh-tp/get-all',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: MOCK_PROVINCES });
  });

  app.get('/cms-backend/public/dm-phuong-xa', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    const maTT =
      typeof req.query.trucThuocTinh === 'string'
        ? req.query.trucThuocTinh.trim()
        : '';
    if (!maTT) {
      res.status(400).json({
        code: '400',
        message: 'Thiếu tham số truy vấn trucThuocTinh',
        data: null,
      });
      return;
    }
    if (applyFailEffect(req, res, 'catalog', '/cms-backend/public/dm-phuong-xa')) {
      return;
    }
    const wards = MOCK_WARDS_BY_MATT[maTT] ?? [
      {
        maPhuongXa: `${maTT}900001`,
        tenPhuongXa: `Phường mẫu (${maTT})`,
        tenPhuongXaEn: `MOCK WARD (${maTT})`,
        trucThuocTinh: maTT,
      },
    ];
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/dm-phuong-xa',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
      maTT,
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: wards });
  });

  app.get('/cms-backend/public/ly-do-cu-tru/get-all', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    if (
      applyFailEffect(req, res, 'catalog', '/cms-backend/public/ly-do-cu-tru/get-all')
    ) {
      return;
    }
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/ly-do-cu-tru/get-all',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: MOCK_STAY_REASONS });
  });

  app.get('/cms-backend/public/loai-giay-to/get-all', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    if (
      applyFailEffect(req, res, 'catalog', '/cms-backend/public/loai-giay-to/get-all')
    ) {
      return;
    }
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/loai-giay-to/get-all',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: MOCK_DOC_TYPES });
  });

  app.get('/cms-backend/public/noi-cu-tru/get-all', (req: Request, res: Response) => {
    lastCatalogHitCount += 1;
    if (
      applyFailEffect(req, res, 'catalog', '/cms-backend/public/noi-cu-tru/get-all')
    ) {
      return;
    }
    requestLog.push({
      method: 'GET',
      path: '/cms-backend/public/noi-cu-tru/get-all',
      timestampMs: Date.now(),
      httpStatus: 200,
      apiCode: '200',
    });
    res.status(200).json({ code: '200', message: 'Thành công', data: MOCK_RESIDENCE_TYPES });
  });

  // ---------------------------------------------------------------------------
  // API 12 — POST /client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong (VN TS/GH)
  // ---------------------------------------------------------------------------

  app.post(
    '/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong',
    (req: Request, res: Response) => {
      const staticPath = '/client-service/kbtt-vn/kbtt-3th/doi-ngay-tra-phong';
      const session = requireBearerSession(req, res, staticPath);
      if (!session) return;

      const items = req.body as unknown;
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({
          code: '400',
          message: 'Danh sách đổi ngày trả phòng không được để trống',
          data: null,
        });
        return;
      }

      if (applyFailEffect(req, res, 'checkout-vn', staticPath, items)) {
        return;
      }

      const errors: string[] = [];
      const seen = new Set<string>();
      const updates: Array<{
        key: string;
        loai: 'TS' | 'GH';
        thoiGianStr?: string;
      }> = [];

      items.forEach((raw, idx) => {
        const n = idx + 1;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          errors.push(`Bản ghi ${n}: Dữ liệu không hợp lệ`);
          return;
        }
        const item = raw as Record<string, unknown>;
        const leaked = hasForbiddenInternalKey(item);
        if (leaked) {
          errors.push(`Bản ghi ${n}: Không được gửi trường nội bộ ${leaked}`);
          return;
        }

        const loai = typeof item.loai === 'string' ? item.loai.trim() : '';
        const soGiayTo = typeof item.soGiayTo === 'string' ? item.soGiayTo.trim() : '';
        const loaiGiayTo = item.loaiGiayTo;
        const thoiGianStr =
          typeof item.thoiGianStr === 'string' ? item.thoiGianStr.trim() : '';

        if (loai !== 'TS' && loai !== 'GH') {
          errors.push(`Bản ghi ${n}: Loại phải là GH hoặc TS`);
        }
        if (
          typeof loaiGiayTo !== 'number' ||
          !Number.isInteger(loaiGiayTo) ||
          loaiGiayTo < 1 ||
          loaiGiayTo > 8
        ) {
          errors.push(`Bản ghi ${n}: Loại giấy tờ phải có giá trị từ 1 đến 8`);
        } else {
          const docErr = validateVnDocFormat(loaiGiayTo, soGiayTo);
          if (docErr) {
            errors.push(`Bản ghi ${n}: ${docErr}`);
          }
        }

        const key = soGiayTo.toUpperCase();
        if (key) {
          if (seen.has(key)) {
            errors.push(`Bản ghi ${n}: Bị trùng giấy tờ với bản ghi trước`);
          } else {
            seen.add(key);
          }
        }

        const stored = key ? vnRecords.get(key) : undefined;
        if (!stored || stored.status === 'checked_out') {
          errors.push(
            `Bản ghi ${n}: Số Giấy tờ ${soGiayTo} đang không tồn tại trong hệ thống`,
          );
          return;
        }

        if (loai === 'GH') {
          if (!DATETIME_REGEX.test(thoiGianStr)) {
            errors.push(`Bản ghi ${n}: Thiếu hoặc sai định dạng thoiGianStr`);
          } else {
            if (thoiGianStr <= stored.ngayDiDuKienStr) {
              errors.push(`Bản ghi ${n}: Thời hạn tạm trú phải lớn ngày đi hiện tại`);
            }
            const maxYmd = addCalendarDaysYmd(stored.ngayDenCsltStr.slice(0, 10), 30);
            if (thoiGianStr.slice(0, 10) > maxYmd) {
              errors.push(
                `Bản ghi ${n}: Ngày gia hạn không được vượt quá 30 ngày kể từ ngày đến CSLT`,
              );
            }
          }
        }

        if (loai === 'TS' || loai === 'GH') {
          updates.push({
            key,
            loai,
            ...(thoiGianStr ? { thoiGianStr } : {}),
          });
        }
      });

      if (errors.length > 0) {
        requestLog.push({
          method: 'POST',
          path: staticPath,
          timestampMs: Date.now(),
          httpStatus: 400,
          apiCode: '400',
          batchSize: items.length,
          note: 'checkout_vn_validation_failed',
        });
        res.status(400).json({ code: '400', message: errors.join(', '), data: null });
        return;
      }

      for (const u of updates) {
        const rec = vnRecords.get(u.key);
        if (!rec) continue;
        if (u.loai === 'TS') {
          rec.status = 'checked_out';
        } else {
          rec.status = 'extended';
          if (u.thoiGianStr) {
            rec.ngayDiDuKienStr = u.thoiGianStr;
          }
        }
        rec.lastUpdatedAtMs = Date.now();
      }

      requestLog.push({
        method: 'POST',
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 200,
        apiCode: '200',
        batchSize: items.length,
        note: 'checkout_vn_ok',
      });
      res.status(200).json({ code: '200', message: 'Thành công', data: null });
    },
  );

  // ---------------------------------------------------------------------------
  // API 13 — POST /client-service/kbtt/kbtt-3th/doi-ngay-tra-phong (NNN TS/GH — bắt buộc soHc!)
  // ---------------------------------------------------------------------------

  app.post(
    '/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong',
    (req: Request, res: Response) => {
      const staticPath = '/client-service/kbtt/kbtt-3th/doi-ngay-tra-phong';
      const session = requireBearerSession(req, res, staticPath);
      if (!session) return;

      const items = req.body as unknown;
      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({
          code: '400',
          message: 'Danh sách đổi ngày trả phòng người nước ngoài không được để trống',
          data: null,
        });
        return;
      }

      if (applyFailEffect(req, res, 'checkout-nn', staticPath, items)) {
        return;
      }

      const todayVnYmd = getVietnamTodayYmd();
      const errors: string[] = [];
      const seen = new Set<string>();
      const updates: Array<{
        key: string;
        loai: 'TS' | 'GH';
        thoiGianStr?: string;
        thoiHanTamTruVnStr?: string;
      }> = [];

      items.forEach((raw, idx) => {
        const n = idx + 1;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          errors.push(`Bản ghi ${n}: Dữ liệu không hợp lệ`);
          return;
        }
        const item = raw as Record<string, unknown>;
        for (const k of Object.keys(item)) {
          lastApi13Keys.add(k);
        }

        const leaked = hasForbiddenInternalKey(item);
        if (leaked) {
          errors.push(`Bản ghi ${n}: Không được gửi trường nội bộ ${leaked}`);
          return;
        }
        if ('soHoChieu' in item) {
          errors.push(`Bản ghi ${n}: API 13 bắt buộc dùng soHc (không được dùng soHoChieu)`);
        }

        const loai = typeof item.loai === 'string' ? item.loai.trim() : '';
        const soHc = typeof item.soHc === 'string' ? item.soHc.trim() : '';
        const quocTich = typeof item.quocTich === 'string' ? item.quocTich.trim() : '';
        const thoiGianStr =
          typeof item.thoiGianStr === 'string' ? item.thoiGianStr.trim() : '';
        const thoiHanTamTruVnStr =
          typeof item.thoiHanTamTruVnStr === 'string'
            ? item.thoiHanTamTruVnStr.trim()
            : '';

        if (loai !== 'TS' && loai !== 'GH') {
          errors.push(`Bản ghi ${n}: Loại phải là GH hoặc TS`);
        }
        if (!soHc) {
          errors.push(`Bản ghi ${n}: Thiếu trường bắt buộc soHc`);
        }
        if (!quocTich) {
          errors.push(`Bản ghi ${n}: Thiếu trường bắt buộc quocTich`);
        }

        const key = `${soHc.toUpperCase()}|${quocTich.toUpperCase()}`;
        if (soHc && quocTich) {
          if (seen.has(key)) {
            errors.push(`Bản ghi ${n}: Bị trùng số hộ chiếu với bản ghi trước`);
          } else {
            seen.add(key);
          }
        }

        const stored = soHc && quocTich ? foreignRecords.get(key) : undefined;
        if (!stored || stored.status === 'checked_out') {
          errors.push(
            `Bản ghi ${n}: Số hộ chiếu ${soHc} với quốc tịch ${quocTich} không đang tạm trú tại cơ sở lưu trú`,
          );
          return;
        }

        if (loai === 'GH') {
          if (!DATETIME_REGEX.test(thoiGianStr)) {
            errors.push(`Bản ghi ${n}: Thiếu hoặc sai định dạng thoiGianStr`);
          } else if (thoiGianStr <= stored.ngayDiDuKienStr) {
            errors.push(`Bản ghi ${n}: Thời hạn tạm trú phải lớn ngày đi hiện tại`);
          }

          if (!stored.thoiHanTamTruStr && !thoiHanTamTruVnStr) {
            errors.push(
              `Bản ghi ${n}: Thời hạn tạm trú tại Việt Nam không được để trống`,
            );
          } else if (thoiHanTamTruVnStr) {
            if (!DATETIME_REGEX.test(thoiHanTamTruVnStr)) {
              errors.push(`Bản ghi ${n}: thoiHanTamTruVnStr sai định dạng`);
            } else {
              if (thoiHanTamTruVnStr.slice(0, 10) < todayVnYmd) {
                errors.push(
                  `Bản ghi ${n}: Thời hạn tạm trú tại Việt Nam phải lớn hơn hoặc bằng ngày hiện tại`,
                );
              }
              if (stored.thoiHanTamTruStr && thoiHanTamTruVnStr < stored.thoiHanTamTruStr) {
                errors.push(
                  `Bản ghi ${n}: Thời hạn tạm trú tại Việt Nam mới phải lớn hơn hoặc bằng thời hạn tạm trú tại Việt Nam đã khai báo`,
                );
              }
            }
          }
        }

        if (loai === 'TS' || loai === 'GH') {
          updates.push({
            key,
            loai,
            ...(thoiGianStr ? { thoiGianStr } : {}),
            ...(thoiHanTamTruVnStr ? { thoiHanTamTruVnStr } : {}),
          });
        }
      });

      if (errors.length > 0) {
        requestLog.push({
          method: 'POST',
          path: staticPath,
          timestampMs: Date.now(),
          httpStatus: 400,
          apiCode: '400',
          batchSize: items.length,
          note: 'checkout_nn_validation_failed',
        });
        res.status(400).json({ code: '400', message: errors.join(', '), data: null });
        return;
      }

      for (const u of updates) {
        const rec = foreignRecords.get(u.key);
        if (!rec) continue;
        if (u.loai === 'TS') {
          rec.status = 'checked_out';
        } else {
          rec.status = 'extended';
          if (u.thoiGianStr) {
            rec.ngayDiDuKienStr = u.thoiGianStr;
          }
          if (u.thoiHanTamTruVnStr) {
            rec.thoiHanTamTruStr = u.thoiHanTamTruVnStr;
          }
        }
        rec.lastUpdatedAtMs = Date.now();
      }

      requestLog.push({
        method: 'POST',
        path: staticPath,
        timestampMs: Date.now(),
        httpStatus: 200,
        apiCode: '200',
        batchSize: items.length,
        note: 'checkout_nn_ok',
      });
      res.status(200).json({ code: '200', message: 'Thành công', data: null });
    },
  );

  return { reset };
}
