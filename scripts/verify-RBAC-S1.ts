import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_PERMISSIONS,
  CSLT_PERMISSIONS,
  DEFAULT_ROLE_SEEDS,
  GKSK_PERMISSIONS,
  hasAnyPermission,
  hasPermission,
  isSystemAdminPermissions,
  PERMISSION_DEPENDENCIES,
  PERMISSION_GROUPS,
  resolveEffectivePermissions,
  SUPER_ADMIN_ROLE_CODE,
  SYSTEM_ADMIN_PERMISSIONS,
  validatePermissionDependencies,
} from '../packages/shared/src/index.js';
import {
  createRepositories,
  resolveDefaultMigrationsDir,
  runMigrations,
} from '../server/src/db/connection.js';
import { InMemoryRepositories } from '../server/src/db/inMemoryRepo.js';
import {
  GKSK_TABLE_NAMES,
  type DbRepositories,
} from '../server/src/db/types.js';
import {
  applySetUserToRepos,
  parseSetUserCliArgs,
} from './set-user.js';
import {
  createStatefulMssqlPoolEmulator,
  runMssqlIntegrationSuite,
} from './test-mssql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'RBAC-S1');
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const CATALOG_JSON_PATH = path.join(EVIDENCE_DIR, 'rbac-catalog-and-seeds.json');

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`[verify-RBAC-S1] FAILED: ${message}`);
  }
}

