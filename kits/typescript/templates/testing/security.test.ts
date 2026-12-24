import { describe, expect, it } from "vitest";

import { AppError } from "../ts/errors.ts";
import { errorResponse, jsonResponse } from "../ts/respond.ts";

/**
 * Copy-and-adapt security & authorization invariant test template.
 *
 * Replace `handleGetInvoice` with your real HTTP handler (e.g., `app.request(...)`
 * in Hono or a TanStack Start server handler) and keep the full caller matrix:
 * anonymous -> 401, wrong role -> 403, cross-tenant -> 404, owner -> 200.
 */

interface Principal {
  readonly userId: string;
  readonly tenantId: string;
  readonly role: "member" | "admin";
}

interface Invoice {
  readonly id: string;
  readonly tenantId: string;
  readonly totalCents: number;
}

const INVOICES: readonly Invoice[] = [{ id: "inv_1", tenantId: "tenant_a", totalCents: 4900 }];

function handleGetInvoice(principal: Principal | null, invoiceId: string): Response {
  if (principal === null) {
    return errorResponse(new AppError({ code: "UNAUTHORIZED", message: "Authentication required." }));
  }
  const invoice = INVOICES.find((row) => row.id === invoiceId);
  if (invoice === undefined) {
    return errorResponse(new AppError({ code: "NOT_FOUND", message: "Invoice not found." }));
  }
  // Enforce tenant isolation BEFORE role or field checks. Not 403, which says that the invoice exists.
  if (invoice.tenantId !== principal.tenantId) {
    return errorResponse(new AppError({ code: "NOT_FOUND", message: "Invoice of another tenant." }));
  }
  if (principal.role !== "admin") {
    return errorResponse(new AppError({ code: "FORBIDDEN", message: "Admin role required." }));
  }
  return jsonResponse(invoice, { sensitive: true });
}

describe("authorization matrix and response security invariants", () => {
  it.each<{
    readonly name: string;
    readonly principal: Principal | null;
    readonly invoiceId: string;
    readonly expectedStatus: number;
  }>([
    { name: "anonymous caller is rejected with 401", principal: null, invoiceId: "inv_1", expectedStatus: 401 },
    {
      name: "non-admin member in same tenant is rejected with 403",
      principal: { userId: "u1", tenantId: "tenant_a", role: "member" },
      invoiceId: "inv_1",
      expectedStatus: 403,
    },
    {
      name: "admin from another tenant gets the 404 of an invoice that doesn't exist (cross-tenant isolation)",
      principal: { userId: "u2", tenantId: "tenant_b", role: "admin" },
      invoiceId: "inv_1",
      expectedStatus: 404,
    },
    {
      name: "missing resource returns 404 for authenticated caller",
      principal: { userId: "u3", tenantId: "tenant_a", role: "admin" },
      invoiceId: "inv_missing",
      expectedStatus: 404,
    },
    {
      name: "same-tenant admin reads invoice with 200",
      principal: { userId: "u3", tenantId: "tenant_a", role: "admin" },
      invoiceId: "inv_1",
      expectedStatus: 200,
    },
  ])("$name", ({ principal, invoiceId, expectedStatus }) => {
    const res = handleGetInvoice(principal, invoiceId);
    expect(res.status).toBe(expectedStatus);
    // Sensitive payloads and all errors must never be cached by shared intermediaries.
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
