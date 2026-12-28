import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import {
  cleanText,
  CSLT_DEFAULT_STAY_REASON_ID,
  CSLT_DOCUMENT_TYPE_BY_ID,
  CSLT_OTHER_STAY_REASON_ID,
  CSLT_RESIDENCE_TYPE_BY_ID,
  CSLT_STAY_REASON_BY_ID,
  DEPARTMENT_ITEMS,
  formatDateDMY,
  formatDateTimeForCslt,
  GSO2_TO_MATT,
  MATT_NAME_MAP,
  normalizeCsltDocumentType,
  normalizeCsltGender,
  normalizeCsltNationality,
  normalizeCsltResidenceType,
  normalizeCsltStayReason,
  parseCsltDateTime,
  parseDobForCslt,
  parseYmd,
  type CsltCaseFields,
  type CsltCaseStatus,
  type CsltQt,
  type CsltSourceType,
} from '@gksk/shared';
import type { CsltCaseLastAction, CsltCaseRow } from '../db/types.js';
import { AppError } from '../middleware/errorHandler.js';
import { computeCrc32 } from '../services/exportService.js';
import {
  extractExcelCellValue,
  hasXlsxMagicBytes,
} from '../services/importService.js';
import type {
  CsltNationalityItem,
  CsltProvinceItem,
  CsltWardItem,
} from './csltClient.js';

/** Giới hạn kích thước file Excel CSLT tải lên: 5 MB (CSLT-SPEC.md §2.2). */
export const MAX_CSLT_EXCEL_FILE_BYTES = 5 * 1024 * 1024;

/** Giới hạn số dòng dữ liệu tối đa khi Import Excel CSLT: 2.000 dòng (CSLT-SPEC.md §2.2). */
export const MAX_CSLT_EXCEL_DATA_ROWS = 2000;

/** Trần thu gọn dải `<dataValidation sqref="...1048576">` tránh OOM `exceljs` (Q25). */
export const CSLT_DATA_VALIDATION_MAX_ROW = 2000;

export const CSLT_VN_TEMPLATE_FILENAME = 'tblt_vn_import.xlsx';
export const CSLT_NN_TEMPLATE_FILENAME = 'tblt_nn_import.xlsx';

export const CSLT_VN_SHEET_NAME = 'DS_KHACH_VIET_NAM_LUU_TRU';
export const CSLT_NN_SHEET_NAME = 'KBTT';
export const CSLT_RECONCILE_VN_SHEET_NAME = 'CSLT_DOI_SOAT_VN';
export const CSLT_RECONCILE_NN_SHEET_NAME = 'CSLT_DOI_SOAT_NNN';

export const CSLT_VN_COL_COUNT = 19;
export const CSLT_NN_COL_COUNT = 12;

export const CSLT_RECONCILE_TRAILING_COLUMNS = [
  'SO_BENH_AN',
  'NGAY_GIO_DEN_GOC',
  'NGAY_GIO_DI_GOC',
  'THOI_HAN_TAM_TRU_GOC',
  'MOI_TRUONG_CONG',
  'TRANG_THAI_CONG',
  'HANH_DONG_CUOI',
  'GIA_HAN_DEN',
  'THOI_GIAN_CAP_NHAT',
  'NGUOI_THAO_TAC',
  'CHI_TIET_LOI_PHAN_HOI',
] as const;

export const CSLT_RECONCILE_VN_COLUMNS = [
  'STT',
  'HO_TEN',
  'NGAY_SINH',
  'GIOI_TINH',
  'QUOC_TICH',
  'LOAI_GIAY_TO',
  'TEN_GIAY_TO',
  'SO_GIAY_TO',
  'SO_DIEN_THOAI',
  'NOI_CU_TRU',
  'TINH_THANH_PHO',
  'PHUONG_XA',
  'DIA_CHI_CHI_TIET',
  'NGAY_DEN',
  'NGAY_DI_DU_KIEN',
  'SO_PHONG_KHOA',
  'LY_DO_CU_TRU',
  'NHAP_LY_DO',
  'GHI_CHU',
  ...CSLT_RECONCILE_TRAILING_COLUMNS,
] as const;

export const CSLT_RECONCILE_NN_COLUMNS = [
  'STT',
  'HO_TEN',
  'NGAY_SINH',
  'NGAY_SINH_DUNG_DEN',
  'GIOI_TINH',
  'MA_QUOC_TICH',
  'SO_HO_CHIEU',
  'SO_PHONG',
  'NGAY_DEN',
  'NGAY_DI_DU_KIEN',
  'NGAY_TRA_PHONG',
  'THOI_HAN_TAM_TRU',
  ...CSLT_RECONCILE_TRAILING_COLUMNS,
] as const;

const CSLT_RECONCILE_IGNORED_ON_IMPORT = new Set<string>([
  'STT',
  'MOI_TRUONG_CONG',
  'TRANG_THAI_CONG',
  'HANH_DONG_CUOI',
  'GIA_HAN_DEN',
  'THOI_GIAN_CAP_NHAT',
  'NGUOI_THAO_TAC',
  'CHI_TIET_LOI_PHAN_HOI',
]);

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
};

const DATA_FONT: Partial<ExcelJS.Font> = {
  name: 'Times New Roman',
  size: 11,
};

const NO_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'none',
};

// ============================================================================
// Resolve thư mục assets (tương thích cả `src/` lẫn bản build `dist/`)
// ============================================================================

/**
 * Tự động dò đường dẫn `server/assets/cslt-templates/` ở cả 2 chế độ chạy
 * mã nguồn TypeScript (`server/src/cslt/`) lẫn bản biên dịch (`server/dist/cslt/`).
 */
export function resolveCsltTemplatesDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '..', '..', 'assets', 'cslt-templates'),
    path.resolve(currentDir, '..', '..', '..', 'assets', 'cslt-templates'),
    path.resolve(process.cwd(), 'server', 'assets', 'cslt-templates'),
    path.resolve(process.cwd(), 'assets', 'cslt-templates'),
  ];

  for (const dir of candidates) {
    const vnPath = path.join(dir, CSLT_VN_TEMPLATE_FILENAME);
    const nnPath = path.join(dir, CSLT_NN_TEMPLATE_FILENAME);
    if (fs.existsSync(vnPath) && fs.existsSync(nnPath)) {
      return dir;
    }
  }

  throw new AppError(
    'CSLT_TEMPLATE_NOT_FOUND',
    'Không tìm thấy thư mục biểu mẫu gốc CSLT (server/assets/cslt-templates/{tblt_vn_import,tblt_nn_import}.xlsx).',
    500,
  );
}

// ============================================================================
// Q25 — Thu gọn `<dataValidation sqref="...1048576">` -> `...2000` trên ZIP RAM
// ============================================================================

function clampSqrefRows(sqref: string, maxRow: number): string {
  return sqref.replace(
    /(\$?[A-Za-z]{1,3})(\$?)(\d+)\b/g,
    (fullMatch, colPart: string, dollarRow: string, rowDigits: string) => {
      const rowNum = Number.parseInt(rowDigits, 10);
      if (!Number.isFinite(rowNum) || rowNum <= maxRow) {
        return fullMatch;
      }
      return `${colPart}${dollarRow}${maxRow}`;
    },
  );
}

/**
 * Thu gọn mọi dải `<dataValidation sqref="...1048576">` (hoặc dòng > `maxRow`)
 * trong các entry `xl/worksheets/sheet*.xml` về `maxRow` (mặc định `2000`) ngay
 * trên buffer ZIP trong RAM trước khi nạp vào `exceljs`.
 *
 * Mục đích (`Q25`): `tblt_vn_import.xlsx` gốc có 8 dải tới dòng `1048576` khiến
 * `exceljs@4.4.0` bung ra 8,38 triệu khóa (~14s / dễ OOM). Sau khi thu gọn về
 * `2000`, `exceljs` nạp chỉ trong ~170ms và vẫn giữ dropdown cho 2.000 dòng.
 */
