using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Xunit;

namespace CodingKit.Analyzers.Tests;

public sealed class TelemetryTestsAndSqlRulesTests
{
    // --- CK0027 telemetry-keys ---

    [Fact]
    public async Task CK0027_Bad_PiiAndSecretsOnSpanAndHighCardinalityOnMetric_Reports()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Diagnostics;
            using System.Diagnostics.Metrics;
            using Microsoft.Extensions.Primitives;
            public class Telemetry
            {
                public void Tag(Activity activity, TelemetrySpan span, Counter<long> counter, string v)
                {
                    activity.SetTag("user.email", v);
                    activity.SetTag("api_key", v);
                    span.SetAttribute("url.full", v);
                    span.SetAttribute("client.address", v);
                    counter.Add(1, new KeyValuePair<string, object?>("user_id", v));
                    counter.Add(1, new KeyValuePair<string, object?>("device.id", v));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0027TelemetryKeysAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0027").WithSpan(9, 9, 9, 41).WithArguments("user.email", "personal data and secrets must not be placed on trace spans"),
            AnalyzerTestHelper.Warning("CK0027").WithSpan(10, 9, 10, 38).WithArguments("api_key", "personal data and secrets must not be placed on trace spans"),
            AnalyzerTestHelper.Warning("CK0027").WithSpan(11, 9, 11, 41).WithArguments("url.full", "personal data and secrets must not be placed on trace spans"),
            AnalyzerTestHelper.Warning("CK0027").WithSpan(12, 9, 12, 47).WithArguments("client.address", "personal data and secrets must not be placed on trace spans"),
            AnalyzerTestHelper.Warning("CK0027").WithSpan(13, 24, 13, 71).WithArguments("user_id", "high-cardinality IDs and personal data explode metric time series"),
            AnalyzerTestHelper.Warning("CK0027").WithSpan(14, 24, 14, 73).WithArguments("device.id", "high-cardinality IDs and personal data explode metric time series"));
    }

