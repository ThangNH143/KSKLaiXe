import { CSLT_OTHER_STAY_REASON_ID } from './catalogs.js';
import {
  addCalendarDays,
  getVietnamTodayYmd,
  parseCsltDateTime,
  parseYmd,
} from './normalize.js';
import type { CsltCaseFields, CsltCaseStatus, CsltIssue, CsltQt } from './types.js';

const ALPHANUMERIC_REGEX = /^[A-Za-z0-9]+$/;
const DIGITS_12_REGEX = /^\d{12}$/;
const DIGITS_9_OR_12_REGEX = /^(\d{9}|\d{12})$/;

/** Kiểm tra số giấy tờ VN theo đúng từng loại `1..8` (`docs/CSLT-SPEC.md §5.3`). */
function validateVnDocumentNumber(loaiGiayTo: number, soGiayTo: string): string | null {
  const trimmed = soGiayTo.trim();
  if (!ALPHANUMERIC_REGEX.test(trimmed)) {
    return 'Số giấy tờ chỉ được chứa chữ cái và chữ số (không khoảng trắng, không ký tự đặc biệt)';
  }
  switch (loaiGiayTo) {
    case 1:
      if (!DIGITS_12_REGEX.test(trimmed)) {
        return 'Thẻ CCCD phải gồm đúng 12 chữ số';
      }
      return null;
    case 8:
      if (!DIGITS_12_REGEX.test(trimmed)) {
        return 'Thẻ Căn Cước phải gồm đúng 12 chữ số';
      }
      return null;
    case 2:
      if (!DIGITS_9_OR_12_REGEX.test(trimmed)) {
        return 'Thẻ CMND phải gồm 9 hoặc 12 chữ số';
      }
      return null;
    case 3:
      if (trimmed.length > 20) {
        return 'Giấy phép lái xe tối đa 20 ký tự chữ/số';
      }
      return null;
    case 6:
      if (trimmed.length > 20) {
        return 'Thẻ BHYT tối đa 20 ký tự chữ/số';
      }
      return null;
    case 4:
      if (trimmed.length > 10) {
        return 'Hộ chiếu Việt Nam tối đa 10 ký tự chữ/số';
      }
      return null;
    default:
      return null;
  }
}

/**
 * Kiểm tra tĩnh một HSBA CSLT (áp dụng ngay lúc Import/HIS và sửa nhanh trong Drawer).
 * Thuần hàm, không phụ thuộc đồng hồ hệ thống.
 */
