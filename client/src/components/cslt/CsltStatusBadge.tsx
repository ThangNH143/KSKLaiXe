import type { CsltCaseStatus, CsltConflictMode } from '@gksk/shared';

const STATUS_META: Record<
  CsltCaseStatus,
  { icon: string; label: string; className: string }
> = {
  unsent: {
    icon: '🟦',
    label: 'Chưa đẩy',
    className: 'cert-badge-ready',
  },
  sending: {
    icon: '⏳',
    label: 'Đang gửi cổng',
    className: 'cert-badge-sending',
  },
  sent: {
    icon: '✅',
    label: 'Đã khai báo',
    className: 'cert-badge-accepted',
  },
  invalid: {
    icon: '⛔',
    label: 'Lỗi dữ liệu',
    className: 'cert-badge-invalid',
  },
  failed: {
    icon: '⚠️',
    label: 'Đẩy lỗi',
    className: 'cert-badge-error',
  },
  checked_out: {
    icon: '🚪',
    label: 'Đã trả sớm (TS)',
    className: 'cslt-badge-checked-out',
  },
  extended: {
    icon: '📅',
    label: 'Đã gia hạn (GH)',
    className: 'cslt-badge-extended',
  },
};

export interface CsltStatusBadgeProps {
  readonly status: CsltCaseStatus;
  readonly testId?: string;
}

export function CsltStatusBadge({ status, testId }: CsltStatusBadgeProps) {
  const meta = STATUS_META[status] ?? STATUS_META.unsent;
  return (
    <span
      className={`status-pill ${meta.className}`}
      data-testid={testId ?? `cslt-status-badge-${status}`}
    >
      <span aria-hidden="true">{meta.icon}</span>
      <span>{meta.label}</span>
    </span>
  );
}

const CONFLICT_META: Record<
  CsltConflictMode,
  { icon: string; label: string; className: string }
> = {
  new: {
    icon: '🆕',
    label: 'HSBA mới',
    className: 'conflict-badge-new',
  },
  existing_pending_unchanged: {
    icon: '⏭️',
    label: 'Đã lấy (không đổi)',
    className: 'conflict-badge-accepted-unchanged',
  },
  existing_pending_modified: {
    icon: '🔄',
    label: 'Đã lấy — Có cập nhật',
    className: 'conflict-badge-overwrite',
  },
  already_sent: {
    icon: '🔒',
    label: 'Đã đẩy cổng',
    className: 'conflict-badge-accepted-modified',
  },
};

export interface CsltConflictBadgeProps {
  readonly mode: CsltConflictMode;
}

export function CsltConflictBadge({ mode }: CsltConflictBadgeProps) {
  const meta = CONFLICT_META[mode] ?? CONFLICT_META.new;
  return (
    <span className={`status-pill ${meta.className}`}>
      <span aria-hidden="true">{meta.icon}</span>
      <span>{meta.label}</span>
    </span>
  );
}
