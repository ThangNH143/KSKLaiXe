import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_E2E_PORTS,
  allocateFreeLoopbackPort,
  ensureE2ePortsInEnv,
  parseValidPort,
  resolveIsolatedE2ePorts,
} from '../../tests/e2e/e2ePorts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

const serversToClose: net.Server[] = [];

async function listenOnPort(port: number): Promise<net.Server> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      resolve();
    });
  });
  serversToClose.push(server);
  return server;
}

afterEach(async () => {
  while (serversToClose.length > 0) {
    const server = serversToClose.pop();
    if (!server) continue;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }
});

describe('e2ePorts — cô lập cổng cho Playwright E2E', () => {
  it('Ca 1: parseValidPort xử lý đúng biên 1..65535 và từ chối giá trị sai', () => {
    expect(parseValidPort('1')).toBe(1);
    expect(parseValidPort('65535')).toBe(65535);
    expect(parseValidPort(' 5173 ')).toBe(5173);

    expect(parseValidPort('0')).toBeUndefined();
    expect(parseValidPort('65536')).toBeUndefined();
    expect(parseValidPort('-5')).toBeUndefined();
    expect(parseValidPort('abc')).toBeUndefined();
    expect(parseValidPort('')).toBeUndefined();
    expect(parseValidPort(undefined)).toBeUndefined();
  });

  it('Ca 2: tự chọn cổng thay thế khi cổng server và client ưu tiên đang bận (tái hiện kịch bản dev đang mở)', async () => {
    const prefMock = await allocateFreeLoopbackPort();
    const prefServer = await allocateFreeLoopbackPort(new Set([prefMock]));
    const prefClient = await allocateFreeLoopbackPort(
      new Set([prefMock, prefServer]),
    );

    await listenOnPort(prefServer);
    await listenOnPort(prefClient);

    const resolved = await resolveIsolatedE2ePorts(
      {},
      { mockPort: prefMock, serverPort: prefServer, clientPort: prefClient },
    );

    expect(resolved.mockPort).toBe(prefMock);
    expect(resolved.serverPort).not.toBe(prefServer);
    expect(resolved.clientPort).not.toBe(prefClient);
    expect(
      new Set([resolved.mockPort, resolved.serverPort, resolved.clientPort])
        .size,
    ).toBe(3);
  });

  it('Ca 3: cấp 3 cổng ephemeral trống đôi một khác nhau khi cả 3 cổng ưu tiên đều đang bận', async () => {
    const prefMock = await allocateFreeLoopbackPort();
    const prefServer = await allocateFreeLoopbackPort(new Set([prefMock]));
    const prefClient = await allocateFreeLoopbackPort(
      new Set([prefMock, prefServer]),
    );

    await listenOnPort(prefMock);
    await listenOnPort(prefServer);
    await listenOnPort(prefClient);

    const resolved = await resolveIsolatedE2ePorts(
      {},
      { mockPort: prefMock, serverPort: prefServer, clientPort: prefClient },
    );

    expect(resolved.mockPort).not.toBe(prefMock);
    expect(resolved.serverPort).not.toBe(prefServer);
    expect(resolved.clientPort).not.toBe(prefClient);
    expect(
      new Set([resolved.mockPort, resolved.serverPort, resolved.clientPort])
        .size,
    ).toBe(3);
  });

  it('Ca 4: ensureE2ePortsInEnv khóa cổng xuyên tiến trình và từ chối cổng explicit trùng nhau', async () => {
    const env: NodeJS.ProcessEnv = {};
    const first = ensureE2ePortsInEnv(env, DEFAULT_E2E_PORTS);

    expect(env.E2E_MOCK_PORT).toBe(String(first.mockPort));
    expect(env.E2E_SERVER_PORT).toBe(String(first.serverPort));
    expect(env.E2E_CLIENT_PORT).toBe(String(first.clientPort));

    // Mô phỏng webServer của Playwright đã bind vào đúng 3 cổng vừa khóa
    await listenOnPort(first.mockPort);
    await listenOnPort(first.serverPort);
    await listenOnPort(first.clientPort);

    const second = ensureE2ePortsInEnv(env, DEFAULT_E2E_PORTS);
    expect(second).toEqual(first);

    expect(() =>
      ensureE2ePortsInEnv({
        E2E_MOCK_PORT: '4200',
        E2E_SERVER_PORT: '4200',
        E2E_CLIENT_PORT: '5200',
      }),
    ).toThrow(
      'E2E_MOCK_PORT, E2E_SERVER_PORT, E2E_CLIENT_PORT phải là 3 cổng khác nhau',
    );
  });

  it('Ca 5: playwright.config.ts khóa reuseExistingServer: false và sử dụng ensureE2ePortsInEnv', async () => {
    const configContent = await fs.readFile(
      path.join(ROOT_DIR, 'playwright.config.ts'),
      'utf8',
    );
    expect(configContent).toContain('reuseExistingServer: false');
    expect(configContent).not.toContain('reuseExistingServer: !process.env.CI');
    expect(configContent).toContain('ensureE2ePortsInEnv');
  });
});
