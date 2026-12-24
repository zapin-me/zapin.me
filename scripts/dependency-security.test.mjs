import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);

function resolvedVersion(project, dependency) {
  const lockfile = JSON.parse(
    readFileSync(new URL(`${project}/package-lock.json`, root), "utf8"),
  );
  return lockfile.packages?.[`node_modules/${dependency}`]?.version;
}

function assertAtLeast(actual, minimum, dependency, project) {
  assert.ok(actual, `${dependency} must be resolved in ${project}`);
  const actualParts = actual.split(".").map(Number);
  const minimumParts = minimum.split(".").map(Number);

  for (let index = 0; index < 3; index += 1) {
    if (actualParts[index] > minimumParts[index]) return;
    if (actualParts[index] < minimumParts[index]) {
      assert.fail(
        `${dependency} ${actual} in ${project} is below the secure minimum ${minimum}`,
      );
    }
  }
}

// GHSA-6pq8-jhm2-2vcw (medium): qs.stringify arrayFormat "comma" TypeError
test("backend resolves qs at the patched minimum", () => {
  assertAtLeast(resolvedVersion("0_backend", "qs"), "6.16.1", "qs", "0_backend");
});

test("frontend resolves qs at the patched minimum", () => {
  assertAtLeast(resolvedVersion("1_frontend", "qs"), "6.16.1", "qs", "1_frontend");
});

test("backend resolves undici at the patched minimum", () => {
  assertAtLeast(
    resolvedVersion("0_backend", "undici"),
    "6.28.1",
    "undici",
    "0_backend",
  );
});

test("frontend resolves postcss-selector-parser at the patched minimum", () => {
  assertAtLeast(
    resolvedVersion("1_frontend", "postcss-selector-parser"),
    "6.1.6",
    "postcss-selector-parser",
    "1_frontend",
  );
});

test("frontend resolves glob at the patched minimum", () => {
  // GHSA-3g3m-2fjr-6pw4 (medium), production path via tailwindcss -> sucrase
  assertAtLeast(resolvedVersion("1_frontend", "glob"), "14.0.2", "glob", "1_frontend");
});

test("frontend production minimatch installs are patched", () => {
  // GHSA-g3hv-75wg-m249 (medium) has no fix below 11.0.1; dev-only lint
  // tooling may still carry older copies, production paths may not.
  const lockfile = JSON.parse(
    readFileSync(new URL("1_frontend/package-lock.json", root), "utf8"),
  );
  for (const [path, entry] of Object.entries(lockfile.packages)) {
    if (!/(^|\/)node_modules\/minimatch$/.test(path) || entry.dev === true) continue;
    assertAtLeast(entry.version, "11.0.1", `minimatch (${path})`, "1_frontend");
  }
});

test("every minimatch install, dev included, is outside the GHSA-g3hv-75wg-m249 range", () => {
  // Vulnerable >= 7.0.0 < 11.0.1; eslint 8's minimatch 3.x is outside it.
  for (const project of ["0_backend", "1_frontend"]) {
    const lockfile = JSON.parse(
      readFileSync(new URL(`${project}/package-lock.json`, root), "utf8"),
    );
    for (const [path, entry] of Object.entries(lockfile.packages)) {
      if (!/(^|\/)node_modules\/minimatch$/.test(path)) continue;
      if (Number(entry.version.split(".")[0]) < 7) continue;
      assertAtLeast(entry.version, "11.0.1", `minimatch (${path})`, project);
    }
  }
});

test("the full audit gate allowlist holds only the dev-only glob 7 advisory", async () => {
  // GHSA-c6wh-w8c3-cv3g (moderate) covers glob <= 14.0.5 with no 7.x fix; the
  // only affected copy is eslint 8 -> file-entry-cache -> flat-cache -> rimraf
  // -> glob 7, and clearing it needs eslint 10. Add an entry only with a
  // documented, dev-only reason.
  const { ALLOWLIST } = await import("./audit-gate.mjs");
  assert.deepEqual(ALLOWLIST, [
    { name: "glob", url: "https://github.com/advisories/GHSA-c6wh-w8c3-cv3g" },
  ]);
});

test("every frontend glob install below the GHSA-c6wh-w8c3-cv3g fix is development-only", () => {
  const lockfile = JSON.parse(
    readFileSync(new URL("1_frontend/package-lock.json", root), "utf8"),
  );
  for (const [path, entry] of Object.entries(lockfile.packages)) {
    if (!/(^|\/)node_modules\/glob$/.test(path)) continue;
    const [major, minor, patch] = entry.version.split(".").map(Number);
    const patched = major > 14 || (major === 14 && (minor > 0 || patch >= 6));
    if (!patched) assert.equal(entry.dev, true, `glob ${entry.version} at ${path} ships to production`);
  }
});

test("frontend resolves zod at the patched minimum", () => {
  // GHSA-mrhx-c7xc-m3w5 (high); no 3.x fix exists
  assertAtLeast(resolvedVersion("1_frontend", "zod"), "4.6.6", "zod", "1_frontend");
});

