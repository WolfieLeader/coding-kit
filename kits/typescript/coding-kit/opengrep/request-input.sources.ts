// Cases for request-input.yaml about where input comes in, and about the clients that send a request.
import { promises } from "node:fs";
import * as fsp from "node:fs/promises";
import { readFile } from "node:fs/promises";

import axios from "axios";
import got from "got";
import ky from "ky";
import { headers } from "next/headers";
import { ofetch } from "ofetch";

// Express and Fastify.
express.get("/proxy", async (req, res) => {
  // ruleid: coding-kit.ssrf
  await fetch(req.query.url);
  // ruleid: coding-kit.ssrf
  await fetch(`https://${req.params.host}/status`);
  const { hook } = req.body;
  // ruleid: coding-kit.ssrf
  await axios.post(hook, { ok: true });
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${req.params.name}`);
  // ruleid: coding-kit.sql-injection
  await pool.query(`SELECT id FROM users WHERE name = '${req.body.name}'`);
  // ok: coding-kit.ssrf
  await fetch(`https://api.example.com/items/${req.params.id}`);
  // ok: coding-kit.sql-injection
  await pool.query("SELECT id FROM users WHERE name = $1", [req.body.name]);
  // The body is what goes there, and not where it goes.
  // ok: coding-kit.ssrf
  await axios.post("https://api.example.com/items", req.body);
  res.end();
});

fastify.get("/proxy", async (request) => {
  // ruleid: coding-kit.ssrf
  return fetch(request.query.url);
});

// Next.js: anyone can call an exported function of a "use server" file or a function with that line in it.
export async function importFeed(formData: FormData) {
  "use server";
  // ruleid: coding-kit.ssrf
  await fetch(String(formData.get("url")));
  // ok: coding-kit.ssrf
  await fetch("https://api.example.com/feeds", { method: "POST", body: formData });
}

export const saveNote = async (name: string, text: string) => {
  "use server";
  // ruleid: coding-kit.path-traversal
  await promises.writeFile(`/srv/notes/${name}`, text);
  // ok: coding-kit.path-traversal
  await promises.writeFile("/srv/notes/last", text);
};

// Nothing says that a caller sends this one.
export async function readFeed(url: string) {
  // ok: coding-kit.ssrf
  return fetch(url);
}

export async function Page() {
  const incoming = await headers();
  // ruleid: coding-kit.ssrf
  await fetch(`https://${incoming.get("x-forwarded-host")}/internal`);
  // ruleid: coding-kit.ssrf
  await fetch(`https://${(await headers()).get("host")}/internal`);
  // ok: coding-kit.ssrf
  return fetch("https://api.example.com/me", { headers: await headers() });
}

// Astro.
export const ALL: APIRoute = async ({ params, url }) => {
  // ruleid: coding-kit.ssrf
  await fetch(url.searchParams.get("u") ?? "");
  // ruleid: coding-kit.ssrf
  return fetch(`https://${params.host}/status`);
};

export const PUT: APIRoute = async (context) => {
  const body = await context.request.json();
  // ruleid: coding-kit.ssrf
  await fetch(body.url);
  // ruleid: coding-kit.path-traversal
  return new Response(await readFile(`/srv/files/${context.params.name}`));
};

// tRPC.
export const router = t.router({
  // ruleid: coding-kit.ssrf
  preview: t.procedure.input(Link).query(({ input }) => fetch(input.url)),
  forward: t.procedure.input(Link).mutation(async ({ ctx, input }) => {
    // ruleid: coding-kit.ssrf
    const response = await fetch(input.url);
    // ok: coding-kit.ssrf
    await fetch(ctx.config.hook);
    return response.status;
  }),
  find: t.procedure.input(Link).query(async (opts) => {
    // ruleid: coding-kit.sql-injection
    return await db.execute(sql.raw(`SELECT id FROM links WHERE url = '${opts.input.url}'`));
  }),
});

// The input of a procedure, a server function and a route, under a name of its own.
export const saveLink = t.procedure.input(Link).mutation(async ({ ctx: server, input: link }) => {
  // ruleid: coding-kit.ssrf
  await fetch(link.url);
  // ok: coding-kit.ssrf
  await fetch(server.config.hook);
});

export const importLink = createServerFn({ method: "POST" }).handler(async ({ context: server, data: link }) => {
  // ruleid: coding-kit.ssrf
  await fetch(link.url);
  // ok: coding-kit.ssrf
  await fetch(server.hook);
});

