#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const S17_EVIDENCE_DIR = path.join(ROOT_DIR, 'docs', 'evidence', 'S17');
const EVIDENCE_DIR = path.join(
  ROOT_DIR,
  'docs',
  'evidence',
  'CR-20261228-fix-gksk-e2e-port-isolation',
);
const VERIFY_OUTPUT_PATH = path.join(EVIDENCE_DIR, 'verify-output.txt');
const E2E_LOG_PATH = path.join(S17_EVIDENCE_DIR, 'e2e-server.log');
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const logLines = [];
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  process.stdout.write(`${line}\n`);
  logLines.push(line);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`VERIFY FAILED: ${message}`);
  }
  log(`PASS: ${message}`);
}

async function isPortBusy(port, host = '127.0.0.1') {
  const canConnect = await new Promise((resolve) => {
    let settled = false;
    const done = (busy) => {
      if (settled) return;
      settled = true;
      resolve(busy);
    };
    const socket = net.connect({ port, host });
    socket.setTimeout(150);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done(false);
    });
    socket.once('error', () => {
      socket.destroy();
      done(false);
    });
  });

  if (canConnect) return true;

  return await new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(true));
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(false));
    });
  });
}

async function holdPortIfFree(port, host = '127.0.0.1') {
  if (await isPortBusy(port, host)) {
    return null;
  }
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.end('HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nOK');
  });
  server.unref();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port, host, exclusive: true }, resolve);
  });
  return server;
}

async function closeServer(server) {
  if (!server) return;
  await new Promise((resolve) => {
    server.close(() => resolve());
  });
}

function runE2eWithoutCustomPorts(label) {
  log(`--- ${label}: chạy "${npmBin} run test:e2e" (không truyền E2E_*_PORT) ---`);
  const env = { ...process.env };
  delete env.E2E_MOCK_PORT;
  delete env.E2E_SERVER_PORT;
  delete env.E2E_CLIENT_PORT;

  const startMs = Date.now();
  const result = spawnSync(`${npmBin} run test:e2e`, {
    cwd: ROOT_DIR,
    env,
    encoding: 'utf8',
    shell: true,
  });
  const durationMs = Date.now() - startMs;
  const combined = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;

  assert(
    result.status === 0,
    `${label}: exit code === 0 (thực tế: ${result.status}, ${durationMs} ms)${result.status !== 0 ? `\n${combined}` : ''}`,
  );
  assert(
    combined.includes('3 passed'),
    `${label}: stdout chứa "3 passed" (${durationMs} ms)`,
  );
  return { durationMs, output: combined.trim() };
}

