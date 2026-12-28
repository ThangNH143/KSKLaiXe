import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeHisRowToCsltCase,
  type CsltCaseFields,
} from '../packages/shared/src/index.js';
import {
  createRepositories,
  resolveDefaultMigrationsDir,
} from '../server/src/db/connection.js';
import { escapeSqlLikePattern } from '../server/src/db/mssqlRepo.js';
import {
  CSLT_RECOVER_DECLARE_MESSAGE,
  CSLT_RECOVER_TS_GH_MESSAGE,
  GKSK_TABLE_NAMES,
} from '../server/src/db/types.js';
import {
  createStatefulMssqlPoolEmulator,
  runMssqlIntegrationSuite,
} from './test-mssql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'CSLT-S2');
const VERIFY_OUT = path.join(EVIDENCE_DIR, 'verify-output.txt');

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(`VERIFY CSLT-S2 FAILED: ${message}`);
  }
}

function sha(label: string): string {
  return label.padEnd(64, '0').slice(0, 64).toUpperCase();
}

function makeTestFields(
  overrides: Partial<CsltCaseFields> = {},
): CsltCaseFields {
  const base = normalizeHisRowToCsltCase(
    {
      SoBenhAn: 'TESTBA260001',
      TenBenhNhan: 'TEST NGUYEN VAN AN',
      NamSinh: '1985-04-12',
      GioiTinh: '0',
      QuocTich: 'VN',
      LoaiGT: 'CCCD',
      SoGiayTo: '075085000111',
      Tinh: '75',
      Xa: '26104',
      DiaChiChiTiet: '123 Duong Mau TEST',
      TuNgay: '2026-12-25 08:15:00',
      DenNgay: '2026-12-28 16:00:00',
      Khoa: 'Khoa Nội tổng hợp',
      LyDoLuuTru: 'Chữa bệnh',
    },
    overrides.qt ?? 291,
  );
  return { ...base, ...overrides };
}