export async function HEAD(_request: Request, { params: route }: { params: Promise<{ host: string }> }) {
  // ruleid: coding-kit.ssrf
  return fetch(`https://${(await route).host}/status`);
}

// Other clients.
app.get("/clients", async (c) => {
  const url = c.req.query("url") ?? "";
  // ruleid: coding-kit.ssrf
  await axios(url);
  // ruleid: coding-kit.ssrf
  await axios.get(url, { timeout: 1000 });
  // ruleid: coding-kit.ssrf
  await axios({ method: "GET", url });
  // ruleid: coding-kit.ssrf
  await axios.request({ url: url, method: "GET" });
  // ruleid: coding-kit.ssrf
  await got(url);
  // ruleid: coding-kit.ssrf
  await got.post(url);
  // ruleid: coding-kit.ssrf
  await ky(url);
  // ruleid: coding-kit.ssrf
  await ky.get(url).json();
  // ruleid: coding-kit.ssrf
  await ofetch(url);
  // ruleid: coding-kit.ssrf
  await Bun.fetch(url);
  // ok: coding-kit.ssrf
  await axios.get("https://api.example.com/items", { params: { url } });
  // ok: coding-kit.ssrf
  await ky.get(`https://api.example.com/items/${url}`);
  // ok: coding-kit.ssrf
  await axios.isAxiosError(url);
  // ok: coding-kit.ssrf
  return c.body(null, 204);
});

// The parts of a request, taken out of it by name.
fastify.get("/typed", async (request) => {
  const { url, name: file } = request.query as { url: string; name: string };
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${file}`);
  // ruleid: coding-kit.ssrf
  return fetch(url);
});

express.get("/parts", async (req, res) => {
  const { query, params: route, app: server } = req;
  // ruleid: coding-kit.ssrf
  await fetch(query.url);
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${route.name}`);
  // ok: coding-kit.ssrf
  await fetch(server.hook);
  res.end();
});

express.post("/parts", async (req, res) => {
  let {
    body,
    query: { url: hook },
  } = req;
  // ruleid: coding-kit.ssrf
  await fetch(body.url);
  res.end(hook);
});

// The name of an input can be that of a constant, and of a field in a type. A callback or a loop can use it for something else.
const target = "https://api.example.com/items";

express.post("/names", async (req, res) => {
  const { url: target, query } = req;
  const rows = (await loadRows()) as { query: string }[];
  // ruleid: coding-kit.ssrf
  await fetch(target);
  // ruleid: coding-kit.ssrf
  await fetch(query.url);
  // ok: coding-kit.ssrf
  await Promise.all(rows.map(({ query }) => fetch(query)));
  // ok: coding-kit.ssrf
  await Promise.all(HOOKS.map((target) => fetch(target)));
  // ok: coding-kit.ssrf
  await Promise.all(Object.entries(HOOKS).map(([name, target]) => fetch(target, { headers: { name } })));
  for (const target of HOOKS) {
    // ok: coding-kit.ssrf
    await fetch(target);
  }
  res.end();
});

export const readIntro = createServerFn().handler(async ({ data }) => {
  // ok: coding-kit.path-traversal
  const intro = await readFile(path.join("/srv/files", "data"));
  return intro.toString(data.encoding);
});

// A `catch`, a function and a block can use the name for something else too, up to their end.
express.post("/scopes", async (req, res) => {
  const { url, query } = req;
  if (query.count) {
    const query = "SELECT count(*) FROM links";
    // ok: coding-kit.sql-injection
    await pool.query(query);
  }
  if (query.last) {
    let url;
    url = HOOKS.at(-1);
    // ok: coding-kit.ssrf
    await fetch(url);
  }
  async function send(url: string) {
    // ok: coding-kit.ssrf
    await fetch(url);
  }
  await send("https://api.example.com/items");
  // ok: coding-kit.ssrf
  await Promise.all((await loadLinks()).map(({ url }: { url: string }) => fetch(url)));
  // ok: coding-kit.ssrf
  await Promise.all(Object.entries(HOOKS).map(([url, name]) => fetch(url, { headers: { name } })));
  // ok: coding-kit.ssrf
  await Promise.all(Object.entries(HOOKS).map(([name, url]: [string, string]) => fetch(url, { headers: { name } })));
  // ok: coding-kit.ssrf
  await withRetry((...url: Parameters<typeof fetch>) => fetch(...url));
  for (const url in HOOKS) {
    // ok: coding-kit.ssrf
    await fetch(url);
  }
  try {
    // ruleid: coding-kit.ssrf
    await fetch(url);
  } catch (url) {
    // ok: coding-kit.ssrf
    await fetch(url);
  }
  try {
    await send("https://api.example.com/last");
  } catch (url) {
    // ok: coding-kit.ssrf
    await fetch(url);
  } finally {
    // ruleid: coding-kit.ssrf
    await fetch(url);
  }
  res.end();
});

