// Cases for request-input.yaml in plain JavaScript, which has no types to go by.
import fs from "node:fs";
import { readFile } from "node:fs/promises";

import axios from "axios";

app.get("/express", async (req, res) => {
  // ruleid: coding-kit.ssrf
  await axios.get(req.query.url);
  // ok: coding-kit.ssrf
  await axios.get(`https://api.example.com/items/${req.params.id}`);
  const { body, params: route } = req;
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${route.name}`);
  // ruleid: coding-kit.path-traversal
  fs.createReadStream(`/srv/files/${route.name}`).pipe(res);
  // ok: coding-kit.path-traversal
  await readFile("/srv/files/terms.html");
  // ruleid: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE name = '${body.name}'`);
  // ok: coding-kit.sql-injection
  await pool.query("SELECT id FROM users WHERE name = $1", [body.name]);
});

// Next.js.
export async function GET(request, { params }) {
  const { host } = await params;
  // ruleid: coding-kit.ssrf
  return fetch(`https://${host}/status`);
}

export async function importFeed(formData) {
  "use server";
  // ruleid: coding-kit.ssrf
  await fetch(formData.get("url"));
}

// tRPC and TanStack Start.
export const preview = t.procedure.input(Link).query(async ({ ctx, input }) => {
  // ruleid: coding-kit.ssrf
  await fetch(input.url);
  // ok: coding-kit.ssrf
  await fetch(ctx.config.hook);
});

export const load = createServerFn({ method: "POST" }).handler(async ({ data }) => {
  // ruleid: coding-kit.ssrf
  return fetch(data.url);
});

// Opengrep 2.2.0 crashes when a rule looks into an `if` that starts like this one, and then leaves out the whole file.
export function label(node, text) {
  if (text) (node.first ?? node).title = text;
}
