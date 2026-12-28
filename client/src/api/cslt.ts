import type {
  CsltActionType,
  CsltApi4ForeignDeclareItem,
  CsltApi5VnDeclareItem,
  CsltApi12VnChangeDateItem,
  CsltApi13ForeignChangeDateItem,
  CsltCaseFields,
  CsltCaseStatus,
  CsltConflictMode,
  CsltDepartmentItem,
  CsltEnv,
  CsltIssue,
  CsltQt,
  CsltSourceType,
  CsltTab,
} from '@gksk/shared';
import {
  apiDownload,
  apiRequest,
  type FileDownloadResult,
} from './http';

// =============================================================================
// Session & Connection Check
// =============================================================================

export interface SafeCsltSessionSummary {
  csltUsername: string;
  csltId: string | null;
  maTTCuaCslt: string | null;
  maPxCuaCslt: string | null;
  authorities: string[];
  hasCreateAuthority: boolean;
  expiresAt: string;
}

export interface CsltSessionStatusResponse {
  csltEnv: CsltEnv;
  csltBaseUrlHost: string;
  hisConfigured: boolean;
  csltConfigured: boolean;
  authenticated: boolean;
  session: SafeCsltSessionSummary | null;
}

export interface CsltLogoutResponse extends CsltSessionStatusResponse {
  ok: boolean;
  revoked: boolean;
}

export interface CsltConnectionCheckResponse {
  ok: boolean;
  checkedAt: string;
  csltEnv: CsltEnv;
  database: {
    ok: boolean;
    kind: 'in-memory' | 'mssql';
    tables: string[];
    batchCount: number;
    caseCount: number;
    message: string;
  };
  his: {
    ok: boolean;
    configured: boolean;
    reachable: boolean;
    httpStatus: number | null;
    rowCount: number | null;
    durationMs: number;
    message: string;
  };
  csltPublic: {
    ok: boolean;
    csltEnv: CsltEnv;
    baseUrlHost: string;
    configured: boolean;
    httpStatus: number | null;
    apiCode: string | null;
    itemCount?: number;
    durationMs: number;
    message: string;
  };
  csltSession: {
    authenticated: boolean;
    hasCreateAuthority: boolean;
    expired: boolean;
    session: SafeCsltSessionSummary | null;
    message: string;
  };
}

// =============================================================================
// Catalogs
// =============================================================================

export type CsltCatalogType =
  | 'departments'
  | 'quoc-tich'
  | 'tinh-tp'
  | 'phuong-xa'
  | 'ly-do-cu-tru'
  | 'loai-giay-to'
  | 'noi-cu-tru';

export interface CsltProvinceOption {
  maTT: string;
  tenTT: string;
  tenTTEn?: string;
  maTTChu?: string;
}

export interface CsltWardOption {
  maPhuongXa: string;
  tenPhuongXa: string;
  tenPhuongXaEn?: string;
  trucThuocTinh: string;
}

export interface CsltNationalityOption {
  maQT: string;
  tenQT: string;
  tenQTEn?: string;
}

export interface CsltIdNameOption {
  id: number;
  name: string;
}

export interface CsltCatalogResponse<T> {
  type: CsltCatalogType;
  maTT?: string;
  source: 'static' | 'live' | 'offline';
  fromCache: boolean;
  warning?: string;
  items: T[];
}

// =============================================================================
// Sync (HIS / Excel Preview & Commit)
// =============================================================================

export interface CsltSyncPreviewRow {
  rowNumber: number;
  recordKey: string;
  qt: CsltQt;
  khoaId: number | null;
  tenKhoa: string;
  caseFields: CsltCaseFields;
  dataSha256: string;
  status: 'unsent' | 'invalid';
  conflictMode: CsltConflictMode;
  canCommit: boolean;
  defaultSelected: boolean;
  existingCaseId: number | null;
  existingStatus: CsltCaseStatus | null;
  existingManualEdited: boolean;
  issues: CsltIssue[];
}

export interface CsltSyncPreviewSummary {
  totalRows: number;
  validCount: number;
  invalidCount: number;
  newCount: number;
  existingPendingUnchangedCount: number;
  existingPendingModifiedCount: number;
  alreadySentCount: number;
  defaultSelectedCount: number;
}

