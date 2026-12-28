import { cleanText, isValidCalendarDate } from '../normalize.js';
import {
  CSLT_DEFAULT_STAY_REASON_ID,
  CSLT_DOCUMENT_TYPE_BY_ID,
  CSLT_NATIONALITY_ALIASES,
  CSLT_OTHER_STAY_REASON_ID,
  CSLT_RESIDENCE_TYPE_BY_ID,
  CSLT_STAY_REASON_BY_ID,
  GSO2_TO_MATT,
  MATT_NAME_MAP,
} from './catalogs.js';
import type {
  CsltApi12VnChangeDateItem,
  CsltApi13ForeignChangeDateItem,
  CsltApi4ForeignDeclareItem,
  CsltApi5VnDeclareItem,
  CsltCaseFields,
  CsltDobPrecision,
  CsltDoiNgayLoai,
  CsltGenderCode,
  CsltQt,
} from './types.js';

const VN_OFFSET_MS = 7 * 3600 * 1000;
const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30);
const MS_PER_DAY = 86_400_000;

// ============================================================================
// Pure-TS FIPS 180-4 SHA-256 (không dùng node:crypto để dùng chung cho client & server)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/**
 * Băm SHA-256 chuỗi UTF-8 sang chữ thường hexa 64 ký tự (chạy đồng bộ trên cả Node và trình duyệt).
 */
