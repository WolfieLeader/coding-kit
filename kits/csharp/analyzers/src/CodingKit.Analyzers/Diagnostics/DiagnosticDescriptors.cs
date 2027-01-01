using Microsoft.CodeAnalysis;

namespace CodingKit.Analyzers.Diagnostics;

internal static class DiagnosticDescriptors
{
    private const string HelpBase = "https://github.com/WolfieLeader/coding-kit/blob/main/kits/csharp/RULES.md#";

    private static DiagnosticDescriptor Create(
        string id,
        string slug,
        string title,
        string messageFormat,
        string category,
        DiagnosticSeverity severity) =>
        new DiagnosticDescriptor(
            id: id,
            title: title,
            messageFormat: messageFormat,
            category: category,
            defaultSeverity: severity,
            isEnabledByDefault: true,
            helpLinkUri: HelpBase + slug);

    public static readonly DiagnosticDescriptor CK0000InvisibleCharacters = Create(
        "CK0000", "invisible-characters",
        "Invisible Unicode character in source",
        "Invisible Unicode character {0} must be deleted or written as a \\u escape sequence",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0001SqlText = Create(
        "CK0001", "sql-text",
        "Dynamic value interpolated or concatenated into SQL text",
        "SQL query text passed to '{0}' must be a static literal or allowlisted; bind dynamic values as parameters",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0002ShellText = Create(
        "CK0002", "shell-text",
        "Dynamic command passed to a shell interpreter",
        "Shell invocation '{0}' executes a dynamic command string; start the target executable directly with separate arguments",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0003OutboundUrl = Create(
        "CK0003", "outbound-url",
        "Request input controls outbound HTTP URL",
        "Outbound HTTP call '{0}' uses a request-controlled URL; keep the origin fixed or validate the parsed host against an allowlist",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0004FilePath = Create(
        "CK0004", "file-path",
        "Request input reaches filesystem path without containment check",
        "Filesystem call '{0}' receives request input without Path.GetFileName or canonical root-prefix validation",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0005CodeFromInput = Create(
        "CK0005", "code-from-input",
        "Request input reaches dynamic code loading or execution",
        "Dynamic code execution or loading via '{0}' must not accept unvalidated request input",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0006ErrorText = Create(
        "CK0006", "error-text",
        "Internal exception details returned in HTTP error response",
        "HTTP error response exposes exception details via '{0}'; log the exception and return a generic message",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0007ServerHtml = Create(
        "CK0007", "server-html",
        "Unescaped value written into HTML response",
        "HTML output via '{0}' embeds an unescaped dynamic value; encode with HtmlEncoder or use Razor escaping",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0008RedirectTarget = Create(
        "CK0008", "redirect-target",
        "Unvalidated redirect target from request input",
        "Redirect via '{0}' accepts an unvalidated request target; use LocalRedirect, Url.IsLocalUrl, or an allowlist",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0009SessionCookie = Create(
        "CK0009", "session-cookie",
        "Session or auth cookie missing security flags",
        "Session cookie '{0}' must set HttpOnly = true, Secure = true, and SameSite = Lax or Strict",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0010CheckAnswer = Create(
        "CK0010", "check-answer",
        "Security or cryptographic check result is discarded",
        "Result of security check '{0}' is ignored; branch on the boolean result and stop on failure",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0011CipherNonce = Create(
        "CK0011", "cipher-nonce",
        "AEAD cipher encrypts with a zero, constant, or uninitialized nonce",
        "AEAD encryption '{0}' must use a fresh cryptographically random nonce from RandomNumberGenerator",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0012PasswordHash = Create(
        "CK0012", "password-hash",
        "Fast cryptographic hash used on password or short passcode",
        "Fast hash '{0}' must not hash password or short passcode '{1}'; use a slow KDF such as Rfc2898DeriveBytes, Argon2, or PasswordHasher",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0013SafeLogs = Create(
        "CK0013", "safe-logs",
        "Sensitive secret, header, URL query, or environment written to log",
        "Log call '{0}' writes sensitive data '{1}'; redact or omit secrets, raw headers, full URLs, bodies, and environment dictionaries",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0014GuessableToken = Create(
        "CK0014", "guessable-token",
        "Predictable System.Random used to generate a secret or token",
        "Non-cryptographic Random is used to generate '{0}'; use RandomNumberGenerator instead",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0015SecretCompare = Create(
        "CK0015", "secret-compare",
        "Non-constant-time comparison of secret value",
        "Secret '{0}' is compared with a non-constant-time operation; use CryptographicOperations.FixedTimeEquals",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0016TokenCheck = Create(
        "CK0016", "token-check",
        "JWT read without verification or issued without expiration",
        "JWT handling violates token-check: {0}",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0017OutboundDeadline = Create(
        "CK0017", "outbound-deadline",
        "Outbound HttpClient has its deadline switched off",
        "'{0}' switches the deadline of its requests off, so a server that never answers holds them forever; set a Timeout, or give each request a token that cancels by itself",
        "Reliability", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0018BoundedRead = Create(
        "CK0018", "bounded-read",
        "Unbounded decompression or disabled request body size limit",
        "Unbounded read via '{0}' allows memory exhaustion; enforce an explicit maximum byte limit",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0019SecretAnswer = Create(
        "CK0019", "secret-answer",
        "HTTP response leaks bare secret or password field",
        "HTTP response exposes sensitive value '{0}'; remove password fields or return a scoped response DTO",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0020FailOpen = Create(
        "CK0020", "fail-open",
        "Security check fails open on exception",
        "Security check '{0}' fails open on error; return false or abort execution when verification fails",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0021KnownOrigin = Create(
        "CK0021", "known-origin",
        "Origin or CORS check trusts attacker-controlled origins",
        "Origin check '{0}' trusts arbitrary or look-alike origins; compare exact origins or parsed hosts with a leading dot",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0022OwnAddress = Create(
        "CK0022", "own-address",
        "Site link built from untrusted request Host header",
        "URL built from request host '{0}' can be poisoned via Host header injection; use configured site origin or allowlist",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0023SharedCache = Create(
        "CK0023", "shared-cache",
        "Shared cache enabled on visitor-specific response",
        "Shared cache directive '{0}' is set in an endpoint that reads visitor credentials or cookies; use 'private, no-store' or Vary",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0024WebSocketOrigin = Create(
        "CK0024", "websocket-origin",
        "WebSocket upgrade does not verify Origin header",
        "WebSocket upgrade '{0}' accepts arbitrary origins; validate Request.Headers.Origin against an allowlist or configure AllowedOrigins",
        "Security", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0025PlainHttp = Create(
        "CK0025", "plain-http",
        "Hardcoded cleartext http:// or ws:// URL",
        "Cleartext URL '{0}' transmits data without TLS; use https:// or wss:// for non-local hosts",
        "Security", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0026StopSignal = Create(
        "CK0026", "stop-signal",
        "SIGINT handled without SIGTERM graceful shutdown",
        "Signal handler registers SIGINT/CancelKeyPress without SIGTERM; handle PosixSignal.SIGTERM or IHostApplicationLifetime.ApplicationStopping too",
        "Reliability", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0027TelemetryKeys = Create(
        "CK0027", "telemetry-keys",
        "Sensitive attribute on trace span or high-cardinality label on metric",
        "Telemetry attribute '{0}' is unsafe here: {1}",
        "Security", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0028FailableTests = Create(
        "CK0028", "failable-tests",
        "Test method cannot fail",
        "Test '{0}' {1}; assert real behavior under test",
        "Reliability", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0029TestClock = Create(
        "CK0029", "test-clock",
        "Test waits on real wall-clock sleep or delay",
        "Test waits on real time via '{0}'; use FakeTimeProvider or poll an explicit completion condition",
        "Reliability", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0030SelectColumns = Create(
        "CK0030", "select-columns",
        "SQL query selects all columns with wildcard *",
        "SQL query uses wildcard column list ('{0}'); list the required columns explicitly",
        "Performance", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0031WriteNeedsWhere = Create(
        "CK0031", "write-needs-where",
        "SQL or EF Core bulk write lacks an unconditional WHERE clause",
        "Bulk write via '{0}' lacks a WHERE clause; filter target rows explicitly or add WHERE true when intentional",
        "Reliability", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0032TransactionHandle = Create(
        "CK0032", "transaction-handle",
        "Database command bypasses active transaction handle",
        "Database call '{0}' inside an active transaction must run on the transaction handle rather than the outer connection or pool",
        "Reliability", DiagnosticSeverity.Error);

    public static readonly DiagnosticDescriptor CK0033StaleWrite = Create(
        "CK0033", "stale-write",
        "Read-modify-write SQL update without row lock or concurrency check",
        "SQL UPDATE writes value computed from a prior SELECT without FOR UPDATE or optimistic concurrency guard",
        "Reliability", DiagnosticSeverity.Warning);

    public static readonly DiagnosticDescriptor CK0034PooledSession = Create(
        "CK0034", "pooled-session",
        "Session-scoped PostgreSQL state mutated on a pooled connection",
        "PostgreSQL statement '{0}' leaks session state across pooled connections; use SET LOCAL, set_config(..., true), or pg_advisory_xact_lock",
        "Reliability", DiagnosticSeverity.Error);
}