export function sanitizeXlsxDataValidations(
  buffer: Buffer,
  maxRow: number = CSLT_DATA_VALIDATION_MAX_ROW,
): Buffer {
  if (!hasXlsxMagicBytes(buffer) || buffer.length < 22) {
    return buffer;
  }

  let eocdOffset = -1;
  const minEocdOffset = Math.max(0, buffer.length - 65_557);
  for (let i = buffer.length - 22; i >= minEocdOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    return buffer;
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (
    totalEntries === 0xffff ||
    centralDirOffset === 0xffffffff ||
    centralDirOffset >= buffer.length
  ) {
    // ZIP64 hoặc định dạng không chuẩn — trả nguyên buffer
    return buffer;
  }

  interface RebuiltEntry {
    localHeader: Buffer;
    compressedData: Buffer;
    centralHeader: Buffer;
  }

  const rebuiltEntries: RebuiltEntry[] = [];
  let anyChanged = false;
  let ptr = centralDirOffset;
  let runningOffset = 0;

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (ptr + 46 > buffer.length || buffer.readUInt32LE(ptr) !== 0x02014b50) {
      return buffer;
    }

    const origFlags = buffer.readUInt16LE(ptr + 8);
    const origMethod = buffer.readUInt16LE(ptr + 10);
    const origCrc = buffer.readUInt32LE(ptr + 16);
    const origCompSize = buffer.readUInt32LE(ptr + 20);
    const origUncompSize = buffer.readUInt32LE(ptr + 24);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);

    const centralEnd = ptr + 46 + nameLen + extraLen + commentLen;
    if (
      centralEnd > buffer.length ||
      localOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localOffset) !== 0x04034b50
    ) {
      return buffer;
    }

    const entryName = buffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const localHeaderEnd = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = localHeaderEnd + origCompSize;
    if (dataEnd > buffer.length) {
      return buffer;
    }

    const origLocalHeader = buffer.subarray(localOffset, localHeaderEnd);
    const origCentralHeader = buffer.subarray(ptr, centralEnd);
    const origCompData = buffer.subarray(localHeaderEnd, dataEnd);

    let nextFlags = origFlags;
    let nextMethod = origMethod;
    let nextCrc = origCrc;
    let nextCompSize = origCompSize;
    let nextUncompSize = origUncompSize;
    let nextCompData: Buffer = origCompData;

    if (
      /^xl\/worksheets\/sheet\d+\.xml$/i.test(entryName) &&
      (origMethod === 0 || origMethod === 8)
    ) {
      let xmlBuf: Buffer;
      try {
        xmlBuf =
          origMethod === 0 ? origCompData : zlib.inflateRawSync(origCompData);
      } catch {
        return buffer;
      }

      const xmlStr = xmlBuf.toString('utf8');
      let entryModified = false;
      const sanitizedXml = xmlStr.replace(
        /(<dataValidation\b[^>]*\bsqref=")([^"]*)(")/g,
        (_match, prefix: string, sqref: string, suffix: string) => {
          const clamped = clampSqrefRows(sqref, maxRow);
          if (clamped !== sqref) {
            entryModified = true;
          }
          return `${prefix}${clamped}${suffix}`;
        },
      );

      if (entryModified) {
        anyChanged = true;
        const rawOut = Buffer.from(sanitizedXml, 'utf8');
        nextCompData = zlib.deflateRawSync(rawOut, { level: 6 });
        nextMethod = 8;
        nextFlags = origFlags & ~0x0008; // xóa bit data descriptor vì header đã ghi CRC/kích thước chuẩn
        nextCrc = computeCrc32(rawOut);
        nextCompSize = nextCompData.length;
        nextUncompSize = rawOut.length;
      }
    }

    // Xóa bit 3 (data descriptor) trên entry được dựng lại vì chúng ta chỉ copy `origCompData`
    const cleanFlags = nextFlags & ~0x0008;
    const localHeader = Buffer.from(origLocalHeader);
    localHeader.writeUInt16LE(cleanFlags, 6);
    localHeader.writeUInt16LE(nextMethod, 8);
    localHeader.writeUInt32LE(nextCrc, 14);
    localHeader.writeUInt32LE(nextCompSize, 18);
    localHeader.writeUInt32LE(nextUncompSize, 22);

    const centralHeader = Buffer.from(origCentralHeader);
    centralHeader.writeUInt16LE(cleanFlags, 8);
    centralHeader.writeUInt16LE(nextMethod, 10);
    centralHeader.writeUInt32LE(nextCrc, 16);
    centralHeader.writeUInt32LE(nextCompSize, 20);
    centralHeader.writeUInt32LE(nextUncompSize, 24);
    centralHeader.writeUInt32LE(runningOffset, 42);

    rebuiltEntries.push({ localHeader, compressedData: nextCompData, centralHeader });
    runningOffset += localHeader.length + nextCompData.length;
    ptr = centralEnd;
  }

  if (!anyChanged) {
    return buffer;
  }

  const centralDirBuffer = Buffer.concat(
    rebuiltEntries.map((entry) => entry.centralHeader),
  );
  const newEocd = Buffer.from(buffer.subarray(eocdOffset));
  newEocd.writeUInt32LE(centralDirBuffer.length, 12);
  newEocd.writeUInt32LE(runningOffset, 16);

  const chunks: Buffer[] = [];
  for (const entry of rebuiltEntries) {
    chunks.push(entry.localHeader, entry.compressedData);
  }
  chunks.push(centralDirBuffer, newEocd);
  return Buffer.concat(chunks);
}

async function loadWorkbookFromBuffer(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const sanitized = sanitizeXlsxDataValidations(buffer, CSLT_DATA_VALIDATION_MAX_ROW);
  const workbook = new ExcelJS.Workbook();
  const ab = sanitized.buffer.slice(
    sanitized.byteOffset,
    sanitized.byteOffset + sanitized.byteLength,
  ) as ArrayBuffer;
  await workbook.xlsx.load(ab);
  return workbook;
}

// ============================================================================
// Danh mục Offline từ 2 file mẫu gốc BCA (`TINH_THANH`, `PHUONG_XA`, `DANH_MUC`, `Lookup`)
// ============================================================================

export interface CsltOfflineProvince {
  maTT: string;
  tenTT: string;
  display: string;
}

export interface CsltOfflineWard {
  maPhuongXa: string;
  tenPhuongXa: string;
  maTT: string;
  display: string;
}

export interface CsltOfflineCatalogs {
  provinces: CsltOfflineProvince[];
  provinceByMaTT: Map<string, CsltOfflineProvince>;
  wards: CsltOfflineWard[];
  wardByCode: Map<string, CsltOfflineWard>;
  wardsByMaTT: Map<string, CsltOfflineWard[]>;
  wardsByGso5: Map<string, CsltOfflineWard[]>;
  nationalitiesByCode: Map<string, string>;
  documentTypes: Array<{ id: number; name: string; display: string }>;
  residenceTypes: Array<{ id: number; name: string; display: string }>;
  stayReasons: Array<{ id: number; name: string; display: string }>;
  genders: string[];
  dobPrecisions: string[];
}

export interface CsltLiveCatalogOverrides {
  nationalities?: readonly CsltNationalityItem[];
  provinces?: readonly CsltProvinceItem[];
  wardsByMaTT?: ReadonlyMap<string, readonly CsltWardItem[]>;
}

let cachedOfflineCatalogs: {
  cacheKey: string;
  data: CsltOfflineCatalogs;
} | null = null;

function stripVnDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function cellText(row: ExcelJS.Row, colIndex: number): string {
  const { rawValue } = extractExcelCellValue(row.getCell(colIndex));
  if (rawValue === null || rawValue === undefined) {
    return '';
  }
  return cleanText(String(rawValue));
}

function parseIdDashName(raw: string): { id: number; name: string; display: string } | null {
  const m = /^(\d+)\s*-\s*(.+)$/.exec(raw.trim());
  if (!m) {
    return null;
  }
  const id = Number.parseInt(m[1]!, 10);
  const name = m[2]!.trim();
  if (!Number.isInteger(id) || id <= 0 || !name) {
    return null;
  }
  return { id, name, display: `${id} - ${name}` };
}

function parseCodeDashName(raw: string): { code: string; name: string; display: string } | null {
  const m = /^([A-Za-z0-9-]+)\s*-\s*(.+)$/.exec(raw.trim());
  if (!m) {
    return null;
  }
  const code = m[1]!.trim().toUpperCase();
  const name = m[2]!.trim();
  if (!code || !name) {
    return null;
  }
  return { code, name, display: `${code} - ${name}` };
}

/**
 * Đọc và cache theo `mtimeMs` toàn bộ danh mục offline từ `tblt_vn_import.xlsx`
 * (`TINH_THANH`, `PHUONG_XA`, `DANH_MUC`) và `tblt_nn_import.xlsx` (`Lookup`).
 */