export function validateCsltCaseStatic(fields: CsltCaseFields): CsltIssue[] {
  const issues: CsltIssue[] = [];

  if (fields.hoTen.trim() === '') {
    issues.push({
      code: 'CSLT_HOTEN_MISSING',
      field: 'hoTen',
      severity: 'error',
      message: 'Thiếu họ và tên khách lưu trú',
    });
  }

  if (fields.gioiTinh !== 'M' && fields.gioiTinh !== 'F') {
    issues.push({
      code: 'CSLT_GIOITINH_INVALID',
      field: 'gioiTinh',
      severity: 'error',
      message: 'Giới tính không hợp lệ (chỉ chấp nhận M - Nam hoặc F - Nữ)',
    });
  }

  if (!parseYmd(fields.ngayThangNamSinhStr)) {
    issues.push({
      code: 'CSLT_NGAYSINH_INVALID',
      field: 'ngayThangNamSinhStr',
      severity: 'error',
      message: 'Ngày sinh không hợp lệ (bắt buộc đúng lịch YYYY-MM-DD)',
    });
  }

  if (fields.soPhong.trim() === '') {
    issues.push({
      code: 'CSLT_SO_PHONG_MISSING',
      field: 'soPhong',
      severity: 'error',
      message: 'Thiếu số phòng / khoa điều trị (bắt buộc đối với cơ sở y tế)',
    });
  }

  const parsedDen = fields.ngayDenCsltStr.trim()
    ? parseCsltDateTime(fields.ngayDenCsltStr)
    : null;
  if (fields.ngayDenCsltStr.trim() === '') {
    issues.push({
      code: 'CSLT_NGAY_DEN_MISSING',
      field: 'ngayDenCsltStr',
      severity: 'error',
      message: 'Thiếu ngày giờ đến cơ sở lưu trú',
    });
  } else if (!parsedDen) {
    issues.push({
      code: 'CSLT_NGAY_DEN_INVALID',
      field: 'ngayDenCsltStr',
      severity: 'error',
      message: 'Ngày giờ đến CSLT phải đúng định dạng YYYY-MM-DD HH:mm:ss',
    });
  }

  const parsedDi = fields.ngayDiDuKienStr.trim()
    ? parseCsltDateTime(fields.ngayDiDuKienStr)
    : null;
  if (fields.ngayDiDuKienStr.trim() === '') {
    issues.push({
      code: 'CSLT_NGAY_DI_MISSING',
      field: 'ngayDiDuKienStr',
      severity: 'error',
      message: 'Thiếu ngày giờ đi dự kiến (vui lòng điền hoặc dùng Đặt ngày đi dự kiến hàng loạt)',
    });
  } else if (!parsedDi) {
    issues.push({
      code: 'CSLT_NGAY_DI_INVALID',
      field: 'ngayDiDuKienStr',
      severity: 'error',
      message: 'Ngày giờ đi dự kiến phải đúng định dạng YYYY-MM-DD HH:mm:ss',
    });
  }

  if (parsedDen && parsedDi && fields.ngayDiDuKienStr < fields.ngayDenCsltStr) {
    issues.push({
      code: 'CSLT_NGAY_DI_BEFORE_NGAY_DEN',
      field: 'ngayDiDuKienStr',
      severity: 'error',
      message: 'Ngày giờ đi dự kiến phải lớn hơn hoặc bằng ngày giờ đến CSLT',
    });
  }

  if (fields.qt === 291) {
    // Công dân Việt Nam (API 5)
    if (fields.loaiGiayTo === 9) {
      issues.push({
        code: 'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API',
        field: 'loaiGiayTo',
        severity: 'error',
        message:
          'Loại giấy tờ 9 (Giấy Tờ Khác) chỉ dùng cho xuất Excel mẫu BCA, API CSLT chỉ chấp nhận loại 1..8',
      });
    } else if (
      fields.loaiGiayTo === null ||
      !Number.isInteger(fields.loaiGiayTo) ||
      fields.loaiGiayTo < 1 ||
      fields.loaiGiayTo > 8
    ) {
      issues.push({
        code: 'CSLT_LOAI_GIAY_TO_INVALID',
        field: 'loaiGiayTo',
        severity: 'error',
        message: 'Loại giấy tờ phải là số nguyên từ 1 đến 8',
      });
    }

    if (fields.soGiayTo.trim() === '') {
      issues.push({
        code: 'CSLT_SO_GIAY_TO_MISSING',
        field: 'soGiayTo',
        severity: 'error',
        message: 'Thiếu số giấy tờ tùy thân',
      });
    } else if (
      fields.loaiGiayTo !== null &&
      Number.isInteger(fields.loaiGiayTo) &&
      fields.loaiGiayTo >= 1 &&
      fields.loaiGiayTo <= 8
    ) {
      const docErr = validateVnDocumentNumber(fields.loaiGiayTo, fields.soGiayTo);
      if (docErr) {
        issues.push({
          code: 'CSLT_SO_GIAY_TO_FORMAT_INVALID',
          field: 'soGiayTo',
          severity: 'error',
          message: docErr,
        });
      }
    } else if (!ALPHANUMERIC_REGEX.test(fields.soGiayTo.trim())) {
      issues.push({
        code: 'CSLT_SO_GIAY_TO_FORMAT_INVALID',
        field: 'soGiayTo',
        severity: 'error',
        message: 'Số giấy tờ chỉ được chứa chữ cái và chữ số (không khoảng trắng, không ký tự đặc biệt)',
      });
    }

    if (
      fields.lyDoCuTru === null ||
      !Number.isInteger(fields.lyDoCuTru) ||
      fields.lyDoCuTru <= 0
    ) {
      issues.push({
        code: 'CSLT_LY_DO_CU_TRU_INVALID',
        field: 'lyDoCuTru',
        severity: 'error',
        message: 'Lý do cư trú phải là mã số nguyên dương hợp lệ (mặc định 18 - Chữa bệnh)',
      });
    } else if (
      fields.lyDoCuTru === CSLT_OTHER_STAY_REASON_ID &&
      fields.lyDoChiTiet.trim() === ''
    ) {
      issues.push({
        code: 'CSLT_LY_DO_CHI_TIET_REQUIRED',
        field: 'lyDoChiTiet',
        severity: 'error',
        message: 'Khi chọn Lý do cư trú 20 (Mục đích khác), bắt buộc nhập Lý do chi tiết',
      });
    }

    if (
      fields.noiCuTru !== null &&
      (!Number.isInteger(fields.noiCuTru) || fields.noiCuTru <= 0)
    ) {
      issues.push({
        code: 'CSLT_NOI_CU_TRU_INVALID',
        field: 'noiCuTru',
        severity: 'error',
        message: 'Mã nơi cư trú phải là số nguyên dương (1 - Thường trú, 2 - Tạm trú, 3 - Khác)',
      });
    }
  } else {
    // Người nước ngoài (API 4)
    if (fields.quocTich.trim() === '') {
      issues.push({
        code: 'CSLT_QUOC_TICH_MISSING',
        field: 'quocTich',
        severity: 'error',
        message: 'Thiếu mã quốc tịch (API 6)',
      });
    }

    if (fields.soHoChieu.trim() === '') {
      issues.push({
        code: 'CSLT_SO_HO_CHIEU_MISSING',
        field: 'soHoChieu',
        severity: 'error',
        message: 'Thiếu số hộ chiếu',
      });
    } else if (!ALPHANUMERIC_REGEX.test(fields.soHoChieu.trim())) {
      issues.push({
        code: 'CSLT_SO_HO_CHIEU_FORMAT_INVALID',
        field: 'soHoChieu',
        severity: 'error',
        message: 'Số hộ chiếu chỉ được chứa chữ cái và chữ số (không khoảng trắng, không ký tự đặc biệt)',
      });
    }

    if (fields.loaiNgayThangNamSinh !== 'D' && fields.loaiNgayThangNamSinh !== 'Y') {
      issues.push({
        code: 'CSLT_LOAI_NGAY_SINH_INVALID',
        field: 'loaiNgayThangNamSinh',
        severity: 'error',
        message: 'Loại ngày tháng năm sinh API 4 chỉ chấp nhận D hoặc Y',
      });
    }

    if (fields.thoiHanTamTruStr.trim() === '') {
      issues.push({
        code: 'CSLT_THOI_HAN_TAM_TRU_MISSING',
        field: 'thoiHanTamTruStr',
        severity: 'error',
        message: 'Thiếu thời hạn được phép tạm trú tại Việt Nam (bắt buộc cho API 4)',
      });
    } else if (!parseCsltDateTime(fields.thoiHanTamTruStr)) {
      issues.push({
        code: 'CSLT_THOI_HAN_TAM_TRU_INVALID',
        field: 'thoiHanTamTruStr',
        severity: 'error',
        message: 'Thời hạn tạm trú phải đúng định dạng YYYY-MM-DD HH:mm:ss',
      });
    }
  }

  return issues;
}

