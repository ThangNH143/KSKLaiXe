/**
 * Nguồn sự thật duy nhất cho 17 mã quyền chuẩn (`PermissionCode`),
 * 3 nhóm hiển thị (`PERMISSION_GROUPS`), luật phụ thuộc quyền (`PERMISSION_DEPENDENCIES`),
 * và 5 nhóm quyền mặc định (`DEFAULT_ROLE_SEEDS`) của hệ thống GKSKLaiXe (ARCHITECTURE.md §4.1 & §4.2).
 */

/** 5 mã quyền Phân hệ 1 — GKSK Lái xe (Sở Y tế Đồng Nai). */
export const GKSK_PERMISSIONS = [
  'gksk.view',
  'gksk.import',
  'gksk.export',
  'gksk.send',
  'gksk.delete',
] as const;

/** 7 mã quyền Phân hệ 2 — Lưu trú & Tạm trú CSLT (Bộ Công An v1.5). */
export const CSLT_PERMISSIONS = [
  'cslt.view',
  'cslt.sync',
  'cslt.edit',
  'cslt.submit',
  'cslt.manual_confirm',
  'cslt.export',
  'cslt.delete',
] as const;

/** 5 mã quyền Hệ thống & Quản trị. */
export const SYSTEM_ADMIN_PERMISSIONS = [
  'system.check_connection',
  'system.config_gksk',
  'system.config_cslt',
  'users.manage',
  'roles.manage',
] as const;

/** Danh mục đầy đủ 17 mã quyền chuẩn của hệ thống (5 GKSK + 7 CSLT + 5 Hệ thống/Admin). */
export const ALL_PERMISSIONS = [
  ...GKSK_PERMISSIONS,
  ...CSLT_PERMISSIONS,
  ...SYSTEM_ADMIN_PERMISSIONS,
] as const;

export type GkskPermissionCode = (typeof GKSK_PERMISSIONS)[number];
export type CsltPermissionCode = (typeof CSLT_PERMISSIONS)[number];
export type SystemAdminPermissionCode = (typeof SYSTEM_ADMIN_PERMISSIONS)[number];
export type PermissionCode = (typeof ALL_PERMISSIONS)[number];

export type PermissionOverrideEffect = 'allow' | 'deny';
export type PermissionGroupKey = 'gksk' | 'cslt' | 'system';

export interface PermissionMeta {
  readonly code: PermissionCode;
  readonly group: PermissionGroupKey;
  readonly label: string;
  readonly description: string;
}

export interface PermissionGroupDefinition {
  readonly key: PermissionGroupKey;
  readonly label: string;
  readonly description: string;
  readonly permissions: readonly PermissionMeta[];
}

const ALL_PERMISSIONS_SET: ReadonlySet<string> = new Set<string>(ALL_PERMISSIONS);

/** Kiểm tra một giá trị bất kỳ có phải là 1 trong 17 `PermissionCode` chuẩn hay không. */
export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && ALL_PERMISSIONS_SET.has(value);
}

