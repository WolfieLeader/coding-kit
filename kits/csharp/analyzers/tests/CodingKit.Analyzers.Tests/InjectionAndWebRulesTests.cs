using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class InjectionAndWebRulesTests
{
    // --- CK0001 sql-text ---

    [Fact]
    public async Task CK0001_Bad_InterpolatedDapper_ReportsAndSkipsCommandTextOwnedByCA2100()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                public void Remove(DbConnection db, string name)
                {
                    db.Execute($"DELETE FROM users WHERE name = '{name}'");
                }
                public void Cmd(DbCommand cmd, string order)
                {
                    // Owned by CA2100, not duplicated by CK0001.
                    cmd.CommandText = "SELECT id FROM users ORDER BY " + order;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0001").WithSpan(6, 9, 6, 63).WithArguments("Execute"));
    }

    [Fact]
    public async Task CK0001_Good_ParameterizedAndAllowlistedAndLiteralConcat_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using Microsoft.Extensions.Primitives;
            public class Repo
            {
                private static readonly HashSet<string> Columns = ["id", "name"];
                public void Remove(DbConnection db, string name)
                {
                    db.Execute("DELETE FROM users WHERE name = @name", new { name });
                }
                public void Sorted(DbConnection db, string column)
                {
                    if (!Columns.Contains(column)) return;
                    db.Query<int>($"SELECT id FROM users ORDER BY {column}");
                }
                public void Active(DbConnection db, bool byName)
                {
                    var sql = byName ? "SELECT id FROM users ORDER BY name" : "SELECT id FROM users ORDER BY id";
                    db.Query<int>(sql);
                    db.Query<int>("SELECT id FROM users " + "WHERE active = true");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    // --- CK0002 shell-text ---

    [Fact]
    public async Task CK0002_Bad_ShellWithDynamicArgsAndArgumentList_Reports()
    {
        const string source = """
            using System.Diagnostics;
            public class Runner
            {
                public void Run1(string dir)
                {
                    Process.Start("sh", $"-c \"ls {dir}\"");
                }
                public void Run2(string dir)
                {
                    var psi = new ProcessStartInfo("bash") { UseShellExecute = false };
                    psi.ArgumentList.Add("-lc");
                    psi.ArgumentList.Add($"ls {dir}");
                }
                public void Run3(string dir)
                {
                    var psi = new ProcessStartInfo { FileName = "cmd.exe", Arguments = "/c dir " + dir, UseShellExecute = false };
                    _ = psi;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0002ShellTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0002").WithSpan(6, 9, 6, 48).WithArguments("sh"),
            AnalyzerTestHelper.Diagnostic("CK0002").WithSpan(12, 9, 12, 42).WithArguments("bash"),
            AnalyzerTestHelper.Diagnostic("CK0002").WithSpan(16, 19, 16, 118).WithArguments("cmd.exe"));
    }

    [Fact]
    public async Task CK0002_Good_DirectExecutableAndStaticShellScript_Clean()
    {
        const string source = """
            using System.Diagnostics;
            public class Runner
            {
                public void SafeDirect(string dir)
                {
                    var psi = new ProcessStartInfo("ls") { UseShellExecute = false };
                    psi.ArgumentList.Add("--");
                    psi.ArgumentList.Add(dir);
                }
                public void StaticScript()
                {
                    Process.Start("sh", "-c \"ls | wc -l\"");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0002ShellTextAnalyzer>(source);
    }

    // --- CK0003 outbound-url ---

    [Fact]
    public async Task CK0003_Bad_RequestInputUrlToHttpClient_Reports()
    {
        const string source = """
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class ProxyEndpoints
            {
                public async Task<IResult> Proxy([FromQuery] string url, HttpClient client)
                {
                    var res = await client.GetAsync(url);
                    return Results.Ok(res.StatusCode);
                }
                public void BuildMsg(HttpRequest req)
                {
                    var target = req.Query["url"];
                    var msg = new HttpRequestMessage(HttpMethod.Get, target);
                    _ = msg;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(8, 25, 8, 45).WithArguments("GetAsync"),
            AnalyzerTestHelper.Diagnostic("CK0003").WithSpan(14, 19, 14, 65).WithArguments("HttpRequestMessage"));
    }

    [Fact]
    public async Task CK0003_Good_FixedOriginAndConfigUrlAndAllowlisted_Clean()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public record AppConfig(string Url);
            public class ProxyEndpoints
            {
                private static readonly HashSet<string> Allowed = ["https://api.example.com/v1"];
                public async Task<IResult> Rate([FromQuery] string baseCurrency, HttpClient client)
                {
                    var res = await client.GetAsync($"https://rates.example.com/v1/latest?base={baseCurrency}");
                    var u = new Uri($"https://rates.example.com/v1/{baseCurrency}");
                    _ = await client.GetAsync(u);
                    return Results.Ok(res.StatusCode);
                }
                public async Task Health(AppConfig config, HttpClient client)
                {
                    _ = await client.GetAsync(config.Url);
                }
                public async Task<IResult> Allowlisted([FromQuery] string url, HttpClient client)
                {
                    if (!Allowed.Contains(url)) return Results.BadRequest();
                    var res = await client.GetAsync(url);
                    return Results.Ok(res.StatusCode);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(source);
    }

    // --- CK0004 file-path ---

    [Fact]
    public async Task CK0004_Bad_RequestPathWithoutContainmentOrMissingTrailingSlash_Reports()
    {
        const string source = """
            using System;
            using System.IO;
            using Microsoft.Extensions.Primitives;
            public class FileEndpoints
            {
                public IResult ReadDirect([FromRoute] string name)
                {
                    return Results.Text(File.ReadAllText(Path.Combine("/srv/files", name)));
                }
                public IResult ReadNaivePrefix([FromQuery] string name)
                {
                    var path = Path.GetFullPath(Path.Combine("/srv/files", name));
                    if (!path.StartsWith("/srv/files", StringComparison.Ordinal)) return Results.StatusCode(404);
                    return Results.Text(File.ReadAllText(path));
                }
                public void OpenStream(HttpRequest req)
                {
                    using var s = new FileStream(Path.Combine("/srv/files", req.Query["f"]), FileMode.Open);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(8, 29, 8, 79).WithArguments("File.ReadAllText"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(14, 29, 14, 51).WithArguments("File.ReadAllText"),
            AnalyzerTestHelper.Diagnostic("CK0004").WithSpan(18, 23, 18, 96).WithArguments("FileStream"));
    }

    [Fact]
    public async Task CK0004_Good_GetFileNameAndTrailingSeparatorAndConfig_Clean()
    {
        const string source = """
            using System;
            using System.IO;
            using Microsoft.Extensions.Primitives;
            public record FileConfig(string Path);
            public class FileEndpoints
            {
                public IResult SafeFileName([FromRoute] string name)
                {
                    var safe = Path.GetFileName(name);
                    return Results.Text(File.ReadAllText(Path.Combine("/srv/files", safe)));
                }
                public IResult SafeCanonical([FromQuery] string name)
                {
                    var root = "/srv/files";
                    var path = Path.GetFullPath(Path.Combine(root, name));
                    if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.Ordinal)) return Results.StatusCode(404);
                    return Results.Text(File.ReadAllText(path));
                }
                public string LoadConfig(FileConfig config) => File.ReadAllText(config.Path);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(source);
    }

    // --- CK0005 code-from-input ---

    [Fact]
    public async Task CK0005_Bad_RequestInputToRoslynScriptAssemblyAndTemplate_Reports()
    {
        const string source = """
            using System;
            using System.Reflection;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class PluginEndpoints
            {
                public async Task<IResult> Eval([FromQuery] string code)
                {
                    var val = await CSharpScript.EvaluateAsync(code);
                    return Results.Ok(val);
                }
                public IResult LoadPlugin([FromQuery] string name)
                {
                    var asm = Assembly.LoadFrom($"/srv/plugins/{name}.dll");
                    var t = Type.GetType(name);
                    var p = new FluidParser();
                    _ = p.TryParse(name);
                    return Results.Ok(new { asm, t });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0005CodeFromInputAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0005").WithSpan(9, 25, 9, 57).WithArguments("CSharpScript.EvaluateAsync"),
            AnalyzerTestHelper.Diagnostic("CK0005").WithSpan(14, 19, 14, 64).WithArguments("Assembly.LoadFrom"),
            AnalyzerTestHelper.Diagnostic("CK0005").WithSpan(15, 17, 15, 35).WithArguments("Type.GetType"),
            AnalyzerTestHelper.Diagnostic("CK0005").WithSpan(17, 13, 17, 29).WithArguments("FluidParser.TryParse"));
    }

    [Fact]
    public async Task CK0005_Good_StaticOrAllowlistedPlugin_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Reflection;
            using Microsoft.Extensions.Primitives;
            public class PluginEndpoints
            {
                private static readonly HashSet<string> Plugins = ["main", "search"];
                public IResult LoadStatic() => Results.Ok(Assembly.LoadFrom("/srv/plugins/main.dll"));
                public IResult LoadAllowlisted([FromQuery] string name)
                {
                    if (!Plugins.Contains(name)) return Results.StatusCode(404);
                    return Results.Ok(Assembly.LoadFrom($"/srv/plugins/{name}.dll"));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0005CodeFromInputAnalyzer>(source);
    }

    // --- CK0006 error-text ---

    [Fact]
    public async Task CK0006_Bad_ExceptionMessageOrToStringIn500Response_Reports()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class ApiEndpoints
            {
                public IResult Count()
                {
                    try { throw new InvalidOperationException("db host"); }
                    catch (Exception ex)
                    {
                        return Results.Problem(ex.Message, statusCode: 500);
                    }
                }
                public IResult Wrapped()
                {
                    try { throw new InvalidOperationException("db"); }
                    catch (Exception ex)
                    {
                        var msg = $"failed: {ex.ToString()}";
                        return Results.Text(msg);
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0006ErrorTextAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0006").WithSpan(10, 20, 10, 64).WithArguments("Message"),
            AnalyzerTestHelper.Diagnostic("CK0006").WithSpan(19, 20, 19, 37).WithArguments("Exception.ToString()"));
    }

    [Fact]
    public async Task CK0006_Good_Generic500And400ValidationError_Clean()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class ApiEndpoints
            {
                public IResult Safe(ILogger logger)
                {
                    try { throw new InvalidOperationException("db"); }
                    catch (Exception ex)
                    {
                        logger.LogError(ex, "count failed");
                        return Results.Problem("internal error", statusCode: 500);
                    }
                }
                public IResult BadInput(string id)
                {
                    try { _ = int.Parse(id); return Results.Ok(); }
                    catch (FormatException ex)
                    {
                        return Results.BadRequest(ex.Message);
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0006ErrorTextAnalyzer>(source);
    }

    // --- CK0007 server-html ---

    [Fact]
    public async Task CK0007_Bad_UnescapedHtmlContentAndHtmlStringAndWriteAsync_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class PageEndpoints
            {
                public IResult Hello(string name) => Results.Content($"<p>{name}</p>", "text/html");
                public IHtmlContent RawHtml(string name, IHtmlHelper html) => html.Raw($"<b>{name}</b>");
                public MarkupString RawMarkup(string name) => new MarkupString($"<i>{name}</i>");
                public async Task WriteHtml(HttpResponse res, string name)
                {
                    res.ContentType = "text/html; charset=utf-8";
                    await res.WriteAsync("<p>" + name + "</p>");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0007ServerHtmlAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0007").WithSpan(5, 42, 5, 88).WithArguments("Content"),
            AnalyzerTestHelper.Diagnostic("CK0007").WithSpan(6, 67, 6, 93).WithArguments("Html.Raw"),
            AnalyzerTestHelper.Diagnostic("CK0007").WithSpan(7, 51, 7, 85).WithArguments("MarkupString"),
            AnalyzerTestHelper.Diagnostic("CK0007").WithSpan(11, 15, 11, 52).WithArguments("WriteAsync"));
    }

    [Fact]
    public async Task CK0007_Good_EncodedHtmlAndPlainText_Clean()
    {
        const string source = """
            using System.Net;
            using Microsoft.Extensions.Primitives;
            public class PageEndpoints
            {
                public IResult SafeHtml(string name) =>
                    Results.Content($"<p>{WebUtility.HtmlEncode(name)}</p>", "text/html");
                public IResult PlainText(string name) =>
                    Results.Content($"Hello {name}", "text/plain");
                public HtmlString StaticHtml() => new HtmlString("<p>Hello</p>");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0007ServerHtmlAnalyzer>(source);
    }

    // --- CK0008 redirect-target ---

    [Fact]
    public async Task CK0008_Bad_UnvalidatedRedirectAndNaiveSlashCheck_Reports()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class BackEndpoints
            {
                public IResult Open([FromQuery] string next) => Results.Redirect(next);
                public IResult Naive([FromQuery] string next)
                {
                    if (!next.StartsWith("/", StringComparison.Ordinal) || next.StartsWith("//", StringComparison.Ordinal))
                        return Results.Redirect("/");
                    return Results.Redirect(next);
                }
                public void HeaderRedirect(HttpContext ctx)
                {
                    ctx.Response.Headers.Location = ctx.Request.Query["next"];
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(5, 53, 5, 75).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(10, 16, 10, 38).WithArguments("Redirect"),
            AnalyzerTestHelper.Diagnostic("CK0008").WithSpan(14, 9, 14, 66).WithArguments("Headers.Location"));
    }

    [Fact]
    public async Task CK0008_Good_StaticLocalRedirectAllowlistAndUriHostCheck_Clean()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using Microsoft.Extensions.Primitives;
            public class BackEndpoints
            {
                private static readonly Dictionary<string, string> Pages = new() { ["orders"] = "/orders" };
                public IResult Static() => Results.Redirect("/account");
                public IResult Local([FromQuery] string next) => Results.LocalRedirect(next);
                public IResult MapLookup([FromQuery] string next) =>
                    Results.Redirect(Pages.GetValueOrDefault(next) ?? "/");
                public IResult IsLocal([FromQuery] string next, IUrlHelper url) =>
                    url.IsLocalUrl(next) ? Results.Redirect(next) : Results.Redirect("/");
                public IResult CheckedOrigin([FromQuery] string next)
                {
                    var uri = new Uri(new Uri("https://app.example.com/"), next);
                    if (uri.Host != "app.example.com") return Results.Redirect("/");
                    return Results.Redirect(uri.AbsoluteUri);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0008RedirectTargetAnalyzer>(source);
    }
}