export const TRACE: APIRoute = async ({ url }) => {
  // ok: coding-kit.ssrf
  await Promise.all(HOOKS.map((url) => fetch(url)));
  // ruleid: coding-kit.ssrf
  return fetch(url);
};

export const sendLink = createServerFn()
  // ok: coding-kit.ssrf
  .middleware([withRetry((url: string) => fetch(url))])
  .handler(async ({ data: { url } }) => {
    // ok: coding-kit.ssrf
    await Promise.all(HOOKS.map((url) => fetch(url)));
    // ruleid: coding-kit.ssrf
    return fetch(url);
  });

export const linkHandlers = (handlers: Handlers) =>
  handlers
    .handle("send", async ({ payload }) => {
      // ok: coding-kit.ssrf
      await Promise.all(HOOKS.map((payload) => fetch(payload)));
      // ruleid: coding-kit.ssrf
      return fetch(payload.url);
    })
    .handle("sendTyped", async ({ payload }: { payload: { url: string } }) => {
      // ok: coding-kit.ssrf
      await Promise.all(HOOKS.map((payload) => fetch(payload)));
      // ruleid: coding-kit.ssrf
      return fetch(payload.url);
    });

// Only the second handler gets a `query`.
export const reportHandlers = (handlers: Handlers) =>
  handlers
    .handle("count", async () => {
      const query = "SELECT count(*) FROM links";
      // ok: coding-kit.sql-injection
      return pool.query(query);
    })
    .handle("open", async ({ query }) => {
      // ruleid: coding-kit.ssrf
      return fetch(query.url);
    });

// But a key and a default are still the input, and so is a name that is taken out of the request again.
express.put("/scopes", async (req, res) => {
  const { url } = req;
  // ruleid: coding-kit.ssrf
  await Promise.all((await loadLinks()).map(({ [url]: name }) => fetch(url, { headers: { name } })));
  // ruleid: coding-kit.ssrf
  await Promise.all((await loadLinks()).map(({ names = [url] }) => fetch(url, { headers: { name: names[0] } })));
  if (req.secure) {
    const { url } = req;
    // ruleid: coding-kit.ssrf
    await fetch(url);
  }
  res.end();
});

// And a wrapper can hand the input on under the same name.
fastify.put("/typed", async (request) => {
  const { url } = request.query as { url: string };
  // ruleid: coding-kit.ssrf
  return withLock(url, async (url) => fetch(url));
});

export async function OPTIONS(_request: Request, { params }: { params: Promise<{ host: string }> }) {
  // ruleid: coding-kit.ssrf
  return withRole({ params }, async ({ params }) => fetch(`https://${(await params).host}/status`));
}

// An API client can have a function with the name of a route, but a route gets no `query` there.
export async function POST(url: string, options: { query: string }) {
  // ok: coding-kit.ssrf
  return fetch(`${url}?${options.query}`);
}

// Next.js: the `params` of a route.
export async function GET(request: Request, { params }: { params: Promise<{ host: string }> }) {
  const { host } = await params;
  // ruleid: coding-kit.ssrf
  return fetch(`https://${host}/status`);
}

export async function DELETE(_request: Request, context: { params: Promise<{ name: string }> }) {
  // ruleid: coding-kit.path-traversal
  await fsp.rm(`/srv/files/${(await context.params).name}`);
  // ok: coding-kit.ssrf
  return fetch(`https://api.example.com/items/${(await context.params).name}`);
}

export const PATCH = async (_request: Request, { params }: { params: Promise<{ host: string }> }) => {
  // ruleid: coding-kit.ssrf
  return fetch(`https://${(await params).host}/status`);
};

export async function PUT(_request: Request, props: { params: Promise<{ host: string }> }) {
  const { params } = props;
  const { host } = await params;
  // ruleid: coding-kit.ssrf
  return fetch(`https://${host}/status`);
}

export async function POST(_request: Request, props: { params: Promise<{ name: string }>; hook: string }) {
  let { params: route, hook } = props;
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${(await route).name}`);
  // ok: coding-kit.ssrf
  return fetch(hook);
}

// Not a route.
export async function load(_request: Request, { params }: { params: { host: string } }) {
  // ok: coding-kit.ssrf
  return fetch(`https://${params.host}/status`);
}
