// Copy-and-adapt k6 load, latency-SLO, and rate-limit smoke script.
// Run: BASE_URL=http://127.0.0.1:8787 k6 run kits/typescript/templates/testing/load.k6.js
import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:8787";

export const options = {
  scenarios: {
    steady_read: {
      executor: "constant-vus",
      vus: Number(__ENV.VUS || 10),
      duration: __ENV.DURATION || "30s",
      exec: "steadyRead",
    },
    abuse_burst: {
      executor: "per-vu-iterations",
      vus: 5,
      iterations: 20,
      startTime: "5s",
      exec: "abuseBurst",
    },
  },
  thresholds: {
    "http_req_failed{scenario:steady_read}": ["rate<0.01"],
    "http_req_failed{scenario:abuse_burst}": ["rate<0.01"],
    "http_req_duration{scenario:steady_read}": ["p(95)<200", "p(99)<500"],
  },
};

export function steadyRead() {
  const res = http.get(`${BASE_URL}/healthz`, { timeout: "5s" });
  check(res, {
    "healthz status is 200": (r) => r.status === 200,
    "healthz returns json": (r) => String(r.headers["Content-Type"] || "").includes("application/json"),
  });
  sleep(0.2);
}

export function abuseBurst() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: "probe@example.com", password: "invalid-password" }),
    {
      headers: { "Content-Type": "application/json" },
      // Treat 401/429 as expected outcomes so only 5xx or unexpected 2xx count as failed requests.
      responseCallback: http.expectedStatuses(401, 429),
      timeout: "5s",
    },
  );
  // Expect either clean 401 rejection or 429 rate-limit — never a 5xx server crash.
  check(res, {
    "auth endpoint rejects cleanly (401 or 429)": (r) => r.status === 401 || r.status === 429,
    "error response is non-cacheable": (r) => String(r.headers["Cache-Control"] || "").includes("no-store"),
  });
}