export interface CsltSyncPreviewResponse {
  csltEnv: CsltEnv;
  sourceType: CsltSourceType;
  sourceLabel: string;
  filename?: string;
  qt: CsltQt;
  ignoredColumns: string[];
  skippedSampleRows: number[];
  summary: CsltSyncPreviewSummary;
  rows: CsltSyncPreviewRow[];
}

export interface CsltHisPreviewPayload {
  fromDate: string;
  toDate: string;
  khoaId: number | null;
  qt: CsltQt;
}

export interface CsltCommitSyncPayload {
  sourceType: CsltSourceType | 'excel_bca';
  sourceLabel: string;
  qt: CsltQt;
  overwriteEmpty?: boolean;
  items: Array<{
    recordKey?: string;
    khoaId?: number | null;
    selected?: boolean;
    caseFields: CsltCaseFields;
  }>;
}

export interface CsltBatchItem {
  id: number;
  csltEnv: CsltEnv;
  sourceType: CsltSourceType;
  sourceLabel: string;
  qt: CsltQt;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdBy: string;
  createdAt: string;
}

export interface CsltCaseRow {
  id: number;
  csltEnv: CsltEnv;
  recordKey: string;
  soBenhAn: string | null;
  qt: CsltQt;
  hoTen: string;
  soGiayTo: string;
  khoaId: number | null;
  tenKhoa: string;
  ngayDenDate: string | null;
  ngayDiDate: string | null;
  caseFields: CsltCaseFields;
  caseFieldsJson: string;
  dataSha256: string;
  status: CsltCaseStatus;
  previousStatus: CsltCaseStatus | null;
  manualEdited: boolean;
  lastAction: CsltActionType | 'manual_confirm' | null;
  lastExtendedTo: string | null;
  lastMessage: string | null;
  csltId: string | null;
  batchId: number | null;
  batchLabel: string | null;
  firstSentAt: string | null;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CsltCommitSyncResponse {
  batch: CsltBatchItem;
  totalCommitted: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  validCount: number;
  invalidCount: number;
  rows: CsltCaseRow[];
}

// =============================================================================
// Cases List / Detail / Update / Delete / Bulk / Manual Confirm
// =============================================================================

export interface CsltCaseCounts {
  all: number;
  unsent: number;
  sent: number;
  attention: number;
  checked_out: number;
  extended: number;
  invalid: number;
  failed: number;
  sending: number;
}

export interface CsltCaseListQueryParams {
  tab?: CsltTab;
  status?: CsltCaseStatus;
  qt?: CsltQt;
  khoaId?: number;
  batchId?: number;
  fromDate?: string;
  toDate?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface CsltCaseListResponse {
  csltEnv: CsltEnv;
  items: CsltCaseRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: CsltCaseCounts;
}

export interface CsltSubmissionItem {
  id: number;
  caseId: number;
  csltEnv: CsltEnv;
  action: CsltActionType | 'manual_confirm';
  operation:
    | 'vn-stay'
    | 'foreign-stay'
    | 'vn-checkout'
    | 'foreign-checkout'
    | 'manual-sync';
  httpStatus: number | null;
  apiCode: string | null;
  resultStatus: 'sent' | 'failed' | 'skipped';
  csltId: string | null;
  csltUsername: string | null;
  actorUsername: string;
  extendedTo: string | null;
  responseMessage: string | null;
  createdAt: string;
}

export interface CsltCaseDetailResponse {
  case: CsltCaseRow;
  issues: CsltIssue[];
  declareIssues: CsltIssue[];
  payloadPreview: CsltApi4ForeignDeclareItem | CsltApi5VnDeclareItem;
  submissions: CsltSubmissionItem[];
}

export interface BulkExpectedDeparturePayload {
  ids: number[];
  mode: 'add_days' | 'fixed_date';
  days?: number;
  fixedDateTime?: string;
  overwriteExisting?: boolean;
}

export interface BulkExpectedDepartureResponse {
  updatedCount: number;
  skippedExistingCount: number;
  skippedLockedCount: number;
  skippedNoArrivalCount: number;
  notFoundCount: number;
  updatedIds: number[];
  skipped: Array<{
    id: number;
    reason: 'not_found' | 'locked' | 'already_has_value' | 'missing_arrival';
  }>;
}

export interface ManualConfirmCaseResponse {
  ok: boolean;
  case: CsltCaseRow;
  submission: CsltSubmissionItem;
}

// =============================================================================
// Submit (2-step DryRun -> Real Submit)
// =============================================================================

export type CsltPayloadPreview =
  | CsltApi4ForeignDeclareItem
  | CsltApi5VnDeclareItem
  | CsltApi12VnChangeDateItem
  | CsltApi13ForeignChangeDateItem;

export interface SubmitCsltCasesPayload {
  action: CsltActionType;
  caseIds: number[];
  dryRun: boolean;
  confirmProduction?: boolean;
  extendOptions?: {
    thoiGianStr: string;
    thoiHanTamTruVnStr?: string;
  };
}

export interface SubmitCsltCaseItemResult {
  caseId: number;
  recordKey: string;
  soBenhAn: string | null;
  qt: CsltQt;
  hoTen: string;
  previousStatus: CsltCaseStatus;
  status: CsltCaseStatus;
  valid: boolean;
  demoSafe: boolean;
  issues: CsltIssue[];
  outcome: 'ready' | 'invalid' | 'sent' | 'failed' | 'skipped';
  httpStatus: number | null;
  apiCode: string | null;
  message: string;
  viaSingleFallback: boolean;
  payloadPreview: CsltPayloadPreview;
}

export interface SubmitCsltCasesSummary {
  total: number;
  validCount: number;
  invalidCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  demoUnsafeCount: number;
  vnCount: number;
  foreignCount: number;
  batchesAttempted: number;
  singleFallbacks: number;
}

export interface SubmitCsltCasesResponse {
  dryRun: boolean;
  csltEnv: CsltEnv;
  action: CsltActionType;
  requiresProductionConfirm: boolean;
  canSubmit: boolean;
  halted: boolean;
  haltReason?: string;
  csltUsername: string | null;
  csltId: string | null;
  summary: SubmitCsltCasesSummary;
  items: SubmitCsltCaseItemResult[];
}

// =============================================================================
// API Functions (mọi request qua http.ts đều gắn X-Requested-With: gksk)
// =============================================================================

export function fetchCsltSession(): Promise<CsltSessionStatusResponse> {
  return apiRequest<CsltSessionStatusResponse>('/api/cslt/session', {
    method: 'GET',
  });
}

export function loginCsltSession(
  username: string,
  password: string,
): Promise<CsltSessionStatusResponse> {
  return apiRequest<CsltSessionStatusResponse>('/api/cslt/session/login', {
    method: 'POST',
    body: { username, password },
    // Tránh việc 401 sai mật khẩu CSLT làm đăng xuất phiên webapp GKSK
    skipUnauthorizedHandler: true,
  });
}

export function logoutCsltSession(): Promise<CsltLogoutResponse> {
  return apiRequest<CsltLogoutResponse>('/api/cslt/session/logout', {
    method: 'POST',
  });
}

export function checkCsltConnection(): Promise<CsltConnectionCheckResponse> {
  return apiRequest<CsltConnectionCheckResponse>('/api/cslt/check-connection', {
    method: 'POST',
  });
}

export function fetchCsltCatalog<T = unknown>(
  type: CsltCatalogType,
  options?: { maTT?: string; refresh?: boolean },
): Promise<CsltCatalogResponse<T>> {
  const sp = new URLSearchParams();
  if (options?.maTT) {
    sp.set('maTT', options.maTT);
  }
  if (options?.refresh) {
    sp.set('refresh', '1');
  }
  const qs = sp.toString();
  return apiRequest<CsltCatalogResponse<T>>(
    `/api/cslt/catalogs/${encodeURIComponent(type)}${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
  );
}

export function fetchCsltDepartments(): Promise<
  CsltCatalogResponse<CsltDepartmentItem>
> {
  return fetchCsltCatalog<CsltDepartmentItem>('departments');
}

export function previewCsltFromHis(
  payload: CsltHisPreviewPayload,
): Promise<CsltSyncPreviewResponse> {
  return apiRequest<CsltSyncPreviewResponse>('/api/cslt/sync/his-preview', {
    method: 'POST',
    body: payload,
  });
}

export function previewCsltFromExcel(
  file: File,
): Promise<CsltSyncPreviewResponse> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return apiRequest<CsltSyncPreviewResponse>('/api/cslt/sync/excel-preview', {
    method: 'POST',
    body: formData,
  });
}

export function commitCsltSync(
  payload: CsltCommitSyncPayload,
): Promise<CsltCommitSyncResponse> {
  return apiRequest<CsltCommitSyncResponse>('/api/cslt/sync/commit', {
    method: 'POST',
    body: payload,
  });
}

export function listCsltBatches(
  qt?: CsltQt,
): Promise<{ csltEnv: CsltEnv; items: CsltBatchItem[] }> {
  const qs = qt !== undefined ? `?qt=${qt}` : '';
  return apiRequest<{ csltEnv: CsltEnv; items: CsltBatchItem[] }>(
    `/api/cslt/batches${qs}`,
    { method: 'GET' },
  );
}

function buildCsltQueryString(
  params: CsltCaseListQueryParams & { ids?: number[] } = {},
): string {
  const sp = new URLSearchParams();
  if (params.tab) sp.set('tab', params.tab);
  if (params.status) sp.set('status', params.status);
  if (params.qt !== undefined) sp.set('qt', String(params.qt));
  if (params.khoaId !== undefined && params.khoaId > 0) {
    sp.set('khoaId', String(params.khoaId));
  }
  if (params.batchId !== undefined) sp.set('batchId', String(params.batchId));
  if (params.fromDate?.trim()) sp.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) sp.set('toDate', params.toDate.trim());
  if (params.q?.trim()) sp.set('q', params.q.trim());
  if (params.page !== undefined) sp.set('page', String(params.page));
  if (params.pageSize !== undefined) sp.set('pageSize', String(params.pageSize));
  if (params.ids && params.ids.length > 0) {
    sp.set('ids', params.ids.join(','));
  }
  return sp.toString();
}

export function listCsltCases(
  params: CsltCaseListQueryParams = {},
): Promise<CsltCaseListResponse> {
  const qs = buildCsltQueryString(params);
  return apiRequest<CsltCaseListResponse>(
    `/api/cslt/cases${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
  );
}

export function getCsltCaseDetail(id: number): Promise<CsltCaseDetailResponse> {
  return apiRequest<CsltCaseDetailResponse>(`/api/cslt/cases/${id}`, {
    method: 'GET',
  });
}

export function updateCsltCase(
  id: number,
  patch: Partial<CsltCaseFields>,
): Promise<{ case: CsltCaseRow; issues: CsltIssue[] }> {
  return apiRequest<{ case: CsltCaseRow; issues: CsltIssue[] }>(
    `/api/cslt/cases/${id}`,
    {
      method: 'PATCH',
      body: patch,
    },
  );
}

export function deleteCsltCase(id: number): Promise<{ ok: boolean; id: number }> {
  return apiRequest<{ ok: boolean; id: number }>(`/api/cslt/cases/${id}`, {
    method: 'DELETE',
  });
}

export function bulkSetCsltExpectedDeparture(
  payload: BulkExpectedDeparturePayload,
): Promise<BulkExpectedDepartureResponse> {
  return apiRequest<BulkExpectedDepartureResponse>(
    '/api/cslt/cases/bulk-expected-departure',
    {
      method: 'POST',
      body: payload,
    },
  );
}

export function manualConfirmCsltCase(
  id: number,
  note: string,
): Promise<ManualConfirmCaseResponse> {
  return apiRequest<ManualConfirmCaseResponse>(
    `/api/cslt/cases/${id}/manual-confirm`,
    {
      method: 'POST',
      body: { note },
    },
  );
}

export function submitCsltCases(
  payload: SubmitCsltCasesPayload,
): Promise<SubmitCsltCasesResponse> {
  return apiRequest<SubmitCsltCasesResponse>('/api/cslt/submit', {
    method: 'POST',
    body: payload,
  });
}

export function downloadCsltBcaExcel(
  params: CsltCaseListQueryParams & { qt: CsltQt; ids?: number[] },
): Promise<FileDownloadResult> {
  const qs = buildCsltQueryString(params);
  const fallbackName =
    params.qt === 291 ? 'tblt_vn_import.xlsx' : 'tblt_nn_import.xlsx';
  return apiDownload(`/api/cslt/export/bca-excel?${qs}`, fallbackName, {
    method: 'GET',
  });
}

export function downloadCsltReconcileExcel(
  params: CsltCaseListQueryParams & { ids?: number[] } = {},
): Promise<FileDownloadResult> {
  const qs = buildCsltQueryString(params);
  const fallbackName =
    params.qt === 0 ? 'CSLT_doi_soat_NNN.xlsx' : 'CSLT_doi_soat_VN.xlsx';
  return apiDownload(
    `/api/cslt/export/reconcile-excel${qs ? `?${qs}` : ''}`,
    fallbackName,
    { method: 'GET' },
  );
}
