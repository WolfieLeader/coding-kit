// Cases for request-input.yaml in a file that has the syntax of TypeScript and JSX.
import { readFile } from "node:fs/promises";

interface Feed<T extends string = string> {
  readonly url: T;
  readonly name?: T;
}
type Route = { params: Promise<Required<Feed>> };
enum Region {
  Eu = "eu",
  Us = "us",
}
const STATUS = { eu: "https://eu.example.com/status" } satisfies Partial<Record<Region, string>>;

const first = <T,>(items: readonly T[]): T => items[0] as T;

export async function GET(request: Request, { params }: Route): Promise<Response> {
  const feed = (await request.json()) as Feed;
  // ruleid: coding-kit.ssrf
  await fetch(feed.url satisfies string);
  const region: Region = first<Region>([Region.Eu]);
  // ok: coding-kit.ssrf
  await fetch(STATUS[region]!);
  const { name } = await params;
  // ruleid: coding-kit.path-traversal
  await readFile(`/srv/files/${name!}`);
  // ok: coding-kit.path-traversal
  await readFile("/srv/files/terms.html" as const);
  // ruleid: coding-kit.sql-injection
  await db.query<Feed>(`SELECT url FROM feeds WHERE name = '${name}'`);
  // ok: coding-kit.sql-injection
  return Response.json(await db.query<Feed>("SELECT url FROM feeds WHERE name = $1", [name]));
}

export default function Page({ title }: { title: string }) {
  async function importFeed(formData: FormData): Promise<void> {
    "use server";
    // ruleid: coding-kit.ssrf
    await fetch(formData.get("url") as string);
  }
  return (
    <form action={importFeed}>
      <label>
        {title}
        <input name="url" />
      </label>
    </form>
  );
}
