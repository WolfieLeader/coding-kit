using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class RuntimeSecurityRulesTests
{
    // --- CK0018 bounded-read ---

    [Fact]
    public async Task CK0018_Bad_UnboundedDecompressAndDisableLimit_Reports()
    {
        const string source = """
            using System.IO;
            using System.IO.Compression;
            using Microsoft.Extensions.Primitives;
            public class Uploads
            {
                [DisableRequestSizeLimit]
                public void Huge(KestrelServerLimits limits)
                {
                    limits.MaxRequestBodySize = null;
                }
                public void Unpack(Stream input, Stream output)
                {
                    using var gz = new GZipStream(input, CompressionMode.Decompress);
                    gz.CopyTo(output);
                }
                public string UnpackBrotli(Stream input)
                {
                    using var br = new BrotliStream(input, CompressionMode.Decompress);
                    using var sr = new StreamReader(br);
                    return sr.ReadToEnd();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0018BoundedReadAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0018").WithSpan(6, 6, 6, 29).WithArguments("[DisableRequestSizeLimit]"),
            AnalyzerTestHelper.Diagnostic("CK0018").WithSpan(9, 9, 9, 41).WithArguments("MaxRequestBodySize = null"),
            AnalyzerTestHelper.Diagnostic("CK0018").WithSpan(14, 9, 14, 26).WithArguments("CopyTo"),
            AnalyzerTestHelper.Diagnostic("CK0018").WithSpan(20, 16, 20, 30).WithArguments("ReadToEnd"));
    }

    [Fact]
    public async Task CK0018_Good_BoundedReadLoopAndCompression_Clean()
    {
        const string source = """
            using System.IO;
            using System.IO.Compression;
            public class Uploads
            {
                public int UnpackBounded(Stream input, byte[] buffer)
                {
                    using var gz = new GZipStream(input, CompressionMode.Decompress);
                    return gz.Read(buffer, 0, buffer.Length);
                }
                public void Pack(Stream input, Stream output)
                {
                    using var gz = new GZipStream(output, CompressionMode.Compress);
                    input.CopyTo(gz);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0018BoundedReadAnalyzer>(source);
    }

    // --- CK0019 secret-answer ---

    [Fact]
    public async Task CK0019_Bad_BareTokenAndPasswordInJson_Reports()
    {
        const string source = """
            using System.Collections.Generic;
            using Microsoft.Extensions.Primitives;
            public record UserRow(string Id, string Password);
            public class AccountEndpoints
            {
                public IResult BareToken(string accessToken) => Results.Text(accessToken);
                public IResult LeakDto(UserRow user) => Results.Json(user);
                public IResult LeakAnon(string id, string passwordHash) => Results.Json(new { id, passwordHash });
                public IResult LeakDict(string password) => Results.Json(new Dictionary<string, string> { ["password"] = password });
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0019").WithSpan(6, 53, 6, 78).WithArguments("accessToken"),
            AnalyzerTestHelper.Diagnostic("CK0019").WithSpan(7, 45, 7, 63).WithArguments("UserRow.Password"),
            AnalyzerTestHelper.Diagnostic("CK0019").WithSpan(8, 64, 8, 102).WithArguments("passwordHash"),
            AnalyzerTestHelper.Diagnostic("CK0019").WithSpan(9, 49, 9, 121).WithArguments("password"));
    }

    [Fact]
    public async Task CK0019_Good_SafeDtoJsonIgnoreGrantAndCsrf_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public record SafeUser(string Id, string Name, [property: JsonIgnore] string Password);
            public class AccountEndpoints
            {
                public IResult Me(SafeUser user) => Results.Json(user);
                public IResult Grant(string accessToken) => Results.Json(new { access_token = accessToken, token_type = "Bearer" });
                public IResult Csrf(string csrfToken) => Results.Text(csrfToken);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(source);
    }

    // --- CK0020 fail-open ---

    [Fact]
    public async Task CK0020_Bad_RoleCheckReturnsTrueOnErrorAndSwallowedVerify_Reports()
    {
        const string source = """
            using System;
            public class Guard
            {
                public bool IsAdmin(int id)
                {
                    try { return id == 1; }
                    catch (Exception) { return true; }
                }
                private void VerifySignature(byte[] sig) { if (sig.Length == 0) throw new InvalidOperationException(); }
                private void Ship() { }
                public void Handle(byte[] sig)
                {
                    try { VerifySignature(sig); }
                    catch (Exception) { _ = sig; }
                    Ship();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0020").WithSpan(7, 29, 7, 41).WithArguments("IsAdmin"),
            AnalyzerTestHelper.Diagnostic("CK0020").WithSpan(14, 9, 14, 39).WithArguments("VerifySignature"));
    }

    [Fact]
    public async Task CK0020_Good_FailClosedAndIsExpiredLookAlike_Clean()
    {
        const string source = """
            using System;
            public class Guard
            {
                public bool IsAdmin(int id)
                {
                    try { return id == 1; }
                    catch (Exception) { return false; }
                }
                public bool IsTokenExpired(int id)
                {
                    try { return id == 0; }
                    catch (Exception) { return true; }
                }
                private void VerifySignature(byte[] sig) { if (sig.Length == 0) throw new InvalidOperationException(); }
                private void Ship() { }
                public void Handle(byte[] sig)
                {
                    try { VerifySignature(sig); }
                    catch (Exception) { return; }
                    Ship();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(source);
    }

    // --- CK0021 known-origin ---

    [Fact]
    public async Task CK0021_Bad_EndsWithWithoutDotAndPermissiveCors_Reports()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class CorsSetup
            {
                public bool IsOurs(string origin) => origin.EndsWith("example.com", StringComparison.OrdinalIgnoreCase);
                public void BadLambda(CorsPolicyBuilder b) => b.SetIsOriginAllowed(_ => true).AllowCredentials();
                public void BadWildcard(CorsPolicyBuilder b) => b.AllowAnyOrigin().AllowCredentials();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0021KnownOriginAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0021").WithSpan(5, 42, 5, 108).WithArguments("EndsWith(\"example.com\")"),
            AnalyzerTestHelper.Diagnostic("CK0021").WithSpan(6, 51, 6, 82).WithArguments("SetIsOriginAllowed(_ => true)"),
            AnalyzerTestHelper.Diagnostic("CK0021").WithSpan(7, 53, 7, 71).WithArguments("AllowAnyOrigin().AllowCredentials()"));
    }

    [Fact]
    public async Task CK0021_Good_LeadingDotAndExplicitOrigins_Clean()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class CorsSetup
            {
                public bool IsSubdomain(Uri uri) => uri.Host.EndsWith(".example.com", StringComparison.OrdinalIgnoreCase);
                public void GoodCors(CorsPolicyBuilder b) => b.WithOrigins("https://app.example.com").AllowCredentials();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0021KnownOriginAnalyzer>(source);
    }

    // --- CK0022 own-address ---

    [Fact]
    public async Task CK0022_Bad_LinkBuiltFromRequestHostOrForwardedHost_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class ResetLinks
            {
                public string FromHost(HttpRequest req, string token) =>
                    $"https://{req.Host}/reset?token={token}";
                public string FromForwarded(HttpRequest req, string token)
                {
                    var host = req.Headers["X-Forwarded-Host"];
                    return "https://" + host + "/reset?token=" + token;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0022OwnAddressAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0022").WithSpan(5, 9, 5, 50).WithArguments("Request.Host"),
            AnalyzerTestHelper.Diagnostic("CK0022").WithSpan(9, 16, 9, 59).WithArguments("X-Forwarded-Host"));
    }

    [Fact]
    public async Task CK0022_Good_ConfiguredSiteAndAllowlistedHost_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using Microsoft.Extensions.Primitives;
            public class ResetLinks
            {
                private static readonly HashSet<string> Hosts = ["example.com", "example.org"];
                public string FromConfig(string siteUrl, string token) => $"{siteUrl}/reset?token={token}";
                public string FromAllowlist(HttpRequest req, string token)
                {
                    var host = req.Host.Value;
                    if (!Hosts.Contains(host)) return string.Empty;
                    return $"https://{host}/reset?token={token}";
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0022OwnAddressAnalyzer>(source);
    }

    // --- CK0023 shared-cache ---

    [Fact]
    public async Task CK0023_Bad_PublicOrCdnCacheWithCookie_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class ProfileEndpoints
            {
                public IResult PublicWithCookie(HttpContext ctx)
                {
                    var sid = ctx.Request.Cookies["session"];
                    ctx.Response.Headers.CacheControl = "public, max-age=300";
                    return Results.Ok(sid);
                }
                public IResult CdnWithAuth(HttpContext ctx, int ttl)
                {
                    var auth = ctx.Request.Headers.Authorization;
                    ctx.Response.Headers["CDN-Cache-Control"] = $"s-maxage={ttl}";
                    return Results.Ok(auth);
                }
                public IResult PublicWithScheme(HttpContext ctx)
                {
                    var scheme = ctx.Request.Headers["X-Forwarded-Proto"];
                    ctx.Response.Headers.CacheControl = "public, max-age=300";
                    return Results.Text($"{scheme}://app.example.com");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0023SharedCacheAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0023").WithSpan(7, 9, 7, 66).WithArguments("Cache-Control: public, max-age=300"),
            AnalyzerTestHelper.Diagnostic("CK0023").WithSpan(13, 9, 13, 70).WithArguments("CDN-Cache-Control: s-maxage=1"),
            AnalyzerTestHelper.Diagnostic("CK0023").WithSpan(19, 9, 19, 66).WithArguments("Cache-Control: public, max-age=300"));
    }

    [Fact]
    public async Task CK0023_Good_PrivateNoStoreZeroSMaxAgeStaticAssetAndVary_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class ProfileEndpoints
            {
                public IResult Private(HttpContext ctx)
                {
                    var sid = ctx.Request.Cookies["session"];
                    ctx.Response.Headers.CacheControl = "private, no-store";
                    return Results.Ok(sid);
                }
                public IResult ZeroSMaxAge(HttpContext ctx)
                {
                    var sid = ctx.Request.Cookies["session"];
                    ctx.Response.Headers.CacheControl = "private, s-maxage=0";
                    return Results.Ok(sid);
                }
                public IResult PublicLogo(HttpContext ctx)
                {
                    ctx.Response.Headers.CacheControl = "public, max-age=31536000, immutable";
                    return Results.Text("<svg/>");
                }
                public IResult VaryOnScheme(HttpContext ctx)
                {
                    var scheme = ctx.Request.Headers["X-Forwarded-Proto"];
                    ctx.Response.Headers.Vary = "Accept-Encoding, X-Forwarded-Proto";
                    ctx.Response.Headers.CacheControl = "public, max-age=300";
                    return Results.Text($"{scheme}://app.example.com");
                }
                public IResult HttpLeavesFirst(HttpContext ctx)
                {
                    if (ctx.Request.Headers["X-Forwarded-Proto"] == "http")
                    {
                        return Results.Redirect("https://app.example.com");
                    }
                    ctx.Response.Headers.CacheControl = "public, max-age=300";
                    return Results.Text("hello");
                }
                public IResult WithVary(HttpContext ctx)
                {
                    var sid = ctx.Request.Cookies["session"];
                    ctx.Response.Headers.Vary = "Cookie";
                    ctx.Response.Headers.CacheControl = "public, max-age=60";
                    return Results.Ok(sid);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0023SharedCacheAnalyzer>(source);
    }

    // --- CK0024 websocket-origin ---

    [Fact]
    public async Task CK0024_Bad_UncheckedAcceptAndWildcardOrigin_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class WsEndpoints
            {
                public async Task Unchecked(HttpContext ctx)
                {
                    await ctx.WebSockets.AcceptWebSocketAsync();
                }
                public void Wildcard(WebSocketOptions opts)
                {
                    opts.AllowedOrigins.Add("*");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0024WebSocketOriginAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0024").WithSpan(7, 15, 7, 52).WithArguments("AcceptWebSocketAsync"),
            AnalyzerTestHelper.Diagnostic("CK0024").WithSpan(11, 9, 11, 37).WithArguments("AllowedOrigins.Add(\"*\")"));
    }

    [Fact]
    public async Task CK0024_Good_OriginValidatedBeforeAccept_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class WsEndpoints
            {
                public async Task Checked(HttpContext ctx)
                {
                    if (ctx.Request.Headers.Origin != "https://app.example.com") return;
                    await ctx.WebSockets.AcceptWebSocketAsync();
                }
                public void ExplicitOrigin(WebSocketOptions opts)
                {
                    opts.AllowedOrigins.Add("https://app.example.com");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0024WebSocketOriginAnalyzer>(source);
    }

    // --- CK0025 plain-http ---

    [Fact]
    public async Task CK0025_Bad_CleartextRemoteHttpAndWs_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            public class Payments
            {
                public async Task Charge(HttpClient client)
                {
                    _ = await client.GetAsync("http://payments.example.com/charge");
                    var ws = new Uri("ws://stream.example.com/feed");
                    _ = ws;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0025").WithSpan(8, 35, 8, 71).WithArguments("http://payments.example.com/charge"),
            AnalyzerTestHelper.Warning("CK0025").WithSpan(9, 26, 9, 56).WithArguments("ws://stream.example.com/feed"));
    }

    [Fact]
    public async Task CK0025_Good_HttpsLoopbackClusterAndXmlNamespace_Clean()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            public class Payments
            {
                public async Task Safe(HttpClient client)
                {
                    _ = await client.GetAsync("https://payments.example.com/charge");
                    _ = await client.GetAsync("http://localhost:8080/health");
                    _ = await client.GetAsync("http://127.0.0.1:8080/health");
                    _ = await client.GetAsync("http://billing.default.svc.cluster.local/health");
                    var ns = new Uri("http://www.w3.org/2001/XMLSchema");
                    _ = ns;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(source);
    }

    // --- CK0026 stop-signal ---

    [Fact]
    public async Task CK0026_Bad_SigintOnlyWithoutSigterm_Reports()
    {
        const string source = """
            using System;
            using System.Runtime.InteropServices;
            public class Shutdown
            {
                public void Setup()
                {
                    Console.CancelKeyPress += (_, _) => { };
                    _ = PosixSignalRegistration.Create(PosixSignal.SIGINT, _ => { });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0026StopSignalAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0026").WithSpan(7, 9, 7, 48),
            AnalyzerTestHelper.Warning("CK0026").WithSpan(8, 13, 8, 73));
    }

    [Fact]
    public async Task CK0026_Good_BothSigintAndSigtermOrSighupOnly_Clean()
    {
        const string source = """
            using System.Runtime.InteropServices;
            public class Shutdown
            {
                public void Both()
                {
                    _ = PosixSignalRegistration.Create(PosixSignal.SIGINT, _ => { });
                    _ = PosixSignalRegistration.Create(PosixSignal.SIGTERM, _ => { });
                }
                public void ReloadOnly()
                {
                    _ = PosixSignalRegistration.Create(PosixSignal.SIGHUP, _ => { });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0026StopSignalAnalyzer>(source);
    }
}
