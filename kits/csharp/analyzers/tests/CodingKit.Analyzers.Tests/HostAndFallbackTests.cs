using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

/// <summary>Which part of a URL picks its host, and which fallback makes a checked value safe.</summary>
public sealed class HostAndFallbackTests
{
    // --- CK0003, CK0008: a number is a whole IPv4 address ---

    [Fact]
    public async Task CK0003_NumberInTheHost_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public enum Kind { A, B }

            public class ProxyController : ControllerBase
            {
                private static readonly Uri FixedBase = new("https://api.example.com/");

                public async Task Bad(int id, uint? wide, byte b, Kind kind, int port, HttpClient client)
                {
                    await client.GetStringAsync($"http://{id}/");
                    await client.GetStringAsync($"//{id}/");
                    await client.GetStringAsync("http://" + id);
                    await client.GetStringAsync(new Uri($"http://{id}/"));
                    await client.GetStringAsync(new Uri(FixedBase, $"//{id}/"));
                    await client.GetStringAsync($"http://10.0.0.{b}/");
                    await client.GetStringAsync($"http://{kind}/");
                    await client.GetStringAsync($"https://{wide}:{port}/");
                    await client.GetStringAsync("http://" + id.ToString() + "/x");
                    await client.GetStringAsync(string.Format("http://{0}/", id));
                    await client.GetStringAsync(string.Concat("http://", id, "/"));
                    var parsed = int.Parse(Request.Query["n"].ToString());
                    var url = $"http://{parsed}/";
                    await client.GetStringAsync(url);
                    if (Uri.TryCreate($"http://user@{wide.Value}/", UriKind.Absolute, out var uri)) await client.GetStringAsync(uri);
                }

