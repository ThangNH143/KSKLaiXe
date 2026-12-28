import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  addCalendarDays,
  type CsltActionType,
  type CsltEnv,
} from '@gksk/shared';
import {
  ApiError,
  submitCsltCases,
  type CsltCaseRow,
  type SafeCsltSessionSummary,
  type SubmitCsltCasesResponse,
} from '../../api';

export interface CsltSubmitModalProps {
  readonly open: boolean;
  readonly action: CsltActionType;
  readonly cases: readonly CsltCaseRow[];
  readonly csltEnv: CsltEnv;
  readonly session: SafeCsltSessionSummary | null;
  readonly onClose: () => void;
  readonly onCompleted: () => void;
}

const ACTION_LABELS: Record<CsltActionType, { title: string; cta: string }> = {
  declare: {
    title: '🚀 Khai báo lưu trú / tạm trú lên Cổng BCA (2 bước)',
    cta: 'Khai báo',
  },
  checkout: {
    title: '🚪 Báo Trả sớm (TS) lên Cổng BCA (2 bước)',
    cta: 'Trả sớm (TS)',
  },
  extend: {
    title: '📅 Gia hạn thời gian lưu trú (GH) lên Cổng BCA (2 bước)',
    cta: 'Gia hạn (GH)',
  },
};