/** Bảng mô tả chi tiết tiếng Việt cho toàn bộ 17 mã quyền chuẩn. */
export const PERMISSION_META_BY_CODE: Readonly<Record<PermissionCode, PermissionMeta>> = {
  'gksk.view': {
    code: 'gksk.view',
    group: 'gksk',
    label: 'Xem danh sách & chi tiết GKSK',
    description:
      'Xem danh sách đối soát 4 tab, chi tiết 25 trường, xem & sao chép XML chỉ đọc và lịch sử đẩy cổng.',
  },
  'gksk.import': {
    code: 'gksk.import',
    group: 'gksk',
    label: 'Import Excel GKSK',
    description:
      'Tải biểu mẫu Excel GKSK, xem trước đối chiếu mã SO và lưu/ghi đè dữ liệu vào CSDL.',
  },
  'gksk.export': {
    code: 'gksk.export',
    group: 'gksk',
    label: 'Xuất XML / ZIP & Excel đối soát GKSK',
    description:
      'Tải file <SO>.xml lẻ, tải gói .zip nhiều XML và xuất file Excel đối soát 29 cột.',
  },
  'gksk.send': {
    code: 'gksk.send',
    group: 'gksk',
    label: 'Đẩy cổng Sở Y tế & tra trạng thái',
    description:
      'Đẩy lẻ hoặc đẩy hàng loạt giấy GKSK lên Cổng Sở Y tế Đồng Nai và tra lại trạng thái theo msg_id.',
  },
  'gksk.delete': {
    code: 'gksk.delete',
    group: 'gksk',
    label: 'Xóa giấy GKSK cục bộ',
    description: 'Xóa bản ghi giấy GKSK và lịch sử đẩy tương ứng khỏi CSDL nội bộ.',
  },
  'cslt.view': {
    code: 'cslt.view',
    group: 'cslt',
    label: 'Xem HSBA & kết nối CSLT',
    description:
      'Xem danh sách 6 tab Lưu trú CSLT, chi tiết HSBA, đăng nhập phiên CSLT cá nhân và kiểm tra kết nối HIS/CSLT.',
  },
  'cslt.sync': {
    code: 'cslt.sync',
    group: 'cslt',
    label: 'Kéo HSBA từ HIS / Import Excel CSLT',
    description:
      'Lấy hồ sơ bệnh án từ API HIS/C# hoặc tải biểu mẫu Excel CSLT, xem trước tránh lấy lại và lưu vào CSDL.',
  },
  'cslt.edit': {
    code: 'cslt.edit',
    group: 'cslt',
    label: 'Sửa nhanh HSBA & đặt ngày đi',
    description:
      'Chỉnh sửa nhanh trong Drawer đối với hồ sơ chưa đẩy thành công và đặt ngày đi dự kiến hàng loạt.',
  },
  'cslt.submit': {
    code: 'cslt.submit',
    group: 'cslt',
    label: 'Đẩy cổng BCA (Khai báo / TS / GH)',
    description:
      'Thực hiện quy trình gửi 2 bước lên Cổng CSLT Bộ Công An: Khai báo mới, Trả sớm (TS) và Gia hạn (GH).',
  },
  'cslt.manual_confirm': {
    code: 'cslt.manual_confirm',
    group: 'cslt',
    label: 'Xác nhận thủ công đã có trên cổng',
    description:
      'Đánh dấu hồ sơ đã nộp ngoài ứng dụng lên cổng BCA kèm ghi chú kiểm toán bắt buộc.',
  },
  'cslt.export': {
    code: 'cslt.export',
    group: 'cslt',
    label: 'Xuất Excel mẫu Cổng BCA & Đối soát',
    description:
      'Xuất biểu mẫu Excel chuẩn Cổng BCA (19 cột VN / 12 cột NNN) và file Excel đối soát nội bộ.',
  },
  'cslt.delete': {
    code: 'cslt.delete',
    group: 'cslt',
    label: 'Xóa HSBA CSLT cục bộ',
    description: 'Xóa cục bộ hồ sơ lưu trú chưa đẩy thành công khỏi CSDL nội bộ.',
  },
  'system.check_connection': {
    code: 'system.check_connection',
    group: 'system',
    label: 'Kiểm tra kết nối Sở Y tế & CSDL',
    description:
      'Thực hiện chẩn đoán kết nối 2 bước tới CSDL MSSQL và Cổng Sở Y tế Đồng Nai.',
  },
  'system.config_gksk': {
    code: 'system.config_gksk',
    group: 'system',
    label: 'Cấu hình nóng tài khoản CSYT (GKSK)',
    description:
      'Xem tóm tắt và cập nhật nóng thông tin kết nối tài khoản CSYT Sở Y tế trên máy chủ.',
  },
  'system.config_cslt': {
    code: 'system.config_cslt',
    group: 'system',
    label: 'Cấu hình nóng nguồn HIS & Cổng CSLT',
    description:
      'Xem tóm tắt và cập nhật nóng URL/API key nguồn HIS và khóa Basic Auth Cổng CSLT cấp máy chủ.',
  },
  'users.manage': {
    code: 'users.manage',
    group: 'system',
    label: 'Quản trị người dùng & phân quyền',
    description:
      'Tạo tài khoản, đặt lại mật khẩu, khóa/mở khóa tài khoản, gán nhóm quyền và ghi đè quyền cá nhân.',
  },
  'roles.manage': {
    code: 'roles.manage',
    group: 'system',
    label: 'Quản trị nhóm quyền',
    description: 'Xem, tạo mới, chỉnh sửa danh sách quyền và xóa các nhóm quyền tùy chỉnh.',
  },
};

