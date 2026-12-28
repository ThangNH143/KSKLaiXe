import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  CSLT_PERMISSIONS,
  DEFAULT_ROLE_SEEDS,
  getPermissionLabel,
  GKSK_PERMISSIONS,
  hasAnyPermission,
  hasPermission,
  isPermissionCode,
  isSystemAdminPermissions,
  isValidRoleCode,
  PERMISSION_DEPENDENCIES,
  PERMISSION_GROUPS,
  PERMISSION_META_BY_CODE,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  SYSTEM_ADMIN_PERMISSIONS,
  validatePermissionDependencies,
  type PermissionCode,
} from '../index.js';

describe('@gksk/shared/rbac — Danh mục 17 quyền, Phụ thuộc *.view & Giải quyết quyền hiệu lực', () => {
  it('1. ALL_PERMISSIONS có đúng 17 mã quyền chuẩn không trùng lặp (5 GKSK + 7 CSLT + 5 Hệ thống/Admin)', () => {
    expect(GKSK_PERMISSIONS).toEqual([
      'gksk.view',
      'gksk.import',
      'gksk.export',
      'gksk.send',
      'gksk.delete',
    ]);
    expect(CSLT_PERMISSIONS).toEqual([
      'cslt.view',
      'cslt.sync',
      'cslt.edit',
      'cslt.submit',
      'cslt.manual_confirm',
      'cslt.export',
      'cslt.delete',
    ]);
    expect(SYSTEM_ADMIN_PERMISSIONS).toEqual([
      'system.check_connection',
      'system.config_gksk',
      'system.config_cslt',
      'users.manage',
      'roles.manage',
    ]);
    expect(ALL_PERMISSIONS).toHaveLength(17);
    expect(new Set(ALL_PERMISSIONS).size).toBe(17);
  });

  it('2. PERMISSION_GROUPS chia đúng 3 khối (gksk=5, cslt=7, system=5) và khớp 100% ALL_PERMISSIONS', () => {
    expect(PERMISSION_GROUPS.map((g) => g.key)).toEqual(['gksk', 'cslt', 'system']);
    expect(PERMISSION_GROUPS[0]?.permissions).toHaveLength(5);
    expect(PERMISSION_GROUPS[1]?.permissions).toHaveLength(7);
    expect(PERMISSION_GROUPS[2]?.permissions).toHaveLength(5);

    const flattened = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.code));
    expect(flattened).toEqual([...ALL_PERMISSIONS]);
  });

  it('3. Mọi mã quyền trong PERMISSION_META_BY_CODE đều có nhãn và mô tả tiếng Việt không rỗng', () => {
    for (const code of ALL_PERMISSIONS) {
      const meta = PERMISSION_META_BY_CODE[code];
      expect(meta.code).toBe(code);
      expect(meta.label.trim().length).toBeGreaterThan(3);
      expect(meta.description.trim().length).toBeGreaterThan(10);
      expect(getPermissionLabel(code)).toBe(meta.label);
    }
  });

  it('4. isPermissionCode nhận diện chính xác 17 mã hợp lệ và từ chối mã lạ / kiểu khác chuỗi', () => {
    for (const code of ALL_PERMISSIONS) {
      expect(isPermissionCode(code)).toBe(true);
    }
    expect(isPermissionCode('gksk.edit')).toBe(false);
    expect(isPermissionCode('cslt.admin')).toBe(false);
    expect(isPermissionCode('')).toBe(false);
    expect(isPermissionCode(null)).toBe(false);
    expect(isPermissionCode(123)).toBe(false);
  });

  it('5. SUPER_ADMIN_ROLE_CODE = "super_admin" và isValidRoleCode kiểm tra đúng [a-z0-9_]{2,64}', () => {
    expect(SUPER_ADMIN_ROLE_CODE).toBe('super_admin');
    expect(isValidRoleCode('super_admin')).toBe(true);
    expect(isValidRoleCode('staff_all')).toBe(true);
    expect(isValidRoleCode('khoa_noi_01')).toBe(true);
    expect(isValidRoleCode('ab')).toBe(true);
    expect(isValidRoleCode('a'.repeat(64))).toBe(true);

    expect(isValidRoleCode('a')).toBe(false);
    expect(isValidRoleCode('a'.repeat(65))).toBe(false);
    expect(isValidRoleCode('Admin_Role')).toBe(false);
    expect(isValidRoleCode('role-with-dash')).toBe(false);
    expect(isValidRoleCode('role space')).toBe(false);
  });

  it('6. DEFAULT_ROLE_SEEDS có đúng 5 nhóm mẫu: super_admin (17, isSystem=true), staff_all (12), gksk_staff (5), cslt_staff (7), viewer (4)', () => {
    expect(DEFAULT_ROLE_SEEDS.map((r) => r.code)).toEqual([
      'super_admin',
      'staff_all',
      'gksk_staff',
      'cslt_staff',
      'viewer',
    ]);

    const superAdmin = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'super_admin');
    expect(superAdmin?.isSystem).toBe(true);
    expect(superAdmin?.permissions).toEqual([...ALL_PERMISSIONS]);

    const staffAll = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'staff_all');
    expect(staffAll?.isSystem).toBe(false);
    expect(staffAll?.permissions).toHaveLength(12);
    expect(staffAll?.permissions).toEqual([...GKSK_PERMISSIONS, ...CSLT_PERMISSIONS]);

    const gkskStaff = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'gksk_staff');
    expect(gkskStaff?.isSystem).toBe(false);
    expect(gkskStaff?.permissions).toEqual([...GKSK_PERMISSIONS]);

    const csltStaff = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'cslt_staff');
    expect(csltStaff?.isSystem).toBe(false);
    expect(csltStaff?.permissions).toEqual([...CSLT_PERMISSIONS]);

    const viewer = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'viewer');
    expect(viewer?.isSystem).toBe(false);
    expect(viewer?.permissions).toEqual([
      'gksk.view',
      'gksk.export',
      'cslt.view',
      'cslt.export',
    ]);
  });

  it('7. PERMISSION_DEPENDENCIES khai báo mọi gksk.* khác cần gksk.view, mọi cslt.* khác cần cslt.view, system/admin không có phụ thuộc', () => {
    expect(PERMISSION_DEPENDENCIES['gksk.view']).toEqual([]);
    for (const code of ['gksk.import', 'gksk.export', 'gksk.send', 'gksk.delete'] as const) {
      expect(PERMISSION_DEPENDENCIES[code]).toEqual(['gksk.view']);
    }

    expect(PERMISSION_DEPENDENCIES['cslt.view']).toEqual([]);
    for (const code of [
      'cslt.sync',
      'cslt.edit',
      'cslt.submit',
      'cslt.manual_confirm',
      'cslt.export',
      'cslt.delete',
    ] as const) {
      expect(PERMISSION_DEPENDENCIES[code]).toEqual(['cslt.view']);
    }

    for (const code of SYSTEM_ADMIN_PERMISSIONS) {
      expect(PERMISSION_DEPENDENCIES[code]).toEqual([]);
    }
  });

  it('8. Toàn bộ 5 nhóm mẫu trong DEFAULT_ROLE_SEEDS đều thỏa mãn validatePermissionDependencies (0 vi phạm)', () => {
    for (const seed of DEFAULT_ROLE_SEEDS) {
      expect(validatePermissionDependencies(seed.permissions)).toEqual([]);
      expect(isValidRoleCode(seed.code)).toBe(true);
    }
  });

  it('9. validatePermissionDependencies trả mảng rỗng cho tập rỗng hoặc chỉ có quyền quản trị hệ thống', () => {
    expect(validatePermissionDependencies([])).toEqual([]);
    expect(
      validatePermissionDependencies(['users.manage', 'roles.manage', 'system.config_cslt']),
    ).toEqual([]);
  });

  it('10. validatePermissionDependencies phát hiện thiếu gksk.view khi có gksk.send / gksk.import', () => {
    const violations = validatePermissionDependencies(['gksk.send', 'gksk.import']);
    expect(violations.map((v) => ({ p: v.permission, dep: v.missingDependency }))).toEqual([
      { p: 'gksk.import', dep: 'gksk.view' },
      { p: 'gksk.send', dep: 'gksk.view' },
    ]);
    expect(violations[0]?.message).toContain('gksk.view');
  });

  it('11. validatePermissionDependencies phát hiện thiếu cslt.view khi có cslt.submit / cslt.edit', () => {
    const violations = validatePermissionDependencies([
      'gksk.view',
      'gksk.export',
      'cslt.edit',
      'cslt.submit',
    ]);
    expect(violations.map((v) => ({ p: v.permission, dep: v.missingDependency }))).toEqual([
      { p: 'cslt.edit', dep: 'cslt.view' },
      { p: 'cslt.submit', dep: 'cslt.view' },
    ]);
  });

  it('12. validatePermissionDependencies phát hiện vi phạm sau khi user bị deny gksk.view trên nhóm gksk_staff', () => {
    const effective = resolveEffectivePermissions({
      rolePermissions: GKSK_PERMISSIONS,
      overrides: [{ permissionCode: 'gksk.view', effect: 'deny' }],
    });
    const violations = validatePermissionDependencies(effective);
    expect(violations).toHaveLength(4);
    expect(violations.every((v) => v.missingDependency === 'gksk.view')).toBe(true);
  });

  it('13. resolveEffectivePermissions: khi isSuperAdmin === true luôn trả đủ 17/17 ALL_PERMISSIONS và bỏ qua mọi overrides deny', () => {
    const result = resolveEffectivePermissions({
      isSuperAdmin: true,
      rolePermissions: [],
      overrides: [
        { permissionCode: 'users.manage', effect: 'deny' },
        { permissionCode: 'gksk.delete', effect: 'deny' },
        { permissionCode: 'cslt.submit', effect: 'deny' },
      ],
    });
    expect(result).toEqual([...ALL_PERMISSIONS]);
  });

  it('14. resolveEffectivePermissions: trả về bản sao mảng mới (không làm thay đổi ALL_PERMISSIONS gốc khi mutate)', () => {
    const result = resolveEffectivePermissions({ isSuperAdmin: true });
    result.pop();
    expect(ALL_PERMISSIONS).toHaveLength(17);
  });

  it('15. resolveEffectivePermissions: user không có nhóm và không có ghi đè -> 0 quyền ([])', () => {
    expect(resolveEffectivePermissions({})).toEqual([]);
    expect(
      resolveEffectivePermissions({
        isSuperAdmin: false,
        rolePermissions: [],
        overrides: [],
      }),
    ).toEqual([]);
  });

  it('16. resolveEffectivePermissions: hợp (UNION) quyền từ nhiều nhóm truyền dạng mảng lồng nhau', () => {
    const result = resolveEffectivePermissions({
      rolePermissions: [
        ['gksk.view', 'gksk.export'],
        ['cslt.view', 'cslt.export'],
        ['gksk.view', 'system.check_connection'],
      ],
    });
    expect(result).toEqual([
      'gksk.view',
      'gksk.export',
      'cslt.view',
      'cslt.export',
      'system.check_connection',
    ]);
  });

  it('17. resolveEffectivePermissions: chấp nhận rolePermissions dạng danh sách phẳng hoặc Set<PermissionCode>', () => {
    const fromFlat = resolveEffectivePermissions({
      rolePermissions: ['cslt.submit', 'cslt.view'],
    });
    const fromSet = resolveEffectivePermissions({
      rolePermissions: new Set<PermissionCode>(['cslt.submit', 'cslt.view']),
    });
    // Luôn sắp xếp theo thứ tự chuẩn ALL_PERMISSIONS
    expect(fromFlat).toEqual(['cslt.view', 'cslt.submit']);
    expect(fromSet).toEqual(['cslt.view', 'cslt.submit']);
  });

  it('18. resolveEffectivePermissions: User Allow bổ sung thêm quyền ngoài nhóm', () => {
    const result = resolveEffectivePermissions({
      rolePermissions: [GKSK_PERMISSIONS],
      overrides: [
        { permissionCode: 'cslt.view', effect: 'allow' },
        { permissionCode: 'system.check_connection', effect: 'allow' },
      ],
    });
    expect(result).toEqual([
      ...GKSK_PERMISSIONS,
      'cslt.view',
      'system.check_connection',
    ]);
  });

  it('19. resolveEffectivePermissions: User Deny chặn quyền đã được cấp bởi một hoặc nhiều nhóm (Deny > Role Grants)', () => {
    const result = resolveEffectivePermissions({
      rolePermissions: [GKSK_PERMISSIONS, [...GKSK_PERMISSIONS, ...CSLT_PERMISSIONS]],
      overrides: [
        { permissionCode: 'gksk.delete', effect: 'deny' },
        { permissionCode: 'cslt.delete', effect: 'deny' },
      ],
    });
    expect(result).not.toContain('gksk.delete');
    expect(result).not.toContain('cslt.delete');
    expect(result).toHaveLength(10);
  });

  it('20. resolveEffectivePermissions: User Deny thắng cả User Allow cho cùng 1 mã quyền bất kể thứ tự (Deny > Allow)', () => {
    const allowThenDeny = resolveEffectivePermissions({
      rolePermissions: ['gksk.view'],
      overrides: [
        { permissionCode: 'gksk.send', effect: 'allow' },
        { permissionCode: 'gksk.send', effect: 'deny' },
      ],
    });
    const denyThenAllow = resolveEffectivePermissions({
      rolePermissions: ['gksk.view'],
      overrides: [
        { permissionCode: 'gksk.send', effect: 'deny' },
        { permissionCode: 'gksk.send', effect: 'allow' },
      ],
    });
    expect(allowThenDeny).toEqual(['gksk.view']);
    expect(denyThenAllow).toEqual(['gksk.view']);
  });

  it('21. resolveEffectivePermissions: kết hợp đồng thời nhiều Nhóm + Allow + Deny phức tạp', () => {
    const viewerSeed = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'viewer')!;
    const gkskSeed = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'gksk_staff')!;

    const result = resolveEffectivePermissions({
      isSuperAdmin: false,
      rolePermissions: [viewerSeed.permissions, gkskSeed.permissions],
      overrides: [
        { permissionCode: 'gksk.delete', effect: 'deny' },
        { permissionCode: 'cslt.export', effect: 'deny' },
        { permissionCode: 'cslt.sync', effect: 'allow' },
        { permissionCode: 'users.manage', effect: 'allow' },
      ],
    });

    expect(result).toEqual([
      'gksk.view',
      'gksk.import',
      'gksk.export',
      'gksk.send',
      'cslt.view',
      'cslt.sync',
      'users.manage',
    ]);
    expect(validatePermissionDependencies(result)).toEqual([]);
  });

  it('22. resolveEffectivePermissions: tự bỏ qua an toàn các mã quyền không hợp lệ trong rolePermissions và overrides', () => {
    const result = resolveEffectivePermissions({
      rolePermissions: ['gksk.view', 'unknown.perm'],
      overrides: [
        { permissionCode: 'invalid.code', effect: 'allow' },
        { permissionCode: 'cslt.view', effect: 'allow' },
      ],
    });
    expect(result).toEqual(['gksk.view', 'cslt.view']);
  });

  it('23. hasPermission kiểm tra chính xác trên mảng, Set và giá trị null/undefined', () => {
    const perms: PermissionCode[] = ['gksk.view', 'gksk.send'];
    expect(hasPermission(perms, 'gksk.view')).toBe(true);
    expect(hasPermission(new Set(perms), 'gksk.send')).toBe(true);
    expect(hasPermission(perms, 'gksk.delete')).toBe(false);
    expect(hasPermission(null, 'gksk.view')).toBe(false);
    expect(hasPermission(undefined, 'gksk.view')).toBe(false);
  });

  it('24. hasAnyPermission trả true khi có ít nhất 1 quyền khớp và false khi không khớp quyền nào', () => {
    const perms: PermissionCode[] = ['gksk.view', 'users.manage'];
    expect(hasAnyPermission(perms, ['roles.manage', 'users.manage'])).toBe(true);
    expect(hasAnyPermission(new Set(perms), ['cslt.view', 'roles.manage'])).toBe(false);
    expect(hasAnyPermission([], ['gksk.view'])).toBe(false);
    expect(hasAnyPermission(undefined, ['gksk.view'])).toBe(false);
  });

  it('25. isSystemAdminPermissions trả false cho tất cả 12 quyền nghiệp vụ (staff_all) và trả true cho từng quyền trong 5 quyền quản trị', () => {
    const staffAll = DEFAULT_ROLE_SEEDS.find((r) => r.code === 'staff_all')!;
    expect(isSystemAdminPermissions(staffAll.permissions)).toBe(false);
    expect(isSystemAdminPermissions([])).toBe(false);
    expect(isSystemAdminPermissions(null)).toBe(false);

    for (const adminPerm of SYSTEM_ADMIN_PERMISSIONS) {
      expect(isSystemAdminPermissions([adminPerm])).toBe(true);
      expect(isSystemAdminPermissions(['gksk.view', adminPerm])).toBe(true);
    }
  });

  it('26. Thứ tự kết quả của resolveEffectivePermissions luôn cố định theo ALL_PERMISSIONS dù đầu vào đảo lộn', () => {
    const reversed = [...ALL_PERMISSIONS].reverse();
    const resolved = resolveEffectivePermissions({
      rolePermissions: reversed,
    });
    expect(resolved).toEqual([...ALL_PERMISSIONS]);
  });
});
