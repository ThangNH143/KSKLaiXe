import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_PERMISSIONS,
  CSLT_PERMISSIONS,
  GKSK_PERMISSIONS,
  type PermissionCode,
} from '@gksk/shared';
import { ApiError, type RoleItem, type SafeUserItem } from '../../api';
import { PermissionMatrix } from './PermissionMatrix';
import { formatRbacErrorMessage } from './rbacUiHelpers';
import { RolesAdminTab } from './RolesAdminTab';
import { UserPermissionsModal } from './UserPermissionsModal';
import { SystemAdminModal } from '../SystemAdminModal';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const DEFAULT_ROLES: RoleItem[] = [
  {
    id: 1,
    code: 'super_admin',
    name: 'Quản trị hệ thống',
    description: 'Nhóm tối cao khóa cứng.',
    isSystem: true,
    permissions: [...ALL_PERMISSIONS],
    userCount: 1,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    id: 2,
    code: 'staff_all',
    name: 'Nhân viên nghiệp vụ (GKSK + CSLT)',
    description: '12 quyền nghiệp vụ.',
    isSystem: false,
    permissions: [...GKSK_PERMISSIONS, ...CSLT_PERMISSIONS],
    userCount: 0,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    id: 3,
    code: 'gksk_staff',
    name: 'Nhân viên GKSK Lái xe',
    description: '5 quyền GKSK.',
    isSystem: false,
    permissions: [...GKSK_PERMISSIONS],
    userCount: 2,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    id: 4,
    code: 'cslt_staff',
    name: 'Nhân viên Lưu trú CSLT',
    description: '7 quyền CSLT.',
    isSystem: false,
    permissions: [...CSLT_PERMISSIONS],
    userCount: 1,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
  {
    id: 5,
    code: 'viewer',
    name: 'Chỉ xem & Xuất đối soát',
    description: '4 quyền chỉ xem & xuất.',
    isSystem: false,
    permissions: ['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export'],
    userCount: 0,
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
  },
];

describe('RBAC-S3 — PermissionMatrix, RolesAdminTab, UserPermissionsModal & SystemAdminModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. PermissionMatrix (mode role): tự tick *.view khi tick quyền khác và tự bỏ quyền phụ thuộc khi bỏ *.view', () => {
    let current: PermissionCode[] = [];
    const onChange = vi.fn((next: PermissionCode[]) => {
      current = next;
    });

    const { rerender } = render(
      <PermissionMatrix
        mode="role"
        selectedPermissions={current}
        onChange={onChange}
      />,
    );

    // Tick gksk.send -> tự tick kèm gksk.view
    fireEvent.click(screen.getByTestId('perm-matrix-check-gksk.send'));
    expect(current).toEqual(['gksk.view', 'gksk.send']);

    rerender(
      <PermissionMatrix
        mode="role"
        selectedPermissions={current}
        onChange={onChange}
      />,
    );

    // Tick thêm cslt.submit -> tự tick kèm cslt.view
    fireEvent.click(screen.getByTestId('perm-matrix-check-cslt.submit'));
    expect(current).toEqual([
      'gksk.view',
      'gksk.send',
      'cslt.view',
      'cslt.submit',
    ]);

    rerender(
      <PermissionMatrix
        mode="role"
        selectedPermissions={current}
        onChange={onChange}
      />,
    );

    // Bỏ gksk.view -> tự bỏ gksk.send (nhưng giữ cslt.*)
    fireEvent.click(screen.getByTestId('perm-matrix-check-gksk.view'));
    expect(current).toEqual(['cslt.view', 'cslt.submit']);
  });

  it('2. formatRbacErrorMessage trả thông báo tiếng Việt rõ ràng cho đủ 4 mã lỗi trọng tâm RBAC', () => {
    expect(
      formatRbacErrorMessage(
        new ApiError(400, 'PERMISSION_DEPENDENCY_VIOLATION', ''),
        'fallback',
      ),
    ).toContain('phụ thuộc quyền');
    expect(
      formatRbacErrorMessage(
        new ApiError(400, 'CANNOT_REVOKE_OWN_ADMIN', ''),
        'fallback',
      ),
    ).toContain('mất quyền quản trị');
    expect(
      formatRbacErrorMessage(
        new ApiError(409, 'ROLE_IN_USE', ''),
        'fallback',
      ),
    ).toContain('đang có thành viên');
    expect(
      formatRbacErrorMessage(
        new ApiError(403, 'PRIVILEGE_ESCALATION_DENIED', ''),
        'fallback',
      ),
    ).toContain('chống leo thang đặc quyền');
  });

  it('3. RolesAdminTab: hiển thị 5 nhóm mặc định, khóa sửa/xóa super_admin, tạo nhóm mới, xác nhận xóa inline và hiển thị lỗi ROLE_IN_USE', async () => {
    const store = DEFAULT_ROLES.map((r) => ({ ...r }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url === '/api/roles' && method === 'GET') {
        return jsonResponse({ items: store }, 200);
      }
      if (url === '/api/roles' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          code: string;
          name: string;
          description?: string;
          permissions: PermissionCode[];
        };
        const created: RoleItem = {
          id: 99,
          code: body.code,
          name: body.name,
          description: body.description ?? '',
          isSystem: false,
          permissions: body.permissions,
          userCount: 0,
          createdAt: '2026-12-28T01:00:00.000Z',
          updatedAt: '2026-12-28T01:00:00.000Z',
        };
        store.push(created);
        return jsonResponse({ role: created }, 201);
      }
      if (url === '/api/roles/3' && method === 'DELETE') {
        return jsonResponse(
          {
            error: {
              code: 'ROLE_IN_USE',
              message:
                'Không thể xóa nhóm quyền "Nhân viên GKSK Lái xe" (gksk_staff) vì đang có 2 tài khoản thuộc nhóm này.',
            },
          },
          409,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    render(
      <RolesAdminTab
        actorIsSuperAdmin={true}
        actorPermissions={[...ALL_PERMISSIONS]}
      />,
    );

    await screen.findByTestId('roles-table');
    expect(screen.getByTestId('role-row-super_admin')).toBeInTheDocument();
    expect(
      screen.getByTestId('role-system-badge-super_admin'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('edit-role-btn-super_admin'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('delete-role-btn-super_admin'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('view-role-btn-super_admin')).toBeInTheDocument();

    // Thử xóa nhóm đang có thành viên -> hộp xác nhận inline -> báo lỗi 409 ROLE_IN_USE rõ ràng
    fireEvent.click(screen.getByTestId('delete-role-btn-gksk_staff'));
    expect(screen.getByTestId('role-delete-confirm-box')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-delete-role-btn'));
    expect(await screen.findByTestId('roles-admin-error')).toHaveTextContent(
      'đang có 2 tài khoản',
    );

    // Tạo nhóm quyền tùy chỉnh mới: tick gksk.export -> tự động tick gksk.view
    fireEvent.click(screen.getByTestId('create-role-btn'));
    fireEvent.change(screen.getByTestId('role-code-input'), {
      target: { value: 'gksk_audit' },
    });
    fireEvent.change(screen.getByTestId('role-name-input'), {
      target: { value: 'Đối soát GKSK' },
    });
    fireEvent.click(screen.getByTestId('role-perm-matrix-check-gksk.export'));
    expect(
      screen.getByTestId('role-perm-matrix-check-gksk.view'),
    ).toBeChecked();
    fireEvent.click(screen.getByTestId('save-role-btn'));

    expect(await screen.findByTestId('roles-admin-notice')).toHaveTextContent(
      'gksk_audit',
    );
    expect(screen.getByTestId('role-row-gksk_audit')).toBeInTheDocument();
  });

  it('4. UserPermissionsModal: chọn nhiều nhóm + ghi đè 3 trạng thái Allow/Deny + xem trước hiệu lực; khóa ghi đè trên super_admin & .env break-glass', async () => {
    let savedPayload: unknown = null;
    const regularUser: SafeUserItem = {
      id: 10,
      username: 'staff_mix',
      fullName: 'TEST Nhan vien Mix',
      isActive: true,
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
    };
    const envAdminUser: SafeUserItem = {
      id: 1,
      username: 'admin',
      fullName: 'ENV Super Admin',
      isActive: true,
      isSuperAdmin: true,
      isEnvBreakGlass: true,
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/users/10/permissions' && (!init?.method || init.method === 'GET')) {
        return jsonResponse(
          {
            user: regularUser,
            roleIds: [3], // gksk_staff (5 quyền)
            roles: [DEFAULT_ROLES[2]!],
            overrides: [],
            effectivePermissions: [...GKSK_PERMISSIONS],
            isSuperAdmin: false,
            isEnvBreakGlass: false,
          },
          200,
        );
      }
      if (url === '/api/users/10/permissions' && init?.method === 'PUT') {
        savedPayload = JSON.parse(String(init.body ?? '{}'));
        return jsonResponse(
          {
            user: regularUser,
            roleIds: [3],
            roles: [DEFAULT_ROLES[2]!],
            overrides: [
              { permissionCode: 'gksk.delete', effect: 'deny' },
              { permissionCode: 'cslt.view', effect: 'allow' },
              { permissionCode: 'cslt.export', effect: 'allow' },
            ],
            effectivePermissions: [
              'gksk.view',
              'gksk.import',
              'gksk.export',
              'gksk.send',
              'cslt.view',
              'cslt.export',
            ],
            isSuperAdmin: false,
            isEnvBreakGlass: false,
          },
          200,
        );
      }
      if (url === '/api/users/1/permissions') {
        return jsonResponse(
          {
            user: envAdminUser,
            roleIds: [1],
            roles: [DEFAULT_ROLES[0]!],
            overrides: [],
            effectivePermissions: [...ALL_PERMISSIONS],
            isSuperAdmin: true,
            isEnvBreakGlass: true,
          },
          200,
        );
      }
      return jsonResponse({ ok: true }, 200);
    });

    const onSaved = vi.fn();
    const { rerender } = render(
      <UserPermissionsModal
        userId={10}
        allRoles={DEFAULT_ROLES}
        actorIsSuperAdmin={true}
        actorPermissions={[...ALL_PERMISSIONS]}
        currentUsername="admin"
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await screen.findByTestId('user-perms-roles-section');
    expect(
      screen.getByTestId('user-perms-effective-count'),
    ).toHaveTextContent('5/17');

    // Deny gksk.delete (có từ nhóm gksk_staff)
    fireEvent.click(screen.getByTestId('user-override-matrix-deny-gksk.delete'));
    // Allow cslt.export -> tự động Allow kèm cslt.view!
    fireEvent.click(screen.getByTestId('user-override-matrix-allow-cslt.export'));

    expect(
      screen.getByTestId('user-perms-effective-count'),
    ).toHaveTextContent('6/17');
    expect(
      screen.getByTestId('effective-chip-gksk.delete'),
    ).toHaveTextContent('Chặn (Deny)');
    expect(
      screen.getByTestId('effective-chip-cslt.view'),
    ).toHaveTextContent('+ Allow');
    expect(
      screen.getByTestId('effective-chip-cslt.export'),
    ).toHaveTextContent('+ Allow');

    fireEvent.click(screen.getByTestId('save-user-perms-btn'));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(savedPayload).toEqual({
      roleIds: [3],
      overrides: [
        { permissionCode: 'gksk.delete', effect: 'deny' },
        { permissionCode: 'cslt.view', effect: 'allow' },
        { permissionCode: 'cslt.export', effect: 'allow' },
      ],
    });

    // Mở cho tài khoản dự phòng .env (super_admin) -> ẩn/khóa ghi đè & hiện ghi chú đặc biệt
    rerender(
      <UserPermissionsModal
        userId={1}
        allRoles={DEFAULT_ROLES}
        actorIsSuperAdmin={true}
        actorPermissions={[...ALL_PERMISSIONS]}
        currentUsername="admin"
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    expect(
      await screen.findByTestId('user-perms-env-breakglass-notice'),
    ).toHaveTextContent('super_admin (tài khoản dự phòng .env)');
    expect(
      screen.getByTestId('user-perms-superadmin-overrides-locked'),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('user-override-matrix'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('save-user-perms-btn')).toBeDisabled();
  });

  it('5. SystemAdminModal: tách độc lập 3 khối trong tab Kết nối và Admin phụ chỉ có users.manage bị khóa thao tác trên super_admin', async () => {
    const usersList: SafeUserItem[] = [
      {
        id: 1,
        username: 'admin',
        fullName: 'ENV Admin',
        isActive: true,
        roles: [{ id: 1, code: 'super_admin', name: 'Quản trị hệ thống' }],
        overrideCount: 0,
        isSuperAdmin: true,
        isEnvBreakGlass: true,
        createdAt: '2026-12-28T00:00:00.000Z',
        updatedAt: '2026-12-28T00:00:00.000Z',
      },
      {
        id: 2,
        username: 'nv_moi',
        fullName: 'TEST Nhan vien moi',
        isActive: true,
        roles: [],
        overrideCount: 0,
        isSuperAdmin: false,
        isEnvBreakGlass: false,
        createdAt: '2026-12-28T00:00:00.000Z',
        updatedAt: '2026-12-28T00:00:00.000Z',
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/users') {
        return jsonResponse({ items: usersList }, 200);
      }
      if (url === '/api/roles') {
        return jsonResponse({ items: DEFAULT_ROLES }, 200);
      }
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
      return jsonResponse({ ok: true }, 200);
    });

    // Trường hợp A: chỉ có system.config_gksk -> chỉ thấy khối CSYT, ẩn khối Check DB/SYT & CSLT
    const { rerender } = render(
      <SystemAdminModal
        open={true}
        onClose={vi.fn()}
        config={null}
        currentUser={{ username: 'cfg_gksk_only' }}
        permissions={['system.config_gksk']}
        isSuperAdmin={false}
      />,
    );

    expect(await screen.findByTestId('csyt-config-form')).toBeInTheDocument();
    expect(
      screen.queryByTestId('sys-block-check-connection'),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('cslt-config-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-users')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-roles')).not.toBeInTheDocument();

    // Trường hợp B: Admin phụ chỉ có users.manage -> chỉ thấy tab users & password, khóa thao tác trên super_admin
    rerender(
      <SystemAdminModal
        open={true}
        onClose={vi.fn()}
        config={null}
        currentUser={{ username: 'sub_admin' }}
        permissions={['users.manage']}
        isSuperAdmin={false}
      />,
    );

    await screen.findByTestId('users-table');
    expect(screen.queryByTestId('sys-tab-connection')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sys-tab-roles')).not.toBeInTheDocument();
    expect(screen.getByTestId('sys-tab-users')).toBeInTheDocument();
    expect(screen.getByTestId('sys-tab-password')).toBeInTheDocument();

    // Dòng admin (.env break-glass) hiện badge đặc biệt & bị khóa toàn bộ nút thao tác đối với Admin phụ
    expect(
      screen.getByTestId('env-break-glass-badge-admin'),
    ).toHaveTextContent('super_admin (tài khoản dự phòng .env)');
    expect(screen.getByTestId('user-locked-badge-admin')).toBeInTheDocument();
    expect(screen.getByTestId('open-user-perms-btn-admin')).toBeDisabled();
    expect(screen.getByTestId('open-reset-btn-admin')).toBeDisabled();
    expect(screen.getByTestId('toggle-status-btn-admin')).toBeDisabled();

    // Dòng nv_moi (0 quyền) không bị khóa -> Admin phụ vẫn bấm được Phân quyền
    expect(screen.getByTestId('open-user-perms-btn-nv_moi')).toBeEnabled();
  });
});
