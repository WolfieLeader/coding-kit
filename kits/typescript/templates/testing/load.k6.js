import { check } from "k6";
// Copy-and-adapt k6 load, latency-SLO, and rate-limit smoke script.
// Run: BASE_URL=http://127.0.0.1:8787 READ_PATH=/api/items k6 run kits/typescript/templates/testing/load.k6.js
import http from "k6/http";
import { Counter } from "k6/metrics";

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:8787";
// A route that reads the database. /healthz asks nothing, so it stays fast while requests queue for a connection.
const READ_PATH = __ENV.READ_PATH || "/api/items";

const rateLimited = new Counter("rate_limited_responses");

export const options = {
  scenarios: {
    steady_read: {
      // Requests start on time, however slow the answers are. With `constant-vus` a slow server gets fewer
      // requests, and the wait that users would have never shows ("coordinated omission").
      executor: "constant-arrival-rate",
      rate: Number(__ENV.RATE || 50),
      timeUnit: "1s",
      duration: __ENV.DURATION || "30s",
      preAllocatedVUs: Number(__ENV.VUS || 50),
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
    // A request that found no free VU was never sent, so no other number here counts it.
    "dropped_iterations{scenario:steady_read}": ["count==0"],
    "http_req_failed{scenario:steady_read}": ["rate<0.01"],
    "http_req_failed{scenario:abuse_burst}": ["rate<0.01"],
    // The burst is there to meet the rate limit. With 401 alone, nothing limits the guesses at a password.
    rate_limited_responses: ["count>0"],
    "http_req_duration{scenario:steady_read}": ["p(95)<200", "p(99)<500"],
  },
};

export function steadyRead() {
  const res = http.get(`${BASE_URL}${READ_PATH}`, { timeout: "5s" });
  check(res, {
    "read status is 200": (r) => r.status === 200,
    "read returns json": (r) => String(r.headers["Content-Type"] || "").includes("application/json"),
  });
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
  if (res.status === 429) rateLimited.add(1);
  // Expect either clean 401 rejection or 429 rate-limit — never a 5xx server crash.
  check(res, {
    "auth endpoint rejects cleanly (401 or 429)": (r) => r.status === 401 || r.status === 429,
    "error response is non-cacheable": (r) => String(r.headers["Cache-Control"] || "").includes("no-store"),
  });
}
