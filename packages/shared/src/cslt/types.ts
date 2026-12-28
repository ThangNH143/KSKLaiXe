/**
 * Kiểu dữ liệu dùng chung cho Phân hệ 2 — Khai báo Lưu trú & Tạm trú (CSLT Bộ Công An v1.5).
 * Nguồn đặc tả: docs/CSLT-SPEC.md
 */

export type CsltEnv = 'demo' | 'production';

/** Mã nhóm quốc tịch theo hợp đồng HIS/CSLT: 291 = Công dân Việt Nam, 0 = Người nước ngoài. */
export type CsltQt = 291 | 0;

export type CsltGenderCode = 'M' | 'F';
export type CsltGenderDisplay = 'M - Nam' | 'F - Nữ';

/** API 4 chỉ chấp nhận 'D' (đầy đủ ngày/tháng/năm) hoặc 'Y' (chỉ năm sinh -> YYYY-01-01). */
export type CsltDobPrecision = 'D' | 'Y';
export type CsltRawDobPrecision = 'D' | 'M' | 'Y';

/** 7 trạng thái vòng đời của một HSBA CSLT trong CSDL. */
export type CsltCaseStatus =
  | 'invalid'
  | 'unsent'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'checked_out'
  | 'extended';

export type CsltTab = 'all' | 'unsent' | 'sent' | 'attention' | 'checked_out' | 'extended';

export type CsltConflictMode =
  | 'new'
  | 'existing_pending_unchanged'
  | 'existing_pending_modified'
  | 'already_sent';

export type CsltSourceType = 'his' | 'excel_bca_vn' | 'excel_bca_nn' | 'excel_reconcile';

export type CsltActionType = 'declare' | 'checkout' | 'extend';

/** Loại đổi ngày đi cho API 12 & API 13: TS = Trả sớm, GH = Gia hạn. */
export type CsltDoiNgayLoai = 'TS' | 'GH';

export interface CsltDepartmentItem {
  readonly khoaId: number;
  readonly name: string;
}

export interface CsltCatalogOption {
  readonly id: number;
  readonly name: string;
  readonly display: string;
}

export interface CsltDocumentTypeOption extends CsltCatalogOption {
  /** Mã 9 ("Giấy Tờ Khác") chỉ dùng cho mẫu Excel VN, bị chặn khi gửi API 5/12. */
  readonly apiAllowed: boolean;
}

export type CsltIssueSeverity = 'error' | 'warning' | 'info';

export type CsltIssueCode =
  | 'CSLT_HOTEN_MISSING'
  | 'CSLT_GIOITINH_INVALID'
  | 'CSLT_NGAYSINH_INVALID'
  | 'CSLT_SO_PHONG_MISSING'
  | 'CSLT_LOAI_GIAY_TO_INVALID'
  | 'CSLT_LOAI_GIAY_TO_OTHER_NOT_ALLOWED_API'
  | 'CSLT_SO_GIAY_TO_MISSING'
  | 'CSLT_SO_GIAY_TO_FORMAT_INVALID'
  | 'CSLT_LY_DO_CU_TRU_INVALID'
  | 'CSLT_LY_DO_CHI_TIET_REQUIRED'
  | 'CSLT_NOI_CU_TRU_INVALID'
  | 'CSLT_QUOC_TICH_MISSING'
  | 'CSLT_SO_HO_CHIEU_MISSING'
  | 'CSLT_SO_HO_CHIEU_FORMAT_INVALID'
  | 'CSLT_LOAI_NGAY_SINH_INVALID'
  | 'CSLT_NGAY_DEN_MISSING'
  | 'CSLT_NGAY_DEN_INVALID'
  | 'CSLT_NGAY_DI_MISSING'
  | 'CSLT_NGAY_DI_INVALID'
  | 'CSLT_NGAY_DI_BEFORE_NGAY_DEN'
  | 'CSLT_THOI_HAN_TAM_TRU_MISSING'
  | 'CSLT_THOI_HAN_TAM_TRU_INVALID'
  | 'CSLT_ARRIVAL_EXPIRED'
  | 'CSLT_ARRIVAL_IN_FUTURE'
  | 'CSLT_DEPARTURE_EXPIRED'
  | 'CSLT_TEMP_STAY_EXPIRED'
  | 'CSLT_INVALID_STATUS_FOR_CHECKOUT'
  | 'CSLT_DOI_NGAY_LOAI_INVALID'
  | 'CSLT_EXTEND_TIME_MISSING'
  | 'CSLT_EXTEND_TIME_INVALID'
  | 'CSLT_EXTEND_NOT_AFTER_CURRENT'
  | 'CSLT_EXTEND_EXCEEDS_30_DAYS'
  | 'CSLT_EXTEND_VN_STAY_REQUIRED'
  | 'CSLT_EXTEND_VN_STAY_INVALID'
  | 'CSLT_EXTEND_VN_STAY_BEFORE_TODAY'
  | 'CSLT_EXTEND_VN_STAY_BEFORE_PREVIOUS'
  | 'CSLT_DUPLICATE_IN_BATCH'
  | 'CSLT_DEMO_REAL_DATA_BLOCKED';

