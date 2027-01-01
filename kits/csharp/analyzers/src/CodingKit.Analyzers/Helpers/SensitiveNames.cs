using System;
using System.Collections.Generic;
using System.Text;

namespace CodingKit.Analyzers.Helpers;

/// <summary>
/// Decides by its name whether a value is a secret, a password, or personal data, or a header names a host or a cache.
/// </summary>
internal static class SensitiveNames
{
    public static readonly string[] SECRETS =
    [
        "password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken", "sessiontoken",
        "clientsecret", "apikey", "privatekey", "secretkey", "signingkey", "encryptionkey", "authorization", "bearer",
        "jwt", "cookie", "setcookie", "creditcard", "cardnumber", "cvv", "ssn",
    ];

    public static readonly string[] PERSONAL =
    [
        "email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip", "userip", "clientaddress",
        "urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
    ];

    public static readonly string[] PASSWORDS = ["password", "passwd", "passphrase"];

    public static readonly string[] PASSWORD_HASHES =
    [
        "passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash", "hashedpassword", "hashpassword",
    ];

    public static readonly string[] ACTS =
    [
        "change", "create", "forgot", "forgotten", "need", "needs", "require", "requires", "reset", "set", "show", "update",
    ];

    public static readonly string[] SAME_DATA = ["number", "address", "value", "raw"];

    public static readonly string[] HIDDEN = ["has", "is", "hashed", "masked", "redacted", "encrypted"];

    public static readonly string[] OPENS_NOTHING =
    [
        "page", "next", "prev", "previous", "cursor", "continuation", "first", "last", "stop", "max", "per",
    ];

    public static readonly string[] OWN_MACHINES = ["server", "host", "node", "pod"];

    public static readonly string[] HOST_HEADERS =
    [
        "host", "x-forwarded-host", "x-forwarded-server", "x-original-host",
    ];

    public static readonly string[] CACHE_HEADERS =
    [
        "cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control",
    ];

    // A cache looks at the address alone, unless `Vary` names one of these.
    public static readonly string[] VARYING_HEADERS =
    [
        "authorization", "cookie", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-scheme",
    ];

    public static readonly string[] SHORT_PASSCODES =
    [
        "otp", "otpcode", "passcode", "pin", "pincode", "totp", "totpcode", "twofactorcode",
        "onetimecode", "resetcode", "recoverycode", "verificationcode",
    ];

    public static readonly string[] HIGH_CARDINALITY_METRIC_KEYS =
    [
        "userid", "accountid", "customerid", "orderid", "sessionid", "requestid", "traceid",
        "deviceid", "clientid", "memberid", "tenantid", "correlationid", "uuid", "guid",
        "clientip", "remoteip", "userip", "ipaddress", "clientaddress",
    ];

    private static readonly string[] SessionCookieWords =
    [
        "session", "auth", "token", "sid", "jwt", "login", "identity",
    ];

    private static readonly char[] Separators = ['.', '_', '-', ' '];

    public static List<string> Words(string name)
    {
        var found = new List<string>();
        foreach (var part in name.Split(Separators, StringSplitOptions.RemoveEmptyEntries))
        {
            var sb = new StringBuilder();
            for (var i = 0; i < part.Length; i++)
            {
                var c = part[i];
                var isAfterSmall = i > 0 && !char.IsUpper(part[i - 1]);
                var isBeforeSmall = i + 1 < part.Length && char.IsLower(part[i + 1]);
                if (sb.Length > 0 && char.IsUpper(c) && (isAfterSmall || isBeforeSmall))
                {
                    found.Add(sb.ToString());
                    sb.Clear();
                }

                sb.Append(char.ToLowerInvariant(c));
            }

            if (sb.Length > 0)
            {
                found.Add(sb.ToString());
            }
        }

        if (found.Count == 0)
        {
            found.Add(name.ToLowerInvariant());
        }

        return found;
    }

    private static string StripTrailingDigits(string word)
    {
        var end = word.Length;
        while (end > 0 && char.IsDigit(word[end - 1]))
        {
            end--;
        }

        return end > 0 ? word.Substring(0, end) : word;
    }