/** Lấy nhãn tiếng Việt ngắn gọn của một mã quyền. */
export function getPermissionLabel(code: PermissionCode): string {
  return PERMISSION_META_BY_CODE[code].label;
}

/** 3 nhóm quyền hiển thị trên giao diện Ma trận phân quyền (`PermissionMatrix`). */
export const PERMISSION_GROUPS: readonly PermissionGroupDefinition[] = [
  {
    key: 'gksk',
    label: 'Phân hệ 1 — GKSK Lái xe (Sở Y tế Đồng Nai)',
    description: '5 quyền thao tác Import Excel, Xuất XML/ZIP, Đẩy cổng và Đối soát GKSK lái xe.',
    permissions: GKSK_PERMISSIONS.map((code) => PERMISSION_META_BY_CODE[code]),
  },
  {
    key: 'cslt',
    label: 'Phân hệ 2 — Lưu trú & Tạm trú CSLT (Bộ Công An)',
    description: '7 quyền thao tác kéo HIS/Excel, sửa nhanh, đẩy cổng BCA (Mới/TS/GH) và đối soát.',
    permissions: CSLT_PERMISSIONS.map((code) => PERMISSION_META_BY_CODE[code]),
  },
  {
    key: 'system',
    label: 'Hệ thống & Quản trị',
    description: '5 quyền chẩn đoán kết nối, cấu hình nóng máy chủ, quản trị tài khoản và nhóm quyền.',
    permissions: SYSTEM_ADMIN_PERMISSIONS.map((code) => PERMISSION_META_BY_CODE[code]),
  },
] as const;

/** Mã nhóm quản trị tối cao khóa cứng của hệ thống (`is_system = 1`). */
export const SUPER_ADMIN_ROLE_CODE = 'super_admin' as const;

/** Mẫu định dạng mã nhóm quyền hợp lệ (`[a-z0-9_]`, 2–64 ký tự — ARCHITECTURE.md §4.2). */
export const ROLE_CODE_REGEX = /^[a-z0-9_]{2,64}$/;

export function isValidRoleCode(code: string): boolean {
  return ROLE_CODE_REGEX.test(code);
}

/**
 * Phụ thuộc bắt buộc giữa các mã quyền (`ARCHITECTURE.md §4.2`):
 * - Mọi mã `gksk.*` khác `gksk.view` đều yêu cầu `gksk.view`.
 * - Mọi mã `cslt.*` khác `cslt.view` đều yêu cầu `cslt.view`.
 * - Các mã `system.*`, `users.manage`, `roles.manage` độc lập (không có phụ thuộc).
 */
export const PERMISSION_DEPENDENCIES: Readonly<
  Record<PermissionCode, readonly PermissionCode[]>
> = {
  'gksk.view': [],
  'gksk.import': ['gksk.view'],
  'gksk.export': ['gksk.view'],
  'gksk.send': ['gksk.view'],
  'gksk.delete': ['gksk.view'],
  'cslt.view': [],
  'cslt.sync': ['cslt.view'],
  'cslt.edit': ['cslt.view'],
  'cslt.submit': ['cslt.view'],
  'cslt.manual_confirm': ['cslt.view'],
  'cslt.export': ['cslt.view'],
  'cslt.delete': ['cslt.view'],
  'system.check_connection': [],
  'system.config_gksk': [],
  'system.config_cslt': [],
  'users.manage': [],
  'roles.manage': [],
};

