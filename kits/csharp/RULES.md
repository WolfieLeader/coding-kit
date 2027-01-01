# C# rules

Each first-party Roslyn analyzer in [the NuGet package `coding-kit`](analyzers/README.md) (`CK0000`–`CK0034`): its [severity](../README.md#severity), why it exists, bad C# code, and good C# code. [Rules of upstream analyzers](#rules-of-upstream-analyzers) (`NetAnalyzers`, `Meziantou.Analyzer`, `ASP*`, `EF*`, `BannedApiAnalyzers`) are summarized at the end and listed in full in [`LINTERS.md`](LINTERS.md).

## invisible-characters

**ID:** `CK0000` · **Severity:** 🔴 Critical · **Replaces:** `MA0243`

Zero-width spaces, BiDi direction overrides, Hangul fillers, Unicode tags, and stacked variation selectors hide text in strings, comments, and identifiers. Delete them or write required code points as `\uXXXX` escapes.

❌ Zero-width space or BiDi override directly in source:

```csharp
public const string Role = "admin\u200B"; // literal U+200B in source
```

✅ Explicit escape sequence in string literal:

```csharp
public const string Separator = "\u200b";
```

## sql-text

**ID:** `CK0001` · **Severity:** 🔴 Critical · **Replaces:** `CA3001`

Interpolating or concatenating values into the SQL text of a Dapper call allows SQL injection. `CA2100` owns ADO.NET command text, and `EF1002` and `EF1003` own EF Core raw SQL, so each mistake reports once. Pass static SQL text with bound parameters or validate dynamic identifiers against a static allowlist.

A helper that passes its own `sql` parameter on unchanged is clean, and each call of it in the same project is checked instead, in generated code too. A request handler, a hub method, a view component, and a method with an attribute are never such a helper, because a framework calls them with input. Neither is a method whose interface or base names the parameter differently (`Run(string text)`), or one used as a delegate.

The name of a stored procedure is clean when only the constructor sets each part of it: `$"[{Schema}].[User_Update]"` with `CommandType.StoredProcedure`, where `Schema` has a `private set` and holds a literal, `typeof(T).Name`, or a parameter of the constructor.

**Not seen:** a call from another project. When `Shop.Data` has a public `Run(string sql)`, a value that `Shop.Web` pastes into its text is not reported, so keep such a helper `internal` or let it take the values as parameters.

❌ Value interpolated into Dapper SQL text:

```csharp
await db.ExecuteAsync($"DELETE FROM users WHERE name = '{name}'");
```

✅ Static SQL literal with bound parameter:

```csharp
await db.ExecuteAsync("DELETE FROM users WHERE name = @name", new { name });
```

## shell-text

**ID:** `CK0002` · **Severity:** 🔴 Critical · **Replaces:** `CA3006`

Passing dynamic strings to `sh -c`, `bash -lc`, `cmd /c`, or `powershell -Command` enables command injection even when `UseShellExecute = false` beside `MA0161`–`MA0163`. Start the target executable directly and pass arguments via `ArgumentList`. A fixed script, `["-c", "ls | wc -l"]`, stays clean.

❌ Dynamic command string executed through a shell:

```csharp
var psi = new ProcessStartInfo("sh") { UseShellExecute = false };
psi.ArgumentList.Add("-c");
psi.ArgumentList.Add($"ls {dir}");
Process.Start(psi);
```

✅ Direct binary execution with separated arguments:

```csharp
var psi = new ProcessStartInfo("ls") { UseShellExecute = false };
psi.ArgumentList.Add("--");
psi.ArgumentList.Add(dir);
Process.Start(psi);
```

## outbound-url

**ID:** `CK0003` · **Severity:** 🟠 High

Forwarding request input as the destination URL of `HttpClient` lets callers reach cloud metadata endpoints and internal services. Keep the origin fixed in code or validate against a static allowlist. A relative URL with a fixed start, such as `$"users/{Uri.EscapeDataString(name)}"`, stays clean because `BaseAddress` picks the host; `$"/{path}"` is reported, because input such as `/evil.example` turns it into another host. A number in the host is reported too: `$"http://{id}/"` with `2130706433` is `127.0.0.1`. `$"https://shard{id}.example.com/"` stays clean.

❌ Query parameter passed directly to `HttpClient.GetAsync`:

```csharp
app.MapGet("/proxy", async (string url, HttpClient client) =>
    Results.StatusCode((int)(await client.GetAsync(url)).StatusCode));
```

✅ Fixed origin with request input confined to query parameters:

```csharp
app.MapGet("/rate", async (string baseCurrency, HttpClient client) =>
    Results.StatusCode((int)(await client.GetAsync($"https://rates.example.com/v1/latest?base={Uri.EscapeDataString(baseCurrency)}")).StatusCode));
```

## file-path

**ID:** `CK0004` · **Severity:** 🟠 High · **Replaces:** `CA3003`

Joining request input to a filesystem path lets `../` segments escape the intended directory beside `CA5389` (Zip Slip). Use `Path.GetFileName` or canonicalize with `Path.GetFullPath` and verify `StartsWith(root + Path.DirectorySeparatorChar)`.

It looks at the public actions of a controller, at the handler of a route, and at `Request` itself. A private helper, or a class that is only named `RestoreHandler`, gets its path from your own code.

**Your own check counts when its answer decides:** a function of your solution that returns a `bool`, gets the input, and stops the action when it says no, such as `if (!names.IsValid(name)) return Results.NotFound();`. The rule doesn't read that function, so a review must. Nothing else that receives the input is a check: a line in a log, a counter, an answer that nobody reads, a call after the read, or a function that throws. Each input in the path needs its own.

❌ Unvalidated route parameter joined to root directory:

```csharp
app.MapGet("/file/{name}", (string name) =>
    Results.Text(File.ReadAllText(Path.Combine("/srv/files", name))));
```

✅ Canonicalized path checked against root with trailing directory separator:

```csharp
app.MapGet("/file/{name}", (string name) =>
{
    var root = "/srv/files";
    var full = Path.GetFullPath(Path.Combine(root, name));
    if (!full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal))
        return Results.NotFound();
    return Results.Text(File.ReadAllText(full));
});
```

## code-from-input

**ID:** `CK0005` · **Severity:** 🔴 Critical · **Replaces:** `CA3011`

Passing request input to Roslyn scripting (`CSharpScript`), `Assembly.LoadFrom`, `Type.GetType`, or runtime template parsers lets attackers execute arbitrary code beside `CA2300`–`CA2330`. Pick from a fixed allowlist instead.

❌ Request input passed to `Assembly.LoadFrom`:

```csharp
app.MapGet("/plugin", (string name) =>
    Results.Ok(Assembly.LoadFrom($"/srv/plugins/{name}.dll").FullName));
```

✅ Plugin chosen from a static allowlist:

```csharp
private static readonly HashSet<string> AllowedPlugins = ["main", "search"];

app.MapGet("/plugin", (string name) =>
{
    if (!AllowedPlugins.Contains(name)) return Results.NotFound();
    return Results.Ok(Assembly.LoadFrom($"/srv/plugins/{name}.dll").FullName);
});
```

## error-text

**ID:** `CK0006` · **Severity:** 🟠 High · **Replaces:** `CA3004`

Returning `ex.Message`, `ex.ToString()`, or `ex.StackTrace` in HTTP 5xx responses leaks SQL schemas, hostnames, and internal paths. Log the exception server-side and return a generic problem detail. The branch of `environment.IsDevelopment()` stays clean.

❌ Raw exception text returned to client:

```csharp
try { return Results.Ok(RunQuery()); }
catch (Exception ex) { return Results.Problem(ex.Message, statusCode: 500); }
```

✅ Exception logged and generic error returned:

```csharp
try { return Results.Ok(RunQuery()); }
catch (Exception ex)
{
    logger.LogError(ex, "Query failed");
    return Results.Problem("Internal server error", statusCode: 500);
}
```

## server-html

**ID:** `CK0007` · **Severity:** 🔴 Critical · **Replaces:** `CA3002`

Interpolating dynamic values directly into `text/html` responses, `HtmlString`, `MarkupString`, or `Html.Raw` enables cross-site scripting (XSS). Encode values with `HtmlEncoder.Default.Encode` or `WebUtility.HtmlEncode`. A value that can't hold markup stays clean: a whole number, a `DateOnly`, a `bool`, an enum, a `Guid`, and the answer of `Convert.ToBase64String`.

❌ Unescaped user value interpolated into HTML response:

```csharp
app.MapGet("/hello", (string name) => Results.Content($"<p>{name}</p>", "text/html"));
```

✅ Value HTML-encoded before embedding in markup:

```csharp
app.MapGet("/hello", (string name) =>
    Results.Content($"<p>{HtmlEncoder.Default.Encode(name)}</p>", "text/html"));
```

## redirect-target

**ID:** `CK0008` · **Severity:** 🟠 High · **Replaces:** `CA3007`

Redirecting to an unvalidated request target—or checking only `StartsWith("/") && !StartsWith("//")`, which misses `/\evil.example`—opens phishing redirects. Use `Results.LocalRedirect`, `Url.IsLocalUrl`, a fixed lookup table, or an exact parsed `Uri.Host` check.

❌ Unvalidated query parameter passed to `Results.Redirect`:

```csharp
app.MapGet("/back", (string next) => Results.Redirect(next));
```

✅ `LocalRedirect` or fixed-route lookup:

```csharp
app.MapGet("/back", (string next) => Results.LocalRedirect(next));
```

## session-cookie

**ID:** `CK0009` · **Severity:** 🟠 High · **Replaces:** `CA5382`, `CA5383`, `CA5396`

Session and authentication cookies must set all three protections together: `HttpOnly = true`, `Secure = true`, and `SameSite = SameSiteMode.Lax` (or `Strict`). A CSRF cookie such as `XSRF-TOKEN` stays clean, because a script must read it.

❌ Session cookie missing `HttpOnly` or using `SameSiteMode.None`:

```csharp
response.Cookies.Append("session", token, new CookieOptions
{
    Secure = true,
    SameSite = SameSiteMode.None,
});
```

✅ All three protections enabled:

```csharp
response.Cookies.Append("session", token, new CookieOptions
{
    HttpOnly = true,
    Secure = true,
    SameSite = SameSiteMode.Lax,
    Path = "/",
});
```

## check-answer

**ID:** `CK0010` · **Severity:** 🔴 Critical

Discarding the boolean return value of `CryptographicOperations.FixedTimeEquals` or signature/authentication verification calls lets execution continue after a failed check beside `CA1806`, `MA0060`, and `MA0134`. `mock.Received().Verify(...)` of NSubstitute asks nothing of the code, and stays clean.

❌ Result of `FixedTimeEquals` ignored:

```csharp
CryptographicOperations.FixedTimeEquals(sent, expected);
ShipOrder();
```

✅ Return value checked before proceeding:

```csharp
if (!CryptographicOperations.FixedTimeEquals(sent, expected))
    return Results.Unauthorized();
ShipOrder();
```

## cipher-nonce

**ID:** `CK0011` · **Severity:** 🔴 Critical

Encrypting with `AesGcm` or `ChaCha20Poly1305` using a zero-filled, constant (`"abcdefghijkl"u8`), static, or uninitialized `stackalloc` nonce destroys confidentiality and authenticity on nonce reuse. Always generate a fresh nonce with `RandomNumberGenerator`.

❌ Zero-initialized nonce passed to `AesGcm.Encrypt`:

```csharp
var nonce = new byte[AesGcm.NonceByteSizes.MaxSize];
gcm.Encrypt(nonce, plaintext, ciphertext, tag);
```

✅ Fresh random nonce filled via `RandomNumberGenerator`:

```csharp
var nonce = RandomNumberGenerator.GetBytes(AesGcm.NonceByteSizes.MaxSize);
gcm.Encrypt(nonce, plaintext, ciphertext, tag);
```

## password-hash

**ID:** `CK0012` · **Severity:** 🔴 Critical

Fast cryptographic hashes (`SHA256`, `SHA384`, `SHA512`) let attackers brute-force leaked password tables and short OTP passcodes at billions of guesses per second. Use `Rfc2898DeriveBytes.Pbkdf2`, `PasswordHasher<T>`, Argon2, or scrypt.

❌ Fast SHA-256 hash applied to a password:

```csharp
var digest = SHA256.HashData(Encoding.UTF8.GetBytes(password));
```

✅ Slow salted KDF applied to a password:

```csharp
var salt = RandomNumberGenerator.GetBytes(16);
var digest = Rfc2898DeriveBytes.Pbkdf2(password, salt, 600_000, HashAlgorithmName.SHA256, 32);
```

## safe-logs

**ID:** `CK0013` · **Severity:** 🟠 High

Logging raw `Request.Headers`, full URLs with query strings, raw request bodies, `Environment.GetEnvironmentVariables()`, `Request.Cookies`, or unredacted secrets leaks working credentials into log pipelines beside `MA0153` and `CA2254`. A one-time code, the hash of a password, a private key as PEM text, and a list of accounts with passwords count too. So does a secret under another name (`var text = password;`) or under a key (`fields["token"]`). A `bool` such as `UseResetPassword` holds no secret.

❌ Raw headers or password passed to `ILogger`:

```csharp
logger.LogInformation("Request {Headers} for {Password}", request.Headers, password);
```

✅ Log only non-sensitive metadata:

```csharp
logger.LogInformation("Request {Method} {Path}", request.Method, request.Path);
```

## guessable-token

**ID:** `CK0014` · **Severity:** 🔴 Critical · **Replaces:** `CA5394`

Using `System.Random` or `Random.Shared` to generate tokens, secrets, nonces, salts, or reset codes makes them predictable. `CA5394` is disabled globally so non-security randomness (jitter, shuffling, sampling) stays clean.

❌ Predictable `Random.Shared` used for a reset token:

```csharp
public string CreateResetToken() => Random.Shared.NextInt64().ToString(CultureInfo.InvariantCulture);
```

✅ Cryptographic `RandomNumberGenerator` used for a reset token:

```csharp
public string CreateResetToken() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
```

## secret-compare

**ID:** `CK0015` · **Severity:** 🟠 High

Comparing API keys, passwords, password hashes, one-time codes, or HMAC digests with `==`, `string.Equals`, or `SequenceEqual` leaks prefix length via timing. Use `CryptographicOperations.FixedTimeEquals`. A comparison inside an EF Core query stays clean, because the database runs it. So does one with an error code, such as `PostgresErrorCodes.InvalidPassword`, and one with a constant that holds a word of HTTP: `"Authorization"`, `"Bearer"` or `"Cookie"`. Any other constant can be a real value, so `password == DefaultPassword` is reported, even when it is `"Password"`.

❌ Non-constant-time comparison of an API key:

```csharp
public bool IsAllowed(string apiKey, string stored) => apiKey == stored;
```

✅ Constant-time byte comparison:

```csharp
public bool IsAllowed(ReadOnlySpan<byte> apiKey, ReadOnlySpan<byte> stored) =>
    CryptographicOperations.FixedTimeEquals(apiKey, stored);
```

## token-check

**ID:** `CK0016` · **Severity:** 🔴 Critical

Reading JWT payloads with `ReadJwtToken` or `ReadJsonWebToken` without validating the signature trusts forged claims, and issuing tokens without `Expires` creates permanent credentials beside `CA5404` and `CA5405`.

❌ Reading JWT claims without validation or issuing without expiry:

```csharp
var jwt = handler.ReadJwtToken(rawToken);
var descriptor = new SecurityTokenDescriptor { Subject = identity };
```

✅ Validating the token signature and setting an explicit expiration:

```csharp
var result = await handler.ValidateTokenAsync(rawToken, validationParameters);
var descriptor = new SecurityTokenDescriptor { Subject = identity, Expires = clock.GetUtcNow().UtcDateTime.AddMinutes(15) };
```

## outbound-deadline

**ID:** `CK0017` · **Severity:** 🟠 High

With `Timeout.InfiniteTimeSpan`, a server that never answers holds the request, its socket and its caller forever. Set a `Timeout`, and add `AddStandardResilienceHandler` when a request should be tried again.

`new HttpClient()` stays clean: [its deadline is 100 seconds](https://learn.microsoft.com/en-us/dotnet/api/system.net.http.httpclient.timeout). A switched-off one is reported, unless the code shows that each request ends by itself. That takes three things: the client is a local or a private field, the class hands it to nobody, and each request has the token of a source that gets its limit in the same function:

```csharp
using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(5));
await client.GetStreamAsync(url, limit.Token);
```

The token of a caller, of a field or of a linked source without `CancelAfter` shows no limit, so the client is reported. So does a limit that comes after the request, one that only a branch or a `catch` sets, and one that `CancelAfter(Timeout.InfiniteTimeSpan)` lifts again. Each call of the client counts as a request, also `GetFromJsonAsAsyncEnumerable`.

❌ `HttpClient` with infinite timeout:

```csharp
var client = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
```

✅ `HttpClient` with explicit bounded timeout:

```csharp
var client = new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
```

## bounded-read

**ID:** `CK0018` · **Severity:** 🟠 High

Unbounded decompression via `GZipStream`, `BrotliStream`, `DeflateStream`, `ZLibStream`, or `ZstandardStream` (`CopyTo`/`ReadToEnd`), or disabling body limits via `[DisableRequestSizeLimit]` / `MaxRequestBodySize = null`, enables zip-bomb and memory-exhaustion attacks.

❌ Unbounded decompression of untrusted gzip stream:

```csharp
using var gz = new GZipStream(input, CompressionMode.Decompress);
gz.CopyTo(output);
```

✅ Bounded read loop enforcing a maximum output byte limit:

```csharp
using var gz = new GZipStream(input, CompressionMode.Decompress);
var read = gz.Read(buffer, 0, buffer.Length);
```

## secret-answer

**ID:** `CK0019` · **Severity:** 🔴 Critical

Returning bare secrets as plain text responses (`Results.Text(apiKey)`, `response.WriteAsync(apiKey)`) or serializing DTOs/dictionaries with unignored `Password` or `PasswordHash` properties exposes credentials to clients. One name stays clean: `token` in a `foreach`, which is often a piece of text, as in an answer that streams word by word. `foreach (var apiKey in apiKeys)` is reported.

❌ Returning user model containing password hash:

```csharp
public record UserRow(string Id, string PasswordHash);
app.MapGet("/me", (UserRow user) => Results.Json(user));
```

✅ Projecting to a dedicated response DTO without secrets:

```csharp
public record UserResponse(string Id, string Name);
app.MapGet("/me", (UserResponse user) => Results.Json(user));
```

## fail-open

**ID:** `CK0020` · **Severity:** 🔴 Critical

Returning `true` in a `catch` block of a permission/role check—or catching an exception from signature verification without returning or rethrowing—lets attackers bypass security by triggering errors.

❌ Role check returning `true` when database query fails:

```csharp
public bool IsAdmin(int userId)
{
    try { return QueryIsAdmin(userId); }
    catch (Exception) { return true; }
}
```

✅ Failing closed on error:

```csharp
public bool IsAdmin(int userId)
{
    try { return QueryIsAdmin(userId); }
    catch (Exception) { return false; }
}
```

## known-origin

**ID:** `CK0021` · **Severity:** 🟠 High

Checking `origin.EndsWith("example.com")` matches attacker domain `evil-example.com`, and pairing `SetIsOriginAllowed(_ => true)` or `AllowAnyOrigin()` with `AllowCredentials()` exposes authenticated endpoints cross-origin.

❌ Suffix check without leading dot and permissive CORS lambda:

```csharp
bool ok = origin.EndsWith("example.com", StringComparison.OrdinalIgnoreCase);
policy.SetIsOriginAllowed(_ => true).AllowCredentials();
```

✅ Exact origin allowlist or leading-dot check on parsed `Uri.Host`:

```csharp
bool ok = uri.Host.EndsWith(".example.com", StringComparison.OrdinalIgnoreCase);
policy.WithOrigins("https://app.example.com").AllowCredentials();
```

## own-address

**ID:** `CK0022` · **Severity:** 🟠 High

Building password-reset or verification URLs from `Request.Host` or `X-Forwarded-Host` without an allowlist lets attackers poison the link destination via Host header injection.

❌ Password reset link built from `Request.Host`:

```csharp
var link = $"https://{request.Host}/reset?token={token}";
```

✅ Link built from configured application base URL:

```csharp
var link = $"{options.SiteUrl}/reset?token={token}";
```

## shared-cache

**ID:** `CK0023` · **Severity:** 🟠 High

Setting `Cache-Control: public`, `s-maxage`, or CDN cache headers (`CDN-Cache-Control`, `Surrogate-Control`) in an endpoint that reads cookies, `Authorization`, or `HttpContext.User` lets shared caches serve one visitor's response to another.

❌ Public cache header on cookie-authenticated response:

```csharp
var sid = ctx.Request.Cookies["session"];
ctx.Response.Headers.CacheControl = "public, max-age=300";
```

✅ Private no-store cache directive:

```csharp
var sid = ctx.Request.Cookies["session"];
ctx.Response.Headers.CacheControl = "private, no-store";
```

## websocket-origin

**ID:** `CK0024` · **Severity:** 🟠 High

Browsers do not enforce CORS on WebSocket handshakes. Accepting WebSocket upgrades without comparing `Request.Headers.Origin` to known origins (a check that it is present isn't enough), or adding `"*"` to `AllowedOrigins`, permits cross-site WebSocket hijacking.

❌ Accepting WebSocket upgrade with no origin validation:

```csharp
await ctx.WebSockets.AcceptWebSocketAsync();
```

✅ Validating `Origin` against an allowlist before accepting:

```csharp
if (!AllowedOrigins.Contains(ctx.Request.Headers.Origin.ToString()))
    return Results.StatusCode(403);
await ctx.WebSockets.AcceptWebSocketAsync();
```

## plain-http

**ID:** `CK0025` · **Severity:** 🟠 High

Hardcoded `http://` or `ws://` URLs to remote hosts transmit credentials and data in cleartext. Use `https://` or `wss://` (loopback `localhost`/`127.0.0.1` and `.svc.cluster.local` are allowed, and so is `.onion`, because Tor encrypts the whole way). The names `.test`, `.example` and `.invalid` are allowed too, because [no public server can have them](https://www.rfc-editor.org/rfc/rfc6761#section-6); `example.com` is a real host and is reported. An address that only goes to an assertion, `proxy.IsBypassed(...)` or `credentials.GetCredential(...)` stays clean, because nothing is sent to it.

❌ Hardcoded cleartext `http://` call to external host:

```csharp
await client.GetAsync("http://payments.example.com/charge");
```

✅ Encrypted `https://` call:

```csharp
await client.GetAsync("https://payments.example.com/charge");
```

## stop-signal

**ID:** `CK0026` · **Severity:** 🟡 Medium

Containers, Kubernetes, and systemd send `SIGTERM` on shutdown. Handling `SIGINT` or `Console.CancelKeyPress` without also registering `PosixSignal.SIGTERM` (or using `IHostApplicationLifetime`) causes abrupt termination during deploys.

❌ Handling only `SIGINT`:

```csharp
using var sigint = PosixSignalRegistration.Create(PosixSignal.SIGINT, _ => Shutdown());
```

✅ Handling both `SIGINT` and `SIGTERM`:

```csharp
using var sigint = PosixSignalRegistration.Create(PosixSignal.SIGINT, _ => Shutdown());
using var sigterm = PosixSignalRegistration.Create(PosixSignal.SIGTERM, _ => Shutdown());
```

## telemetry-keys

**ID:** `CK0027` · **Severity:** 🟠 High

Personal data and secrets on OpenTelemetry `Activity` spans leak sensitive data to trace viewers, while unbounded IDs (`user_id`, `orderId`, `device.id`) on `Meter` instruments explode metric cardinality. The tags in a `TagList` count too.

❌ Email on span and user ID on metric counter:

```csharp
activity?.SetTag("user.email", email);
requests.Add(1, new KeyValuePair<string, object?>("user_id", userId));
```

✅ User ID on span and low-cardinality route/status on metric:

```csharp
activity?.SetTag("user.id", userId);
requests.Add(1, new KeyValuePair<string, object?>("route", "/orders/{id}"));
```

## failable-tests

**ID:** `CK0028` · **Severity:** 🟡 Medium

Empty test methods, constant-vs-constant assertions, and tests that execute code without asserting anything always pass and mask regressions.

- **Without an assertion, one kind of test is clean:** it ends in a call that has no answer to check, such as `cache.Dispose();` or `await queue.StopAsync();`, so it fails when that call throws. That call must be code of your solution: the last line of a library, such as `driver.Quit()` or `Log.Information(...)`, and a helper of the tests, such as `await ResetAsync()` of a base class, test nothing. It is reported all the same when it waits with `Task.Delay`, catches an error, uses a substitute such as `new Mock<IRepo>()`, or keeps an answer that nobody reads, such as `var got = cache.Get("a");`, because then a check is missing.
- **A test that returns a value** is clean in NUnit when it has an `ExpectedResult` or a `TestCaseSource`, because NUnit compares the two. So is a `[Property]` of FsCheck that returns its condition, because [FsCheck checks it](https://fscheck.github.io/FsCheck/RunningTests.html).
- **`Assert.Ignore`, `Assert.Inconclusive`, `Assert.Pass` and `Assert.Warn`** check nothing.

❌ Empty or constant-only test:

```csharp
[Fact]
public void HasDefaultPort() => Assert.Equal(8080, DefaultPort);
```

✅ Test asserting real behavior under test:

```csharp
[Fact]
public void AddsOrder() => Assert.Equal(1, Orders.Add("book"));
```

## test-clock

**ID:** `CK0029` · **Severity:** 🟡 Medium

Fixed `Thread.Sleep`, `Task.Delay`, or `PeriodicTimer` waits in tests flake under CI load and slow down feedback loops. Use `FakeTimeProvider` (`TimeProvider`) or poll an explicit completion condition.

Stays clean: the pause inside a loop that asks again each time, such as `while (!work.IsCompleted)`, and a limit beside the work in `Task.WhenAny`. A loop that compares a number or a time, such as `while (turns < 5)`, only counts or reads the clock, and is reported. So does `while (!limit.IsCancellationRequested)` with a `new CancellationTokenSource(2000)` that only time cancels.

Reported although nothing better exists: a wait for a clock that the test can't move, such as the second that a backup needs for a new timestamp, and `Task.Delay(Timeout.Infinite, token)`, because the token can end by time.

❌ Fixed sleep inside a test:

```csharp
[Fact]
public async Task Expires()
{
    cache.Set("a", 1);
    await Task.Delay(50);
    Assert.Equal(0, cache.Count);
}
```

✅ Deterministic `FakeTimeProvider`:

```csharp
[Fact]
public async Task Expires()
{
    var clock = new FakeTimeProvider();
    await Task.Delay(TimeSpan.FromMinutes(1), clock);
    Assert.Equal(0, cache.Count);
}
```

## select-columns

**ID:** `CK0030` · **Severity:** 🟡 Medium

`SELECT *`, `SELECT alias.*`, and `RETURNING *` fetch unnecessary data and silently expose future sensitive columns such as `password_hash`. Name the required columns explicitly (`COUNT(*)` and `EXISTS (SELECT * ...)` remain allowed). `FromSql("SELECT * FROM orders ...")` stays clean while it reads one table, because [EF Core needs each column of the entity](https://learn.microsoft.com/en-us/ef/core/querying/sql-queries#limitations), and a join brings the columns of another table too. So does `SELECT TOP 0 *`, which reads no row. Test code is not checked: a project such as `Shop.Tests` or `Shop.UnitTests`, a file such as `Orders.Tests.cs`, and a class that holds tests. The name of a class doesn't make it a test, so `LabTests` is checked. Neither does a project name without the dot: in `ShopTests`, a helper class that holds no tests is checked, so name the project `Shop.Tests`.

❌ Wildcard column projection:

```csharp
var rows = await db.QueryAsync<User>("SELECT * FROM users ORDER BY id LIMIT 50");
```

✅ Explicit column list:

```csharp
var rows = await db.QueryAsync<User>("SELECT id, name FROM users ORDER BY id LIMIT 50");
```

## write-needs-where

**ID:** `CK0031` · **Severity:** 🟠 High

An `UPDATE` or `DELETE` without `WHERE`, or an EF Core `DbSet.ExecuteDeleteAsync()` / `ExecuteUpdateAsync()` call without a preceding `.Where(...)`, silently mutates every row in the table. A filter of your own, such as `WhereIf(...)`, doesn't count, because it may filter nothing.

❌ Unfiltered SQL delete or EF Core bulk delete:

```csharp
await db.ExecuteAsync("DELETE FROM users");
await dbContext.Users.ExecuteDeleteAsync();
```

✅ Filtered bulk delete with explicit predicate:

```csharp
await db.ExecuteAsync("DELETE FROM users WHERE id = @id", new { id });
await dbContext.Users.Where(u => u.Id == id).ExecuteDeleteAsync();
```

## transaction-handle

**ID:** `CK0032` · **Severity:** 🟠 High

While a transaction is open, `dataSource.CreateCommand(...)` takes another connection from the pool. Its write survives a rollback, and a small pool can deadlock. On a `DbConnection` of an unknown provider, a call without the transaction is reported too, because SQL Server refuses it. On an `NpgsqlConnection` or a `SqliteConnection` such a call stays clean: every command of an Npgsql connection [joins its transaction](https://www.npgsql.org/doc/basic-usage.html#basic-transactions), and SQLite's `CreateCommand` sets it.

❌ Command from the data source, on a second pooled connection:

```csharp
await using var conn = await dataSource.OpenConnectionAsync();
await using var tx = await conn.BeginTransactionAsync();
await using var audit = dataSource.CreateCommand("INSERT INTO audit (name) VALUES ('signup')");
await audit.ExecuteNonQueryAsync();
await tx.CommitAsync();
```

✅ Command on the connection that holds the transaction:

```csharp
await using var conn = await dataSource.OpenConnectionAsync();
await using var tx = await conn.BeginTransactionAsync();
await using var audit = new NpgsqlCommand("INSERT INTO audit (name) VALUES ('signup')", conn, tx);
await audit.ExecuteNonQueryAsync();
await tx.CommitAsync();
```

## stale-write

**ID:** `CK0033` · **Severity:** 🟠 High

Reading a numeric balance or counter with an unlocked `SELECT` and writing back an arithmetic modification in a separate `UPDATE` loses concurrent updates. Let the database compute the update atomically, lock with `FOR UPDATE`, or guard with optimistic concurrency (`AND version = @version`).

❌ Read-modify-write race on balance:

```csharp
var balance = await db.QuerySingleAsync<long>("SELECT balance FROM accounts WHERE id = @id", new { id });
await db.ExecuteAsync("UPDATE accounts SET balance = @next WHERE id = @id", new { next = balance - amount, id });
```

✅ Atomic in-database update:

```csharp
await db.ExecuteAsync("UPDATE accounts SET balance = balance - @amount WHERE id = @id AND balance >= @amount", new { amount, id });
```

## pooled-session

**ID:** `CK0034` · **Severity:** 🟠 High

PostgreSQL `SET` without `LOCAL`, `set_config(..., false)`, `pg_advisory_lock`, and `LISTEN` mutate connection-level state that leaks across pooled requests. Scope settings and locks to the transaction with `SET LOCAL`, `set_config(..., true)`, and `pg_advisory_xact_lock`. A SQL Server variable, `SET @total = 0`, ends with its batch and stays clean. A MySQL list that also sets a setting, `SET @total = 0, sql_mode = ''`, does not.

❌ Session-scoped PostgreSQL state on a pooled connection:

```csharp
await db.ExecuteAsync("SELECT set_config('app.tenant', @tenant, false)", new { tenant });
await db.ExecuteAsync("SET statement_timeout = 0");
```

✅ Transaction-scoped PostgreSQL state:

```csharp
await db.ExecuteAsync("SET LOCAL statement_timeout = 5000");
await db.ExecuteAsync("SELECT set_config('app.tenant', @tenant, true)", new { tenant });
await db.ExecuteAsync("SELECT pg_advisory_xact_lock(@job)", new { job });
```

## Rules of upstream analyzers

- **`Microsoft.CodeAnalysis.NetAnalyzers 11.0.101`** (`CA*`, 324 rules decided in [`netanalyzers.yaml`](netanalyzers.yaml)): documented in [Code quality rules](https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/). Owns TLS verification (`CA5359`, `CA5400`), weak crypto algorithms (`CA5350`, `CA5351`, `CA5358`, `CA5373`, `CA5379`, `CA5387`, `CA5388`), insecure deserializers (`CA2300`–`CA2330`), Zip Slip (`CA5389`), and token validation flags (`CA5404`, `CA5405`).
- **`Meziantou.Analyzer 3.0.367`** (`MA*`, 245 rules decided in [`meziantou.yaml`](meziantou.yaml)): documented in [Meziantou.Analyzer rules](https://github.com/meziantou/Meziantou.Analyzer/tree/main/docs). Owns regex timeouts (`MA0009`), certificate callbacks (`MA0039`), library `ConfigureAwait(false)` (`MA0004=error`), `TimeProvider` discipline (`MA0166`, `MA0167`, `MA0188`), and `async void` (`MA0147`, `MA0155`).
- **ASP.NET Core (`ASP0019`–`ASP0028`) & EF Core (`EF1002`, `EF1003`)**: framework analyzers enabled in the `service` profile.
- **`Microsoft.CodeAnalysis.BannedApiAnalyzers 5.6.0`** (`RS0030`): enforces `BannedSymbols.txt` generated from [`picks.yaml`](picks.yaml) (listed in [`STACK.md`](STACK.md)).
