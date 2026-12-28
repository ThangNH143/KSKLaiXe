import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_SEEDS,
  SUPER_ADMIN_ROLE_CODE,
} from '@gksk/shared';
import {
  createMssqlPool,
  createRepositories,
  runMigrations,
} from '../server/src/db/connection.js';
import type {
  DbRepositories,
  RoleWithPermissions,
  SafeUserRow,
} from '../server/src/db/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export interface ParsedSetUserCliArgs {
  username: string;
  password: string;
  fullName: string;
  superAdmin: boolean;
}

/**
 * Phân tích đối số dòng lệnh của `npm run user:set`:
 * Bắt buộc tách riêng các cờ bắt đầu bằng `--` (như `--super-admin`) khỏi `positionalArgs`
 * TRƯỚC khi đọc `username`, `password`, `fullName` để tuyệt đối không bao giờ lưu nhầm
 * `"--super-admin"` thành họ tên khi người dùng không nhập họ tên.
 */
export function parseSetUserCliArgs(
  rawArgs: readonly string[],
): ParsedSetUserCliArgs {
  const flags: string[] = [];
  const positionalArgs: string[] = [];

  for (const arg of rawArgs) {
    if (arg.startsWith('--')) {
      flags.push(arg.trim());
    } else {
      positionalArgs.push(arg);
    }
  }

  const supportedFlags = new Set<string>(['--super-admin']);
  for (const flag of flags) {
    if (!supportedFlags.has(flag)) {
      throw new Error(
        `Cờ tùy chọn không hợp lệ: "${flag}". Hiện tại chỉ hỗ trợ "--super-admin".`,
      );
    }
  }

  if (positionalArgs.length > 3) {
    throw new Error(
      `Quá nhiều tham số vị trí (${positionalArgs.length}). Vui lòng đặt họ tên trong dấu ngoặc kép "..." nếu có khoảng trắng.`,
    );
  }

  const username = (positionalArgs[0] ?? '').trim();
  const password = positionalArgs[1] ?? '';
  const fullName = (positionalArgs[2] ?? '').trim();
  const superAdmin = flags.includes('--super-admin');

  return {
    username,
    password,
    fullName,
    superAdmin,
  };
}

/**
 * Đảm bảo nhóm hệ thống `super_admin` (`is_system = 1`, đủ 17/17 `ALL_PERMISSIONS`) tồn tại,
 * gán nhóm `super_admin` cho `userId` (giữ nguyên các nhóm khác nếu có) và dọn sạch ghi đè cá nhân.
 */
export async function ensureSuperAdminRoleAndGrantUser(
  repos: DbRepositories,
  userId: number,
): Promise<RoleWithPermissions> {
  const seed = DEFAULT_ROLE_SEEDS.find(
    (item) => item.code === SUPER_ADMIN_ROLE_CODE,
  );
  const roleName = seed?.name ?? 'Quản trị hệ thống';
  const roleDesc =
    seed?.description ??
    'Nhóm quản trị tối cao của hệ thống (khóa cứng, luôn có đầy đủ 17/17 quyền).';

  let superAdminRole = await repos.roles.findByCode(SUPER_ADMIN_ROLE_CODE);
  if (!superAdminRole) {
    superAdminRole = await repos.roles.create({
      code: SUPER_ADMIN_ROLE_CODE,
      name: roleName,
      description: roleDesc,
      isSystem: true,
      permissions: ALL_PERMISSIONS,
    });
  } else if (
    !superAdminRole.isSystem ||
    superAdminRole.permissions.length !== ALL_PERMISSIONS.length
  ) {
    const updated = await repos.roles.update(superAdminRole.id, {
      isSystem: true,
      permissions: ALL_PERMISSIONS,
    });
    if (updated) {
      superAdminRole = updated;
    }
  }

  const currentAccess = await repos.roles.getUserAccess(userId);
  const mergedRoleIds = Array.from(
    new Set<number>([...currentAccess.roleIds, superAdminRole.id]),
  );
  await repos.roles.setUserRoles(userId, mergedRoleIds);

  if (currentAccess.overrides.length > 0) {
    await repos.roles.setUserPermissionOverrides(userId, []);
  }

  return (
    (await repos.roles.findById(superAdminRole.id)) ?? superAdminRole
  );
}

