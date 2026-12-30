; Shipped analyzer releases
; https://github.com/dotnet/roslyn-analyzers/blob/main/src/Microsoft.CodeAnalysis.Analyzers/ReleaseTrackingAnalyzers.Help.md

## Release 0.6.0

### New Rules

Rule ID | Category | Severity | Notes
--------|----------|----------|-------
CK0000 | Security | Error | invisible-characters
CK0001 | Security | Error | sql-text
CK0002 | Security | Error | shell-text
CK0003 | Security | Error | outbound-url
CK0004 | Security | Error | file-path
CK0005 | Security | Error | code-from-input
CK0006 | Security | Error | error-text
CK0007 | Security | Error | server-html
CK0008 | Security | Error | redirect-target
CK0009 | Security | Error | session-cookie
CK0010 | Security | Error | check-answer
CK0011 | Security | Error | cipher-nonce
CK0012 | Security | Error | password-hash
CK0013 | Security | Error | safe-logs
CK0014 | Security | Error | guessable-token
CK0015 | Security | Error | secret-compare
CK0016 | Security | Error | token-check
CK0017 | Reliability | Warning | outbound-deadline
CK0018 | Security | Error | bounded-read
CK0019 | Security | Error | secret-answer
CK0020 | Security | Error | fail-open
CK0021 | Security | Error | known-origin
CK0022 | Security | Error | own-address
CK0023 | Security | Error | shared-cache
CK0024 | Security | Error | websocket-origin
CK0025 | Security | Warning | plain-http
CK0026 | Reliability | Warning | stop-signal
CK0027 | Security | Warning | telemetry-keys
CK0028 | Reliability | Warning | failable-tests
CK0029 | Reliability | Warning | test-clock
CK0030 | Performance | Warning | select-columns
CK0031 | Reliability | Error | write-needs-where
CK0032 | Reliability | Error | transaction-handle
CK0033 | Reliability | Warning | stale-write
CK0034 | Reliability | Error | pooled-session
