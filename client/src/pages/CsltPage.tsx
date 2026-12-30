import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import {
  ALL_PERMISSIONS,
  DEPARTMENT_LIST,
  hasPermission,
  type CsltActionType,
  type CsltCaseStatus,
  type CsltDepartmentItem,
  type CsltQt,
  type CsltTab,
  type PermissionCode,
} from '@gksk/shared';
import {
  ApiError,
  bulkSetCsltExpectedDeparture,
  deleteCsltCase,
  downloadCsltBcaExcel,
  downloadCsltReconcileExcel,
  fetchCsltDepartments,
  fetchCsltSession,
  listCsltBatches,
  listCsltCases,
  type CsltBatchItem,
  type CsltCaseCounts,
  type CsltCaseListQueryParams,
  type CsltCaseRow,
  type CsltCommitSyncResponse,
  type CsltSessionStatusResponse,
  type PublicConfig,
} from '../api';
import {
  buildCsltBanner,
  useModuleEnvBanner,
} from '../components/envBannerModel';
import { CsltCaseDrawer } from '../components/cslt/CsltCaseDrawer';
import { CsltConnectionBar } from '../components/cslt/CsltConnectionBar';
import { CsltStatusBadge } from '../components/cslt/CsltStatusBadge';
import {
  isCsltCheckoutEligibleStatus,
  isCsltEditableStatus,
} from '../components/cslt/csltUiHelpers';
import { CsltSubmitModal } from '../components/cslt/CsltSubmitModal';
import { CsltSyncModal } from '../components/cslt/CsltSyncModal';

