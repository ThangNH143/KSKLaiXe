import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CSRF_HEADER_NAME,
  CSRF_HEADER_VALUE,
  type CsltCaseRow,
  type CsltSessionStatusResponse,
} from '../api';
import { CsltCaseDrawer } from '../components/cslt/CsltCaseDrawer';
import { CsltConnectionBar } from '../components/cslt/CsltConnectionBar';
import { CsltSubmitModal } from '../components/cslt/CsltSubmitModal';
import { SystemAdminModal } from '../components/SystemAdminModal';
import { CsltPage } from './CsltPage';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeCaseRow(overrides: Partial<CsltCaseRow> = {}): CsltCaseRow {
  const qt = overrides.qt ?? 291;
  const status = overrides.status ?? 'unsent';
  const id = overrides.id ?? 1;
  const soBenhAn =
    overrides.soBenhAn !== undefined ? overrides.soBenhAn : `TESTBA26000${id}`;
  const hoTen = overrides.hoTen ?? `TEST NGUYEN VAN ${id}`;
  const soGiayTo =
    overrides.soGiayTo ?? (qt === 0 ? `TESTP8800${id}` : `07508500011${id}`);

  const baseFields = {
    qt,
    soBenhAn: soBenhAn ?? '',
    hoTen,
    gioiTinh: 'M',
    gioiTinhDisplay: 'M - Nam',
    ngayThangNamSinhStr: '1985-04-12',
    ngaySinhDisplay: '12/04/1985',
    loaiNgayThangNamSinh: 'D',
    ngaySinhDungDenRaw: 'D - Ngày',
    quocTich: qt === 0 ? 'USA' : 'VNM',
    quocTichDisplay: qt === 0 ? 'USA - United States' : 'VNM - Viet Nam',
    loaiGiayTo: qt === 0 ? null : 1,
    loaiGiayToDisplay: qt === 0 ? '' : '1 - Thẻ CCCD',
    tenGiayToKhac: '',
    soGiayTo: qt === 0 ? '' : soGiayTo,
    soHoChieu: qt === 0 ? soGiayTo : '',
    soDienThoai: '0900000111',
    noiCuTru: qt === 0 ? null : 1,
    noiCuTruDisplay: qt === 0 ? '' : '1 - Thường trú',
    maTT: qt === 0 ? '' : '713',
    tinhDisplay: qt === 0 ? '' : '713 - Đồng Nai',
    maPX: qt === 0 ? '' : '713926104',
    xaDisplay: '',
    diaChi: '123 Duong Mau TEST',
    ngayDenCsltStr: '2026-12-28 08:15:00',
    ngayDiDuKienStr: '2026-12-30 23:59:59',
    ngayTraPhongStr: '2026-12-30 23:59:59',
    thoiHanTamTruStr: qt === 0 ? '2027-01-30 23:59:59' : '',
    soPhong: 'Khoa Nội tổng hợp',
    lyDoCuTru: qt === 0 ? null : 18,
    lyDoCuTruDisplay: qt === 0 ? '' : '18 - Chữa bệnh',
    lyDoChiTiet: '',
    ghiChu: '',
    ...(overrides.caseFields ?? {}),
  };

  return {
    id,
    csltEnv: 'demo',
    recordKey: soBenhAn || `hash:${id}`,
    soBenhAn,
    qt,
    hoTen,
    soGiayTo,
    khoaId: 22,
    tenKhoa: 'Khoa Nội tổng hợp',
    ngayDenDate: '2026-12-28',
    ngayDiDate: '2026-12-30',
    caseFields: baseFields,
    caseFieldsJson: JSON.stringify(baseFields),
    dataSha256: `sha-${id}`,
    status,
    previousStatus: null,
    manualEdited: false,
    lastAction: null,
    lastExtendedTo: null,
    lastMessage: null,
    csltId: null,
    batchId: 1,
    batchLabel: 'HIS 2026-12-28',
    firstSentAt: status === 'sent' || status === 'extended' ? '2026-12-28T01:00:00.000Z' : null,
    updatedBy: 'nhanvien_khth',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
}

const DEMO_SESSION: CsltSessionStatusResponse = {
  csltEnv: 'demo',
  csltBaseUrlHost: '127.0.0.1:4010',
  hisConfigured: true,
  csltConfigured: true,
  authenticated: true,
  session: {
    csltUsername: 'demo_tich_hop',
    csltId: '1000227',
    maTTCuaCslt: '713',
    maPxCuaCslt: '713926104',
    authorities: ['kbtt:create-3th'],
    hasCreateAuthority: true,
    expiresAt: '2026-12-28T12:00:00.000Z',
  },
};

const PROD_SESSION: CsltSessionStatusResponse = {
  ...DEMO_SESSION,
  csltEnv: 'production',
  csltBaseUrlHost: 'api-tbltkbtt.bocongan.gov.vn',
};

describe('CSLT-S6 — Frontend Phân Hệ Lưu Trú (/cslt) & Cấu Hình Nóng HIS/CSLT', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. CsltConnectionBar: badge [DEMO]/[PRODUCTION] phụ thuộc độc lập vào CSLT_ENV (không còn banner đỏ trùng lặp); đăng nhập xóa trắng mật khẩu; nút Kiểm tra kết nối hoạt động cho mọi user', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const headers = new Headers(init?.headers);
        expect(headers.get(CSRF_HEADER_NAME)).toBe(CSRF_HEADER_VALUE);

        if (url === '/api/cslt/session/login') {
          return jsonResponse(DEMO_SESSION, 200);
        }
        if (url === '/api/cslt/check-connection') {
          return jsonResponse(
            {
              ok: true,
              checkedAt: '2026-12-28T01:00:00.000Z',
              csltEnv: 'demo',
              database: {
                ok: true,
                kind: 'in-memory',
                tables: [
                  'gksk_cslt_batches',
                  'gksk_cslt_cases',
                  'gksk_cslt_submissions',
                ],
                batchCount: 1,
                caseCount: 4,
                message: 'Kho dữ liệu sẵn sàng',
              },
              his: {
                ok: true,
                configured: true,
                reachable: true,
                httpStatus: 200,
                rowCount: 3,
                durationMs: 12,
                message: 'HIS OK',
              },
              csltPublic: {
                ok: true,
                csltEnv: 'demo',
                baseUrlHost: '127.0.0.1:4010',
                configured: true,
                httpStatus: 200,
                apiCode: '200',
                itemCount: 8,
                durationMs: 10,
                message: 'CSLT Public OK',
              },
              csltSession: {
                authenticated: true,
                hasCreateAuthority: true,
                expired: false,
                session: DEMO_SESSION.session,
                message: 'Phiên hợp lệ',
              },
            },
            200,
          );
        }
        return jsonResponse({ ok: true }, 200);
      });

    const onChanged = vi.fn();
    const { rerender } = render(
      <CsltConnectionBar
        sessionStatus={{ ...DEMO_SESSION, authenticated: false, session: null }}
        onSessionChanged={onChanged}
      />,
    );

    // Chế độ DEMO: badge [DEMO], không có banner đỏ trùng lặp trong CsltConnectionBar
    expect(screen.getByTestId('cslt-env-badge')).toHaveTextContent('[DEMO]');
    expect(screen.queryByTestId('cslt-prod-env-banner')).not.toBeInTheDocument();

    // Bấm nút Kiểm tra kết nối HIS & CSLT
    fireEvent.click(screen.getByTestId('cslt-check-connection-btn'));
    expect(
      await screen.findByTestId('cslt-conn-check-result'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('cslt-check-his-card')).toHaveTextContent('HIS OK');

    // Mở form đăng nhập CSLT, nhập mật khẩu và submit -> ô mật khẩu phải xóa trắng ngay
    fireEvent.click(screen.getByTestId('cslt-toggle-login-btn'));
    const userInput = screen.getByTestId('cslt-login-username-input');
    const passInput = screen.getByTestId(
      'cslt-login-password-input',
    ) as HTMLInputElement;
    fireEvent.change(userInput, { target: { value: 'demo_tich_hop' } });
    fireEvent.change(passInput, { target: { value: 'SecretPass#1' } });
    expect(passInput.value).toBe('SecretPass#1');

    fireEvent.click(screen.getByTestId('cslt-login-submit-btn'));
    expect(passInput.value).toBe('');
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(DEMO_SESSION));

    // Chuyển sang CSLT_ENV=production -> badge chuyển [PRODUCTION] và KHÔNG tạo banner đỏ trùng lặp thứ 2 trong CsltConnectionBar
    rerender(<CsltConnectionBar sessionStatus={PROD_SESSION} />);
    expect(screen.getByTestId('cslt-env-badge')).toHaveTextContent(
      '[PRODUCTION]',
    );
    expect(screen.queryByTestId('cslt-prod-env-banner')).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('2. CsltPage: 6 tab có bộ đếm, luật bật/tắt nút TS/GH (khóa GH khi trộn VN+NNN), nút Xóa chỉ hiện cho invalid|unsent|failed, modal Sync Preview mặc định chỉ chọn HSBA mới', async () => {
    const vnUnsent = makeCaseRow({ id: 1, qt: 291, status: 'unsent' });
    const vnSent = makeCaseRow({ id: 2, qt: 291, status: 'sent' });
    const nnExtended = makeCaseRow({ id: 3, qt: 0, status: 'extended' });
    const vnInvalid = makeCaseRow({ id: 4, qt: 291, status: 'invalid' });

    const capturedSyncCommits: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/cslt/session') {
        return jsonResponse(DEMO_SESSION, 200);
      }
      if (url.startsWith('/api/cslt/catalogs/departments')) {
        return jsonResponse(
          {
            type: 'departments',
            source: 'static',
            fromCache: false,
            items: [
              { khoaId: 0, name: 'Tất cả khoa (Toàn viện)' },
              { khoaId: 22, name: 'Khoa Nội tổng hợp' },
            ],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/batches')) {
        return jsonResponse({ csltEnv: 'demo', items: [] }, 200);
      }
      if (url.startsWith('/api/cslt/cases')) {
        return jsonResponse(
          {
            csltEnv: 'demo',
            items: [vnUnsent, vnSent, nnExtended, vnInvalid],
            total: 4,
            page: 1,
            pageSize: 20,
            counts: {
              all: 4,
              unsent: 1,
              sent: 1,
              attention: 1,
              checked_out: 0,
              extended: 1,
              invalid: 1,
              failed: 0,
              sending: 0,
            },
          },
          200,
        );
      }
      if (url === '/api/cslt/sync/his-preview') {
        return jsonResponse(
          {
            csltEnv: 'demo',
            sourceType: 'his',
            sourceLabel: 'HIS 2026-12-28',
            qt: 291,
            ignoredColumns: [],
            skippedSampleRows: [],
            summary: {
              totalRows: 2,
              validCount: 2,
              invalidCount: 0,
              newCount: 1,
              existingPendingUnchangedCount: 0,
              existingPendingModifiedCount: 1,
              alreadySentCount: 0,
              defaultSelectedCount: 1,
            },
            rows: [
              {
                rowNumber: 1,
                recordKey: 'TESTBA_NEW',
                qt: 291,
                khoaId: 22,
                tenKhoa: 'Khoa Nội tổng hợp',
                caseFields: makeCaseRow({ id: 10, soBenhAn: 'TESTBA_NEW' }).caseFields,
                dataSha256: 'sha-new',
                status: 'unsent',
                conflictMode: 'new',
                canCommit: true,
                defaultSelected: true,
                existingCaseId: null,
                existingStatus: null,
                existingManualEdited: false,
                issues: [],
              },
              {
                rowNumber: 2,
                recordKey: 'TESTBA_MOD',
                qt: 291,
                khoaId: 22,
                tenKhoa: 'Khoa Nội tổng hợp',
                caseFields: makeCaseRow({ id: 11, soBenhAn: 'TESTBA_MOD' }).caseFields,
                dataSha256: 'sha-mod',
                status: 'unsent',
                conflictMode: 'existing_pending_modified',
                canCommit: true,
                defaultSelected: false,
                existingCaseId: 1,
                existingStatus: 'unsent',
                existingManualEdited: true,
                issues: [],
              },
            ],
          },
          200,
        );
      }
      if (url === '/api/cslt/sync/commit') {
        capturedSyncCommits.push(
          JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        );
        return jsonResponse(
          {
            batch: {
              id: 5,
              csltEnv: 'demo',
              sourceType: 'his',
              sourceLabel: 'HIS 2026-12-28',
              qt: 291,
              fetchedCount: 2,
              insertedCount: 1,
              updatedCount: 1,
              skippedCount: 0,
              createdBy: 'nhanvien',
              createdAt: '2026-12-28T01:00:00.000Z',
            },
            totalCommitted: 2,
            insertedCount: 1,
            updatedCount: 1,
            skippedCount: 0,
            validCount: 2,
            invalidCount: 0,
            rows: [],
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(<CsltPage />);

    // 6 tab trạng thái với bộ đếm chính xác
    await screen.findByTestId('cslt-cases-table');
    expect(screen.getByTestId('cslt-tab-count-all')).toHaveTextContent('4');
    expect(screen.getByTestId('cslt-tab-count-unsent')).toHaveTextContent('1');
    expect(screen.getByTestId('cslt-tab-count-sent')).toHaveTextContent('1');
    expect(screen.getByTestId('cslt-tab-count-attention')).toHaveTextContent('1');
    expect(screen.getByTestId('cslt-tab-count-checked_out')).toHaveTextContent('0');
    expect(screen.getByTestId('cslt-tab-count-extended')).toHaveTextContent('1');

    // Nút Xóa CHỈ hiện cho invalid|unsent|failed (id 1 và 4), KHÔNG hiện cho sent/extended (id 2 và 3)
    expect(screen.getByTestId('cslt-delete-btn-1')).toBeInTheDocument();
    expect(screen.getByTestId('cslt-delete-btn-4')).toBeInTheDocument();
    expect(screen.queryByTestId('cslt-delete-btn-2')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-delete-btn-3')).not.toBeInTheDocument();

    const tsBtn = screen.getByTestId('cslt-action-checkout-btn');
    const ghBtn = screen.getByTestId('cslt-action-extend-btn');
    expect(tsBtn).toBeDisabled();
    expect(ghBtn).toBeDisabled();

    // Chọn dòng unsent (id 1) -> TS & GH vẫn khóa
    fireEvent.click(screen.getByTestId('cslt-row-check-1'));
    expect(tsBtn).toBeDisabled();
    expect(ghBtn).toBeDisabled();

    // Bỏ chọn id 1, chọn id 2 (VN, sent) -> cả TS & GH đều bật
    fireEvent.click(screen.getByTestId('cslt-row-check-1'));
    fireEvent.click(screen.getByTestId('cslt-row-check-2'));
    expect(tsBtn).toBeEnabled();
    expect(ghBtn).toBeEnabled();

    // Chọn thêm id 3 (NNN, extended) -> trộn VN + NNN => TS vẫn bật, GH bị KHÓA kèm cảnh báo
    fireEvent.click(screen.getByTestId('cslt-row-check-3'));
    expect(tsBtn).toBeEnabled();
    expect(ghBtn).toBeDisabled();
    expect(screen.getByTestId('cslt-mixed-qt-gh-hint')).toBeInTheDocument();

    // Mở modal Sync HIS -> mặc định chọn khoa 0 (Toàn viện), Preview mặc định chỉ chọn HSBA mới
    fireEvent.click(screen.getByTestId('cslt-open-sync-btn'));
    expect(screen.getByTestId('cslt-sync-modal')).toBeInTheDocument();
    expect(
      (screen.getByTestId('cslt-his-khoa-select') as HTMLSelectElement).value,
    ).toBe('0');

    fireEvent.click(screen.getByTestId('cslt-his-preview-btn'));
    await screen.findByTestId('cslt-sync-preview-table');

    const newCheck = screen.getByTestId(
      'cslt-preview-check-TESTBA_NEW',
    ) as HTMLInputElement;
    const modCheck = screen.getByTestId(
      'cslt-preview-check-TESTBA_MOD',
    ) as HTMLInputElement;
    expect(newCheck.checked).toBe(true);
    expect(modCheck.checked).toBe(false);

    // Bấm chọn nhanh hồ sơ có cập nhật + bật checkbox overwriteEmpty rồi Commit
    fireEvent.click(screen.getByTestId('cslt-preview-select-modified-btn'));
    expect(modCheck.checked).toBe(true);
    fireEvent.click(screen.getByTestId('cslt-overwrite-empty-checkbox'));
    fireEvent.click(screen.getByTestId('cslt-sync-commit-btn'));

    await waitFor(() => expect(capturedSyncCommits.length).toBeGreaterThan(0));
    expect(capturedSyncCommits[0]?.overwriteEmpty).toBe(true);
  });

  it('3. CsltCaseDrawer: sửa nhanh & manual_confirm (note >= 5 ký tự) cho unsent; khóa sửa cho sent; tab Payload cô lập SoBenhAn', async () => {
    const unsentRow = makeCaseRow({ id: 10, status: 'unsent' });
    const sentRow = makeCaseRow({ id: 20, status: 'sent' });

    let patchCalled = false;
    let manualConfirmCalled = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/cslt/catalogs/')) {
        return jsonResponse(
          { type: 'tinh-tp', source: 'offline', fromCache: false, items: [] },
          200,
        );
      }
      if (url === '/api/cslt/cases/10' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          {
            case: unsentRow,
            issues: [],
            declareIssues: [],
            payloadPreview: {
              hoTen: unsentRow.hoTen,
              gioiTinh: 'M',
              ngayThangNamSinhStr: '1985-04-12',
              ngayDenCsltStr: '2026-12-28 08:15:00',
              ngayDiDuKienStr: '2026-12-30 23:59:59',
              soPhong: 'Khoa Nội tổng hợp',
              lyDoCuTru: 18,
              loaiGiayTo: 1,
              soGiayTo: '0750850001110',
            },
            submissions: [],
          },
          200,
        );
      }
      if (url === '/api/cslt/cases/10' && init?.method === 'PATCH') {
        patchCalled = true;
        return jsonResponse({ case: unsentRow, issues: [] }, 200);
      }
      if (url === '/api/cslt/cases/10/manual-confirm' && init?.method === 'POST') {
        manualConfirmCalled = true;
        return jsonResponse(
          {
            ok: true,
            case: { ...unsentRow, status: 'sent' },
            submission: {
              id: 1,
              caseId: 10,
              csltEnv: 'demo',
              action: 'manual_confirm',
              operation: 'manual-sync',
              httpStatus: null,
              apiCode: 'MANUAL_CONFIRM',
              resultStatus: 'sent',
              csltId: null,
              csltUsername: null,
              actorUsername: 'nhanvien',
              extendedTo: null,
              responseMessage: 'Đã nộp Excel trên cổng BCA',
              createdAt: '2026-12-28T02:00:00.000Z',
            },
          },
          200,
        );
      }
      if (url === '/api/cslt/cases/20') {
        return jsonResponse(
          {
            case: sentRow,
            issues: [],
            declareIssues: [],
            payloadPreview: { hoTen: sentRow.hoTen },
            submissions: [],
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    const onUpdated = vi.fn();
    const { rerender } = render(
      <CsltCaseDrawer
        caseId={10}
        onClose={vi.fn()}
        onCaseUpdated={onUpdated}
      />,
    );

    // Mở cho unsent -> cho phép sửa nhanh & có nút Lưu thay đổi
    await screen.findByTestId('cslt-drawer-edit-form');
    expect(screen.getByTestId('cslt-drawer-save-btn')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('cslt-edit-sophong'), {
      target: { value: 'Khoa Cấp cứu' },
    });
    fireEvent.click(screen.getByTestId('cslt-drawer-save-btn'));
    await waitFor(() => expect(patchCalled).toBe(true));

    // Nút manual_confirm khóa khi lý do < 5 ký tự, bật khi >= 5 ký tự
    const confirmBtn = screen.getByTestId('cslt-manual-confirm-btn');
    const noteInput = screen.getByTestId('cslt-manual-confirm-note-input');
    expect(confirmBtn).toBeDisabled();
    fireEvent.change(noteInput, { target: { value: '1234' } });
    expect(confirmBtn).toBeDisabled();
    fireEvent.change(noteInput, {
      target: { value: 'Đã nộp Excel trên cổng BCA' },
    });
    expect(confirmBtn).toBeEnabled();
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(manualConfirmCalled).toBe(true));

    // Chuyển sang tab Payload JSON -> xác nhận cô lập SoBenhAn
    fireEvent.click(screen.getByTestId('cslt-drawer-tab-payload'));
    const pre = await screen.findByTestId('cslt-payload-json-pre');
    expect(pre.textContent).not.toContain('SoBenhAn');
    expect(pre.textContent).not.toContain('soBenhAn');
    expect(pre.textContent).not.toContain('PortalStatus');

    // Mở cho sent -> khóa sửa & ẩn nút Lưu + ẩn form manual_confirm
    rerender(<CsltCaseDrawer caseId={20} onClose={vi.fn()} />);
    await screen.findByTestId('cslt-drawer-locked-notice');
    expect(screen.queryByTestId('cslt-drawer-save-btn')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('cslt-manual-confirm-form'),
    ).not.toBeInTheDocument();
  });

  it('4. CsltSubmitModal: quy trình 2 bước dryRun -> gửi thật; checkbox xác nhận bắt buộc theo CSLT_ENV=production & cảnh báo rõ ở demo', async () => {
    const sampleCase = makeCaseRow({ id: 5, status: 'unsent' });
    const capturedRealSubmits: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/cslt/submit') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          dryRun: boolean;
          confirmProduction?: boolean;
        };
        if (!body.dryRun) {
          capturedRealSubmits.push(body as Record<string, unknown>);
        }
        return jsonResponse(
          {
            dryRun: body.dryRun,
            csltEnv: 'production',
            action: 'declare',
            requiresProductionConfirm: true,
            canSubmit: true,
            halted: false,
            csltUsername: 'demo_tich_hop',
            csltId: '1000227',
            summary: {
              total: 1,
              validCount: 1,
              invalidCount: 0,
              sentCount: body.dryRun ? 0 : 1,
              failedCount: 0,
              skippedCount: 0,
              demoUnsafeCount: 0,
              vnCount: 1,
              foreignCount: 0,
              batchesAttempted: body.dryRun ? 0 : 1,
              singleFallbacks: 0,
            },
            items: [
              {
                caseId: 5,
                recordKey: 'TESTBA260005',
                soBenhAn: 'TESTBA260005',
                qt: 291,
                hoTen: sampleCase.hoTen,
                previousStatus: 'unsent',
                status: body.dryRun ? 'unsent' : 'sent',
                valid: true,
                demoSafe: true,
                issues: [],
                outcome: body.dryRun ? 'ready' : 'sent',
                httpStatus: body.dryRun ? null : 200,
                apiCode: body.dryRun ? null : '200',
                message: body.dryRun ? 'Hợp lệ' : 'Khai báo thành công',
                viaSingleFallback: false,
                payloadPreview: { hoTen: sampleCase.hoTen },
              },
            ],
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    const onCompleted = vi.fn();
    const { rerender } = render(
      <CsltSubmitModal
        open={true}
        action="declare"
        cases={[sampleCase]}
        csltEnv="demo"
        session={DEMO_SESSION.session}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    // Ở DEMO: hiện cảnh báo demo, không có checkbox production
    await screen.findByTestId('cslt-submit-result-area');
    expect(screen.getByTestId('cslt-submit-demo-warning')).toBeInTheDocument();
    expect(
      screen.queryByTestId('cslt-prod-confirm-checkbox'),
    ).not.toBeInTheDocument();

    // Ở PRODUCTION: bắt buộc tick checkbox xác nhận trước khi nút Bước 2 bật
    rerender(
      <CsltSubmitModal
        open={true}
        action="declare"
        cases={[sampleCase]}
        csltEnv="production"
        session={PROD_SESSION.session}
        onClose={vi.fn()}
        onCompleted={onCompleted}
      />,
    );

    const prodCheckbox = await screen.findByTestId('cslt-prod-confirm-checkbox');
    const confirmRealBtn = screen.getByTestId('cslt-submit-confirm-real-btn');
    expect(confirmRealBtn).toBeDisabled();

    fireEvent.click(prodCheckbox);
    expect(confirmRealBtn).toBeEnabled();

    fireEvent.click(confirmRealBtn);
    await waitFor(() => expect(capturedRealSubmits.length).toBeGreaterThan(0));
    expect(capturedRealSubmits[0]?.dryRun).toBe(false);
    expect(capturedRealSubmits[0]?.confirmProduction).toBe(true);
    expect(onCompleted).toHaveBeenCalledTimes(1);
  });

  it('5. SystemAdminModal: khung Cấu hình nóng HIS & CSLT hiện khi có quyền system.config_cslt và ẨN hoàn toàn với user thiếu quyền', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/system/gksk-config') {
        return jsonResponse(
          {
            config: {
              baseUrl: 'http://127.0.0.1:4010',
              baseUrlHost: '127.0.0.1:4010',
              username: '75001',
              facilityId: '75001',
              facilityName: 'CSYT Mau',
              senderId: '75001',
              hasPassword: true,
              passwordLength: 4,
            },
          },
          200,
        );
      }
      if (url === '/api/system/cslt-config') {
        return jsonResponse(
          {
            config: {
              hisApiServerUrl: 'http://127.0.0.1:4010',
              hisTimeoutMs: 60000,
              hasHisApiKey: true,
              hisConfigured: true,
              csltEnv: 'demo',
              csltBaseUrl: 'http://127.0.0.1:4010',
              csltBaseUrlHost: '127.0.0.1:4010',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 50,
              activeCsltSessionCount: 0,
            },
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    const { rerender } = render(
      <SystemAdminModal
        open={true}
        onClose={vi.fn()}
        config={null}
        currentUser={{ username: 'admin_cslt' }}
        permissions={['system.config_cslt']}
        isSuperAdmin={false}
      />,
    );
    expect(await screen.findByTestId('cslt-config-form')).toBeInTheDocument();
    expect(screen.queryByTestId('csyt-config-form')).not.toBeInTheDocument();

    rerender(
      <SystemAdminModal
        open={true}
        onClose={vi.fn()}
        config={null}
        currentUser={{ username: 'bs_noikhoa' }}
        permissions={['cslt.view', 'cslt.sync']}
        isSuperAdmin={false}
      />,
    );
    expect(screen.queryByTestId('cslt-config-form')).not.toBeInTheDocument();
  });

  it('5b. SystemAdminModal: đổi CSLT_ENV từ demo sang production tự đổi CSLT_BASE_URL mặc định tương ứng', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/system/gksk-config') {
        return jsonResponse(
          {
            config: {
              baseUrl: 'http://127.0.0.1:4010',
              baseUrlHost: '127.0.0.1:4010',
              username: '75001',
              facilityId: '75001',
              facilityName: 'CSYT Mau',
              senderId: '75001',
              hasPassword: true,
              passwordLength: 4,
            },
          },
          200,
        );
      }
      if (url === '/api/system/cslt-config') {
        return jsonResponse(
          {
            config: {
              hisApiServerUrl: 'http://127.0.0.1:4010',
              hisTimeoutMs: 60000,
              hasHisApiKey: true,
              hisConfigured: true,
              csltEnv: 'demo',
              csltBaseUrl: 'https://api-kbtt.ai-vlab.com',
              csltBaseUrlHost: 'api-kbtt.ai-vlab.com',
              hasBasicAuthToken: true,
              hasBasicAuthRefresh: true,
              csltConfigured: true,
              csltTimeoutMs: 30000,
              csltBatchSize: 50,
              activeCsltSessionCount: 0,
            },
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <SystemAdminModal
        open={true}
        onClose={vi.fn()}
        config={null}
        currentUser={{ username: 'admin' }}
        permissions={['system.check_connection', 'system.config_gksk', 'system.config_cslt']}
        isSuperAdmin={true}
      />,
    );

    const envSelect = (await screen.findByTestId(
      'cslt-cfg-env-select',
    )) as HTMLSelectElement;
    const urlInput = screen.getByTestId(
      'cslt-cfg-base-url-input',
    ) as HTMLInputElement;

    expect(envSelect.value).toBe('demo');
    await waitFor(() => {
      expect(urlInput.value).toBe('https://api-kbtt.ai-vlab.com');
    });

    fireEvent.change(envSelect, { target: { value: 'production' } });
    expect(urlInput.value).toBe('https://api-tbltkbtt.bocongan.gov.vn');

    fireEvent.change(envSelect, { target: { value: 'demo' } });
    expect(urlInput.value).toBe('https://api-kbtt.ai-vlab.com');
  });

  it('6. CsltPage: nút Đặt lại làm mới cả danh sách đợt lấy & HSBA khi bộ lọc đang ở mặc định; Xuất Excel Đối soát mở hộp chọn VN/NNN khi qt=all để không bỏ sót NNN', async () => {
    const vnSent = makeCaseRow({ id: 1, qt: 291, status: 'sent' });
    const nnUnsent = makeCaseRow({ id: 2, qt: 0, status: 'unsent' });

    let batchesCallCount = 0;
    let casesCallCount = 0;
    const exportedReconcileUrls: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/cslt/session') {
        return jsonResponse(DEMO_SESSION, 200);
      }
      if (url.startsWith('/api/cslt/catalogs/departments')) {
        return jsonResponse(
          {
            type: 'departments',
            source: 'static',
            fromCache: false,
            items: [{ khoaId: 0, name: 'Tất cả khoa (Toàn viện)' }],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/batches')) {
        batchesCallCount += 1;
        return jsonResponse(
          {
            csltEnv: 'demo',
            items:
              batchesCallCount === 1
                ? []
                : [
                    {
                      id: 1,
                      csltEnv: 'demo',
                      sourceType: 'his',
                      sourceLabel: 'HIS Batch 1',
                      qt: 291,
                      fetchedCount: 1,
                      insertedCount: 1,
                      updatedCount: 0,
                      skippedCount: 0,
                      createdBy: 'staff',
                      createdAt: '2026-12-28T01:00:00.000Z',
                    },
                    {
                      id: 2,
                      csltEnv: 'demo',
                      sourceType: 'his',
                      sourceLabel: 'HIS Batch 2',
                      qt: 0,
                      fetchedCount: 1,
                      insertedCount: 1,
                      updatedCount: 0,
                      skippedCount: 0,
                      createdBy: 'staff',
                      createdAt: '2026-12-28T01:05:00.000Z',
                    },
                  ],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/cases')) {
        casesCallCount += 1;
        return jsonResponse(
          {
            csltEnv: 'demo',
            items: [vnSent, nnUnsent],
            total: 2,
            page: 1,
            pageSize: 20,
            counts: {
              all: 2,
              unsent: 1,
              sent: 1,
              attention: 0,
              checked_out: 0,
              extended: 0,
              invalid: 0,
              failed: 0,
              sending: 0,
            },
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/export/reconcile-excel')) {
        exportedReconcileUrls.push(url);
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            'Content-Type':
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition':
              'attachment; filename="CSLT_doi_soat_NNN_20261228.xlsx"',
          },
        });
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(<CsltPage />);
    await screen.findByTestId('cslt-cases-table');
    expect(screen.getByTestId('cslt-filter-batch')).toHaveTextContent(
      'Tất cả đợt lấy (0)',
    );
    const initialCasesCalls = casesCallCount;

    // Bấm Đặt lại dù bộ lọc đang ở mặc định -> phải gọi lại batches & cases
    fireEvent.click(screen.getByTestId('cslt-filter-reset-btn'));
    await waitFor(() => {
      expect(batchesCallCount).toBe(2);
      expect(casesCallCount).toBeGreaterThan(initialCasesCalls);
    });
    await waitFor(() =>
      expect(screen.getByTestId('cslt-filter-batch')).toHaveTextContent(
        'Tất cả đợt lấy (2)',
      ),
    );

    // Đang ở qt=all, chưa chọn dòng -> bấm Xuất Excel Đối soát phải mở modal chọn VN / NNN (tránh âm thầm bỏ sót NNN)
    fireEvent.click(screen.getByTestId('cslt-export-reconcile-btn'));
    expect(await screen.findByTestId('cslt-bca-qt-modal')).toBeInTheDocument();
    expect(screen.getByTestId('cslt-export-reconcile-vn-btn')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('cslt-export-reconcile-nn-btn'));

    await waitFor(() => expect(exportedReconcileUrls.length).toBe(1));
    expect(exportedReconcileUrls[0]).toContain('qt=0');
  });

  it('7. RBAC-S3: user chỉ có cslt.view ẩn toàn bộ nút Sync/Đặt ngày đi/Khai báo/TS/GH/Xuất/Xóa và Drawer chỉ đọc (ẩn manual_confirm)', async () => {
    const unsentRow = makeCaseRow({ id: 1, qt: 291, status: 'unsent' });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/cslt/session') {
        return jsonResponse(DEMO_SESSION, 200);
      }
      if (url.startsWith('/api/cslt/catalogs/departments')) {
        return jsonResponse(
          {
            type: 'departments',
            source: 'static',
            fromCache: false,
            items: [{ khoaId: 0, name: 'Tất cả khoa' }],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/catalogs/')) {
        return jsonResponse(
          { type: 'tinh-tp', source: 'offline', fromCache: false, items: [] },
          200,
        );
      }
      if (url.startsWith('/api/cslt/batches')) {
        return jsonResponse({ csltEnv: 'demo', items: [] }, 200);
      }
      if (url === '/api/cslt/cases/1') {
        return jsonResponse(
          {
            case: unsentRow,
            issues: [],
            declareIssues: [],
            payloadPreview: { hoTen: unsentRow.hoTen },
            submissions: [],
          },
          200,
        );
      }
      if (url.startsWith('/api/cslt/cases')) {
        return jsonResponse(
          {
            csltEnv: 'demo',
            items: [unsentRow],
            total: 1,
            page: 1,
            pageSize: 20,
            counts: {
              all: 1,
              unsent: 1,
              sent: 0,
              attention: 0,
              checked_out: 0,
              extended: 0,
              invalid: 0,
              failed: 0,
              sending: 0,
            },
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(<CsltPage permissions={['cslt.view']} />);
    await screen.findByTestId('cslt-cases-table');

    expect(screen.queryByTestId('cslt-open-sync-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-export-bca-btn')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('cslt-export-reconcile-btn'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-bulk-toolbar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-delete-btn-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('cslt-detail-btn-1')).toHaveTextContent(
      '👁️ Chi tiết',
    );

    fireEvent.click(screen.getByTestId('cslt-detail-btn-1'));
    await screen.findByTestId('cslt-drawer-readonly-perm-notice');
    expect(screen.queryByTestId('cslt-drawer-save-btn')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('cslt-manual-confirm-form'),
    ).not.toBeInTheDocument();
  });
});
