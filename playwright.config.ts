import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const baseURL = "http://127.0.0.1:3187";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL },
  webServer: {
    command: "npm start -- --port 3187",
    url: baseURL,
    env: { UNDERTEXT_OFFLINE: "1", UNDERTEXT_DB_PATH: join(tmpdir(), `undertext-${randomUUID()}.sqlite`) },
    reuseExistingServer: false,
  },
});
