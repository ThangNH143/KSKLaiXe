import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  DEPARTMENT_LIST,
  getVietnamTodayYmd,
  type CsltDepartmentItem,
  type CsltQt,
} from '@gksk/shared';
import {
  ApiError,
  commitCsltSync,
  previewCsltFromExcel,
  previewCsltFromHis,
  type CsltCommitSyncResponse,
  type CsltSyncPreviewResponse,
} from '../../api';
import { CsltConflictBadge, CsltStatusBadge } from './CsltStatusBadge';

export type CsltSyncTab = 'his' | 'excel';

export interface CsltSyncModalProps {
  readonly open: boolean;
  readonly departments?: readonly CsltDepartmentItem[];
  readonly defaultQt?: CsltQt;
  readonly onClose: () => void;
  readonly onCommitted: (result: CsltCommitSyncResponse) => void;
}

/**
 * Modal lấy dữ liệu HSBA từ 2 nguồn (HIS/C# có "Tất cả khoa (Toàn viện)" & Import Excel 2 mẫu)
 * kèm bảng Xem trước đối chiếu "tránh lấy lại":
 * - Mặc định CHỈ tích chọn các HSBA mới (`defaultSelected === true`).
 * - Nút chọn nhanh các hồ sơ chưa đẩy có cập nhật mới (`existing_pending_modified`).
 * - Checkbox "Ghi đè toàn bộ theo nguồn (kể cả xóa trắng trường đã sửa tay)" (`overwriteEmpty`).
 */