export async function loadOfflineCsltCatalogs(
  templatesDir?: string,
): Promise<CsltOfflineCatalogs> {
  const dir = templatesDir ?? resolveCsltTemplatesDir();
  const vnPath = path.join(dir, CSLT_VN_TEMPLATE_FILENAME);
  const nnPath = path.join(dir, CSLT_NN_TEMPLATE_FILENAME);
  const vnStat = fs.statSync(vnPath);
  const nnStat = fs.statSync(nnPath);
  const cacheKey = `${vnPath}:${vnStat.mtimeMs}|${nnPath}:${nnStat.mtimeMs}`;

  if (cachedOfflineCatalogs && cachedOfflineCatalogs.cacheKey === cacheKey) {
    return cachedOfflineCatalogs.data;
  }

  const [vnWb, nnWb] = await Promise.all([
    loadWorkbookFromBuffer(fs.readFileSync(vnPath)),
    loadWorkbookFromBuffer(fs.readFileSync(nnPath)),
  ]);

  const provinces: CsltOfflineProvince[] = [];
  const provinceByMaTT = new Map<string, CsltOfflineProvince>();
  const tinhSheet = vnWb.getWorksheet('TINH_THANH');
  if (tinhSheet) {
    for (let r = 2; r <= tinhSheet.rowCount; r += 1) {
      const row = tinhSheet.getRow(r);
      const maTT = cellText(row, 1);
      const tenTT = cellText(row, 2);
      const display = cellText(row, 3) || (maTT && tenTT ? `${maTT} - ${tenTT}` : '');
      if (!/^\d{3}$/.test(maTT) || !tenTT) {
        continue;
      }
      const item: CsltOfflineProvince = { maTT, tenTT, display };
      provinces.push(item);
      provinceByMaTT.set(maTT, item);
    }
  }

  const wards: CsltOfflineWard[] = [];
  const wardByCode = new Map<string, CsltOfflineWard>();
  const wardsByMaTT = new Map<string, CsltOfflineWard[]>();
  const wardsByGso5 = new Map<string, CsltOfflineWard[]>();
  const xaSheet = vnWb.getWorksheet('PHUONG_XA');
  if (xaSheet) {
    for (let r = 2; r <= xaSheet.rowCount; r += 1) {
      const row = xaSheet.getRow(r);
      const maPhuongXa = cellText(row, 1);
      const tenPhuongXa = cellText(row, 2);
      const maTT = cellText(row, 3);
      const display =
        cellText(row, 4) || (maPhuongXa && tenPhuongXa ? `${maPhuongXa} - ${tenPhuongXa}` : '');
      if (!/^\d+$/.test(maPhuongXa) || !tenPhuongXa || !maTT) {
        continue;
      }
      const item: CsltOfflineWard = { maPhuongXa, tenPhuongXa, maTT, display };
      wards.push(item);
      wardByCode.set(maPhuongXa, item);

      const listForProv = wardsByMaTT.get(maTT);
      if (listForProv) {
        listForProv.push(item);
      } else {
        wardsByMaTT.set(maTT, [item]);
      }

      if (maPhuongXa.length >= 5) {
        const tail5 = maPhuongXa.slice(-5);
        const listForGso5 = wardsByGso5.get(tail5);
        if (listForGso5) {
          listForGso5.push(item);
        } else {
          wardsByGso5.set(tail5, [item]);
        }
      }
    }
  }

  const nationalitiesByCode = new Map<string, string>();
  const documentTypes: Array<{ id: number; name: string; display: string }> = [];
  const residenceTypes: Array<{ id: number; name: string; display: string }> = [];
  const stayReasons: Array<{ id: number; name: string; display: string }> = [];
  const genders: string[] = [];
  const dobPrecisions: string[] = [];

  const dmSheet = vnWb.getWorksheet('DANH_MUC');
  if (dmSheet) {
    for (let r = 2; r <= dmSheet.rowCount; r += 1) {
      const row = dmSheet.getRow(r);
      const docParsed = parseIdDashName(cellText(row, 1));
      if (docParsed && !documentTypes.some((d) => d.id === docParsed.id)) {
        documentTypes.push(docParsed);
      }
      const resParsed = parseIdDashName(cellText(row, 2));
      if (resParsed && !residenceTypes.some((x) => x.id === resParsed.id)) {
        residenceTypes.push(resParsed);
      }
      const reasonParsed = parseIdDashName(cellText(row, 3));
      if (reasonParsed && !stayReasons.some((x) => x.id === reasonParsed.id)) {
        stayReasons.push(reasonParsed);
      }
      const genderText = cellText(row, 4);
      if (genderText && /^[MF]\s*-/i.test(genderText) && !genders.includes(genderText)) {
        genders.push(genderText);
      }
      const natParsed = parseCodeDashName(cellText(row, 5));
      if (natParsed) {
        nationalitiesByCode.set(natParsed.code, natParsed.display);
      }
    }
  }

  const lookupSheet = nnWb.getWorksheet('Lookup');
  if (lookupSheet) {
    for (let r = 1; r <= lookupSheet.rowCount; r += 1) {
      const row = lookupSheet.getRow(r);
      const natParsed = parseCodeDashName(cellText(row, 1));
      if (natParsed && !nationalitiesByCode.has(natParsed.code)) {
        nationalitiesByCode.set(natParsed.code, natParsed.display);
      }
      const genderText = cellText(row, 2);
      if (genderText && /^[MF]\s*-/i.test(genderText) && !genders.includes(genderText)) {
        genders.push(genderText);
      }
      const precText = cellText(row, 3);
      if (precText && /^[DMY]\s*-/i.test(precText) && !dobPrecisions.includes(precText)) {
        dobPrecisions.push(precText);
      }
    }
  }

  const data: CsltOfflineCatalogs = {
    provinces,
    provinceByMaTT,
    wards,
    wardByCode,
    wardsByMaTT,
    wardsByGso5,
    nationalitiesByCode,
    documentTypes,
    residenceTypes,
    stayReasons,
    genders,
    dobPrecisions,
  };

  cachedOfflineCatalogs = { cacheKey, data };
  return data;
}

function normalizeProvinceNameForMatch(name: string): string {
  return stripVnDiacritics(name)
    .replace(/^(tp\.?|thanh pho|tinh)\s+/g, '')
    .trim();
}

/**
 * Chuẩn hóa Quốc tịch theo thứ tự ưu tiên: API 6 trực tuyến -> sheet `DANH_MUC`/`Lookup` -> bí danh ISO.
 */
export function resolveNationalityWithCatalogs(
  rawNationality: unknown,
  qt: CsltQt,
  offline: CsltOfflineCatalogs,
  live?: CsltLiveCatalogOverrides,
): { code: string; display: string } {
  const base = normalizeCsltNationality(rawNationality, qt);
  if (!base.code) {
    return base;
  }

  if (live?.nationalities) {
    const found = live.nationalities.find(
      (n) => n.maQT.trim().toUpperCase() === base.code.toUpperCase(),
    );
    if (found) {
      const code = found.maQT.trim().toUpperCase();
      return { code, display: `${code} - ${found.tenQT.trim()}` };
    }
  }

  const offlineDisplay = offline.nationalitiesByCode.get(base.code.toUpperCase());
  if (offlineDisplay) {
    return { code: base.code.toUpperCase(), display: offlineDisplay };
  }

  return base;
}

/**
 * Chuẩn hóa Tỉnh/Thành phố (`maTT`) & Phường/Xã (`maPX`) theo đúng thứ tự ưu tiên
 * của `docs/CSLT-SPEC.md §3.3 #6`:
 * 1. Danh mục trực tuyến API 7 (`dm-tinh-tp`) / API 8 (`dm-phuong-xa`).
 * 2. Sheet offline `TINH_THANH` / `PHUONG_XA` từ `tblt_vn_import.xlsx`.
 * 3. Fallback cuối: bảng `GSO2_TO_MATT` (63 tỉnh cũ -> 34 `maTT` mới) & `MATT_NAME_MAP`.
 */
