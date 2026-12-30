using System;
using System.Linq;
using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

/// <summary>
/// What a fixed prefix, a typed value, a guard and an assignment prove about a value, each beside the look-alike
/// that proves nothing.
/// </summary>
public sealed class UrlPathAndFlowTests
{
    // --- CK0003: a fixed prefix keeps the host ---

    [Fact]
    public async Task CK0003_FixedRelativePath_Clean()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class UsersController : ControllerBase
            {
                public Task<string> Interpolated(string name, HttpClient client) =>
                    client.GetStringAsync($"users/{Uri.EscapeDataString(name)}");

                public Task<string> Concatenated(string name, HttpClient client) =>
                    client.GetStringAsync("users/" + Uri.EscapeDataString(name));

                public Task<string> Query(string q, HttpClient client) =>
                    client.GetStringAsync($"/search?q={Uri.EscapeDataString(q)}");

                public Task<string> RelativeUri(string name, HttpClient client) =>
                    client.GetStringAsync(new Uri($"users/{Uri.EscapeDataString(name)}", UriKind.Relative));

                public Task<HttpResponseMessage> Message(string id, HttpClient client) =>
                    client.SendAsync(new HttpRequestMessage(HttpMethod.Get, $"items/{Uri.EscapeDataString(id)}"));

                public Task<string> OnFixedBase(string name, HttpClient client) =>
                    client.GetStringAsync(new Uri(new Uri("https://api.example.com/"), $"users/{Uri.EscapeDataString(name)}"));
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(source);
    }

    [Fact]
    public async Task CK0003_InputThatPicksTheHost_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private static readonly Uri FixedBase = new("https://api.example.com/");

