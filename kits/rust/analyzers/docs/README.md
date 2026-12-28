# Rules

Each name opens its page: why the rule is there, a bad example, a good one, and exactly what it reports. The tests run each example.

## Every file

| Rule | [Severity](https://github.com/WolfieLeader/coding-kit/blob/main/kits/README.md#severity) | In one line |
| --- | --- | --- |
| [`invisible-characters`](invisible-characters.md) | 🟠 High | Refuses characters that you can't see in the source. |

## Secrets

| Rule | Severity | In one line |
| --- | --- | --- |
| [`guessable-token`](guessable-token.md) | 🟠 High | Make a token with a secure generator, and not with a fast one. |

## Services

| Rule | Severity | In one line |
| --- | --- | --- |
| [`plain-http`](plain-http.md) | 🟠 High | Call other machines over `https://` and `wss://`. |
| [`stop-signal`](stop-signal.md) | 🟡 Medium | Handle `SIGTERM` wherever you handle `SIGINT`. |
| [`telemetry-keys`](telemetry-keys.md) | 🟡 Medium | Keep personal data out of traces, and IDs out of metric labels and names. |

## Tests

| Rule | Severity | In one line |
| --- | --- | --- |
| [`failable-tests`](failable-tests.md) | 🟡 Medium | Write a test that can fail. |
| [`test-clock`](test-clock.md) | ⚪ Low | Don't let a test wait for real time. |
