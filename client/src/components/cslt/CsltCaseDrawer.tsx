import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import {
  CSLT_DOCUMENT_TYPES,
  CSLT_OTHER_STAY_REASON_ID,
  CSLT_RESIDENCE_TYPES,
  CSLT_STAY_REASONS,
  type CsltCaseFields,
  type CsltIssue,
} from '@gksk/shared';
import {
  ApiError,
  fetchCsltCatalog,
  getCsltCaseDetail,
  manualConfirmCsltCase,
  updateCsltCase,
  type CsltCaseDetailResponse,
  type CsltNationalityOption,
  type CsltProvinceOption,
  type CsltWardOption,
} from '../../api';
import { CsltStatusBadge } from './CsltStatusBadge';
import { isCsltEditableStatus } from './csltUiHelpers';

export type CsltDrawerTab = 'fields' | 'payload' | 'history';

export interface CsltCaseDrawerProps {
  readonly caseId: number | null;
  readonly canEdit?: boolean;
  readonly canManualConfirm?: boolean;
  readonly onClose: () => void;
  readonly onCaseUpdated?: () => void;
}

function formatVnTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function dedupeIssues(
  staticIssues: readonly CsltIssue[],
  declareIssues: readonly CsltIssue[],
): CsltIssue[] {
  const seen = new Set<string>();
  const out: CsltIssue[] = [];
  for (const item of [...staticIssues, ...declareIssues]) {
    const key = `${item.code}:${item.field}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/**
 * Ngăn trượt Chi tiết HSBA Lưu trú (CSLT):
 * - Tab 1: Xem đủ trường & Sửa nhanh khi `status ∈ {'invalid', 'unsent', 'failed'}` (khóa khi đã gửi / `sending`),
 *   kèm nút **✅ Xác nhận đã có trên cổng (`manual_confirm`)** bắt buộc nhập lý do ≥ 5 ký tự.
 * - Tab 2: Payload JSON gửi cổng BCA đã cô lập hoàn toàn `SoBenhAn` và `PortalStatus`.
 * - Tab 3: Lịch sử đẩy cổng / xác nhận thủ công (`gksk_cslt_submissions`).
 */
export function CsltCaseDrawer({
  caseId,
  canEdit = true,
  canManualConfirm = true,
  onClose,
  onCaseUpdated,
}: CsltCaseDrawerProps) {
  const titleId = useId();
  const [activeTab, setActiveTab] = useState<CsltDrawerTab>('fields');
  const [detail, setDetail] = useState<CsltCaseDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Editable form state
  const [formFields, setFormFields] = useState<CsltCaseFields | null>(null);
  const [saving, setSaving] = useState(false);

  // Catalogs for dropdowns
  const [provinces, setProvinces] = useState<CsltProvinceOption[]>([]);
  const [wards, setWards] = useState<CsltWardOption[]>([]);
  const [nationalities, setNationalities] = useState<CsltNationalityOption[]>([]);

  // Manual confirm state
  const [confirmNote, setConfirmNote] = useState('');
  const [confirmingManual, setConfirmingManual] = useState(false);

  // Payload copy state
  const [copiedPayload, setCopiedPayload] = useState(false);

  const loadDetail = useCallback(async (id: number) => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await getCsltCaseDetail(id);
      setDetail(res);
      setFormFields({ ...res.case.caseFields });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể tải chi tiết hồ sơ lưu trú CSLT.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (caseId === null) {
      setDetail(null);
      setFormFields(null);
      setErrorMessage(null);
      setActionNotice(null);
      setConfirmNote('');
      setActiveTab('fields');
      return;
    }
    setActionNotice(null);
    setConfirmNote('');
    setActiveTab('fields');
    void loadDetail(caseId);
  }, [caseId, loadDetail]);

  // Nạp danh mục Tỉnh/TP & Quốc tịch một lần khi mở Drawer
  useEffect(() => {
    if (caseId === null) return;
    let cancelled = false;
    async function loadCatalogs() {
      const [provRes, natRes] = await Promise.allSettled([
        fetchCsltCatalog<CsltProvinceOption>('tinh-tp'),
        fetchCsltCatalog<CsltNationalityOption>('quoc-tich'),
      ]);
      if (cancelled) return;
      if (provRes.status === 'fulfilled' && Array.isArray(provRes.value.items)) {
        setProvinces(provRes.value.items);
      }
      if (natRes.status === 'fulfilled' && Array.isArray(natRes.value.items)) {
        setNationalities(natRes.value.items);
      }
    }
    void loadCatalogs();
    return () => {
      cancelled = true;
    };
  }, [caseId]);

  // Nạp danh mục Phường/Xã theo maTT đang chọn (VN)
  const currentMaTT = formFields?.qt === 291 ? formFields.maTT : '';
  useEffect(() => {
    if (caseId === null || !currentMaTT) {
      setWards([]);
      return;
    }
    let cancelled = false;
    async function loadWards() {
      try {
        const res = await fetchCsltCatalog<CsltWardOption>('phuong-xa', {
          maTT: currentMaTT,
        });
        if (!cancelled && Array.isArray(res.items)) {
          setWards(res.items);
        }
      } catch {
        if (!cancelled) setWards([]);
      }
    }
    void loadWards();
    return () => {
      cancelled = true;
    };
  }, [caseId, currentMaTT]);

  useEffect(() => {
    if (caseId === null) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving && !confirmingManual) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [caseId, saving, confirmingManual, onClose]);

  const combinedIssues = useMemo(
    () =>
      detail ? dedupeIssues(detail.issues, detail.declareIssues) : [],
    [detail],
  );

  const payloadJsonText = useMemo(
    () => (detail ? JSON.stringify(detail.payloadPreview, null, 2) : ''),
    [detail],
  );

  if (caseId === null) {
    return null;
  }

  const row = detail?.case ?? null;
  const isStatusEditable = row ? isCsltEditableStatus(row.status) : false;
  const editable = canEdit && isStatusEditable;
  const showManualConfirm = canManualConfirm && isStatusEditable;

  function patchField<K extends keyof CsltCaseFields>(
    key: K,
    value: CsltCaseFields[K],
  ) {
    setFormFields((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleSaveQuickEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!row || !formFields || !editable) return;

    setSaving(true);
    setErrorMessage(null);
    setActionNotice(null);

    try {
      const payload: Partial<CsltCaseFields> =
        row.qt === 291
          ? {
              hoTen: formFields.hoTen,
              gioiTinh: formFields.gioiTinh,
              ngayThangNamSinhStr: formFields.ngayThangNamSinhStr,
              loaiGiayTo: formFields.loaiGiayTo,
              soGiayTo: formFields.soGiayTo,
              soDienThoai: formFields.soDienThoai,
              noiCuTru: formFields.noiCuTru,
              maTT: formFields.maTT,
              maPX: formFields.maPX,
              diaChi: formFields.diaChi,
              soPhong: formFields.soPhong,
              ngayDenCsltStr: formFields.ngayDenCsltStr,
              ngayDiDuKienStr: formFields.ngayDiDuKienStr,
              lyDoCuTru: formFields.lyDoCuTru,
              lyDoChiTiet:
                formFields.lyDoCuTru === CSLT_OTHER_STAY_REASON_ID
                  ? formFields.lyDoChiTiet
                  : '',
              ghiChu: formFields.ghiChu,
            }
          : {
              hoTen: formFields.hoTen,
              gioiTinh: formFields.gioiTinh,
              ngayThangNamSinhStr: formFields.ngayThangNamSinhStr,
              loaiNgayThangNamSinh: formFields.loaiNgayThangNamSinh,
              quocTich: formFields.quocTich,
              soHoChieu: formFields.soHoChieu,
              soPhong: formFields.soPhong,
              ngayDenCsltStr: formFields.ngayDenCsltStr,
              ngayDiDuKienStr: formFields.ngayDiDuKienStr,
              thoiHanTamTruStr: formFields.thoiHanTamTruStr,
            };

      const res = await updateCsltCase(row.id, payload);
      setActionNotice(
        res.issues.some((i) => i.severity === 'error')
          ? 'Đã lưu thay đổi cục bộ (hồ sơ vẫn còn lỗi cần bổ sung trước khi đẩy cổng).'
          : 'Đã lưu thay đổi thành công — hồ sơ đã hợp lệ và sẵn sàng đẩy cổng CSLT.',
      );
      await loadDetail(row.id);
      onCaseUpdated?.();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu chỉnh sửa hồ sơ CSLT.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleManualConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!row || !editable) return;

    const trimmedNote = confirmNote.trim();
    if (trimmedNote.length < 5) {
      setErrorMessage(
        'Vui lòng nhập lý do xác nhận thủ công tối thiểu 5 ký tự (ví dụ: Đã nộp bằng Excel trên cổng web BCA).',
      );
      return;
    }

    setConfirmingManual(true);
    setErrorMessage(null);
    setActionNotice(null);
    try {
      await manualConfirmCsltCase(row.id, trimmedNote);
      setConfirmNote('');
      setActionNotice(
        'Đã xác nhận hồ sơ đã có trên cổng BCA (trạng thái chuyển sang Đã khai báo và ghi lịch sử đối soát). Bạn có thể thực hiện Trả sớm (TS) hoặc Gia hạn (GH).',
      );
      await loadDetail(row.id);
      onCaseUpdated?.();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể xác nhận thủ công hồ sơ.',
      );
    } finally {
      setConfirmingManual(false);
    }
  }

  async function handleCopyPayload() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payloadJsonText);
      }
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 1800);
    } catch {
      // Bỏ qua trong môi trường không hỗ trợ clipboard
    }
  }

  return (
    <div
      className="drawer-overlay-root"
      data-testid="cslt-case-drawer"
    >
      <div
        className="drawer-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (!saving && !confirmingManual) onClose();
        }}
      />
      <aside
        className="drawer-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="drawer-header">
          <div className="drawer-header-top">
            <div>
              <span className="drawer-eyebrow">
                Chi tiết HSBA Lưu trú (CSLT · {row?.qt === 0 ? 'Người nước ngoài' : 'Công dân Việt Nam'})
              </span>
              <div className="drawer-title-row">
                <h2 id={titleId} className="drawer-title">
                  {row?.soBenhAn || row?.recordKey || `#${caseId}`}
                  {row?.hoTen ? ` — ${row.hoTen}` : ''}
                </h2>
                {row && <CsltStatusBadge status={row.status} />}
                {row?.manualEdited && (
                  <span className="status-pill conflict-badge-overwrite">
                    ✏️ Đã sửa tay
                  </span>
                )}
              </div>
            </div>
            <div className="drawer-header-actions">
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={onClose}
                disabled={saving || confirmingManual}
                data-testid="cslt-drawer-close-btn"
              >
                ✕ Đóng
              </button>
            </div>
          </div>

          {row && (
            <div className="drawer-meta-bar">
              <span>
                Môi trường: <strong>{row.csltEnv.toUpperCase()}</strong>
              </span>
              <span>
                Khoa: <strong>{row.tenKhoa || row.caseFields.soPhong || '—'}</strong>
              </span>
              <span>
                Cập nhật bởi: <strong>{row.updatedBy}</strong> (
                {formatVnTimestamp(row.updatedAt)})
              </span>
            </div>
          )}

          <div className="reconcile-tablist drawer-tablist" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'fields'}
              className="reconcile-tab-btn"
              onClick={() => setActiveTab('fields')}
              data-testid="cslt-drawer-tab-fields"
            >
              📝 Thông tin {editable ? '& Sửa nhanh' : '(Chỉ đọc)'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'payload'}
              className="reconcile-tab-btn"
              onClick={() => setActiveTab('payload')}
              data-testid="cslt-drawer-tab-payload"
            >
              📦 Payload gửi cổng (JSON)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              className="reconcile-tab-btn"
              onClick={() => setActiveTab('history')}
              data-testid="cslt-drawer-tab-history"
            >
              📜 Lịch sử gửi ({detail?.submissions.length ?? 0})
            </button>
          </div>
        </div>

        <div className="drawer-body">
          <div className="drawer-tabpanel-inner">
            {loading && !detail && (
              <div className="info-callout" role="status">
                Đang tải chi tiết hồ sơ lưu trú...
              </div>
            )}

            {actionNotice && (
              <div
                className="alert-banner alert-success"
                role="status"
                data-testid="cslt-drawer-notice"
              >
                {actionNotice}
              </div>
            )}

            {errorMessage && (
              <div
                className="alert-banner alert-error"
                role="alert"
                data-testid="cslt-drawer-error"
              >
                {errorMessage}
              </div>
            )}

            {detail && row && formFields && activeTab === 'fields' && (
              <div data-testid="cslt-drawer-panel-fields">
                {/* Cảnh báo / Lỗi hiện tại */}
                {combinedIssues.length > 0 && (
                  <div className="drawer-section" data-testid="cslt-drawer-issues">
                    <h3 className="drawer-section-title">
                      ⚠️ Kiểm tra dữ liệu &amp; Điều kiện đẩy cổng ({combinedIssues.length})
                    </h3>
                    <ul className="issue-list">
                      {combinedIssues.map((iss, idx) => (
                        <li
                          key={`${iss.code}-${iss.field}-${idx}`}
                          className={`issue-item issue-item-${iss.severity}`}
                        >
                          <span className="issue-icon" aria-hidden="true">
                            {iss.severity === 'error'
                              ? '⛔'
                              : iss.severity === 'warning'
                                ? '⚠️'
                                : 'ℹ️'}
                          </span>
                          <div className="issue-body">
                            <code className="issue-code">{iss.code}</code>
                            <span>{iss.message}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {row.lastMessage && (
                  <div className="drawer-section">
                    <h3 className="drawer-section-title">
                      💬 Phản hồi gần nhất từ hệ thống / Cổng BCA
                    </h3>
                    <p className="drawer-section-desc" style={{ marginBottom: 0 }}>
                      {row.lastMessage}
                    </p>
                  </div>
                )}

                {!isStatusEditable && (
                  <div
                    className="alert-banner alert-info"
                    data-testid="cslt-drawer-locked-notice"
                  >
                    🔒 Hồ sơ đang ở trạng thái{' '}
                    <strong>{row.status}</strong> — hệ thống khóa chỉnh sửa và
                    khóa xóa cục bộ để bảo toàn lịch sử đối soát và phục vụ Trả
                    sớm (TS) / Gia hạn (GH).
                  </div>
                )}

                {isStatusEditable && !canEdit && (
                  <div
                    className="alert-banner alert-info"
                    data-testid="cslt-drawer-readonly-perm-notice"
                  >
                    👁️ Chế độ chỉ đọc: tài khoản của bạn chưa được cấp quyền{' '}
                    <code>cslt.edit</code> để chỉnh sửa hồ sơ.
                  </div>
                )}

                <form
                  className="drawer-section"
                  onSubmit={(e) => {
                    void handleSaveQuickEdit(e);
                  }}
                  data-testid="cslt-drawer-edit-form"
                >
                  <h3 className="drawer-section-title">
                    {editable
                      ? '✏️ Chỉnh sửa nhanh thông tin HSBA (chưa đẩy cổng)'
                      : '📋 Toàn bộ thông tin HSBA (chế độ chỉ đọc)'}
                  </h3>

                  <div className="cslt-drawer-form-grid">
                    <div className="form-field">
                      <label htmlFor="cslt-edit-soba">
                        Số bệnh án (Nội bộ — không gửi BCA)
                      </label>
                      <input
                        id="cslt-edit-soba"
                        type="text"
                        value={row.soBenhAn ?? row.recordKey}
                        disabled
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="cslt-edit-hoten">Họ và tên *</label>
                      <input
                        id="cslt-edit-hoten"
                        type="text"
                        value={formFields.hoTen}
                        onChange={(e) => patchField('hoTen', e.target.value)}
                        disabled={!editable || saving}
                        data-testid="cslt-edit-hoten"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="cslt-edit-gioitinh">Giới tính *</label>
                      <select
                        id="cslt-edit-gioitinh"
                        value={formFields.gioiTinh}
                        onChange={(e) => patchField('gioiTinh', e.target.value)}
                        disabled={!editable || saving}
                        data-testid="cslt-edit-gioitinh"
                      >
                        <option value="">-- Chọn --</option>
                        <option value="M">M - Nam</option>
                        <option value="F">F - Nữ</option>
                      </select>
                    </div>

                    <div className="form-field">
                      <label htmlFor="cslt-edit-dob">
                        Ngày sinh (YYYY-MM-DD) *
                      </label>
                      <input
                        id="cslt-edit-dob"
                        type="text"
                        value={formFields.ngayThangNamSinhStr}
                        onChange={(e) =>
                          patchField('ngayThangNamSinhStr', e.target.value)
                        }
                        placeholder="1985-04-12"
                        disabled={!editable || saving}
                        data-testid="cslt-edit-dob"
                      />
                    </div>

                    {row.qt === 291 ? (
                      <>
                        <div className="form-field">
                          <label htmlFor="cslt-edit-loaigt">
                            Loại giấy tờ (API 1..8) *
                          </label>
                          <select
                            id="cslt-edit-loaigt"
                            value={formFields.loaiGiayTo ?? ''}
                            onChange={(e) =>
                              patchField(
                                'loaiGiayTo',
                                e.target.value ? Number(e.target.value) : null,
                              )
                            }
                            disabled={!editable || saving}
                            data-testid="cslt-edit-loaigt"
                          >
                            <option value="">-- Chọn loại giấy tờ --</option>
                            {CSLT_DOCUMENT_TYPES.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.display}
                                {!opt.apiAllowed ? ' (Chỉ dùng Excel)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-sogt">Số giấy tờ *</label>
                          <input
                            id="cslt-edit-sogt"
                            type="text"
                            value={formFields.soGiayTo}
                            onChange={(e) =>
                              patchField('soGiayTo', e.target.value)
                            }
                            disabled={!editable || saving}
                            data-testid="cslt-edit-sogt"
                          />
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-sdt">Số điện thoại</label>
                          <input
                            id="cslt-edit-sdt"
                            type="text"
                            value={formFields.soDienThoai}
                            onChange={(e) =>
                              patchField('soDienThoai', e.target.value)
                            }
                            disabled={!editable || saving}
                          />
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-noicutru">Nơi cư trú</label>
                          <select
                            id="cslt-edit-noicutru"
                            value={formFields.noiCuTru ?? ''}
                            onChange={(e) =>
                              patchField(
                                'noiCuTru',
                                e.target.value ? Number(e.target.value) : null,
                              )
                            }
                            disabled={!editable || saving}
                          >
                            <option value="">-- Không chọn --</option>
                            {CSLT_RESIDENCE_TYPES.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.display}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-matt">
                            Tỉnh / Thành phố (maTT)
                          </label>
                          {provinces.length > 0 ? (
                            <select
                              id="cslt-edit-matt"
                              value={formFields.maTT}
                              onChange={(e) => {
                                patchField('maTT', e.target.value);
                                patchField('maPX', '');
                              }}
                              disabled={!editable || saving}
                            >
                              <option value="">-- Chọn Tỉnh/TP --</option>
                              {provinces.map((p) => (
                                <option key={p.maTT} value={p.maTT}>
                                  {p.maTT} - {p.tenTT}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              id="cslt-edit-matt"
                              type="text"
                              value={formFields.maTT}
                              onChange={(e) => patchField('maTT', e.target.value)}
                              placeholder="vd: 713"
                              disabled={!editable || saving}
                            />
                          )}
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-mapx">
                            Phường / Xã (maPX)
                          </label>
                          {wards.length > 0 ? (
                            <select
                              id="cslt-edit-mapx"
                              value={formFields.maPX}
                              onChange={(e) => patchField('maPX', e.target.value)}
                              disabled={!editable || saving}
                            >
                              <option value="">-- Chọn Phường/Xã --</option>
                              {wards.map((w) => (
                                <option key={w.maPhuongXa} value={w.maPhuongXa}>
                                  {w.maPhuongXa} - {w.tenPhuongXa}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              id="cslt-edit-mapx"
                              type="text"
                              value={formFields.maPX}
                              onChange={(e) => patchField('maPX', e.target.value)}
                              placeholder="vd: 713926104"
                              disabled={!editable || saving}
                            />
                          )}
                        </div>

                        <div className="form-field cslt-field-span-2">
                          <label htmlFor="cslt-edit-diachi">
                            Địa chỉ chi tiết
                          </label>
                          <input
                            id="cslt-edit-diachi"
                            type="text"
                            value={formFields.diaChi}
                            onChange={(e) => patchField('diaChi', e.target.value)}
                            disabled={!editable || saving}
                          />
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-lydo">
                            Lý do cư trú *
                          </label>
                          <select
                            id="cslt-edit-lydo"
                            value={formFields.lyDoCuTru ?? 18}
                            onChange={(e) => {
                              const nextReason = Number(e.target.value);
                              patchField('lyDoCuTru', nextReason);
                              if (nextReason !== CSLT_OTHER_STAY_REASON_ID) {
                                patchField('lyDoChiTiet', '');
                              }
                            }}
                            disabled={!editable || saving}
                          >
                            {CSLT_STAY_REASONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.display}
                              </option>
                            ))}
                          </select>
                        </div>

                        {formFields.lyDoCuTru === CSLT_OTHER_STAY_REASON_ID && (
                          <div className="form-field">
                            <label htmlFor="cslt-edit-lydochitiet">
                              Lý do chi tiết (bắt buộc khi chọn Mục đích khác) *
                            </label>
                            <input
                              id="cslt-edit-lydochitiet"
                              type="text"
                              value={formFields.lyDoChiTiet}
                              onChange={(e) =>
                                patchField('lyDoChiTiet', e.target.value)
                              }
                              disabled={!editable || saving}
                            />
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="form-field">
                          <label htmlFor="cslt-edit-dob-prec">
                            Độ chính xác ngày sinh (API 4) *
                          </label>
                          <select
                            id="cslt-edit-dob-prec"
                            value={formFields.loaiNgayThangNamSinh}
                            onChange={(e) =>
                              patchField('loaiNgayThangNamSinh', e.target.value)
                            }
                            disabled={!editable || saving}
                          >
                            <option value="D">D - Đủ ngày/tháng/năm</option>
                            <option value="Y">Y - Chỉ năm sinh</option>
                          </select>
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-qt">
                            Quốc tịch (Mã ISO API 6) *
                          </label>
                          {nationalities.length > 0 ? (
                            <select
                              id="cslt-edit-qt"
                              value={formFields.quocTich}
                              onChange={(e) =>
                                patchField('quocTich', e.target.value)
                              }
                              disabled={!editable || saving}
                            >
                              <option value="">-- Chọn quốc tịch --</option>
                              {nationalities.map((n) => (
                                <option key={n.maQT} value={n.maQT}>
                                  {n.maQT} - {n.tenQT}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              id="cslt-edit-qt"
                              type="text"
                              value={formFields.quocTich}
                              onChange={(e) =>
                                patchField('quocTich', e.target.value)
                              }
                              placeholder="vd: USA, D, RUS"
                              disabled={!editable || saving}
                            />
                          )}
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-sohc">Số hộ chiếu *</label>
                          <input
                            id="cslt-edit-sohc"
                            type="text"
                            value={formFields.soHoChieu}
                            onChange={(e) =>
                              patchField('soHoChieu', e.target.value)
                            }
                            disabled={!editable || saving}
                            data-testid="cslt-edit-sohc"
                          />
                        </div>

                        <div className="form-field">
                          <label htmlFor="cslt-edit-tamtru">
                            Thời hạn tạm trú tại VN (YYYY-MM-DD HH:mm:ss) *
                          </label>
                          <input
                            id="cslt-edit-tamtru"
                            type="text"
                            value={formFields.thoiHanTamTruStr}
                            onChange={(e) =>
                              patchField('thoiHanTamTruStr', e.target.value)
                            }
                            placeholder="2027-01-30 23:59:59"
                            disabled={!editable || saving}
                            data-testid="cslt-edit-tamtru"
                          />
                        </div>
                      </>
                    )}

                    <div className="form-field">
                      <label htmlFor="cslt-edit-sophong">
                        Số phòng / Khoa điều trị *
                      </label>
                      <input
                        id="cslt-edit-sophong"
                        type="text"
                        value={formFields.soPhong}
                        onChange={(e) => patchField('soPhong', e.target.value)}
                        disabled={!editable || saving}
                        data-testid="cslt-edit-sophong"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="cslt-edit-ngayden">
                        Ngày giờ đến (YYYY-MM-DD HH:mm:ss) *
                      </label>
                      <input
                        id="cslt-edit-ngayden"
                        type="text"
                        value={formFields.ngayDenCsltStr}
                        onChange={(e) =>
                          patchField('ngayDenCsltStr', e.target.value)
                        }
                        placeholder="2026-12-28 08:15:00"
                        disabled={!editable || saving}
                        data-testid="cslt-edit-ngayden"
                      />
                    </div>

                    <div className="form-field">
                      <label htmlFor="cslt-edit-ngaydi">
                        Ngày giờ đi dự kiến (YYYY-MM-DD HH:mm:ss) *
                      </label>
                      <input
                        id="cslt-edit-ngaydi"
                        type="text"
                        value={formFields.ngayDiDuKienStr}
                        onChange={(e) =>
                          patchField('ngayDiDuKienStr', e.target.value)
                        }
                        placeholder="2026-12-30 23:59:59"
                        disabled={!editable || saving}
                        data-testid="cslt-edit-ngaydi"
                      />
                    </div>

                    {row.qt === 291 && (
                      <div className="form-field cslt-field-span-2">
                        <label htmlFor="cslt-edit-ghichu">Ghi chú</label>
                        <input
                          id="cslt-edit-ghichu"
                          type="text"
                          value={formFields.ghiChu}
                          onChange={(e) => patchField('ghiChu', e.target.value)}
                          disabled={!editable || saving}
                        />
                      </div>
                    )}
                  </div>

                  {editable && (
                    <div className="cslt-drawer-form-footer">
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={saving}
                        data-testid="cslt-drawer-save-btn"
                      >
                        {saving ? '⏳ Đang lưu...' : '💾 Lưu thay đổi'}
                      </button>
                    </div>
                  )}
                </form>

                {/* Xác nhận thủ công đã có trên cổng (manual_confirm) — chỉ khi chưa đẩy thành công & có quyền cslt.manual_confirm */}
                {showManualConfirm && (
                  <form
                    className="drawer-section cslt-manual-confirm-box"
                    onSubmit={(e) => {
                      void handleManualConfirm(e);
                    }}
                    data-testid="cslt-manual-confirm-form"
                  >
                    <h3 className="drawer-section-title">
                      ✅ Xác nhận đã có trên cổng BCA (<code>manual_confirm</code>)
                    </h3>
                    <p className="drawer-section-desc">
                      Dùng khi hồ sơ này đã được nộp trực tiếp bằng file Excel
                      trên cổng web Bộ Công An hoặc lần gửi trước bị timeout
                      nhưng cổng thực tế đã tiếp nhận. Sau khi xác nhận, trạng
                      thái chuyển thành <strong>Đã khai báo</strong> (có ghi
                      audit) để mở khóa thao tác <strong>Trả sớm (TS)</strong> /{' '}
                      <strong>Gia hạn (GH)</strong>.
                    </p>
                    <div className="form-field">
                      <label htmlFor="cslt-manual-confirm-note">
                        Lý do xác nhận (bắt buộc tối thiểu 5 ký tự) *
                      </label>
                      <input
                        id="cslt-manual-confirm-note"
                        type="text"
                        value={confirmNote}
                        onChange={(e) => setConfirmNote(e.target.value)}
                        placeholder="vd: Đã kiểm tra có trên cổng BCA sau khi upload Excel"
                        disabled={confirmingManual}
                        data-testid="cslt-manual-confirm-note-input"
                      />
                    </div>
                    <div className="cslt-drawer-form-footer">
                      <button
                        type="submit"
                        className="btn-secondary"
                        disabled={confirmingManual || confirmNote.trim().length < 5}
                        data-testid="cslt-manual-confirm-btn"
                      >
                        {confirmingManual
                          ? '⏳ Đang xác nhận...'
                          : '✅ Xác nhận đã có trên cổng'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {detail && row && activeTab === 'payload' && (
              <div data-testid="cslt-drawer-panel-payload">
                <div className="alert-banner alert-info">
                  🛡️ <strong>Cô lập dữ liệu nội bộ:</strong> Payload JSON dưới
                  đây là dữ liệu thực tế sẽ gửi lên API{' '}
                  <code>{row.qt === 0 ? 'API 4 (NNN)' : 'API 5 (VN)'}</code> của
                  Bộ Công An — tuyệt đối <strong>KHÔNG</strong> chứa{' '}
                  <code>SoBenhAn</code> hay <code>PortalStatus</code>.
                </div>

                <div className="xml-preview-container">
                  <div className="xml-preview-toolbar">
                    <span className="xml-meta-badge">
                      JSON Payload ({row.qt === 0 ? 'Người nước ngoài' : 'Công dân VN'})
                    </span>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        void handleCopyPayload();
                      }}
                      data-testid="cslt-copy-payload-btn"
                    >
                      {copiedPayload ? '✓ Đã sao chép' : '📋 Sao chép JSON'}
                    </button>
                  </div>
                  <pre
                    className="xml-code-block"
                    data-testid="cslt-payload-json-pre"
                  >
                    <code>{payloadJsonText}</code>
                  </pre>
                </div>
              </div>
            )}

            {detail && row && activeTab === 'history' && (
              <div data-testid="cslt-drawer-panel-history">
                {detail.submissions.length === 0 ? (
                  <div className="empty-preview-box">
                    Hồ sơ này chưa có lịch sử gửi cổng CSLT hoặc xác nhận thủ
                    công nào.
                  </div>
                ) : (
                  <div className="table-wrapper">
                    <table
                      className="preview-table"
                      data-testid="cslt-submissions-table"
                    >
                      <thead>
                        <tr>
                          <th>Thời gian</th>
                          <th>Hành động</th>
                          <th>Kết quả</th>
                          <th>HTTP / Code</th>
                          <th>Người thao tác / TK CSLT</th>
                          <th>Chi tiết phản hồi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.submissions.map((sub) => (
                          <tr key={sub.id}>
                            <td>{formatVnTimestamp(sub.createdAt)}</td>
                            <td>
                              <strong>{sub.action}</strong>
                              <div className="cert-sub-meta">
                                <code>{sub.operation}</code>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`status-pill ${
                                  sub.resultStatus === 'sent'
                                    ? 'cert-badge-accepted'
                                    : sub.resultStatus === 'failed'
                                      ? 'cert-badge-invalid'
                                      : 'cert-badge-error'
                                }`}
                              >
                                {sub.resultStatus === 'sent'
                                  ? '✅ Thành công'
                                  : sub.resultStatus === 'failed'
                                    ? '⛔ Thất bại'
                                    : '⏭️ Bỏ qua'}
                              </span>
                            </td>
                            <td>
                              HTTP {sub.httpStatus ?? '—'}
                              {sub.apiCode ? ` · code=${sub.apiCode}` : ''}
                            </td>
                            <td>
                              <div>App: {sub.actorUsername}</div>
                              {sub.csltUsername && (
                                <div className="cert-sub-meta">
                                  CSLT: {sub.csltUsername}
                                </div>
                              )}
                            </td>
                            <td>
                              <div>{sub.responseMessage || '—'}</div>
                              {sub.extendedTo && (
                                <div className="cert-sub-meta">
                                  Gia hạn đến: <code>{sub.extendedTo}</code>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