export interface CsltIssue {
  code: CsltIssueCode;
  field: string;
  severity: CsltIssueSeverity;
  message: string;
}

/**
 * Dữ liệu trường chuẩn hóa của một HSBA lưu trú CSLT (lưu trong `case_fields_json`).
 * LƯU Ý CÔ LẬP: `soBenhAn` CHỈ dùng nội bộ / Excel đối soát, TUYỆT ĐỐI không gửi lên API 4/5/12/13 hoặc Excel mẫu BCA.
 */
export interface CsltCaseFields {
  qt: CsltQt;
  soBenhAn: string;
  hoTen: string;
  gioiTinh: string;
  gioiTinhDisplay: string;
  ngayThangNamSinhStr: string;
  ngaySinhDisplay: string;
  loaiNgayThangNamSinh: string;
  ngaySinhDungDenRaw: string;
  quocTich: string;
  quocTichDisplay: string;
  loaiGiayTo: number | null;
  loaiGiayToDisplay: string;
  tenGiayToKhac: string;
  soGiayTo: string;
  soHoChieu: string;
  soDienThoai: string;
  noiCuTru: number | null;
  noiCuTruDisplay: string;
  maTT: string;
  tinhDisplay: string;
  maPX: string;
  xaDisplay: string;
  diaChi: string;
  ngayDenCsltStr: string;
  ngayDiDuKienStr: string;
  ngayTraPhongStr: string;
  thoiHanTamTruStr: string;
  soPhong: string;
  lyDoCuTru: number | null;
  lyDoCuTruDisplay: string;
  lyDoChiTiet: string;
  ghiChu: string;
  anhHoChieuB64?: string;
  anhTruocB64?: string;
  anhSauB64?: string;
}

/** Payload API 4 — Khai báo tạm trú Người nước ngoài (dùng `soHoChieu`, không chứa `SoBenhAn`/`PortalStatus`). */
export interface CsltApi4ForeignDeclareItem {
  hoTen: string;
  quocTich: string;
  soHoChieu: string;
  gioiTinh: string;
  loaiNgayThangNamSinh: string;
  ngayThangNamSinhStr: string;
  ngayDenCsltStr: string;
  ngayDiDuKienStr: string;
  soPhong: string;
  anhHoChieuB64?: string;
  thoiHanTamTruStr: string;
}

/** Payload API 5 — Khai báo lưu trú Công dân Việt Nam (không chứa `SoBenhAn`/`PortalStatus`). */
export interface CsltApi5VnDeclareItem {
  hoTen: string;
  gioiTinh: string;
  soDienThoai?: string;
  ngayThangNamSinhStr: string;
  ghiChu?: string;
  noiCuTru?: number;
  maTT?: string;
  maPX?: string;
  diaChi?: string;
  ngayDenCsltStr: string;
  ngayDiDuKienStr: string;
  soPhong: string;
  lyDoCuTru: number;
  lyDoChiTiet?: string;
  loaiGiayTo: number;
  soGiayTo: string;
  anhTruocB64?: string;
  anhSauB64?: string;
}

/** Payload API 12 — Đổi ngày đi Công dân Việt Nam (`TS` / `GH`). */
export interface CsltApi12VnChangeDateItem {
  loai: CsltDoiNgayLoai;
  soGiayTo: string;
  loaiGiayTo: number;
  thoiGianStr?: string;
}

/** Payload API 13 — Đổi ngày đi Người nước ngoài (`TS` / `GH`, chú ý dùng `soHc` thay vì `soHoChieu`!). */
export interface CsltApi13ForeignChangeDateItem {
  loai: CsltDoiNgayLoai;
  soHc: string;
  quocTich: string;
  thoiGianStr?: string;
  thoiHanTamTruVnStr?: string;
}