export interface CsltRelativeTimeContext {
  now?: Date | number;
  todayVnYmd?: string;
}

function resolveTodayVnYmd(ctx?: CsltRelativeTimeContext): string {
  if (ctx?.todayVnYmd && parseYmd(ctx.todayVnYmd)) {
    return ctx.todayVnYmd;
  }
  return getVietnamTodayYmd(ctx?.now ?? Date.now());
}

/**
 * Kiểm tra đầy đủ trước khi Khai báo mới (API 4 / API 5) theo múi giờ Việt Nam `UTC+7`:
 * - Toàn bộ kiểm tra tĩnh.
 * - Ngày đến CSLT chỉ được là hôm nay hoặc hôm qua (`< hôm qua UTC+7` -> `CSLT_ARRIVAL_EXPIRED`).
 * - Ngày đi dự kiến `>= hôm qua UTC+7`.
 * - Với NNN (API 4): ngày của `thoiHanTamTruStr >= hôm nay UTC+7`.
 */
export function validateCsltDeclare(
  fields: CsltCaseFields,
  ctx?: CsltRelativeTimeContext,
): CsltIssue[] {
  const issues = validateCsltCaseStatic(fields);
  const todayVnYmd = resolveTodayVnYmd(ctx);
  const yesterdayVnYmd = addCalendarDays(todayVnYmd, -1);

  const parsedDen = parseCsltDateTime(fields.ngayDenCsltStr);
  if (parsedDen) {
    if (parsedDen.ymd < yesterdayVnYmd) {
      issues.push({
        code: 'CSLT_ARRIVAL_EXPIRED',
        field: 'ngayDenCsltStr',
        severity: 'error',
        message: `Ngày đến CSLT (${parsedDen.ymd}) đã quá hạn khai báo API (chỉ chấp nhận hôm qua ${yesterdayVnYmd} hoặc hôm nay ${todayVnYmd} theo giờ VN). Vui lòng dùng Xuất Excel BCA hoặc Xác nhận đã có trên cổng`,
      });
    } else if (parsedDen.ymd > todayVnYmd) {
      issues.push({
        code: 'CSLT_ARRIVAL_IN_FUTURE',
        field: 'ngayDenCsltStr',
        severity: 'error',
        message: `Ngày đến CSLT (${parsedDen.ymd}) lớn hơn ngày hiện tại (${todayVnYmd} giờ VN)`,
      });
    }
  }

  const parsedDi = parseCsltDateTime(fields.ngayDiDuKienStr);
  if (parsedDi && parsedDi.ymd < yesterdayVnYmd) {
    issues.push({
      code: 'CSLT_DEPARTURE_EXPIRED',
      field: 'ngayDiDuKienStr',
      severity: 'error',
      message: `Ngày đi dự kiến (${parsedDi.ymd}) phải lớn hơn hoặc bằng ngày hôm qua (${yesterdayVnYmd} giờ VN)`,
    });
  }

  if (fields.qt === 0) {
    const parsedTamTru = parseCsltDateTime(fields.thoiHanTamTruStr);
    if (parsedTamTru && parsedTamTru.ymd < todayVnYmd) {
      issues.push({
        code: 'CSLT_TEMP_STAY_EXPIRED',
        field: 'thoiHanTamTruStr',
        severity: 'error',
        message: `Thời hạn tạm trú tại Việt Nam (${parsedTamTru.ymd}) phải lớn hơn hoặc bằng hôm nay (${todayVnYmd} giờ VN)`,
      });
    }
  }

  return issues;
}

