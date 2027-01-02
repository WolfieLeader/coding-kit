using System;
using System.Diagnostics;
using System.Text;
using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

/// <summary>
/// Regression suite compiled against real ASP.NET Core 11, Dapper, EF Core, Npgsql,
/// System.IdentityModel.Tokens.Jwt, Microsoft.IdentityModel.JsonWebTokens, and NSubstitute
/// assemblies covering cycle safety, exception safety, sound allowlist guards, named arguments,
/// common attack forms, idiomatic look-alike patterns, Npgsql transaction semantics, and performance.
/// </summary>
public sealed class ReviewRegressionAndRealPackageTests
{
    // --- Finding #1: Cycle safety (no StackOverflow in CK0007 / CK0031) ---

    [Fact]
    public async Task CK0007_SelfReassignmentHtmlLoop_NoStackOverflow()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Text.Encodings.Web;
            using Microsoft.AspNetCore.Http;

            public class HtmlEndpoints
            {
                public IResult SafeList(IEnumerable<string> items)
                {
                    var html = "<ul>";
                    foreach (var i in items)
                    {
                        html = html + "<li>" + HtmlEncoder.Default.Encode(i) + "</li>";
                    }
                    return Results.Content(html + "</ul>", "text/html");
                }

                public IResult UnsafeList(IEnumerable<string> items)
                {
                    var html = "<ul>";
                    foreach (var i in items)
                    {
                        html = html + "<li>" + i + "</li>";
                    }
                    return Results.Content(html + "</ul>", "text/html");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0007ServerHtmlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0007").WithSpan(24, 16, 24, 60).WithArguments("Content"));
    }

