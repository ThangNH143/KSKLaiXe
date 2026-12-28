import { execFileSync } from 'node:child_process';
import net from 'node:net';

export interface E2ePorts {
  mockPort: number;
  serverPort: number;
  clientPort: number;
}

export const DEFAULT_E2E_PORTS: Readonly<E2ePorts> = {
  mockPort: 4110,
  serverPort: 3101,
  clientPort: 5273,
};

/**
 * Chuỗi hằng số ESM thuần `node:net` dùng cho `ensureE2ePortsInEnv` khi chạy đồng bộ
 * (tránh nạp `tsx`/`esbuild` trong tiến trình con, không chứa dữ liệu đầu vào động).
 */
const PROBE_PORTS_ESM_SCRIPT = `
import net from 'node:net';
const parsePort = (raw) => {
  const t = (raw ?? '').trim();
  if (!/^\\d+$/.test(t)) return undefined;
  const n = Number.parseInt(t, 10);
  return n >= 1 && n <= 65535 ? n : undefined;
};
const isBusy = async (port) => {
  const connected = await new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const s = net.connect({ port, host: '127.0.0.1' });
    s.setTimeout(150);
    s.once('connect', () => { s.destroy(); done(true); });
    s.once('timeout', () => { s.destroy(); done(false); });
    s.once('error', () => { s.destroy(); done(false); });
  });
  if (connected) return true;
  return await new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(true));
    srv.listen({ port, host: '127.0.0.1', exclusive: true }, () => {
      srv.close(() => resolve(false));
    });
  });
};
const allocFree = async (exclude) => {
  const held = [];
  try {
    for (let i = 0; i < 16; i += 1) {
      const srv = net.createServer();
      srv.unref();
      const port = await new Promise((resolve, reject) => {
        srv.once('error', reject);
        srv.listen({ port: 0, host: '127.0.0.1', exclusive: true }, () => {
          const addr = srv.address();
          if (addr && typeof addr === 'object') resolve(addr.port);
          else reject(new Error('No ephemeral port'));
        });
      });
      held.push(srv);
      if (!exclude.has(port)) return port;
    }
    throw new Error('Could not allocate distinct free port');
  } finally {
    await Promise.all(held.map((srv) => new Promise((r) => srv.close(() => r()))));
  }
};
const explicitMock = parsePort(process.env.E2E_MOCK_PORT);
const explicitServer = parsePort(process.env.E2E_SERVER_PORT);
const explicitClient = parsePort(process.env.E2E_CLIENT_PORT);
const prefMock = parsePort(process.env.E2E_PREF_MOCK_PORT) ?? 4110;
const prefServer = parsePort(process.env.E2E_PREF_SERVER_PORT) ?? 3101;
const prefClient = parsePort(process.env.E2E_PREF_CLIENT_PORT) ?? 5273;
const used = new Set();
for (const p of [explicitMock, explicitServer, explicitClient]) {
  if (p === undefined) continue;
  if (used.has(p)) {
    throw new Error('E2E_MOCK_PORT, E2E_SERVER_PORT, E2E_CLIENT_PORT phải là 3 cổng khác nhau');
  }
  used.add(p);
}
const pick = async (explicit, pref) => {
  if (explicit !== undefined) return explicit;
  if (!used.has(pref) && !(await isBusy(pref))) { used.add(pref); return pref; }
  const p = await allocFree(used);
  used.add(p);
  return p;
};
const mockPort = await pick(explicitMock, prefMock);
const serverPort = await pick(explicitServer, prefServer);
const clientPort = await pick(explicitClient, prefClient);
process.stdout.write(JSON.stringify({ mockPort, serverPort, clientPort }));
`;

export function parseValidPort(raw: string | undefined): number | undefined {
  const trimmed = (raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (parsed < 1 || parsed > 65535) {
    return undefined;
  }
  return parsed;
}

function assertDistinctPorts(ports: E2ePorts): void {
  const unique = new Set<number>([
    ports.mockPort,
    ports.serverPort,
    ports.clientPort,
  ]);
  if (unique.size !== 3) {
    throw new Error(
      'E2E_MOCK_PORT, E2E_SERVER_PORT, E2E_CLIENT_PORT phải là 3 cổng khác nhau',
    );
  }
}

export async function isLoopbackPortBusy(
  port: number,
  host = '127.0.0.1',
): Promise<boolean> {
  const canConnect = await new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (busy: boolean): void => {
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

  if (canConnect) {
    return true;
  }

  return await new Promise<boolean>((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => {
      resolve(true);
    });
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => {
        resolve(false);
      });
    });
  });
}

