# Laravel: PHP, Go and Rust

What a batteries-included web framework ships, in Laravel PHP 13.x and its official Go and Rust ports at v0.4.0.
Snapshot: 2026-12-20.

- **Scope:** the first-party components of each; for the two ports, how validation, request binding, models, migrations, the CLI and testing work, and how their own repositories lint, test, release and take contributions.
- **Not in scope:** Laravel Cloud, Inertia's own docs, and any judgment of which design is better.

## Method

- **Repositories:** cloned with `git clone --depth 1` on 2026-12-20 and read with `grep` and `sed`. Nothing was built or run.
  Repository facts (stars, forks, dates, releases) come from `gh api` on 2026-12-20.
- **Web pages:** read as Markdown with `lightpanda fetch --dump markdown` or `curl` of the site's `.md` pages, on 2026-12-20.
  A `page:line` is a line of that saved Markdown.
- **Packages:** `proxy.golang.org` for `go.laravel.com`, `crates.io/api/v1` for `laravel-rust`.

The skeleton repositories named in the launch posts hold only the app template.
The framework code lives in two more repositories: `go.laravel.com`'s `go-import` tag and the `laravel-rust` crate's `repository` field point to them.
All four were read.

| Alias | Repository | Role | Commit read |
| --- | --- | --- | --- |
| `GA` | [laravel/go](https://github.com/laravel/go) | Go app skeleton | `595768d0fcb69bfdf842e04bc1d3ebd6c31f3297` |
| `GF` | [laravel/go-framework](https://github.com/laravel/go-framework) | Go framework, module `go.laravel.com` | `acdf46ef81eecc322a1f190b78c39bfe90ef19c0` |
| `RA` | [laravel/rust](https://github.com/laravel/rust) | Rust app skeleton | `4b1b44a5a5912b26feeeeb3a190e9ad5b4896537` |
| `RF` | [laravel/rust-framework](https://github.com/laravel/rust-framework) | Rust framework, crate `laravel-rust` | `93222d0fd750dd8ee8f70b216fc0e07d583c8ac7` |
| `ORG` | [laravel/.github](https://github.com/laravel/.github) | Org-wide `SECURITY.md` | `6b290a066da246c083264e1995ac729c8dee58ca` |

`GF:docs/validation.md:98` means line 98 of that file at the commit above:
`https://github.com/laravel/go-framework/blob/acdf46ef81eecc322a1f190b78c39bfe90ef19c0/docs/validation.md#L98`.
All four heads are commits from 2026-12-18, after the v0.4.0 tags (2026-12-16), so each `CHANGELOG.md` has an "Unreleased" section.

| Web source | URL |
| --- | --- |
| Go launch post (`blog-go`) | https://laravel.com/blog/introducing-laravel-for-go |
| Rust landing page (`rust-page`) | https://laravel.com/rust |
| Rust launch post (`blog-rust`) | https://laravel.com/blog/introducing-laravel-for-rust |
| Benchmark post (`bench`) | https://laravel.com/blog/laravel-rust-benchmark |
| Docs hub | https://laravel.com/docs |
| Docs indexes | https://laravel.com/php/docs.md, https://laravel.com/go/docs.md, https://laravel.com/rust/docs.md |
| PHP pages | `https://laravel.com/php/docs/13.x/<page>.md`, all 105 in the index; for split pages, their first section too |

## Files

| File | Holds |
| --- | --- |
| [laravel-php.md](laravel-php.md) | Laravel 13.x: version, support policy, and all 101 component pages, one line each |
| [laravel-go.md](laravel-go.md) | Laravel for Go: identity, component → package → wrapped library, validation, database, generated app, CLI, testing, engineering setup, direct dependencies, claims |
| [laravel-rust.md](laravel-rust.md) | Laravel for Rust: the same sections as the Go file |
| [components.md](components.md) | Every component across PHP, Go and Rust in one table per area |

## Coverage limits

- **Not run:** no app was built, no test suite run, no benchmark repeated. Every performance number is the publisher's claim.
- **Benchmark charts:** the benchmark post gives Laravel Go results only in interactive charts; their numbers were not extracted.
  The benchmark repository it links (`laravel/laravel-framework-benchmarking-2026`) was not read.
- **"No guide":** a component marked absent in a port has no page in that port's docs index. The source was searched for some of these, not all.
- **Wrapped libraries:** taken from `go.mod`, `Cargo.toml` and import lines. A library pulled in only by an internal crate is named once, not traced to every use.
- **Docs vs site:** the ports' docs were read from the repositories at the commits above. The Rust repository's docs list an AI SDK page that the site index did not show on 2026-12-20.
- **PHP depth:** PHP components were read from each page's introduction, not in full. Laravel PHP's source (`laravel/framework`) was not read.
- **Third-party packages:** `inertia-laravel-rust`, `laravel-vite-rust` and the npm packages in the skeletons were not read.
- **Private files:** the skeletons' `.env.example` and `.npmrc` were not read.
