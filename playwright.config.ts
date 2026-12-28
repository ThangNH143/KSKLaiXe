import fs from 'node:fs';
import { defineConfig } from '@playwright/test';
import { ensureE2ePortsInEnv } from './tests/e2e/e2ePorts.js';

const SYSTEM_CHROME_PATH =
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SYSTEM_EDGE_PATH =
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

function resolveBrowserExecutablePath(): string | undefined {
  if (fs.existsSync(SYSTEM_CHROME_PATH)) {
    return SYSTEM_CHROME_PATH;
  }
  if (fs.existsSync(SYSTEM_EDGE_PATH)) {
    return SYSTEM_EDGE_PATH;
  }
  return undefined;
}

const executablePath = resolveBrowserExecutablePath();

const e2ePorts = ensureE2ePortsInEnv(process.env);
const e2eClientUrl = `http://127.0.0.1:${e2ePorts.clientPort}`;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.e2e.spec.ts',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: e2eClientUrl,
    headless: true,
    viewport: { width: 1280, height: 900 },
    actionTimeout: 15_000,
    trace: 'off',
    ...(executablePath
      ? {
          launchOptions: {
            executablePath,
          },
        }
      : {}),
  },
  webServer: {
    command: 'node node_modules/tsx/dist/cli.mjs tests/e2e/dev-mock-server.ts',
    url: e2eClientUrl,
    reuseExistingServer: false,
    timeout: 45_000,
    env: {
      ...process.env,
      E2E_MOCK_PORT: String(e2ePorts.mockPort),
      E2E_SERVER_PORT: String(e2ePorts.serverPort),
      E2E_CLIENT_PORT: String(e2ePorts.clientPort),
    },
  },
});
