using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Microsoft.CodeAnalysis.Testing;
using Xunit;

namespace CodingKit.Analyzers.Tests;

/// <summary>Code that the rules answered differently from the other kits, on the cases that all kits share.</summary>
public sealed class MissedReportTests
{
    private static DiagnosticResult Error(string id, int at, params object[] arguments) =>
        AnalyzerTestHelper.Diagnostic(id).WithLocation(at).WithArguments(arguments);

    private static DiagnosticResult Warning(string id, int at, params object[] arguments) =>
        AnalyzerTestHelper.Warning(id).WithLocation(at).WithArguments(arguments);

    // --- CK0002 shell-text ---

    [Fact]
    public async Task CK0002_ScriptInAList_ReportsOnlyPastedText()
    {
        const string source = """
            using System.Diagnostics;
            public class Files
            {
                public void Count() => Process.Start("sh", new[] { "-c", "ls | wc -l" });
                public void CountList() => Process.Start("sh", ["-c", "ls | wc -l"]);
                public void List(string dir) => {|#0:Process.Start("sh", new[] { "-c", "ls " + dir })|};
                public void ListAll(string[] args) => {|#1:Process.Start("sh", args)|};
                public void ListSome(string dir) => {|#2:Process.Start("sh", ["-c", $"ls {dir}"])|};
                public void ListLater(string dir)
                {
                    var args = new[] { "-c", "ls" };
                    args[1] = "ls " + dir;
                    {|#3:Process.Start("sh", args)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0002ShellTextAnalyzer>(
            source,
            Error("CK0002", 0, "sh"),
            Error("CK0002", 1, "sh"),
            Error("CK0002", 2, "sh"),
            Error("CK0002", 3, "sh"));
    }

    // --- CK0004 file-path ---

    private const string FileHelpers = """
        namespace Serilog { public static class Log { public static void Information(string template, params object[] values) { } } }
        public record Wanted(string Name, string Folder) { public bool IsSafe() => !Name.Contains(".."); }
        public class Audit { public void Record(string name) { } }
        public class Metrics { public bool Count(HttpRequest request) => true; }
        public class Scan { public bool Queue(IFormFile file) => true; }
        public class Names
        {
            public bool IsValid(string name) => !name.Contains("..");
            public bool IsForbidden(string name) => name.Contains("..");
            public bool IsShort(int length) => length < 9;
            public bool IsWanted(Wanted wanted) => IsValid(wanted.Name);
            public System.Threading.Tasks.Task<bool> IsOwnedAsync(int user, string name) => System.Threading.Tasks.Task.FromResult(true);
        }

        """;

    // Each call gets the value of the visitor or something beside it, and none of them decides whether the file is opened.
    [Fact]
    public async Task CK0004_CallThatGuardsNothing_Reports()
    {
        const string source = """
            using IO = System.IO;
            """ + "\n" + FileHelpers + """
            public class FilesController(Audit audit, Names names, Metrics metrics, Scan scan) : ControllerBase
            {
                [HttpGet("/logged")]
                public string Logged(string name)
                {
                    Serilog.Log.Information("download {Name}", name);
                    return {|#0:IO.File.ReadAllText(IO.Path.Combine("/srv", name))|};
                }
                [HttpGet("/recorded")]
                public string RecordedLater(string name)
                {
                    var text = {|#1:IO.File.ReadAllText("/srv/" + name)|};
                    audit.Record(name);
                    return text;
                }
                [HttpGet("/ignored")]
                public string AnswerIgnored(string name)
                {
                    names.IsValid(name);
                    return {|#2:IO.File.ReadAllText("/srv/" + name)|};
                }
                [HttpGet("/root")]
                public string OnlyTheRoot(string name)
                {
                    var root = "/srv/" + System.Environment.MachineName;
                    if (!names.IsValid(root)) return "";
                    return {|#3:IO.File.ReadAllText(IO.Path.Combine(root, name))|};
                }
                [HttpGet("/counted")]
                public string WholeRequest()
                {
                    metrics.Count(Request);
                    if (!metrics.Count(Request)) return "";
                    return {|#4:IO.File.ReadAllText("/srv/" + Request.Query["name"])|};
                }
                [HttpPost("/queued")]
                public void WholeFile(IFormFile file)
                {
                    scan.Queue(file);
                    if (!scan.Queue(file)) return;
                    using var saved = {|#5:IO.File.Create(IO.Path.Combine("/srv", file.FileName))|};
                }
            }
            public static class FileEndpoints
            {
                public static void Map(WebApplication app, Audit audit, Names names)
                {
                    app.MapGet("/lambda", (string name) =>
                    {
                        audit.Record(name);
                        names.IsValid(name);
                        return {|#6:IO.File.ReadAllText("/srv/" + name)|};
                    });
                    app.MapGet("/method", Download);
                }

                private static string Download(string name)
                {
                    Serilog.Log.Information("download {Name}", name);
                    return {|#7:IO.File.ReadAllText("/srv/" + name)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            Error("CK0004", 0, "File.ReadAllText"),
            Error("CK0004", 1, "File.ReadAllText"),
            Error("CK0004", 2, "File.ReadAllText"),
            Error("CK0004", 3, "File.ReadAllText"),
            Error("CK0004", 4, "File.ReadAllText"),
            Error("CK0004", 5, "File.Create"),
            Error("CK0004", 6, "File.ReadAllText"),
            Error("CK0004", 7, "File.ReadAllText"));
    }

    // The answer leads to a branch, and some way to the file goes around it.
    [Fact]
    public async Task CK0004_CheckThatLeavesAWay_Reports()
    {
        const string source = """
            using IO = System.IO;
            """ + "\n" + FileHelpers + """
            public class FilesController(Names names) : ControllerBase
            {
                [HttpGet("/length")]
                public string OnlyTheLength(string name)
                {
                    if (!names.IsShort(name.Length)) return "";
                    return {|#0:IO.File.ReadAllText("/srv/" + name)|};
                }
                [HttpGet("/strict")]
                public string OnlyWhenStrict(string name, bool isStrict)
                {
                    if (isStrict && !names.IsValid(name)) return "";
                    return {|#1:IO.File.ReadAllText("/srv/" + name)|};
                }
                [HttpGet("/logged")]
                public string NothingLeaves(string name)
                {
                    if (!names.IsValid(name)) System.Console.WriteLine("odd name");
                    return {|#2:IO.File.ReadAllText("/srv/" + name)|};
                }
                [HttpGet("/two")]
                public string OneOfTwo(string folder, string name)
                {
                    if (!names.IsValid(name)) return "";
                    return {|#3:IO.File.ReadAllText(IO.Path.Combine("/srv", folder, name))|};
                }
                [HttpGet("/other")]
                public string OtherPartOfTheSame([FromQuery] Wanted wanted)
                {
                    if (!names.IsValid(wanted.Folder)) return "";
                    return {|#4:IO.File.ReadAllText("/srv/" + wanted.Name)|};
                }
                [HttpGet("/replaced")]
                public string ReplacedAfterwards(string name, string other)
                {
                    if (!names.IsValid(name)) return "";
                    name = other;
                    return {|#5:IO.File.ReadAllText("/srv/" + name)|};
                }
                [HttpGet("/late")]
                public string DefaultThatComesTooLate(string name)
                {
                    var path = IO.Path.Combine("/srv", name);
                    if (!names.IsValid(name)) name = "index.html";
                    return {|#6:IO.File.ReadAllText(path)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            Error("CK0004", 0, "File.ReadAllText"),
            Error("CK0004", 1, "File.ReadAllText"),
            Error("CK0004", 2, "File.ReadAllText"),
            Error("CK0004", 3, "File.ReadAllText"),
            Error("CK0004", 4, "File.ReadAllText"),
            Error("CK0004", 5, "File.ReadAllText"),
            Error("CK0004", 6, "File.ReadAllText"));
    }

    [Fact]
    public async Task CK0004_PathThatAFunctionOfTheProjectChecks_Clean()
    {
        const string source = """
            using IO = System.IO;
            using System.Threading.Tasks;
            """ + "\n" + FileHelpers + """
            public class FilesController(Names names) : ControllerBase
            {
                [HttpGet("/leaves")]
                public string Leaves(string name)
                {
                    var path = IO.Path.Combine("/srv", name.Trim());
                    if (string.IsNullOrEmpty(name) || !names.IsValid(name)) return "";
                    return IO.File.ReadAllText(path);
                }
                [HttpGet("/stored")]
                public string Stored(string name)
                {
                    var isValid = names.IsValid(name);
                    if (!isValid) throw new System.ArgumentException("name");
                    return IO.File.ReadAllText("/srv/" + name);
                }
                [HttpGet("/forbidden")]
                public string Forbidden(string name)
                {
                    if (names.IsForbidden(name)) return "";
                    return IO.File.ReadAllText("/srv/" + name);
                }
                [HttpGet("/owned")]
                public async Task<string> Owned(int user, string name)
                {
                    if (!await names.IsOwnedAsync(user, name)) return "";
                    return IO.File.ReadAllText("/srv/" + name);
                }
                [HttpGet("/configured")]
                public async Task<string> Configured(int user, string name)
                {
                    if (!await names.IsOwnedAsync(
                        user,
                        name).ConfigureAwait(false))
                    {
                        name = "index.html";
                    }

                    var path = "/srv";
                    path = IO.Path.Combine(path, name);
                    return IO.File.ReadAllText(path);
                }
                [HttpGet("/itself")]
                public string ChecksItself([FromQuery] Wanted wanted) => wanted.IsSafe() ? IO.File.ReadAllText("/srv/" + wanted.Name) : "";
                [HttpGet("/inside")]
                public string Inside(string folder, string name)
                {
                    var full = IO.Path.GetFullPath(IO.Path.Combine("/srv", folder, name));
                    if (names.IsValid(full))
                    {
                        return IO.File.ReadAllText(full);
                    }

                    return "";
                }
                [HttpGet("/wanted")]
                public string Whole([FromQuery] Wanted wanted) => names.IsWanted(wanted) ? IO.File.ReadAllText("/srv/" + wanted.Name) : "";

                [HttpPost("/upload")]
                public void Upload(IFormFile file)
                {
                    if (!names.IsValid(file.FileName)) return;
                    using var saved = IO.File.Create(IO.Path.Combine("/srv", file.FileName));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(source);
    }

    // A package knows nothing of the folder. Another project of the solution was written for it.
    [Fact]
    public async Task CK0004_CheckInAnotherAssembly_CleanOnlyInTheSolution()
    {
        const string source = """
            public class FilesController : ControllerBase
            {
                [HttpGet("/file")]
                public string Get(string name) => Checks.Names.IsValid(name) ? System.IO.File.ReadAllText("/srv/" + name) : "";
            }
            """;
        const string checks = "namespace Checks { public static class Names { public static bool IsValid(string name) => true; } }";
        var rule = new CK0004FilePathAnalyzer();

        Assert.Empty(await AnalyzerTestHelper.RunBesideAsync(rule, source, ("/src/Shop.Core/obj/Debug/net11.0/ref/Shop.Core.dll", checks)));
        Assert.Empty(await AnalyzerTestHelper.RunBesideAsync(rule, source, (@"C:\src\Shop.Core\bin\Debug\netstandard2.0\Shop.Core.dll", checks)));
        Assert.Equal(
            ["System.IO.File.ReadAllText(\"/srv/\" + name)"],
            await AnalyzerTestHelper.RunBesideAsync(rule, source, ("/root/.nuget/packages/checks/1.0.0/lib/net8.0/Checks.dll", checks)));
    }

    // --- CK0005 code-from-input ---

    [Fact]
    public async Task CK0005_NameJoinedWithPlus_IsCleanOnlyWhenEveryPartIsChecked()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Reflection;
            public class PluginEndpoints
            {
                private static readonly HashSet<string> Plugins = ["main", "search"];
                public IResult Load([FromQuery] string name)
                {
                    if (!Plugins.Contains(name)) return Results.StatusCode(404);
                    return Results.Ok(Assembly.LoadFrom("/srv/plugins/" + name + ".dll"));
                }
                public IResult LoadFrom([FromQuery] string name, [FromQuery] string folder)
                {
                    if (!Plugins.Contains(name)) return Results.StatusCode(404);
                    return Results.Ok({|#0:Assembly.LoadFrom("/srv/" + folder + "/" + name)|});
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0005CodeFromInputAnalyzer>(source, Error("CK0005", 0, "Assembly.LoadFrom"));
    }

    // --- CK0011 cipher-nonce ---

    [Fact]
    public async Task CK0011_Utf8TextAsNonce_Reports()
    {
        const string source = """
            using System.Security.Cryptography;
            public class Box
            {
                public void Seal(AesGcm aes, byte[] text, byte[] sealedText, byte[] tag)
                {
                    {|#0:aes.Encrypt("abcdefghijkl"u8, text, sealedText, tag)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0011CipherNonceAnalyzer>(source, Error("CK0011", 0, "AesGcm.Encrypt"));
    }

    // --- CK0013 safe-logs ---

    [Fact]
    public async Task CK0013_CodesHashesAndKeysAsPem_Report()
    {
        const string source = """
            public class Door(ILogger log)
            {
                public void Open(string otpCode, string twoFactorCode, string passwordHash, string signingKeyPem)
                {
                    {|#0:log.LogInformation("code {Text}", otpCode)|};
                    {|#1:log.LogInformation("code {Text}", twoFactorCode)|};
                    {|#2:log.LogInformation("hash {Text}", passwordHash)|};
                    {|#3:log.LogInformation("key {Text}", signingKeyPem)|};
                }
                public void Clean(string countryCode, string fileHash, string certificatePem, byte pin, Pin led)
                {
                    log.LogInformation("{Country} {File} {Certificate} {Led} {Text}", countryCode, fileHash, certificatePem, pin, led);
                }
            }
            public enum Pin { D1, D2 }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            source,
            Error("CK0013", 0, "LogInformation", "otpCode"),
            Error("CK0013", 1, "LogInformation", "twoFactorCode"),
            Error("CK0013", 2, "LogInformation", "passwordHash"),
            Error("CK0013", 3, "LogInformation", "signingKeyPem"));
    }

    [Fact]
    public async Task CK0013_CookiesAndSecretsUnderAKey_Report()
    {
        const string source = """
            using System.Collections.Generic;
            public class Door(ILogger log)
            {
                public void Open(HttpRequest r, Dictionary<string, string> fields, Dictionary<string, int> counts)
                {
                    {|#0:log.LogInformation("cookies {All}", r.Cookies)|};
                    {|#1:log.LogInformation("cookie {One}", r.Cookies["session"])|};
                    {|#2:log.LogInformation("field {One}", fields["token"])|};
                    log.LogInformation("{Theme} {Language} {Count}", r.Cookies["theme"], fields["language"], counts["token"]);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            source,
            Error("CK0013", 0, "LogInformation", "Request.Cookies"),
            Error("CK0013", 1, "LogInformation", "session"),
            Error("CK0013", 2, "LogInformation", "token"));
    }

    [Fact]
    public async Task CK0013_SecretUnderAnotherName_ReportsOnlyTheSecretItself()
    {
        const string source = """
            public class Door(ILogger log)
            {
                public void Open(string password, string name)
                {
                    var text = password;
                    {|#0:log.LogInformation("got {Text}", text)|};
                    var masked = password;
                    masked = masked.Substring(0, 1) + "***";
                    log.LogInformation("got {Text}", masked);
                    var length = password.Length;
                    var who = name;
                    log.LogInformation("{Length} {Who}", length, who);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(source, Error("CK0013", 0, "LogInformation", "password"));
    }

    [Fact]
    public async Task CK0013_ListOfAccounts_Reports()
    {
        const string source = """
            using System.Collections.Generic;
            public record Account(string Name, string Password);
            public record Order(string Id);
            public class Door(ILogger log)
            {
                public void Open(List<Account> accounts, Account[] array, Dictionary<string, Account> byName, List<Order> orders, Ages<Account> ages)
                {
                    {|#0:log.LogInformation("all {All}", accounts)|};
                    {|#1:log.LogInformation("all {All}", array)|};
                    {|#2:log.LogInformation("all {All}", byName)|};
                    log.LogInformation("all {All} {Count} {Ages}", orders, accounts.Count, ages);
                }
            }
            public class Ages<T> : List<int> { }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            source,
            Error("CK0013", 0, "LogInformation", "Account"),
            Error("CK0013", 1, "LogInformation", "Account"),
            Error("CK0013", 2, "LogInformation", "Account"));
    }

    // --- CK0015 secret-compare ---

    [Fact]
    public async Task CK0015_SpansCodesAndHashesOfCodes_Report()
    {
        const string source = """
            using System;
            public class Door
            {
                public bool Span(string apiKey, string given) => {|#0:apiKey.AsSpan().SequenceEqual(given)|};
                public bool Memory(string given, string apiKey) => {|#1:given.AsSpan().SequenceEqual(apiKey.AsSpan())|};
                public bool Code(string twoFactorCode, string given) => {|#2:twoFactorCode == given|};
                public bool OneTime(string oneTimeCode, string given) => {|#3:oneTimeCode == given|};
                public bool Pin(string pinHash, string given) => {|#4:pinHash == given|};
                public bool Otp(string otpHash, string given) => {|#5:otpHash == given|};
                public bool Prefix(string token, string apiKey) =>
                    token.AsSpan(0, 3).SequenceEqual("v2_") || token.AsSpan().Slice(0, 3).SequenceEqual("v2_") || apiKey.AsSpan(0, 8).SequenceEqual("sk_live_");
                public bool Shortcut(string accessKey, string pressed) => pressed == accessKey;
                public bool Clean(string fileHash, string accessKeyId, string countryCode, string given) =>
                    fileHash == given || accessKeyId == given || countryCode == given || given.AsSpan().SequenceEqual(fileHash);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(
            source,
            Error("CK0015", 0, "apiKey"),
            Error("CK0015", 1, "apiKey"),
            Error("CK0015", 2, "twoFactorCode"),
            Error("CK0015", 3, "oneTimeCode"),
            Error("CK0015", 4, "pinHash"),
            Error("CK0015", 5, "otpHash"));
    }

    // `Password = "Password"` can be the password itself, and a default one is the first that a stranger tries.
    [Fact]
    public async Task CK0015_PasswordThatSpellsItsOwnName_Reports()
    {
        const string source = """
            public static class Defaults
            {
                public const string Password = "Password";
                public const string Secret = "Secret";
                public const string ApiKey = "ApiKey";
                public const string Authorization = "Authorization";
                public const string Bearer = "Bearer";
                public const string Cookie = "Cookie";
            }
            public static class Checks
            {
                public static bool IsAdmin(string given) => {|#0:given == Defaults.Password|};
                public static bool IsSigned(string given) => {|#1:string.Equals(given, Defaults.Secret)|};
                public static bool IsAllowed(string given) => {|#2:Defaults.ApiKey == given|};
                public static bool IsHttp(string header) => header == Defaults.Authorization || header == Defaults.Bearer || header == Defaults.Cookie;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(
            source,
            Error("CK0015", 0, "Password"),
            Error("CK0015", 1, "Secret"),
            Error("CK0015", 2, "ApiKey"));
    }

    // --- CK0017 outbound-deadline ---

    [Fact]
    public async Task CK0017_LimitThatDoesNotHoldForTheRequest_Reports()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Net.Http.Json;
            using System.Threading;
            using System.Threading.Tasks;
            public class Stream
            {
                private readonly HttpClient _client = {|#0:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public IAsyncEnumerable<string?> Rows(string url) => _client.GetFromJsonAsAsyncEnumerable<string>(url);
                public async Task<string> Text(string url)
                {
                    using var limit = new CancellationTokenSource(5000);
                    return await _client.GetStringAsync(url, limit.Token);
                }
            }
            public class Lifted
            {
                private readonly HttpClient _client = {|#1:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Text(string url)
                {
                    using var limit = new CancellationTokenSource(5000);
                    limit.CancelAfter(Timeout.InfiniteTimeSpan);
                    return await _client.GetStringAsync(url, limit.Token);
                }
            }
            public class LiftedInABranch
            {
                private readonly HttpClient _client = {|#2:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Text(string url, bool isLong)
                {
                    using var limit = new CancellationTokenSource();
                    limit.CancelAfter(5000);
                    if (isLong)
                    {
                        limit.CancelAfter(Timeout.Infinite);
                    }

                    return await _client.GetStringAsync(url, limit.Token);
                }
            }
            public class OnlyAfterAnError
            {
                private readonly HttpClient _client = {|#3:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Text(string url, Func<Task> prepare)
                {
                    using var limit = new CancellationTokenSource();
                    try { await prepare(); }
                    catch (InvalidOperationException) { limit.CancelAfter(5000); }
                    return await _client.GetStringAsync(url, limit.Token);
                }
            }
            public class TooLate
            {
                private readonly HttpClient _client = {|#4:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Text(string url)
                {
                    using var limit = new CancellationTokenSource();
                    var text = await _client.GetStringAsync(url, limit.Token);
                    limit.CancelAfter(5000);
                    return text;
                }
            }
            public class Replaced
            {
                private readonly HttpClient _client = {|#5:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Text(string url)
                {
                    var limit = new CancellationTokenSource(5000);
                    limit = new CancellationTokenSource();
                    return await _client.GetStringAsync(url, limit.Token);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(
            source,
            Warning("CK0017", 0, "HttpClient"),
            Warning("CK0017", 1, "HttpClient"),
            Warning("CK0017", 2, "HttpClient"),
            Warning("CK0017", 3, "HttpClient"),
            Warning("CK0017", 4, "HttpClient"),
            Warning("CK0017", 5, "HttpClient"));
    }

    [Fact]
    public async Task CK0017_LimitThatHoldsForEachRequest_Clean()
    {
        const string source = """
            using System;
            using System.Collections.Generic;
            using System.Net.Http;
            using System.Net.Http.Json;
            using System.Threading;
            using System.Threading.Tasks;
            public class Stream
            {
                public async Task<int> Rows(string url, int tries)
                {
                    var client = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
                    var limit = new CancellationTokenSource();
                    limit.CancelAfter(Timeout.InfiniteTimeSpan);
                    limit.CancelAfter(TimeSpan.FromMinutes(1));
                    var count = 0;
                    await foreach (var row in client.GetFromJsonAsAsyncEnumerable<string>(url, limit.Token))
                    {
                        count++;
                    }

                    while (count < tries)
                    {
                        limit = new CancellationTokenSource(5000);
                        count += (await client.GetStringAsync(url, limit.Token)).Length;
                    }

                    client.CancelPendingRequests();
                    client.Dispose();
                    return count;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(source);
    }

    // --- CK0019 secret-answer ---

    [Fact]
    public async Task CK0019_SecretWrittenToTheResponse_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            public class Keys
            {
                public async Task Write(HttpResponse response, string apiKey, string name)
                {
                    await {|#0:response.WriteAsync(apiKey)|};
                    await response.WriteAsync(name);
                }
                public async Task Words(HttpResponse response, string[] model)
                {
                    foreach (var token in model)
                    {
                        await response.WriteAsync(token);
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(source, Error("CK0019", 0, "apiKey"));
    }

    // `token` is also the word for a piece of a text. An API key is never one.
    [Fact]
    public async Task CK0019_EachSecretOfAList_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            public class Keys
            {
                public async Task Write(HttpResponse response, string[] apiKeys, string[] all)
                {
                    foreach (var apiKey in apiKeys) await {|#0:response.WriteAsync(apiKey)|};
                    foreach (var accessToken in all) await {|#1:response.WriteAsync(accessToken)|};
                    foreach (var token in all) await response.WriteAsync(token);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(
            source,
            Error("CK0019", 0, "apiKey"),
            Error("CK0019", 1, "accessToken"));
    }

    // --- CK0025 plain-http ---

    // No public server ever has one of these names: https://www.rfc-editor.org/rfc/rfc6761#section-6
    [Fact]
    public async Task CK0025_ReservedName_CleanOnlyAsTheLastPartOfTheHost()
    {
        const string source = """
            using System;
            public class Hosts
            {
                public Uri[] Clean { get; } = [new("http://shop.test/a"), new("http://SHOP.EXAMPLE/a"), new("ws://shop.invalid/a")];
                public Uri[] Bad { get; } =
                [
                    new({|#0:"http://shop.test.net/a"|}), new({|#1:"http://example.com/a"|}), new({|#2:"http://shop.net/a.test"|}), new({|#3:"http://shoptest/a"|}),
                ];
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(
            source,
            Warning("CK0025", 0, "http://shop.test.net/a"),
            Warning("CK0025", 1, "http://example.com/a"),
            Warning("CK0025", 2, "http://shop.net/a.test"),
            Warning("CK0025", 3, "http://shoptest/a"));
    }

    // --- CK0027 telemetry-keys ---

    [Fact]
    public async Task CK0027_TagList_ReportsOnlyOnAMetric()
    {
        const string source = """
            using System.Diagnostics;
            using System.Diagnostics.Metrics;
            public class Orders(Counter<int> orders, ActivitySource source)
            {
                public void Count(string id)
                {
                    orders.Add(1, new TagList { {|#0:{ "user_id", id }|}, { "region", "eu" } });
                    var tags = new TagList();
                    {|#1:tags.Add("order_id", id)|};
                    tags.Add("status", "paid");
                    orders.Add(1, tags);
                }
                public void Trace(string id)
                {
                    var tags = new TagList { { "user_id", id } };
                    using var span = source.StartActivity("order", ActivityKind.Internal, default(ActivityContext), tags);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0027TelemetryKeysAnalyzer>(
            source,
            Warning("CK0027", 0, "user_id", "high-cardinality IDs and personal data explode metric time series"),
            Warning("CK0027", 1, "order_id", "high-cardinality IDs and personal data explode metric time series"));
    }

    // --- CK0028 failable-tests ---

    [Fact]
    public async Task CK0028_LastCallThatChecksNothing_Reports()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            namespace Moq
            {
                public class Mock<T> where T : class { public T Object => null!; }
            }
            public interface IRepo { }
            public class Cache(IRepo? repo = null) : IDisposable
            {
                public string Get(string key) => key;
                public Task<string> GetAsync(string key) => Task.FromResult(key);
                public bool TryGet(string key, out string value) { value = key; return repo is null; }
                public void Dispose() { }
            }
            public abstract class DatabaseTest
            {
                protected Task ResetAsync() => Task.CompletedTask;
            }
            public class CacheTests : DatabaseTest
            {
                private readonly Moq.Mock<IRepo> _repo = new();

                [Fact]
                public void {|#0:AsksNoSubstitute|}()
                {
                    var repo = new Moq.Mock<IRepo>();
                    new Cache(repo.Object).Dispose();
                }

                [Fact]
                public void {|#1:AsksNoSubstituteInAField|}() => new Cache(_repo.Object).Dispose();

                [Fact]
                public async Task {|#2:CleansUp|}()
                {
                    new Cache().Dispose();
                    await ResetAsync();
                }

                [Fact]
                public void {|#3:KeepsTheAnswer|}()
                {
                    var c = new Cache();
                    var got = c.Get("a");
                    c.Dispose();
                }

                [Fact]
                public async Task {|#4:KeepsTheAwaitedAnswer|}()
                {
                    var c = new Cache();
                    string got;
                    got = await c.GetAsync("a");
                    c.Dispose();
                }

                [Fact]
                public void {|#5:KeepsTheOutValue|}()
                {
                    var c = new Cache();
                    c.TryGet("a", out var got);
                    c.Dispose();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "AsksNoSubstitute", "contains no assertion"),
            Warning("CK0028", 1, "AsksNoSubstituteInAField", "contains no assertion"),
            Warning("CK0028", 2, "CleansUp", "contains no assertion"),
            Warning("CK0028", 3, "KeepsTheAnswer", "contains no assertion"),
            Warning("CK0028", 4, "KeepsTheAwaitedAnswer", "contains no assertion"),
            Warning("CK0028", 5, "KeepsTheOutValue", "contains no assertion"));
    }

    // The code under test reads the value, or the test holds it only until its end.
    [Fact]
    public async Task CK0028_AnswerThatTheLastCallNeeds_Clean()
    {
        const string source = """
            using System;
            public class Cache : IDisposable
            {
                public string Get(string key) => key;
                public IDisposable Open() => this;
                public void Put(string value) { }
                public void Dispose() { }
            }
            public class CacheTests
            {
                [Fact]
                public void PutsItBack()
                {
                    var c = new Cache();
                    var got = c.Get("a");
                    c.Put(got);
                }

                [Fact]
                public void DisposesWhileOpen()
                {
                    var c = new Cache();
                    using var open = c.Open();
                    _ = c.Get("a");
                    c.Dispose();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    // Production code mostly stands in a project of its own. What a package or another test project does, is no check.
    [Theory]
    [InlineData("/src/Shop/obj/Debug/net11.0/ref/Shop.dll", true)]
    [InlineData("/src/artifacts/bin/Shop/debug/Shop.dll", true)]
    [InlineData("/src/Shop.Tests.Common/obj/Debug/net11.0/ref/Shop.Tests.Common.dll", false)]
    [InlineData("/src/Shop.IntegrationTests/obj/Debug/net11.0/ref/Shop.IntegrationTests.dll", false)]
    [InlineData("/root/.nuget/packages/selenium.webdriver/4.40.0/lib/net8.0/WebDriver.dll", false)]
    [InlineData("/root/.nuget/packages/serilog/4.3.0/lib/net9.0/Serilog.dll", false)]
    public async Task CK0028_LastCallIntoAnotherAssembly_CleanOnlyInProductionCode(string path, bool isClean)
    {
        const string source = """
            public class BrowserTests
            {
                [Fact]
                public void Quits()
                {
                    var driver = new OpenQA.Driver();
                    driver.Quit();
                }
            }
            """;
        const string library = "namespace OpenQA { public class Driver { public void Quit() { } } }";

        Assert.Equal(isClean ? [] : ["Quits"], await AnalyzerTestHelper.RunBesideAsync(new CK0028FailableTestsAnalyzer(), source, (path, library)));
    }

    // --- CK0029 test-clock ---

    // A source with a limit ends by the clock, as `watch.Elapsed < limit` does. One without is ended by other code.
    [Fact]
    public async Task CK0029_LoopThatASourceWithALimitEnds_Reports()
    {
        const string source = """
            using System;
            using System.Threading;
            using System.Threading.Tasks;
            public class JobTests
            {
                private static bool s_isReady;
                private static CancellationTokenSource? s_shared;
                private static void Work() => s_shared?.Cancel();

                [Fact]
                public async Task Waits()
                {
                    using var cts = new CancellationTokenSource(2000);
                    while (!cts.IsCancellationRequested) await {|#0:Task.Delay(50)|};
                    while (!cts.Token.IsCancellationRequested) { Work(); await {|#1:Task.Delay(50)|}; }

                    var token = cts.Token;
                    while (!token.IsCancellationRequested) await {|#2:Task.Delay(50)|};

                    using var later = new CancellationTokenSource();
                    later.CancelAfter(TimeSpan.FromSeconds(2));
                    while (later.IsCancellationRequested == false) await {|#3:Task.Delay(50)|};
                }

                [Fact]
                public async Task WaitsForOtherCode()
                {
                    using var limit = new CancellationTokenSource(30_000);
                    while (!limit.IsCancellationRequested && !s_isReady) await Task.Delay(50);

                    using var done = new CancellationTokenSource();
                    var work = Task.Run(() => done.Cancel());
                    while (!done.IsCancellationRequested) await Task.Delay(50);

                    using var either = new CancellationTokenSource(30_000);
                    var other = Task.Run(either.Cancel);
                    while (!either.IsCancellationRequested) await Task.Delay(50);

                    using var shared = new CancellationTokenSource(30_000);
                    s_shared = shared;
                    while (!shared.IsCancellationRequested) await Task.Delay(50);
                    Assert.True(s_isReady);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(
            source,
            Warning("CK0029", 0, "Task.Delay"),
            Warning("CK0029", 1, "Task.Delay"),
            Warning("CK0029", 2, "Task.Delay"),
            Warning("CK0029", 3, "Task.Delay"));
    }
}