function computeDefaultExtendTime(cases: readonly CsltCaseRow[]): string {
  let latestDate = '';
  for (const c of cases) {
    const dep = (c.caseFields.ngayDiDuKienStr || '').slice(0, 10);
    if (dep && dep > latestDate) {
      latestDate = dep;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(latestDate)) {
    const nextDay = addCalendarDays(latestDate, 1);
    if (nextDay) {
      return `${nextDay} 23:59:59`;
    }
  }
  return '';
}

/**
 * Modal Đẩy cổng CSLT 2 bước an toàn:
 * - Bước 1 (`dryRun: true`): Pre-validate theo giờ Việt Nam `UTC+7` + chống trùng giấy tờ + báo lỗi chi tiết từng dòng.
 * - Bước 2 (`dryRun: false`): Xác nhận gửi thật lên cổng BCA:
 *   + Khi `csltEnv === 'production'`: hiển thị hộp cảnh báo ĐỎ & **bắt buộc tick checkbox xác nhận** (độc lập `APP_ENV`).
 *   + Khi `csltEnv === 'demo'`: hiển thị cảnh báo rõ môi trường demo chặn cứng dữ liệu bệnh nhân thật (chỉ nhận `TESTBA*`/`TEST*`).
 */
export function CsltSubmitModal({
  open,
  action,
  cases,
  csltEnv,
  session,
  onClose,
  onCompleted,
}: CsltSubmitModalProps) {
  const isProdCslt = csltEnv === 'production';
  const caseIds = useMemo(() => cases.map((c) => c.id), [cases]);
  const isForeignExtend =
    action === 'extend' && cases.length > 0 && cases.every((c) => c.qt === 0);

  const [extendToStr, setExtendToStr] = useState('');
  const [extendVnStayStr, setExtendVnStayStr] = useState('');

  const [runningDryRun, setRunningDryRun] = useState(false);
  const [dryRunResult, setDryRunResult] =
    useState<SubmitCsltCasesResponse | null>(null);
  const [confirmProduction, setConfirmProduction] = useState(false);

  const [submittingReal, setSubmittingReal] = useState(false);
  const [realResult, setRealResult] = useState<SubmitCsltCasesResponse | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runDryRun = useCallback(
    async (opts?: { thoiGianStr?: string; thoiHanTamTruVnStr?: string }) => {
      if (caseIds.length === 0) return;
      setRunningDryRun(true);
      setErrorMessage(null);
      setRealResult(null);
      setConfirmProduction(false);
      try {
        const res = await submitCsltCases({
          action,
          caseIds,
          dryRun: true,
          ...(action === 'extend'
            ? {
                extendOptions: {
                  thoiGianStr: (opts?.thoiGianStr ?? extendToStr).trim(),
                  ...((opts?.thoiHanTamTruVnStr ?? extendVnStayStr).trim()
                    ? {
                        thoiHanTamTruVnStr: (
                          opts?.thoiHanTamTruVnStr ?? extendVnStayStr
                        ).trim(),
                      }
                    : {}),
                },
              }
            : {}),
        });
        setDryRunResult(res);
      } catch (err) {
        setDryRunResult(null);
        setErrorMessage(
          err instanceof ApiError
            ? err.message
            : 'Không thể chạy kiểm tra trước khi gửi (Dry-run).',
        );
      } finally {
        setRunningDryRun(false);
      }
    },
    [action, caseIds, extendToStr, extendVnStayStr],
  );

  // Khi mở modal: khởi tạo giá trị mặc định & tự chạy Dry-run cho declare/checkout
  useEffect(() => {
    if (!open) {
      setDryRunResult(null);
      setRealResult(null);
      setConfirmProduction(false);
      setErrorMessage(null);
      return;
    }

    if (action === 'extend') {
      const defExtend = computeDefaultExtendTime(cases);
      const defVnStay =
        cases[0]?.qt === 0 ? cases[0].caseFields.thoiHanTamTruStr || '' : '';
      setExtendToStr(defExtend);
      setExtendVnStayStr(defVnStay);
      setDryRunResult(null);
      setRealResult(null);
      setConfirmProduction(false);
      setErrorMessage(null);
      if (defExtend) {
        void runDryRun({
          thoiGianStr: defExtend,
          thoiHanTamTruVnStr: defVnStay,
        });
      }
    } else {
      void runDryRun();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, action, caseIds.join(',')]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !submittingReal && !runningDryRun) {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, submittingReal, runningDryRun, onClose]);

  if (!open) {
    return null;
  }

  async function handleConfirmRealSubmit() {
    if (!dryRunResult) return;
    if (isProdCslt && !confirmProduction) {
      setErrorMessage(
        'Ở môi trường PRODUCTION, vui lòng tick xác nhận gửi dữ liệu thật lên Cổng Bộ Công An.',
      );
      return;
    }

    setSubmittingReal(true);
    setErrorMessage(null);
    try {
      const res = await submitCsltCases({
        action,
        caseIds,
        dryRun: false,
        confirmProduction: isProdCslt ? confirmProduction : undefined,
        ...(action === 'extend'
          ? {
              extendOptions: {
                thoiGianStr: extendToStr.trim(),
                ...(extendVnStayStr.trim()
                  ? { thoiHanTamTruVnStr: extendVnStayStr.trim() }
                  : {}),
              },
            }
          : {}),
      });
      setRealResult(res);
      onCompleted();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Gửi dữ liệu lên Cổng CSLT Bộ Công An thất bại.',
      );
    } finally {
      setSubmittingReal(false);
    }
  }

  const label = ACTION_LABELS[action];
  const hasSessionAuth = Boolean(session && session.hasCreateAuthority);
  const effectiveDemoBlocked =
    !isProdCslt && (dryRunResult?.summary.demoUnsafeCount ?? 0) > 0;
  const canExecuteRealSubmit =
    Boolean(dryRunResult) &&
    dryRunResult!.summary.validCount > 0 &&
    !effectiveDemoBlocked &&
    hasSessionAuth &&
    (!isProdCslt || confirmProduction) &&
    !runningDryRun &&
    !submittingReal;

  const displayResult = realResult ?? dryRunResult;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submittingReal && !runningDryRun) {
          onClose();
        }
      }}
    >
      <div
        className="modal-dialog cslt-wide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cslt-submit-modal-title"
        data-testid="cslt-submit-modal"
      >
        <div className="system-admin-header">
          <div>
            <h2 id="cslt-submit-modal-title" className="modal-title">
              {label.title}
            </h2>
            <p className="system-admin-subtitle">
              Môi trường CSLT:{' '}
              <strong data-testid="cslt-submit-env-label">
                {isProdCslt ? 'PRODUCTION (GỬI THẬT)' : 'DEMO (THỬ NGHIỆM)'}
              </strong>{' '}
              · Đã chọn <strong>{cases.length}</strong> HSBA
            </p>
          </div>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submittingReal || runningDryRun}
            data-testid="cslt-submit-close-btn"
          >
            ✕ Đóng
          </button>
        </div>

        <div className="system-admin-body">
          {/* Tùy chọn thời gian gia hạn cho GH */}
          {action === 'extend' && !realResult && (
            <div className="cslt-extend-options-box" data-testid="cslt-extend-options">
              <div className="user-form-grid">
                <div className="form-field">
                  <label htmlFor="cslt-extend-time">
                    Ngày giờ gia hạn đến (<code>YYYY-MM-DD HH:mm:ss</code>) *
                  </label>
                  <input
                    id="cslt-extend-time"
                    type="text"
                    value={extendToStr}
                    onChange={(e) => setExtendToStr(e.target.value)}
                    placeholder="2026-12-31 23:59:59"
                    disabled={runningDryRun || submittingReal}
                    data-testid="cslt-extend-time-input"
                  />
                </div>
                {isForeignExtend && (
                  <div className="form-field">
                    <label htmlFor="cslt-extend-vn-stay">
                      Thời hạn tạm trú tại VN (NNN — <code>thoiHanTamTruVnStr</code>)
                    </label>
                    <input
                      id="cslt-extend-vn-stay"
                      type="text"
                      value={extendVnStayStr}
                      onChange={(e) => setExtendVnStayStr(e.target.value)}
                      placeholder="2027-01-30 23:59:59"
                      disabled={runningDryRun || submittingReal}
                      data-testid="cslt-extend-vnstay-input"
                    />
                  </div>
                )}
                <div className="user-form-submit-col">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      void runDryRun();
                    }}
                    disabled={runningDryRun || submittingReal || !extendToStr.trim()}
                    data-testid="cslt-rerun-dryrun-btn"
                  >
                    {runningDryRun
                      ? '⏳ Đang kiểm tra...'
                      : '🔍 Bước 1: Kiểm tra trước (Dry-run)'}
                  </button>
                </div>
              </div>
              <p className="cslt-login-security-note">
                {isForeignExtend
                  ? 'Lưu ý NNN: thời hạn gia hạn phải lớn hơn ngày đi hiện tại; nếu hồ sơ cũ chưa có hạn tạm trú tại VN thì bắt buộc nhập thoiHanTamTruVnStr (>= hôm nay & >= hạn cũ).'
                  : 'Lưu ý khách VN: ngày gia hạn phải lớn hơn ngày đi hiện tại và tối đa 30 ngày dương lịch kể từ ngày đến CSLT.'}
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              className="alert-banner alert-error"
              role="alert"
              data-testid="cslt-submit-error"
            >
              {errorMessage}
            </div>
          )}

          {!hasSessionAuth && !realResult && (
            <div
              className="alert-banner alert-warning"
              role="alert"
              data-testid="cslt-submit-no-session-warning"
            >
              ⚠️{' '}
              {!session
                ? 'Bạn chưa đăng nhập tài khoản CSLT cá nhân. Bạn vẫn có thể xem kết quả Kiểm tra trước (Dry-run), nhưng cần Đăng nhập CSLT ở thanh kết nối phía trên để bấm Gửi thật.'
                : 'Tài khoản CSLT hiện tại thiếu quyền bắt buộc "kbtt:create-3th" — không thể thực hiện Bước 2 gửi thật.'}
            </div>
          )}

          {/* Cảnh báo môi trường theo CSLT_ENV */}
          {!realResult && isProdCslt && (
            <div
              className="prod-confirm-warning-box"
              data-testid="cslt-submit-prod-confirm-box"
            >
              <strong>
                🚨 CẢNH BÁO MÔI TRƯỜNG CSLT PRODUCTION (BỘ CÔNG AN)
              </strong>
              <p>
                Hệ thống đang cấu hình <code>CSLT_ENV=production</code>. Khi xác
                nhận Bước 2, dữ liệu sẽ được gửi trực tiếp lên Cổng Khai báo Lưu
                trú Bộ Công An (độc lập với chế độ kiểm thử của phân hệ GKSK).
              </p>
              <label className="checkbox-label prod-confirm-checkbox-label">
                <input
                  type="checkbox"
                  className="brand-checkbox"
                  checked={confirmProduction}
                  onChange={(e) => setConfirmProduction(e.target.checked)}
                  disabled={submittingReal}
                  data-testid="cslt-prod-confirm-checkbox"
                />
                <span>
                  Tôi đã kiểm tra kết quả Dry-run và xác nhận gửi dữ liệu thật
                  lên Cổng CSLT Bộ Công An (PRODUCTION).
                </span>
              </label>
            </div>
          )}

          {!realResult && !isProdCslt && (
            <div
              className="alert-banner alert-warning"
              data-testid="cslt-submit-demo-warning"
            >
              🛡️ <strong>Môi trường thử nghiệm [DEMO]:</strong> Máy chủ chặn
              cứng gửi thật dữ liệu bệnh nhân thật (chỉ chấp nhận dữ liệu giả có{' '}
              <code>SoBenhAn</code> bắt đầu <code>TESTBA</code> hoặc{' '}
              <code>HoTen</code> bắt đầu <code>TEST</code>).
              {effectiveDemoBlocked && (
                <div style={{ marginTop: '0.35rem', fontWeight: 700 }}>
                  ⛔ Phát hiện {dryRunResult?.summary.demoUnsafeCount} hồ sơ
                  không phải dữ liệu giả TEST — nút gửi thật đã bị khóa để bảo
                  vệ dữ liệu bệnh nhân.
                </div>
              )}
            </div>
          )}

          {runningDryRun && (
            <div className="info-callout" role="status">
              ⏳ Bước 1: Đang chạy kiểm tra trước khi gửi (Dry-run theo giờ Việt
              Nam UTC+7)...
            </div>
          )}

          {displayResult && (
            <div data-testid="cslt-submit-result-area">
              <div className="cslt-preview-summary-strip">
                <span className="preview-file-badge">
                  {realResult
                    ? '✅ KẾT QUẢ BƯỚC 2 — ĐÃ GỬI CỔNG'
                    : '🔍 KẾT QUẢ BƯỚC 1 — KIỂM TRA TRƯỚC (DRY-RUN)'}
                </span>
                <span className="status-pill conflict-badge-new">
                  Tổng chọn: {displayResult.summary.total}
                </span>
                <span className="status-pill cert-badge-accepted">
                  {realResult
                    ? `Đã gửi thành công: ${displayResult.summary.sentCount}`
                    : `Hợp lệ sẵn sàng gửi: ${displayResult.summary.validCount}`}
                </span>
                {displayResult.summary.invalidCount > 0 && (
                  <span className="status-pill cert-badge-invalid">
                    Lỗi dữ liệu / chặn: {displayResult.summary.invalidCount}
                  </span>
                )}
                {realResult && displayResult.summary.failedCount > 0 && (
                  <span className="status-pill cert-badge-invalid">
                    Thất bại: {displayResult.summary.failedCount}
                  </span>
                )}
                {realResult && displayResult.summary.skippedCount > 0 && (
                  <span className="status-pill cert-badge-error">
                    Bỏ qua / Tạm dừng: {displayResult.summary.skippedCount}
                  </span>
                )}
                {realResult && displayResult.summary.singleFallbacks > 0 && (
                  <span className="status-pill conflict-badge-overwrite">
                    Tách gửi lẻ (400): {displayResult.summary.singleFallbacks}
                  </span>
                )}
              </div>

              {realResult?.halted && (
                <div className="alert-banner alert-error" role="alert">
                  ⛔ Đợt gửi đã dừng ngay để tránh khai báo trùng do sự cố mạng
                  / máy chủ cổng (<code>{realResult.haltReason}</code>). Các hồ
                  sơ chưa gửi được giữ nguyên trạng thái trước đó.
                </div>
              )}

              <div className="table-wrapper cslt-preview-table-wrap">
                <table
                  className="preview-table"
                  data-testid="cslt-submit-items-table"
                >
                  <thead>
                    <tr>
                      <th>Số BA / Khóa</th>
                      <th>Họ tên</th>
                      <th>QT</th>
                      <th>Kết quả</th>
                      <th>Chi tiết / Lỗi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayResult.items.map((item) => (
                      <tr
                        key={item.caseId}
                        className={
                          item.outcome === 'invalid' || item.outcome === 'failed'
                            ? 'preview-row-invalid'
                            : ''
                        }
                        data-testid={`cslt-submit-row-${item.caseId}`}
                      >
                        <td>
                          <code className="so-code">
                            {item.soBenhAn || item.recordKey}
                          </code>
                        </td>
                        <td>{item.hoTen}</td>
                        <td>{item.qt === 0 ? 'NNN' : 'VN'}</td>
                        <td>
                          <span
                            className={`status-pill ${
                              item.outcome === 'sent' || item.outcome === 'ready'
                                ? 'cert-badge-accepted'
                                : item.outcome === 'skipped'
                                  ? 'cert-badge-error'
                                  : 'cert-badge-invalid'
                            }`}
                          >
                            {item.outcome === 'ready'
                              ? '✅ Hợp lệ'
                              : item.outcome === 'sent'
                                ? '✅ Đã gửi'
                                : item.outcome === 'skipped'
                                  ? '⏭️ Bỏ qua'
                                  : item.outcome === 'invalid'
                                    ? '⛔ Lỗi kiểm tra'
                                    : '⛔ Thất bại'}
                          </span>
                          {item.viaSingleFallback && (
                            <div className="cslt-mini-tag">
                              ↩️ Tách gửi lẻ sau lỗi 400
                            </div>
                          )}
                        </td>
                        <td>
                          <div>{item.message}</div>
                          {item.issues.length > 0 && (
                            <ul className="cslt-mini-issue-list">
                              {item.issues.map((iss, idx) => (
                                <li key={`${iss.code}-${idx}`}>
                                  <code>{iss.code}</code>: {iss.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="confirm-dialog-actions">
            {realResult ? (
              <button
                type="button"
                className="btn-primary"
                onClick={onClose}
                data-testid="cslt-submit-done-btn"
              >
                ✓ Hoàn tất &amp; Đóng
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={onClose}
                  disabled={submittingReal}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className={isProdCslt ? 'btn-danger' : 'btn-primary'}
                  onClick={() => {
                    void handleConfirmRealSubmit();
                  }}
                  disabled={!canExecuteRealSubmit}
                  data-testid="cslt-submit-confirm-real-btn"
                >
                  {submittingReal
                    ? '⏳ Bước 2: Đang gửi lên Cổng BCA...'
                    : `🚀 Bước 2: Xác nhận ${label.cta} ${dryRunResult?.summary.validCount ?? 0} HSBA`}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
