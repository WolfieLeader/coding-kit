using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class CryptoAuthLoggingRulesTests
{
    // --- CK0009 session-cookie ---

    [Fact]
    public async Task CK0009_Bad_MissingFlagsOrSameSiteNone_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class AuthEndpoints
            {
                public void LoginNoOpts(HttpResponse res, string token)
                {
                    res.Cookies.Append("session", token);
                }
                public void LoginWeak(HttpResponse res, string token)
                {
                    res.Cookies.Append("session_id", token, new CookieOptions { HttpOnly = false, Secure = true, SameSite = SameSiteMode.None });
                }
                public void LoginMissingHttpOnly(HttpResponse res, string token)
                {
                    var opts = new CookieOptions { Secure = true, SameSite = SameSiteMode.Lax };
                    res.Cookies.Append("auth_token", token, opts);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0009SessionCookieAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0009").WithSpan(6, 9, 6, 45).WithArguments("session"),
            AnalyzerTestHelper.Diagnostic("CK0009").WithSpan(10, 9, 10, 133).WithArguments("session_id"),
            AnalyzerTestHelper.Diagnostic("CK0009").WithSpan(15, 9, 15, 54).WithArguments("auth_token"));
    }

    [Fact]
    public async Task CK0009_Good_AllThreeFlagsAndLogoutDeletionAndNonSession_Clean()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class AuthEndpoints
            {
                public void LoginSafe(HttpResponse res, string token)
                {
                    var opts = new CookieOptions { HttpOnly = true, Secure = true };
                    opts.SameSite = SameSiteMode.Lax;
                    res.Cookies.Append("session", token, opts);
                }
                public void Logout(HttpResponse res)
                {
                    res.Cookies.Append("session", "", new CookieOptions { MaxAge = TimeSpan.Zero });
                    res.Cookies.Append("session", "", new CookieOptions { Expires = DateTimeOffset.UnixEpoch });
                    res.Cookies.Delete("session");
                }
                public void ThemeCookie(HttpResponse res) => res.Cookies.Append("theme", "dark");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0009SessionCookieAnalyzer>(source);
    }

    // --- CK0010 check-answer ---

    [Fact]
    public async Task CK0010_Bad_DiscardedFixedTimeEqualsAndVerify_Reports()
    {
        const string source = """
            using System;
            using System.Security.Cryptography;
            public class Hooks
            {
                private bool VerifySignature(byte[] a, byte[] b) => a.Length == b.Length;
                public void Handle(byte[] sent, byte[] wanted)
                {
                    CryptographicOperations.FixedTimeEquals(sent, wanted);
                    _ = VerifySignature(sent, wanted);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0010CheckAnswerAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0010").WithSpan(8, 9, 8, 62).WithArguments("FixedTimeEquals"),
            AnalyzerTestHelper.Diagnostic("CK0010").WithSpan(9, 13, 9, 42).WithArguments("VerifySignature"));
    }

    [Fact]
    public async Task CK0010_Good_BranchedAndReturned_Clean()
    {
        const string source = """
            using System.Security.Cryptography;
            public class Hooks
            {
                public bool IsOurs(byte[] sent, byte[] wanted) =>
                    CryptographicOperations.FixedTimeEquals(sent, wanted);
                public void Handle(byte[] sent, byte[] wanted)
                {
                    if (!CryptographicOperations.FixedTimeEquals(sent, wanted)) return;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0010CheckAnswerAnalyzer>(source);
    }

    // --- CK0011 cipher-nonce ---

    [Fact]
    public async Task CK0011_Bad_ZeroOrStaticOrStackAllocUnfilledNonce_Reports()
    {
        const string source = """
            using System;
            using System.Security.Cryptography;
            public class Sealer
            {
                private static readonly byte[] FixedNonce = new byte[12];
                public void Seal(AesGcm gcm, byte[] plain, byte[] cipher, byte[] tag)
                {
                    gcm.Encrypt(new byte[12], plain, cipher, tag);
                    gcm.Encrypt(FixedNonce, plain, cipher, tag);
                    var zero = new byte[12];
                    gcm.Encrypt(zero, plain, cipher, tag);
                    Span<byte> stackNonce = stackalloc byte[12];
                    gcm.Encrypt(stackNonce, plain, cipher, tag);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0011CipherNonceAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0011").WithSpan(8, 9, 8, 54).WithArguments("AesGcm.Encrypt"),
            AnalyzerTestHelper.Diagnostic("CK0011").WithSpan(9, 9, 9, 52).WithArguments("AesGcm.Encrypt"),
            AnalyzerTestHelper.Diagnostic("CK0011").WithSpan(11, 9, 11, 46).WithArguments("AesGcm.Encrypt"),
            AnalyzerTestHelper.Diagnostic("CK0011").WithSpan(13, 9, 13, 52).WithArguments("AesGcm.Encrypt"));
    }

    [Fact]
    public async Task CK0011_Good_RandomNumberGeneratorNonceAndDecrypt_Clean()
    {
        const string source = """
            using System;
            using System.Security.Cryptography;
            public class Sealer
            {
                public void SealAndOpen(AesGcm gcm, byte[] plain, byte[] cipher, byte[] tag, byte[] sealedBytes)
                {
                    var nonce = RandomNumberGenerator.GetBytes(12);
                    gcm.Encrypt(nonce, plain, cipher, tag);

                    Span<byte> nonce2 = stackalloc byte[12];
                    RandomNumberGenerator.Fill(nonce2);
                    gcm.Encrypt(nonce2, plain, cipher, tag);

                    gcm.Decrypt(sealedBytes.AsSpan(0, 12), cipher, tag, plain);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0011CipherNonceAnalyzer>(source);
    }

    // --- CK0012 password-hash ---

    [Fact]
    public async Task CK0012_Bad_Sha256OnPasswordAndOtp_Reports()
    {
        const string source = """
            using System.Security.Cryptography;
            using System.Text;
            public class Accounts
            {
                public byte[] HashPassword(string password) =>
                    SHA256.HashData(Encoding.UTF8.GetBytes(password));
                public byte[] HashOtp(string otpCode)
                {
                    var bytes = Encoding.UTF8.GetBytes(otpCode);
                    return SHA512.HashData(bytes);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0012PasswordHashAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0012").WithSpan(6, 9, 6, 58).WithArguments("SHA256.HashData", "password"),
            AnalyzerTestHelper.Diagnostic("CK0012").WithSpan(10, 16, 10, 38).WithArguments("SHA512.HashData", "otpCode"));
    }

    [Fact]
    public async Task CK0012_Good_Pbkdf2AndHighEntropyTokenHash_Clean()
    {
        const string source = """
            using System.Security.Cryptography;
            using System.Text;
            public class Accounts
            {
                public byte[] HashPassword(string password, byte[] salt) =>
                    Rfc2898DeriveBytes.Pbkdf2(password, salt, 600_000, HashAlgorithmName.SHA256, 32);
                public byte[] HashApiToken(string token) =>
                    SHA256.HashData(Encoding.UTF8.GetBytes(token));
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0012PasswordHashAnalyzer>(source);
    }

    // --- CK0013 safe-logs ---

    [Fact]
    public async Task CK0013_Bad_SecretsHeadersUrlEnvAndUnredactedAccount_Reports()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public record Account(string Name, string Password);
            public class LogExamples
            {
                public void Bad(ILogger logger, HttpRequest req, string password, string val, Account account)
                {
                    logger.LogInformation("req {Headers}", req.Headers);
                    logger.LogInformation("login {Password}", password);
                    logger.LogInformation("used {AuthToken}", val);
                    logger.LogInformation("url {Url}", req.GetDisplayUrl());
                    logger.LogInformation("auth {Auth}", req.Headers.Authorization);
                    logger.LogInformation("env {Env}", Environment.GetEnvironmentVariables());
                    logger.LogInformation("acct {Account}", account);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(8, 9, 8, 60).WithArguments("LogInformation", "Request.Headers"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(9, 9, 9, 60).WithArguments("LogInformation", "Password"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(10, 9, 10, 55).WithArguments("LogInformation", "AuthToken"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(11, 9, 11, 64).WithArguments("LogInformation", "Request URL/Query"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(12, 9, 12, 72).WithArguments("LogInformation", "Authorization"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(13, 9, 13, 82).WithArguments("LogInformation", "Environment.GetEnvironmentVariables()"),
            AnalyzerTestHelper.Diagnostic("CK0013").WithSpan(14, 9, 14, 57).WithArguments("LogInformation", "Account"));
    }

    [Fact]
    public async Task CK0013_Good_SafeFieldsRedactedAndNonSecrets_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public record SafeAccount(string Name, [property: SensitiveData] string Password);
            public record SecretMeta(string Name, string Value);
            public class LogExamples
            {
                private static string HashToken(string t) => t.Length.ToString();
                public void Good(ILogger logger, HttpRequest req, int tokens, string nextPageToken, string token, SecretMeta secret, SafeAccount account)
                {
                    logger.LogInformation("path {Path}", req.Path);
                    logger.LogInformation("completion {Tokens}", tokens);
                    logger.LogInformation("page {NextPageToken}", nextPageToken);
                    logger.LogInformation("used {Token}", HashToken(token));
                    logger.LogInformation("login {Password}", "[redacted]");
                    logger.LogInformation("rotated {Secret}", secret.Name);
                    logger.LogInformation("acct {Account}", account);
                }
            }
            public sealed class SensitiveDataAttribute : System.Attribute;
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(source);
    }

    // --- CK0014 guessable-token ---

    [Fact]
    public async Task CK0014_Bad_SystemRandomForResetTokenAndSalt_Reports()
    {
        const string source = """
            using System;
            public class Tokens
            {
                public string ResetToken() => Random.Shared.NextInt64().ToString();
                public void Build()
                {
                    var rng = new Random();
                    var sessionSecret = rng.Next();
                    _ = sessionSecret;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0014GuessableTokenAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0014").WithSpan(4, 35, 4, 60).WithArguments("ResetToken"),
            AnalyzerTestHelper.Diagnostic("CK0014").WithSpan(8, 29, 8, 39).WithArguments("sessionSecret"));
    }

    [Fact]
    public async Task CK0014_Good_SecureRandomAndNonSecurityJitter_Clean()
    {
        const string source = """
            using System;
            using System.Security.Cryptography;
            public class Tokens
            {
                public byte[] ResetToken() => RandomNumberGenerator.GetBytes(32);
                public double Jitter(double ms) => ms * (1.0 + Random.Shared.NextDouble());
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0014GuessableTokenAnalyzer>(source);
    }

    // --- CK0015 secret-compare ---

    [Fact]
    public async Task CK0015_Bad_PlainEqualityOnApiKeyOtpPasswordHashAndHmac_Reports()
    {
        const string source = """
            using System.Linq;
            using System.Security.Cryptography;
            public class Auth
            {
                public bool CheckKey(string apiKey, string stored) => apiKey == stored;
                public bool CheckOtp(string otpCode, string stored) => string.Equals(otpCode, stored);
                public bool CheckHash(byte[] passwordHash, byte[] given) => passwordHash.SequenceEqual(given);
                public bool CheckHmac(byte[] key, byte[] body, byte[] header)
                {
                    var expected = HMACSHA256.HashData(key, body);
                    return expected.SequenceEqual(header);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0015").WithSpan(5, 59, 5, 75).WithArguments("apiKey"),
            AnalyzerTestHelper.Diagnostic("CK0015").WithSpan(6, 60, 6, 90).WithArguments("otpCode"),
            AnalyzerTestHelper.Diagnostic("CK0015").WithSpan(7, 65, 7, 98).WithArguments("passwordHash"),
            AnalyzerTestHelper.Diagnostic("CK0015").WithSpan(11, 16, 11, 46).WithArguments("expected"));
    }

    [Fact]
    public async Task CK0015_Good_FixedTimeEqualsAndLookAlikes_Clean()
    {
        const string source = """
            using System.Security.Cryptography;
            public record SessionRow(string Token, string RefreshToken);
            public class Auth
            {
                public bool ConstantTime(byte[] apiKey, byte[] stored) =>
                    CryptographicOperations.FixedTimeEquals(apiKey, stored);
                public bool Missing(string? token) => token == null || token == "" || token == string.Empty;
                public bool Confirm(string password, string passwordConfirm) => password == passwordConfirm;
                public bool Numbered(string password1, string password2) => password1 == password2;
                public bool NonSecretCodes(string statusCode, string nextPageToken, string tokenType, string x) =>
                    statusCode == x || nextPageToken == x || tokenType == x;
                public bool Rotated(SessionRow row, SessionRow current) =>
                    row.Token != current.Token || row.RefreshToken != current.RefreshToken;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(source);
    }

    // --- CK0016 token-check ---

    [Fact]
    public async Task CK0016_Bad_UnverifiedReadAndMissingExpires_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class Tokens
            {
                public object ReadUnsafe(JwtSecurityTokenHandler handler, string raw) =>
                    handler.ReadJwtToken(raw);
                public SecurityTokenDescriptor IssueNoExpiry(string sub) =>
                    new SecurityTokenDescriptor { Issuer = sub };
                public JwtSecurityToken IssueCtorNoExpiry() =>
                    new JwtSecurityToken(issuer: "app", audience: "api");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0016").WithSpan(5, 9, 5, 34).WithArguments("ReadJwtToken reads JWT claims without verifying the signature"),
            AnalyzerTestHelper.Diagnostic("CK0016").WithSpan(7, 9, 7, 53).WithArguments("SecurityTokenDescriptor must set Expires so tokens do not live forever"),
            AnalyzerTestHelper.Diagnostic("CK0016").WithSpan(9, 9, 9, 61).WithArguments("JwtSecurityToken must specify an explicit expires argument"));
    }

    [Fact]
    public async Task CK0016_Good_PeekThenValidateAndExplicitExpires_Clean()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Primitives;
            public class Tokens
            {
                public object ReadThenValidate(JwtSecurityTokenHandler handler, string raw, TokenValidationParameters validation)
                {
                    _ = handler.ReadJwtToken(raw);
                    return handler.ValidateToken(raw, validation, out _);
                }
                public SecurityTokenDescriptor IssueWithExpiry(string sub, DateTime now) =>
                    new SecurityTokenDescriptor { Issuer = sub, Expires = now.AddMinutes(15) };
                public JwtSecurityToken IssueCtorWithExpiry(DateTime now) =>
                    new JwtSecurityToken(issuer: "app", audience: "api", expires: now.AddMinutes(15));
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0016TokenCheckAnalyzer>(source);
    }

    // --- CK0017 outbound-deadline ---

    [Fact]
    public async Task CK0017_Bad_DefaultOrInfiniteHttpClient_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading;
            public class Clients
            {
                public HttpClient Bare() => new HttpClient();
                public HttpClient InfiniteInit() => new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
                public void SetZero(HttpClient client) { client.Timeout = TimeSpan.Zero; }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0017").WithSpan(6, 33, 6, 49).WithArguments("HttpClient"),
            AnalyzerTestHelper.Warning("CK0017").WithSpan(7, 41, 7, 94).WithArguments("HttpClient"),
            AnalyzerTestHelper.Warning("CK0017").WithSpan(8, 46, 8, 76).WithArguments("HttpClient.Timeout"));
    }

    [Fact]
    public async Task CK0017_Good_ExplicitPositiveTimeout_Clean()
    {
        const string source = """
            using System;
            using System.Net.Http;
            public class Clients
            {
                public HttpClient InInit() => new HttpClient { Timeout = TimeSpan.FromSeconds(10) };
                public HttpClient InStatement()
                {
                    var c = new HttpClient();
                    c.Timeout = TimeSpan.FromSeconds(5);
                    return c;
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(source);
    }
}