                public async Task Bad(string input, HttpClient client)
                {
                    await client.GetStringAsync(input);
                    await client.GetStringAsync($"/{input}");
                    await client.GetStringAsync($"//{input}");
                    await client.GetStringAsync("/" + input);
                    await client.GetStringAsync(new Uri(FixedBase, input));
                    await client.GetStringAsync(new Uri(new Uri("https://api.example.com/"), input));
                    await client.GetStringAsync(new Uri(new Uri(input), "users/1"));
                    await client.GetStringAsync("/\\" + input);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(12, 15, 12, 43).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(13, 15, 13, 49).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(14, 15, 14, 50).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(15, 15, 15, 49).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(16, 15, 16, 63).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(17, 15, 17, 89).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(18, 15, 18, 72).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(19, 15, 19, 51).WithArguments("GetStringAsync"));
    }

    /// <summary>Asks <see cref="Uri"/> itself whether any input can change the host behind a prefix.</summary>
    [Fact]
    public async Task CK0003_ReportsAPrefixExactlyWhenInputCanChangeTheHost()
    {
        string[] prefixes =
        [
            "", "users/", "/users/", "/u", "search?q=", "/search?q=", "?q=", "../users/", "users", "http", "https:", "https:/",
            "https://", "https://api.example.com", "https://api.example.com:", "https://user@", "https://api.example.com/",
            "https://api.example.com/v1/", "https://api.example.com?q=", "/", "//", "\\", "items:", " /", " ",
        ];
        string[] inputs =
        [
            "https://evil.test/", "://evil.test/", "s://evil.test/", "//evil.test/", "/evil.test/", "\\evil.test/", "\\\\evil.test/",
            "evil.test/", ".evil.test/", "@evil.test/", ":x@evil.test/", "../../evil.test/", "?x=//evil.test", "#//evil.test",
        ];
        var baseAddress = new Uri("https://api.example.com/v1/");
        bool CanChangeHost(string prefix) => inputs.Any(input =>
            Uri.TryCreate(baseAddress, prefix + input, out var uri) && !string.Equals(uri.Host, baseAddress.Host, StringComparison.Ordinal));

        var calls = string.Join("\n", prefixes.Select(static prefix => $"await client.GetStringAsync(\"{prefix.Replace("\\", "\\\\", StringComparison.Ordinal)}\" + input);"));
        var reported = await AnalyzerTestHelper.RunAllRulesAsync($$"""
            using System.Net.Http;
            using System.Threading.Tasks;
            public class ProxyController
            {
                public async Task Get(string input, HttpClient client)
                {
            {{calls}}
                }
            }
            """);

        const int firstCall = 6;
        var lines = reported.Where(static d => d.Id == "CK0003").Select(static d => d.Location.GetLineSpan().StartLinePosition.Line - firstCall);
        Assert.Equal(prefixes.Where(CanChangeHost), lines.Order().Select(line => prefixes[line]));
    }

    [Fact]
    public async Task CK0003_StartsWithGuard_NeedsAWholeOriginAndAnExit()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                public async Task Good(string url, HttpClient client)
                {
                    if (!url.StartsWith("https://api.example.com/", StringComparison.Ordinal)) return;
                    await client.GetStringAsync(url);
                    await client.GetStringAsync(new Uri(url));
                }

                public async Task GoodInside(string url, HttpClient client)
                {
                    if (url.StartsWith("https://api.example.com/", StringComparison.Ordinal))
                    {
                        await client.GetStringAsync(url);
                    }
                }

                public async Task NoSlash(string url, HttpClient client)
                {
                    if (!url.StartsWith("https://api.example.com", StringComparison.Ordinal)) return;
                    await client.GetStringAsync(url);
                }

                public async Task WrongWay(string url, HttpClient client)
                {
                    if (url.StartsWith("https://api.example.com/", StringComparison.Ordinal)) return;
                    await client.GetStringAsync(url);
                }

                public async Task NoExit(string url, HttpClient client)
                {
                    if (!url.StartsWith("https://api.example.com/", StringComparison.Ordinal)) Console.Error.WriteLine("odd");
                    await client.GetStringAsync(url);
                }

                public async Task Replaced(string url, string other, HttpClient client)
                {
                    if (!url.StartsWith("https://api.example.com/", StringComparison.Ordinal)) return;
                    url = other;
                    await client.GetStringAsync(url);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(26, 15, 26, 41).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(32, 15, 32, 41).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(38, 15, 38, 41).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(45, 15, 45, 41).WithArguments("GetStringAsync"));
    }

    // --- CK0003, CK0004, CK0008: a number, a Guid, a bool or an enum holds no host and no path ---

    private const string TypedValues = """
        using System;
        using System.IO;
        using System.Net.Http;
        using System.Threading.Tasks;
        using Microsoft.AspNetCore.Mvc;

        public enum Kind { Small, Large }

        public class ItemsController : ControllerBase
        {
            public async Task<IActionResult> Get(int id, long? page, Guid key, bool full, Kind kind, HttpClient client)
            {
                await client.GetStringAsync($"{id}/{page}");
                await client.GetStringAsync($"{key}?full={full}&kind={kind}");
                var number = int.Parse(Request.Query["n"].ToString());
                System.IO.File.ReadAllText($"/data/{id}/{key}/{kind}.json");
                System.IO.File.Delete(Path.Combine("/data", number.ToString()));
                return Redirect($"/items/{id}?page={page}&key={key:N}");
            }
        }
        """;

    [Fact]
    public async Task TypedValues_Clean()
    {
        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(TypedValues);
        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(TypedValues);
        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(TypedValues);
    }

    [Fact]
    public async Task TextBesideATypedValue_Reports()
    {
        const string source = """
            using System.IO;
            using Microsoft.AspNetCore.Mvc;

            public class ItemsController : ControllerBase
            {
                public IActionResult Get(int id, string name, char first)
                {
                    System.IO.File.ReadAllText($"/data/{id}/{name}.json");
                    System.IO.File.ReadAllText($"/data/{first}.json");
                    return Redirect($"{name}?id={id}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(8, 9, 8, 62).WithArguments("File.ReadAllText"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(9, 9, 9, 58).WithArguments("File.ReadAllText"));
        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(10, 16, 10, 43).WithArguments("Redirect"));
    }

    // --- CK0004: every path of a call ---

    [Fact]
    public async Task CK0004_EveryPathArgument_Reports()
    {
        const string source = """
            using System.IO;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Http;

            public class UploadHandler
            {
                public async Task Bad(IFormFile upload, string[] lines)
                {
                    File.Copy("/tmp/upload", Path.Combine("/data", upload.FileName));
                    File.Copy(destFileName: upload.FileName, sourceFileName: "/tmp/upload");
                    File.Copy(upload.FileName, "/data/copy");
                    File.Move("/tmp/upload", upload.FileName);
                    File.Move(upload.FileName, "/data/moved");
                    File.AppendAllText(upload.FileName, "x");
                    await File.AppendAllTextAsync(upload.FileName, "x");
                    File.AppendAllLines(upload.FileName, lines);
                    await File.AppendAllLinesAsync(upload.FileName, lines);
                }

                public void Good(IFormFile upload)
                {
                    File.Copy("/tmp/upload", Path.Combine("/data", Path.GetFileName(upload.FileName)));
                    File.AppendAllText("/data/names.txt", upload.FileName);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(9, 9, 9, 73).WithArguments("File.Copy"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(10, 9, 10, 80).WithArguments("File.Copy"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(11, 9, 11, 49).WithArguments("File.Copy"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(12, 9, 12, 50).WithArguments("File.Move"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(13, 9, 13, 50).WithArguments("File.Move"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(14, 9, 14, 49).WithArguments("File.AppendAllText"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(15, 15, 15, 60).WithArguments("File.AppendAllTextAsync"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(16, 9, 16, 52).WithArguments("File.AppendAllLines"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(17, 15, 17, 63).WithArguments("File.AppendAllLinesAsync"));
    }

    // --- CK0001: a map filled at startup, and an allowlist that no longer covers the value ---

    [Fact]
    public async Task CK0001_TextFromAStaticMap_Clean()
    {
        const string source = """
            using System.Collections.Frozen;
            using System.Collections.Generic;
            using System.Collections.Immutable;
            using System.Threading.Tasks;

            public class Orders
            {
                private static readonly Dictionary<string, string> Sort = new() { ["new"] = "created_at", ["price"] = "price" };
                private static readonly FrozenDictionary<string, string> Frozen = Sort.ToFrozenDictionary();
                private static readonly ImmutableDictionary<string, string> Fixed = Sort.ToImmutableDictionary();

                public async Task Good(DbConnection db, string s)
                {
                    if (!Sort.TryGetValue(s, out var col)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                    if (Frozen.TryGetValue(s, out var frozen)) await db.QueryAsync($"SELECT id FROM orders ORDER BY {frozen}");
                    var order = Fixed.TryGetValue(s, out var found) ? found : "id";
                    await db.QueryAsync("SELECT id FROM orders ORDER BY " + order);
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {Sort[s]}, {Frozen.GetValueOrDefault(s, "id")}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0001_MapThatInputCanFill_Reports()
    {
        const string source = """
            using System.Collections.Concurrent;
            using System.Collections.Generic;
            using System.Threading.Tasks;

            public class Orders
            {
                private static readonly Dictionary<string, string> Empty = new();
                private static readonly ConcurrentDictionary<string, string> Cache = new() { ["a"] = "b" };
                private static readonly Dictionary<string, string> Sort = new() { ["new"] = "created_at" };
                private readonly Dictionary<string, string> own = new() { ["new"] = "created_at" };

                public async Task Bad(DbConnection db, string s, string other)
                {
                    if (!Empty.TryGetValue(s, out var empty)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {empty}");
                    if (!Cache.TryGetValue(s, out var cached)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {cached}");
                    if (!own.TryGetValue(s, out var mine)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {mine}");
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {Sort.GetValueOrDefault(s, other)}");
                    if (!Sort.TryGetValue(s, out var col)) return;
                    col = other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(15, 15, 15, 71).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(17, 15, 17, 72).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(19, 15, 19, 70).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(20, 15, 20, 98).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(23, 15, 23, 69).WithArguments("QueryAsync"));
    }

    [Fact]
    public async Task CK0001_ValueReplacedAfterItsAllowlistCheck_Reports()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Http;

            public class Orders
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Local(DbConnection db, HttpRequest request)
                {
                    string col = request.Query["a"].ToString();
                    if (!Allowed.Contains(col)) return;
                    col = request.Query["b"].ToString();
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                }

                public async Task Parameter(DbConnection db, string col, string other, bool swap)
                {
                    if (!Allowed.Contains(col)) return;
                    if (swap) col = other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                }

                public async Task Inside(DbConnection db, string col, string other)
                {
                    if (Allowed.Contains(col))
                    {
                        (col, other) = (other, col);
                        await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                    }
                }

                public async Task NextRound(DbConnection db, string col, string[] others)
                {
                    if (!Allowed.Contains(col)) return;
                    foreach (var other in others)
                    {
                        await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                        col = other;
                    }
                }

                public async Task LeftTheLoop(DbConnection db, string col, string[] others)
                {
                    if (!Allowed.Contains(col)) return;
                    foreach (var other in others)
                    {
                        if (other.Length > 3) { col = other; break; }
                    }
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(14, 15, 14, 69).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(21, 15, 21, 69).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(29, 19, 29, 73).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(38, 19, 38, 73).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(50, 15, 50, 69).WithArguments("QueryAsync"));
    }

    [Fact]
    public async Task CK0001_AllowlistThatStillHolds_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;

            public class Orders
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Good(DbConnection db, string col, string other, bool reset, bool log)
                {
                    if (!Allowed.Contains(col)) return;
                    if (reset) col = "id";
                    col = col.ToUpperInvariant();
                    if (log) { col = other; await db.QueryAsync("SELECT 1"); return; }
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                    col = other;
                    if (!Allowed.Contains(col)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {col}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    // --- CK0031: the query that reaches the write ---

    private const string Shop = """
        using System.Threading.Tasks;
        using Microsoft.EntityFrameworkCore;

        public class User { public int Id { get; set; } public bool Old { get; set; } }
        public class Shop : DbContext { public DbSet<User> Users => Set<User>(); }


        """;

    [Fact]
    public async Task CK0031_FilterThatReachesTheWrite_Clean()
    {
        const string source = Shop + """
            public class Purge
            {
                public async Task Good(Shop db, bool go, bool sorted, int kind, IQueryable<User> filtered)
                {
                    if (go)
                    {
                        var q = db.Users.Where(u => u.Old);
                        await q.ExecuteDeleteAsync();
                        if (sorted) { await q.ExecuteDeleteAsync(); }
                    }

                    var ordered = db.Users.Where(u => u.Old);
                    if (sorted) ordered = ordered.OrderBy(u => u.Id);
                    await ordered.ExecuteDeleteAsync();

                    IQueryable<User> either;
                    if (go) either = db.Users.Where(u => u.Old); else either = db.Users.Where(u => u.Id == kind);
                    await either.ExecuteDeleteAsync();

                    IQueryable<User> refined = db.Users;
                    refined = refined.Where(u => u.Old);
                    await refined.ExecuteDeleteAsync();

                    IQueryable<User> given = db.Users;
                    given = filtered;
                    await given.ExecuteDeleteAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source);
    }

    [Fact]
    public async Task CK0031_FilterThatIsLostBeforeTheWrite_Reports()
    {
        const string source = Shop + """
            public class Purge
            {
                public async Task Bad(Shop db, bool go, int[] kinds)
                {
                    var q = db.Users.Where(u => u.Old);
                    q = db.Users;
                    await q.ExecuteDeleteAsync();

                    var maybe = db.Users.Where(u => u.Old);
                    if (go) maybe = db.Users;
                    await maybe.ExecuteUpdateAsync(set => set.SetProperty(u => u.Old, true));

                    IQueryable<User> optional = db.Users;
                    if (go) optional = optional.Where(u => u.Old);
                    await optional.ExecuteDeleteAsync();

                    IQueryable<User> looped = db.Users;
                    foreach (var kind in kinds) looped = looped.Where(u => u.Id != kind);
                    await looped.ExecuteDeleteAsync();

                    await db.Set<User>().ExecuteDeleteAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(13, 15, 13, 37).WithArguments("ExecuteDeleteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(17, 15, 17, 81).WithArguments("ExecuteUpdateAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(21, 15, 21, 44).WithArguments("ExecuteDeleteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(25, 15, 25, 42).WithArguments("ExecuteDeleteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(27, 15, 27, 50).WithArguments("ExecuteDeleteAsync"));
    }

    [Fact]
    public async Task CK0031_ManyConditionalSteps_FinishQuickly()
    {
        var steps = string.Concat(Enumerable.Range(0, 60).Select(static i => $"        if (n > {i}) q = q.Where(u => u.Id != {i});\n"));
        var reported = await AnalyzerTestHelper.RunAllRulesAsync(
            Shop + "public class Purge { public async Task Run(Shop db, int n) {\n        IQueryable<User> q = db.Users;\n" + steps + "        await q.ExecuteDeleteAsync(); } }");

        Assert.Single(reported, static d => d.Id == "CK0031");
    }
}