    [Fact]
    public async Task CK0031_SelfReassignmentQueryChain_NoStackOverflow()
    {
        const string source = """
            using System.Linq;
            using System.Threading.Tasks;
            using Microsoft.EntityFrameworkCore;

            public class User { public int Id { get; set; } public bool Inactive { get; set; } }
            public class AppDb : DbContext { public DbSet<User> Users => Set<User>(); }

            public class Cleanup
            {
                public async Task PurgeFiltered(AppDb db)
                {
                    var q = db.Users.Where(u => u.Inactive);
                    q = q.OrderBy(u => u.Id).Take(100);
                    await q.ExecuteDeleteAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source);
    }

    // --- Finding #2: No AD0001 FormatException on TimeSpan.Parse ---

    [Fact]
    public async Task CK0009_TimeSpanParseMaxAge_NoFormatException()
    {
        const string source = """
            using System;
            using Microsoft.AspNetCore.Http;

            public class CookieEndpoints
            {
                public void Good(HttpContext ctx, string val)
                {
                    ctx.Response.Cookies.Append("session", val, new CookieOptions
                    {
                        HttpOnly = true,
                        Secure = true,
                        SameSite = SameSiteMode.Lax,
                        MaxAge = TimeSpan.Parse("08:00:00"),
                    });
                }

                public void DeleteByZeroParse(HttpContext ctx)
                {
                    ctx.Response.Cookies.Append("session", "", new CookieOptions
                    {
                        MaxAge = TimeSpan.Parse("00:00:00"),
                    });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0009SessionCookieAnalyzer>(source);
    }

    [Fact]
    public async Task CK0017_TimeSpanParseTimeout_NoFormatException()
    {
        const string source = """
            using System;
            using System.Net.Http;

            public class HttpSetup
            {
                public void Good()
                {
                    using var client = new HttpClient { Timeout = TimeSpan.Parse("00:00:30") };
                }

                public void BadZero()
                {
                    using var client = new HttpClient { Timeout = TimeSpan.Parse("00:00:00") };
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0017").WithSpan(13, 28, 13, 83).WithArguments("HttpClient"));
    }

    // --- Finding #3: Sound allowlist / guard checks (no empty-string, denylist, or discard bypasses) ---

    [Fact]
    public async Task CK0001_EmptyStringAndDenylistChecks_StillReport()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Data.Common;
            using System.Threading.Tasks;
            using Dapper;

            public class Repo
            {
                private static readonly HashSet<string> Denied = ["drop", "delete"];

                public async Task EmptyCheck(DbConnection db, string name)
                {
                    if (name == "") return;
                    await db.QueryAsync<int>($"SELECT id FROM users WHERE name = '{name}'");
                }

                public async Task DenylistCheck(DbConnection db, string col)
                {
                    if (Denied.Contains(col)) return;
                    await db.QueryAsync<int>($"SELECT id FROM users ORDER BY {col}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(13, 15, 13, 80).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(19, 15, 19, 73).WithArguments("QueryAsync"));
    }

    [Fact]
    public async Task CK0003_EmptyStringAndDenylistChecks_StillReport()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private static readonly HashSet<string> Denied = ["http://169.254.169.254"];

                public async Task<string> EmptyCheck(string url, HttpClient client)
                {
                    if (url == "") return "";
                    return await client.GetStringAsync(url);
                }

                public async Task<string> DenylistCheck(string url, HttpClient client)
                {
                    if (Denied.Contains(url)) return "";
                    return await client.GetStringAsync(url);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(13, 22, 13, 48).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(19, 22, 19, 48).WithArguments("GetStringAsync"));
    }

    [Fact]
    public async Task CK0004_DiscardedStartsWith_StillReports()
    {
        const string source = """
            using System.IO;
            using Microsoft.AspNetCore.Http;
            using Microsoft.AspNetCore.Mvc;

            public class FilesController
            {
                public string Read([FromQuery] string name)
                {
                    var full = Path.GetFullPath(Path.Combine("/srv/files", name));
                    _ = full.StartsWith("/srv/files/");
                    return File.ReadAllText(full);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(11, 16, 11, 38).WithArguments("File.ReadAllText"));
    }

    [Fact]
    public async Task CK0008_DiscardedIsLocalUrl_StillReports()
    {
        const string source = """
            using Microsoft.AspNetCore.Http;
            using Microsoft.AspNetCore.Mvc;

            public class NavController : ControllerBase
            {
                public IResult Go([FromQuery] string next)
                {
                    _ = Url.IsLocalUrl(next);
                    return Results.Redirect(next);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(9, 16, 9, 38).WithArguments("Redirect"));
    }

    [Fact]
    public async Task CK0024_DiscardedOriginRead_StillReports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Http;

            public class WsEndpoints
            {
                public async Task Handle(HttpContext ctx)
                {
                    _ = ctx.Request.Headers.Origin;
                    await ctx.WebSockets.AcceptWebSocketAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0024WebSocketOriginAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0024").WithSpan(9, 15, 9, 52).WithArguments("AcceptWebSocketAsync"));
    }

    // --- Finding #4: Named arguments & common attack forms ---

    [Fact]
    public async Task NamedArguments_CK0004_CK0009_CK0011_Report()
    {
        const string source04 = """
            using System.IO;
            using System.Text;
            using Microsoft.AspNetCore.Mvc;

            public class FilesController
            {
                public string Read([FromQuery] string p)
                {
                    return File.ReadAllText(encoding: Encoding.UTF8, path: p);
                }
            }
            """;
        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source04,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(9, 16, 9, 66).WithArguments("File.ReadAllText"));

        const string source09 = """
            using Microsoft.AspNetCore.Http;

            public class AuthEndpoints
            {
                public void Login(HttpContext ctx, string v)
                {
                    ctx.Response.Cookies.Append(value: v, key: "session");
                    ctx.Response.Cookies.Append(options: new CookieOptions { HttpOnly = true }, value: v, key: "auth_token");
                }
            }
            """;
        await AnalyzerTestHelper.VerifyAsync<CK0009SessionCookieAnalyzer>(
            source09,
            AnalyzerTestHelper.Diagnostic("CK0009").WithSpan(7, 9, 7, 62).WithArguments("session"),
            AnalyzerTestHelper.Diagnostic("CK0009").WithSpan(8, 9, 8, 113).WithArguments("auth_token"));

        const string source11 = """
            using System.Security.Cryptography;

            public class Crypto
            {
                public void Seal(AesGcm aes, byte[] pt, byte[] ct, byte[] tag)
                {
                    aes.Encrypt(plaintext: pt, nonce: new byte[12], ciphertext: ct, tag: tag);
                }
            }
            """;
        await AnalyzerTestHelper.VerifyAsync<CK0011CipherNonceAnalyzer>(
            source11,
            AnalyzerTestHelper.Diagnostic("CK0011").WithSpan(7, 9, 7, 82).WithArguments("AesGcm.Encrypt"));
    }

    [Fact]
    public async Task CK0001_CompoundAssignAndCommandDefinition_Report()
    {
        const string source = """
            using System.Data.Common;
            using System.Threading.Tasks;
            using Dapper;

            public class Repo
            {
                public async Task Compound(DbConnection db, string name)
                {
                    var sql = "SELECT id FROM users";
                    sql += " WHERE name = '" + name + "'";
                    await db.QueryAsync<int>(sql);
                }

                public async Task CmdDef(DbConnection db, string name)
                {
                    var cmd = new CommandDefinition($"SELECT id FROM users WHERE name = '{name}'");
                    await db.QueryAsync<int>(cmd);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(11, 15, 11, 38).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(16, 19, 16, 87).WithArguments("CommandDefinition"));
    }

    [Fact]
    public async Task CK0002_SeparateStatementsAndNestedStartInfo_Report()
    {
        const string source = """
            using System.Diagnostics;

            public class Runner
            {
                public void Separate(string arg)
                {
                    var p = new ProcessStartInfo();
                    p.FileName = "bash";
                    p.Arguments = $"-c {arg}";
                }

                public void Nested(string arg)
                {
                    var proc = new Process { StartInfo = { FileName = "bash", Arguments = $"-c {arg}" } };
                    _ = proc;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0002ShellTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0002").WithSpan(9, 9, 9, 34).WithArguments("bash"),
            AnalyzerTestHelper.Diagnostic("CK0002").WithSpan(14, 20, 14, 94).WithArguments("bash"));
    }

    [Fact]
    public async Task CK0003_UriCtor_TryCreate_RequestMessageInit_MethodGroup_Report()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Builder;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private static readonly HashSet<string> AllowedHosts = ["api.example.com"];

                public async Task<string> NewUri([FromQuery] string url, HttpClient client)
                {
                    return await client.GetStringAsync(new Uri(url));
                }

                public async Task TryCreateUnsafe([FromQuery] string url, HttpClient client)
                {
                    if (Uri.TryCreate(url, UriKind.Absolute, out var u))
                    {
                        await client.GetAsync(u);
                    }
                }

                public async Task TryCreateSafe([FromQuery] string url, HttpClient client)
                {
                    if (Uri.TryCreate(url, UriKind.Absolute, out var u) && AllowedHosts.Contains(u.Host))
                    {
                        await client.GetAsync(u);
                    }
                }

                public void InitReq([FromQuery] string url)
                {
                    var req = new HttpRequestMessage { RequestUri = new Uri(url) };
                    _ = req;
                }
            }

            public static class MinimalRoutes
            {
                public static void Wire(WebApplication app)
                {
                    app.MapGet("/x", Fetch);
                    app.MapGet("/y", FetchLocal);

                    static Task<string> FetchLocal(string url, HttpClient client) => client.GetStringAsync(url);
                    static Task<string> NotMapped(string url, HttpClient client) => client.GetStringAsync(url);
                    _ = NotMapped("https://api.example.com/", new HttpClient());
                }

                private static Task<string> Fetch(string url, HttpClient client) =>
                    client.GetStringAsync(url);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(14, 22, 14, 57).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(21, 19, 21, 37).WithArguments("GetAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(35, 19, 35, 71).WithArguments("HttpRequestMessage"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(47, 74, 47, 100).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(53, 9, 53, 35).WithArguments("GetStringAsync"));
    }

    [Fact]
    public async Task CK0004_FormFileAndResultsFile_Report()
    {
        const string source = """
            using System.IO;
            using Microsoft.AspNetCore.Http;
            using Microsoft.AspNetCore.Mvc;

            public class UploadController
            {
                public void Save(IFormFile file)
                {
                    using var s = File.Create(Path.Combine("/srv/uploads", file.FileName));
                }

                public IResult Download([FromRoute] string name)
                {
                    return Results.File(Path.Combine("/srv/files", name));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(9, 23, 9, 79).WithArguments("File.Create"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(14, 16, 14, 62).WithArguments("Results.File"));
    }

    [Fact]
    public async Task CK0016_NewJwtSecurityTokenRaw_Reports()
    {
        const string source = """
            using System.IdentityModel.Tokens.Jwt;

            public class Auth
            {
                public string ReadSub(string raw) => new JwtSecurityToken(raw).Subject;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0016").WithSpan(5, 42, 5, 67)
                .WithArguments("new JwtSecurityToken(raw) parses JWT claims without verifying the signature"));
    }

    [Fact]
    public async Task CK0020_TaskFromResultTrueAndFlagTrue_Report()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;

            public class Auth
            {
                public Task<bool> IsAdminAsync()
                {
                    try { throw new InvalidOperationException(); }
                    catch { return Task.FromResult(true); }
                }

                public bool IsAllowed()
                {
                    var ok = false;
                    try { ok = false; }
                    catch { ok = true; }
                    return ok;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0020").WithSpan(9, 17, 9, 46).WithArguments("IsAdminAsync"),
            AnalyzerTestHelper.Diagnostic("CK0020").WithSpan(16, 17, 16, 26).WithArguments("IsAllowed"));
    }

    [Fact]
    public async Task CK0031_NpgsqlCommand_CommandDefinition_ExecuteSqlAsync_Comments_AliasUpdate_Report()
    {
        const string source = """
            using System.Data.Common;
            using System.Threading.Tasks;
            using Dapper;
            using Microsoft.EntityFrameworkCore;
            using Npgsql;

            public class AppDb : DbContext { }

            public class Writes
            {
                public async Task AllBad(NpgsqlConnection npg, DbConnection db, AppDb ef)
                {
                    using var c1 = new NpgsqlCommand("DELETE FROM users", npg);
                    var c2 = new CommandDefinition("DELETE FROM users");
                    await db.ExecuteAsync(c2);
                    await ef.Database.ExecuteSqlAsync($"DELETE FROM users");
                    await db.ExecuteAsync("-- purge table\nDELETE FROM users");
                    await db.ExecuteAsync("UPDATE users AS u SET active = false");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(13, 24, 13, 67).WithArguments("NpgsqlCommand"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(14, 18, 14, 60).WithArguments("CommandDefinition"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(16, 15, 16, 64).WithArguments("ExecuteSqlAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(17, 15, 17, 67).WithArguments("ExecuteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(18, 15, 18, 70).WithArguments("ExecuteAsync"));
    }

    // --- Finding #5: All 12 safe, idiomatic C# look-alike patterns ---

    [Fact]
    public async Task CK0015_EfCoreExpression_CancellationToken_Enum_Clean()
    {
        const string source = """
            using System.Linq;
            using System.Threading;
            using System.Threading.Tasks;
            using Microsoft.EntityFrameworkCore;

            public enum TokenKind { Start, End }
            public class Session { public int Id { get; set; } public string Token { get; set; } = ""; }
            public class AppDb : DbContext { public DbSet<Session> Sessions => Set<Session>(); }

            public class SafeCompares
            {
                public Task<Session?> Lookup(AppDb db, string token, CancellationToken cancellationToken)
                {
                    if (cancellationToken == CancellationToken.None)
                    {
                        return Task.FromResult<Session?>(null);
                    }

                    return db.Sessions.FirstOrDefaultAsync(s => s.Token == token, cancellationToken);
                }

                public bool IsDone(TokenKind token) => token == TokenKind.End;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(source);
    }

    [Fact]
    public async Task CK0016_NonJwtLexerReadToken_Clean()
    {
        const string source = """
            public sealed class Lexer
            {
                public string ReadToken() => "ident";
            }

            public class Parser
            {
                public string Next(Lexer lexer) => lexer.ReadToken();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(source);
    }

    [Fact]
    public async Task CK0001_SwitchConstant_StaticReadonly_FromSqlRawOwnedByEF1003_Clean()
    {
        const string source = """
            using System.Data.Common;
            using System.Threading.Tasks;
            using Dapper;
            using Microsoft.EntityFrameworkCore;

            public class User { public int Id { get; set; } }
            public class AppDb : DbContext { public DbSet<User> Users => Set<User>(); }

            public class SafeSql
            {
                private static readonly string SelectUsers = "SELECT id FROM users WHERE id = @id";
                private static readonly string TableName = "users";

                public async Task Run(DbConnection db, AppDb ef, string sort, int id, string name)
                {
                    var col = sort switch { "name" => "name", _ => "id" };
                    await db.QueryAsync<int>($"SELECT id FROM {TableName} ORDER BY {col}");
                    await db.QueryAsync<int>(SelectUsers, new { id });
                    // EF Core FromSqlRaw is owned by EF1003, not duplicated by CK0001.
                    _ = ef.Users.FromSqlRaw($"SELECT id FROM users WHERE name = '{name}'");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0009_CsrfCookieAndSidebarState_Clean()
    {
        const string source = """
            using Microsoft.AspNetCore.Http;

            public class UiEndpoints
            {
                public void SetCookies(HttpContext ctx, string csrf)
                {
                    ctx.Response.Cookies.Append("XSRF-TOKEN", csrf, new CookieOptions
                    {
                        HttpOnly = false,
                        Secure = true,
                        SameSite = SameSiteMode.Strict,
                    });
                    ctx.Response.Cookies.Append("CSRF-TOKEN", csrf);
                    ctx.Response.Cookies.Append("sidebar_state", "expanded");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0009SessionCookieAnalyzer>(source);
    }

    [Fact]
    public async Task CK0020_FailClosedFlagAndContinue_Clean()
    {
        const string source = """
            public class AuthFlow
            {
                private void VerifyToken(string t) { }
                private void Proceed() { }

                public void FlagGuard(string t)
                {
                    var ok = true;
                    try { VerifyToken(t); }
                    catch { ok = false; }
                    if (!ok) return;
                    Proceed();
                }

                public void LoopContinue(string[] tokens)
                {
                    foreach (var t in tokens)
                    {
                        try { VerifyToken(t); }
                        catch { continue; }
                        Proceed();
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(source);
    }

    [Fact]
    public async Task CK0034_SqlServerSetNocountOn_Clean()
    {
        const string source = """
            using System.Data.Common;
            using System.Threading.Tasks;
            using Dapper;

            public class SqlServerRepo
            {
                public Task<int> Run(DbConnection db) =>
                    db.ExecuteAsync("SET NOCOUNT ON; SELECT id FROM users");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(source);
    }

    [Fact]
    public async Task CK0011_RandomNumberGeneratorFillAsSpan_Clean()
    {
        const string source = """
            using System;
            using System.Security.Cryptography;

            public class Crypto
            {
                public void Seal(AesGcm aes, byte[] pt, byte[] ct, byte[] tag)
                {
                    var nonce = new byte[12];
                    RandomNumberGenerator.Fill(nonce.AsSpan());
                    aes.Encrypt(nonce, pt, ct, tag);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0011CipherNonceAnalyzer>(source);
    }

    [Fact]
    public async Task CK0021_MultiStatementOriginLambdaEndingFalse_Clean()
    {
        const string source = """
            using Microsoft.AspNetCore.Cors.Infrastructure;

            public class CorsSetup
            {
                public void Configure(CorsPolicyBuilder policy)
                {
                    policy.SetIsOriginAllowed(origin =>
                    {
                        if (origin == "https://app.example")
                        {
                            return true;
                        }

                        return false;
                    });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0021KnownOriginAnalyzer>(source);
    }

    [Fact]
    public async Task CK0031_FilteredIQueryableParameterHelper_Clean()
    {
        const string source = """
            using System.Linq;
            using System.Threading.Tasks;
            using Microsoft.EntityFrameworkCore;

            public class User { public int Id { get; set; } }

            public class RepoHelpers
            {
                public Task<int> PurgeAsync(IQueryable<User> filtered) =>
                    filtered.ExecuteDeleteAsync();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source);
    }

    [Fact]
    public async Task CK0028_NSubstituteReceivedAssertion_Clean()
    {
        const string source = """
            using NSubstitute;
            using Xunit;

            public interface ISender { void Send(string msg); }

            public class SenderTests
            {
                [Fact]
                public void SendsMessage()
                {
                    var m = Substitute.For<ISender>();
                    m.Send("a");
                    m.Received(1).Send("a");
                }

                [Fact]
                public void DoesNotSend()
                {
                    var m = Substitute.For<ISender>();
                    m.DidNotReceive().Send("a");
                }

                [Fact]
                public void SendsInOrder()
                {
                    var m = Substitute.For<ISender>();
                    m.Send("a");
                    Received.InOrder(() => m.Send("a"));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    // --- Finding #10: CK0000 auto-generated & U+2028 / U+2029 ---

    [Fact]
    public async Task CK0000_AutoGeneratedAndLineParagraphSeparators_Report()
    {
        var autoGenSource = "// <auto-generated/>\npublic class G { /* \u202E */ }\n";
        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            autoGenSource,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(2, 21, 2, 22).WithArguments("U+202E"));

        var lineSepSource = "public class L\n{\n    // safe\u2028public int Hidden;\n    // safe\u2029public int Hidden2;\n}\n";
        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            lineSepSource,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(3, 12, 4, 1).WithArguments("U+2028"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(5, 12, 6, 1).WithArguments("U+2029"));
    }

    // --- CK0032: NpgsqlDataSource pool leak vs NpgsqlConnection auto-enlistment ---

    [Fact]
    public async Task CK0032_NpgsqlDataSourceLeak_Reports_AndNpgsqlConnectionCommand_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using Dapper;
            using Npgsql;

            public class Ledger
            {
                public async Task BadDataSourcePoolLeak(NpgsqlDataSource dataSource)
                {
                    await using var conn = await dataSource.OpenConnectionAsync();
                    await using var tx = await conn.BeginTransactionAsync();
                    await using var cmd = dataSource.CreateCommand("INSERT INTO ledger(v) VALUES (1)");
                    await cmd.ExecuteNonQueryAsync();
                    await tx.CommitAsync();
                }

                public async Task GoodDapperOnNpgsqlJoinsTheTransaction(NpgsqlConnection conn)
                {
                    await using var tx = await conn.BeginTransactionAsync();
                    await conn.ExecuteAsync("UPDATE ledger SET v = 1 WHERE id = 1");
                    await tx.CommitAsync();
                }

                public async Task BadDapperMissingTx(DbConnection conn)
                {
                    await using var tx = await conn.BeginTransactionAsync();
                    await conn.ExecuteAsync("UPDATE ledger SET v = 1 WHERE id = 1");
                    await tx.CommitAsync();
                }

                public async Task GoodNpgsqlAutoEnlistedCommand(NpgsqlDataSource dataSource)
                {
                    await using var conn = await dataSource.OpenConnectionAsync();
                    await using var tx = await conn.BeginTransactionAsync();
                    await using var cmd = conn.CreateCommand();
                    cmd.CommandText = "INSERT INTO ledger(v) VALUES (1)";
                    await cmd.ExecuteNonQueryAsync();
                    await tx.CommitAsync();
                }

                public async Task GoodDapperWithTx(NpgsqlConnection conn)
                {
                    await using var tx = await conn.BeginTransactionAsync();
                    await conn.ExecuteAsync("UPDATE ledger SET v = 1 WHERE id = 1", transaction: tx);
                    await tx.CommitAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0032").WithSpan(11, 31, 11, 91).WithArguments("NpgsqlDataSource.CreateCommand"),
            AnalyzerTestHelper.Diagnostic("CK0032").WithSpan(26, 15, 26, 72).WithArguments("ExecuteAsync"));
    }

    // --- Every rule survives locals that depend on themselves or on long chains of other locals ---

    [Fact]
    public async Task AllRules_CyclicAndChainedLocals_FinishWithoutAnalyzerFailure()
    {
        var chain = new StringBuilder("var a0 = input;\n");
        for (var i = 1; i <= 60; i++)
        {
            chain.Append("var a").Append(i).Append(" = a").Append(i - 1).Append(" + a").Append(i - 1).AppendLine(";");
        }

        // The loop makes text and other depend on each other; the chain has 2^60 paths and 61 locals.
        var source = $$"""
            using System;
            using System.IO;
            using System.Diagnostics;
            using System.Linq;
            using System.Net.Http;
            using System.Security.Cryptography;
            using System.Text;
            using System.Threading.Tasks;

            public class Row { public int Id { get; set; } public string Name { get; set; } = ""; }

            public class CycleEndpoints : ControllerBase
            {
                public async Task<IResult> Handle([FromQuery] string input, HttpContext ctx, HttpClient client, DbConnection db, IQueryable<Row> rows, DbSet<Row> set, ILogger logger)
                {
                    {{chain}}
                    var text = input;
                    var other = "";
                    IQueryable<Row> query = set;
                    IQueryable<Row> twin = query;
                    for (var i = 0; i < 3; i++)
                    {
                        text = text + other + a60;
                        other = other + text;
                        other += other;
                        query = twin.OrderBy(r => r.Id);
                        twin = query.Take(10);
                    }

                    try { await db.ExecuteAsync(text); }
                    catch (Exception e) { text = text + e.Message; return Results.Text(text); }
                    db.Execute(other);
                    await query.ExecuteDeleteAsync();
                    await client.GetAsync(text);
                    await client.GetAsync(new Uri(other));
                    Process.Start("sh", text);
                    System.IO.File.ReadAllText(text);
                    Type.GetType(other);
                    SHA256.HashData(Encoding.UTF8.GetBytes(text));
                    logger.LogInformation("{Text}", text);
                    ctx.Response.Cookies.Append("session", text);
                    var link = $"https://{text}/reset";
                    ctx.Response.Headers.CacheControl = text;
                    if (text == other) return Results.Redirect(link);
                    if (a60 == other) return Results.Redirect(text);
                    return Results.Content(text, "text/html");
                }
            }
            """;

        var started = Stopwatch.StartNew();
        var diagnostics = await AnalyzerTestHelper.RunAllRulesAsync(source);

        Assert.DoesNotContain(diagnostics, static d => d.Id == "AD0001");
        Assert.Contains(diagnostics, static d => d.Id == "CK0007");
        Assert.Contains(diagnostics, static d => d.Id == "CK0031");
        Assert.True(started.Elapsed < TimeSpan.FromSeconds(20), $"The rules took {started.Elapsed}");
    }

    // --- Finding #6: a type that only shares its name with a framework type is not that type ---

    [Fact]
    public async Task AllRules_ProjectTypesWithFrameworkNames_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;

            namespace Shop;

            public class Process { public static void Start(string fileName, string arguments) { } }
            public class HttpClient { public Task GetAsync(string url) => Task.CompletedTask; }
            public class File { public static string ReadAllText(string path) => path; }
            public class Assembly { public static void Load(string name) { } }
            public class JwtSecurityToken(string raw) { public string Raw { get; } = raw; }
            public class SecurityTokenDescriptor { public string? Issuer { get; set; } }
            public class Random { public int Next() => 4; }
            public class Router { public void Redirect(string route) { } public string Content(string body, string contentType) => body; }
            public class Card { public string? Location { get; set; } public string? CommandText { get; set; } public string? ContentType { get; set; } }
            public class Shell { public void ExecuteAsync(string sql) { } }
            public class Mapper { public void Map(string pattern, System.Action<string> handler) { } }

            public class CardController
            {
                public void Update(string value, Card card, Router router, HttpClient client, Shell shell, Mapper mapper)
                {
                    Process.Start("sh", "-c " + value);
                    client.GetAsync(value);
                    File.ReadAllText(value);
                    Assembly.Load(value);
                    card.Location = value;
                    card.ContentType = "text/html";
                    card.CommandText = "DELETE FROM users";
                    router.Redirect(value);
                    router.Content($"<b>{value}</b>", "text/html");
                    shell.ExecuteAsync("SET x = 1");
                    _ = new JwtSecurityToken(value);
                    _ = new SecurityTokenDescriptor();
                    var resetToken = new Random().Next();
                    _ = resetToken;
                }
            }
            """;

        Assert.Empty(await AnalyzerTestHelper.RunAllRulesAsync(source));
    }

    [Fact]
    public async Task CK0031_SqlBuiltInStepsOrWithUnknownTail_OnlyReportsWhenNoWhereCanFollow()
    {
        const string source = """
            using System.Threading.Tasks;

            public class Repo
            {
                public async Task Good(DbConnection db, int id, string filter)
                {
                    var appended = "DELETE FROM users";
                    appended += " WHERE id = @id";
                    await db.ExecuteAsync(appended, new { id });

                    var reassigned = "DELETE FROM users";
                    reassigned = reassigned + " WHERE id = @id";
                    await db.ExecuteAsync(reassigned, new { id });

                    await db.ExecuteAsync($"DELETE FROM users {filter}");
                }

                public async Task Bad(DbConnection db, DbContext ef, bool active)
                {
                    var sql = "UPDATE users";
                    sql += " SET active = false";
                    await db.ExecuteAsync(sql);
                    await ef.Database.ExecuteSqlAsync($"UPDATE users SET active = {active}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(22, 15, 22, 35).WithArguments("ExecuteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(23, 15, 23, 81).WithArguments("ExecuteSqlAsync"));
    }

    [Fact]
    public async Task CK0001_StaticTextComposedAtStartup_Clean()
    {
        const string source = """
            public class Repo
            {
                private const string Columns = "id, name";
                private static readonly string Select = $"SELECT {Columns} FROM users";
                private static string ById => "SELECT id FROM users WHERE id = @id";

                public void Run(DbConnection db, int id)
                {
                    db.Query<int>(Select + " WHERE id = @id", new { id });
                    db.Query<int>(ById, new { id });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0028_StaticReadonlyValueIsNotAConstantComparison_Clean()
    {
        const string source = """
            public static class Defaults { public static readonly string Region = System.Environment.MachineName; }

            public class DefaultsTests
            {
                [Fact]
                public void RegionIsSet() => Assert.Equal("eu-west-1", Defaults.Region);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    [Fact]
    public async Task CK0024_PresenceOnlyOriginCheck_Reports()
    {
        const string source = """
            using System.Threading.Tasks;

            public class WsEndpoints
            {
                public async Task OnlyPresence(HttpContext ctx)
                {
                    var origin = ctx.Request.Headers.Origin.ToString();
                    if (string.IsNullOrEmpty(origin)) return;
                    await ctx.WebSockets.AcceptWebSocketAsync();
                }

                public async Task Exact(HttpContext ctx)
                {
                    var origin = ctx.Request.Headers.Origin.ToString();
                    if (string.IsNullOrEmpty(origin) || origin != "https://app.example.com") return;
                    await ctx.WebSockets.AcceptWebSocketAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0024WebSocketOriginAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0024").WithSpan(9, 15, 9, 52).WithArguments("AcceptWebSocketAsync"));
    }

    [Fact]
    public async Task CK0016_JsonWebTokenConstructors()
    {
        const string source = """
            public class Auth
            {
                public string Raw(string raw) => new JsonWebToken(raw).Subject;
                public JwtSecurityToken FromPayload(JwtHeader header, JwtPayload payload) => new JwtSecurityToken(header, payload);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0016").WithSpan(3, 38, 3, 59)
                .WithArguments("new JsonWebToken(raw) parses JWT claims without verifying the signature"));
    }

    [Fact]
    public async Task CK0032_AdoCommandAndCommandDefinition_NeedTheTransaction()
    {
        const string source = """
            using System.Threading.Tasks;

            public class Ledger
            {
                public async Task Bad(DbConnection conn)
                {
                    await using var tx = await conn.BeginTransactionAsync();
                    await using var cmd = conn.CreateCommand();
                    await cmd.ExecuteNonQueryAsync();
                    await conn.ExecuteAsync(new CommandDefinition("UPDATE ledger SET v = 1 WHERE id = 1"));
                    await tx.CommitAsync();
                }

                public async Task Good(DbConnection conn)
                {
                    await using var tx = await conn.BeginTransactionAsync();
                    await using var cmd = conn.CreateCommand();
                    cmd.Transaction = tx;
                    await cmd.ExecuteNonQueryAsync();
                    var update = new CommandDefinition("UPDATE ledger SET v = 1 WHERE id = 1", transaction: tx);
                    await conn.ExecuteAsync(update);
                    await tx.CommitAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0032").WithSpan(8, 31, 8, 51).WithArguments("CreateCommand"),
            AnalyzerTestHelper.Diagnostic("CK0032").WithSpan(10, 15, 10, 95).WithArguments("ExecuteAsync"));
    }

    [Fact]
    public async Task CK0030_CommandConstructors_Report()
    {
        const string source = """
            using Npgsql;

            public class Users
            {
                public object Dapper() => new CommandDefinition("SELECT * FROM users");
                public object Ado(NpgsqlConnection conn) => new NpgsqlCommand("SELECT * FROM users", conn);
                public object Named(NpgsqlConnection conn) => new NpgsqlCommand("SELECT id FROM users", conn);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0030").WithSpan(5, 31, 5, 75).WithArguments("SELECT * FROM users"),
            AnalyzerTestHelper.Warning("CK0030").WithSpan(6, 49, 6, 95).WithArguments("SELECT * FROM users"));
    }

    // --- Nit #5: CK0013 rescanned the whole method for each log call ---

    /// <summary>Eight times the calls take about 8 times as long, and took 64 times when each call read the whole method.</summary>
    [Fact]
    public async Task CK0013_ManyLogCalls_TakeLinearTime()
    {
        await TimeAsync(500);
        var few = await TimeAsync(500);
        var many = await TimeAsync(4000);

        Assert.True(many < few * 24, $"500 log calls took {few}, and 4,000 took {many}");

        static async Task<TimeSpan> TimeAsync(int calls)
        {
            var source = new StringBuilder("""
                using Microsoft.Extensions.Logging;
                public class BulkLogger
                {
                    public void Run(ILogger logger)
                    {
                        var label = "step";

                """);
            for (var i = 0; i < calls; i++)
            {
                source.Append("        logger.LogInformation(\"Item {Label} {Index}\", label, ").Append(i).AppendLine(");");
            }

            return await AnalyzerTestHelper.TimeRuleAsync(new CK0013SafeLogsAnalyzer(), source.Append("    }\n}").ToString());
        }
    }
}
