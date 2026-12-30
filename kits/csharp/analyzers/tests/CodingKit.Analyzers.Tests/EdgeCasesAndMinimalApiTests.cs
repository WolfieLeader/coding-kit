using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class EdgeCasesAndMinimalApiTests
{
    [Fact]
    public async Task MinimalApiLambda_SSRFAndPathTraversal_Reports()
    {
        const string ssrfSource = """
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class Program
            {
                public static void Wire(WebApplication app)
                {
                    app.MapGet("/proxy", async (string target, HttpClient client) => await client.GetAsync(target));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            ssrfSource,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(8, 80, 8, 103).WithArguments("GetAsync"));

        const string pathSource = """
            using System.IO;
            using Microsoft.Extensions.Primitives;
            public class ApiController
            {
                [HttpGet]
                public string[] ListFiles(string folder) => Directory.GetFiles(Path.Combine("/srv/data", folder));
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            pathSource,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(6, 49, 6, 102).WithArguments("Directory.GetFiles"));
    }

    [Fact]
    public async Task SqlLocalVariablesAndFormatAndEfRaw_Covered()
    {
        const string sqlInject = """
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public void Run(DbConnection db, string name)
                {
                    var q = string.Format("DELETE FROM users WHERE name = '{0}'", name);
                    db.Execute(q);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            sqlInject,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(7, 9, 7, 22).WithArguments("Execute"));

        const string selectLocal = """
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public void Run(DbConnection db)
                {
                    var q = "SELECT * FROM users";
                    _ = db.Query<int>(q);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(
            selectLocal,
            AnalyzerTestHelper.Warning("CK0030").WithSpan(7, 13, 7, 29).WithArguments("SELECT * FROM users"));

        const string writeCmdText = """
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public void Wipe(DbCommand cmd)
                {
                    var q = "DELETE FROM users";
                    cmd.CommandText = q;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            writeCmdText,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(7, 9, 7, 28).WithArguments("CommandText"));

        const string staleLocal = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public async Task Spend(DbConnection db, long id, long amt)
                {
                    var q1 = "SELECT balance FROM accounts WHERE id = @id";
                    var balance = await db.QuerySingleAsync<long>(q1, new { id });
                    var q2 = "UPDATE accounts SET balance = @next WHERE id = @id";
                    await db.ExecuteAsync(q2, new { next = balance - amt, id });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0033StaleWriteAnalyzer>(
            staleLocal,
            AnalyzerTestHelper.Warning("CK0033").WithSpan(10, 15, 10, 68));

        const string pooledLocal = """
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public void Set(DbConnection db)
                {
                    var q = "SET work_mem = '64MB'";
                    db.Execute(q);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(
            pooledLocal,
            AnalyzerTestHelper.Diagnostic("CK0034").WithSpan(7, 9, 7, 22).WithArguments("SET (without LOCAL)"));
    }

    [Fact]
    public async Task AsyncBoolCheckAndSafeLogsEdgeCases_Covered()
    {
        const string asyncCheck = """
            using System.Threading.Tasks;
            public class Auth
            {
                private Task<bool> VerifyTokenAsync(string t) => Task.FromResult(t.Length > 0);
                public async Task Handle(string t)
                {
                    await VerifyTokenAsync(t);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0010CheckAnswerAnalyzer>(
            asyncCheck,
            AnalyzerTestHelper.Diagnostic("CK0010").WithSpan(7, 15, 7, 34).WithArguments("VerifyTokenAsync"));

        const string logEdges = """
            using System.IO;
            using Microsoft.Extensions.Primitives;
            public class Logs
            {
                public void Bad(ILogger logger, HttpRequest req)
                {
                    var body = new StreamReader(req.Body).ReadToEnd();
                    logger.LogInformation("body {Payload}", body);
                    logger.LogInformation("hdr {Key}", req.Headers["X-Api-Key"]);
                    logger.LogInformation("qs {Q}", req.QueryString);
                    var hdrs = req.Headers;
                    logger.LogInformation("all {H}", hdrs);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            logEdges,
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(8, 9, 8, 54).WithArguments("LogInformation", "Request.Body"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(9, 9, 9, 69).WithArguments("LogInformation", "X-Api-Key"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(10, 9, 10, 57).WithArguments("LogInformation", "Request URL/Query"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(12, 9, 12, 47).WithArguments("LogInformation", "Request.Headers"));
    }

    [Fact]
    public async Task TokenDescriptorStatementAndDecompressAndCacheAndClockEdgeCases_Covered()
    {
        const string tokenStmt = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class Tokens
            {
                public SecurityTokenDescriptor WithAssignedExpiry(DateTime now)
                {
                    var d = new SecurityTokenDescriptor { Issuer = "u1" };
                    d.Expires = now.AddMinutes(10);
                    return d;
                }
                public async Task<object> JsonWebHandler(JsonWebTokenHandler h, string raw, TokenValidationParameters p)
                {
                    _ = h.ReadJsonWebToken(raw);
                    return await h.ValidateTokenAsync(raw, p);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(tokenStmt);

        const string compressLevel = """
            using System.IO;
            using System.IO.Compression;
            public class Pack
            {
                public void CompressFast(Stream src, Stream dst)
                {
                    using var gz = new GZipStream(dst, CompressionLevel.Fastest);
                    src.CopyTo(gz);
                }
                public void DirectParam(GZipStream gz, Stream dst)
                {
                    gz.CopyTo(dst);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0018BoundedReadAnalyzer>(
            compressLevel,
            AnalyzerTestHelper.Diagnostic("CK0018").WithSpan(12, 9, 12, 23).WithArguments("CopyTo"));

        const string cacheEdges = """
            using Microsoft.Extensions.Primitives;
            public class CacheEndpoints
            {
                public IResult UserPublic(HttpContext ctx)
                {
                    _ = ctx.User;
                    ctx.Response.Headers.Append("Cache-Control", "public, max-age=60");
                    return Results.Ok();
                }
                public IResult WsIndexer(HttpContext ctx)
                {
                    if (ctx.Request.Headers["Origin"] != "https://app.example.com") return Results.BadRequest();
                    _ = ctx.WebSockets.AcceptWebSocketAsync();
                    return Results.Ok();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0023SharedCacheAnalyzer>(
            cacheEdges,
            AnalyzerTestHelper.Diagnostic("CK0023").WithSpan(7, 9, 7, 75).WithArguments("Cache-Control: public, max-age=60"));

        await AnalyzerTestHelper.VerifyAsync<CK0024WebSocketOriginAnalyzer>(cacheEdges);

        const string clockEdges = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class RetryTests
            {
                private bool Ready() => true;

                [Fact]
                public async Task BoundedRetryLoop_Clean()
                {
                    for (var i = 0; i < 50; i++)
                    {
                        if (Ready()) return;
                        await Task.Delay(10);
                    }
                    Assert.Fail("timeout");
                }

                [Fact]
                public async Task WhileFlagLoop_Clean()
                {
                    var isUp = false;
                    while (!isUp)
                    {
                        isUp = Ready();
                        await Task.Delay(10);
                    }
                    Assert.True(isUp);
                }

                [Fact]
                public async Task ForeachTableSleep_Reports()
                {
                    foreach (var x in new[] { 1, 2 })
                    {
                        await Task.Delay(10);
                        Assert.True(x > 0);
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(
            clockEdges,
            AnalyzerTestHelper.Warning("CK0029").WithSpan(35, 19, 35, 33).WithArguments("Task.Delay"));
    }

    [Fact]
    public async Task PlainHttpBaseAddressAndDictAddSecretAndFailTestHelperThrow_Covered()
    {
        const string plainHttp = """
            using System;
            using System.Net.Http;
            public class Net
            {
                public void SetBase(HttpClient c)
                {
                    c.BaseAddress = new Uri("http://api.example.com/");
                    var doc = "http://docs.example.com/not-a-network-call";
                    _ = doc;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(
            plainHttp,
            AnalyzerTestHelper.Warning("CK0025").WithSpan(7, 33, 7, 58).WithArguments("http://api.example.com/"));

        const string secretDictAdd = """
            using System.Collections.Generic;
            using Microsoft.Extensions.Primitives;
            public class Api
            {
                public IResult LeakAdd(string password) =>
                    Results.Json(new Dictionary<string, string> { { "password", password } });
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(
            secretDictAdd,
            AnalyzerTestHelper.Diagnostic("CK0019").WithSpan(6, 9, 6, 82).WithArguments("password"));

        const string helperThrowTest = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class ThrowTests
            {
                private static void MustHold(bool ok) { if (!ok) throw new InvalidOperationException(); }

                [Fact]
                public void UsesHelperThrow() => MustHold(1 == 1);

                [Fact]
                public void DirectThrow()
                {
                    if (false) throw new InvalidOperationException();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(helperThrowTest);
    }
}