async function verifyRepositoryContract(
  label: string,
  repo: DbRepositories,
): Promise<string> {
  for (const seed of DEFAULT_ROLE_SEEDS) {
    await repo.roles.create({
      code: seed.code,
      name: seed.name,
      description: seed.description,
      isSystem: seed.isSystem,
      permissions: seed.permissions,
    });
  }

  const allRoles = await repo.roles.list();
  assert(
    allRoles.length === 5,
    `${label}: phải tạo đủ 5 nhóm mẫu DEFAULT_ROLE_SEEDS`,
  );

  let duplicateRejected = false;
  try {
    await repo.roles.create({ code: 'SUPER_ADMIN', name: 'Trùng mã' });
  } catch {
    duplicateRejected = true;
  }
  assert(duplicateRejected, `${label}: trùng mã code nhóm phải bị chặn`);

  const customRole = await repo.roles.create({
    code: 'test_custom_role',
    name: 'Nhóm Tùy chỉnh TEST',
    permissions: ['cslt.view', 'cslt.submit'],
  });
  await repo.roles.setRolePermissions(customRole.id, [
    'cslt.view',
    'cslt.edit',
    'cslt.submit',
  ]);

  const u1 = await repo.users.upsertByUsername({
    username: 'test_staff_01',
    passwordHash: '$2b$10$verifyhash1',
    fullName: 'TEST NHAN VIEN 01',
    isActive: true,
  });
  const u2 = await repo.users.upsertByUsername({
    username: 'test_admin_inactive',
    passwordHash: '$2b$10$verifyhash2',
    fullName: 'TEST ADMIN INACTIVE',
    isActive: false,
  });
  const u3 = await repo.users.upsertByUsername({
    username: 'test_admin_active',
    passwordHash: '$2b$10$verifyhash3',
    fullName: 'TEST ADMIN ACTIVE',
    isActive: true,
  });

  const superRole = (await repo.roles.findByCode(SUPER_ADMIN_ROLE_CODE))!;
  const gkskRole = (await repo.roles.findByCode('gksk_staff'))!;

  await repo.roles.setUserRoles(u1.row.id, [gkskRole.id, customRole.id]);
  await repo.roles.setUserPermissionOverrides(u1.row.id, [
    { permissionCode: 'gksk.delete', effect: 'deny' },
    { permissionCode: 'system.check_connection', effect: 'allow' },
  ]);
  await repo.roles.setUserRoles(u2.row.id, [superRole.id]);
  await repo.roles.setUserRoles(u3.row.id, [superRole.id]);

  assert(
    (await repo.roles.countUsersInRole(superRole.id)) === 2,
    `${label}: countUsersInRole(super_admin) phải bằng 2`,
  );
  assert(
    (await repo.roles.countActiveUsersWithRoleCode(SUPER_ADMIN_ROLE_CODE)) === 1,
    `${label}: countActiveUsersWithRoleCode(super_admin) chỉ đếm tài khoản active (=1)`,
  );

  const u1Access = await repo.roles.getUserAccess(u1.row.id);
  const effectiveU1 = resolveEffectivePermissions({
    isSuperAdmin: u1Access.roles.some((r) => r.code === SUPER_ADMIN_ROLE_CODE),
    rolePermissions: u1Access.roles.map((r) => r.permissions),
    overrides: u1Access.overrides,
  });
  assert(
    !effectiveU1.includes('gksk.delete') &&
      effectiveU1.includes('system.check_connection') &&
      effectiveU1.includes('cslt.edit'),
    `${label}: kết hợp Role + Allow + Deny trên u1 phải chính xác`,
  );

  // ON DELETE CASCADE khi xóa Role
  assert(
    (await repo.roles.deleteById(customRole.id)) === true,
    `${label}: xóa customRole thành công`,
  );
  const afterRoleDelete = await repo.roles.getUserAccess(u1.row.id);
  assert(
    afterRoleDelete.roleIds.length === 1 &&
      afterRoleDelete.roleIds[0] === gkskRole.id,
    `${label}: ON DELETE CASCADE khi xóa role phải gỡ khỏi gksk_user_roles`,
  );

  // ON DELETE CASCADE khi xóa User
  assert(
    (await repo.users.deleteById(u1.row.id)) === true,
    `${label}: xóa user u1 thành công`,
  );
  const afterUserDelete = await repo.roles.getUserAccess(u1.row.id);
  assert(
    afterUserDelete.roleIds.length === 0 &&
      afterUserDelete.overrides.length === 0 &&
      (await repo.roles.countUsersInRole(gkskRole.id)) === 0,
    `${label}: ON DELETE CASCADE khi xóa user phải dọn sạch gksk_user_roles & gksk_user_permissions`,
  );

  // Migration marker
  assert(
    (await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')) === false,
    `${label}: trước khi đánh dấu chưa có rbac_bootstrap_v1`,
  );
  assert(
    (await repo.roles.markMigrationApplied('rbac_bootstrap_v1')) === true,
    `${label}: lần đầu đánh dấu rbac_bootstrap_v1 trả true`,
  );
  assert(
    (await repo.roles.hasMigrationMarker('rbac_bootstrap_v1')) === true &&
      (await repo.roles.markMigrationApplied('rbac_bootstrap_v1')) === false,
    `${label}: lần gọi thứ 2 markMigrationApplied idempotent trả false`,
  );

  return `PASS (${label}: 5 seeds + custom CRUD + multi-role/override + ON DELETE CASCADE role/user + rbac_bootstrap_v1 marker)`;
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];

  lines.push('================================================================================');
  lines.push('BIÊN BẢN KIỂM CHỨNG ĐỘC LẬP BƯỚC RBAC-S1 — GKSKLaiXe v1.3');
  lines.push('Shared RBAC Catalog, Migration 004_rbac.sql (12 bảng gksk_*),');
  lines.push('Repository Parity (InMemory / MSSQL) & CLI --super-admin');
  lines.push(`Thời điểm chạy: ${new Date().toISOString()}`);
  lines.push('================================================================================');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 1. Kiểm chứng Shared RBAC Catalog & PERMISSION_DEPENDENCIES
  // ---------------------------------------------------------------------------
  lines.push('[1/6] Kiểm chứng @gksk/shared/rbac (17 mã quyền, 5 nhóm mặc định, phụ thuộc *.view)');
  assert(ALL_PERMISSIONS.length === 17, 'ALL_PERMISSIONS phải có đúng 17 mã quyền');
  assert(
    GKSK_PERMISSIONS.length === 5 &&
      CSLT_PERMISSIONS.length === 7 &&
      SYSTEM_ADMIN_PERMISSIONS.length === 5,
    'Phân bổ mã quyền phải đúng 5 GKSK + 7 CSLT + 5 Hệ thống/Admin',
  );
  assert(PERMISSION_GROUPS.length === 3, 'PERMISSION_GROUPS phải có đúng 3 nhóm');
  assert(SUPER_ADMIN_ROLE_CODE === 'super_admin', 'SUPER_ADMIN_ROLE_CODE = super_admin');
  assert(DEFAULT_ROLE_SEEDS.length === 5, 'DEFAULT_ROLE_SEEDS phải có đúng 5 nhóm mẫu');

  const viewerSeed = DEFAULT_ROLE_SEEDS.find((s) => s.code === 'viewer');
  assert(
    JSON.stringify(viewerSeed?.permissions) ===
      JSON.stringify(['gksk.view', 'gksk.export', 'cslt.view', 'cslt.export']),
    'Nhóm viewer phải có đúng 4 quyền [gksk.view, gksk.export, cslt.view, cslt.export]',
  );

  for (const seed of DEFAULT_ROLE_SEEDS) {
    const depViolations = validatePermissionDependencies(seed.permissions);
    assert(
      depViolations.length === 0,
      `Nhóm mẫu ${seed.code} vi phạm phụ thuộc quyền: ${JSON.stringify(depViolations)}`,
    );
  }

  const badViolations = validatePermissionDependencies(['gksk.send', 'cslt.submit']);
  assert(
    badViolations.length === 2 &&
      badViolations[0]?.missingDependency === 'gksk.view' &&
      badViolations[1]?.missingDependency === 'cslt.view',
    'validatePermissionDependencies phải bắt đúng thiếu gksk.view và cslt.view',
  );

  for (const group of PERMISSION_GROUPS) {
    lines.push(`  - [${group.key.toUpperCase()}] ${group.label} (${group.permissions.length} quyền):`);
    for (const p of group.permissions) {
      const deps = PERMISSION_DEPENDENCIES[p.code];
      const depNote = deps.length > 0 ? ` (cần: ${deps.join(', ')})` : ' (độc lập)';
      lines.push(`      • ${p.code.padEnd(24)} -> ${p.label}${depNote}`);
    }
  }
  lines.push('  - 5 nhóm mặc định (DEFAULT_ROLE_SEEDS — 100% thỏa phụ thuộc *.view):');
  for (const seed of DEFAULT_ROLE_SEEDS) {
    lines.push(
      `      • ${seed.code.padEnd(14)} | isSystem=${String(seed.isSystem).padEnd(5)} | ${String(seed.permissions.length).padStart(2)} quyền | [${seed.permissions.join(', ')}]`,
    );
  }
  lines.push('  => PASS [1/6]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 2. Kiểm chứng resolveEffectivePermissions (isSuperAdmin & Deny > Allow > Role)
  // ---------------------------------------------------------------------------
  lines.push('[2/6] Kiểm chứng công thức giải quyết quyền hiệu lực (User Deny > User Allow > Role Grants)');
  const superResolved = resolveEffectivePermissions({
    isSuperAdmin: true,
    rolePermissions: [],
    overrides: [{ permissionCode: 'users.manage', effect: 'deny' }],
  });
  assert(
    superResolved.length === 17,
    'isSuperAdmin=true phải trả thẳng 17/17 quyền và bỏ qua overrides',
  );

  const complexResolved = resolveEffectivePermissions({
    isSuperAdmin: false,
    rolePermissions: [
      ['gksk.view', 'gksk.export', 'gksk.delete'],
      ['cslt.view', 'cslt.export'],
    ],
    overrides: [
      { permissionCode: 'gksk.delete', effect: 'deny' },
      { permissionCode: 'gksk.send', effect: 'allow' },
      { permissionCode: 'cslt.submit', effect: 'allow' },
      { permissionCode: 'cslt.submit', effect: 'deny' },
    ],
  });
  assert(
    JSON.stringify(complexResolved) ===
      JSON.stringify([
        'gksk.view',
        'gksk.export',
        'gksk.send',
        'cslt.view',
        'cslt.export',
      ]),
    `Thứ tự ưu tiên Deny > Allow > Role sai: ${JSON.stringify(complexResolved)}`,
  );
  assert(
    hasPermission(complexResolved, 'gksk.send') &&
      !hasPermission(complexResolved, 'gksk.delete') &&
      hasAnyPermission(complexResolved, ['roles.manage', 'cslt.export']) &&
      !isSystemAdminPermissions(complexResolved) &&
      isSystemAdminPermissions(['users.manage']),
    'Các hàm hasPermission, hasAnyPermission, isSystemAdminPermissions phải chính xác',
  );
  lines.push(`  - isSuperAdmin=true (có deny users.manage): ${superResolved.length}/17 quyền`);
  lines.push(`  - User thường (Role + Allow - Deny):        [${complexResolved.join(', ')}]`);
  lines.push('  => PASS [2/6]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 3. Quét tĩnh SQL migrations (001..004) & mssqlRepo.ts
  // ---------------------------------------------------------------------------
  lines.push('[3/6] Quét tĩnh an toàn CSDL MSSQL (001..004, mssqlRepo.ts, connection.ts)');
  const migrationsDir = resolveDefaultMigrationsDir();
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
  assert(
    JSON.stringify(migrationFiles) ===
      JSON.stringify(['001_init.sql', '002_users.sql', '003_cslt.sql', '004_rbac.sql']),
    `Danh sách file migration không khớp: ${migrationFiles.join(', ')}`,
  );

  const sqlContent = migrationFiles
    .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'))
    .join('\n');
  const mssqlRepoContent = fs.readFileSync(
    path.join(ROOT_DIR, 'server', 'src', 'db', 'mssqlRepo.ts'),
    'utf8',
  );
  const connectionContent = fs.readFileSync(
    path.join(ROOT_DIR, 'server', 'src', 'db', 'connection.ts'),
    'utf8',
  );

  assert(
    !/\b(DROP|TRUNCATE)\b/i.test(sqlContent) &&
      !/\b(DROP|TRUNCATE)\b/i.test(mssqlRepoContent) &&
      !/\b(DROP|TRUNCATE)\b/i.test(connectionContent),
    'Phát hiện từ khóa cấm DROP/TRUNCATE!',
  );

  const createdTables = Array.from(
    sqlContent.matchAll(/CREATE\s+TABLE\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi),
    (m) => m[1] ?? '',
  );
  assert(GKSK_TABLE_NAMES.length === 12, 'GKSK_TABLE_NAMES phải có đủ 12 bảng');
  assert(
    JSON.stringify(createdTables) === JSON.stringify([...GKSK_TABLE_NAMES]),
    `Thứ tự 12 bảng trong migrations không khớp GKSK_TABLE_NAMES: ${createdTables.join(', ')}`,
  );
  for (const tbl of createdTables) {
    assert(tbl.startsWith('gksk_'), `Bảng ${tbl} thiếu tiền tố gksk_`);
    assert(
      sqlContent.includes(`IF OBJECT_ID(N'dbo.${tbl}', N'U') IS NULL`),
      `Bảng ${tbl} thiếu chốt IF OBJECT_ID(..., N'U') IS NULL`,
    );
  }

  const createdIndexes = Array.from(
    sqlContent.matchAll(
      /CREATE\s+INDEX\s+([A-Za-z0-9_]+)\s+ON\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi,
    ),
    (m) => `${m[1]} (${m[2]})`,
  );
  assert(
    createdIndexes.length === 8,
    `Phải có đủ 8 chỉ mục ix_gksk_* (thực tế: ${createdIndexes.length})`,
  );

  const deleteMatches = Array.from(
    mssqlRepoContent.matchAll(/DELETE\s+FROM\s+dbo\.([A-Za-z0-9_]+)[\s\S]*?;/gi),
    (m) => m[0],
  );
  const rawDeleteCount = Array.from(mssqlRepoContent.matchAll(/\bDELETE\b/gi)).length;
  assert(
    deleteMatches.length === rawDeleteCount && deleteMatches.length >= 5,
    'Mọi từ khóa DELETE trong mssqlRepo.ts phải là câu lệnh DELETE FROM dbo.gksk_* kết thúc bằng ;',
  );
  for (const delSql of deleteMatches) {
    assert(
      /\bWHERE\s+(?:id\s*=\s*@id|role_id\s*=\s*@roleId|user_id\s*=\s*@userId)\b/i.test(
        delSql,
      ),
      `Câu lệnh DELETE thiếu mệnh đề WHERE tham số hóa hợp lệ: ${delSql}`,
    );
  }

  const mssqlQueryBlocks = Array.from(
    mssqlRepoContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
    (m) => m[1] ?? '',
  );
  const connectionQueryBlocks = Array.from(
    connectionContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
    (m) => m[1] ?? '',
  );
  for (const block of [...mssqlQueryBlocks, ...connectionQueryBlocks]) {
    assert(!block.includes('${'), 'Phát hiện ghép chuỗi ${...} trong .query(...)!');
  }

  const declaredInputs = new Set(
    Array.from(mssqlRepoContent.matchAll(/\.input\(\s*'([A-Za-z0-9_]+)'/g), (m) => m[1] ?? ''),
  );
  const usedParams = new Set(
    mssqlQueryBlocks.flatMap((b) =>
      Array.from(b.matchAll(/@([A-Za-z0-9_]+)/g), (m) => m[1] ?? ''),
    ),
  );
  for (const p of usedParams) {
    assert(declaredInputs.has(p), `Tham số @${p} chưa được khai báo qua .input()`);
  }

  lines.push(`  - Files migration (4): ${migrationFiles.join(', ')}`);
  lines.push(`  - Bảng gksk_* (12):    ${GKSK_TABLE_NAMES.join(', ')}`);
  lines.push(`  - Chỉ mục ix_* (8):    ${createdIndexes.join(', ')}`);
  lines.push(`  - Lệnh DROP/TRUNCATE:  0`);
  lines.push(`  - Khối .query() kiểm:  ${mssqlQueryBlocks.length + connectionQueryBlocks.length} khối (0 nội suy \${...}, ${usedParams.size}/${usedParams.size} @param qua .input())`);
  lines.push(`  - Lệnh DELETE kiểm:    ${deleteMatches.length}/${deleteMatches.length} câu đều có WHERE tham số hóa`);
  lines.push('  => PASS [3/6]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 4. Kiểm chứng Repository Parity (InMemoryRepositories vs MssqlRepositories)
  // ---------------------------------------------------------------------------
  lines.push('[4/6] Kiểm chứng đồng bộ hợp đồng RolesRepository (InMemory vs MssqlRepositories)');
  const inMemRepo = new InMemoryRepositories();
  const inMemMsg = await verifyRepositoryContract('InMemoryRepositories', inMemRepo);
  inMemRepo.resetAll();
  assert(
    (await inMemRepo.roles.list()).length === 0 &&
      (await inMemRepo.roles.hasMigrationMarker('rbac_bootstrap_v1')) === false,
    'InMemoryRepositories.resetAll() phải xóa sạch store RBAC & migrationMarkers',
  );

  const emulator = createStatefulMssqlPoolEmulator();
  await runMigrations(emulator.pool);
  const mssqlRepo = createRepositories(emulator.pool);
  const mssqlMsg = await verifyRepositoryContract(
    'MssqlRepositories (Emulator)',
    mssqlRepo,
  );
  lines.push(`  - ${inMemMsg} + resetAll() clean`);
  lines.push(`  - ${mssqlMsg}`);
  lines.push('  => PASS [4/6]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 5. Kiểm chứng CLI scripts/set-user.ts (--super-admin)
  // ---------------------------------------------------------------------------
  lines.push('[5/6] Kiểm chứng CLI scripts/set-user.ts (tách cờ --super-admin & cấp cứu super_admin)');
  const cliNoFullNameEnd = parseSetUserCliArgs([
    'admin',
    'TestPass@2026',
    '--super-admin',
  ]);
  const cliNoFullNameStart = parseSetUserCliArgs([
    '--super-admin',
    'thangnh',
    'TestPass@2026',
  ]);
  const cliWithFullNameMid = parseSetUserCliArgs([
    'kienvd',
    '--super-admin',
    'TestPass@2026',
    'TEST KIEN VD',
  ]);
  assert(
    cliNoFullNameEnd.fullName === '' &&
      cliNoFullNameEnd.superAdmin === true &&
      cliNoFullNameStart.fullName === '' &&
      cliNoFullNameStart.username === 'thangnh' &&
      cliWithFullNameMid.fullName === 'TEST KIEN VD' &&
      cliWithFullNameMid.superAdmin === true,
    'parseSetUserCliArgs tách sai cờ --super-admin khỏi positionalArgs',
  );

  const cliRepo = createRepositories();
  const rescueOutcome = await applySetUserToRepos(cliRepo, cliNoFullNameEnd);
  assert(
    rescueOutcome.user.fullName === '' &&
      rescueOutcome.grantedSuperAdminRole?.code === 'super_admin' &&
      rescueOutcome.grantedSuperAdminRole.permissions.length === 17,
    'applySetUserToRepos với --super-admin phải đảm bảo nhóm super_admin đủ 17 quyền và fullName rỗng',
  );
  lines.push(
    `  - parseSetUserCliArgs(['admin', '<pass>', '--super-admin']) -> fullName="${cliNoFullNameEnd.fullName}", superAdmin=${cliNoFullNameEnd.superAdmin}`,
  );
  lines.push(
    `  - applySetUserToRepos -> user="${rescueOutcome.user.username}", role="${rescueOutcome.grantedSuperAdminRole.code}" (${rescueOutcome.grantedSuperAdminRole.permissions.length}/17 quyền)`,
  );
  lines.push('  => PASS [5/6]');
  lines.push('');

  // ---------------------------------------------------------------------------
  // 6. Kiểm chứng trọn bộ runMssqlIntegrationSuite (12 bảng, 8 chỉ mục)
  // ---------------------------------------------------------------------------
  lines.push('[6/6] Kiểm chứng Stateful T-SQL Pool Emulator (runMssqlIntegrationSuite)');
  const fullEmulator = createStatefulMssqlPoolEmulator();
  const suiteSummary = await runMssqlIntegrationSuite(
    fullEmulator.pool,
    'STATEFUL_TSQL_POOL_EMULATOR (verify-RBAC-S1)',
  );
  assert(
    suiteSummary.testsPassed === 12 &&
      fullEmulator.state.tablesCreated.size === 12 &&
      fullEmulator.state.indexesCreated.size === 8,
    'runMssqlIntegrationSuite phải đạt 12/12 nhóm, 12 bảng, 8 chỉ mục',
  );
  lines.push(
    `  - Kết quả: ${suiteSummary.testsPassed}/12 nhóm kiểm thử PASS, ${fullEmulator.state.tablesCreated.size} bảng gksk_*, ${fullEmulator.state.indexesCreated.size} chỉ mục ix_gksk_*, ${fullEmulator.state.sqlCallLog.length} câu lệnh T-SQL tham số hóa.`,
  );
  lines.push('  => PASS [6/6]');
  lines.push('');

  // Lưu file JSON danh mục chuẩn để kiểm tra trực quan
  const catalogSnapshot = {
    step: 'RBAC-S1',
    generatedAt: new Date().toISOString(),
    totalPermissions: ALL_PERMISSIONS.length,
    superAdminRoleCode: SUPER_ADMIN_ROLE_CODE,
    tables: GKSK_TABLE_NAMES,
    permissionGroups: PERMISSION_GROUPS,
    permissionDependencies: PERMISSION_DEPENDENCIES,
    defaultRoleSeeds: DEFAULT_ROLE_SEEDS,
  };
  fs.writeFileSync(
    CATALOG_JSON_PATH,
    `${JSON.stringify(catalogSnapshot, null, 2)}\n`,
    'utf8',
  );

  lines.push('================================================================================');
  lines.push('KẾT LUẬN TỔNG HỢP RBAC-S1: PASS 6/6 HẠNG MỤC KIỂM CHỨNG');
  lines.push(`File biên bản: ${VERIFY_OUTPUT_PATH}`);
  lines.push(`File danh mục: ${CATALOG_JSON_PATH}`);
  lines.push('================================================================================');

  const finalReport = `${lines.join('\n')}\n`;
  fs.writeFileSync(VERIFY_OUTPUT_PATH, finalReport, 'utf8');
  process.stdout.write(finalReport);
}

main().catch((err) => {
  process.stderr.write(
    `${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
  );
  process.exit(1);
});
