import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const TEST_ID = "G-TEST123456";

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function readMatching(root, pattern) {
  let haystack = "";
  try {
    for (const file of walk(root)) {
      if (!pattern.test(file)) continue;
      try {
        haystack += readFileSync(file, "utf8");
      } catch {}
    }
  } catch {}
  return haystack;
}

function runBuild(envExtra) {
  const build = spawnSync("npm", ["run", "build"], {
    env: {
      ...process.env,
      ...envExtra,
    },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (build.status !== 0) {
    process.stderr.write(build.stdout ?? "");
    process.stderr.write(build.stderr ?? "");
    console.error("check-ga-build: npm run build failed");
    process.exit(build.status ?? 1);
  }
}

function hasGtagLoader(haystack) {
  return haystack.includes("gtag/js") || haystack.includes("gtag.js");
}

function hasEmittedGtag(haystack) {
  return (
    haystack.includes("googletagmanager.com/gtag") ||
    haystack.includes('id="ga4-init"') ||
    haystack.includes("gtag('config'") ||
    haystack.includes('gtag("config"')
  );
}

runBuild({ NEXT_PUBLIC_GA_MEASUREMENT_ID: "" });
const unsetHtml = readMatching(".next", /\.html$/);
if (hasEmittedGtag(unsetHtml) || unsetHtml.includes(TEST_ID)) {
  console.error(
    "check-ga-build: unset/empty GA build must not emit gtag scripts in HTML",
  );
  process.exit(1);
}

runBuild({ NEXT_PUBLIC_GA_MEASUREMENT_ID: TEST_ID });
const built = readMatching(".next", /\.(js|html|json|rsc|map)$/);

const missing = [];
if (!built.includes(TEST_ID)) missing.push(TEST_ID);
if (!hasGtagLoader(built)) missing.push("gtag/js");

if (missing.length) {
  console.error(
    `check-ga-build: build output missing: ${missing.join(", ")}`,
  );
  process.exit(1);
}

console.log(
  `check-ga-build: ok (unset HTML has no gtag; found ${TEST_ID} and gtag/js)`,
);