const EMPTY_COUNTS: CsltCaseCounts = {
  all: 0,
  unsent: 0,
  sent: 0,
  attention: 0,
  checked_out: 0,
  extended: 0,
  invalid: 0,
  failed: 0,
  sending: 0,
};

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  if (
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

const TABS: ReadonlyArray<{
  key: CsltTab;
  label: string;
  countKey: keyof CsltCaseCounts;
}> = [
  { key: 'all', label: 'Tất cả', countKey: 'all' },
  { key: 'unsent', label: 'Chưa đẩy', countKey: 'unsent' },
  { key: 'sent', label: 'Đã khai báo', countKey: 'sent' },
  { key: 'attention', label: 'Cần xử lý', countKey: 'attention' },
  { key: 'checked_out', label: 'Đã trả sớm', countKey: 'checked_out' },
  { key: 'extended', label: 'Đã gia hạn', countKey: 'extended' },
];

export interface CsltPageProps {
  readonly permissions?: readonly PermissionCode[];
  readonly config?: PublicConfig | null;
  readonly csltConfigVersion?: number;
}

/**
 * Trang chính Phân hệ 2 — Khai báo Lưu trú & Tạm trú CSLT Bộ Công An (`/cslt`).
 * Nhất quán phong cách GKSKLaiXe, không dùng `alert()`/`confirm()`.
 */
export function CsltPage({
  permissions = ALL_PERMISSIONS,
  config = null,
  csltConfigVersion = 0,
}: CsltPageProps) {
  const canSync = hasPermission(permissions, 'cslt.sync');
  const canEdit = hasPermission(permissions, 'cslt.edit');
  const canSubmit = hasPermission(permissions, 'cslt.submit');
  const canManualConfirm = hasPermission(permissions, 'cslt.manual_confirm');
  const canExport = hasPermission(permissions, 'cslt.export');
  const canDelete = hasPermission(permissions, 'cslt.delete');
  const qtSelectId = useId();
  const khoaSelectId = useId();
  const batchSelectId = useId();
  const fromDateId = useId();
  const toDateId = useId();
  const searchInputId = useId();

  // Session & Catalogs
  const [sessionStatus, setSessionStatus] =
    useState<CsltSessionStatusResponse | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [departments, setDepartments] = useState<readonly CsltDepartmentItem[]>(
    DEPARTMENT_LIST,
  );
  const [batches, setBatches] = useState<CsltBatchItem[]>([]);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState<CsltTab>('all');
  const [attentionSubStatus, setAttentionSubStatus] = useState<
    'invalid' | 'failed' | undefined
  >(undefined);
  const [qtFilter, setQtFilter] = useState<'all' | '291' | '0'>('all');
  const [khoaFilter, setKhoaFilter] = useState<number>(0);
  const [batchFilter, setBatchFilter] = useState<number | undefined>(undefined);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Data
  const [items, setItems] = useState<CsltCaseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<CsltCaseCounts>(EMPTY_COUNTS);
  const [loadingList, setLoadingList] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());

  // Modals & Drawer
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [drawerCaseId, setDrawerCaseId] = useState<number | null>(null);
  const [submitAction, setSubmitAction] = useState<CsltActionType | null>(null);

  // Bulk Expected Departure Modal
  const [bulkDepOpen, setBulkDepOpen] = useState(false);
  const [bulkDepMode, setBulkDepMode] = useState<'add_days' | 'fixed_date'>(
    'add_days',
  );
  const [bulkDepDays, setBulkDepDays] = useState(3);
  const [bulkDepFixedDate, setBulkDepFixedDate] = useState('');
  const [bulkDepOverwrite, setBulkDepOverwrite] = useState(false);
  const [savingBulkDep, setSavingBulkDep] = useState(false);

  // Export Excel state & qt chooser modal (khi qtFilter === 'all' & không chọn cùng 1 qt)
  const [exportingBca, setExportingBca] = useState(false);
  const [exportingReconcile, setExportingReconcile] = useState(false);
  const [excelQtChooserMode, setExcelQtChooserMode] = useState<
    'bca' | 'reconcile' | null
  >(null);

  // Inline Delete Confirmation Modal (không dùng window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<CsltCaseRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Tải session + danh mục khoa + danh sách đợt
  const loadInitialMeta = useCallback(async () => {
    setLoadingSession(true);
    const [sessRes, deptRes, batchRes] = await Promise.allSettled([
      fetchCsltSession(),
      fetchCsltDepartments(),
      listCsltBatches(),
    ]);
    if (sessRes.status === 'fulfilled') {
      setSessionStatus(sessRes.value);
    }
    if (deptRes.status === 'fulfilled' && deptRes.value.items.length > 0) {
      setDepartments(deptRes.value.items);
    }
    if (batchRes.status === 'fulfilled') {
      setBatches(batchRes.value.items);
    }
    setLoadingSession(false);
  }, []);

  // Đăng ký trạng thái môi trường CSLT vào banner đỏ duy nhất trên cùng (phụ thuộc độc lập CSLT_ENV)
  const csltEnvBanner = useMemo(
    () => buildCsltBanner(sessionStatus, config),
    [sessionStatus, config],
  );
  useModuleEnvBanner(csltEnvBanner);

  useEffect(() => {
    void loadInitialMeta();
  }, [loadInitialMeta, csltConfigVersion]);

  // Khi admin đổi nóng cấu hình HIS/CSLT (vd chuyển CSLT_ENV demo <-> production):
  // xóa lọc đợt/chọn dòng cũ và tải lại danh sách HSBA cho đúng môi trường mới.
  useEffect(() => {
    if (csltConfigVersion <= 0) {
      return;
    }
    setBatchFilter(undefined);
    setPage(1);
    setSelectedIds(new Set());
    setDrawerCaseId(null);
    setRefreshTick((t) => t + 1);
  }, [csltConfigVersion]);

  const currentQuery = useMemo<CsltCaseListQueryParams>(() => {
    const q: CsltCaseListQueryParams = {
      tab: activeTab,
      page,
      pageSize,
    };
    if (activeTab === 'attention' && attentionSubStatus) {
      q.status = attentionSubStatus;
    }
    if (qtFilter === '291') q.qt = 291;
    if (qtFilter === '0') q.qt = 0;
    if (khoaFilter > 0) q.khoaId = khoaFilter;
    if (batchFilter !== undefined) q.batchId = batchFilter;
    if (fromDate.trim()) q.fromDate = fromDate.trim();
    if (toDate.trim()) q.toDate = toDate.trim();
    if (appliedQuery.trim()) q.q = appliedQuery.trim();
    return q;
  }, [
    activeTab,
    attentionSubStatus,
    qtFilter,
    khoaFilter,
    batchFilter,
    fromDate,
    toDate,
    appliedQuery,
    page,
  ]);

  const loadCases = useCallback(async () => {
    setLoadingList(true);
    setErrorMessage(null);
    try {
      const res = await listCsltCases(currentQuery);
      setItems(res.items);
      setTotal(res.total);
      setCounts(res.counts);
      // Loại bỏ các ID không còn nằm trên trang hiện tại để tránh gửi nhầm
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const present = new Set(res.items.map((x) => x.id));
        const next = new Set<number>();
        for (const id of prev) {
          if (present.has(id)) next.add(id);
        }
        return next;
      });
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể tải danh sách HSBA lưu trú CSLT.',
      );
    } finally {
      setLoadingList(false);
    }
  }, [currentQuery]);

  useEffect(() => {
    void loadCases();
  }, [loadCases, refreshTick]);

  const refreshBatches = useCallback(async () => {
    try {
      const res = await listCsltBatches();
      setBatches(res.items);
    } catch {
      // Bỏ qua
    }
  }, []);

  const selectedCases = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds],
  );

  // Quy tắc bật/tắt nút hành động theo đặc tả CSLT-S6 & Q16/Q23:
  const editableSelectedCases = useMemo(
    () => selectedCases.filter((c) => isCsltEditableStatus(c.status)),
    [selectedCases],
  );

  // TS/GH CHỈ bật khi tất cả các dòng đã chọn đều ở `sent` hoặc `extended`
  const allSelectedCheckoutEligible =
    selectedCases.length > 0 &&
    selectedCases.every((c) => isCsltCheckoutEligibleStatus(c.status));

  const selectedQtSet = useMemo(
    () => new Set<CsltQt>(selectedCases.map((c) => c.qt)),
    [selectedCases],
  );
  const isMixedQtSelection = selectedQtSet.size > 1;

  // GH khóa nếu chưa đạt điều kiện sent/extended HOẶC đang chọn trộn VN + NNN
  const canCheckout = allSelectedCheckoutEligible;
  const canExtend = allSelectedCheckoutEligible && !isMixedQtSelection;
  const canDeclare = selectedCases.length > 0;
  const canBulkDeparture = editableSelectedCases.length > 0;

  const allOnPageSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  function handleToggleAllOnPage() {
    if (allOnPageSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((x) => x.id)));
    }
  }

  function handleToggleRow(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleQuickSelectByStatuses(statuses: readonly CsltCaseStatus[]) {
    const allowed = new Set<CsltCaseStatus>(statuses);
    const matching = items.filter((x) => allowed.has(x.status)).map((x) => x.id);
    setSelectedIds(new Set(matching));
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput.trim());
  }

  function handleResetFilters() {
    setActiveTab('all');
    setAttentionSubStatus(undefined);
    setQtFilter('all');
    setKhoaFilter(0);
    setBatchFilter(undefined);
    setFromDate('');
    setToDate('');
    setSearchInput('');
    setAppliedQuery('');
    setPage(1);
    setSelectedIds(new Set());
    void refreshBatches();
    setRefreshTick((t) => t + 1);
  }

  function handleSyncCommitted(result: CsltCommitSyncResponse) {
    setSyncModalOpen(false);
    setActionNotice(
      `Đã lưu đợt "${result.batch.sourceLabel}": thêm mới ${result.insertedCount}, cập nhật ${result.updatedCount}, bỏ qua ${result.skippedCount} HSBA.`,
    );
    setActiveTab('all');
    setBatchFilter(result.batch.id);
    setPage(1);
    void refreshBatches();
    setRefreshTick((t) => t + 1);
  }

  async function handleBulkDepartureSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editableSelectedCases.length === 0) return;

    if (bulkDepMode === 'fixed_date' && !bulkDepFixedDate.trim()) {
      setErrorMessage('Vui lòng chọn ngày đi dự kiến cố định.');
      return;
    }

    setSavingBulkDep(true);
    setErrorMessage(null);
    setActionNotice(null);
    try {
      const res = await bulkSetCsltExpectedDeparture({
        ids: editableSelectedCases.map((c) => c.id),
        mode: bulkDepMode,
        ...(bulkDepMode === 'add_days'
          ? { days: bulkDepDays }
          : { fixedDateTime: `${bulkDepFixedDate.trim()} 23:59:59` }),
        overwriteExisting: bulkDepOverwrite,
      });
      setBulkDepOpen(false);
      setActionNotice(
        `Đã đặt ngày đi dự kiến cho ${res.updatedCount} HSBA (bỏ qua đã có sẵn: ${res.skippedExistingCount}, bỏ qua đã khóa: ${res.skippedLockedCount}).`,
      );
      await loadCases();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể đặt ngày đi dự kiến hàng loạt.',
      );
    } finally {
      setSavingBulkDep(false);
    }
  }

  async function executeBcaExcelDownload(qt: CsltQt) {
    setExportingBca(true);
    setExcelQtChooserMode(null);
    setErrorMessage(null);
    try {
      const matchingIds = selectedCases
        .filter((c) => c.qt === qt)
        .map((c) => c.id);
      const result = await downloadCsltBcaExcel({
        ...currentQuery,
        qt,
        ...(matchingIds.length > 0 ? { ids: matchingIds } : {}),
      });
      triggerBrowserDownload(result.blob, result.fileName);
      setActionNotice(`Đã tải xuống mẫu Cổng BCA: ${result.fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể xuất file Excel mẫu Cổng BCA.',
      );
    } finally {
      setExportingBca(false);
    }
  }

  async function executeReconcileExcelDownload(qt: CsltQt) {
    setExportingReconcile(true);
    setExcelQtChooserMode(null);
    setErrorMessage(null);
    try {
      const matchingIds = selectedCases
        .filter((c) => c.qt === qt)
        .map((c) => c.id);
      const result = await downloadCsltReconcileExcel({
        ...currentQuery,
        qt,
        ...(matchingIds.length > 0 ? { ids: matchingIds } : {}),
      });
      triggerBrowserDownload(result.blob, result.fileName);
      setActionNotice(`Đã tải xuống Excel Đối soát CSLT: ${result.fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể xuất file Excel Đối soát CSLT.',
      );
    } finally {
      setExportingReconcile(false);
    }
  }

  function handleExportBcaClick() {
    if (qtFilter === '291') {
      void executeBcaExcelDownload(291);
      return;
    }
    if (qtFilter === '0') {
      void executeBcaExcelDownload(0);
      return;
    }
    if (selectedQtSet.size === 1) {
      const onlyQt = Array.from(selectedQtSet)[0]!;
      void executeBcaExcelDownload(onlyQt);
      return;
    }
    setExcelQtChooserMode('bca');
  }

  function handleExportReconcileExcel() {
    if (qtFilter === '291') {
      void executeReconcileExcelDownload(291);
      return;
    }
    if (qtFilter === '0') {
      void executeReconcileExcelDownload(0);
      return;
    }
    if (selectedQtSet.size === 1) {
      const onlyQt = Array.from(selectedQtSet)[0]!;
      void executeReconcileExcelDownload(onlyQt);
      return;
    }
    setExcelQtChooserMode('reconcile');
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMessage(null);
    setActionNotice(null);
    try {
      await deleteCsltCase(deleteTarget.id);
      setActionNotice(
        `Đã xóa cục bộ HSBA "${deleteTarget.soBenhAn || deleteTarget.recordKey}".`,
      );
      setDeleteTarget(null);
      await loadCases();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError
          ? err.message
          : 'Không thể xóa hồ sơ lưu trú.',
      );
    } finally {
      setDeleting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const csltEnv = sessionStatus?.csltEnv ?? 'demo';

  return (
    <div className="cslt-page-container" data-testid="cslt-page">
      {/* Thanh kết nối CSLT + Nút kiểm tra kết nối HIS & CSLT (banner đỏ PRODUCTION hiển thị tập trung ở đầu trang theo CSLT_ENV) */}
      <CsltConnectionBar
        sessionStatus={sessionStatus}
        loadingSession={loadingSession}
        onSessionChanged={(next) => setSessionStatus(next)}
      />

      <section className="workspace-panel">
        <div className="panel-heading-row">
          <div>
            <h1>Quản lý Lưu trú &amp; Tạm trú (CSLT Bộ Công An)</h1>
            <p className="panel-subtitle">
              Lưu trữ &amp; tìm kiếm HSBA bền vững trên phần mềm (tránh lấy lại
              từ HIS), sửa nhanh hồ sơ lỗi trong Drawer, đẩy cổng 2 bước và xuất
              2 biểu mẫu Excel.
            </p>
          </div>
          {(canSync || canExport) && (
            <div className="heading-actions">
              {canSync && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => setSyncModalOpen(true)}
                  data-testid="cslt-open-sync-btn"
                >
                  📥 Lấy dữ liệu HSBA (HIS / Excel)
                </button>
              )}
              {canExport && (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleExportBcaClick}
                    disabled={exportingBca}
                    data-testid="cslt-export-bca-btn"
                  >
                    {exportingBca ? '⏳ Đang xuất...' : '📄 Xuất mẫu Cổng BCA'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleExportReconcileExcel}
                    disabled={exportingReconcile}
                    data-testid="cslt-export-reconcile-btn"
                  >
                    {exportingReconcile
                      ? '⏳ Đang xuất...'
                      : '📊 Xuất Excel Đối soát'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {actionNotice && (
          <div
            className="alert-banner alert-success"
            role="status"
            data-testid="cslt-action-notice"
          >
            {actionNotice}
          </div>
        )}

        {errorMessage && (
          <div
            className="alert-banner alert-error"
            role="alert"
            data-testid="cslt-error-banner"
          >
            {errorMessage}
          </div>
        )}

        {/* 6 Tab trạng thái kèm bộ đếm trực tiếp */}
        <div
          className="reconcile-tablist"
          role="tablist"
          aria-label="Lọc trạng thái HSBA Lưu trú"
          data-testid="cslt-status-tabs"
        >
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className="reconcile-tab-btn"
              onClick={() => {
                setActiveTab(tab.key);
                if (tab.key !== 'attention') {
                  setAttentionSubStatus(undefined);
                }
                setPage(1);
                setSelectedIds(new Set());
              }}
              data-testid={`cslt-tab-${tab.key}`}
            >
              <span>{tab.label}</span>
              <span
                className="reconcile-tab-badge"
                data-testid={`cslt-tab-count-${tab.key}`}
              >
                {counts[tab.countKey]}
              </span>
            </button>
          ))}
        </div>

        {/* Bộ lọc con khi đang ở tab Cần xử lý */}
        {activeTab === 'attention' && (
          <div
            className="attention-subfilter-bar"
            data-testid="cslt-attention-subfilter"
          >
            <span className="attention-subfilter-title">
              Lọc nhanh nhóm Cần xử lý:
            </span>
            <div className="filter-pill-group">
              <button
                type="button"
                className={`filter-pill ${
                  attentionSubStatus === undefined ? 'filter-pill-active' : ''
                }`}
                onClick={() => {
                  setAttentionSubStatus(undefined);
                  setPage(1);
                }}
              >
                Tất cả <span className="filter-pill-count">{counts.attention}</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${
                  attentionSubStatus === 'invalid' ? 'filter-pill-active' : ''
                }`}
                onClick={() => {
                  setAttentionSubStatus('invalid');
                  setPage(1);
                }}
              >
                ⛔ Lỗi dữ liệu{' '}
                <span className="filter-pill-count">{counts.invalid}</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${
                  attentionSubStatus === 'failed' ? 'filter-pill-active' : ''
                }`}
                onClick={() => {
                  setAttentionSubStatus('failed');
                  setPage(1);
                }}
              >
                ⚠️ Đẩy lỗi{' '}
                <span className="filter-pill-count">{counts.failed}</span>
              </button>
            </div>
          </div>
        )}

        {/* Thanh bộ lọc Quốc tịch, Khoa, Đợt lấy, Ngày đến & Tìm kiếm */}
        <form
          className="cslt-filter-bar"
          onSubmit={handleSearchSubmit}
          data-testid="cslt-filter-bar"
        >
          <div className="filter-control">
            <label htmlFor={qtSelectId}>Quốc tịch</label>
            <select
              id={qtSelectId}
              value={qtFilter}
              onChange={(e) => {
                const v = e.target.value;
                setQtFilter(v === '291' || v === '0' ? v : 'all');
                setPage(1);
              }}
              data-testid="cslt-filter-qt"
            >
              <option value="all">Tất cả (VN &amp; NNN)</option>
              <option value="291">Việt Nam (qt=291)</option>
              <option value="0">Nước ngoài (qt=0)</option>
            </select>
          </div>

          <div className="filter-control">
            <label htmlFor={khoaSelectId}>Khoa / Phòng</label>
            <select
              id={khoaSelectId}
              value={khoaFilter}
              onChange={(e) => {
                setKhoaFilter(Number(e.target.value));
                setPage(1);
              }}
              data-testid="cslt-filter-khoa"
            >
              {departments.map((d) => (
                <option key={d.khoaId} value={d.khoaId}>
                  {d.khoaId === 0 ? 'Tất cả khoa' : d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-control">
            <label htmlFor={batchSelectId}>Đợt lấy dữ liệu</label>
            <select
              id={batchSelectId}
              value={batchFilter ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                setBatchFilter(val ? Number(val) : undefined);
                setPage(1);
              }}
              data-testid="cslt-filter-batch"
            >
              <option value="">Tất cả đợt lấy ({batches.length})</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  #{b.id} · {b.sourceLabel} (+{b.insertedCount})
                </option>
              ))}
            </select>
          </div>

          <div className="filter-control">
            <label htmlFor={fromDateId}>Ngày đến từ</label>
            <input
              id={fromDateId}
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              data-testid="cslt-filter-from-date"
            />
          </div>

          <div className="filter-control">
            <label htmlFor={toDateId}>Ngày đến tới</label>
            <input
              id={toDateId}
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              data-testid="cslt-filter-to-date"
            />
          </div>

          <div className="filter-control filter-control-search">
            <label htmlFor={searchInputId}>
              Tìm kiếm (Số BA, Họ tên, Số giấy tờ)
            </label>
            <div className="search-input-row">
              <input
                id={searchInputId}
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Nhập Số bệnh án, họ tên, CCCD/Hộ chiếu..."
                data-testid="cslt-filter-search-input"
              />
              <button
                type="submit"
                className="btn-primary btn-sm"
                data-testid="cslt-filter-search-btn"
              >
                Tìm
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={handleResetFilters}
                data-testid="cslt-filter-reset-btn"
              >
                Đặt lại
              </button>
            </div>
          </div>
        </form>

        {/* Thanh hành động hàng loạt */}
        {(canEdit || canSubmit) && (
          <div
            className="cslt-bulk-toolbar"
            data-testid="cslt-bulk-toolbar"
          >
            <div className="cslt-bulk-left">
              <span className="cslt-selected-counter" data-testid="cslt-selected-count">
                Đã chọn: <strong>{selectedCases.length}</strong> HSBA
              </span>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() =>
                  handleQuickSelectByStatuses(['unsent', 'invalid', 'failed'])
                }
                data-testid="cslt-select-pending-btn"
              >
                Chọn chưa đẩy/lỗi
              </button>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() =>
                  handleQuickSelectByStatuses(['sent', 'extended'])
                }
                data-testid="cslt-select-sent-btn"
              >
                Chọn đã khai báo/gia hạn
              </button>
            </div>

            <div className="cslt-bulk-actions">
              {canEdit && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => setBulkDepOpen(true)}
                  disabled={!canBulkDeparture}
                  title={
                    canBulkDeparture
                      ? 'Đặt ngày đi dự kiến hàng loạt cho các hồ sơ chưa đẩy đã chọn'
                      : 'Chọn ít nhất 1 hồ sơ chưa đẩy / lỗi để đặt ngày đi dự kiến'
                  }
                  data-testid="cslt-bulk-departure-btn"
                >
                  📅 Đặt ngày đi dự kiến hàng loạt
                </button>
              )}

              {canSubmit && (
                <>
                  <button
                    type="button"
                    className="btn-primary btn-sm"
                    onClick={() => setSubmitAction('declare')}
                    disabled={!canDeclare}
                    data-testid="cslt-action-declare-btn"
                  >
                    🚀 Khai báo lưu trú
                  </button>

                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setSubmitAction('checkout')}
                    disabled={!canCheckout}
                    title={
                      canCheckout
                        ? 'Gửi lệnh Trả sớm (TS) lên cổng BCA'
                        : 'Trả sớm (TS) chỉ bật khi tất cả các dòng đã chọn đều ở trạng thái Đã khai báo hoặc Đã gia hạn'
                    }
                    data-testid="cslt-action-checkout-btn"
                  >
                    🚪 Trả sớm (TS)
                  </button>

                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => setSubmitAction('extend')}
                    disabled={!canExtend}
                    title={
                      !allSelectedCheckoutEligible
                        ? 'Gia hạn (GH) chỉ bật khi tất cả các dòng đã chọn đều ở trạng thái Đã khai báo hoặc Đã gia hạn'
                        : isMixedQtSelection
                          ? 'Không thể Gia hạn (GH) trộn lẫn Việt Nam và Nước ngoài trong cùng 1 lượt — vui lòng chọn riêng từng nhóm quốc tịch'
                          : 'Gửi lệnh Gia hạn (GH) lên cổng BCA'
                    }
                    data-testid="cslt-action-extend-btn"
                  >
                    📅 Gia hạn (GH)
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {canSubmit && allSelectedCheckoutEligible && isMixedQtSelection && (
          <div
            className="alert-banner alert-warning cslt-inline-banner"
            role="status"
            data-testid="cslt-mixed-qt-gh-hint"
          >
            ⚠️ Bạn đang chọn trộn cả <strong>Công dân Việt Nam</strong> và{' '}
            <strong>Người nước ngoài</strong>: nút <strong>Gia hạn (GH)</strong>{' '}
            đã tự động khóa vì quy tắc gia hạn 2 nhóm khác nhau (vui lòng lọc
            chọn riêng VN hoặc NNN để gia hạn).
          </div>
        )}

        {/* Bảng danh sách HSBA */}
        {loadingList ? (
          <div className="info-callout" role="status">
            Đang tải danh sách HSBA lưu trú...
          </div>
        ) : items.length === 0 ? (
          <div className="empty-preview-box" data-testid="cslt-empty-table">
            Chưa có HSBA lưu trú nào khớp điều kiện lọc trên môi trường{' '}
            <strong>{csltEnv.toUpperCase()}</strong>. Bấm{' '}
            <strong>📥 Lấy dữ liệu HSBA (HIS / Excel)</strong> ở góc trên để
            kéo dữ liệu.
          </div>
        ) : (
          <div className="table-wrapper">
            <table className="preview-table cslt-table" data-testid="cslt-cases-table">
              <thead>
                <tr>
                  <th className="col-select">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        className="brand-checkbox"
                        checked={allOnPageSelected}
                        onChange={handleToggleAllOnPage}
                        aria-label="Chọn tất cả HSBA trên trang"
                        data-testid="cslt-select-all-checkbox"
                      />
                    </label>
                  </th>
                  <th>Số BA / Đợt</th>
                  <th>Họ tên &amp; Ngày sinh</th>
                  <th>QT &amp; Giấy tờ</th>
                  <th>Khoa / Phòng</th>
                  <th>Ngày đến / Đi dự kiến</th>
                  <th>Trạng thái cổng</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const checked = selectedIds.has(item.id);
                  const canDeleteRow = isCsltEditableStatus(item.status);
                  return (
                    <tr
                      key={item.id}
                      className={
                        item.status === 'invalid' || item.status === 'failed'
                          ? 'preview-row-invalid'
                          : ''
                      }
                      data-testid={`cslt-row-${item.id}`}
                    >
                      <td>
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            className="brand-checkbox"
                            checked={checked}
                            onChange={() => handleToggleRow(item.id)}
                            aria-label={`Chọn HSBA ${item.soBenhAn || item.recordKey}`}
                            data-testid={`cslt-row-check-${item.id}`}
                          />
                        </label>
                      </td>
                      <td>
                        <div className="cert-so-cell">
                          <button
                            type="button"
                            className="cslt-link-btn"
                            onClick={() => setDrawerCaseId(item.id)}
                            data-testid={`cslt-open-drawer-${item.id}`}
                          >
                            <code className="so-code">
                              {item.soBenhAn || item.recordKey}
                            </code>
                          </button>
                          {item.manualEdited && (
                            <span className="cslt-mini-tag">✏️ Đã sửa tay</span>
                          )}
                          {item.batchLabel && (
                            <span className="cert-batch-meta">
                              {item.batchLabel}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="cert-person-cell">
                          <strong>{item.hoTen || '—'}</strong>
                          <span className="cert-sub-meta">
                            {item.caseFields.gioiTinhDisplay || '—'} ·{' '}
                            {item.caseFields.ngaySinhDisplay ||
                              item.caseFields.ngayThangNamSinhStr ||
                              '—'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="cert-person-cell">
                          <span
                            className={`cslt-qt-pill ${
                              item.qt === 0 ? 'cslt-qt-nn' : 'cslt-qt-vn'
                            }`}
                          >
                            {item.qt === 0
                              ? `NNN (${item.caseFields.quocTich || '?'})`
                              : 'VN'}
                          </span>
                          <code>
                            {item.qt === 0
                              ? item.caseFields.soHoChieu || item.soGiayTo || '—'
                              : item.caseFields.soGiayTo || item.soGiayTo || '—'}
                          </code>
                        </div>
                      </td>
                      <td>{item.tenKhoa || item.caseFields.soPhong || '—'}</td>
                      <td>
                        <div className="cert-sub-meta">
                          Đến: {item.caseFields.ngayDenCsltStr || '—'}
                        </div>
                        <div className="cert-sub-meta">
                          Đi:{' '}
                          {item.caseFields.ngayDiDuKienStr || (
                            <span className="missing-so-text">(Trống)</span>
                          )}
                        </div>
                        {item.lastExtendedTo && (
                          <div className="cert-sub-meta">
                            GH đến: <code>{item.lastExtendedTo}</code>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="cert-status-cell">
                          <CsltStatusBadge status={item.status} />
                          {item.lastMessage && (
                            <span className="cert-sub-meta">
                              {item.lastMessage}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() => setDrawerCaseId(item.id)}
                            data-testid={`cslt-detail-btn-${item.id}`}
                          >
                            {canEdit && canDeleteRow
                              ? '✏️ Chi tiết / Sửa'
                              : '👁️ Chi tiết'}
                          </button>
                          {canDelete && canDeleteRow && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm cslt-delete-btn"
                              onClick={() => setDeleteTarget(item)}
                              data-testid={`cslt-delete-btn-${item.id}`}
                            >
                              🗑️ Xóa
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Phân trang */}
        {total > pageSize && (
          <div className="cslt-pagination-bar">
            <span>
              Hiển thị {(page - 1) * pageSize + 1}–
              {Math.min(page * pageSize, total)} / <strong>{total}</strong> HSBA
            </span>
            <div className="cslt-pagination-btns">
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ← Trang trước
              </button>
              <span>
                Trang {page} / {totalPages}
              </span>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Trang sau →
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Modal Lấy dữ liệu HIS / Excel */}
      {canSync && (
        <CsltSyncModal
          open={syncModalOpen}
          departments={departments}
          defaultQt={qtFilter === '0' ? 0 : 291}
          onClose={() => setSyncModalOpen(false)}
          onCommitted={handleSyncCommitted}
        />
      )}

      {/* Drawer Chi tiết / Sửa nhanh / Xác nhận thủ công */}
      <CsltCaseDrawer
        caseId={drawerCaseId}
        canEdit={canEdit}
        canManualConfirm={canManualConfirm}
        onClose={() => setDrawerCaseId(null)}
        onCaseUpdated={() => {
          void loadCases();
        }}
      />

      {/* Modal Đẩy cổng 2 bước (declare / checkout TS / extend GH) */}
      {canSubmit && (
        <CsltSubmitModal
          open={submitAction !== null}
          action={submitAction ?? 'declare'}
          cases={selectedCases}
          csltEnv={csltEnv}
          session={sessionStatus?.session ?? null}
          onClose={() => setSubmitAction(null)}
          onCompleted={() => {
            void loadCases();
          }}
        />
      )}

      {/* Modal Đặt ngày đi dự kiến hàng loạt */}
      {bulkDepOpen && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingBulkDep) {
              setBulkDepOpen(false);
            }
          }}
        >
          <div
            className="modal-dialog cslt-compact-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cslt-bulk-dep-title"
            data-testid="cslt-bulk-departure-modal"
          >
            <div className="system-admin-header">
              <h2 id="cslt-bulk-dep-title" className="modal-title">
                📅 Đặt ngày đi dự kiến hàng loạt ({editableSelectedCases.length}{' '}
                HSBA)
              </h2>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setBulkDepOpen(false)}
                disabled={savingBulkDep}
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={(e) => {
                void handleBulkDepartureSubmit(e);
              }}
            >
              <div className="form-field" style={{ marginBottom: '0.85rem' }}>
                <label htmlFor="cslt-bulk-dep-mode">Cách tính ngày đi</label>
                <select
                  id="cslt-bulk-dep-mode"
                  value={bulkDepMode}
                  onChange={(e) =>
                    setBulkDepMode(
                      e.target.value === 'fixed_date'
                        ? 'fixed_date'
                        : 'add_days',
                    )
                  }
                  disabled={savingBulkDep}
                  data-testid="cslt-bulk-dep-mode-select"
                >
                  <option value="add_days">Ngày đến + N ngày (1–30 ngày)</option>
                  <option value="fixed_date">Chọn 1 ngày cụ thể (23:59:59)</option>
                </select>
              </div>

              {bulkDepMode === 'add_days' ? (
                <div className="form-field" style={{ marginBottom: '0.85rem' }}>
                  <label htmlFor="cslt-bulk-dep-days">
                    Số ngày cộng thêm từ ngày đến (1..30)
                  </label>
                  <input
                    id="cslt-bulk-dep-days"
                    type="number"
                    min={1}
                    max={30}
                    value={bulkDepDays}
                    onChange={(e) =>
                      setBulkDepDays(
                        Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                      )
                    }
                    disabled={savingBulkDep}
                    data-testid="cslt-bulk-dep-days-input"
                  />
                </div>
              ) : (
                <div className="form-field" style={{ marginBottom: '0.85rem' }}>
                  <label htmlFor="cslt-bulk-dep-fixed">
                    Ngày đi dự kiến cố định
                  </label>
                  <input
                    id="cslt-bulk-dep-fixed"
                    type="date"
                    value={bulkDepFixedDate}
                    onChange={(e) => setBulkDepFixedDate(e.target.value)}
                    disabled={savingBulkDep}
                    data-testid="cslt-bulk-dep-fixed-input"
                  />
                </div>
              )}

              <label
                className="checkbox-label"
                style={{ marginBottom: '1rem', whiteSpace: 'normal' }}
              >
                <input
                  type="checkbox"
                  className="brand-checkbox"
                  checked={bulkDepOverwrite}
                  onChange={(e) => setBulkDepOverwrite(e.target.checked)}
                  disabled={savingBulkDep}
                  data-testid="cslt-bulk-dep-overwrite-checkbox"
                />
                <span>
                  Ghi đè cả hồ sơ đã có sẵn ngày đi dự kiến (mặc định chỉ điền ô
                  đang trống)
                </span>
              </label>

              <div className="confirm-dialog-actions">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setBulkDepOpen(false)}
                  disabled={savingBulkDep}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingBulkDep}
                  data-testid="cslt-bulk-dep-submit-btn"
                >
                  {savingBulkDep ? '⏳ Đang cập nhật...' : '💾 Áp dụng hàng loạt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal chọn nhóm QT khi Xuất mẫu Cổng BCA hoặc Excel Đối soát mà bộ lọc đang để "Tất cả" */}
      {excelQtChooserMode !== null && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExcelQtChooserMode(null);
          }}
        >
          <div
            className="modal-dialog cslt-compact-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cslt-bca-qt-title"
            data-testid="cslt-bca-qt-modal"
          >
            <div className="system-admin-header">
              <h2 id="cslt-bca-qt-title" className="modal-title">
                {excelQtChooserMode === 'bca'
                  ? '📄 Chọn biểu mẫu Cổng Bộ Công An cần xuất'
                  : '📊 Chọn nhóm quốc tịch cần xuất Excel Đối soát'}
              </h2>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => setExcelQtChooserMode(null)}
              >
                ✕
              </button>
            </div>
            <p className="sys-panel-desc">
              {excelQtChooserMode === 'bca'
                ? 'Cổng Bộ Công An sử dụng 2 biểu mẫu riêng biệt cho Công dân Việt Nam (19 cột) và Người nước ngoài (12 cột). Vui lòng chọn mẫu cần tải:'
                : 'File Excel Đối soát được tách riêng theo 2 biểu mẫu Công dân Việt Nam (30 cột) và Người nước ngoài (23 cột) để không bỏ sót dữ liệu khi đang lọc "Tất cả". Vui lòng chọn nhóm cần xuất:'}
            </p>
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  if (excelQtChooserMode === 'bca') {
                    void executeBcaExcelDownload(291);
                  } else {
                    void executeReconcileExcelDownload(291);
                  }
                }}
                data-testid={
                  excelQtChooserMode === 'bca'
                    ? 'cslt-export-bca-vn-btn'
                    : 'cslt-export-reconcile-vn-btn'
                }
              >
                {excelQtChooserMode === 'bca'
                  ? '🇻🇳 Mẫu Việt Nam (19 cột)'
                  : '🇻🇳 Đối soát Việt Nam (30 cột)'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  if (excelQtChooserMode === 'bca') {
                    void executeBcaExcelDownload(0);
                  } else {
                    void executeReconcileExcelDownload(0);
                  }
                }}
                data-testid={
                  excelQtChooserMode === 'bca'
                    ? 'cslt-export-bca-nn-btn'
                    : 'cslt-export-reconcile-nn-btn'
                }
              >
                {excelQtChooserMode === 'bca'
                  ? '🌐 Mẫu Nước ngoài (12 cột)'
                  : '🌐 Đối soát Nước ngoài (23 cột)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận xóa cục bộ (không dùng window.confirm) */}
      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div
            className="modal-dialog cslt-compact-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cslt-delete-title"
            data-testid="cslt-delete-confirm-modal"
          >
            <h2 id="cslt-delete-title" className="modal-title">
              🗑️ Xác nhận xóa cục bộ HSBA
            </h2>
            <p className="sys-panel-desc">
              Bạn có chắc chắn muốn xóa hồ sơ{' '}
              <strong>{deleteTarget.soBenhAn || deleteTarget.recordKey}</strong>{' '}
              ({deleteTarget.hoTen}) khỏi danh sách cục bộ? Thao tác này chỉ áp
              dụng cho hồ sơ chưa đẩy thành công.
            </p>
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Hủy
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={() => {
                  void handleConfirmDelete();
                }}
                disabled={deleting}
                data-testid="cslt-confirm-delete-btn"
              >
                {deleting ? 'Đang xóa...' : 'Xác nhận xóa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
