const { defineConfig, devices } = require('@playwright/test');

const baseURL = 'http://127.0.0.1:4178';

module.exports = defineConfig({
    testDir: './e2e',
    workers: 1,
    forbidOnly: !!process.env.CI,
    use: {
        baseURL,
        locale: 'en-US',
        timezoneId: 'UTC',
        trace: 'retain-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: {
        command: 'node e2e/server.cjs',
        env: { E2E_BASE_URL: baseURL },
        url: `${baseURL}/health`,
        timeout: 150_000,
        reuseExistingServer: false,
        gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
    },
});
