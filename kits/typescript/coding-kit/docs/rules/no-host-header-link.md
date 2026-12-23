# no-host-header-link

Take the address of your site from the config, not from the request.

**Severity:** 🟠 High · **Stack:** Security, Services · **Runs:** Prod only

## Why

Whoever sends a request writes its `Host` header. Ask for a password reset for someone else with your own host in it, and the mail that they get has a link to you, with their token in it.

## ❌ Bad

```ts
await sendMail(user.email, `https://${c.req.header("host")}/reset?token=${token}`);
```

## ✅ Good

```ts
await sendMail(user.email, `${env.APP_URL}/reset?token=${token}`);
```

```ts
const host = c.req.header("host");
if (!OUR_HOSTS.has(host)) return c.notFound();
await sendMail(user.email, `https://${host}/reset?token=${token}`);
```

## Details

Reports `Host`, `X-Forwarded-Host`, `req.hostname` and their likes right after `://`, when the link has a token or a code in it, or goes into a mail, a message or a page. A link that goes back to the visitor who sent the header passes: a redirect, `sitemap.xml`, or `new URL(req.url, …)`, which only reads the path.