export interface ValidateCsltChangeDateParams extends CsltRelativeTimeContext {
  fields: CsltCaseFields;
  /** Nếu truyền `status`, kiểm tra bắt buộc `status ∈ {'sent', 'extended'}` (`Q16`). */
  status?: CsltCaseStatus;
  loai: string;
  thoiGianStr?: string;
  thoiHanTamTruVnStr?: string;
}

/**
 * Kiểm tra điều kiện Đổi ngày đi (`TS` = Trả sớm, `GH` = Gia hạn — API 12 & API 13):
 * - Hồ sơ bắt buộc đang ở trạng thái `sent` hoặc `extended` (`Q16`).
 * - `GH` bắt buộc `thoiGianStr > ngayDiDuKienStr` hiện tại.
 * - VN (API 12 `GH` — `Q22`): ngày dương lịch `YYYY-MM-DD` của `thoiGianStr <= addCalendarDays(ngayDenYmd, 30)`.
 * - NNN (API 13 `GH`): nếu chưa có `thoiHanTamTruStr` thì bắt buộc `thoiHanTamTruVnStr`; nếu có thì `>= hôm nay (UTC+7)` và `>= thoiHanTamTruStr` đã khai trước đó.
 */
export function validateCsltChangeDate(params: ValidateCsltChangeDateParams): CsltIssue[] {
  const issues: CsltIssue[] = [];
  const { fields, status, loai, thoiGianStr, thoiHanTamTruVnStr } = params;
  const todayVnYmd = resolveTodayVnYmd(params);

  if (status !== undefined && status !== 'sent' && status !== 'extended') {
    issues.push({
      code: 'CSLT_INVALID_STATUS_FOR_CHECKOUT',
      field: 'status',
      severity: 'error',
      message:
        'Chỉ cho phép Trả sớm (TS) / Gia hạn (GH) đối với hồ sơ đã khai báo (sent) hoặc đã gia hạn (extended)',
    });
  }

  if (loai !== 'TS' && loai !== 'GH') {
    issues.push({
      code: 'CSLT_DOI_NGAY_LOAI_INVALID',
      field: 'loai',
      severity: 'error',
      message: 'Loại đổi ngày đi chỉ chấp nhận TS (Trả sớm) hoặc GH (Gia hạn)',
    });
  }

  // Kiểm tra định danh giấy tờ bắt buộc cho API 12 / 13
  if (fields.qt === 291) {
    if (fields.loaiGiayTo === 9) {
      issues.push({
        code: 'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API',
        field: 'loaiGiayTo',
        severity: 'error',
        message: 'Loại giấy tờ 9 không được phép gọi API 12 (chỉ chấp nhận 1..8)',
      });
    } else if (
      fields.loaiGiayTo === null ||
      !Number.isInteger(fields.loaiGiayTo) ||
      fields.loaiGiayTo < 1 ||
      fields.loaiGiayTo > 8
    ) {
      issues.push({
        code: 'CSLT_LOAI_GIAY_TO_INVALID',
        field: 'loaiGiayTo',
        severity: 'error',
        message: 'Loại giấy tờ phải có giá trị từ 1 đến 8',
      });
    }

    if (fields.soGiayTo.trim() === '') {
      issues.push({
        code: 'CSLT_SO_GIAY_TO_MISSING',
        field: 'soGiayTo',
        severity: 'error',
        message: 'Thiếu số giấy tờ',
      });
    } else if (
      fields.loaiGiayTo !== null &&
      fields.loaiGiayTo >= 1 &&
      fields.loaiGiayTo <= 8
    ) {
      const docErr = validateVnDocumentNumber(fields.loaiGiayTo, fields.soGiayTo);
      if (docErr) {
        issues.push({
          code: 'CSLT_SO_GIAY_TO_FORMAT_INVALID',
          field: 'soGiayTo',
          severity: 'error',
          message: docErr,
        });
      }
    }
  } else {
    if (fields.soHoChieu.trim() === '') {
      issues.push({
        code: 'CSLT_SO_HO_CHIEU_MISSING',
        field: 'soHc',
        severity: 'error',
        message: 'Thiếu số hộ chiếu (soHc)',
      });
    } else if (!ALPHANUMERIC_REGEX.test(fields.soHoChieu.trim())) {
      issues.push({
        code: 'CSLT_SO_HO_CHIEU_FORMAT_INVALID',
        field: 'soHc',
        severity: 'error',
        message: 'Số hộ chiếu (soHc) chỉ được chứa chữ cái và chữ số',
      });
    }
    if (fields.quocTich.trim() === '') {
      issues.push({
        code: 'CSLT_QUOC_TICH_MISSING',
        field: 'quocTich',
        severity: 'error',
        message: 'Thiếu mã quốc tịch',
      });
    }
  }

  if (loai === 'GH') {
    const newTime = (thoiGianStr ?? '').trim();
    const parsedNewTime = newTime ? parseCsltDateTime(newTime) : null;

    if (newTime === '') {
      issues.push({
        code: 'CSLT_EXTEND_TIME_MISSING',
        field: 'thoiGianStr',
        severity: 'error',
        message: 'Bắt buộc nhập thời gian gia hạn (thoiGianStr) khi chọn Gia hạn (GH)',
      });
    } else if (!parsedNewTime) {
      issues.push({
        code: 'CSLT_EXTEND_TIME_INVALID',
        field: 'thoiGianStr',
        severity: 'error',
        message: 'Thời gian gia hạn phải đúng định dạng YYYY-MM-DD HH:mm:ss',
      });
    } else {
      const currentDi = parseCsltDateTime(fields.ngayDiDuKienStr);
      if (currentDi && newTime <= fields.ngayDiDuKienStr) {
        issues.push({
          code: 'CSLT_EXTEND_NOT_AFTER_CURRENT',
          field: 'thoiGianStr',
          severity: 'error',
          message: `Thời gian gia hạn (${newTime}) phải lớn hơn ngày đi hiện tại (${fields.ngayDiDuKienStr})`,
        });
      }

      // Luật 30 ngày dương lịch cho VN (API 12 — Q22)
      if (fields.qt === 291) {
        const parsedDen = parseCsltDateTime(fields.ngayDenCsltStr);
        if (parsedDen) {
          const maxExtendYmd = addCalendarDays(parsedDen.ymd, 30);
          if (parsedNewTime.ymd > maxExtendYmd) {
            issues.push({
              code: 'CSLT_EXTEND_EXCEEDS_30_DAYS',
              field: 'thoiGianStr',
              severity: 'error',
              message: `Ngày gia hạn (${parsedNewTime.ymd}) không được vượt quá 30 ngày dương lịch kể từ ngày đến CSLT (${parsedDen.ymd} -> tối đa ${maxExtendYmd})`,
            });
          }
        }
      }
    }

    // Luật thoiHanTamTruVnStr cho NNN (API 13)
    if (fields.qt === 0) {
      const prevTamTru = fields.thoiHanTamTruStr.trim();
      const newTamTru = (thoiHanTamTruVnStr ?? '').trim();

      if (prevTamTru === '' && newTamTru === '') {
        issues.push({
          code: 'CSLT_EXTEND_VN_STAY_REQUIRED',
          field: 'thoiHanTamTruVnStr',
          severity: 'error',
          message:
            'Hồ sơ chưa có thời hạn tạm trú tại Việt Nam trước đó — bắt buộc nhập thoiHanTamTruVnStr khi gia hạn',
        });
      } else if (newTamTru !== '') {
        const parsedNewTamTru = parseCsltDateTime(newTamTru);
        if (!parsedNewTamTru) {
          issues.push({
            code: 'CSLT_EXTEND_VN_STAY_INVALID',
            field: 'thoiHanTamTruVnStr',
            severity: 'error',
            message: 'Thời hạn tạm trú tại Việt Nam (thoiHanTamTruVnStr) phải đúng định dạng YYYY-MM-DD HH:mm:ss',
          });
        } else {
          if (parsedNewTamTru.ymd < todayVnYmd) {
            issues.push({
              code: 'CSLT_EXTEND_VN_STAY_BEFORE_TODAY',
              field: 'thoiHanTamTruVnStr',
              severity: 'error',
              message: `Thời hạn tạm trú tại Việt Nam (${parsedNewTamTru.ymd}) phải lớn hơn hoặc bằng hôm nay (${todayVnYmd} giờ VN)`,
            });
          }
          const parsedPrevTamTru = prevTamTru ? parseCsltDateTime(prevTamTru) : null;
          if (parsedPrevTamTru && newTamTru < prevTamTru) {
            issues.push({
              code: 'CSLT_EXTEND_VN_STAY_BEFORE_PREVIOUS',
              field: 'thoiHanTamTruVnStr',
              severity: 'error',
              message: `Thời hạn tạm trú tại Việt Nam mới (${newTamTru}) phải lớn hơn hoặc bằng thời hạn đã khai báo trước đó (${prevTamTru})`,
            });
          }
        }
      }
    }
  }

  return issues;
}