async function main(): Promise<void> {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const lines: string[] = [];

  lines.push('========================================================================');
  lines.push('BIÊN BẢN KIỂM CHỨNG ĐỘC LẬP — BƯỚC CSLT-S2');
  lines.push('CSDL MSSQL (003_cslt.sql, 8 bảng gksk_*) & Đồng bộ Repository (InMemory / Mssql)');
  lines.push(`Thời gian chạy: ${new Date().toISOString()}`);
  lines.push('========================================================================');
  lines.push('');

  // ===========================================================================
  // 1. Quét tĩnh toàn bộ migrations/*.sql, mssqlRepo.ts, connection.ts, index.ts
  // ===========================================================================
  const migrationsDir = resolveDefaultMigrationsDir();
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
  assert(
    JSON.stringify(migrationFiles) ===
      JSON.stringify(['001_init.sql', '002_users.sql', '003_cslt.sql']),
    `Danh sách migration phải là [001_init.sql, 002_users.sql, 003_cslt.sql], thực tế: ${migrationFiles.join(', ')}`,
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
  const indexContent = fs.readFileSync(
    path.join(ROOT_DIR, 'server', 'src', 'index.ts'),
    'utf8',
  );

  // 1.1 Cấm DROP / TRUNCATE
  assert(!/\b(DROP|TRUNCATE)\b/i.test(sqlContent), 'Phát hiện DROP/TRUNCATE trong migrations/*.sql');
  assert(!/\b(DROP|TRUNCATE)\b/i.test(mssqlRepoContent), 'Phát hiện DROP/TRUNCATE trong mssqlRepo.ts');
  assert(!/\b(DROP|TRUNCATE)\b/i.test(connectionContent), 'Phát hiện DROP/TRUNCATE trong connection.ts');

  // 1.2 Kiểm tra đủ 8 bảng gksk_* và IF OBJECT_ID(...) IS NULL
  const createdTables = Array.from(
    sqlContent.matchAll(/CREATE\s+TABLE\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi),
    (m) => m[1] ?? '',
  );
  assert(GKSK_TABLE_NAMES.length === 8, 'GKSK_TABLE_NAMES phải có đúng 8 bảng');
  assert(
    JSON.stringify(createdTables) === JSON.stringify([...GKSK_TABLE_NAMES]),
    `Các bảng trong migrations/*.sql không khớp GKSK_TABLE_NAMES: ${createdTables.join(', ')}`,
  );
  for (const tbl of createdTables) {
    assert(tbl.startsWith('gksk_'), `Bảng ${tbl} không có tiền tố gksk_`);
    assert(
      sqlContent.includes(`IF OBJECT_ID(N'dbo.${tbl}', N'U') IS NULL`),
      `Thiếu chốt IF OBJECT_ID(N'dbo.${tbl}', N'U') IS NULL`,
    );
  }

  // 1.3 Kiểm tra đủ 7 chỉ mục (3 GKSK + 4 ix_gksk_cslt_*) và IF NOT EXISTS
  const createdIndexes = Array.from(
    sqlContent.matchAll(/CREATE\s+INDEX\s+([A-Za-z0-9_]+)\s+ON\s+(?:dbo\.)?([A-Za-z0-9_]+)/gi),
    (m) => ({ name: m[1] ?? '', table: m[2] ?? '' }),
  );
  assert(createdIndexes.length === 7, `Phải có đủ 7 chỉ mục (thực tế: ${createdIndexes.length})`);
  const csltIndexes = createdIndexes.filter((idx) => idx.name.startsWith('ix_gksk_cslt_'));
  assert(csltIndexes.length === 4, `Phải có đủ 4 chỉ mục ix_gksk_cslt_* (thực tế: ${csltIndexes.length})`);
  for (const idx of createdIndexes) {
    assert(
      sqlContent.includes(`WHERE name = N'${idx.name}'`),
      `Chỉ mục ${idx.name} thiếu kiểm tra IF NOT EXISTS trên sys.indexes`,
    );
  }

  // 1.4 Quét mọi câu .query(`...`) trong mssqlRepo.ts & connection.ts
  const mssqlQueryBlocks = Array.from(
    mssqlRepoContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
    (m) => m[1] ?? '',
  );
  const connectionQueryBlocks = Array.from(
    connectionContent.matchAll(/\.query(?:<[^>]+>)?\(\s*`([\s\S]*?)`\s*,?\s*\)/g),
    (m) => m[1] ?? '',
  );
  const allQueryBlocks = [...mssqlQueryBlocks, ...connectionQueryBlocks];
  assert(allQueryBlocks.length >= 35, `Số câu query quá ít: ${allQueryBlocks.length}`);

  const declaredInputs = new Set([
    ...Array.from(
      mssqlRepoContent.matchAll(/\.input\(\s*'([A-Za-z0-9_]+)'/g),
      (m) => m[1] ?? '',
    ),
    ...Array.from(
      connectionContent.matchAll(/\.input\(\s*'([A-Za-z0-9_]+)'/g),
      (m) => m[1] ?? '',
    ),
  ]);

  let usedParamTotal = 0;
  for (const [i, block] of allQueryBlocks.entries()) {
    assert(!block.includes('${'), `Câu SQL #${i + 1} có nội suy chuỗi \${...}`);
    const referenced = Array.from(
      block.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+dbo\.([A-Za-z0-9_]+)/gi),
      (m) => m[1] ?? '',
    );
    for (const tbl of referenced) {
      assert(tbl.startsWith('gksk_'), `Câu SQL #${i + 1} tham chiếu bảng không có tiền tố gksk_: ${tbl}`);
    }
    const params = Array.from(block.matchAll(/@([A-Za-z0-9_]+)/g), (m) => m[1] ?? '');
    usedParamTotal += params.length;
    for (const p of params) {
      assert(
        declaredInputs.has(p),
        `Tham số @${p} trong câu SQL #${i + 1} chưa được khai báo qua .input('${p}', ...)`,
      );
    }
  }

  // 1.5 Kiểm tra mọi DELETE đều có WHERE id = @id
  const deleteMatches = Array.from(
    mssqlRepoContent.matchAll(/DELETE\s+FROM\s+dbo\.([A-Za-z0-9_]+)[\s\S]*?;/gi),
    (m) => m[0],
  );
  assert(deleteMatches.length >= 2, `Phải có >= 2 câu DELETE (thực tế: ${deleteMatches.length})`);
  for (const delSql of deleteMatches) {
    assert(/WHERE\s+id\s*=\s*@id/i.test(delSql), `Câu DELETE thiếu WHERE id = @id: ${delSql}`);
  }

  // 1.6 Kiểm tra server/src/index.ts gọi recoverCsltOnStartup() & log 8 bảng gksk_*
  assert(
    indexContent.includes('repos.csltCases.recoverCsltOnStartup()'),
    'server/src/index.ts phải gọi repos.csltCases.recoverCsltOnStartup() khi khởi động',
  );
  assert(
    indexContent.includes('8 bảng gksk_*'),
    'server/src/index.ts phải cập nhật log khởi động thành "8 bảng gksk_*"',
  );

  lines.push('[1/3] QUÉT TĨNH AN TOÀN SQL & KHỞI ĐỘNG SERVER: PASS');
  lines.push(`  - Migration files (${migrationFiles.length}): ${migrationFiles.join(', ')}`);
  lines.push(`  - Bảng gksk_* (${createdTables.length}/8): ${createdTables.join(', ')}`);
  lines.push(`  - Chỉ mục CSLT (${csltIndexes.length}/4): ${csltIndexes.map((i) => i.name).join(', ')}`);
  lines.push('  - Từ khóa cấm DROP / TRUNCATE: 0');
  lines.push(`  - Khối .query(\`...\`) đã kiểm toán: ${allQueryBlocks.length} (0 nội suy \${...}, 100% dùng .input(), ${usedParamTotal} lượt @param)`);
  lines.push(`  - Lệnh DELETE kiểm toán: ${deleteMatches.length} (100% có WHERE id = @id)`);
  lines.push('  - server/src/index.ts: gọi repos.csltCases.recoverCsltOnStartup() + log "8 bảng gksk_*"');
  lines.push('');

  // ===========================================================================
  // 2. Contract test trên InMemoryRepositories (mặc định của npm test)
  // ===========================================================================
  const memRepo = createRepositories();
  assert(memRepo.kind === 'in-memory', 'createRepositories() mặc định phải là in-memory');

  const bDemo = await memRepo.csltBatches.create({
    csltEnv: 'demo',
    sourceType: 'his',
    sourceLabel: 'TEST_HIS_20261225',
    qt: 291,
    fetchedCount: 6,
    insertedCount: 6,
    updatedCount: 0,
    skippedCount: 0,
    createdBy: 'thangnh',
  });

  // Tách biệt demo / production cùng record_key
  const cDemo = await memRepo.csltCases.upsertByEnvAndKey({
    csltEnv: 'demo',
    recordKey: 'TESTBA_ISO_01',
    soBenhAn: 'TESTBA_ISO_01',
    qt: 291,
    hoTen: 'TEST BENH NHAN DEMO',
    soGiayTo: '075085000111',
    khoaId: 22,
    tenKhoa: 'Khoa Nội tổng hợp',
    ngayDenDate: '2026-12-25',
    ngayDiDate: '2026-12-28',
    caseFields: makeTestFields({ soBenhAn: 'TESTBA_ISO_01' }),
    dataSha256: sha('MEM_DEMO_1'),
    status: 'unsent',
    manualEdited: true,
    batchId: bDemo.id,
    updatedBy: 'thangnh',
  });
  const cProd = await memRepo.csltCases.upsertByEnvAndKey({
    csltEnv: 'production',
    recordKey: 'TESTBA_ISO_01',
    soBenhAn: 'TESTBA_ISO_01',
    qt: 291,
    hoTen: 'TEST BENH NHAN PROD',
    soGiayTo: '075085000111',
    khoaId: 22,
    tenKhoa: 'Khoa Nội tổng hợp',
    ngayDenDate: '2026-12-25',
    ngayDiDate: '2026-12-29',
    caseFields: makeTestFields({ soBenhAn: 'TESTBA_ISO_01', hoTen: 'TEST BENH NHAN PROD' }),
    dataSha256: sha('MEM_PROD_1'),
    status: 'sent',
    updatedBy: 'admin',
  });
  assert(cDemo.created && cProd.created && cDemo.row.id !== cProd.row.id, 'Phải tách biệt demo/production theo (cslt_env, record_key)');

  // Bảo toàn manual_edited khi upsert lại không truyền manualEdited
  const cDemoUpd = await memRepo.csltCases.upsertByEnvAndKey({
    csltEnv: 'demo',
    recordKey: 'TESTBA_ISO_01',
    soBenhAn: 'TESTBA_ISO_01',
    qt: 291,
    hoTen: 'TEST BENH NHAN DEMO V2',
    soGiayTo: '075085000111',
    khoaId: 22,
    tenKhoa: 'Khoa Nội tổng hợp',
    ngayDenDate: '2026-12-25',
    ngayDiDate: '2026-12-29',
    caseFields: makeTestFields({ soBenhAn: 'TESTBA_ISO_01', hoTen: 'TEST BENH NHAN DEMO V2' }),
    dataSha256: sha('MEM_DEMO_2'),
    status: 'unsent',
    batchId: bDemo.id,
    updatedBy: 'thangnh',
  });
  assert(!cDemoUpd.created && cDemoUpd.row.id === cDemo.row.id && cDemoUpd.row.manualEdited, 'Upsert trùng (cslt_env, record_key) phải giữ id & bảo toàn manual_edited');

  // Nạp đủ các trạng thái trên demo để kiểm tra 6 tab & recoverCsltOnStartup() 2 nhánh
  const { rows: extraRows } = await memRepo.csltCases.upsertManyByEnvAndKey([
    {
      csltEnv: 'demo',
      recordKey: 'TESTBA_SENT_02',
      soBenhAn: 'TESTBA_SENT_02',
      qt: 291,
      hoTen: 'TEST DA KHAI BAO',
      soGiayTo: '075085000222',
      ngayDenDate: '2026-12-24',
      caseFields: makeTestFields({ soBenhAn: 'TESTBA_SENT_02' }),
      dataSha256: sha('M2'),
      status: 'sent',
      batchId: bDemo.id,
      updatedBy: 'thangnh',
    },
    {
      csltEnv: 'demo',
      recordKey: 'TESTBA_EXT_03',
      soBenhAn: 'TESTBA_EXT_03',
      qt: 0,
      hoTen: 'TEST DA GIA HAN',
      soGiayTo: 'TESTP333',
      ngayDenDate: '2026-12-24',
      caseFields: makeTestFields({ qt: 0, soBenhAn: 'TESTBA_EXT_03' }),
      dataSha256: sha('M3'),
      status: 'extended',
      batchId: bDemo.id,
      updatedBy: 'thangnh',
    },
    {
      csltEnv: 'demo',
      recordKey: 'TESTBA_INV_04',
      soBenhAn: 'TESTBA_INV_04',
      qt: 291,
      hoTen: "TEST LOI 100%_O'CONNOR",
      soGiayTo: '075085000444',
      ngayDenDate: '2026-12-23',
      caseFields: makeTestFields({ soBenhAn: 'TESTBA_INV_04' }),
      dataSha256: sha('M4'),
      status: 'invalid',
      batchId: bDemo.id,
      updatedBy: 'thangnh',
    },
    {
      csltEnv: 'demo',
      recordKey: 'TESTBA_CO_05',
      soBenhAn: 'TESTBA_CO_05',
      qt: 291,
      hoTen: 'TEST DA TRA SOM',
      soGiayTo: '075085000555',
      ngayDenDate: '2026-12-22',
      caseFields: makeTestFields({ soBenhAn: 'TESTBA_CO_05' }),
      dataSha256: sha('M5'),
      status: 'checked_out',
      batchId: bDemo.id,
      updatedBy: 'thangnh',
    },
  ]);

  const tabCounts = await memRepo.csltCases.countByStatus({ csltEnv: 'demo' });
  assert(
    tabCounts.all === 5 &&
      tabCounts.unsent === 1 &&
      tabCounts.sent === 1 &&
      tabCounts.extended === 1 &&
      tabCounts.attention === 1 &&
      tabCounts.checked_out === 1,
    `Counts 6 tab không khớp: ${JSON.stringify(tabCounts)}`,
  );

  // Tìm kiếm an toàn với %, _, '
  const qRes = await memRepo.csltCases.list({ csltEnv: 'demo', q: "100%_O'CONNOR" });
  assert(qRes.total === 1 && qRes.items[0]?.recordKey === 'TESTBA_INV_04', 'Tìm kiếm q với %, _, \' không chính xác');

  // Kiểm tra markSending + recoverCsltOnStartup cả 2 nhánh (sent/extended & unsent)
  const idsToSend = [cDemo.row.id, extraRows[0]!.id, extraRows[1]!.id];
  const marked = await memRepo.csltCases.markSending(idsToSend, 'thangnh');
  assert(marked === 3, `markSending phải cập nhật 3 bản ghi (thực tế: ${marked})`);

  const recRes = await memRepo.csltCases.recoverCsltOnStartup();
  assert(
    recRes.restoredPreviousCount === 2 &&
      recRes.markedFailedCount === 1 &&
      recRes.totalRecovered === 3,
    `recoverCsltOnStartup không khớp: ${JSON.stringify(recRes)}`,
  );
  assert(
    (await memRepo.csltCases.findById(extraRows[0]!.id))?.status === 'sent' &&
      (await memRepo.csltCases.findById(extraRows[0]!.id))?.lastMessage ===
        CSLT_RECOVER_TS_GH_MESSAGE,
    'Nhánh 1 (previous_status=sent) phải khôi phục về sent',
  );
  assert(
    (await memRepo.csltCases.findById(extraRows[1]!.id))?.status === 'extended' &&
      (await memRepo.csltCases.findById(extraRows[1]!.id))?.lastMessage ===
        CSLT_RECOVER_TS_GH_MESSAGE,
    'Nhánh 1 (previous_status=extended) phải khôi phục về extended',
  );
  assert(
    (await memRepo.csltCases.findById(cDemo.row.id))?.status === 'failed' &&
      (await memRepo.csltCases.findById(cDemo.row.id))?.lastMessage ===
        CSLT_RECOVER_DECLARE_MESSAGE,
    'Nhánh 2 (previous_status=unsent) phải chuyển về failed kèm cảnh báo',
  );

  // Kiểm tra csltSubmissions & ON DELETE CASCADE
  const sub1 = await memRepo.csltSubmissions.create({
    caseId: cDemo.row.id,
    csltEnv: 'demo',
    action: 'declare',
    operation: 'vn-stay',
    httpStatus: 500,
    resultStatus: 'failed',
    actorUsername: 'thangnh',
    responseMessage: 'Giả lập lỗi mạng',
  });
  assert((await memRepo.csltSubmissions.listByCaseId(cDemo.row.id)).length === 1, 'Phải có 1 lịch sử submission');
  assert(await memRepo.csltCases.deleteById(cDemo.row.id), 'deleteById phải trả true');
  assert(
    (await memRepo.csltSubmissions.findById(sub1.id)) === null,
    'ON DELETE CASCADE phải xóa lịch sử submission của hồ sơ bị xóa',
  );

  lines.push('[2/3] CONTRACT TEST TRÊN InMemoryRepositories: PASS');
  lines.push(`  - Tách biệt môi trường demo/production & UNIQUE (cslt_env, record_key): PASS`);
  lines.push(`  - Bảo toàn manual_edited khi upsert lại: PASS`);
  lines.push(`  - Lọc 6 tab & counts: ${JSON.stringify(tabCounts)}`);
  lines.push(`  - Tìm kiếm q an toàn (escapeSqlLikePattern("100%_a'b") = "${escapeSqlLikePattern("100%_a'b")}"): PASS`);
  lines.push(`  - recoverCsltOnStartup(): restoredPreviousCount=${recRes.restoredPreviousCount} (sent/extended), markedFailedCount=${recRes.markedFailedCount} (unsent->failed)`);
  lines.push('  - gksk_cslt_submissions & ON DELETE CASCADE: PASS');
  lines.push('');

  // ===========================================================================
  // 3. Kiểm chứng đồng bộ MssqlRepositories qua Stateful T-SQL Pool Emulator
  //    (KHÔNG mở kết nối MSSQL thật)
  // ===========================================================================
  const { pool, state } = createStatefulMssqlPoolEmulator();
  const mssqlSummary = await runMssqlIntegrationSuite(
    pool,
    'STATEFUL_TSQL_POOL_EMULATOR (CSLT-S2 Verification — 0 live MSSQL connection)',
  );
  assert(
    state.tablesCreated.size === 8 && state.indexesCreated.size === 7,
    `Emulator phải ghi nhận đủ 8 bảng (thực tế ${state.tablesCreated.size}) và 7 chỉ mục (thực tế ${state.indexesCreated.size})`,
  );

  lines.push('[3/3] ĐỒNG BỘ MssqlRepositories (STATEFUL T-SQL POOL EMULATOR — KHÔNG CHẠM MSSQL THẬT): PASS');
  lines.push(`  - Migrations đã chạy: [${mssqlSummary.appliedMigrations.join(', ')}]`);
  lines.push(`  - Tổng số bảng xác minh: ${state.tablesCreated.size}/8 (${Array.from(state.tablesCreated).join(', ')})`);
  lines.push(`  - Tổng số chỉ mục xác minh: ${state.indexesCreated.size}/7 (${Array.from(state.indexesCreated).join(', ')})`);
  lines.push(`  - Nhóm kiểm thử tích hợp MssqlRepositories: ${mssqlSummary.testsPassed}/10 PASS (${state.sqlCallLog.length} câu T-SQL tham số hóa)`);
  lines.push('');
  lines.push('KẾT LUẬN: CSLT-S2 ĐẠT 100% CỔNG KIỂM CHỨNG.');

  const report = `${lines.join('\n')}\n`;
  fs.writeFileSync(VERIFY_OUT, report, 'utf8');
  process.stdout.write(report);
}

main().catch((err: unknown) => {
  const msg = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`[verify-CSLT-S2] ERROR: ${msg}\n`);
  process.exit(1);
});