test("frontend resolves next at the patched minimum", () => {
  // GHSA-2464-fhr4-w9xw (critical RCE) and GHSA-p3m5-59mp-jv5r (high DoS);
  // GHSA-f3mh-rxg3-f5g2 (Edge HttpOnly cookie exposure) and
  // GHSA-7qx7-33qx-rqx2 (image optimization SVG rejection bypass)
  assertAtLeast(resolvedVersion("1_frontend", "next"), "15.5.29", "next", "1_frontend");
});

function installs(project, dependency) {
  const lockfile = JSON.parse(
    readFileSync(new URL(`${project}/package-lock.json`, root), "utf8"),
  );
  const pattern = new RegExp(`(^|/)node_modules/${dependency}$`);
  return Object.entries(lockfile.packages).filter(([path]) => pattern.test(path));
}

test("every backend tar install is on the patched 8.x line", () => {
  // GHSA-ph3c-p786-j4rp is fixed in 7.5.24; the remaining tar 7.x advisories
  // (PAX parsing, symlink containment escapes, extraction deadlocks) are fixed
  // only in tar 8. node-gyp 13.2.0 (nodejs/node-gyp#3396) is the first node-gyp
  // that builds sqlite3 from source with tar 8.
  const found = installs("0_backend", "tar");
  assert.ok(found.length > 0, "tar must be resolved in 0_backend");
  for (const [path, entry] of found) {
    assertAtLeast(entry.version, "8.0.5", `tar (${path})`, "0_backend");
  }
});

test("every backend node-gyp install understands the tar 8 API", () => {
  // node-gyp 12.x/13.0-13.1 fail with "extract needs input or file" on tar 8,
  // which breaks the source build of sqlite3 in the backend image.
  const found = installs("0_backend", "node-gyp");
  assert.ok(found.length > 0, "node-gyp must be resolved in 0_backend");
  for (const [path, entry] of found) {
    assertAtLeast(entry.version, "13.2.0", `node-gyp (${path})`, "0_backend");
  }
});

test("every frontend glob 13+/14 install is patched", () => {
  // ignore patterns lacked the braceExpandMax limit (>= 13.0.5, <= 14.0.5)
  for (const [path, entry] of installs("1_frontend", "glob")) {
    if (Number(entry.version.split(".")[0]) < 13) continue;
    assertAtLeast(entry.version, "14.0.6", `glob (${path})`, "1_frontend");
  }
});

test("every minimatch 7+ install is outside the 11.0.x cache and wildcard advisories", () => {
  // Quadratic wildcard compile (<= 11.0.6), unbounded pattern cache (<= 11.0.7)
  // and GHSA-3924-r96c-gp9w proto-key cache weighting (11.0.6 - 11.0.9)
  for (const project of ["0_backend", "1_frontend"]) {
    for (const [path, entry] of installs(project, "minimatch")) {
      if (Number(entry.version.split(".")[0]) < 7) continue;
      assertAtLeast(entry.version, "11.0.10", `minimatch (${path})`, project);
    }
  }
});

test("every ws install is patched against unbounded pong responses", () => {
  // GHSA-37g9-w4hg-h9qr (high): memory exhaustion DoS, fixed in ws 8.23.0.
  // The backend Socket.IO server and the Phoenix WebSocket client both use it.
  for (const project of ["0_backend", "1_frontend"]) {
    const found = installs(project, "ws");
    assert.ok(found.length > 0, `ws must be resolved in ${project}`);
    for (const [path, entry] of found) {
      assertAtLeast(entry.version, "8.23.0", `ws (${path})`, project);
    }
  }
});

test("every engine.io install is patched against the upgrade-error DoS", () => {
  // GHSA-v775-f652-7rv6 (high), fixed in engine.io 6.6.12
  for (const project of ["0_backend", "1_frontend"]) {
    for (const [path, entry] of installs(project, "engine.io")) {
      assertAtLeast(entry.version, "6.6.12", `engine.io (${path})`, project);
    }
  }
});

test("every frontend cross-spawn 7.x install is patched", () => {
  // GHSA-ghv9-86vm-4v8m (critical) and GHSA-m6qr-m48x-3xhh, fixed in 7.1.0
  for (const [path, entry] of installs("1_frontend", "cross-spawn")) {
    if (Number(entry.version.split(".")[0]) !== 7) continue;
    assertAtLeast(entry.version, "7.1.0", `cross-spawn (${path})`, "1_frontend");
  }
});

test("every axios install is patched against the absolute-URL bypass", () => {
  // GHSA-26pv-57r2-4g6r (moderate), fixed in axios 1.22.0
  for (const project of ["0_backend", "1_frontend"]) {
    const found = installs(project, "axios");
    assert.ok(found.length > 0, `axios must be resolved in ${project}`);
    for (const [path, entry] of found) {
      assertAtLeast(entry.version, "1.22.0", `axios (${path})`, project);
    }
  }
});

test("every semver install is patched against the range-parsing ReDoS", () => {
  // GHSA-rfgr-cjwv-66j6 (moderate), fixed in 6.3.2 and 7.8.6
  for (const project of ["0_backend", "1_frontend"]) {
    for (const [path, entry] of installs(project, "semver")) {
      const minimum = Number(entry.version.split(".")[0]) >= 7 ? "7.8.6" : "6.3.2";
      assertAtLeast(entry.version, minimum, `semver (${path})`, project);
    }
  }
});
