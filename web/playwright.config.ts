import { defineConfig, devices } from "@playwright/test";

const port = process.env.PORT ?? "4182";
const url = `http://localhost:${port}/cloth-lab/`;

export default defineConfig({
  testDir: "test/browser",
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: url },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "bun run preview",
    env: { PORT: port },
    url,
    reuseExistingServer: false,
  },
});
