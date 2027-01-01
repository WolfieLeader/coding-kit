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
}