export function sha256HexLower(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr32(w[i - 15]!, 7) ^ rotr32(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr32(w[i - 2]!, 17) ^ rotr32(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((val) => val.toString(16).padStart(8, '0'))
    .join('');
}

// ============================================================================
// Thời gian Việt Nam (UTC+7) & Xử lý ngày dương lịch (không phụ thuộc TZ máy chủ)
// ============================================================================

export interface CsltDateParts {
  year: number;
  month: number;
  day: number;
}

export interface CsltDateTimeParts extends CsltDateParts {
  hour: number;
  minute: number;
  second: number;
  ymd: string;
  hms: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

function formatYmd(year: number, month: number, day: number): string {
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

function formatDmy(day: number, month: number, year: number): string {
  return `${pad2(day)}/${pad2(month)}/${pad4(year)}`;
}

function formatHms(hour: number, minute: number, second: number): string {
  return `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
}

/**
 * Lấy thành phần ngày/giờ theo múi giờ Việt Nam (UTC+7), hoàn toàn độc lập với `TZ` của máy chủ.
 */
export function getVietnamDateTimeParts(now: Date | number = Date.now()): CsltDateTimeParts {
  const ms = typeof now === 'number' ? now : now.getTime();
  const vn = new Date(ms + VN_OFFSET_MS);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth() + 1;
  const day = vn.getUTCDate();
  const hour = vn.getUTCHours();
  const minute = vn.getUTCMinutes();
  const second = vn.getUTCSeconds();
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    ymd: formatYmd(year, month, day),
    hms: formatHms(hour, minute, second),
  };
}

/** Trả về ngày hôm nay dạng `YYYY-MM-DD` theo giờ Việt Nam (`UTC+7`). */
export function getVietnamTodayYmd(now: Date | number = Date.now()): string {
  return getVietnamDateTimeParts(now).ymd;
}

/** Trả về ngày hôm qua dạng `YYYY-MM-DD` theo giờ Việt Nam (`UTC+7`). */
export function getVietnamYesterdayYmd(now: Date | number = Date.now()): string {
  return addCalendarDays(getVietnamTodayYmd(now), -1);
}

/** Kiểm tra và tách chuỗi `YYYY-MM-DD` thành ngày lịch hợp lệ. */
export function parseYmd(value: string): CsltDateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) {
    return null;
  }
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const day = Number.parseInt(m[3]!, 10);
  if (!isValidCalendarDate(day, month, year)) {
    return null;
  }
  return { year, month, day };
}

/** Cộng/trừ đúng số ngày dương lịch cho chuỗi `YYYY-MM-DD` (dùng Date.UTC, không lệch DST/TZ). */
export function addCalendarDays(ymd: string, days: number): string {
  const parsed = parseYmd(ymd);
  if (!parsed) {
    throw new Error(`Ngày không hợp lệ cho addCalendarDays: ${ymd}`);
  }
  const utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days));
  return formatYmd(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/** Hiệu số ngày dương lịch (`toYmd - fromYmd`). */
export function diffCalendarDays(fromYmd: string, toYmd: string): number {
  const from = parseYmd(fromYmd);
  const to = parseYmd(toYmd);
  if (!from || !to) {
    throw new Error(`Ngày không hợp lệ cho diffCalendarDays: ${fromYmd}, ${toYmd}`);
  }
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

/** Kiểm tra và tách chuỗi ngày giờ chuẩn CSLT `YYYY-MM-DD HH:mm:ss`. */
export function parseCsltDateTime(value: string): CsltDateTimeParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) {
    return null;
  }
  const year = Number.parseInt(m[1]!, 10);
  const month = Number.parseInt(m[2]!, 10);
  const day = Number.parseInt(m[3]!, 10);
  const hour = Number.parseInt(m[4]!, 10);
  const minute = Number.parseInt(m[5]!, 10);
  const second = Number.parseInt(m[6]!, 10);
  if (
    !isValidCalendarDate(day, month, year) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    ymd: formatYmd(year, month, day),
    hms: formatHms(hour, minute, second),
  };
}

function excelSerialToParts(serial: number): CsltDateTimeParts | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) {
    return null;
  }
  const wholeDays = Math.floor(serial);
  const frac = serial - wholeDays;
  const totalSeconds = Math.round(frac * 86_400);
  const carryDays = Math.floor(totalSeconds / 86_400);
  const remSeconds = totalSeconds % 86_400;
  const utc = new Date(EXCEL_EPOCH_UTC_MS + (wholeDays + carryDays) * MS_PER_DAY);
  const year = utc.getUTCFullYear();
  const month = utc.getUTCMonth() + 1;
  const day = utc.getUTCDate();
  const hour = Math.floor(remSeconds / 3600);
  const minute = Math.floor((remSeconds % 3600) / 60);
  const second = remSeconds % 60;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    ymd: formatYmd(year, month, day),
    hms: formatHms(hour, minute, second),
  };
}

function parseTimeTriple(
  hStr: string,
  mStr: string,
  sStr?: string,
): { hour: number; minute: number; second: number } | null {
  const hour = Number.parseInt(hStr, 10);
  const minute = Number.parseInt(mStr, 10);
  const second = sStr !== undefined ? Number.parseInt(sStr, 10) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }
  return { hour, minute, second };
}

/**
 * Chuẩn hóa ngày giờ gửi API 4, 5, 12, 13 (`YYYY-MM-DD HH:mm:ss`).
 * - Giữ nguyên giờ thực tế (`HH:mm` / `HH:mm:ss`) nếu nguồn có giờ.
 * - Nếu nguồn chỉ có ngày: gắn `defaultTime` (`00:00:00` cho ngày đến, `23:59:59` cho ngày đi / tạm trú / gia hạn).
 * - Nếu nguồn trống: trả `""` (TUYỆT ĐỐI không tự bịa ngày).
 */
export function formatDateTimeForCslt(
  raw: unknown,
  defaultTime: '00:00:00' | '23:59:59' = '00:00:00',
): string {
  if (raw === null || raw === undefined) {
    return '';
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return 'Invalid Date';
    }
    const ymd = formatYmd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate());
    const h = raw.getUTCHours();
    const m = raw.getUTCMinutes();
    const s = raw.getUTCSeconds();
    const hms = h === 0 && m === 0 && s === 0 ? defaultTime : formatHms(h, m, s);
    return `${ymd} ${hms}`;
  }

  if (typeof raw === 'number') {
    const parts = excelSerialToParts(raw);
    if (!parts) {
      return cleanText(String(raw));
    }
    const hasTime = raw - Math.floor(raw) > 1e-6;
    return `${parts.ymd} ${hasTime ? parts.hms : defaultTime}`;
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return '';
  }

  // ISO có múi giờ (Z hoặc +hh:mm / -hh:mm) -> đổi sang UTC+7
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const parsedMs = Date.parse(text);
    if (!Number.isNaN(parsedMs)) {
      const vn = getVietnamDateTimeParts(parsedMs);
      return `${vn.ymd} ${vn.hms}`;
    }
  }

  // YYYY-MM-DD HH:mm[:ss] hoặc YYYY-MM-DDTHH:mm[:ss]
  const isoMatch =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?)?$/.exec(
      text,
    );
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1]!, 10);
    const month = Number.parseInt(isoMatch[2]!, 10);
    const day = Number.parseInt(isoMatch[3]!, 10);
    if (!isValidCalendarDate(day, month, year)) {
      return text;
    }
    if (isoMatch[4] !== undefined && isoMatch[5] !== undefined) {
      const t = parseTimeTriple(isoMatch[4], isoMatch[5], isoMatch[6]);
      if (!t) {
        return text;
      }
      return `${formatYmd(year, month, day)} ${formatHms(t.hour, t.minute, t.second)}`;
    }
    return `${formatYmd(year, month, day)} ${defaultTime}`;
  }

  // dd/MM/yyyy[ HH:mm[:ss]]
  const dmyMatch =
    /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/.exec(text);
  if (dmyMatch) {
    const day = Number.parseInt(dmyMatch[1]!, 10);
    const month = Number.parseInt(dmyMatch[2]!, 10);
    const year = Number.parseInt(dmyMatch[3]!, 10);
    if (!isValidCalendarDate(day, month, year)) {
      return text;
    }
    if (dmyMatch[4] !== undefined && dmyMatch[5] !== undefined) {
      const t = parseTimeTriple(dmyMatch[4], dmyMatch[5], dmyMatch[6]);
      if (!t) {
        return text;
      }
      return `${formatYmd(year, month, day)} ${formatHms(t.hour, t.minute, t.second)}`;
    }
    return `${formatYmd(year, month, day)} ${defaultTime}`;
  }

  // YYYYMMDD
  const compactMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (compactMatch) {
    const year = Number.parseInt(compactMatch[1]!, 10);
    const month = Number.parseInt(compactMatch[2]!, 10);
    const day = Number.parseInt(compactMatch[3]!, 10);
    if (isValidCalendarDate(day, month, year)) {
      return `${formatYmd(year, month, day)} ${defaultTime}`;
    }
    return text;
  }

  return text;
}

/**
 * Định dạng hiển thị bảng & xuất mẫu Excel BCA: `dd/MM/yyyy` (hoặc giữ nguyên `MM/yyyy`, `yyyy`).
 * Đọc `Date` và serial Excel theo UTC để không lệch ngày.
 */
export function formatDateDMY(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return '';
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return 'Invalid Date';
    }
    return formatDmy(raw.getUTCDate(), raw.getUTCMonth() + 1, raw.getUTCFullYear());
  }

  if (typeof raw === 'number') {
    if (Number.isInteger(raw) && raw >= 1900 && raw <= 2100) {
      return String(raw);
    }
    const parts = excelSerialToParts(raw);
    return parts ? formatDmy(parts.day, parts.month, parts.year) : cleanText(String(raw));
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return '';
  }

  // Chỉ năm sinh yyyy
  if (/^\d{4}$/.test(text)) {
    return text;
  }

  // Chỉ tháng/năm MM/yyyy hoặc M/yyyy
  const myMatch = /^(\d{1,2})[/-](\d{4})$/.exec(text);
  if (myMatch) {
    const month = Number.parseInt(myMatch[1]!, 10);
    const year = Number.parseInt(myMatch[2]!, 10);
    if (month >= 1 && month <= 12) {
      return `${pad2(month)}/${pad4(year)}`;
    }
    return text;
  }

  const dt = formatDateTimeForCslt(text, '00:00:00');
  const parsed = parseCsltDateTime(dt);
  if (parsed) {
    return formatDmy(parsed.day, parsed.month, parsed.year);
  }

  return text;
}

export interface ParsedCsltDob {
  /** Chuỗi `YYYY-MM-DD` gửi API 4 & API 5 (hoặc chuỗi lỗi gốc nếu không hợp lệ). */
  dateStr: string;
  /** Độ chính xác cho API 4 (`'D'` hoặc `'Y'`; `'M - Tháng'` tự map sang `'Y'` + `<YYYY>-01-01`). */
  precision: CsltDobPrecision;
  /** Chuỗi hiển thị Excel/UI (`dd/MM/yyyy` | `MM/yyyy` | `yyyy`). */
  display: string;
  /** Giá trị `NgaySinhDungDen` gốc/chuẩn hóa cho mẫu Excel NNN (`D - Ngày`, `M - Tháng`, `Y - Năm`). */
  rawPrecisionDisplay: string;
}

/**
 * Chuẩn hóa ngày sinh gửi API 4 & API 5 (`CSLT-SPEC.md §3.2`).
 * Đặc biệt: `NgaySinhDungDen = "M"` / `"M - Tháng"` hoặc ngày sinh `MM/yyyy` -> API 4 gửi
 * `{ precision: "Y", dateStr: "<YYYY>-01-01" }` (vì API 4 chỉ chấp nhận `"D"` hoặc `"Y"`).
 */
export function parseDobForCslt(rawDob: unknown, rawPrecision?: unknown): ParsedCsltDob {
  const precText = rawPrecision !== undefined && rawPrecision !== null ? cleanText(String(rawPrecision)) : '';
  const precHead = precText.toUpperCase().slice(0, 1);

  if (rawDob === null || rawDob === undefined) {
    return { dateStr: '', precision: 'D', display: '', rawPrecisionDisplay: '' };
  }

  if (typeof rawDob === 'number') {
    if (Number.isInteger(rawDob) && rawDob >= 1900 && rawDob <= 2100) {
      const yyyy = pad4(rawDob);
      return {
        dateStr: `${yyyy}-01-01`,
        precision: 'Y',
        display: yyyy,
        rawPrecisionDisplay: 'Y - Năm',
      };
    }
    const parts = excelSerialToParts(rawDob);
    if (parts) {
      if (precHead === 'Y') {
        return {
          dateStr: `${pad4(parts.year)}-01-01`,
          precision: 'Y',
          display: pad4(parts.year),
          rawPrecisionDisplay: 'Y - Năm',
        };
      }
      if (precHead === 'M') {
        return {
          dateStr: `${pad4(parts.year)}-01-01`,
          precision: 'Y',
          display: `${pad2(parts.month)}/${pad4(parts.year)}`,
          rawPrecisionDisplay: 'M - Tháng',
        };
      }
      return {
        dateStr: parts.ymd,
        precision: 'D',
        display: formatDmy(parts.day, parts.month, parts.year),
        rawPrecisionDisplay: 'D - Ngày',
      };
    }
  }

  if (rawDob instanceof Date) {
    if (Number.isNaN(rawDob.getTime())) {
      return {
        dateStr: 'Invalid Date',
        precision: 'D',
        display: 'Invalid Date',
        rawPrecisionDisplay: '',
      };
    }
    const year = rawDob.getUTCFullYear();
    const month = rawDob.getUTCMonth() + 1;
    const day = rawDob.getUTCDate();
    if (precHead === 'Y') {
      return {
        dateStr: `${pad4(year)}-01-01`,
        precision: 'Y',
        display: pad4(year),
        rawPrecisionDisplay: 'Y - Năm',
      };
    }
    if (precHead === 'M') {
      return {
        dateStr: `${pad4(year)}-01-01`,
        precision: 'Y',
        display: `${pad2(month)}/${pad4(year)}`,
        rawPrecisionDisplay: 'M - Tháng',
      };
    }
    return {
      dateStr: formatYmd(year, month, day),
      precision: 'D',
      display: formatDmy(day, month, year),
      rawPrecisionDisplay: 'D - Ngày',
    };
  }

  const text = cleanText(String(rawDob));
  if (text === '') {
    return { dateStr: '', precision: 'D', display: '', rawPrecisionDisplay: '' };
  }

  // Chỉ có năm yyyy
  if (/^\d{4}$/.test(text)) {
    const year = Number.parseInt(text, 10);
    if (year >= 1900 && year <= 2100) {
      return {
        dateStr: `${pad4(year)}-01-01`,
        precision: 'Y',
        display: pad4(year),
        rawPrecisionDisplay: 'Y - Năm',
      };
    }
    return { dateStr: text, precision: 'Y', display: text, rawPrecisionDisplay: 'Y - Năm' };
  }

  // Chỉ có tháng/năm MM/yyyy hoặc YYYY-MM
  const mySlash = /^(\d{1,2})[/-](\d{4})$/.exec(text);
  if (mySlash) {
    const month = Number.parseInt(mySlash[1]!, 10);
    const year = Number.parseInt(mySlash[2]!, 10);
    if (month >= 1 && month <= 12 && year >= 1900 && year <= 2100) {
      return {
        dateStr: `${pad4(year)}-01-01`,
        precision: 'Y',
        display: `${pad2(month)}/${pad4(year)}`,
        rawPrecisionDisplay: 'M - Tháng',
      };
    }
    return { dateStr: text, precision: 'Y', display: text, rawPrecisionDisplay: 'M - Tháng' };
  }

  const ymDash = /^(\d{4})-(\d{1,2})$/.exec(text);
  if (ymDash) {
    const year = Number.parseInt(ymDash[1]!, 10);
    const month = Number.parseInt(ymDash[2]!, 10);
    if (month >= 1 && month <= 12 && year >= 1900 && year <= 2100) {
      return {
        dateStr: `${pad4(year)}-01-01`,
        precision: 'Y',
        display: `${pad2(month)}/${pad4(year)}`,
        rawPrecisionDisplay: 'M - Tháng',
      };
    }
    return { dateStr: text, precision: 'Y', display: text, rawPrecisionDisplay: 'M - Tháng' };
  }

  // Ngày đầy đủ (dd/MM/yyyy, YYYY-MM-DD, YYYYMMDD, hoặc kèm giờ)
  const dt = formatDateTimeForCslt(text, '00:00:00');
  const parsed = parseCsltDateTime(dt);
  if (parsed) {
    if (precHead === 'Y') {
      return {
        dateStr: `${pad4(parsed.year)}-01-01`,
        precision: 'Y',
        display: pad4(parsed.year),
        rawPrecisionDisplay: 'Y - Năm',
      };
    }
    if (precHead === 'M') {
      return {
        dateStr: `${pad4(parsed.year)}-01-01`,
        precision: 'Y',
        display: `${pad2(parsed.month)}/${pad4(parsed.year)}`,
        rawPrecisionDisplay: 'M - Tháng',
      };
    }
    return {
      dateStr: parsed.ymd,
      precision: 'D',
      display: formatDmy(parsed.day, parsed.month, parsed.year),
      rawPrecisionDisplay: 'D - Ngày',
    };
  }

  // Không nhận diện được -> giữ nguyên chuỗi gốc để validator báo lỗi
  return {
    dateStr: text,
    precision: precHead === 'Y' || precHead === 'M' ? 'Y' : 'D',
    display: text,
    rawPrecisionDisplay: precText,
  };
}

// ============================================================================
// Chuẩn hóa Giới tính (Q15 — Chuẩn BHXH: 0 = Nam, 1 = Nữ), Danh mục & Tỉnh/Xã
// ============================================================================

export interface NormalizedCsltGender {
  code: CsltGenderCode | '';
  display: string;
}

/**
 * Chuẩn hóa giới tính theo chuẩn BHXH (`Q15`, `docs/CSLT-SPEC.md §2.1 & §3.3`):
 * - Số hoặc chuỗi số: `0` / `"0"` -> `M - Nam`; `1` / `"1"` -> `F - Nữ`.
 * - Chuỗi chữ: `"Nam"`/`"M"`/`"Male"`/`"M - Nam"` -> `M - Nam`; `"Nữ"`/`"Nu"`/`"F"`/`"Female"`/`"F - Nữ"` -> `F - Nữ`.
 * - Giá trị khác -> giữ nguyên chuỗi gốc (`code: ""`) để pre-validate báo lỗi `invalid`.
 */
export function normalizeCsltGender(raw: unknown): NormalizedCsltGender {
  if (raw === null || raw === undefined) {
    return { code: '', display: '' };
  }
  if (typeof raw === 'number') {
    if (raw === 0) {
      return { code: 'M', display: 'M - Nam' };
    }
    if (raw === 1) {
      return { code: 'F', display: 'F - Nữ' };
    }
    return { code: '', display: String(raw) };
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return { code: '', display: '' };
  }
  const lower = text.toLowerCase();

  if (
    lower === '0' ||
    lower === 'm' ||
    lower === 'nam' ||
    lower === 'male' ||
    lower === 'm - nam' ||
    lower === 'm-nam'
  ) {
    return { code: 'M', display: 'M - Nam' };
  }

  if (
    lower === '1' ||
    lower === 'f' ||
    lower === 'nữ' ||
    lower === 'nu' ||
    lower === 'female' ||
    lower === 'f - nữ' ||
    lower === 'f - nu' ||
    lower === 'f-nữ' ||
    lower === 'f-nu'
  ) {
    return { code: 'F', display: 'F - Nữ' };
  }

  return { code: '', display: text };
}

function stripDiacritics(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function extractLeadingInt(text: string): number | null {
  const m = /^(\d+)(?:\s*[-–—]\s*.*)?$/.exec(text.trim());
  if (!m) {
    return null;
  }
  return Number.parseInt(m[1]!, 10);
}

/** Chuẩn hóa loại giấy tờ (VN): 1..9. */
export function normalizeCsltDocumentType(raw: unknown): { id: number | null; display: string } {
  if (raw === null || raw === undefined) {
    return { id: null, display: '' };
  }
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    const opt = CSLT_DOCUMENT_TYPE_BY_ID[raw];
    return opt ? { id: opt.id, display: opt.display } : { id: raw, display: String(raw) };
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return { id: null, display: '' };
  }

  const leading = extractLeadingInt(text);
  if (leading !== null) {
    const opt = CSLT_DOCUMENT_TYPE_BY_ID[leading];
    return opt ? { id: opt.id, display: opt.display } : { id: leading, display: text };
  }

  const norm = stripDiacritics(text).toLowerCase();
  if (norm.includes('cccd') || norm.includes('can cuoc cong dan')) {
    return { id: 1, display: CSLT_DOCUMENT_TYPE_BY_ID[1]!.display };
  }
  if (norm.includes('cmnd') || norm.includes('chung minh')) {
    return { id: 2, display: CSLT_DOCUMENT_TYPE_BY_ID[2]!.display };
  }
  if (norm.includes('gplx') || norm.includes('lai xe')) {
    return { id: 3, display: CSLT_DOCUMENT_TYPE_BY_ID[3]!.display };
  }
  if (norm.includes('ho chieu') || norm.includes('passport')) {
    return { id: 4, display: CSLT_DOCUMENT_TYPE_BY_ID[4]!.display };
  }
  if (norm.includes('khai sinh')) {
    return { id: 5, display: CSLT_DOCUMENT_TYPE_BY_ID[5]!.display };
  }
  if (norm.includes('bhyt') || norm.includes('bao hiem')) {
    return { id: 6, display: CSLT_DOCUMENT_TYPE_BY_ID[6]!.display };
  }
  if (norm.includes('dinh danh')) {
    return { id: 7, display: CSLT_DOCUMENT_TYPE_BY_ID[7]!.display };
  }
  if (norm.includes('can cuoc')) {
    return { id: 8, display: CSLT_DOCUMENT_TYPE_BY_ID[8]!.display };
  }
  if (norm.includes('khac')) {
    return { id: 9, display: CSLT_DOCUMENT_TYPE_BY_ID[9]!.display };
  }

  return { id: null, display: text };
}

/** Chuẩn hóa nơi cư trú hiện nay (VN): 1..3. */
export function normalizeCsltResidenceType(raw: unknown): { id: number | null; display: string } {
  if (raw === null || raw === undefined) {
    return { id: null, display: '' };
  }
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    const opt = CSLT_RESIDENCE_TYPE_BY_ID[raw];
    return opt ? { id: opt.id, display: opt.display } : { id: raw, display: String(raw) };
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return { id: null, display: '' };
  }

  const leading = extractLeadingInt(text);
  if (leading !== null) {
    const opt = CSLT_RESIDENCE_TYPE_BY_ID[leading];
    return opt ? { id: opt.id, display: opt.display } : { id: leading, display: text };
  }

  const norm = stripDiacritics(text).toLowerCase();
  if (norm.includes('thuong tru')) {
    return { id: 1, display: CSLT_RESIDENCE_TYPE_BY_ID[1]!.display };
  }
  if (norm.includes('tam tru')) {
    return { id: 2, display: CSLT_RESIDENCE_TYPE_BY_ID[2]!.display };
  }
  if (norm.includes('khac')) {
    return { id: 3, display: CSLT_RESIDENCE_TYPE_BY_ID[3]!.display };
  }

  return { id: null, display: text };
}

/** Chuẩn hóa lý do cư trú (VN): trống mặc định `18 - Chữa bệnh`. */
export function normalizeCsltStayReason(raw: unknown): { id: number | null; display: string } {
  if (raw === null || raw === undefined) {
    return {
      id: CSLT_DEFAULT_STAY_REASON_ID,
      display: CSLT_STAY_REASON_BY_ID[CSLT_DEFAULT_STAY_REASON_ID]!.display,
    };
  }
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    const opt = CSLT_STAY_REASON_BY_ID[raw];
    return opt ? { id: opt.id, display: opt.display } : { id: raw, display: String(raw) };
  }

  const text = cleanText(String(raw));
  if (text === '') {
    return {
      id: CSLT_DEFAULT_STAY_REASON_ID,
      display: CSLT_STAY_REASON_BY_ID[CSLT_DEFAULT_STAY_REASON_ID]!.display,
    };
  }

  const leading = extractLeadingInt(text);
  if (leading !== null) {
    const opt = CSLT_STAY_REASON_BY_ID[leading];
    return opt ? { id: opt.id, display: opt.display } : { id: leading, display: text };
  }

  const norm = stripDiacritics(text).toLowerCase();
  if (norm.includes('chua benh') || norm.includes('kham benh') || norm.includes('dieu tri')) {
    return { id: 18, display: CSLT_STAY_REASON_BY_ID[18]!.display };
  }
  if (norm.includes('du lich')) {
    return { id: 1, display: CSLT_STAY_REASON_BY_ID[1]!.display };
  }
  if (norm.includes('cong tac')) {
    return { id: 2, display: CSLT_STAY_REASON_BY_ID[2]!.display };
  }
  if (norm.includes('hoc tap')) {
    return { id: 3, display: CSLT_STAY_REASON_BY_ID[3]!.display };
  }
  if (norm.includes('tham vieng')) {
    return { id: 4, display: CSLT_STAY_REASON_BY_ID[4]!.display };
  }
  if (norm.includes('hoi nghi')) {
    return { id: 5, display: CSLT_STAY_REASON_BY_ID[5]!.display };
  }
  if (norm.includes('tham than')) {
    return { id: 6, display: CSLT_STAY_REASON_BY_ID[6]!.display };
  }
  if (norm.includes('tu thien')) {
    return { id: 7, display: CSLT_STAY_REASON_BY_ID[7]!.display };
  }
  if (norm.includes('lao dong')) {
    return { id: 19, display: CSLT_STAY_REASON_BY_ID[19]!.display };
  }
  if (norm.includes('muc dich khac') || norm === 'khac') {
    return { id: 20, display: CSLT_STAY_REASON_BY_ID[20]!.display };
  }

  return { id: null, display: text };
}

/** Chuẩn hóa mã quốc tịch theo bảng bí danh ISO (`VN -> VNM`, `DEU/GER -> D`, `UK -> GBR`, `SCO -> SC-`). */
export function normalizeCsltNationality(
  raw: unknown,
  qt: CsltQt,
): { code: string; display: string } {
  const text = raw !== null && raw !== undefined ? cleanText(String(raw)) : '';
  if (text === '') {
    if (qt === 291) {
      return { code: 'VNM', display: 'VNM - Viet Nam' };
    }
    return { code: '', display: '' };
  }

  const dashIdx = text.indexOf(' - ');
  const rawCode = (dashIdx >= 0 ? text.slice(0, dashIdx) : text).trim().toUpperCase();
  const mappedCode = CSLT_NATIONALITY_ALIASES[rawCode] ?? rawCode;

  if (dashIdx >= 0) {
    const rest = text.slice(dashIdx + 3).trim();
    return { code: mappedCode, display: rest ? `${mappedCode} - ${rest}` : mappedCode };
  }

  if (mappedCode === 'VNM') {
    return { code: 'VNM', display: 'VNM - Viet Nam' };
  }

  return { code: mappedCode, display: mappedCode };
}

/**
 * Chuẩn hóa mã Tỉnh/TP (`maTT`) & Phường/Xã (`maPX`) ở tầng fallback thuần:
 * - Hỗ trợ `"713 - Đồng Nai"`, mã `maTT` 3 chữ số, mã GSO2 2 chữ số (63 -> 34 qua `GSO2_TO_MATT`),
 *   và trích `maTT` từ mã xã đầy đủ 9 chữ số (`<maTT>9<gso5>`).
 * - Lưu ý ưu tiên ở server (CSLT-S4): API 7/8 trực tuyến -> file mẫu BCA -> fallback `GSO2_TO_MATT`.
 */
export function normalizeCsltProvinceAndWard(
  rawTinh: unknown,
  rawXa?: unknown,
): { maTT: string; tinhDisplay: string; maPX: string; xaDisplay: string } {
  const tinhText = rawTinh !== null && rawTinh !== undefined ? cleanText(String(rawTinh)) : '';
  const xaText = rawXa !== null && rawXa !== undefined ? cleanText(String(rawXa)) : '';

  let maPX = '';
  let xaDisplay = xaText;
  if (xaText) {
    const dashMatch = /^(\d{5,9})\s*-\s*(.+)$/.exec(xaText);
    if (dashMatch) {
      maPX = dashMatch[1]!;
      xaDisplay = xaText;
    } else if (/^\d{5,9}$/.test(xaText)) {
      maPX = xaText;
      xaDisplay = xaText;
    }
  }

  let maTT = '';
  let tinhDisplay = tinhText;

  if (tinhText) {
    const dashMatch = /^(\d{1,3})\s*-\s*(.+)$/.exec(tinhText);
    const candidateCode = dashMatch ? dashMatch[1]! : /^\d{1,3}$/.test(tinhText) ? tinhText : '';

    if (candidateCode) {
      if (candidateCode.length === 3) {
        maTT = candidateCode;
        const knownName = MATT_NAME_MAP[maTT];
        tinhDisplay = dashMatch ? tinhText : knownName ? `${maTT} - ${knownName}` : maTT;
      } else {
        const gso2 = candidateCode.padStart(2, '0');
        const mapped = GSO2_TO_MATT[gso2];
        if (mapped) {
          maTT = mapped;
          const knownName = MATT_NAME_MAP[maTT];
          tinhDisplay = knownName ? `${maTT} - ${knownName}` : maTT;
        }
      }
    }
  }

  // Fallback suy ngược `maTT` từ mã xã 9 chữ số `<maTT>9<gso5>` nếu chưa có `maTT`
  if (!maTT && /^\d{3}9\d{5}$/.test(maPX)) {
    maTT = maPX.slice(0, 3);
    const knownName = MATT_NAME_MAP[maTT];
    tinhDisplay = knownName ? `${maTT} - ${knownName}` : maTT;
  }

  return { maTT, tinhDisplay, maPX, xaDisplay };
}

// ============================================================================
// Khóa định danh (`recordKey`), Hash thay đổi, Demo-safe & Non-empty Merge (Q18)
// ============================================================================

export interface BuildRecordKeyInput {
  qt: CsltQt;
  soBenhAn?: string;
  soGiayTo?: string;
  soHoChieu?: string;
  ngayDenCsltStr?: string;
}

/**
 * Sinh khóa định danh `recordKey` theo `docs/CSLT-SPEC.md §3.1`:
 * - Có `SoBenhAn` -> `SoBenhAn.trim().slice(0, 64)`.
 * - Không có `SoBenhAn` -> `hash:<sha256_hex_lower("<qt>|<DOC_UPPER>|<YYYY-MM-DD>").slice(0, 20)>`.
 */
export function buildCsltRecordKey(input: BuildRecordKeyInput): string {
  const soBenhAn = cleanText(input.soBenhAn ?? '');
  if (soBenhAn !== '') {
    return soBenhAn.slice(0, 64);
  }
  const doc = cleanText(
    input.qt === 0 ? (input.soHoChieu || input.soGiayTo || '') : (input.soGiayTo || ''),
  ).toUpperCase();
  const datePart = cleanText(input.ngayDenCsltStr ?? '').slice(0, 10);
  const digest = sha256HexLower(`${input.qt}|${doc}|${datePart}`).slice(0, 20);
  return `hash:${digest}`;
}

/** Tính băm SHA-256 xác định các trường dữ liệu nghiệp vụ của HSBA để phát hiện thay đổi. */
export function computeCsltCaseHash(fields: CsltCaseFields): string {
  const canonical = JSON.stringify({
    qt: fields.qt,
    soBenhAn: fields.soBenhAn,
    hoTen: fields.hoTen,
    gioiTinh: fields.gioiTinh,
    ngayThangNamSinhStr: fields.ngayThangNamSinhStr,
    loaiNgayThangNamSinh: fields.loaiNgayThangNamSinh,
    quocTich: fields.quocTich,
    loaiGiayTo: fields.loaiGiayTo,
    tenGiayToKhac: fields.tenGiayToKhac,
    soGiayTo: fields.soGiayTo,
    soHoChieu: fields.soHoChieu,
    soDienThoai: fields.soDienThoai,
    noiCuTru: fields.noiCuTru,
    maTT: fields.maTT,
    maPX: fields.maPX,
    diaChi: fields.diaChi,
    ngayDenCsltStr: fields.ngayDenCsltStr,
    ngayDiDuKienStr: fields.ngayDiDuKienStr,
    ngayTraPhongStr: fields.ngayTraPhongStr,
    thoiHanTamTruStr: fields.thoiHanTamTruStr,
    soPhong: fields.soPhong,
    lyDoCuTru: fields.lyDoCuTru,
    lyDoChiTiet: fields.lyDoChiTiet,
    ghiChu: fields.ghiChu,
  });
  return sha256HexLower(canonical);
}

/**
 * Kiểm tra hồ sơ có phải dữ liệu giả an toàn cho môi trường `CSLT_ENV=demo` hay không (`Q19`, `CSLT-SPEC §8 #2`).
 * Không phân biệt hoa/thường sau `.trim()`:
 * - `soBenhAn` bắt đầu bằng `TESTBA` HOẶC
 * - `hoTen` bắt đầu bằng `TEST` hoặc `[TEST]`.
 */
export function isDemoSafeCsltRecord(record: {
  soBenhAn?: string;
  hoTen?: string;
}): boolean {
  const sba = cleanText(record.soBenhAn ?? '').toUpperCase();
  if (sba.startsWith('TESTBA')) {
    return true;
  }
  const name = cleanText(record.hoTen ?? '').toUpperCase();
  if (name.startsWith('TEST') || name.startsWith('[TEST]')) {
    return true;
  }
  return false;
}

export interface MergeCsltCaseOptions {
  /** Nếu `true`, ghi đè toàn bộ theo nguồn (kể cả xóa trắng trường nhân viên đã sửa tay). Mặc định `false`. */
  overwriteEmpty?: boolean;
}

function isNonEmptyString(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Luật gộp bảo toàn dữ liệu đã sửa tay (`Non-empty Merge` — `Q18`, `CSLT-SPEC.md §4.1`):
 * - Khi `overwriteEmpty = false` (mặc định): chỉ ghi đè các trường từ `incoming` có giá trị khác rỗng;
 *   tuyệt đối KHÔNG dùng giá trị rỗng từ nguồn để xóa đè dữ liệu nhân viên đã bổ sung trong `existing`.
 * - Khi `overwriteEmpty = true`: trả về bản sao đầy đủ của `incoming`.
 */
export function mergeCsltCaseFields(
  existing: CsltCaseFields,
  incoming: CsltCaseFields,
  options: MergeCsltCaseOptions = {},
): CsltCaseFields {
  if (options.overwriteEmpty === true) {
    return { ...incoming };
  }

  const merged: CsltCaseFields = {
    qt: incoming.qt,
    soBenhAn: isNonEmptyString(incoming.soBenhAn) ? incoming.soBenhAn : existing.soBenhAn,
    hoTen: isNonEmptyString(incoming.hoTen) ? incoming.hoTen : existing.hoTen,
    gioiTinh: isNonEmptyString(incoming.gioiTinh) ? incoming.gioiTinh : existing.gioiTinh,
    gioiTinhDisplay: isNonEmptyString(incoming.gioiTinh)
      ? incoming.gioiTinhDisplay
      : isNonEmptyString(incoming.gioiTinhDisplay) && !isNonEmptyString(existing.gioiTinh)
        ? incoming.gioiTinhDisplay
        : existing.gioiTinhDisplay,
    ngayThangNamSinhStr: isNonEmptyString(incoming.ngayThangNamSinhStr)
      ? incoming.ngayThangNamSinhStr
      : existing.ngayThangNamSinhStr,
    ngaySinhDisplay: isNonEmptyString(incoming.ngaySinhDisplay)
      ? incoming.ngaySinhDisplay
      : existing.ngaySinhDisplay,
    loaiNgayThangNamSinh: isNonEmptyString(incoming.ngayThangNamSinhStr)
      ? incoming.loaiNgayThangNamSinh
      : existing.loaiNgayThangNamSinh,
    ngaySinhDungDenRaw: isNonEmptyString(incoming.ngaySinhDungDenRaw)
      ? incoming.ngaySinhDungDenRaw
      : existing.ngaySinhDungDenRaw,
    quocTich: isNonEmptyString(incoming.quocTich) ? incoming.quocTich : existing.quocTich,
    quocTichDisplay: isNonEmptyString(incoming.quocTichDisplay)
      ? incoming.quocTichDisplay
      : existing.quocTichDisplay,
    loaiGiayTo: incoming.loaiGiayTo !== null ? incoming.loaiGiayTo : existing.loaiGiayTo,
    loaiGiayToDisplay:
      incoming.loaiGiayTo !== null
        ? incoming.loaiGiayToDisplay
        : isNonEmptyString(incoming.loaiGiayToDisplay) && existing.loaiGiayTo === null
          ? incoming.loaiGiayToDisplay
          : existing.loaiGiayToDisplay,
    tenGiayToKhac: isNonEmptyString(incoming.tenGiayToKhac)
      ? incoming.tenGiayToKhac
      : existing.tenGiayToKhac,
    soGiayTo: isNonEmptyString(incoming.soGiayTo) ? incoming.soGiayTo : existing.soGiayTo,
    soHoChieu: isNonEmptyString(incoming.soHoChieu) ? incoming.soHoChieu : existing.soHoChieu,
    soDienThoai: isNonEmptyString(incoming.soDienThoai)
      ? incoming.soDienThoai
      : existing.soDienThoai,
    noiCuTru: incoming.noiCuTru !== null ? incoming.noiCuTru : existing.noiCuTru,
    noiCuTruDisplay:
      incoming.noiCuTru !== null ? incoming.noiCuTruDisplay : existing.noiCuTruDisplay,
    maTT: isNonEmptyString(incoming.maTT) ? incoming.maTT : existing.maTT,
    tinhDisplay: isNonEmptyString(incoming.maTT)
      ? incoming.tinhDisplay
      : isNonEmptyString(incoming.tinhDisplay) && !isNonEmptyString(existing.maTT)
        ? incoming.tinhDisplay
        : existing.tinhDisplay,
    maPX: isNonEmptyString(incoming.maPX) ? incoming.maPX : existing.maPX,
    xaDisplay: isNonEmptyString(incoming.maPX)
      ? incoming.xaDisplay
      : isNonEmptyString(incoming.xaDisplay) && !isNonEmptyString(existing.maPX)
        ? incoming.xaDisplay
        : existing.xaDisplay,
    diaChi: isNonEmptyString(incoming.diaChi) ? incoming.diaChi : existing.diaChi,
    ngayDenCsltStr: isNonEmptyString(incoming.ngayDenCsltStr)
      ? incoming.ngayDenCsltStr
      : existing.ngayDenCsltStr,
    ngayDiDuKienStr: isNonEmptyString(incoming.ngayDiDuKienStr)
      ? incoming.ngayDiDuKienStr
      : existing.ngayDiDuKienStr,
    ngayTraPhongStr: isNonEmptyString(incoming.ngayTraPhongStr)
      ? incoming.ngayTraPhongStr
      : existing.ngayTraPhongStr,
    thoiHanTamTruStr: isNonEmptyString(incoming.thoiHanTamTruStr)
      ? incoming.thoiHanTamTruStr
      : existing.thoiHanTamTruStr,
    soPhong: isNonEmptyString(incoming.soPhong) ? incoming.soPhong : existing.soPhong,
    lyDoCuTru: incoming.lyDoCuTru !== null ? incoming.lyDoCuTru : existing.lyDoCuTru,
    lyDoCuTruDisplay:
      incoming.lyDoCuTru !== null ? incoming.lyDoCuTruDisplay : existing.lyDoCuTruDisplay,
    lyDoChiTiet: isNonEmptyString(incoming.lyDoChiTiet)
      ? incoming.lyDoChiTiet
      : existing.lyDoChiTiet,
    ghiChu: isNonEmptyString(incoming.ghiChu) ? incoming.ghiChu : existing.ghiChu,
  };

  const anhHoChieuB64 = isNonEmptyString(incoming.anhHoChieuB64)
    ? incoming.anhHoChieuB64
    : existing.anhHoChieuB64;
  if (anhHoChieuB64 !== undefined) {
    merged.anhHoChieuB64 = anhHoChieuB64;
  }

  const anhTruocB64 = isNonEmptyString(incoming.anhTruocB64)
    ? incoming.anhTruocB64
    : existing.anhTruocB64;
  if (anhTruocB64 !== undefined) {
    merged.anhTruocB64 = anhTruocB64;
  }

  const anhSauB64 = isNonEmptyString(incoming.anhSauB64)
    ? incoming.anhSauB64
    : existing.anhSauB64;
  if (anhSauB64 !== undefined) {
    merged.anhSauB64 = anhSauB64;
  }

  return merged;
}

// ============================================================================
// Ánh xạ 1 dòng JSON từ HIS (`POST /api/baocaobv/soluutru`) -> `CsltCaseFields`
// ============================================================================

export type RawHisSoluutruRow = Readonly<Record<string, unknown>>;

function pickFirst(row: RawHisSoluutruRow, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      const val = row[key];
      if (typeof val !== 'string' || val.trim() !== '') {
        return val;
      }
    }
  }
  return undefined;
}

/**
 * Chuẩn hóa một dòng JSON từ API HIS `/api/baocaobv/soluutru` sang `CsltCaseFields`.
 * - Giữ nguyên số `0` đầu của `SoGiayTo` / `SoHoChieu` / `SoDienThoai`.
 * - Không tự bịa `DenNgay` hoặc `TamTruDen` khi trống.
 * - Giới tính theo chuẩn BHXH (`0`/`"0"` = Nam, `1`/`"1"` = Nữ).
 */
export function normalizeHisRowToCsltCase(row: RawHisSoluutruRow, qt: CsltQt): CsltCaseFields {
  const soBenhAn = cleanText(String(pickFirst(row, ['SoBenhAn', 'soBenhAn']) ?? ''));
  const hoTen = cleanText(String(pickFirst(row, ['TenBenhNhan', 'HoTen', 'hoTen']) ?? ''));
  const gender = normalizeCsltGender(pickFirst(row, ['GioiTinh', 'gioiTinh']));
  const dob = parseDobForCslt(
    pickFirst(row, ['NamSinh', 'NgaySinh', 'ngayThangNamSinhStr']),
    pickFirst(row, ['NgaySinhDungDen', 'loaiNgayThangNamSinh']),
  );
  const nationality = normalizeCsltNationality(
    pickFirst(row, ['QuocTich', 'QuocGia', 'quocTich']),
    qt,
  );

  const docType =
    qt === 291
      ? normalizeCsltDocumentType(pickFirst(row, ['LoaiGT', 'LoaiGiayTo', 'loaiGiayTo']))
      : { id: null, display: '' };

  const rawSoGiayTo = cleanText(String(pickFirst(row, ['SoGiayTo', 'soGiayTo']) ?? ''));
  const rawSoHoChieu = cleanText(String(pickFirst(row, ['SoHoChieu', 'soHoChieu', 'soHc']) ?? ''));
  const soHoChieu = qt === 0 ? rawSoHoChieu || rawSoGiayTo : rawSoHoChieu;
  const soGiayTo = qt === 291 ? rawSoGiayTo : rawSoGiayTo;

  const residence =
    qt === 291
      ? normalizeCsltResidenceType(pickFirst(row, ['LoaiCuTru', 'NoiCuTru', 'noiCuTru']))
      : { id: null, display: '' };

  const provinceWard =
    qt === 291
      ? normalizeCsltProvinceAndWard(
          pickFirst(row, ['Tinh', 'maTT']),
          pickFirst(row, ['Xa', 'Phuong', 'maPX']),
        )
      : { maTT: '', tinhDisplay: '', maPX: '', xaDisplay: '' };

  const stayReason =
    qt === 291
      ? normalizeCsltStayReason(pickFirst(row, ['LyDoLuuTru', 'LyDoCuTru', 'lyDoCuTru']))
      : { id: null, display: '' };

  const rawLyDoChiTiet = cleanText(
    String(pickFirst(row, ['NhapLyDo', 'LyDoChiTiet', 'lyDoChiTiet']) ?? ''),
  );
  const lyDoChiTiet =
    qt === 291 && stayReason.id === CSLT_OTHER_STAY_REASON_ID ? rawLyDoChiTiet : '';

  const ngayDenCsltStr = formatDateTimeForCslt(
    pickFirst(row, ['TuNgay', 'ngayDenCsltStr']),
    '00:00:00',
  );
  const ngayDiDuKienStr = formatDateTimeForCslt(
    pickFirst(row, ['DenNgay', 'ngayDiDuKienStr']),
    '23:59:59',
  );
  const rawNgayTraPhong = formatDateTimeForCslt(
    pickFirst(row, ['NgayTraPhong', 'ngayTraPhongStr']),
    '23:59:59',
  );
  const ngayTraPhongStr = rawNgayTraPhong || ngayDiDuKienStr;

  const thoiHanTamTruStr = formatDateTimeForCslt(
    pickFirst(row, ['TamTruDen', 'tamTruDen', 'ThoiHanTamTru', 'thoiHanTamTruStr']),
    '23:59:59',
  );

  return {
    qt,
    soBenhAn,
    hoTen,
    gioiTinh: gender.code || gender.display,
    gioiTinhDisplay: gender.display,
    ngayThangNamSinhStr: dob.dateStr,
    ngaySinhDisplay: dob.display,
    loaiNgayThangNamSinh: dob.precision,
    ngaySinhDungDenRaw: dob.rawPrecisionDisplay,
    quocTich: nationality.code,
    quocTichDisplay: nationality.display,
    loaiGiayTo: docType.id,
    loaiGiayToDisplay: docType.display,
    tenGiayToKhac: cleanText(String(pickFirst(row, ['TenGT', 'tenGiayToKhac']) ?? '')),
    soGiayTo,
    soHoChieu,
    soDienThoai: cleanText(String(pickFirst(row, ['SoDienThoai', 'soDienThoai']) ?? '')),
    noiCuTru: residence.id,
    noiCuTruDisplay: residence.display,
    maTT: provinceWard.maTT,
    tinhDisplay: provinceWard.tinhDisplay,
    maPX: provinceWard.maPX,
    xaDisplay: provinceWard.xaDisplay,
    diaChi: cleanText(String(pickFirst(row, ['DiaChiChiTiet', 'DiaChi', 'diaChi']) ?? '')),
    ngayDenCsltStr,
    ngayDiDuKienStr,
    ngayTraPhongStr,
    thoiHanTamTruStr,
    soPhong: cleanText(String(pickFirst(row, ['Khoa', 'SoPhong', 'soPhong']) ?? '')),
    lyDoCuTru: stayReason.id,
    lyDoCuTruDisplay: stayReason.display,
    lyDoChiTiet,
    ghiChu: cleanText(String(pickFirst(row, ['GhiChu', 'ghiChu']) ?? '')),
  };
}

// ============================================================================
// Payload Builders cô lập tuyệt đối `SoBenhAn`, `recordKey`, `PortalStatus`
// ============================================================================

/**
 * Dựng payload API 4 (Khai báo tạm trú Người nước ngoài).
 * - Dùng `soHoChieu` (KHÔNG dùng `soHc`).
 * - Tự chuẩn hóa `NgaySinhDungDen = "M"` -> `loaiNgayThangNamSinh: "Y"` + `<YYYY>-01-01`.
 * - Tuyệt đối KHÔNG chứa `soBenhAn`, `recordKey`, `portalStatus`.
 */
export function buildCsltApi4PayloadItem(fields: CsltCaseFields): CsltApi4ForeignDeclareItem {
  const dob = parseDobForCslt(
    fields.ngayThangNamSinhStr,
    fields.ngaySinhDungDenRaw || fields.loaiNgayThangNamSinh,
  );
  const item: CsltApi4ForeignDeclareItem = {
    hoTen: fields.hoTen,
    quocTich: fields.quocTich,
    soHoChieu: fields.soHoChieu,
    gioiTinh: fields.gioiTinh,
    loaiNgayThangNamSinh: dob.precision,
    ngayThangNamSinhStr: dob.dateStr,
    ngayDenCsltStr: fields.ngayDenCsltStr,
    ngayDiDuKienStr: fields.ngayDiDuKienStr,
    soPhong: fields.soPhong,
    thoiHanTamTruStr: fields.thoiHanTamTruStr,
  };
  if (fields.anhHoChieuB64) {
    item.anhHoChieuB64 = fields.anhHoChieuB64;
  }
  return item;
}

/**
 * Dựng payload API 5 (Khai báo lưu trú Công dân Việt Nam).
 * - Khi `lyDoCuTru !== 20`: tự bỏ trống / không gửi `lyDoChiTiet`.
 * - Chỉ gửi `noiCuTru` khi là số nguyên dương.
 * - Tuyệt đối KHÔNG chứa `soBenhAn`, `recordKey`, `portalStatus`.
 */
export function buildCsltApi5PayloadItem(fields: CsltCaseFields): CsltApi5VnDeclareItem {
  const lyDoCuTru = fields.lyDoCuTru ?? CSLT_DEFAULT_STAY_REASON_ID;
  const item: CsltApi5VnDeclareItem = {
    hoTen: fields.hoTen,
    gioiTinh: fields.gioiTinh,
    ngayThangNamSinhStr: fields.ngayThangNamSinhStr,
    ngayDenCsltStr: fields.ngayDenCsltStr,
    ngayDiDuKienStr: fields.ngayDiDuKienStr,
    soPhong: fields.soPhong,
    lyDoCuTru,
    loaiGiayTo: fields.loaiGiayTo ?? 0,
    soGiayTo: fields.soGiayTo,
  };

  if (fields.soDienThoai) {
    item.soDienThoai = fields.soDienThoai;
  }
  if (fields.ghiChu) {
    item.ghiChu = fields.ghiChu;
  }
  if (fields.noiCuTru !== null && Number.isInteger(fields.noiCuTru) && fields.noiCuTru > 0) {
    item.noiCuTru = fields.noiCuTru;
  }
  if (fields.maTT) {
    item.maTT = fields.maTT;
  }
  if (fields.maPX) {
    item.maPX = fields.maPX;
  }
  if (fields.diaChi) {
    item.diaChi = fields.diaChi;
  }
  if (lyDoCuTru === CSLT_OTHER_STAY_REASON_ID && fields.lyDoChiTiet.trim() !== '') {
    item.lyDoChiTiet = fields.lyDoChiTiet.trim();
  }
  if (fields.anhTruocB64) {
    item.anhTruocB64 = fields.anhTruocB64;
  }
  if (fields.anhSauB64) {
    item.anhSauB64 = fields.anhSauB64;
  }

  return item;
}

/** Dựng payload API 12 (Đổi ngày đi Công dân Việt Nam — `TS` / `GH`). */
export function buildCsltApi12PayloadItem(
  fields: CsltCaseFields,
  loai: CsltDoiNgayLoai,
  thoiGianStr?: string,
): CsltApi12VnChangeDateItem {
  const item: CsltApi12VnChangeDateItem = {
    loai,
    soGiayTo: fields.soGiayTo,
    loaiGiayTo: fields.loaiGiayTo ?? 0,
  };
  if (loai === 'GH' && thoiGianStr) {
    item.thoiGianStr = thoiGianStr;
  }
  return item;
}

/**
 * Dựng payload API 13 (Đổi ngày đi Người nước ngoài — `TS` / `GH`).
 * QUAN TRỌNG: API 13 bắt buộc dùng trường **`soHc`** (KHÁC `soHoChieu` ở API 4!).
 */
export function buildCsltApi13PayloadItem(
  fields: CsltCaseFields,
  loai: CsltDoiNgayLoai,
  options?: { thoiGianStr?: string; thoiHanTamTruVnStr?: string },
): CsltApi13ForeignChangeDateItem {
  const item: CsltApi13ForeignChangeDateItem = {
    loai,
    soHc: fields.soHoChieu,
    quocTich: fields.quocTich,
  };
  if (loai === 'GH') {
    if (options?.thoiGianStr) {
      item.thoiGianStr = options.thoiGianStr;
    }
    if (options?.thoiHanTamTruVnStr) {
      item.thoiHanTamTruVnStr = options.thoiHanTamTruVnStr;
    }
  }
  return item;
}