export function CsltSyncModal({
  open,
  departments = DEPARTMENT_LIST,
  defaultQt = 291,
  onClose,
  onCommitted,
}: CsltSyncModalProps) {
  const todayYmd = useMemo(() => getVietnamTodayYmd(), []);
  const [activeTab, setActiveTab] = useState<CsltSyncTab>('his');

  // Form HIS
  const [fromDate, setFromDate] = useState(todayYmd);
  const [toDate, setToDate] = useState(todayYmd);
  const [khoaId, setKhoaId] = useState<number>(0);
  const [qt, setQt] = useState<CsltQt>(defaultQt);

  // Form Excel
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Trạng thái Preview & Commit
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [preview, setPreview] = useState<CsltSyncPreviewResponse | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [overwriteEmpty, setOverwriteEmpty] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setQt(defaultQt);
      setErrorMessage(null);
    }
  }, [open, defaultQt]);

  useEffect(() => {
    if (!open) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !committing && !loadingPreview) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, committing, loadingPreview, onClose]);

  if (!open) {
    return null;
  }

  function applyPreviewResult(res: CsltSyncPreviewResponse) {
    setPreview(res);
    setOverwriteEmpty(false);
    // Mặc định CHỈ tích chọn các dòng defaultSelected (HSBA mới `new`)
    const initial = new Set<string>();
    for (const row of res.rows) {
      if (row.canCommit && row.defaultSelected) {
        initial.add(row.recordKey);
      }
    }
    setSelectedKeys(initial);
  }

  async function handleFetchHisPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    if (!fromDate || !toDate) {
      setErrorMessage('Vui lòng chọn đầy đủ Từ ngày và Đến ngày.');
      return;
    }
    if (fromDate > toDate) {
      setErrorMessage('Từ ngày không được lớn hơn Đến ngày.');
      return;
    }

    setLoadingPreview(true);
    try {
      const res = await previewCsltFromHis({
        fromDate,
        toDate,
        khoaId,
        qt,
      });
      applyPreviewResult(res);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể kéo dữ liệu từ máy chủ HIS/C#.',
      );
    } finally {
      setLoadingPreview(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setSelectedFile(file);
    setErrorMessage(null);
  }

  async function handleExcelPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    if (!selectedFile) {
      setErrorMessage('Vui lòng chọn file Excel (.xlsx) cần nạp.');
      return;
    }

    setLoadingPreview(true);
    try {
      const res = await previewCsltFromExcel(selectedFile);
      applyPreviewResult(res);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể đọc và đối chiếu file Excel CSLT.',
      );
    } finally {
      setLoadingPreview(false);
    }
  }

  function toggleRow(recordKey: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(recordKey)) {
        next.delete(recordKey);
      } else {
        next.add(recordKey);
      }
      return next;
    });
  }

  function handleSelectOnlyNew() {
    if (!preview) return;
    const next = new Set<string>();
    for (const row of preview.rows) {
      if (row.canCommit && row.conflictMode === 'new') {
        next.add(row.recordKey);
      }
    }
    setSelectedKeys(next);
  }

  function handleSelectModified() {
    if (!preview) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const row of preview.rows) {
        if (row.canCommit && row.conflictMode === 'existing_pending_modified') {
          next.add(row.recordKey);
        }
      }
      return next;
    });
  }

  function handleClearSelection() {
    setSelectedKeys(new Set());
  }

  async function handleCommit() {
    if (!preview) return;
    setErrorMessage(null);
    const chosenCount = preview.rows.filter(
      (r) => r.canCommit && selectedKeys.has(r.recordKey),
    ).length;
    if (chosenCount === 0) {
      setErrorMessage('Vui lòng tích chọn ít nhất 1 HSBA để lưu vào danh sách.');
      return;
    }

    setCommitting(true);
    try {
      const result = await commitCsltSync({
        sourceType: preview.sourceType,
        sourceLabel: preview.sourceLabel,
        qt: preview.qt,
        overwriteEmpty,
        items: preview.rows.map((row) => ({
          recordKey: row.recordKey,
          khoaId: row.khoaId,
          selected: row.canCommit && selectedKeys.has(row.recordKey),
          caseFields: row.caseFields,
        })),
      });
      setPreview(null);
      setSelectedKeys(new Set());
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      onCommitted(result);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể lưu danh sách HSBA vào CSDL.',
      );
    } finally {
      setCommitting(false);
    }
  }

  const selectedCount = preview
    ? preview.rows.filter((r) => r.canCommit && selectedKeys.has(r.recordKey))
        .length
    : 0;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !committing && !loadingPreview) {
          onClose();
        }
      }}
    >
      <div
        className="modal-dialog cslt-wide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cslt-sync-modal-title"
        data-testid="cslt-sync-modal"
      >
        <div className="system-admin-header">
          <div>
            <h2 id="cslt-sync-modal-title" className="modal-title">
              📥 Lấy dữ liệu HSBA Lưu trú (HIS / Excel) — Tránh lấy lại
            </h2>
            <p className="system-admin-subtitle">
              Hệ thống đối chiếu theo Số bệnh án trên môi trường hiện tại và mặc
              định chỉ tích chọn các <strong>HSBA mới</strong> để không lấy trùng
              hồ sơ đã có.
            </p>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={committing || loadingPreview}
            data-testid="cslt-sync-close-btn"
          >
            ✕ Đóng
          </button>
        </div>

        <div className="reconcile-tablist" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'his'}
            className="reconcile-tab-btn"
            onClick={() => {
              setActiveTab('his');
              setErrorMessage(null);
            }}
            data-testid="cslt-sync-tab-his"
          >
            🏥 Kéo từ API HIS / C#
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'excel'}
            className="reconcile-tab-btn"
            onClick={() => {
              setActiveTab('excel');
              setErrorMessage(null);
            }}
            data-testid="cslt-sync-tab-excel"
          >
            📄 Import Excel (Mẫu Cổng BCA / Đối soát)
          </button>
        </div>

        <div className="system-admin-body">
          {errorMessage && (
            <div
              className="alert-banner alert-error"
              role="alert"
              data-testid="cslt-sync-error"
            >
              {errorMessage}
            </div>
          )}

          {activeTab === 'his' && (
            <form
              className="cslt-sync-source-form"
              onSubmit={(e) => {
                void handleFetchHisPreview(e);
              }}
              data-testid="cslt-his-form"
            >
              <div className="cslt-sync-form-grid">
                <div className="form-field">
                  <label htmlFor="cslt-his-from">Từ ngày</label>
                  <input
                    id="cslt-his-from"
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    disabled={loadingPreview}
                    data-testid="cslt-his-from-input"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="cslt-his-to">Đến ngày</label>
                  <input
                    id="cslt-his-to"
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    disabled={loadingPreview}
                    data-testid="cslt-his-to-input"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="cslt-his-khoa">Khoa / Phòng</label>
                  <select
                    id="cslt-his-khoa"
                    value={khoaId}
                    onChange={(e) => setKhoaId(Number(e.target.value))}
                    disabled={loadingPreview}
                    data-testid="cslt-his-khoa-select"
                  >
                    {departments.map((dept) => (
                      <option key={dept.khoaId} value={dept.khoaId}>
                        {dept.khoaId === 0
                          ? 'Tất cả khoa (Toàn viện)'
                          : `${dept.name} (ID: ${dept.khoaId})`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="cslt-his-qt">Nhóm Quốc tịch</label>
                  <select
                    id="cslt-his-qt"
                    value={qt}
                    onChange={(e) =>
                      setQt(Number(e.target.value) === 0 ? 0 : 291)
                    }
                    disabled={loadingPreview}
                    data-testid="cslt-his-qt-select"
                  >
                    <option value={291}>Công dân Việt Nam (qt=291)</option>
                    <option value={0}>Người nước ngoài (qt=0)</option>
                  </select>
                </div>
              </div>
              <div className="cslt-sync-form-actions">
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={loadingPreview}
                  data-testid="cslt-his-preview-btn"
                >
                  {loadingPreview
                    ? '⏳ Đang kéo & đối chiếu từ HIS...'
                    : '🔍 Lấy & Đối chiếu dữ liệu HIS'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'excel' && (
            <form
              className="cslt-sync-source-form"
              onSubmit={(e) => {
                void handleExcelPreview(e);
              }}
              data-testid="cslt-excel-form"
            >
              <p className="sys-panel-desc">
                Hỗ trợ tự động nhận diện cả <strong>2 biểu mẫu</strong>: Mẫu
                Cổng BCA (<code>tblt_vn_import.xlsx</code> 19 cột /{' '}
                <code>tblt_nn_import.xlsx</code> 12 cột) và Mẫu{' '}
                <strong>Excel Đối soát nội bộ</strong> (giữ nguyên{' '}
                <code>SO_BENH_AN</code> &amp; giờ gốc <code>HH:mm:ss</code>). Tối
                đa 5 MB / 2.000 dòng.
              </p>
              <div className="cslt-excel-upload-row">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx"
                  onChange={handleFileChange}
                  disabled={loadingPreview}
                  data-testid="cslt-excel-file-input"
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={loadingPreview || !selectedFile}
                  data-testid="cslt-excel-preview-btn"
                >
                  {loadingPreview
                    ? '⏳ Đang đọc & đối chiếu...'
                    : '🔍 Đọc & Xem trước Excel'}
                </button>
              </div>
            </form>
          )}

          {preview && (
            <div
              className="cslt-sync-preview-area"
              data-testid="cslt-sync-preview-area"
            >
              <div className="cslt-preview-summary-strip">
                <span className="preview-file-badge">
                  Nguồn: {preview.sourceLabel}
                </span>
                <span className="status-pill conflict-badge-new">
                  🆕 Mới: {preview.summary.newCount}
                </span>
                <span className="status-pill conflict-badge-overwrite">
                  🔄 Có cập nhật: {preview.summary.existingPendingModifiedCount}
                </span>
                <span className="status-pill conflict-badge-accepted-unchanged">
                  ⏭️ Đã lấy (không đổi):{' '}
                  {preview.summary.existingPendingUnchangedCount}
                </span>
                <span className="status-pill conflict-badge-accepted-modified">
                  🔒 Đã đẩy/đang gửi: {preview.summary.alreadySentCount}
                </span>
                <span className="status-pill cert-badge-invalid">
                  ⛔ Lỗi dữ liệu: {preview.summary.invalidCount}
                </span>
              </div>

              <div className="cslt-preview-controls">
                <div className="cslt-preview-quick-btns">
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={handleSelectOnlyNew}
                    data-testid="cslt-preview-select-new-btn"
                  >
                    Chỉ chọn HSBA mới ({preview.summary.newCount})
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={handleSelectModified}
                    disabled={preview.summary.existingPendingModifiedCount === 0}
                    data-testid="cslt-preview-select-modified-btn"
                  >
                    🔄 Chọn hồ sơ có cập nhật (
                    {preview.summary.existingPendingModifiedCount})
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={handleClearSelection}
                  >
                    Bỏ chọn hết
                  </button>
                </div>

                <label
                  className="checkbox-label cslt-overwrite-checkbox"
                  data-testid="cslt-overwrite-empty-label"
                >
                  <input
                    type="checkbox"
                    className="brand-checkbox"
                    checked={overwriteEmpty}
                    onChange={(e) => setOverwriteEmpty(e.target.checked)}
                    data-testid="cslt-overwrite-empty-checkbox"
                  />
                  <span>
                    Ghi đè toàn bộ theo nguồn (kể cả xóa trắng trường đã sửa tay)
                  </span>
                </label>
              </div>

              {preview.rows.length === 0 ? (
                <div className="empty-preview-box">
                  Không có dòng dữ liệu HSBA nào phù hợp với điều kiện vừa chọn.
                </div>
              ) : (
                <div className="table-wrapper cslt-preview-table-wrap">
                  <table
                    className="preview-table"
                    data-testid="cslt-sync-preview-table"
                  >
                    <thead>
                      <tr>
                        <th>Chọn</th>
                        <th>Số BA / Khóa</th>
                        <th>Họ tên &amp; Giấy tờ</th>
                        <th>Khoa / Phòng</th>
                        <th>Đến / Đi dự kiến</th>
                        <th>Đối chiếu CSDL</th>
                        <th>Kiểm tra dữ liệu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((row) => {
                        const checked =
                          row.canCommit && selectedKeys.has(row.recordKey);
                        return (
                          <tr
                            key={row.recordKey}
                            className={
                              row.status === 'invalid'
                                ? 'preview-row-invalid'
                                : checked
                                  ? ''
                                  : 'preview-row-unselected'
                            }
                            data-testid={`cslt-preview-row-${row.recordKey}`}
                          >
                            <td>
                              <label
                                className={`checkbox-label ${
                                  row.canCommit ? '' : 'checkbox-label-disabled'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  className="brand-checkbox"
                                  checked={checked}
                                  disabled={!row.canCommit}
                                  onChange={() => toggleRow(row.recordKey)}
                                  data-testid={`cslt-preview-check-${row.recordKey}`}
                                />
                              </label>
                            </td>
                            <td>
                              <code className="so-code">
                                {row.caseFields.soBenhAn || row.recordKey}
                              </code>
                              {row.existingManualEdited && (
                                <div className="cslt-mini-tag">
                                  ✏️ Đã sửa tay (bảo toàn khi gộp)
                                </div>
                              )}
                            </td>
                            <td>
                              <div>
                                <strong>{row.caseFields.hoTen || '—'}</strong>
                              </div>
                              <div className="cert-sub-meta">
                                {row.caseFields.gioiTinhDisplay || '—'} ·{' '}
                                {row.caseFields.ngaySinhDisplay || '—'} ·{' '}
                                <code>
                                  {row.qt === 0
                                    ? row.caseFields.soHoChieu || '—'
                                    : row.caseFields.soGiayTo || '—'}
                                </code>
                              </div>
                            </td>
                            <td>{row.tenKhoa || row.caseFields.soPhong || '—'}</td>
                            <td>
                              <div className="cert-sub-meta">
                                Đến: {row.caseFields.ngayDenCsltStr || '—'}
                              </div>
                              <div className="cert-sub-meta">
                                Đi:{' '}
                                {row.caseFields.ngayDiDuKienStr || (
                                  <span className="missing-so-text">
                                    (Trống)
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <CsltConflictBadge mode={row.conflictMode} />
                            </td>
                            <td>
                              <CsltStatusBadge status={row.status} />
                              {row.issues.length > 0 && (
                                <ul className="cslt-mini-issue-list">
                                  {row.issues.slice(0, 3).map((iss, idx) => (
                                    <li key={`${iss.code}-${idx}`}>
                                      {iss.message}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="confirm-dialog-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onClose}
                  disabled={committing}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    void handleCommit();
                  }}
                  disabled={committing || selectedCount === 0}
                  data-testid="cslt-sync-commit-btn"
                >
                  {committing
                    ? '⏳ Đang lưu vào CSDL...'
                    : `💾 Lưu ${selectedCount} HSBA vào Danh sách Lưu trú`}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
