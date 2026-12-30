// Cases for request-input.yaml where every function of node:fs has another name. They have a file of their own,
// because any other import from node:fs could stand in for these.
import { copyFile as cpf, readFile as load, rename as mv, rm as drop } from "node:fs/promises";

app.post("/renamed", async (c) => {
  const name = c.req.query("name") ?? "";
  // ruleid: coding-kit.path-traversal
  await mv("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await cpf("/srv/uploads/new", `/srv/files/${name}`);
  // ruleid: coding-kit.path-traversal
  await mv(`/srv/files/${name}`, "/srv/trash/last");
  // ruleid: coding-kit.path-traversal
  await drop(`/srv/files/${name}`);
  // The second argument is no path.
  // ok: coding-kit.path-traversal
  return c.body(await load("/srv/files/last", name));
});