export function resolveProvinceAndWardWithCatalogs(
  rawTinh: unknown,
  rawXa: unknown,
  offline: CsltOfflineCatalogs,
  live?: CsltLiveCatalogOverrides,
): { maTT: string; tinhDisplay: string; maPX: string; xaDisplay: string } {
  const tinhText = rawTinh !== null && rawTinh !== undefined ? cleanText(String(rawTinh)) : '';
  const xaText = rawXa !== null && rawXa !== undefined ? cleanText(String(rawXa)) : '';

  const findProvinceByMaTT = (code: string): CsltOfflineProvince | null => {
    if (live?.provinces) {
      const hit = live.provinces.find((p) => p.maTT.trim() === code);
      if (hit) {
        const maTT = hit.maTT.trim();
        const tenTT = hit.tenTT.trim();
        return { maTT, tenTT, display: `${maTT} - ${tenTT}` };
      }
    }
    const off = offline.provinceByMaTT.get(code);
    if (off) {
      return off;
    }
    const fallbackName = MATT_NAME_MAP[code];
    return fallbackName ? { maTT: code, tenTT: fallbackName, display: `${code} - ${fallbackName}` } : null;
  };

  const findProvinceByName = (rawName: string): CsltOfflineProvince | null => {
    const target = normalizeProvinceNameForMatch(rawName);
    if (!target) {
      return null;
    }
    if (live?.provinces) {
      const hit = live.provinces.find(
        (p) => normalizeProvinceNameForMatch(p.tenTT) === target,
      );
      if (hit) {
        const maTT = hit.maTT.trim();
        const tenTT = hit.tenTT.trim();
        return { maTT, tenTT, display: `${maTT} - ${tenTT}` };
      }
    }
    const off = offline.provinces.find(
      (p) => normalizeProvinceNameForMatch(p.tenTT) === target,
    );
    return off ?? null;
  };

  let maTT = '';
  let tinhDisplay = tinhText;

  if (tinhText) {
    const dashMatch = /^(\d{1,3})\s*-\s*(.+)$/.exec(tinhText);
    const numCandidate = dashMatch
      ? dashMatch[1]!
      : /^\d{1,3}$/.test(tinhText)
        ? tinhText
        : '';

    if (numCandidate) {
      if (numCandidate.length === 3) {
        const hit = findProvinceByMaTT(numCandidate);
        maTT = numCandidate;
        tinhDisplay = hit ? hit.display : tinhText;
      } else {
        const gso2 = numCandidate.padStart(2, '0');
        const mappedMaTT = GSO2_TO_MATT[gso2];
        if (mappedMaTT) {
          const hit = findProvinceByMaTT(mappedMaTT);
          maTT = mappedMaTT;
          tinhDisplay = hit ? hit.display : `${mappedMaTT} - ${MATT_NAME_MAP[mappedMaTT] ?? ''}`;
        }
      }
    } else {
      const byName = findProvinceByName(tinhText);
      if (byName) {
        maTT = byName.maTT;
        tinhDisplay = byName.display;
      }
    }
  }

  let maPX = '';
  let xaDisplay = xaText;

  if (xaText) {
    const dashMatch = /^(\d{5,9})\s*-\s*(.+)$/.exec(xaText);
    const rawCode = dashMatch ? dashMatch[1]! : /^\d{5,9}$/.test(xaText) ? xaText : '';

    if (rawCode) {
      // Thử tra từ danh mục trực tuyến API 8 trước (nếu có)
      let matchedWard: CsltOfflineWard | null = null;
      if (live?.wardsByMaTT && maTT) {
        const liveList = live.wardsByMaTT.get(maTT);
        const liveHit = liveList?.find(
          (w) =>
            w.maPhuongXa.trim() === rawCode ||
            (rawCode.length === 5 && w.maPhuongXa.trim().endsWith(rawCode)),
        );
        if (liveHit) {
          matchedWard = {
            maPhuongXa: liveHit.maPhuongXa.trim(),
            tenPhuongXa: liveHit.tenPhuongXa.trim(),
            maTT: liveHit.trucThuocTinh.trim() || maTT,
            display: `${liveHit.maPhuongXa.trim()} - ${liveHit.tenPhuongXa.trim()}`,
          };
        }
      }

      // Ưu tiên 2: Sheet offline `PHUONG_XA`
      if (!matchedWard) {
        const exactOffline = offline.wardByCode.get(rawCode);
        if (exactOffline) {
          matchedWard = exactOffline;
        } else if (rawCode.length === 5) {
          const candidates = offline.wardsByGso5.get(rawCode) ?? [];
          if (maTT) {
            matchedWard = candidates.find((w) => w.maTT === maTT) ?? null;
          } else if (candidates.length === 1) {
            matchedWard = candidates[0]!;
          }
        }
      }

      if (matchedWard) {
        maPX = matchedWard.maPhuongXa;
        xaDisplay = matchedWard.display;
        if (!maTT && matchedWard.maTT) {
          maTT = matchedWard.maTT;
          const prov = findProvinceByMaTT(maTT);
          if (prov) {
            tinhDisplay = prov.display;
          }
        }
      } else {
        maPX = rawCode;
        xaDisplay = xaText;
        if (!maTT && /^\d{3}9\d{5}$/.test(rawCode)) {
          maTT = rawCode.slice(0, 3);
          const prov = findProvinceByMaTT(maTT);
          if (prov) {
            tinhDisplay = prov.display;
          }
        }
      }
    }
  }

  return { maTT, tinhDisplay, maPX, xaDisplay };
}

// ============================================================================
// Xuất Excel Mẫu Cổng BCA (VN 19 cột / NNN 12 cột) — KHÔNG CÓ SoBenhAn/PortalStatus
// ============================================================================

function applyDataCellStyle(cell: ExcelJS.Cell, value: string, center = false): void {
  cell.value = value;
  cell.numFmt = '@';
  cell.font = { ...DATA_FONT };
  cell.fill = NO_FILL;
  cell.border = THIN_BORDER;
  cell.alignment = {
    vertical: 'middle',
    horizontal: center ? 'center' : 'left',
  };
}

/**
 * Xuất file Excel mẫu chuẩn Cổng BCA (`tblt_vn_import_*.xlsx` 19 cột / 4 sheet
 * hoặc `tblt_nn_import_*.xlsx` 12 cột / 2 sheet: chọn theo tên `'KBTT'`).
 *
 * - Áp dụng `sanitizeXlsxDataValidations` chống OOM (`Q25`).
 * - Ghi đè dòng chỉ số `"1".."19"` ở dòng 4 (VN, xóa highlight `[EXAMPLE]`) / `"1".."12"` ở dòng 3 (NNN, xóa `[TEST] SAMPLE`).
 * - Ghi dữ liệu bằng `worksheet.getRow(r)` từ dòng 5 (VN) / dòng 4 (NNN) — KHÔNG dùng `addRow()`.
 * - Toàn bộ ô chuỗi `numFmt = '@'`, font `Times New Roman` cỡ `11`, viền `thin`.
 * - TUYỆT ĐỐI KHÔNG chứa `SoBenhAn`, `recordKey`, hay `PortalStatus`.
 */