    [Fact]
    public async Task CK0027_Good_IdsOnSpanAndSafeMetadataAndLowCardinalityMetric_Clean()
    {
        const string source = """
            using System.Collections.Generic;
            using System.Diagnostics;
            using System.Diagnostics.Metrics;
            public class Telemetry
            {
                public void Tag(Activity activity, Counter<long> counter, string id, string status)
                {
                    activity.SetTag("user.id", id);
                    activity.SetTag("email.verified", true);
                    activity.SetTag("server.ip_address", "10.0.0.1");
                    activity.SetTag("next_page_token", "abc");
                    counter.Add(1, new KeyValuePair<string, object?>("route", "/orders/{id}"));
                    counter.Add(1, new KeyValuePair<string, object?>("status", status));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0027TelemetryKeysAnalyzer>(source);
    }

    // --- CK0028 failable-tests ---

    [Fact]
    public async Task CK0028_Bad_EmptyConstantOnlyAndNoAssertionTests_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class OrderTests
            {
                private const int DefaultPort = 8080;
                private static int Add(string item) => item.Length;

                [Fact]
                public void EmptyTest() { }

                [Fact]
                public void ConstantOnly()
                {
                    Assert.Equal(8080, DefaultPort);
                }

                [Fact]
                public void MissingAssertion()
                {
                    _ = Add("book");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0028").WithSpan(8, 17, 8, 26).WithArguments("EmptyTest", "has an empty body"),
            AnalyzerTestHelper.Warning("CK0028").WithSpan(13, 9, 13, 40).WithArguments("ConstantOnly", "compares only compile-time constants"),
            AnalyzerTestHelper.Warning("CK0028").WithSpan(17, 17, 17, 33).WithArguments("MissingAssertion", "contains no assertion"));
    }

    [Fact]
    public async Task CK0028_Good_DirectAssertionAndHelperAssertion_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class OrderTests
            {
                private static int Add(string item) => item.Length;
                private static void AssertAdded(string item) => Assert.Equal(4, Add(item));

                [Fact]
                public void DirectCheck() => Assert.Equal(4, Add("book"));

                [Fact]
                public void HelperCheck() => AssertAdded("book");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    // --- CK0029 test-clock ---

    [Fact]
    public async Task CK0029_Bad_SleepDelayPeriodicTimerAndCounterLoop_Reports()
    {
        const string source = """
            using System;
            using System.Threading;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class CacheTests
            {
                [Fact]
                public void FixedSleep()
                {
                    Thread.Sleep(50);
                    Assert.True(true);
                }

                [Fact]
                public async Task CounterLoop()
                {
                    for (var i = 0; i < 5; i++)
                    {
                        await Task.Delay(10);
                    }
                    using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
                    await timer.WaitForNextTickAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0029").WithSpan(10, 9, 10, 25).WithArguments("Thread.Sleep"),
            AnalyzerTestHelper.Warning("CK0029").WithSpan(19, 19, 19, 33).WithArguments("Task.Delay"),
            AnalyzerTestHelper.Warning("CK0029").WithSpan(22, 15, 22, 43).WithArguments("PeriodicTimer.WaitForNextTickAsync"));
    }

    [Fact]
    public async Task CK0029_Good_FakeTimeProviderWhenAnyPollingAndNegativeQuiet_Clean()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class CacheTests
            {
                private bool Ready() => true;
                private void Stop() { }
                private int Calls() => 0;

                [Fact]
                public async Task FakeClock()
                {
                    TimeProvider tp = new FakeTimeProvider();
                    await Task.Delay(TimeSpan.FromHours(1), tp);
                }

                [Fact]
                public async Task RaceDeadline()
                {
                    var finished = await Task.WhenAny(Task.CompletedTask, Task.Delay(5000));
                    Assert.True(finished is not null);
                }

                [Fact]
                public async Task PollUntilReady()
                {
                    while (!Ready())
                    {
                        await Task.Delay(10);
                    }
                    Assert.True(Ready());
                }

                [Fact]
                public async Task StaysQuietAfterStop()
                {
                    Stop();
                    await Task.Delay(50);
                    Assert.Equal(0, Calls());
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(source);
    }

    // --- CK0030 select-columns ---

    [Fact]
    public async Task CK0030_Bad_SelectStarAliasStarAndReturningStar_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class UserRepo
            {
                public void Queries(DbConnection db, DbCommand cmd)
                {
                    _ = db.Query<int>("SELECT * FROM users ORDER BY id LIMIT 50");
                    _ = db.Query<int>("SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id");
                    cmd.CommandText = "INSERT INTO users (name) VALUES (@name) RETURNING *";
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0030").WithSpan(6, 13, 6, 70).WithArguments("SELECT * FROM users ORDER BY id LIMIT 50"),
            AnalyzerTestHelper.Warning("CK0030").WithSpan(7, 13, 7, 93).WithArguments("SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id"),
            AnalyzerTestHelper.Warning("CK0030").WithSpan(8, 9, 8, 80).WithArguments("INSERT INTO users (name) VALUES (@name) RETURNING *"));
    }

    [Fact]
    public async Task CK0030_Good_ExplicitColumnsCountStarAndExistsStar_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class UserRepo
            {
                public void Queries(DbConnection db)
                {
                    _ = db.Query<int>("SELECT id, name FROM users ORDER BY id LIMIT 50");
                    _ = db.QuerySingle<int>("SELECT count(*) FROM users");
                    _ = db.Query<int>("SELECT id FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id)");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(source);
    }

    // --- CK0031 write-needs-where ---

    [Fact]
    public async Task CK0031_Bad_SqlWithoutWhereAndEfCoreBulkWriteWithoutWhere_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public record User(int Id, string Name);
            public class UserRepo
            {
                public async Task Wipe(DbConnection db, DbSet<User> users, string? name)
                {
                    db.Execute("DELETE FROM users");
                    db.Execute("UPDATE users SET active = false");
                    await users.ExecuteDeleteAsync();
                    IQueryable<User> q = users;
                    if (name is not null) q = q.Where(u => u.Name == name);
                    await q.ExecuteDeleteAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(8, 9, 8, 40).WithArguments("Execute"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(9, 9, 9, 54).WithArguments("Execute"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(10, 15, 10, 41).WithArguments("ExecuteDeleteAsync"),
            AnalyzerTestHelper.Diagnostic("CK0031").WithSpan(13, 15, 13, 37).WithArguments("ExecuteDeleteAsync"));
    }

    [Fact]
    public async Task CK0031_Good_FilteredWriteAndExplicitWhereTrue_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public record User(int Id, string Name);
            public class UserRepo
            {
                public async Task Safe(DbConnection db, DbSet<User> users, int id)
                {
                    db.Execute("DELETE FROM users WHERE id = @id", new { id });
                    db.Execute("UPDATE users SET seen = false WHERE true");
                    await users.Where(u => u.Id == id).ExecuteDeleteAsync();
                    var filtered = users.Where(u => u.Id == id);
                    await filtered.ExecuteUpdateAsync(_ => { });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source);
    }

    // --- CK0032 transaction-handle ---

    [Fact]
    public async Task CK0032_Bad_OuterConnectionQueryDuringActiveTransaction_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class OrderRepo
            {
                public async Task Add(DbConnection conn, string name)
                {
                    using var tx = await conn.BeginTransactionAsync();
                    await conn.ExecuteAsync("INSERT INTO users (name) VALUES (@name)", new { name }, tx);
                    await conn.ExecuteAsync("INSERT INTO audit (name) VALUES (@name)", new { name });
                    await tx.CommitAsync();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0032").WithSpan(9, 15, 9, 89).WithArguments("ExecuteAsync"));
    }

    [Fact]
    public async Task CK0032_Good_AllQueriesUseTxAndOuterAfterCommit_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class OrderRepo
            {
                public async Task Add(DbConnection conn, string name)
                {
                    using var tx = await conn.BeginTransactionAsync();
                    _ = conn.State;
                    await conn.ExecuteAsync("INSERT INTO users (name) VALUES (@name)", new { name }, tx);
                    await tx.CommitAsync();
                    await conn.ExecuteAsync("ANALYZE users");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(source);
    }

    // --- CK0033 stale-write ---

    [Fact]
    public async Task CK0033_Bad_ReadModifyWriteWithoutLockOrVersion_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class Accounts
            {
                public async Task Spend(DbConnection db, long id, long amount)
                {
                    var balance = await db.QuerySingleAsync<long>("SELECT balance FROM accounts WHERE id = @id", new { id });
                    await db.ExecuteAsync("UPDATE accounts SET balance = @next WHERE id = @id", new { next = balance - amount, id });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0033StaleWriteAnalyzer>(
            source,
            AnalyzerTestHelper.Warning("CK0033").WithSpan(8, 15, 8, 121));
    }

    [Fact]
    public async Task CK0033_Good_AtomicUpdateForUpdateLockAndOptimisticVersion_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using Microsoft.Extensions.Primitives;
            public class Accounts
            {
                public async Task SpendAtomic(DbConnection db, long id, long amount)
                {
                    await db.ExecuteAsync("UPDATE accounts SET balance = balance - @amount WHERE id = @id AND balance >= @amount", new { amount, id });
                }
                public async Task SpendLocked(DbConnection db, long id, long amount)
                {
                    var balance = await db.QuerySingleAsync<long>("SELECT balance FROM accounts WHERE id = @id FOR UPDATE", new { id });
                    await db.ExecuteAsync("UPDATE accounts SET balance = @next WHERE id = @id", new { next = balance - amount, id });
                }
                public async Task SpendOptimistic(DbConnection db, long id, long amount, long version)
                {
                    var balance = await db.QuerySingleAsync<long>("SELECT balance FROM accounts WHERE id = @id", new { id });
                    await db.ExecuteAsync("UPDATE accounts SET balance = @next, version = version + 1 WHERE id = @id AND version = @version", new { next = balance - amount, id, version });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0033StaleWriteAnalyzer>(source);
    }

    // --- CK0034 pooled-session ---

    [Fact]
    public async Task CK0034_Bad_SessionSetSetConfigFalseAdvisoryLockAndListen_Reports()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class PgSession
            {
                public void Unsafe(DbConnection pool, DbCommand cmd, string tenant, long job)
                {
                    pool.Execute("SELECT set_config('app.tenant', @tenant, false)", new { tenant });
                    pool.Execute("SET statement_timeout = 0");
                    pool.Execute("SELECT pg_advisory_lock(@job)", new { job });
                    cmd.CommandText = "LISTEN orders";
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(
            source,
            AnalyzerTestHelper.Diagnostic("CK0034").WithSpan(6, 9, 6, 88).WithArguments("set_config(..., false)"),
            AnalyzerTestHelper.Diagnostic("CK0034").WithSpan(7, 9, 7, 50).WithArguments("SET (without LOCAL)"),
            AnalyzerTestHelper.Diagnostic("CK0034").WithSpan(8, 9, 8, 67).WithArguments("pg_advisory_lock"),
            AnalyzerTestHelper.Diagnostic("CK0034").WithSpan(9, 9, 9, 42).WithArguments("LISTEN"));
    }

    [Fact]
    public async Task CK0034_Good_SetLocalSetConfigTrueXactLockAndUpdateSet_Clean()
    {
        const string source = """
            using Microsoft.Extensions.Primitives;
            public class PgSession
            {
                public void Safe(DbConnection pool, string tenant, long job)
                {
                    pool.Execute("SET LOCAL statement_timeout = 5000");
                    pool.Execute("SELECT set_config('app.tenant', @tenant, true)", new { tenant });
                    pool.Execute("SELECT pg_advisory_xact_lock(@job)", new { job });
                    pool.Execute("UPDATE users\nSET name = @name WHERE id = @id", new { name = "a", id = 1 });
                    pool.Execute("INSERT INTO notes (body) VALUES (@body)", new { body = "SET app.tenant = 'a'" });
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(source);
    }
}