    private static bool Has(string[] list, string word)
    {
        for (var i = 0; i < list.Length; i++)
        {
            if (string.Equals(list[i], word, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    private static int Find(List<string> words, string[] list)
    {
        if (words.Count == 0 || Has(HIDDEN, words[0]))
        {
            return -1;
        }

        for (var last = words.Count - 1; last >= 0; last--)
        {
            var w = StripTrailingDigits(words[last]);
            if (last > 1 && Has(list, words[last - 2] + words[last - 1] + w))
            {
                return last - 2;
            }

            if (last > 0 && Has(list, words[last - 1] + w))
            {
                return last - 1;
            }

            if (Has(list, w))
            {
                return last;
            }

            if (!Has(SAME_DATA, w))
            {
                return -1;
            }
        }

        return -1;
    }

    private static bool IsAfter(List<string> words, int at, string word, string[] before) =>
        at > 0 && string.Equals(StripTrailingDigits(words[at]), word, StringComparison.Ordinal) && Has(before, words[at - 1]);

    public static bool EndsIn(string name, string[] list)
    {
        var words = Words(name);
        var at = Find(words, list);
        return at >= 0 && !IsAfter(words, at, "token", OPENS_NOTHING);
    }

    public static bool IsSecret(string name) => EndsIn(name, SECRETS);

    public static bool IsShortPasscode(string name) => EndsIn(name, SHORT_PASSCODES);

    public static bool IsSecretOrPasscode(string name) => IsSecret(name) || IsShortPasscode(name) || IsPasswordHash(name);

    public static bool IsPassword(string name)
    {
        var words = Words(name);
        return Find(words, PASSWORDS) >= 0 && !Has(ACTS, words[0]);
    }

    public static bool IsPasswordHash(string name)
    {
        var words = Words(name);
        if (words.Count == 0 || string.Equals(words[0], "has", StringComparison.Ordinal) || string.Equals(words[0], "is", StringComparison.Ordinal))
        {
            return false;
        }

        var last = words.Count - 1;
        var wLast = StripTrailingDigits(words[last]);
        return Has(PASSWORD_HASHES, wLast) || (last > 0 && Has(PASSWORD_HASHES, words[last - 1] + wLast));
    }

    public static bool IsPersonal(string name)
    {
        var words = Words(name);
        if (IsSecret(name) || (words.Count == 1 && string.Equals(words[0], "ip", StringComparison.Ordinal)))
        {
            return true;
        }

        var at = Find(words, PERSONAL);
        if (at < 0)
        {
            return false;
        }

        return !(at > 0 && Has(OWN_MACHINES, words[at - 1]));
    }

    public static bool IsHighCardinalityMetricKey(string name)
    {
        var words = Words(name);
        var joined = string.Concat(words);
        if (Has(HIGH_CARDINALITY_METRIC_KEYS, joined))
        {
            return true;
        }

        if (words.Count >= 2 && string.Equals(words[words.Count - 1], "id", StringComparison.Ordinal))
        {
            return true;
        }

        return IsPersonal(name);
    }

    public static bool IsCsrfName(string name)
    {
        var words = Words(name);
        for (var i = 0; i < words.Count; i++)
        {
            if (string.Equals(words[i], "csrf", StringComparison.Ordinal) ||
                string.Equals(words[i], "xsrf", StringComparison.Ordinal) ||
                string.Equals(words[i], "antiforgery", StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Word-boundary session/auth cookie classifier. Exempts CSRF double-submit cookies
    /// (XSRF-TOKEN, CSRF-TOKEN) and avoids substring matches such as "sidebar_state" matching "sid".
    /// </summary>
    public static bool IsSessionCookieName(string name)
    {
        if (IsCsrfName(name))
        {
            return false;
        }

        var words = Words(name);
        for (var i = 0; i < words.Count; i++)
        {
            var w = StripTrailingDigits(words[i]);
            if (Has(SessionCookieWords, w))
            {
                return true;
            }
        }

        return false;
    }

    public static bool IsHostHeader(string header) => Has(HOST_HEADERS, header.ToLowerInvariant());

    public static bool IsSharedCacheHeader(string header) => Has(CACHE_HEADERS, header.ToLowerInvariant());

    public static bool IsVaryingHeader(string header) => Has(VARYING_HEADERS, header.ToLowerInvariant());
}
