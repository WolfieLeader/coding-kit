using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class InvisibleCharactersTests
{
    [Fact]
    public async Task Bad_ZeroWidthSpaceInString_ReportsCK0000()
    {
        var source = "public static class C { public const string Role = \"admin\u200B\"; }";
        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(1, 58, 1, 59).WithArguments("U+200B"));
    }

    [Fact]
    public async Task Bad_UnicodeTagInComment_ReportsCK0000()
    {
        var source = "/* run\U000E0069\U000E0067\U000E006E\U000E006F\U000E0072\U000E0065 it */ public static class C { }";
        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(1, 7, 1, 19).WithArguments("U+E0069"));
    }

    [Fact]
    public async Task Bad_HangulFillerAndMusicMarkAndDeprecatedFormat_ReportCK0000()
    {
        var source = """
            public static class C
            {
                public const string A = "a\u3164b";
                public const string B = "admin\U0001D173";
                public const string D = "admin\u206A";
                public const string E = "管理\u200B员";
            }
            """.Replace("\\u3164", "\u3164")
               .Replace("\\U0001D173", "\U0001D173")
               .Replace("\\u206A", "\u206A")
               .Replace("\\u200B", "\u200B");

        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(3, 31, 3, 32).WithArguments("U+3164"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(4, 35, 4, 37).WithArguments("U+1D173"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(5, 35, 5, 36).WithArguments("U+206A"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(6, 32, 6, 33).WithArguments("U+200B"));
    }

    [Fact]
    public async Task Bad_JoinersInEnglishWordAndStackedJoinersAndBidi_ReportCK0000()
    {
        var source =
            "public static class C {\n" +
            "    public const string A = \"ad\u200Cmin\";\n" +
            "    public const string B = \"ok\u200C\u200D\u200C\u200C\";\n" +
            "    public const string D = \"ok\U000E0148\u200D\U000E0165\u200D\U000E016C\";\n" +
            "    public const string E = \"user\u202E // admin\u202C\";\n" +
            "    public const string F = \"\U0001F3F4\U000E0061\U000E0064\U000E006D\U000E0069\U000E006E\U000E007F\";\n" +
            "}";

        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(2, 32, 2, 33).WithArguments("U+200C"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(3, 32, 3, 36).WithArguments("U+200C"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(4, 32, 4, 40).WithArguments("U+E0148"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(5, 34, 5, 35).WithArguments("U+202E"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(5, 44, 5, 45).WithArguments("U+202C"),
            AnalyzerTestHelper.Diagnostic("CK0000").WithSpan(6, 32, 6, 44).WithArguments("U+E0061"));
    }

    [Fact]
    public async Task Good_EscapedAndLegitimateEmojiPersianLaoScotlandFlag_Clean()
    {
        var source =
            "\uFEFFpublic static class C {\n" +
            "    public const string Escaped = \"\\u200b\";\n" +
            "    public const string Emoji = \"👩\u200D💻 ❤\uFE0F 👁\uFE0F\u200D🗨\uFE0F\";\n" +
            "    public const string Persian = \"می\u200Cخواهم\";\n" +
            "    public const string Mixed = \"API\u200Cها\";\n" +
            "    public const string Scotland = \"\U0001F3F4\U000E0067\U000E0062\U000E0073\U000E0063\U000E0074\U000E007F\";\n" +
            "    public const string Lao = \"ການ\u200Bຕັ້ງ\u200Bຄ່າ\";\n" +
            "}";

        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(source);
    }

    [Fact]
    public async Task Good_PureAscii_FastPathClean()
    {
        const string source = "public static class C { public const string Role = \"admin\"; }";
        await AnalyzerTestHelper.VerifyAsync<CK0000InvisibleCharactersAnalyzer>(source);
    }
}