export interface CsltBatchDedupItem {
  qt: CsltQt;
  soGiayTo?: string;
  soHoChieu?: string;
  soHc?: string;
  quocTich?: string;
}

/**
 * Phát hiện trùng giấy tờ trong cùng một lô gửi:
 * - VN (`qt = 291`): trùng `soGiayTo` (không phân biệt hoa/thường).
 * - NNN (`qt = 0`): trùng cặp `soHoChieu|quocTich` hoặc `soHc|quocTich` (không phân biệt hoa/thường).
 * Trả `Map<index, CsltIssue>` cho các dòng bị trùng (từ dòng thứ 2 trở đi).
 */
export function findCsltBatchDuplicates(
  items: readonly CsltBatchDedupItem[],
): Map<number, CsltIssue> {
  const seen = new Map<string, number>();
  const duplicates = new Map<number, CsltIssue>();

  items.forEach((item, index) => {
    let key = '';
    let field = 'soGiayTo';

    if (item.qt === 291) {
      const doc = (item.soGiayTo ?? '').trim().toUpperCase();
      if (!doc) {
        return;
      }
      key = `VN|${doc}`;
      field = 'soGiayTo';
    } else {
      const passport = (item.soHc || item.soHoChieu || '').trim().toUpperCase();
      const nat = (item.quocTich ?? '').trim().toUpperCase();
      if (!passport) {
        return;
      }
      key = `NNN|${passport}|${nat}`;
      field = item.soHc ? 'soHc' : 'soHoChieu';
    }

    const firstIndex = seen.get(key);
    if (firstIndex !== undefined) {
      duplicates.set(index, {
        code: 'CSLT_DUPLICATE_IN_BATCH',
        field,
        severity: 'error',
        message: `Bị trùng số giấy tờ trong cùng đợt gửi với bản ghi thứ ${firstIndex + 1}`,
      });
    } else {
      seen.set(key, index);
    }
  });

  return duplicates;
}

/** Trả `true` nếu danh sách lỗi có ít nhất một lỗi chặn (`severity === 'error'`). */
export function hasCsltBlockingErrors(issues: readonly CsltIssue[]): boolean {
  return issues.some((issue) => issue.severity === 'error');
}