                public async Task Good(int id, int? page, Guid key, bool full, Kind kind, int port, HttpClient client)
                {
                    await client.GetStringAsync($"users/{id}");
                    await client.GetStringAsync($"/{id}");
                    await client.GetStringAsync($"{id}/{key}");
                    await client.GetStringAsync($"{kind}?page={page}");
                    await client.GetStringAsync($"https://api.example.com/{id}");
                    await client.GetStringAsync($"http://localhost:{port}/");
                    await client.GetStringAsync($"https://shard{id}.example.com/");
                    await client.GetStringAsync($"https://{id}.example.com/");
                    await client.GetStringAsync($"http://worker-{id}:8080/");
                    await client.GetStringAsync($"https://{key}/{full}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(14, 15, 14, 53).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(15, 15, 15, 48).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(16, 15, 16, 52).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(17, 15, 17, 62).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(18, 15, 18, 68).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(19, 15, 19, 59).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(20, 15, 20, 55).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(21, 15, 21, 63).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(22, 15, 22, 70).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(23, 15, 23, 70).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(24, 15, 24, 71).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(27, 15, 27, 41).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(28, 95, 28, 121).WithArguments("GetStringAsync"));
    }

    [Fact]
    public async Task CK0008_NumberInTheHost_Reports_AndEscapedPath_Clean()
    {
        const string source = """
            using System;
            using Microsoft.AspNetCore.Mvc;

            public class ItemsController : ControllerBase
            {
                public IActionResult Whole(int id) => Redirect($"http://{id}/");
                public IActionResult NoScheme(long id) => Redirect($"//{id}/");
                public IActionResult Raw(string s) => Redirect($"/{s}");
                public IActionResult RawHost(string s) => Redirect($"https://{Uri.EscapeDataString(s)}/");

                public IActionResult Item(int id) => Redirect($"/items/{id}");
                public IActionResult Escaped(string s) => Redirect($"/items/{Uri.EscapeDataString(s)}");
                public IActionResult Query(string q) => Redirect($"/search?q={Uri.EscapeDataString(q)}");
                public IActionResult First(string s) => Redirect($"/{Uri.EscapeDataString(s)}");
                public IActionResult Stored(string s)
                {
                    var url = $"/items/{Uri.EscapeDataString(s)}";
                    return Redirect(url);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(6, 43, 6, 68).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(7, 47, 7, 67).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(8, 43, 8, 60).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(9, 47, 9, 94).WithArguments("Redirect"));
    }

    /// <summary>
    /// Builds each URL with hostile values and asks <see cref="Uri"/> which host it gets. The rule must report exactly
    /// the URLs where that can be another site or an IP address.
    /// </summary>
    [Fact]
    public async Task CK0003_ReportsAUrlExactlyWhenAValueCanPickTheHost()
    {
        string[] urls =
        [
            "<raw>", "/<raw>", "//<raw>", "users/<raw>", "/users/<raw>", "<raw>/repos", "https://<raw>/", "https://api.example.com/<raw>",
            "https://api.example.com<raw>", "<esc>", "/<esc>", "//<esc>", "<esc>/repos", "/<esc>/repos", "https://<esc>/", "https://api.example.com/<esc>",
            "<esc>/<esc>", "/<esc>/<esc>", "/<esc>/users/<esc>", "<esc>/<raw>", "/<esc>/<raw>", "users/<esc>/<raw>", "/users/<esc>/<esc>", "?q=<esc>",
            "<int>", "/<int>", "//<int>", "//<int>/x", "<int>/<raw>", "/<int>/<raw>", "/<int>/<esc>", "http://<int>/", "http://<int>", "http://<int>:80/", "http://10.0.0.<byte>/",
            "http://<byte>.0.0.1/", "http://localhost:<byte>/", "https://shard<int>.example.com/", "https://<int>.example.com/", "http://user@<int>/",
            "http://<int>/<raw>", "https://api.example.com/<int>", "http://0x<int>/", "http://<int>./",
            "<null>/<raw>", "/<null>/<raw>", "/<null>/<esc>", "/<null>/<int>", "/<null>", "users/<null>/<raw>", "http://<null>/",
        ];
        var values = new Dictionary<string, (string[] Code, string[] Texts)>(StringComparer.Ordinal)
        {
            ["raw"] = (["{raw}", "{other}"],
                ["", "https://evil.test/", "://evil.test/", "//evil.test/", "/evil.test/", "\\\\evil.test/", "evil.test", ".evil.test/", "@evil.test/", "../../evil.test"]),
            ["esc"] = (["{Uri.EscapeDataString(raw)}", "{Uri.EscapeDataString(other)}"],
                [.. new[] { "", "evil.test", "..", "https:", "//evil.test/", "@evil.test" }.Select(Uri.EscapeDataString)]),
            ["int"] = (["{number}", "{number}"], ["2130706433", "7"]),
            ["byte"] = (["{small}", "{small}"], ["127", "7"]),
            ["null"] = (["{optional}", "{optional}"], ["", "2130706433"]),
        };
        var baseAddress = new Uri("https://api.example.com/v1/");

        IEnumerable<string> Fill(string url)
        {
            var slot = Regex.Match(url, "<([a-z]+)>");
            return slot.Success
                ? values[slot.Groups[1].Value].Texts.SelectMany(text => Fill(string.Concat(url.AsSpan(0, slot.Index), text, url.AsSpan(slot.Index + slot.Length))))
                : [url];
        }

        bool CanPickHost(string url) => Fill(url).Any(text =>
            Uri.TryCreate(baseAddress, text, out var uri) &&
            (uri.Host.Contains("evil.test", StringComparison.Ordinal) || uri.HostNameType is UriHostNameType.IPv4));

        string Call(string url)
        {
            var used = 0;
            var code = Regex.Replace(url, "<([a-z]+)>", slot => values[slot.Groups[1].Value].Code[Math.Min(used++, 1)]);
            return string.Create(CultureInfo.InvariantCulture, $"await client.GetStringAsync($\"{code}\");");
        }

        var reported = await AnalyzerTestHelper.RunAllRulesAsync($$"""
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            public class ProxyController
            {
                public async Task Get(string raw, string other, int number, byte small, int? optional, HttpClient client)
                {
            {{string.Join("\n", urls.Select(Call))}}
                }
            }
            """);

        const int firstCall = 7;
        var lines = reported.Where(static d => d.Id == "CK0003").Select(static d => d.Location.GetLineSpan().StartLinePosition.Line - firstCall);
        Assert.Equal(urls.Where(CanPickHost), lines.Order().Select(line => urls[line]));
    }

    [Fact]
    public async Task CK0003_CheckedOrConfiguredHost_Clean()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private readonly string baseUrl = Environment.GetEnvironmentVariable("BASE_URL");
                private static readonly HashSet<string> Regions = ["eu", "us"];

                public async Task Good(string region, string name, HttpClient client)
                {
                    await client.GetStringAsync($"{baseUrl}/users/{Uri.EscapeDataString(name)}");
                    if (!Regions.Contains(region)) return;
                    await client.GetStringAsync($"https://{region}.example.com/");
                }

                public async Task Bad(string region, string name, HttpClient client)
                {
                    await client.GetStringAsync($"{baseUrl}{name}");
                    await client.GetStringAsync($"https://{region}.example.com/");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(21, 15, 21, 56).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(22, 15, 22, 70).WithArguments("GetStringAsync"));
    }

    [Fact]
    public async Task CK0003_FollowsEachWayToBuildAUrl()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private static readonly Uri FixedBase = new("https://api.example.com/");

                public async Task Bad(string raw, int id, bool ok, HttpClient client)
                {
                    await client.GetStringAsync(ok ? "users/1" : raw);
                    await client.GetStringAsync(raw ?? "users/1");
                    await client.GetStringAsync($"{Request.Scheme}://{id}/");
                    await client.GetStringAsync(string.Format("{0}://{1}:{2}/{3}", "http", id, 80, "x"));
                    await client.GetStringAsync($"https://{(ok ? "api" : raw)}.example.com/");
                    await client.GetStringAsync($"https://{raw ?? "api"}.example.com/");
                    await client.GetStringAsync(new Uri(FixedBase, raw));
                    if (int.TryParse(raw, out var parsed)) await client.GetStringAsync($"http://{parsed}/");
                }

                public async Task Good(string raw, int id, Guid key, bool ok, HttpClient client)
                {
                    await client.GetStringAsync(ok ? "users/1" : $"users/{raw}");
                    await client.GetStringAsync($"{Request.Scheme}://api.example.com/{raw}");
                    await client.GetStringAsync(string.Format("https://api.example.com/{0}/{1}/{2}/{3}", raw, id, key, ok));
                    await client.GetStringAsync(string.Concat("https://api.example.com/", raw));
                    await client.GetStringAsync($"https://{key.ToString()}/");
                    await client.GetStringAsync($"//api.example.com/{raw}");
                    await client.GetStringAsync(new Uri(FixedBase, $"users/{raw}"));
                    for (var part = 1; part < 5; part++) await client.GetStringAsync($"http://10.0.0.{part}/");
                }
            }
            """;

        var reported = await AnalyzerTestHelper.RunAllRulesAsync(source);
        Assert.Equal(
            [11, 12, 13, 14, 15, 16, 17, 18],
            reported.Where(static d => d.Id == "CK0003").Select(static d => d.Location.GetLineSpan().StartLinePosition.Line).Order());
    }

    [Fact]
    public async Task CK0003_CheckedPrefixThatIsCut_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                public async Task Get(string a, string b, string c, HttpClient client)
                {
                    if (!a.StartsWith("/users/", StringComparison.Ordinal)) return;
                    a = $"{a.TrimEnd('/')}/repos".ToLowerInvariant();
                    await client.GetStringAsync(a);
                    if (!b.StartsWith("/users/", StringComparison.Ordinal)) return;
                    b = b.Trim('/');
                    await client.GetStringAsync(b);
                    if (!c.StartsWith("/users/", StringComparison.Ordinal)) return;
                    c = $"/{c}";
                    await client.GetStringAsync(c);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(15, 15, 15, 39).WithArguments("GetStringAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(18, 15, 18, 39).WithArguments("GetStringAsync"));
    }

    // --- A checked value that only constants are added to ---

    [Fact]
    public async Task CheckedValueWithConstantsAdded_Clean()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class OrdersController : ControllerBase
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Sql(DbConnection db, string s, string other, bool desc)
                {
                    if (!Allowed.Contains(s)) return;
                    var direction = desc ? "DESC" : "ASC";
                    s = $"\"{s}\"";
                    s = s + " " + direction;
                    s += " NULLS LAST";
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {s}");
                    s = s + other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {s}");
                }

                public async Task Url(string url, string other, HttpClient client)
                {
                    if (!url.StartsWith("https://api.example.com/", StringComparison.Ordinal)) return;
                    url = url + "v1/items";
                    await client.GetStringAsync(url);
                    url = "https://" + url.Substring(24);
                    await client.GetStringAsync(url);
                }

                public IActionResult Link(string token)
                {
                    var host = Request.Host.Value;
                    if (!Allowed.Contains(host)) return NotFound();
                    host = host + ":443";
                    return Ok($"https://{host}/reset-password?token={token}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(20, 15, 20, 67).WithArguments("QueryAsync"));
        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(29, 15, 29, 41).WithArguments("GetStringAsync"));
        await AnalyzerTestHelper.VerifyAsync<CK0022OwnAddressAnalyzer>(source);
    }

    // --- A fallback instead of an exit ---

    [Fact]
    public async Task CK0001_ConstantFallback_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;

            public class Orders
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Good(DbConnection db, string a, string b, string c, string d)
                {
                    if (!Allowed.Contains(a)) a = "id";
                    if (Allowed.Contains(b)) { } else { b = "id"; }
                    var column = Allowed.Contains(c) ? c : "id";
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {a}, {b}, {column}, {(Allowed.Contains(d) ? d : "id")}");
                }

                public async Task Bad(DbConnection db, string a, string b, string c, string other)
                {
                    if (!Allowed.Contains(a)) a = other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {a}");
                    if (!Allowed.Contains(b)) { b = "id"; b = other; }
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {b}");
                    if (Allowed.Contains(c)) { c = other; } else { c = "id"; }
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {c}");
                    var column = Allowed.Contains(other) ? "id" : other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {column}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(19, 15, 19, 67).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(21, 15, 21, 67).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(23, 15, 23, 67).WithArguments("QueryAsync"),
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(25, 15, 25, 72).WithArguments("QueryAsync"));
    }

    [Fact]
    public async Task CK0008_ConstantFallback_Clean()
    {
        const string source = """
            using Microsoft.AspNetCore.Mvc;

            public class LoginController : ControllerBase
            {
                public IActionResult Statement(string r)
                {
                    if (!Url.IsLocalUrl(r)) r = "/";
                    return Redirect(r);
                }

                public IActionResult Ternary(string r) => Redirect(Url.IsLocalUrl(r) ? r : "/");

                public IActionResult Stored(string r)
                {
                    var target = Url.IsLocalUrl(r) ? r : "/";
                    return Redirect(target);
                }

                public IActionResult WrongWay(string r) => Redirect(Url.IsLocalUrl(r) ? "/" : r);

                public IActionResult OtherValue(string r, string s) => Redirect(Url.IsLocalUrl(r) ? s : "/");

                public IActionResult Cut(string r)
                {
                    if (!Url.IsLocalUrl(r)) r = "/";
                    r = r.TrimStart('/');
                    return Redirect(r);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(19, 48, 19, 85).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(21, 60, 21, 97).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(27, 16, 27, 27).WithArguments("Redirect"));
    }

    // --- Older gaps ---

    [Fact]
    public async Task CK0004_ReadLines_Reports_AndDateOnly_Clean()
    {
        const string source = """
            using System;
            using System.IO;
            using Microsoft.AspNetCore.Http;

            public class ReportHandler
            {
                public object Lines(IFormFile upload) => File.ReadLines(upload.FileName);
                public object LinesAsync(IFormFile upload) => File.ReadLinesAsync(upload.FileName);
                public string Format([FromQuery] DateOnly day, [FromQuery] string format) => File.ReadAllText("/data/" + day.ToString(format));
                public string Day([FromQuery] DateOnly day) => File.ReadAllText($"/data/{day:yyyy-MM-dd}.json");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(7, 46, 7, 77).WithArguments("File.ReadLines"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(8, 51, 8, 87).WithArguments("File.ReadLinesAsync"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(9, 82, 9, 131).WithArguments("File.ReadAllText"));
    }

    [Fact]
    public async Task CK0001_OutToAnExistingVariable_NeedsAFilledMap()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;

            public class Orders
            {
                private static readonly Dictionary<string, string> Empty = new();
                private static readonly Dictionary<string, string> Sort = new() { ["new"] = "created_at" };

                public async Task Run(DbConnection db, string s)
                {
                    string filled;
                    if (!Sort.TryGetValue(s, out filled)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {filled}");
                    string empty;
                    if (!Empty.TryGetValue(s, out empty)) return;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {empty}");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(16, 15, 16, 71).WithArguments("QueryAsync"));
    }

    [Fact]
    public async Task CK0031_EveryBranchFiltersOrLeaves_Clean()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.EntityFrameworkCore;

            public class User { public int Id { get; set; } public bool Old { get; set; } }
            public class Shop : DbContext { public DbSet<User> Users => Set<User>(); }

            public class Purge
            {
                public async Task Good(Shop db, bool a, bool b, int id)
                {
                    IQueryable<User> both = db.Users;
                    if (a) both = both.Where(u => u.Old); else { both = both.Where(u => u.Id == id); }
                    await both.ExecuteDeleteAsync();

                    IQueryable<User> left = db.Users;
                    if (a) left = left.Where(u => u.Old); else return;
                    await left.ExecuteDeleteAsync();

                    IQueryable<User> nested = db.Users;
                    if (a) { if (b) nested = nested.Where(u => u.Old); else throw new InvalidOperationException(); }
                    else nested = nested.Where(u => u.Id == id);
                    await nested.ExecuteDeleteAsync();
                }

                public async Task Bad(Shop db, bool a, bool b, int id)
                {
                    IQueryable<User> one = db.Users;
                    if (a) one = one.Where(u => u.Old); else one = one.OrderBy(u => u.Id);
                    await one.ExecuteDeleteAsync();

                    IQueryable<User> gap = db.Users;
                    if (a) { if (b) gap = gap.Where(u => u.Old); } else return;
                    await gap.ExecuteDeleteAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(30, 15, 30, 39).WithArguments("ExecuteDeleteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(34, 15, 34, 39).WithArguments("ExecuteDeleteAsync"));
    }

    // --- A prefix that can leave the host open ---

    [Fact]
    public async Task PrefixThatCanLeaveTheHostOpen_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class ProxyController : ControllerBase
            {
                private readonly string root = "";
                private readonly string none = string.Empty;
                private readonly string api = "/api";
                private readonly string set = "";
                private readonly string cfg = Environment.GetEnvironmentVariable("BASE_URL");

                public ProxyController() { set = cfg; }

                public async Task Bad(string raw, bool ok, string lang, HttpClient client)
                {
                    await client.GetStringAsync($"{Request.PathBase}/{raw}");
                    await client.GetStringAsync(Request.PathBase + "/" + raw);
                    await client.GetStringAsync($"{Request.PathBase.Value}/{raw}");
                    await client.GetStringAsync($"{(ok ? "/v1" : "")}/{raw}");
                    await client.GetStringAsync($"/{(ok ? "" : "de")}/{raw}");
                    await client.GetStringAsync($"{lang switch { "en" => "", _ => "/de" }}/{raw}");
                    await client.GetStringAsync($"{root}/{raw}");
                    await client.GetStringAsync($"{none}/{raw}");
                    await client.GetStringAsync($"{cfg ?? ""}/{raw}");
                    var once = ok ? "/v1" : "";
                    await client.GetStringAsync($"{once}/{raw}");
                    var twice = "/v1";
                    if (ok) twice = "";
                    await client.GetStringAsync($"{twice}/{raw}");
                    var baseUrl = ok ? "https://api.example.com" : "https://";
                    await client.GetStringAsync($"{baseUrl}/{raw}");
                    await client.GetStringAsync($"{(ok ? "/" : "/v1")}/{raw}");
                    await client.GetStringAsync($"{(ok ? "//" : "/v1")}{raw}");
                }

                public async Task Good(string raw, int id, bool ok, HttpClient client)
                {
                    await client.GetStringAsync($"{cfg}/{raw}");
                    await client.GetStringAsync($"{set}/{raw}");
                    await client.GetStringAsync($"{api}/{raw}");
                    await client.GetStringAsync($"{Request.PathBase}/items/{raw}");
                    await client.GetStringAsync($"{Request.PathBase}/{id}");
                    await client.GetStringAsync($"{(ok ? "" : "/v1")}/items/{raw}");
                    await client.GetStringAsync($"{(ok ? "/v1" : "/v2")}/{raw}");
                    await client.GetStringAsync($"{(ok ? "https://a.example.com" : "https://b.example.com")}/{raw}");
                    await client.GetStringAsync($"{(ok ? "https" : "http")}://api.example.com/{raw}");
                    var prefix = "";
                    if (ok) prefix = "/v1"; else prefix = "/v2";
                    await client.GetStringAsync($"{prefix}/{raw}");
                }

                public IActionResult Back(string next) => Redirect($"{Request.PathBase}/{next}");
                public IActionResult Item(string next) => Redirect($"{Request.PathBase}/items/{next}");
            }
            """;

        var reported = await AnalyzerTestHelper.RunAllRulesAsync(source);
        Assert.Equal(
            [17, 18, 19, 20, 21, 22, 23, 24, 25, 27, 30, 32, 33, 34],
            reported.Where(static d => d.Id == "CK0003").Select(static d => d.Location.GetLineSpan().StartLinePosition.Line).Order());
        Assert.Equal([53], reported.Where(static d => d.Id == "CK0008").Select(static d => d.Location.GetLineSpan().StartLinePosition.Line));
    }

    // --- A fallback that comes after the text ---

    [Fact]
    public async Task FallbackAfterTheTextIsBuilt_Reports()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class OrdersController : ControllerBase
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Late(DbConnection db, HttpClient client, string s, string h, string own)
                {
                    var sql = $"SELECT id FROM orders ORDER BY {s}";
                    if (!Allowed.Contains(s)) s = "id";
                    await db.QueryAsync(sql);
                    var url = $"https://{h}/";
                    if (!Allowed.Contains(h)) h = "api.example.com";
                    await client.GetStringAsync(url);
                    var host = Request.Host.Value;
                    var copy = host;
                    if (!Allowed.Contains(host)) host = "api.example.com";
                    own = $"https://{copy}/";
                }

                public IActionResult LateRedirect(string r)
                {
                    var t = r;
                    if (!Url.IsLocalUrl(r)) r = "/";
                    return Redirect(t);
                }

                public async Task Exit(DbConnection db, HttpClient client, string s, string h)
                {
                    var sql = $"SELECT id FROM orders ORDER BY {s}";
                    if (!Allowed.Contains(s)) return;
                    await db.QueryAsync(sql);
                    var url = $"https://{h}/";
                    if (!Allowed.Contains(h)) return;
                    await client.GetStringAsync(url);
                }

                public IActionResult ExitRedirect(string r)
                {
                    var t = r;
                    if (!Url.IsLocalUrl(r)) return NotFound();
                    return Redirect(t);
                }
            }
            """;

        var reported = await AnalyzerTestHelper.RunAllRulesAsync(source);
        Assert.Equal(
            [("CK0001", 13), ("CK0003", 16), ("CK0008", 27), ("CK0022", 20)],
            reported.Where(static d => d.Id is "CK0001" or "CK0003" or "CK0008" or "CK0022")
                .Select(static d => (d.Id, d.Location.GetLineSpan().StartLinePosition.Line)).Order());
    }

    [Fact]
    public async Task CheckedValueWithADefault_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class OrdersController : ControllerBase
            {
                private static readonly HashSet<string> Allowed = ["id", "price"];

                public async Task Sql(DbConnection db, string s, string other)
                {
                    if (!Allowed.Contains(s)) return;
                    s ??= "id";
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {s}");
                    s ??= other;
                    await db.QueryAsync($"SELECT id FROM orders ORDER BY {s}");
                }

                public IActionResult Constant(string r)
                {
                    if (!Url.IsLocalUrl(r)) return NotFound();
                    r ??= "/";
                    return Redirect(r);
                }

                public IActionResult Other(string r, string other)
                {
                    if (!Url.IsLocalUrl(r)) return NotFound();
                    r ??= other;
                    return Redirect(r);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(15, 15, 15, 67).WithArguments("QueryAsync"));
        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(29, 16, 29, 27).WithArguments("Redirect"));
    }

    [Fact]
    public async Task CK0031_ThrowThatIsCaught_Reports()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.EntityFrameworkCore;

            public class User { public int Id { get; set; } public bool Old { get; set; } }
            public class Shop : DbContext { public DbSet<User> Users => Set<User>(); }

            public class Purge
            {
                public async Task Swallowed(Shop db, bool ok)
                {
                    IQueryable<User> q = db.Users;
                    try { if (ok) q = q.Where(u => u.Old); else throw new InvalidOperationException(); } catch (Exception) { }
                    await q.ExecuteDeleteAsync();
                }

                public async Task Rethrown(Shop db, bool ok)
                {
                    IQueryable<User> q = db.Users;
                    try { if (ok) q = q.Where(u => u.Old); else throw new InvalidOperationException(); } catch (Exception) { throw; }
                    await q.ExecuteDeleteAsync();
                }

                public async Task Inside(Shop db, bool ok)
                {
                    IQueryable<User> q = db.Users;
                    try
                    {
                        if (ok) q = q.Where(u => u.Old); else throw new InvalidOperationException();
                        await q.ExecuteDeleteAsync();
                    }
                    catch (Exception) { }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(14, 15, 14, 37).WithArguments("ExecuteDeleteAsync"));
    }

    [Fact]
    public async Task CK0004_ParsedEnum_Clean()
    {
        const string source = """
            using System;
            using System.IO;
            using Microsoft.AspNetCore.Mvc;

            public enum Kind { A, B }

            [ApiController]
            public class ParsedReportHandler
            {
                public string Hole(string s) => File.ReadAllText($"/data/{(Kind)Enum.Parse(typeof(Kind), s)}.json");
                public string Added(string s) => File.ReadAllText("/data/" + (Kind)Enum.Parse(typeof(Kind), s));
                public string Raw(string s) => File.ReadAllText($"/data/{(object)s}.json");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(12, 36, 12, 79).WithArguments("File.ReadAllText"));
    }

    // --- A prefix that a later round of a loop changes ---

    [Fact]
    public async Task PrefixThatALoopRewrites_ReportsUnlessItIsConstant()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.Mvc;

            public class MirrorController : ControllerBase
            {
                public async Task Bad(HttpClient client, bool ok)
                {
                    var host = "api.example.com";
                    for (var i = 0; i < 2; i++)
                    {
                        try { await client.GetStringAsync($"https://{host}/items"); return; }
                        catch (Exception) { host = Request.Query["mirror"]; }
                    }
                    var added = "api.example.com";
                    while (ok)
                    {
                        await client.GetStringAsync("https://" + added + "/items");
                        added = Request.Query["mirror"];
                    }
                    var baseUrl = "https://api.example.com";
                    do
                    {
                        if (ok) await client.GetStringAsync($"{baseUrl}/items"); else baseUrl = Request.Query["mirror"];
                    }
                    while (ok);
                }

                public IActionResult BadRedirect(string[] names, string next)
                {
                    var b = "/app";
                    foreach (var name in names)
                    {
                        if (name == "go") return Redirect($"{b}/x");
                        b = next;
                    }
                    return NotFound();
                }

                public async Task Good(HttpClient client, bool ok, string raw)
                {
                    var host = "api.example.com";
                    for (var i = 0; i < 2; i++)
                    {
                        try { await client.GetStringAsync($"https://{host}/{raw}"); return; }
                        catch (Exception) { host = "b.test"; }
                    }
                    while (ok)
                    {
                        var own = "a.test";
                        await client.GetStringAsync($"https://{own}/items");
                        own = raw;
                    }
                }

                public IActionResult GoodRedirect(string[] names, string next)
                {
                    var b = "/app";
                    foreach (var name in names)
                    {
                        if (name == "go") return Redirect($"{b}/{next}");
                        b = "/other";
                    }
                    return NotFound();
                }
            }
            """;

        var reported = await AnalyzerTestHelper.RunAllRulesAsync(source);
        Assert.Equal(
            [("CK0003", 12), ("CK0003", 18), ("CK0003", 24), ("CK0008", 34)],
            reported.Where(static d => d.Id is "CK0003" or "CK0008")
                .Select(static d => (d.Id, d.Location.GetLineSpan().StartLinePosition.Line)).Order());
    }
}