export async function allocateFreeLoopbackPort(
  excludePorts: ReadonlySet<number> = new Set(),
  host = '127.0.0.1',
): Promise<number> {
  const heldServers: net.Server[] = [];
  const closeAllHeld = async (): Promise<void> => {
    await Promise.all(
      heldServers.map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
          }),
      ),
    );
  };

  try {
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const server = net.createServer();
      server.unref();
      const allocatedPort = await new Promise<number>((resolve, reject) => {
        server.once('error', reject);
        server.listen({ port: 0, host, exclusive: true }, () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') {
            resolve(addr.port);
          } else {
            reject(new Error('Không xác định được cổng ephemeral loopback'));
          }
        });
      });
      heldServers.push(server);
      if (!excludePorts.has(allocatedPort)) {
        return allocatedPort;
      }
    }
    throw new Error('Không tìm được cổng loopback trống không trùng lặp');
  } finally {
    await closeAllHeld();
  }
}

export async function resolveIsolatedE2ePorts(
  env: NodeJS.ProcessEnv = process.env,
  defaults: E2ePorts = DEFAULT_E2E_PORTS,
): Promise<E2ePorts> {
  const explicitMock = parseValidPort(env.E2E_MOCK_PORT);
  const explicitServer = parseValidPort(env.E2E_SERVER_PORT);
  const explicitClient = parseValidPort(env.E2E_CLIENT_PORT);

  const used = new Set<number>();
  const registerExplicit = (port: number | undefined): void => {
    if (port === undefined) return;
    if (used.has(port)) {
      throw new Error(
        'E2E_MOCK_PORT, E2E_SERVER_PORT, E2E_CLIENT_PORT phải là 3 cổng khác nhau',
      );
    }
    used.add(port);
  };

  registerExplicit(explicitMock);
  registerExplicit(explicitServer);
  registerExplicit(explicitClient);

  const pickPort = async (
    explicit: number | undefined,
    preferred: number,
  ): Promise<number> => {
    if (explicit !== undefined) {
      return explicit;
    }
    if (!used.has(preferred) && !(await isLoopbackPortBusy(preferred))) {
      used.add(preferred);
      return preferred;
    }
    const allocated = await allocateFreeLoopbackPort(used);
    used.add(allocated);
    return allocated;
  };

  const mockPort = await pickPort(explicitMock, defaults.mockPort);
  const serverPort = await pickPort(explicitServer, defaults.serverPort);
  const clientPort = await pickPort(explicitClient, defaults.clientPort);

  const resolved: E2ePorts = { mockPort, serverPort, clientPort };
  assertDistinctPorts(resolved);
  return resolved;
}

export function ensureE2ePortsInEnv(
  env: NodeJS.ProcessEnv = process.env,
  defaults: E2ePorts = DEFAULT_E2E_PORTS,
): E2ePorts {
  const explicitMock = parseValidPort(env.E2E_MOCK_PORT);
  const explicitServer = parseValidPort(env.E2E_SERVER_PORT);
  const explicitClient = parseValidPort(env.E2E_CLIENT_PORT);

  if (
    explicitMock !== undefined &&
    explicitServer !== undefined &&
    explicitClient !== undefined
  ) {
    const resolved: E2ePorts = {
      mockPort: explicitMock,
      serverPort: explicitServer,
      clientPort: explicitClient,
    };
    assertDistinctPorts(resolved);
    env.E2E_MOCK_PORT = String(resolved.mockPort);
    env.E2E_SERVER_PORT = String(resolved.serverPort);
    env.E2E_CLIENT_PORT = String(resolved.clientPort);
    return resolved;
  }

  const rawJson = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', PROBE_PORTS_ESM_SCRIPT],
    {
      env: {
        ...env,
        E2E_PREF_MOCK_PORT: String(defaults.mockPort),
        E2E_PREF_SERVER_PORT: String(defaults.serverPort),
        E2E_PREF_CLIENT_PORT: String(defaults.clientPort),
      },
      encoding: 'utf8',
    },
  ).trim();

  const parsed = JSON.parse(rawJson) as Partial<E2ePorts>;
  const mockPort =
    typeof parsed.mockPort === 'number'
      ? parseValidPort(String(parsed.mockPort))
      : undefined;
  const serverPort =
    typeof parsed.serverPort === 'number'
      ? parseValidPort(String(parsed.serverPort))
      : undefined;
  const clientPort =
    typeof parsed.clientPort === 'number'
      ? parseValidPort(String(parsed.clientPort))
      : undefined;

  if (
    mockPort === undefined ||
    serverPort === undefined ||
    clientPort === undefined
  ) {
    throw new Error(`Kết quả phân giải cổng E2E không hợp lệ: ${rawJson}`);
  }

  const resolved: E2ePorts = { mockPort, serverPort, clientPort };
  assertDistinctPorts(resolved);
  env.E2E_MOCK_PORT = String(resolved.mockPort);
  env.E2E_SERVER_PORT = String(resolved.serverPort);
  env.E2E_CLIENT_PORT = String(resolved.clientPort);
  return resolved;
}