export async function applySetUserToRepos(
  repos: DbRepositories,
  parsed: ParsedSetUserCliArgs,
): Promise<{
  user: SafeUserRow;
  created: boolean;
  grantedSuperAdminRole: RoleWithPermissions | null;
}> {
  const passwordHash = await bcrypt.hash(parsed.password, 10);
  const result = await repos.users.upsertByUsername({
    username: parsed.username,
    passwordHash,
    ...(parsed.fullName ? { fullName: parsed.fullName } : {}),
    isActive: true,
  });

  let grantedSuperAdminRole: RoleWithPermissions | null = null;
  if (parsed.superAdmin) {
    grantedSuperAdminRole = await ensureSuperAdminRoleAndGrantUser(
      repos,
      result.row.id,
    );
  }

  return {
    user: result.row,
    created: result.created,
    grantedSuperAdminRole,
  };
}

async function main(): Promise<void> {
  dotenv.config({ path: path.join(ROOT_DIR, '.env') });

  let parsed: ParsedSetUserCliArgs;
  try {
    parsed = parseSetUserCliArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(
      `Lỗi tham số: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.stderr.write(
      'Cách dùng: npm run user:set -- <ten_dang_nhap> <mat_khau_moi> ["Họ và tên"] [--super-admin]\n',
    );
    process.exit(1);
  }

  const { username, password } = parsed;

  if (!username || !password) {
    process.stderr.write(
      'Cách dùng: npm run user:set -- <ten_dang_nhap> <mat_khau_moi> ["Họ và tên"] [--super-admin]\n' +
        'Ví dụ 1:   npm run user:set -- thangnh MatKhauMoi@2026 "Nguyễn Hoàng Thắng"\n' +
        'Ví dụ 2:   npm run user:set -- admin MatKhauMoi@2026 --super-admin\n',
    );
    process.exit(1);
  }

  if (username.length < 2 || username.length > 64) {
    process.stderr.write('Lỗi: Tên đăng nhập phải từ 2 đến 64 ký tự.\n');
    process.exit(1);
  }

  if (password.length < 6) {
    process.stderr.write('Lỗi: Mật khẩu phải có ít nhất 6 ký tự.\n');
    process.exit(1);
  }

  const host = (process.env.DB_HOST ?? '').trim();
  const port = Number.parseInt(process.env.DB_PORT ?? '1433', 10) || 1433;
  const user = (process.env.DB_USER ?? '').trim();
  const dbPassword = process.env.DB_PASSWORD ?? '';
  const name = (process.env.DB_NAME ?? '').trim();
  const encrypt =
    (process.env.DB_ENCRYPT ?? 'false').trim().toLowerCase() === 'true';
  const trustServerCert =
    (process.env.DB_TRUST_SERVER_CERT ?? 'true').trim().toLowerCase() !==
    'false';

  if (!host || !user || !dbPassword || !name) {
    process.stderr.write(
      'Lỗi: Thiếu cấu hình kết nối MSSQL (DB_HOST, DB_USER, DB_PASSWORD, DB_NAME) trong file .env.\n',
    );
    process.exit(1);
  }

  process.stdout.write(
    `[user:set] Đang kết nối MSSQL tại ${host}:${port} (DB=${name})...\n`,
  );
  const pool = await createMssqlPool({
    host,
    port,
    user,
    dbPassword,
    name,
    encrypt,
    trustServerCert,
  });

  try {
    await runMigrations(pool);
    const repos = createRepositories(pool);
    const outcome = await applySetUserToRepos(repos, parsed);

    process.stdout.write(
      `[user:set] ${outcome.created ? 'ĐÃ TẠO MỚI' : 'ĐÃ CẬP NHẬT MẬT KHẨU'} tài khoản "${outcome.user.username}" (ID=${outcome.user.id}, Họ tên="${outcome.user.fullName}", Trạng thái=Hoạt động) trong bảng dbo.gksk_users.\n`,
    );
    if (outcome.grantedSuperAdminRole) {
      process.stdout.write(
        `[user:set] ĐÃ CẤP QUYỀN CỨU HỘ "${outcome.grantedSuperAdminRole.code}" (${outcome.grantedSuperAdminRole.permissions.length}/17 quyền) cho tài khoản "${outcome.user.username}".\n`,
      );
    }
    process.stdout.write(
      `[user:set] Bạn có thể mở trình duyệt và đăng nhập ngay bằng tài khoản "${outcome.user.username}" (không cần khởi động lại NSSM/Server).\n`,
    );
  } finally {
    await pool.close();
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  main().catch((err) => {
    process.stderr.write(
      `[user:set] LỖI: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    process.exit(1);
  });
}