export interface PermissionDependencyViolation {
  readonly permission: PermissionCode;
  readonly missingDependency: PermissionCode;
  readonly message: string;
}

/**
 * Kiểm tra tập quyền hiệu lực có thỏa mãn toàn bộ luật phụ thuộc `*.view` hay không.
 * Trả về mảng rỗng `[]` nếu hợp lệ, hoặc danh sách các vi phạm theo thứ tự chuẩn `ALL_PERMISSIONS`.
 */
export function validatePermissionDependencies(
  effectivePermissions: Iterable<PermissionCode | string>,
): PermissionDependencyViolation[] {
  const effectiveSet = new Set<PermissionCode>();
  for (const raw of effectivePermissions) {
    if (isPermissionCode(raw)) {
      effectiveSet.add(raw);
    }
  }

  const violations: PermissionDependencyViolation[] = [];
  for (const perm of ALL_PERMISSIONS) {
    if (!effectiveSet.has(perm)) {
      continue;
    }
    const requiredDeps = PERMISSION_DEPENDENCIES[perm];
    for (const dep of requiredDeps) {
      if (!effectiveSet.has(dep)) {
        violations.push({
          permission: perm,
          missingDependency: dep,
          message: `Quyền "${getPermissionLabel(perm)}" (${perm}) yêu cầu phải có quyền nền "${getPermissionLabel(dep)}" (${dep}).`,
        });
      }
    }
  }

  return violations;
}

export interface DefaultRoleSeed {
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly isSystem: boolean;
  readonly permissions: readonly PermissionCode[];
}

/**
 * 5 nhóm quyền mặc định được khởi tạo trong hệ thống (`ARCHITECTURE.md §4.1`):
 * - `super_admin` (`isSystem: true`): toàn bộ 17/17 quyền.
 * - `staff_all`: 12 quyền nghiệp vụ (5 GKSK + 7 CSLT).
 * - `gksk_staff`: 5 quyền GKSK.
 * - `cslt_staff`: 7 quyền CSLT.
 * - `viewer`: đúng 4 quyền chỉ xem & xuất đối soát (`gksk.view`, `gksk.export`, `cslt.view`, `cslt.export`).
 */
export const DEFAULT_ROLE_SEEDS: readonly DefaultRoleSeed[] = [
  {
    code: SUPER_ADMIN_ROLE_CODE,
    name: 'Quản trị hệ thống',
    description:
      'Nhóm quản trị tối cao của hệ thống (khóa cứng, luôn có đầy đủ 17/17 quyền).',
    isSystem: true,
    permissions: [...ALL_PERMISSIONS],
  },
  {
    code: 'staff_all',
    name: 'Nhân viên nghiệp vụ (GKSK + CSLT)',
    description:
      'Thực hiện trọn vẹn nghiệp vụ trên cả 2 phân hệ GKSK Lái xe và Lưu trú CSLT (không gồm quản trị hệ thống).',
    isSystem: false,
    permissions: [...GKSK_PERMISSIONS, ...CSLT_PERMISSIONS],
  },
  {
    code: 'gksk_staff',
    name: 'Nhân viên GKSK Lái xe',
    description:
      'Thực hiện nghiệp vụ Import Excel, Xuất XML/ZIP, Đẩy cổng Sở Y tế và Đối soát GKSK lái xe.',
    isSystem: false,
    permissions: [...GKSK_PERMISSIONS],
  },
  {
    code: 'cslt_staff',
    name: 'Nhân viên Lưu trú CSLT',
    description:
      'Thực hiện nghiệp vụ kéo HIS/Excel, sửa nhanh, đẩy cổng BCA (Mới/TS/GH), xác nhận thủ công và xuất Excel Lưu trú.',
    isSystem: false,
    permissions: [...CSLT_PERMISSIONS],
  },
  {
    code: 'viewer',
    name: 'Chỉ xem & Xuất đối soát',
    description:
      'Chỉ xem danh sách, chi tiết và xuất file đối soát trên cả 2 phân hệ GKSK & Lưu trú CSLT.',
    isSystem: false,
    permissions: ['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export'],
  },
] as const;