async function main() {
  await fsp.mkdir(EVIDENCE_DIR, { recursive: true });
  const tempServers = [];

  const was3001Busy = await isPortBusy(3001);
  const was5173Busy = await isPortBusy(5173);
  const initialLogSize = fs.existsSync(E2E_LOG_PATH)
    ? fs.statSync(E2E_LOG_PATH).size
    : 0;

  log(
    `=== BẮT ĐẦU KIỂM CHỨNG CR-20261228-fix-gksk-e2e-port-isolation ===`,
  );
  log(
    `Trạng thái cổng dev trước kiểm chứng: 3001=${was3001Busy ? 'BUSY (giữ nguyên)' : 'FREE'}, 5173=${was5173Busy ? 'BUSY (giữ nguyên)' : 'FREE'}`,
  );

  try {
    // Kịch bản 1: Tái hiện đúng trạng thái lỗi ban đầu (3001 & 5173 bận, 4010 trống)
    const hold3001 = await holdPortIfFree(3001);
    if (hold3001) {
      tempServers.push(hold3001);
      log('Đã mở dummy TCP server tạm trên 127.0.0.1:3001');
    }
    const hold5173 = await holdPortIfFree(5173);
    if (hold5173) {
      tempServers.push(hold5173);
      log('Đã mở dummy TCP server tạm trên 127.0.0.1:5173');
    }

    const busy4010 = await isPortBusy(4010);
    assert(
      (await isPortBusy(3001)) && (await isPortBusy(5173)),
      'Kịch bản 1: 127.0.0.1:3001 và 127.0.0.1:5173 đều đang bận (4010 ' +
        (busy4010 ? 'BUSY' : 'FREE') +
        ')',
    );
    const run1 = runE2eWithoutCustomPorts(
      'Kịch bản 1 (3001/5173 bận — tái hiện lỗi cũ)',
    );

    // Kịch bản 2: Chiếm thêm cả dải cổng E2E mặc định 4110/3101/5273
    for (const port of [4110, 3101, 5273]) {
      const held = await holdPortIfFree(port);
      if (held) {
        tempServers.push(held);
        log(`Đã mở dummy TCP server tạm trên 127.0.0.1:${port}`);
      }
    }
    assert(
      (await isPortBusy(4110)) &&
        (await isPortBusy(3101)) &&
        (await isPortBusy(5273)),
      'Kịch bản 2: Cả 3 cổng mặc định E2E 4110/3101/5273 đều đang bận cùng lúc với 3001/5173',
    );
    const run2 = runE2eWithoutCustomPorts(
      'Kịch bản 2 (3001/5173 + 4110/3101/5273 đều bận — ép fallback ephemeral)',
    );

    // Sao chép & kiểm chứng 3 ảnh PNG + file Excel đối soát 29 cột
    const pngNames = [
      'e2e-flow1-import-reconcile.png',
      'e2e-flow2-drawer-xml-send-export.png',
      'e2e-flow3-reimport-retry-same-msgid.png',
    ];
    for (const name of pngNames) {
      const src = path.join(S17_EVIDENCE_DIR, name);
      const dst = path.join(EVIDENCE_DIR, name);
      await fsp.copyFile(src, dst);
      const buf = await fsp.readFile(dst);
      assert(
        buf.length > 10_000 && buf.subarray(0, 8).equals(PNG_MAGIC),
        `Ảnh ${name} hợp lệ (${buf.length} bytes, ${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)} px)`,
      );
    }

    const excelName = 'GKSK_doi_soat_da_sua_loi.xlsx';
    const excelDst = path.join(EVIDENCE_DIR, excelName);
    await fsp.copyFile(path.join(S17_EVIDENCE_DIR, excelName), excelDst);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(excelDst);
    const sheet = wb.getWorksheet('GKSK');
    assert(
      Boolean(sheet) && sheet.getRow(1).actualCellCount === 29,
      `File ${excelName} có sheet GKSK đúng 29 cột (${sheet?.rowCount ?? 0} dòng)`,
    );

    // Quét chống rò rỉ PII / bí mật trên e2e-server.log
    const logBuf = await fsp.readFile(E2E_LOG_PATH);
    assert(
      logBuf.length > initialLogSize,
      `e2e-server.log đã ghi thêm ${logBuf.length - initialLogSize} bytes từ 2 lượt E2E mới`,
    );
    const logLinesAll = logBuf
      .toString('utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
    const forbiddenPatterns = [
      'TEST NGUYEN',
      'TESTGKSK',
      'Bearer',
      'eyJ',
      'DB_PASSWORD',
    ];
    for (const pattern of forbiddenPatterns) {
      const hits = logLinesAll.filter((line) => line.includes(pattern)).length;
      assert(
        hits === 0,
        `Quét e2e-server.log (${logLinesAll.length} dòng) với "${pattern}": 0 rò rỉ`,
      );
    }

    // Xác nhận nếu 3001/5173 đang mở trước đó thì vẫn còn sống nguyên vẹn
    if (was3001Busy) {
      assert(
        await isPortBusy(3001),
        'Tiến trình người dùng trên cổng 127.0.0.1:3001 vẫn hoạt động nguyên vẹn',
      );
    }
    if (was5173Busy) {
      assert(
        await isPortBusy(5173),
        'Tiến trình người dùng trên cổng 127.0.0.1:5173 vẫn hoạt động nguyên vẹn',
      );
    }

    log(`Tóm tắt thời gian: Kịch bản 1 = ${run1.durationMs} ms, Kịch bản 2 = ${run2.durationMs} ms`);
    log('=== HOÀN TẤT KIỂM CHỨNG: 100% PASS ===');
  } finally {
    while (tempServers.length > 0) {
      await closeServer(tempServers.pop());
    }
    await fsp.writeFile(
      VERIFY_OUTPUT_PATH,
      `${logLines.join('\n')}\n`,
      'utf8',
    );
  }
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