export async function buildCsltBcaExcel(
  qt: CsltQt,
  cases: readonly CsltCaseFields[],
  options?: {
    templatesDir?: string;
    liveCatalogs?: CsltLiveCatalogOverrides;
  },
): Promise<Buffer> {
  const dir = options?.templatesDir ?? resolveCsltTemplatesDir();
  const offline = await loadOfflineCsltCatalogs(dir);

  if (qt === 291) {
    const rawBuf = fs.readFileSync(path.join(dir, CSLT_VN_TEMPLATE_FILENAME));
    const workbook = await loadWorkbookFromBuffer(rawBuf);
    const sheet = workbook.getWorksheet(CSLT_VN_SHEET_NAME);
    if (!sheet) {
      throw new AppError(
        'CSLT_TEMPLATE_CORRUPT',
        `Mẫu gốc VN thiếu sheet ${CSLT_VN_SHEET_NAME}.`,
        500,
      );
    }

    // Dòng 4: ghi đè chỉ số "1".."19" và xóa highlight vàng của dòng [EXAMPLE]
    const indexRow = sheet.getRow(4);
    for (let col = 1; col <= CSLT_VN_COL_COUNT; col += 1) {
      applyDataCellStyle(indexRow.getCell(col), String(col), true);
    }
    indexRow.commit();

    // Ghi dữ liệu từ dòng 5 bằng getRow(r) (không dùng addRow)
    cases.forEach((c, idx) => {
      const row = sheet.getRow(5 + idx);
      const nat = resolveNationalityWithCatalogs(
        c.quocTichDisplay || c.quocTich || 'VNM',
        291,
        offline,
        options?.liveCatalogs,
      );
      const provWard = resolveProvinceAndWardWithCatalogs(
        c.tinhDisplay || c.maTT,
        c.xaDisplay || c.maPX,
        offline,
        options?.liveCatalogs,
      );
      const docDisplay =
        c.loaiGiayToDisplay ||
        (c.loaiGiayTo !== null ? (CSLT_DOCUMENT_TYPE_BY_ID[c.loaiGiayTo]?.display ?? String(c.loaiGiayTo)) : '');
      const resDisplay =
        c.noiCuTruDisplay ||
        (c.noiCuTru !== null ? (CSLT_RESIDENCE_TYPE_BY_ID[c.noiCuTru]?.display ?? String(c.noiCuTru)) : '');
      const reasonId = c.lyDoCuTru ?? CSLT_DEFAULT_STAY_REASON_ID;
      const reasonDisplay =
        c.lyDoCuTruDisplay ||
        CSLT_STAY_REASON_BY_ID[reasonId]?.display ||
        String(reasonId);
      const genderDisplay =
        c.gioiTinhDisplay ||
        (c.gioiTinh === 'M' ? 'M - Nam' : c.gioiTinh === 'F' ? 'F - Nữ' : c.gioiTinh);

      const values: string[] = [
        String(idx + 1),
        c.hoTen,
        formatDateDMY(c.ngaySinhDisplay || c.ngayThangNamSinhStr),
        genderDisplay,
        nat.display || 'VNM - Viet Nam',
        docDisplay,
        c.loaiGiayTo === 9 ? c.tenGiayToKhac : '',
        c.soGiayTo,
        c.soDienThoai,
        resDisplay,
        provWard.tinhDisplay,
        provWard.xaDisplay,
        c.diaChi,
        formatDateDMY(c.ngayDenCsltStr),
        formatDateDMY(c.ngayDiDuKienStr),
        c.soPhong,
        reasonDisplay,
        reasonId === CSLT_OTHER_STAY_REASON_ID ? c.lyDoChiTiet : '',
        c.ghiChu,
      ];

      values.forEach((val, colIdx) => {
        applyDataCellStyle(row.getCell(colIdx + 1), val, colIdx === 0);
      });
      row.commit();
    });

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }

  // Người nước ngoài (qt === 0)
  const rawBuf = fs.readFileSync(path.join(dir, CSLT_NN_TEMPLATE_FILENAME));
  const workbook = await loadWorkbookFromBuffer(rawBuf);
  // BẮT BUỘC chọn theo tên 'KBTT' vì sheet 1 là 'Lookup'
  const sheet = workbook.getWorksheet(CSLT_NN_SHEET_NAME);
  if (!sheet) {
    throw new AppError(
      'CSLT_TEMPLATE_CORRUPT',
      `Mẫu gốc NNN thiếu sheet ${CSLT_NN_SHEET_NAME}.`,
      500,
    );
  }

  // Dòng 3: ghi đè chỉ số "1".."12" và xóa dòng mẫu [TEST] SAMPLE
  const indexRow = sheet.getRow(3);
  for (let col = 1; col <= CSLT_NN_COL_COUNT; col += 1) {
    applyDataCellStyle(indexRow.getCell(col), String(col), true);
  }
  indexRow.commit();

  // Ghi dữ liệu từ dòng 4 bằng getRow(r) — KHÔNG dùng addRow() (KBTT có sẵn 653 dòng style rỗng!)
  cases.forEach((c, idx) => {
    const row = sheet.getRow(4 + idx);
    const nat = resolveNationalityWithCatalogs(
      c.quocTichDisplay || c.quocTich,
      0,
      offline,
      options?.liveCatalogs,
    );
    const genderDisplay =
      c.gioiTinhDisplay ||
      (c.gioiTinh === 'M' ? 'M - Nam' : c.gioiTinh === 'F' ? 'F - Nữ' : c.gioiTinh);
    const dobPrecDisplay =
      c.ngaySinhDungDenRaw ||
      (c.loaiNgayThangNamSinh === 'Y' ? 'Y - Năm' : 'D - Ngày');

    const values: string[] = [
      String(idx + 1),
      c.hoTen,
      formatDateDMY(c.ngaySinhDisplay || c.ngayThangNamSinhStr),
      dobPrecDisplay,
      genderDisplay,
      nat.display || c.quocTich,
      c.soHoChieu,
      c.soPhong,
      formatDateDMY(c.ngayDenCsltStr),
      formatDateDMY(c.ngayDiDuKienStr),
      formatDateDMY(c.ngayTraPhongStr || c.ngayDiDuKienStr),
      formatDateDMY(c.thoiHanTamTruStr),
    ];

    values.forEach((val, colIdx) => {
      applyDataCellStyle(row.getCell(colIdx + 1), val, colIdx === 0);
    });
    row.commit();
  });

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

// ============================================================================
// Xuất Excel Đối Soát Nội Bộ (`CSLT_DOI_SOAT_VN` / `CSLT_DOI_SOAT_NNN`)
// ============================================================================

export function formatCsltStatusLabel(status: CsltCaseStatus): string {
  switch (status) {
    case 'invalid':
      return 'Lỗi dữ liệu';
    case 'unsent':
      return 'Chưa đẩy';
    case 'sending':
      return 'Đang gửi cổng';
    case 'sent':
      return 'Đã khai báo';
    case 'failed':
      return 'Đẩy lỗi';
    case 'checked_out':
      return 'Đã trả sớm (TS)';
    case 'extended':
      return 'Đã gia hạn (GH)';
  }
}

export function formatCsltActionLabel(action: CsltCaseLastAction | null): string {
  switch (action) {
    case 'declare':
      return 'Khai báo mới';
    case 'checkout':
      return 'Trả sớm (TS)';
    case 'extend':
      return 'Gia hạn (GH)';
    case 'manual_confirm':
      return 'Xác nhận thủ công';
    default:
      return '';
  }
}

/**
 * Xuất Excel Đối soát nội bộ (`CSLT_DOI_SOAT_VN` hoặc `CSLT_DOI_SOAT_NNN`).
 * Giữ đủ `SO_BENH_AN` và giờ gốc `HH:mm:ss` (`NGAY_GIO_DEN_GOC`, `NGAY_GIO_DI_GOC`,
 * `THOI_HAN_TAM_TRU_GOC`) để sửa lỗi rồi Import ngược lại không mất độ chính xác.
 */
export async function buildCsltReconcileExcel(
  qt: CsltQt,
  rows: readonly CsltCaseRow[],
  options?: {
    templatesDir?: string;
    liveCatalogs?: CsltLiveCatalogOverrides;
  },
): Promise<Buffer> {
  const dir = options?.templatesDir ?? resolveCsltTemplatesDir();
  const offline = await loadOfflineCsltCatalogs(dir);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'GKSKLaiXe';
  workbook.created = new Date('2026-12-26T00:00:00.000Z');

  const sheetName =
    qt === 291 ? CSLT_RECONCILE_VN_SHEET_NAME : CSLT_RECONCILE_NN_SHEET_NAME;
  const columns =
    qt === 291 ? CSLT_RECONCILE_VN_COLUMNS : CSLT_RECONCILE_NN_COLUMNS;
  const dataColCount = qt === 291 ? CSLT_VN_COL_COUNT : CSLT_NN_COL_COUNT;

  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = columns.map((header, idx) => ({
    header,
    key: header,
    width: idx === 0 ? 8 : idx < dataColCount ? 22 : 26,
    style: { numFmt: '@' },
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { name: 'Times New Roman', size: 11, bold: true };
  headerRow.eachCell((cell, colNumber) => {
    cell.numFmt = '@';
    cell.border = THIN_BORDER;
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: colNumber <= dataColCount ? 'FFD9E1F2' : 'FFE2EFDA' },
    };
  });

  rows.forEach((rowRec, idx) => {
    const c = rowRec.caseFields;
    const nat = resolveNationalityWithCatalogs(
      c.quocTichDisplay || c.quocTich || (qt === 291 ? 'VNM' : ''),
      qt,
      offline,
      options?.liveCatalogs,
    );
    const genderDisplay =
      c.gioiTinhDisplay ||
      (c.gioiTinh === 'M' ? 'M - Nam' : c.gioiTinh === 'F' ? 'F - Nữ' : c.gioiTinh);

    const trailing: string[] = [
      rowRec.soBenhAn ?? c.soBenhAn ?? '',
      c.ngayDenCsltStr,
      c.ngayDiDuKienStr,
      c.thoiHanTamTruStr,
      rowRec.csltEnv,
      formatCsltStatusLabel(rowRec.status),
      formatCsltActionLabel(rowRec.lastAction),
      rowRec.lastExtendedTo ?? '',
      rowRec.updatedAt,
      rowRec.updatedBy,
      rowRec.lastMessage ?? '',
    ];

    let dataPart: string[];
    if (qt === 291) {
      const provWard = resolveProvinceAndWardWithCatalogs(
        c.tinhDisplay || c.maTT,
        c.xaDisplay || c.maPX,
        offline,
        options?.liveCatalogs,
      );
      const docDisplay =
        c.loaiGiayToDisplay ||
        (c.loaiGiayTo !== null ? (CSLT_DOCUMENT_TYPE_BY_ID[c.loaiGiayTo]?.display ?? String(c.loaiGiayTo)) : '');
      const resDisplay =
        c.noiCuTruDisplay ||
        (c.noiCuTru !== null ? (CSLT_RESIDENCE_TYPE_BY_ID[c.noiCuTru]?.display ?? String(c.noiCuTru)) : '');
      const reasonId = c.lyDoCuTru ?? CSLT_DEFAULT_STAY_REASON_ID;
      const reasonDisplay =
        c.lyDoCuTruDisplay ||
        CSLT_STAY_REASON_BY_ID[reasonId]?.display ||
        String(reasonId);

      dataPart = [
        String(idx + 1),
        c.hoTen,
        formatDateDMY(c.ngaySinhDisplay || c.ngayThangNamSinhStr),
        genderDisplay,
        nat.display || 'VNM - Viet Nam',
        docDisplay,
        c.loaiGiayTo === 9 ? c.tenGiayToKhac : '',
        c.soGiayTo,
        c.soDienThoai,
        resDisplay,
        provWard.tinhDisplay,
        provWard.xaDisplay,
        c.diaChi,
        formatDateDMY(c.ngayDenCsltStr),
        formatDateDMY(c.ngayDiDuKienStr),
        c.soPhong,
        reasonDisplay,
        reasonId === CSLT_OTHER_STAY_REASON_ID ? c.lyDoChiTiet : '',
        c.ghiChu,
      ];
    } else {
      const dobPrecDisplay =
        c.ngaySinhDungDenRaw ||
        (c.loaiNgayThangNamSinh === 'Y' ? 'Y - Năm' : 'D - Ngày');
      dataPart = [
        String(idx + 1),
        c.hoTen,
        formatDateDMY(c.ngaySinhDisplay || c.ngayThangNamSinhStr),
        dobPrecDisplay,
        genderDisplay,
        nat.display || c.quocTich,
        c.soHoChieu,
        c.soPhong,
        formatDateDMY(c.ngayDenCsltStr),
        formatDateDMY(c.ngayDiDuKienStr),
        formatDateDMY(c.ngayTraPhongStr || c.ngayDiDuKienStr),
        formatDateDMY(c.thoiHanTamTruStr),
      ];
    }

    const excelRow = sheet.getRow(2 + idx);
    [...dataPart, ...trailing].forEach((val, colIdx) => {
      applyDataCellStyle(excelRow.getCell(colIdx + 1), val, colIdx === 0);
    });
    excelRow.commit();
  });

  const out = await workbook.xlsx.writeBuffer();
  return Buffer.from(out);
}

// ============================================================================
// Đọc & Tự nhận diện 2 biểu mẫu Excel CSLT khi Import (`Q21`, `Q25`)
// ============================================================================

export interface ParsedCsltExcelRow {
  rowNumber: number;
  fields: CsltCaseFields;
}

export interface ParsedCsltExcelResult {
  sourceType: Exclude<CsltSourceType, 'his'>;
  sheetName: string;
  qt: CsltQt;
  ignoredColumns: string[];
  skippedSampleRows: number[];
  rows: ParsedCsltExcelRow[];
}

function rawCellToString(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return '';
  }
  if (raw instanceof Date) {
    return formatDateTimeForCslt(raw, '00:00:00');
  }
  return cleanText(String(raw));
}

function getRawCell(row: ExcelJS.Row, colIndex: number): unknown {
  return extractExcelCellValue(row.getCell(colIndex)).rawValue;
}

function isBcaIndexRow(row: ExcelJS.Row, colCount: number): boolean {
  for (let col = 1; col <= colCount; col += 1) {
    const val = rawCellToString(getRawCell(row, col));
    if (val !== String(col)) {
      return false;
    }
  }
  return true;
}

function isBcaSampleRow(row: ExcelJS.Row): boolean {
  const stt = rawCellToString(getRawCell(row, 1)).toUpperCase();
  const name = rawCellToString(getRawCell(row, 2)).toUpperCase();
  return (
    stt.includes('[EXAMPLE]') ||
    stt.includes('[TEST]') ||
    name.includes('[EXAMPLE]') ||
    name.includes('[TEST]')
  );
}

function isRowEmptyUpTo(row: ExcelJS.Row, maxCol: number): boolean {
  for (let col = 1; col <= maxCol; col += 1) {
    if (rawCellToString(getRawCell(row, col)) !== '') {
      return false;
    }
  }
  return true;
}

function resolveReconcileDateTime(
  exactRaw: unknown,
  dateOnlyRaw: unknown,
  defaultTime: '00:00:00' | '23:59:59',
): string {
  const exactFormatted = formatDateTimeForCslt(exactRaw, defaultTime);
  const dateFormatted = formatDateTimeForCslt(dateOnlyRaw, defaultTime);

  const exactParsed = exactFormatted ? parseCsltDateTime(exactFormatted) : null;
  const dateParsed = dateFormatted ? parseCsltDateTime(dateFormatted) : null;

  if (exactParsed && !dateParsed) {
    return dateFormatted && dateOnlyRaw !== null && dateOnlyRaw !== undefined && rawCellToString(dateOnlyRaw) !== ''
      ? dateFormatted
      : exactFormatted;
  }
  if (exactParsed && dateParsed) {
    // Nếu người dùng sửa cột ngày hiển thị sang ngày khác -> ưu tiên cột đã sửa; ngược lại giữ giờ gốc HH:mm:ss
    if (exactParsed.ymd === dateParsed.ymd) {
      return exactFormatted;
    }
    return dateFormatted;
  }
  return exactFormatted || dateFormatted;
}

function buildVnFieldsFromMap(
  raw: {
    soBenhAn?: unknown;
    hoTen: unknown;
    ngaySinh: unknown;
    gioiTinh: unknown;
    quocTich: unknown;
    loaiGiayTo: unknown;
    tenGiayToKhac: unknown;
    soGiayTo: unknown;
    soDienThoai: unknown;
    noiCuTru: unknown;
    tinh: unknown;
    xa: unknown;
    diaChi: unknown;
    ngayDenRaw: unknown;
    ngayDenExact?: unknown;
    ngayDiRaw: unknown;
    ngayDiExact?: unknown;
    soPhong: unknown;
    lyDoCuTru: unknown;
    lyDoChiTiet: unknown;
    ghiChu: unknown;
  },
  offline: CsltOfflineCatalogs,
  live?: CsltLiveCatalogOverrides,
): CsltCaseFields {
  const gender = normalizeCsltGender(raw.gioiTinh);
  const dob = parseDobForCslt(raw.ngaySinh);
  const nationality = resolveNationalityWithCatalogs(raw.quocTich, 291, offline, live);
  const docType = normalizeCsltDocumentType(raw.loaiGiayTo);
  const residence = normalizeCsltResidenceType(raw.noiCuTru);
  const provWard = resolveProvinceAndWardWithCatalogs(raw.tinh, raw.xa, offline, live);
  const stayReason = normalizeCsltStayReason(raw.lyDoCuTru);
  const rawLyDoChiTiet = rawCellToString(raw.lyDoChiTiet);

  const ngayDenCsltStr =
    raw.ngayDenExact !== undefined
      ? resolveReconcileDateTime(raw.ngayDenExact, raw.ngayDenRaw, '00:00:00')
      : formatDateTimeForCslt(raw.ngayDenRaw, '00:00:00');
  const ngayDiDuKienStr =
    raw.ngayDiExact !== undefined
      ? resolveReconcileDateTime(raw.ngayDiExact, raw.ngayDiRaw, '23:59:59')
      : formatDateTimeForCslt(raw.ngayDiRaw, '23:59:59');

  return {
    qt: 291,
    soBenhAn: rawCellToString(raw.soBenhAn),
    hoTen: rawCellToString(raw.hoTen),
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
    tenGiayToKhac: rawCellToString(raw.tenGiayToKhac),
    soGiayTo: rawCellToString(raw.soGiayTo),
    soHoChieu: '',
    soDienThoai: rawCellToString(raw.soDienThoai),
    noiCuTru: residence.id,
    noiCuTruDisplay: residence.display,
    maTT: provWard.maTT,
    tinhDisplay: provWard.tinhDisplay,
    maPX: provWard.maPX,
    xaDisplay: provWard.xaDisplay,
    diaChi: rawCellToString(raw.diaChi),
    ngayDenCsltStr,
    ngayDiDuKienStr,
    ngayTraPhongStr: ngayDiDuKienStr,
    thoiHanTamTruStr: '',
    soPhong: rawCellToString(raw.soPhong),
    lyDoCuTru: stayReason.id,
    lyDoCuTruDisplay: stayReason.display,
    lyDoChiTiet: stayReason.id === CSLT_OTHER_STAY_REASON_ID ? rawLyDoChiTiet : '',
    ghiChu: rawCellToString(raw.ghiChu),
  };
}

function buildNnFieldsFromMap(
  raw: {
    soBenhAn?: unknown;
    hoTen: unknown;
    ngaySinh: unknown;
    ngaySinhDungDen: unknown;
    gioiTinh: unknown;
    quocTich: unknown;
    soHoChieu: unknown;
    soPhong: unknown;
    ngayDenRaw: unknown;
    ngayDenExact?: unknown;
    ngayDiRaw: unknown;
    ngayDiExact?: unknown;
    ngayTraPhongRaw: unknown;
    thoiHanTamTruRaw: unknown;
    thoiHanTamTruExact?: unknown;
  },
  offline: CsltOfflineCatalogs,
  live?: CsltLiveCatalogOverrides,
): CsltCaseFields {
  const gender = normalizeCsltGender(raw.gioiTinh);
  const dob = parseDobForCslt(raw.ngaySinh, raw.ngaySinhDungDen);
  const nationality = resolveNationalityWithCatalogs(raw.quocTich, 0, offline, live);

  const ngayDenCsltStr =
    raw.ngayDenExact !== undefined
      ? resolveReconcileDateTime(raw.ngayDenExact, raw.ngayDenRaw, '00:00:00')
      : formatDateTimeForCslt(raw.ngayDenRaw, '00:00:00');
  const ngayDiDuKienStr =
    raw.ngayDiExact !== undefined
      ? resolveReconcileDateTime(raw.ngayDiExact, raw.ngayDiRaw, '23:59:59')
      : formatDateTimeForCslt(raw.ngayDiRaw, '23:59:59');
  const ngayTraPhongStr =
    formatDateTimeForCslt(raw.ngayTraPhongRaw, '23:59:59') || ngayDiDuKienStr;
  const thoiHanTamTruStr =
    raw.thoiHanTamTruExact !== undefined
      ? resolveReconcileDateTime(
          raw.thoiHanTamTruExact,
          raw.thoiHanTamTruRaw,
          '23:59:59',
        )
      : formatDateTimeForCslt(raw.thoiHanTamTruRaw, '23:59:59');

  return {
    qt: 0,
    soBenhAn: rawCellToString(raw.soBenhAn),
    hoTen: rawCellToString(raw.hoTen),
    gioiTinh: gender.code || gender.display,
    gioiTinhDisplay: gender.display,
    ngayThangNamSinhStr: dob.dateStr,
    ngaySinhDisplay: dob.display,
    loaiNgayThangNamSinh: dob.precision,
    ngaySinhDungDenRaw: dob.rawPrecisionDisplay,
    quocTich: nationality.code,
    quocTichDisplay: nationality.display,
    loaiGiayTo: null,
    loaiGiayToDisplay: '',
    tenGiayToKhac: '',
    soGiayTo: '',
    soHoChieu: rawCellToString(raw.soHoChieu),
    soDienThoai: '',
    noiCuTru: null,
    noiCuTruDisplay: '',
    maTT: '',
    tinhDisplay: '',
    maPX: '',
    xaDisplay: '',
    diaChi: '',
    ngayDenCsltStr,
    ngayDiDuKienStr,
    ngayTraPhongStr,
    thoiHanTamTruStr,
    soPhong: rawCellToString(raw.soPhong),
    lyDoCuTru: null,
    lyDoCuTruDisplay: '',
    lyDoChiTiet: '',
    ghiChu: '',
  };
}

/**
 * Đọc & tự nhận diện biểu mẫu Excel CSLT khi Import (<= 5 MB, <= 2.000 dòng, magic bytes `PK`).
 * Tự suy `qt = 291 | 0` theo tên sheet:
 * - `DS_KHACH_VIET_NAM_LUU_TRU` (mẫu BCA VN 19 cột — quét từ dòng 4, bỏ qua dòng chỉ số `"1".."19"` / `[EXAMPLE]` / `[TEST]`).
 * - `KBTT` (mẫu BCA NNN 12 cột — tìm theo tên `'KBTT'` vì sheet 1 là `Lookup`, quét từ dòng 3).
 * - `CSLT_DOI_SOAT_VN` / `CSLT_DOI_SOAT_NNN` (mẫu Đối soát — giữ nguyên `SO_BENH_AN` và giờ gốc `HH:mm:ss`).
 */
export async function parseCsltExcelBuffer(
  buffer: Buffer,
  options?: {
    templatesDir?: string;
    liveCatalogs?: CsltLiveCatalogOverrides;
  },
): Promise<ParsedCsltExcelResult> {
  if (!buffer || buffer.length === 0) {
    throw new AppError('EMPTY_EXCEL_FILE', 'File tải lên đang rỗng.', 400);
  }
  if (buffer.length > MAX_CSLT_EXCEL_FILE_BYTES) {
    throw new AppError(
      'EXCEL_FILE_TOO_LARGE',
      'Kích thước file Excel CSLT vượt quá giới hạn tối đa 5 MB.',
      413,
    );
  }
  if (!hasXlsxMagicBytes(buffer)) {
    throw new AppError(
      'INVALID_EXCEL_FORMAT',
      'File tải lên không đúng định dạng .xlsx hợp lệ (sai chữ ký ZIP/PK).',
      415,
    );
  }

  let workbook: ExcelJS.Workbook;
  try {
    workbook = await loadWorkbookFromBuffer(buffer);
  } catch {
    throw new AppError(
      'INVALID_EXCEL_FORMAT',
      'Không thể đọc cấu trúc file .xlsx CSLT. Vui lòng kiểm tra lại file Excel.',
      400,
    );
  }

  const findSheetByUpperName = (target: string): ExcelJS.Worksheet | undefined =>
    workbook.worksheets.find((ws) => ws.name.trim().toUpperCase() === target);

  const reconcileVnSheet = findSheetByUpperName(CSLT_RECONCILE_VN_SHEET_NAME);
  const reconcileNnSheet = findSheetByUpperName(CSLT_RECONCILE_NN_SHEET_NAME);
  const bcaVnSheet = findSheetByUpperName(CSLT_VN_SHEET_NAME);
  const bcaNnSheet = findSheetByUpperName(CSLT_NN_SHEET_NAME);

  const offline = await loadOfflineCsltCatalogs(options?.templatesDir);

  if (bcaVnSheet) {
    const rows: ParsedCsltExcelRow[] = [];
    const skippedSampleRows: number[] = [];

    for (let r = 4; r <= bcaVnSheet.rowCount; r += 1) {
      const row = bcaVnSheet.getRow(r);
      if (isRowEmptyUpTo(row, CSLT_VN_COL_COUNT)) {
        continue;
      }
      if (r === 4 && (isBcaIndexRow(row, CSLT_VN_COL_COUNT) || isBcaSampleRow(row))) {
        skippedSampleRows.push(r);
        continue;
      }
      if (rows.length >= MAX_CSLT_EXCEL_DATA_ROWS) {
        throw new AppError(
          'EXCEL_TOO_MANY_ROWS',
          `File Excel CSLT vượt quá giới hạn tối đa ${MAX_CSLT_EXCEL_DATA_ROWS} dòng dữ liệu.`,
          400,
        );
      }

      const fields = buildVnFieldsFromMap(
        {
          hoTen: getRawCell(row, 2),
          ngaySinh: getRawCell(row, 3),
          gioiTinh: getRawCell(row, 4),
          quocTich: getRawCell(row, 5),
          loaiGiayTo: getRawCell(row, 6),
          tenGiayToKhac: getRawCell(row, 7),
          soGiayTo: getRawCell(row, 8),
          soDienThoai: getRawCell(row, 9),
          noiCuTru: getRawCell(row, 10),
          tinh: getRawCell(row, 11),
          xa: getRawCell(row, 12),
          diaChi: getRawCell(row, 13),
          ngayDenRaw: getRawCell(row, 14),
          ngayDiRaw: getRawCell(row, 15),
          soPhong: getRawCell(row, 16),
          lyDoCuTru: getRawCell(row, 17),
          lyDoChiTiet: getRawCell(row, 18),
          ghiChu: getRawCell(row, 19),
        },
        offline,
        options?.liveCatalogs,
      );
      rows.push({ rowNumber: r, fields });
    }

    return {
      sourceType: 'excel_bca_vn',
      sheetName: bcaVnSheet.name,
      qt: 291,
      ignoredColumns: [],
      skippedSampleRows,
      rows,
    };
  }

  if (bcaNnSheet) {
    const rows: ParsedCsltExcelRow[] = [];
    const skippedSampleRows: number[] = [];

    for (let r = 3; r <= bcaNnSheet.rowCount; r += 1) {
      const row = bcaNnSheet.getRow(r);
      if (isRowEmptyUpTo(row, CSLT_NN_COL_COUNT)) {
        continue;
      }
      if (r === 3 && (isBcaIndexRow(row, CSLT_NN_COL_COUNT) || isBcaSampleRow(row))) {
        skippedSampleRows.push(r);
        continue;
      }
      if (rows.length >= MAX_CSLT_EXCEL_DATA_ROWS) {
        throw new AppError(
          'EXCEL_TOO_MANY_ROWS',
          `File Excel CSLT vượt quá giới hạn tối đa ${MAX_CSLT_EXCEL_DATA_ROWS} dòng dữ liệu.`,
          400,
        );
      }

      const fields = buildNnFieldsFromMap(
        {
          hoTen: getRawCell(row, 2),
          ngaySinh: getRawCell(row, 3),
          ngaySinhDungDen: getRawCell(row, 4),
          gioiTinh: getRawCell(row, 5),
          quocTich: getRawCell(row, 6),
          soHoChieu: getRawCell(row, 7),
          soPhong: getRawCell(row, 8),
          ngayDenRaw: getRawCell(row, 9),
          ngayDiRaw: getRawCell(row, 10),
          ngayTraPhongRaw: getRawCell(row, 11),
          thoiHanTamTruRaw: getRawCell(row, 12),
        },
        offline,
        options?.liveCatalogs,
      );
      rows.push({ rowNumber: r, fields });
    }

    return {
      sourceType: 'excel_bca_nn',
      sheetName: bcaNnSheet.name,
      qt: 0,
      ignoredColumns: [],
      skippedSampleRows,
      rows,
    };
  }

  const reconcileSheet = reconcileVnSheet ?? reconcileNnSheet;
  if (reconcileSheet) {
    const qt: CsltQt = reconcileVnSheet ? 291 : 0;
    const headerRow = reconcileSheet.getRow(1);
    const maxCol = Math.max(reconcileSheet.columnCount, headerRow.cellCount);
    const colByKey = new Map<string, number>();
    const ignoredColumns: string[] = [];

    const knownKeys = new Set<string>(
      qt === 291 ? CSLT_RECONCILE_VN_COLUMNS : CSLT_RECONCILE_NN_COLUMNS,
    );

    for (let col = 1; col <= maxCol; col += 1) {
      const header = rawCellToString(getRawCell(headerRow, col))
        .replace(/\s+/g, '_')
        .toUpperCase();
      if (!header) {
        continue;
      }
      if (CSLT_RECONCILE_IGNORED_ON_IMPORT.has(header)) {
        if (header !== 'STT') {
          ignoredColumns.push(header);
        }
        continue;
      }
      if (knownKeys.has(header)) {
        colByKey.set(header, col);
      } else {
        ignoredColumns.push(header);
      }
    }

    const readByKey = (row: ExcelJS.Row, key: string): unknown => {
      const col = colByKey.get(key);
      return col !== undefined ? getRawCell(row, col) : undefined;
    };

    const rows: ParsedCsltExcelRow[] = [];
    for (let r = 2; r <= reconcileSheet.rowCount; r += 1) {
      const row = reconcileSheet.getRow(r);
      if (isRowEmptyUpTo(row, maxCol)) {
        continue;
      }
      if (rows.length >= MAX_CSLT_EXCEL_DATA_ROWS) {
        throw new AppError(
          'EXCEL_TOO_MANY_ROWS',
          `File Excel CSLT vượt quá giới hạn tối đa ${MAX_CSLT_EXCEL_DATA_ROWS} dòng dữ liệu.`,
          400,
        );
      }

      const fields =
        qt === 291
          ? buildVnFieldsFromMap(
              {
                soBenhAn: readByKey(row, 'SO_BENH_AN'),
                hoTen: readByKey(row, 'HO_TEN'),
                ngaySinh: readByKey(row, 'NGAY_SINH'),
                gioiTinh: readByKey(row, 'GIOI_TINH'),
                quocTich: readByKey(row, 'QUOC_TICH'),
                loaiGiayTo: readByKey(row, 'LOAI_GIAY_TO'),
                tenGiayToKhac: readByKey(row, 'TEN_GIAY_TO'),
                soGiayTo: readByKey(row, 'SO_GIAY_TO'),
                soDienThoai: readByKey(row, 'SO_DIEN_THOAI'),
                noiCuTru: readByKey(row, 'NOI_CU_TRU'),
                tinh: readByKey(row, 'TINH_THANH_PHO'),
                xa: readByKey(row, 'PHUONG_XA'),
                diaChi: readByKey(row, 'DIA_CHI_CHI_TIET'),
                ngayDenRaw: readByKey(row, 'NGAY_DEN'),
                ngayDenExact: readByKey(row, 'NGAY_GIO_DEN_GOC'),
                ngayDiRaw: readByKey(row, 'NGAY_DI_DU_KIEN'),
                ngayDiExact: readByKey(row, 'NGAY_GIO_DI_GOC'),
                soPhong: readByKey(row, 'SO_PHONG_KHOA'),
                lyDoCuTru: readByKey(row, 'LY_DO_CU_TRU'),
                lyDoChiTiet: readByKey(row, 'NHAP_LY_DO'),
                ghiChu: readByKey(row, 'GHI_CHU'),
              },
              offline,
              options?.liveCatalogs,
            )
          : buildNnFieldsFromMap(
              {
                soBenhAn: readByKey(row, 'SO_BENH_AN'),
                hoTen: readByKey(row, 'HO_TEN'),
                ngaySinh: readByKey(row, 'NGAY_SINH'),
                ngaySinhDungDen: readByKey(row, 'NGAY_SINH_DUNG_DEN'),
                gioiTinh: readByKey(row, 'GIOI_TINH'),
                quocTich: readByKey(row, 'MA_QUOC_TICH'),
                soHoChieu: readByKey(row, 'SO_HO_CHIEU'),
                soPhong: readByKey(row, 'SO_PHONG'),
                ngayDenRaw: readByKey(row, 'NGAY_DEN'),
                ngayDenExact: readByKey(row, 'NGAY_GIO_DEN_GOC'),
                ngayDiRaw: readByKey(row, 'NGAY_DI_DU_KIEN'),
                ngayDiExact: readByKey(row, 'NGAY_GIO_DI_GOC'),
                ngayTraPhongRaw: readByKey(row, 'NGAY_TRA_PHONG'),
                thoiHanTamTruRaw: readByKey(row, 'THOI_HAN_TAM_TRU'),
                thoiHanTamTruExact: readByKey(row, 'THOI_HAN_TAM_TRU_GOC'),
              },
              offline,
              options?.liveCatalogs,
            );

      rows.push({ rowNumber: r, fields });
    }

    return {
      sourceType: 'excel_reconcile',
      sheetName: reconcileSheet.name,
      qt,
      ignoredColumns,
      skippedSampleRows: [],
      rows,
    };
  }

  throw new AppError(
    'CSLT_EXCEL_UNKNOWN_TEMPLATE',
    'Không nhận diện được biểu mẫu Excel CSLT. Vui lòng dùng file có sheet DS_KHACH_VIET_NAM_LUU_TRU (mẫu BCA VN), KBTT (mẫu BCA NNN), CSLT_DOI_SOAT_VN hoặc CSLT_DOI_SOAT_NNN.',
    400,
  );
}

/**
 * Helper suy `khoaId` từ tên phòng/khoa nếu trùng `DEPARTMENT_ITEMS`.
 */
export function inferKhoaIdFromName(tenKhoa: string): number | null {
  const norm = stripVnDiacritics(tenKhoa);
  if (!norm) {
    return null;
  }
  const found = DEPARTMENT_ITEMS.find((item) => stripVnDiacritics(item.name) === norm);
  return found ? found.khoaId : null;
}

/**
 * Kiểm tra chuỗi ngày `YYYY-MM-DD` hợp lệ cho cột lọc DB (`ngay_den_date`, `ngay_di_date`).
 */
export function extractDateOnlyFromCsltDateTime(value: string): string | null {
  const datePart = value.trim().slice(0, 10);
  return parseYmd(datePart) ? datePart : null;
}
