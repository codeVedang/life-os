const { spawnSync } = require("node:child_process");
const api = process.env.NEXT_PUBLIC_LIFE_API;
if (
  !api ||
  new URL(api).protocol !== "https:" ||
  new URL(api).origin !== api ||
  (new URL(api).hostname.endsWith(".invalid") &&
    process.env.LIFE_TEST_BUILD !== "1")
)
  throw Error(
    "Set NEXT_PUBLIC_LIFE_API to your trusted HTTPS backend origin with no trailing slash.",
  );
const build = spawnSync(
  process.execPath,
  [require.resolve("next/dist/bin/next"), "build"],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      LIFE_HOSTING_BUILD: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
);
if (build.status !== 0) process.exit(1);
require("node:fs").accessSync("firebase-out/index.html");
