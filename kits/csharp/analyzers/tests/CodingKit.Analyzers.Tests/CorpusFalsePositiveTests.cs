using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Microsoft.CodeAnalysis.Testing;
using Xunit;

namespace CodingKit.Analyzers.Tests;

/// <summary>
/// Shapes from public code that a rule got wrong. Beside each one stands the bug that looks like it and must stay reported.
/// </summary>
public sealed class CorpusFalsePositiveTests
{
    private static DiagnosticResult Error(string id, int location, params object[] arguments) =>
        AnalyzerTestHelper.Diagnostic(id).WithLocation(location).WithArguments(arguments);

    private static DiagnosticResult Warning(string id, int location, params object[] arguments) =>
        AnalyzerTestHelper.Warning(id).WithLocation(location).WithArguments(arguments);

    // --- CK0028 failable-tests ---

    [Fact]
    public async Task CK0028_ExpressionBodyThatReturnsAnAssertion_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            public class TypeTests : TypeTestBase
            {
                [Fact]
                public Task Text() => AssertType("a", "text");

                [Fact]
                public Task Throws() => Assert.ThrowsAsync<System.InvalidOperationException>(() => Task.CompletedTask);

                [Fact]
                public Task Helper() => CheckAsync("a");

                private static async Task CheckAsync(string value) => Assert.Equal(value, await Task.FromResult("a"));
            }
            public class TypeTestBase
            {
                protected Task AssertType(string value, string type) => Task.CompletedTask;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    [Fact]
    public async Task CK0028_ExpressionBodyWithoutAnAssertion_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            public class TypeTests
            {
                private static Task<int> AddAsync(string item) => Task.FromResult(item.Length);

                [Fact]
                public Task {|#0:Nothing|}() => Task.CompletedTask;

                [Fact]
                public Task {|#3:DropsTheAnswer|}() => AddAsync("a");

                [Fact]
                public void {|#1:Empty|}() { }

                [Fact]
                public void Constants() => {|#2:Assert.Equal(1, 1)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Nothing", "contains no assertion"),
            Warning("CK0028", 1, "Empty", "has an empty body"),
            Warning("CK0028", 2, "Constants", "compares only compile-time constants"),
            Warning("CK0028", 3, "DropsTheAnswer", "contains no assertion"));
    }

    // FsCheck fails the test when it returns false: https://fscheck.github.io/FsCheck/RunningTests.html.
    [Fact]
    public async Task CK0028_ReturnedValue_CleanWhenFsCheckChecksIt()
    {
        const string source = """
            using FsCheck.Xunit;
            public class SortTests
            {
                [Property]
                public bool KeepsLength(string name) => name.ToUpperInvariant().Length == name.Length;

                [Property]
                public bool {|#0:Always|}(string name) => true;

                [Property]
                public void {|#1:Empty|}(string name) { }

                [Fact]
                public bool {|#2:Ignored|}() => "a".ToUpperInvariant() == "A";
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Always", "contains no assertion"),
            Warning("CK0028", 1, "Empty", "has an empty body"),
            Warning("CK0028", 2, "Ignored", "contains no assertion"));
    }

    // NUnit compares the value that a test returns with its ExpectedResult.
    [Fact]
    public async Task CK0028_ReturnedValue_CleanWhenNUnitComparesIt()
    {
        const string source = """
            using System.Threading.Tasks;
            using NUnit.Framework;
            public class NameTests
            {
                [TestCase("Order", ExpectedResult = "order")]
                public string Lower(string name) => name.ToLowerInvariant();

                [TestCase("Order", ExpectedResult = "order")]
                public async Task<string> LowerAsync(string name) => await Task.FromResult(name.ToLowerInvariant());

                [TestCase("Order", ExpectedResult = "order")]
                public ValueTask<string> LowerValueAsync(string name) => ValueTask.FromResult(name.ToLowerInvariant());

                [TestCaseSource("Names")]
                public string FromSource(string name) => name.ToLowerInvariant();

                [TestCase("Order")]
                public Task {|#4:DropsTheAnswer|}(string name) => Task.FromResult(name.ToLowerInvariant());

                [TestCase("Order")]
                public ValueTask {|#0:Nothing|}(string name) => ValueTask.CompletedTask;

                [Fact]
                public int {|#1:Sum|}() => 1 + 1;

                [Fact]
                public Task<int> {|#2:SumAsync|}() => Task.FromResult(1 + 1);

                [TestCase("Order")]
                public string {|#3:NotCompared|}(string name) => name.ToLowerInvariant();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Nothing", "contains no assertion"),
            Warning("CK0028", 1, "Sum", "contains no assertion"),
            Warning("CK0028", 2, "SumAsync", "contains no assertion"),
            Warning("CK0028", 3, "NotCompared", "contains no assertion"),
            Warning("CK0028", 4, "DropsTheAnswer", "contains no assertion"));
    }

    [Fact]
    public async Task CK0028_AssertionOnADynamicValue_Clean()
    {
        const string source = """
            public class RowTests
            {
                private static dynamic Row() => new { Id = 1 };
                private static void Check(object id) => Assert.Equal(1, id);

                [Fact]
                public void Direct()
                {
                    var row = Row();
                    Assert.Equal(1, row.Id);
                }

                [Fact]
                public void Helper() => Check(Row().Id);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    [Fact]
    public async Task CK0028_DynamicCallThatChecksNothing_Reports()
    {
        const string source = """
            public class RowTests
            {
                private static dynamic Row() => new { Id = 1 };
                private static void Save(object id) { }

                [Fact]
                public void {|#0:OwnMethod|}() { try { Save(Row().Id); } catch { } }

                [Fact]
                public void {|#1:OtherType|}() { try { System.Console.WriteLine(Row().Id); } catch { } }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "OwnMethod", "contains no assertion"),
            Warning("CK0028", 1, "OtherType", "contains no assertion"));
    }

    [Fact]
    public async Task CK0028_Shouldly_CleanUnlessItComparesConstants()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Shouldly;
            public class OrderTests
            {
                private static int Add(string item) => item.Length;
                private static void Rejects(string item) => Should.Throw<ArgumentException>(() => Add(item));

                [Fact]
                public void Throws() => Should.Throw<ArgumentException>(() => Add(""));

                [Fact]
                public Task ThrowsAsync() => Should.ThrowAsync<ArgumentException>(() => Task.CompletedTask);

                [Fact]
                public void Value() => Add("a").ShouldBe(1);

                [Fact]
                public void Helper() => Rejects("");

                [Fact]
                public void Constants() => {|#0:1.ShouldBe(1)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Constants", "compares only compile-time constants"));
    }

    // --- CK0030 select-columns ---

    private const string DogQueries = """
        public class Dogs
        {
            public object Read(DbConnection db, DbCommand cmd)
            {
                cmd.CommandText = "SELECT * FROM #dog";
                _ = new CommandDefinition("SELECT * FROM #dog");
                return db.Query<int>("SELECT * FROM #dog");
            }
        }
        """;

    [Theory]
    [InlineData("Shop.Tests", "Dogs.cs")]
    [InlineData("Shop.Tests.Performance", "Dogs.cs")]
    [InlineData("Shop.IntegrationTests", "Dogs.cs")]
    [InlineData("Shop.Test", "Dogs.cs")]
    [InlineData("ShopFunctionalTest", "Dogs.cs")]
    [InlineData("Shop", "src/Dog.Tests.cs")]
    public async Task CK0030_TestProjectOrFile_Clean(string assemblyName, string fileName) =>
        await AnalyzerTestHelper.VerifyFileAsync<CK0030SelectColumnsAnalyzer>(assemblyName, fileName, DogQueries);

    [Theory]
    [InlineData("Shop", "Dogs.cs")]
    [InlineData("Contests", "Latest.cs")]
    [InlineData("Shop.Testing", "Dogs.cs")]
    [InlineData("Shop", "tests/Dogs.cs")]
    [InlineData("LabTests", "Dogs.cs")]
    [InlineData("Shop.ABTests", "Dogs.cs")]
    [InlineData("Shop", "LabTests.cs")]
    [InlineData("Shop", "Test.Runner.cs")]
    public async Task CK0030_OtherProjectOrFile_Reports(string assemblyName, string fileName) =>
        await AnalyzerTestHelper.VerifyFileAsync<CK0030SelectColumnsAnalyzer>(
            assemblyName,
            fileName,
            DogQueries,
            AnalyzerTestHelper.Warning("CK0030").WithSpan(fileName, 5, 9, 5, 47).WithArguments("SELECT * FROM #dog"),
            AnalyzerTestHelper.Warning("CK0030").WithSpan(fileName, 6, 13, 6, 56).WithArguments("SELECT * FROM #dog"),
            AnalyzerTestHelper.Warning("CK0030").WithSpan(fileName, 7, 16, 7, 51).WithArguments("SELECT * FROM #dog"));

    [Fact]
    public async Task CK0030_TestClassBesideProductionCode_OnlyProductionReports()
    {
        const string source = """
            public class DogChecks
            {
                [Fact]
                public void Reads() => Assert.NotNull(Load(null!));

                private static object Load(DbConnection db) => db.Query<int>("SELECT * FROM #dog");

                private static class Nested
                {
                    public static object Load(DbConnection db) => db.Query<int>("SELECT * FROM #dog");
                }
            }
            public class DogRepo
            {
                public object Load(DbConnection db) => {|#0:db.Query<int>("SELECT * FROM dogs")|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(source, Warning("CK0030", 0, "SELECT * FROM dogs"));
    }

    [Theory]
    [InlineData("LabTests")]
    [InlineData("ABTests")]
    [InlineData("Test")]
    public async Task CK0030_ProductionClassNamedLikeATest_Reports(string name)
    {
        var source = $$"""
            public class {{name}}
            {
                public object Load(DbConnection db) => {|#0:db.Query<int>("SELECT * FROM results")|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(source, Warning("CK0030", 0, "SELECT * FROM results"));
    }

    [Fact]
    public async Task CK0030_BaseOfTestClasses_Clean()
    {
        const string source = """
            public abstract class DogChecks
            {
                [Fact]
                public void Reads() => Assert.NotNull(this);
            }
            public class SlowDogChecks : DogChecks
            {
                public object Load(DbConnection db) => db.Query<int>("SELECT * FROM #dog");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(source);
    }

    // --- CK0001 sql-text ---

    [Fact]
    public async Task CK0001_TextThatIsNotSql_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            public class Orders
            {
                public async Task Join(DbConnection db, string splitOn, string name)
                {
                    var command = new CommandDefinition(parameters: new { name = "%" + name }, commandText: "SELECT id FROM orders WHERE name LIKE @name");
                    await db.QueryAsync<int, int, int>(command, (a, b) => a + b, splitOn);
                    await db.QueryAsync<int, int, int>("SELECT id, name FROM orders", (a, b) => a + b, splitOn: splitOn);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0001_HelperThatForwardsItsSql_Clean()
    {
        const string source = """
            using System;
            using System.Threading;
            using System.Threading.Tasks;
            public interface IDb { Task RunAsync(string sql); }
            public class Db(DbConnection db) : IDb
            {
                public Task RunAsync(string sql) => db.ExecuteAsync(sql);
                [Obsolete("Use RunAsync.")]
                public Task OldAsync(string commandText) => db.ExecuteAsync(new CommandDefinition(commandText));
                public Task TwiceAsync(string query) => RunAsync(query);
                public async Task AllAsync()
                {
                    await RunAsync("DELETE FROM orders WHERE id = 1");
                    await TwiceAsync("DELETE FROM orders " + "WHERE id = 1");
                    Local("DELETE FROM orders WHERE id = 1");
                    void Local(string sql) => db.Execute(sql);
                }
            }
            public static class DbExtensions
            {
                public static int Run(this DbConnection db, string sql, object? args = null) => db.Execute(sql, args);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0001_HelperThatBuildsOrChangesItsSql_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            public class Db(DbConnection db, string statement)
            {
                public Task Hole(string sql) => {|#0:db.ExecuteAsync($"SELECT id FROM orders {sql}")|};
                public Task Whole(string sql) => {|#1:db.ExecuteAsync($"{sql}")|};
                public Task Concat(string sql) => {|#2:db.ExecuteAsync("SELECT id FROM orders " + sql)|};
                public Task Format(string sql) => {|#3:db.ExecuteAsync(string.Format("SELECT {0}", sql))|};
                public Task Appended(string sql, string name)
                {
                    sql += " WHERE name = '" + name + "'";
                    return {|#4:db.ExecuteAsync(sql)|};
                }
                public Task Replaced(string sql, string name)
                {
                    if (name.Length > 0) sql = "DELETE FROM " + name;
                    return db.ExecuteAsync({|#5:new CommandDefinition(sql)|});
                }
                public Task OtherName(string name) => {|#6:db.ExecuteAsync(name)|};
                public Task FromConstructor() => {|#7:db.ExecuteAsync(statement)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            Error("CK0001", 0, "ExecuteAsync"),
            Error("CK0001", 1, "ExecuteAsync"),
            Error("CK0001", 2, "ExecuteAsync"),
            Error("CK0001", 3, "ExecuteAsync"),
            Error("CK0001", 4, "ExecuteAsync"),
            Error("CK0001", 5, "CommandDefinition"),
            Error("CK0001", 6, "ExecuteAsync"),
            Error("CK0001", 7, "ExecuteAsync"));
    }

    [Fact]
    public async Task CK0001_RequestThatSendsTheSql_Reports()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.AspNetCore.SignalR;
            public class QueryController(DbConnection db) : ControllerBase
            {
                [HttpPost]
                public Task Post(string sql) => {|#0:db.ExecuteAsync(sql)|};
            }
            public static class QueryEndpoints
            {
                public static Task Run(DbConnection db, string query) => {|#1:db.ExecuteAsync(query)|};
            }
            public static class Routes
            {
                public static void Map(WebApplication app)
                {
                    app.MapPost("/lambda", (DbConnection db, string sql) => {|#2:db.ExecuteAsync(sql)|});
                    app.MapPost("/group", Execute);
                    app.MapPost("/local", Local);
                    static Task Local(DbConnection db, string sql) => {|#3:db.ExecuteAsync(sql)|};
                }
                private static Task Execute(DbConnection db, string sql) => {|#4:db.ExecuteAsync(sql)|};
                public static Task Bound(DbConnection db, [FromQuery] string sql) => {|#5:db.ExecuteAsync(sql)|};
            }
            public class QueryHub(DbConnection db) : Hub
            {
                public Task Run(string sql) => {|#6:db.ExecuteAsync(sql)|};
            }
            [AttributeUsage(AttributeTargets.Method)]
            public sealed class ToolAttribute : Attribute;
            public interface ITools { [Tool] Task Ask(string sql); }
            public class Tools(DbConnection db) : ITools
            {
                [Tool]
                public Task Run(string sql) => {|#7:db.ExecuteAsync(sql)|};
                public Task Ask(string sql) => {|#8:db.ExecuteAsync(sql)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            Error("CK0001", 0, "ExecuteAsync"),
            Error("CK0001", 1, "ExecuteAsync"),
            Error("CK0001", 2, "ExecuteAsync"),
            Error("CK0001", 3, "ExecuteAsync"),
            Error("CK0001", 4, "ExecuteAsync"),
            Error("CK0001", 5, "ExecuteAsync"),
            Error("CK0001", 6, "ExecuteAsync"),
            Error("CK0001", 7, "ExecuteAsync"),
            Error("CK0001", 8, "ExecuteAsync"));
    }

    // The helper is clean only because each call of it is checked instead.
    [Fact]
    public async Task CK0001_ValuePastedIntoTheSqlOfAHelper_ReportsTheCall()
    {
        const string source = """
            using System.Threading.Tasks;
            public interface IDb { Task RunAsync(string sql); }
            public abstract class DbBase { public abstract Task BaseAsync(string sql); }
            public class Db(DbConnection db) : DbBase, IDb
            {
                public Task RunAsync(string sql) => db.ExecuteAsync(sql);
                public override Task BaseAsync(string sql) => db.ExecuteAsync(sql);
                public Task TwiceAsync(string query) => RunAsync(query);
                public T Generic<T>(string sql) => db.QuerySingle<T>(sql);
                public Task LogAsync(string sql) => Task.CompletedTask;
            }
            public class Orders(IDb db, DbBase other, Db own)
            {
                public Task Interface(string name) => {|#0:db.RunAsync($"DELETE FROM orders WHERE name = '{name}'")|};
                public Task Abstract(string name) => {|#1:other.BaseAsync("DELETE FROM orders WHERE name = " + name)|};
                public Task Twice(string name) => {|#2:own.TwiceAsync($"DELETE FROM orders WHERE name = '{name}'")|};
                public int Generic(string name) => {|#3:own.Generic<int>($"SELECT id FROM orders WHERE name = '{name}'")|};
                public Task Unnamed(string text) => {|#4:own.RunAsync(text)|};
                public Task NotSent(string name) => own.LogAsync($"DELETE FROM orders WHERE name = '{name}'");
                public void Local(DbConnection conn, string name)
                {
                    {|#5:Run($"DELETE FROM orders WHERE name = '{name}'")|};
                    void Run(string sql) => conn.Execute(sql);
                }
            }
            public class OrdersController(Db db) : ControllerBase
            {
                public Task Post(string sql) => {|#6:db.RunAsync(sql)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            Error("CK0001", 0, "RunAsync"),
            Error("CK0001", 1, "BaseAsync"),
            Error("CK0001", 2, "TwiceAsync"),
            Error("CK0001", 3, "Generic"),
            Error("CK0001", 4, "RunAsync"),
            Error("CK0001", 5, "Run"),
            Error("CK0001", 6, "RunAsync"));
    }

    [Fact]
    public async Task CK0001_HelperWhoseCallersAreHidden_Reports()
    {
        const string source = """
            using System;
            public static class Db
            {
                private static int AsDelegate(string sql) => {|#0:Connection.Execute(sql)|};
                private static int Dynamic(string sql) => {|#1:Connection.Execute(sql)|};
                private static DbConnection Connection => throw new InvalidOperationException();
                public static int Run(string name, dynamic text)
                {
                    Func<string, int> run = AsDelegate;
                    return run($"DELETE FROM orders WHERE name = '{name}'") + (int)Dynamic(text);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            Error("CK0001", 0, "Execute"),
            Error("CK0001", 1, "Execute"));
    }

    // --- CK0034 pooled-session ---

    [Theory]
    [InlineData("set @c = @a + @b")]
    [InlineData("SET @Occupation = 'chef'")]
    [InlineData("SET @age = 11 SELECT @name")]
    [InlineData("-- total\\nSET @total = 0; SET @name = 'a;b'; SELECT @total")]
    [InlineData("SET @total = 0; SET NOCOUNT ON; SELECT @total")]
    [InlineData("SET @total = 0 /* ; */ -- it's 1, a = 2")]
    [InlineData("SET @total = (SELECT MAX(x) FROM (SELECT a, x = 1 FROM t) q)")]
    [InlineData("SET @a = 1 SELECT @a, total = 5")]
    [InlineData("SET @a = 1 IF (@a = 1) SELECT @a, total = 5")]
    [InlineData("SET @a = 1 IF @a = 1 SELECT @a, total = 5")]
    [InlineData("SET @a = 1, @b = ', c = 2'")]
    public async Task CK0034_SqlServerVariable_Clean(string sql)
    {
        var source = $$"""
            public class Repo
            {
                public void Run(DbConnection db) => db.Execute("{{sql}}");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(source);
    }

    [Theory]
    [InlineData("SET search_path TO tenant", "SET (without LOCAL)")]
    [InlineData("SET search_path = @schema", "SET (without LOCAL)")]
    [InlineData("SET statement_timeout = 0", "SET (without LOCAL)")]
    [InlineData("SET ROLE admin", "SET (without LOCAL)")]
    [InlineData("SET TIME ZONE 'UTC'", "SET (without LOCAL)")]
    [InlineData("SET work_mem = '64MB'", "SET (without LOCAL)")]
    [InlineData("SET @@SESSION.sql_mode = ''", "SET (without LOCAL)")]
    [InlineData("SET @total = 0; SET ROLE admin", "SET (without LOCAL)")]
    [InlineData("SET @a = 'x;y'; SET @b = 1; SET search_path TO tenant", "SET (without LOCAL)")]
    [InlineData("SET @total = 0; LISTEN orders", "LISTEN")]
    [InlineData("SET @total = 0; SELECT pg_advisory_lock(1)", "pg_advisory_lock")]
    [InlineData("SET @x = 1, @@SESSION.sql_mode = ''", "SET (without LOCAL)")]
    [InlineData("SET @x = 1, search_path = evil", "SET (without LOCAL)")]
    [InlineData("SET @x = IF(1, 2, 3), sql_mode = ''", "SET (without LOCAL)")]
    [InlineData("SET @x := 'a,b', @y = f(1, 2), SESSION sql_mode = ''", "SET (without LOCAL)")]
    [InlineData("SET @x = 1 /* ; */; SET ROLE admin", "SET (without LOCAL)")]
    [InlineData("SET @x = 1 /* it's */; SET ROLE 'admin'", "SET (without LOCAL)")]
    [InlineData("SET @x = 1 -- ;\\n; SET ROLE admin", "SET (without LOCAL)")]
    [InlineData("SET @x = 1; /* next */ SET ROLE admin", "SET (without LOCAL)")]
    public async Task CK0034_SessionState_Reports(string sql, string found)
    {
        var source = $$"""
            public class Repo
            {
                public void Run(DbConnection db) => {|#0:db.Execute("{{sql}}")|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0034PooledSessionAnalyzer>(source, Error("CK0034", 0, found));
    }

    // --- CK0015 secret-compare ---

    [Fact]
    public async Task CK0015_ErrorCode_Clean()
    {
        const string source = """
            using Npgsql;
            public static class LoginErrorCodes
            {
                public const string InvalidToken = "invalid_token";
                public const string ExpiredPassword = "EXPIRED-PASSWORD";
            }
            public class Login
            {
                public bool IsWrongPassword(PostgresException e) => e.SqlState == PostgresErrorCodes.InvalidPassword;
                public bool IsOther(PostgresException e) => !string.Equals(PostgresErrorCodes.InvalidPassword, e.SqlState);
                public bool IsToken(string code) => code == LoginErrorCodes.InvalidToken || code != LoginErrorCodes.ExpiredPassword;
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(source);
    }

    [Fact]
    public async Task CK0015_SecretBesideAnErrorCode_Reports()
    {
        const string source = """
            using Npgsql;
            public static class LoginErrorCodes
            {
                public const string AdminPassword = "hunter2-hunter2";
                public static readonly string ApiKey = "28P01";
                public const string ApiSecret = "ABCDE";
                public const string Password = "password";
                public const string InvalidSecret = "ABCDE";
                public const string Pin = "A1234";
            }
            public static class Defaults
            {
                public const string AdminPassword = "28P01";
                public const string InvalidPassword = "invalid_password";
            }
            public class Login
            {
                public bool HiddenInErrorCodes(string given) => {|#0:given == LoginErrorCodes.AdminPassword|};
                public bool NotConstant(string given) => {|#1:given == LoginErrorCodes.ApiKey|};
                public bool OtherType(string given) => {|#2:given == Defaults.AdminPassword|};
                public bool OtherTypeSameText(string given) => {|#3:given == Defaults.InvalidPassword|};
                public bool OtherSide(string apiKey) => {|#4:apiKey == PostgresErrorCodes.InvalidPassword|};
                public bool Letters(string given) => {|#5:given == LoginErrorCodes.ApiSecret|};
                public bool OwnName(string given) => {|#6:given == LoginErrorCodes.Password|};
                public bool LettersOfAnError(string given) => {|#7:given == LoginErrorCodes.InvalidSecret|};
                public bool Digits(string given) => {|#8:given == LoginErrorCodes.Pin|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(
            source,
            Error("CK0015", 0, "AdminPassword"),
            Error("CK0015", 1, "ApiKey"),
            Error("CK0015", 2, "AdminPassword"),
            Error("CK0015", 3, "InvalidPassword"),
            Error("CK0015", 4, "apiKey"),
            Error("CK0015", 5, "ApiSecret"),
            Error("CK0015", 6, "Password"),
            Error("CK0015", 7, "InvalidSecret"),
            Error("CK0015", 8, "Pin"));
    }

    // --- CK0017 outbound-deadline ---

    // A client has a deadline of 100 seconds unless someone switches it off.
    [Fact]
    public async Task CK0017_ClientWithTheDefaultDeadline_Clean()
    {
        const string source = """
            using System.Net.Http;
            using System.Threading.Tasks;
            public class Clients(HttpMessageHandler handler)
            {
                private readonly HttpClient _shared = new();
                public async Task<string> Read(string url)
                {
                    using var client = new HttpClient(handler);
                    return await client.GetStringAsync(url) + await _shared.GetStringAsync(url);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(source);
    }

    // Who switches the deadline off mostly gives each request one of its own. It counts where the same function shows it.
    [Fact]
    public async Task CK0017_SwitchedOffAndEachRequestEndsByItself_Clean()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading;
            using System.Threading.Tasks;
            public class Manifest
            {
                private readonly HttpClient _small = new();
                public async Task<string> Load(string url, CancellationToken token)
                {
                    using var limit = CancellationTokenSource.CreateLinkedTokenSource(token);
                    limit.CancelAfter(TimeSpan.FromSeconds(30));
                    using var client = new HttpClient();
                    client.Timeout = Timeout.InfiniteTimeSpan;
                    client.DefaultRequestHeaders.Add("Accept", "application/json");
                    return await client.GetStringAsync(url, limit.Token) + await _small.GetStringAsync(url);
                }
            }
            public class Storage
            {
                private readonly HttpClient _client = new() { Timeout = Timeout.InfiniteTimeSpan };
                public async Task<HttpResponseMessage> Save(HttpRequestMessage request)
                {
                    using var limit = new CancellationTokenSource(TimeSpan.FromMinutes(5));
                    return await _client.SendAsync(request, limit.Token);
                }

                public HttpResponseMessage Check(HttpRequestMessage request)
                {
                    using var limit = new CancellationTokenSource(5000);
                    return _client.Send(request, limit.Token);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(source);
    }

    // A caller, a field, another class or a branch may set a limit, and nothing here shows that it does.
    [Fact]
    public async Task CK0017_SwitchedOffAndTheLimitIsNotShown_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading;
            using System.Threading.Tasks;
            public class TokenOfTheCaller
            {
                private readonly HttpClient _client = {|#0:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public Task<HttpResponseMessage> List(string url, CancellationToken token) => _client.GetAsync(url, token);
            }
            public class Linked
            {
                private readonly HttpClient _client = {|#1:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<HttpResponseMessage> List(string url, CancellationToken token)
                {
                    using var both = CancellationTokenSource.CreateLinkedTokenSource(token);
                    return await _client.GetAsync(url, both.Token);
                }
            }
            public class SourceInAField
            {
                private readonly CancellationTokenSource _stop = new();
                private readonly HttpClient _client = {|#2:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public Task<HttpResponseMessage> List(string url) => _client.GetAsync(url, _stop.Token);
            }
            public class SendWithoutWaiting
            {
                public HttpResponseMessage Check(HttpRequestMessage request)
                {
                    using var client = {|#3:new HttpClient { Timeout = Timeout.InfiniteTimeSpan }|};
                    return client.Send(request);
                }
            }
            public class LimitThatNeverEnds
            {
                public async Task<string> Load(string url, bool isShort)
                {
                    using var never = new CancellationTokenSource(Timeout.InfiniteTimeSpan);
                    using var maybe = new CancellationTokenSource();
                    if (isShort)
                    {
                        maybe.CancelAfter(1000);
                    }

                    using var first = {|#4:new HttpClient { Timeout = Timeout.InfiniteTimeSpan }|};
                    using var second = {|#5:new HttpClient { Timeout = Timeout.InfiniteTimeSpan }|};
                    return await first.GetStringAsync(url, never.Token) + await second.GetStringAsync(url, maybe.Token);
                }
            }
            public static class Shared
            {
                public static readonly HttpClient Client = {|#6:new() { Timeout = Timeout.InfiniteTimeSpan }|};
            }
            public abstract class Base
            {
                protected HttpClient Client { get; } = {|#7:new() { Timeout = Timeout.InfiniteTimeSpan }|};
            }
            public class HandsItOn
            {
                private readonly HttpClient _client = {|#8:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<string> Load(string url)
                {
                    using var limit = new CancellationTokenSource(5000);
                    return await _client.GetStringAsync(url, limit.Token) + await Read(_client, url);
                }

                private static Task<string> Read(HttpClient client, string url) => client.GetStringAsync(url);
            }
            public static class Registration
            {
                public static void Add(Action<Action<HttpClient>> configure) => configure(client => {|#9:client.Timeout = Timeout.InfiniteTimeSpan|});
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(
            source,
            Warning("CK0017", 0, "HttpClient"),
            Warning("CK0017", 1, "HttpClient"),
            Warning("CK0017", 2, "HttpClient"),
            Warning("CK0017", 3, "HttpClient"),
            Warning("CK0017", 4, "HttpClient"),
            Warning("CK0017", 5, "HttpClient"),
            Warning("CK0017", 6, "HttpClient"),
            Warning("CK0017", 7, "HttpClient"),
            Warning("CK0017", 8, "HttpClient"),
            Warning("CK0017", 9, "HttpClient.Timeout"));
    }

    [Fact]
    public async Task CK0017_SwitchedOffWhereARequestCanHang_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Net.Http.Json;
            using System.Threading;
            using System.Threading.Tasks;
            public class OneWithoutAToken
            {
                private readonly HttpClient _client = {|#0:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public async Task<HttpResponseMessage> List(string url)
                {
                    using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(30));
                    return await _client.GetAsync(url, limit.Token);
                }

                public Task<HttpResponseMessage> Delete(string url) => _client.DeleteAsync(url);
            }
            public class TokenOfTheVisitor
            {
                private readonly HttpClient _client = {|#1:new() { Timeout = Timeout.InfiniteTimeSpan }|};
                public Task<HttpResponseMessage> List(HttpContext context, string url) => _client.GetAsync(url, context.RequestAborted);
            }
            public class DeadlineOnSomethingElse
            {
                public async Task<string> Restart(string url, Task stopped)
                {
                    using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(5));
                    using var stop = new CancellationTokenSource();
                    await stopped.WaitAsync(limit.Token);
                    using var client = {|#2:new HttpClient { Timeout = Timeout.InfiniteTimeSpan }|};
                    return await client.GetStringAsync(url, stop.Token);
                }
            }
            public class SetInTheConstructor
            {
                private readonly HttpClient _client;
                public SetInTheConstructor()
                {
                    var client = new HttpClient();
                    {|#3:client.Timeout = Timeout.InfiniteTimeSpan|};
                    _client = client;
                }

                public Task<string?> Load(string url) => _client.GetFromJsonAsync<string>(url);
                public Task<string> Text(string url) => _client.GetStringAsync(url, CancellationToken.None);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0017OutboundDeadlineAnalyzer>(
            source,
            Warning("CK0017", 0, "HttpClient"),
            Warning("CK0017", 1, "HttpClient"),
            Warning("CK0017", 2, "HttpClient"),
            Warning("CK0017", 3, "HttpClient.Timeout"));
    }

    // --- CK0028 failable-tests ---

    // Such a test fails when its last call throws, and the call has no answer that someone could check.
    [Fact]
    public async Task CK0028_TestThatEndsInACallWithoutAnAnswer_Clean()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            public class Queue : IDisposable
            {
                public Task StopAsync() => Task.CompletedTask;
                public void Dispose() { }
                public void Validate(string schedule, TimeSpan shortest) { }
            }
            public class QueueTests
            {
                [Fact]
                public async Task StoppingTwiceIsSafe()
                {
                    var queue = new Queue();
                    await queue.StopAsync();
                    await queue.StopAsync();
                }

                [Fact]
                public void DisposesTwice()
                {
                    var queue = new Queue();
                    queue.Dispose();
                    queue.Dispose();
                }

                [Fact]
                public void DisposesInsideAnother()
                {
                    using (new Queue())
                    {
                        new Queue().Dispose();
                    }
                }

                [Fact]
                public Task Stops() => new Queue().StopAsync();

                [Fact]
                public void AcceptsASchedule() => new Queue().Validate("0 3 * * *", TimeSpan.FromMinutes(15));
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    // `Assert.Ignore` skips a test and checks nothing, so it is neither a check nor the code that the test runs.
    [Fact]
    public async Task CK0028_SkippedTest_ReportsOnlyWithoutCode()
    {
        const string source = """
            namespace NUnit.Framework
            {
                public static class Assert
                {
                    public static void Ignore(string message) { }
                    public static void Pass() { }
                }
            }
            public static class Linker
            {
                public static void Link(string path) => System.IO.File.ResolveLinkTarget(path, false);
            }
            public class LinkTests
            {
                [Fact]
                public void Links()
                {
                    if (System.OperatingSystem.IsWindows())
                    {
                        NUnit.Framework.Assert.Ignore("A link needs extra rights there");
                    }

                    Linker.Link("shop");
                }

                [Fact]
                public void {|#0:Later|}() => NUnit.Framework.Assert.Ignore("later");

                [Fact]
                public void {|#1:Passes|}() => NUnit.Framework.Assert.Pass();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Later", "contains no assertion"),
            Warning("CK0028", 1, "Passes", "contains no assertion"));
    }

    [Fact]
    public async Task CK0028_AssertionOfPlaywright_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using static Microsoft.Playwright.Assertions;
            namespace Microsoft.Playwright
            {
                public interface ILocator;
                public interface ILocatorAssertions { Task ToBeVisibleAsync(object? options = null); }
                public static class Assertions { public static ILocatorAssertions Expect(ILocator locator) => null!; }
            }
            public class PageTests
            {
                private static readonly Microsoft.Playwright.ILocator Title = null!;

                [Fact]
                public async Task ShowsTheTitle() => await Expect(Title).ToBeVisibleAsync();

                [Fact]
                public void {|#0:ChecksNothing|}() => Expect(Title);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source, Warning("CK0028", 0, "ChecksNothing", "contains no assertion"));
    }

    // NUnit 4 moved them: https://docs.nunit.org/articles/nunit/release-notes/Nunit4.0-MigrationGuide.html
    [Fact]
    public async Task CK0028_LegacyAssertionOfNUnit_Clean()
    {
        const string source = """
            namespace NUnit.Framework.Legacy
            {
                public static class CollectionAssert { public static void IsEmpty(int[] collection) { } }
                public static class StringAssert { public static void Contains(string expected, string actual) { } }
            }
            public class RowTests
            {
                private static int[] Rows() => [];

                [Fact]
                public void Rows_AreGone() => NUnit.Framework.Legacy.CollectionAssert.IsEmpty(Rows());

                [Fact]
                public void Row_HasText() => NUnit.Framework.Legacy.StringAssert.Contains("a", Rows().ToString()!);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(source);
    }

    [Fact]
    public async Task CK0028_TestWithoutItsCheck_Reports()
    {
        const string source = """
            using System;
            using System.Threading;
            using System.Threading.Tasks;
            public class Shop : IDisposable
            {
                public int Count => 3;
                public int Total(int price) => price * 2;
                public Task OpenAsync() => Task.CompletedTask;
                public void Open() { }
                public void Dispose() { }
            }
            public class ShopTests
            {
                private static void Print(Shop shop) { }

                [Fact]
                public void {|#0:KeepsTheAnswer|}() { var total = new Shop().Total(3); }

                [Fact]
                public void {|#1:DropsTheAnswer|}() { _ = new Shop().Count; }

                [Fact]
                public void {|#2:StartsATask|}() { new Shop().OpenAsync(); }

                [Fact]
                public async Task {|#3:Waits|}() { new Shop().Open(); await Task.Delay(1000).ConfigureAwait(false); }

                [Fact]
                public void {|#4:WaitsInside|}() { using (var shop = new Shop()) { shop.Open(); Thread.Sleep(1000); } }

                [Fact]
                public async Task {|#5:WaitsFirst|}() { var shop = new Shop(); await Task.Delay(1000); shop.Open(); }

                [Fact]
                public void {|#6:DropsAnError|}() { try { new Shop().Open(); } catch (InvalidOperationException) { } }

                [Fact]
                public void {|#7:DropsEveryError|}() { var shop = new Shop(); try { shop.Open(); } catch { } shop.Dispose(); }

                [Fact]
                public void {|#8:NeverCallsIt|}() { Action open = () => new Shop().Open(); }

                [Fact]
                public void {|#9:Prints|}() { Console.WriteLine(new Shop().Total(3)); }

                [Fact]
                public void {|#10:OnlyPrints|}() { var shop = new Shop(); shop.Open(); Print(shop); }

                [Fact]
                public void {|#11:AsksNoSubstitute|}()
                {
                    var disposable = NSubstitute.Substitute.For<IDisposable>();
                    new Shop().Open();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "KeepsTheAnswer", "contains no assertion"),
            Warning("CK0028", 1, "DropsTheAnswer", "contains no assertion"),
            Warning("CK0028", 2, "StartsATask", "contains no assertion"),
            Warning("CK0028", 3, "Waits", "contains no assertion"),
            Warning("CK0028", 4, "WaitsInside", "contains no assertion"),
            Warning("CK0028", 5, "WaitsFirst", "contains no assertion"),
            Warning("CK0028", 6, "DropsAnError", "contains no assertion"),
            Warning("CK0028", 7, "DropsEveryError", "contains no assertion"),
            Warning("CK0028", 8, "NeverCallsIt", "contains no assertion"),
            Warning("CK0028", 9, "Prints", "contains no assertion"),
            Warning("CK0028", 10, "OnlyPrints", "contains no assertion"),
            Warning("CK0028", 11, "AsksNoSubstitute", "contains no assertion"));
    }

    // --- CK0029 test-clock ---

    [Fact]
    public async Task CK0029_PollThatReadsSomethingElse_Clean()
    {
        const string source = """
            using System;
            using System.Diagnostics;
            using System.Threading;
            using System.Threading.Tasks;
            public class JobTests
            {
                private static int s_started;
                private static int? Find() => s_started;

                [Fact]
                public async Task WaitsForAField()
                {
                    var work = Task.Run(() => Interlocked.Increment(ref s_started));
                    var watch = Stopwatch.StartNew();
                    while (s_started == 0 && watch.Elapsed < TimeSpan.FromSeconds(30) && !work.IsCompleted)
                    {
                        await Task.Delay(50);
                    }

                    Assert.Equal(1, s_started);
                }

                [Fact]
                public async Task WaitsForATask()
                {
                    var work = Task.Run(() => s_started = 1);
                    while (!work.IsCompleted)
                    {
                        await Task.Delay(50);
                    }

                    Assert.Equal(1, s_started);
                }

                [Fact]
                public async Task WaitsForAnAnswer()
                {
                    var found = Find();
                    while (found == null)
                    {
                        await Task.Delay(50);
                        found = Find();
                    }

                    Assert.NotNull(found);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(source);
    }

    [Fact]
    public async Task CK0029_LoopThatOnlyCountsOrReadsTheClock_Reports()
    {
        const string source = """
            using System;
            using System.Diagnostics;
            using System.Threading.Tasks;
            public class JobTests
            {
                private int _turns;
                private DateTime _end;
                private void Next() => _turns++;

                [Fact]
                public async Task Loops()
                {
                    var turns = 0;
                    while (turns < 5)
                    {
                        turns++;
                        await {|#0:Task.Delay(50)|};
                    }

                    while (_turns < 5)
                    {
                        _turns++;
                        await {|#1:Task.Delay(50)|};
                    }

                    var watch = Stopwatch.StartNew();
                    while (watch.Elapsed < TimeSpan.FromSeconds(1))
                    {
                        await {|#2:Task.Delay(50)|};
                    }

                    var now = DateTime.UtcNow;
                    var end = now.AddSeconds(1);
                    while (now < end)
                    {
                        await {|#3:Task.Delay(50)|};
                        now = DateTime.UtcNow;
                    }

                    while (_turns != 9)
                    {
                        Next();
                        await {|#4:Task.Delay(50)|};
                    }

                    _end = DateTime.UtcNow.AddSeconds(1);
                    while (DateTime.UtcNow < _end)
                    {
                        await {|#5:Task.Delay(50)|};
                    }

                    var rows = new[] { 1, 2, 3 };
                    while (turns < rows.Length)
                    {
                        turns++;
                        await {|#6:Task.Delay(50)|};
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(
            source,
            Warning("CK0029", 0, "Task.Delay"),
            Warning("CK0029", 1, "Task.Delay"),
            Warning("CK0029", 2, "Task.Delay"),
            Warning("CK0029", 3, "Task.Delay"),
            Warning("CK0029", 4, "Task.Delay"),
            Warning("CK0029", 5, "Task.Delay"),
            Warning("CK0029", 6, "Task.Delay"));
    }

    [Fact]
    public async Task CK0029_LimitOfARace_Clean()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            public class ServerTests
            {
                [Fact]
                public async Task EndsInTime()
                {
                    var work = Task.Run(() => 1);
                    var limit = Task.Delay(TimeSpan.FromSeconds(30));
                    Assert.Same(work, await Task.WhenAny(work, limit));

                    var other = Task.Delay(TimeSpan.FromSeconds(30));
                    var first = await Task.WhenAny(other, work);
                    Assert.NotSame(other, first);
                    Assert.False(first == other);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(source);
    }

    [Fact]
    public async Task CK0029_WaitWithATokenOrInALocal_Reports()
    {
        const string source = """
            using System;
            using System.Threading;
            using System.Threading.Tasks;
            public class ServerTests
            {
                [Fact]
                public async Task Stops()
                {
                    using var stop = new CancellationTokenSource();
                    await {|#0:Task.Delay(500, stop.Token)|};
                    var pause = {|#1:Task.Delay(500)|};
                    await pause;
                    Task[] both = [Task.CompletedTask, {|#2:Task.Delay(2000)|}];
                    await Task.WhenAll(both);

                    stop.CancelAfter(3000);
                    await {|#3:Task.Delay(Timeout.Infinite, stop.Token)|};

                    var first = {|#4:Task.Delay(1000)|};
                    var second = {|#5:Task.Delay(2000)|};
                    await Task.WhenAny(first, second);

                    var work = Task.Run(() => 1);
                    var limit = {|#6:Task.Delay(1000)|};
                    await limit;
                    await Task.WhenAny(work, limit);

                    var last = {|#7:Task.Delay(1000)|};
                    await Task.WhenAny(work, last);
                    await Task.WhenAll(work, last);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0029TestClockAnalyzer>(
            source,
            Warning("CK0029", 0, "Task.Delay"),
            Warning("CK0029", 1, "Task.Delay"),
            Warning("CK0029", 2, "Task.Delay"),
            Warning("CK0029", 3, "Task.Delay"),
            Warning("CK0029", 4, "Task.Delay"),
            Warning("CK0029", 5, "Task.Delay"),
            Warning("CK0029", 6, "Task.Delay"),
            Warning("CK0029", 7, "Task.Delay"));
    }

    // --- CK0015 secret-compare ---

    // `"Authorization"` is the name of a header, and no secret.
    [Fact]
    public async Task CK0015_ConstantThatIsItsOwnName_Clean()
    {
        const string source = """
            public static class KnownHeaders
            {
                public const string Authorization = "Authorization";
            }
            public class Checks
            {
                public static bool IsAuthorization(string header) => header == KnownHeaders.Authorization;
                public static bool IsAlsoAuthorization(string header) => string.Equals(header, KnownHeaders.Authorization);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(source);
    }

    [Fact]
    public async Task CK0015_ConstantOrNameThatDecidesWhoComesIn_Reports()
    {
        const string source = """
            public static class Keys
            {
                public const string AdminPassword = "letmein-2024";
                public const string ApiKey = "key-1";
            }
            public record Parameter(string Name, string Value);
            public static class Checks
            {
                public static bool IsAdmin(string given) => {|#0:given == Keys.AdminPassword|};
                public static bool IsAllowed(string key) => {|#1:key == Keys.ApiKey|};
                public static bool IsSame(string name, string token) => {|#2:name == token|};
                public static bool HasValue(Parameter parameter) => {|#3:parameter.Value == Keys.ApiKey|};
                public static bool IsAdminByName(string givenName) => {|#4:givenName == Keys.AdminPassword|};
                public static bool IsKeyOfType(string keyType) => {|#5:keyType == Keys.ApiKey|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0015SecretCompareAnalyzer>(
            source,
            Error("CK0015", 0, "AdminPassword"),
            Error("CK0015", 1, "ApiKey"),
            Error("CK0015", 2, "token"),
            Error("CK0015", 3, "ApiKey"),
            Error("CK0015", 4, "AdminPassword"),
            Error("CK0015", 5, "ApiKey"));
    }

    // --- CK0010 check-answer ---

    // `Received()` checks that the code under test made the call; the answer comes from the substitute and means nothing.
    [Fact]
    public async Task CK0010_CallThatASubstituteChecks_Clean()
    {
        const string source = """
            using System.Threading.Tasks;
            using NSubstitute;
            public interface ILogin
            {
                Task<bool> VerifyOtpAsync(string code);
                bool Authorize(string user);
            }
            public class LoginTests
            {
                private readonly ILogin _login = Substitute.For<ILogin>();

                [Fact]
                public async Task Checks()
                {
                    await _login.Received(1).VerifyOtpAsync("1");
                    await _login.DidNotReceiveWithAnyArgs().VerifyOtpAsync("2");
                    _login.DidNotReceive().Authorize("ada");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0010CheckAnswerAnalyzer>(source);
    }

    [Fact]
    public async Task CK0010_CallOnAnythingElse_Reports()
    {
        const string source = """
            using System.Threading.Tasks;
            public interface ILogin
            {
                ILogin Received(int times);
                Task<bool> VerifyOtpAsync(string code);
            }
            public class Orders(ILogin login)
            {
                public async Task Pay(string code)
                {
                    await {|#0:login.VerifyOtpAsync(code)|};
                    await {|#1:login.Received(1).VerifyOtpAsync(code)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0010CheckAnswerAnalyzer>(
            source,
            Error("CK0010", 0, "VerifyOtpAsync"),
            Error("CK0010", 1, "VerifyOtpAsync"));
    }

    // --- CK0032 transaction-handle ---

    [Fact]
    public async Task CK0032_CommandHelperThatTakesTheTransaction_Clean()
    {
        const string source = """
            using System.Data;
            public static class Commands
            {
                public static IDbCommand CreateCommand(this IDbConnection connection, IDbTransaction transaction, string text = "")
                {
                    var command = connection.CreateCommand();
                    command.Transaction = transaction;
                    command.CommandText = text;
                    return command;
                }
            }
            public class Backups(IDbConnection connection)
            {
                public void Rename()
                {
                    using var transaction = connection.BeginTransaction();
                    using (var command = connection.CreateCommand(transaction, "UPDATE backup SET name = 'a' WHERE id = 1"))
                    {
                        command.ExecuteNonQuery();
                    }

                    transaction.Commit();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(source);
    }

    [Fact]
    public async Task CK0032_CommandHelperWithoutTheTransaction_Reports()
    {
        const string source = """
            using System.Data;
            public static class Commands
            {
                public static IDbCommand CreateCommand(this IDbConnection connection, IDbTransaction? transaction, string text) => connection.CreateCommand();
            }
            public class Backups(IDbConnection connection)
            {
                public void Rename()
                {
                    using var transaction = connection.BeginTransaction();
                    using var command = {|#0:connection.CreateCommand(null, "UPDATE backup SET name = 'a' WHERE id = 1")|};
                    command.ExecuteNonQuery();
                    transaction.Commit();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0032TransactionHandleAnalyzer>(
            source,
            Error("CK0032", 0, "CreateCommand"));
    }

    // --- CK0001 sql-text ---

    // The text is the name of a procedure, and only the constructor sets each part of it.
    [Fact]
    public async Task CK0001_StoredProcedureNamedByTheClassItself_Clean()
    {
        const string source = """
            using System.Data;
            using System.Threading.Tasks;
            public abstract class Repository<T>
            {
                private readonly IDbConnection db;
                protected Repository(IDbConnection db, string? schema = null)
                {
                    this.db = db;
                    if (schema != null)
                    {
                        Schema = schema;
                    }
                }

                protected string Schema { get; private set; } = "dbo";
                protected string Table { get; private set; } = typeof(T).Name;

                public Task Update(int id) =>
                    db.ExecuteAsync($"[{Schema}].[{Table}_Update]", new { id }, commandType: CommandType.StoredProcedure);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0001_StoredProcedureNamedFromOutside_Reports()
    {
        const string source = """
            using System.Data;
            using System.Threading.Tasks;
            public class Repository(IDbConnection db, HttpContext context)
            {
                public string Table { get; set; } = "User";
                protected string Schema { get; private set; } = "dbo";

                public Task Run(string name) =>
                    {|#0:db.ExecuteAsync($"[{Schema}].[{name}]", commandType: CommandType.StoredProcedure)|};

                public Task Read() =>
                    {|#1:db.ExecuteAsync($"[{Schema}].[{Table}_Read]", commandType: CommandType.StoredProcedure)|};

                public Task Delete() =>
                    {|#2:db.ExecuteAsync($"DELETE FROM [{Schema}].[User] WHERE id = 1", commandType: CommandType.Text)|};

                public Task Guess(CommandType kind) =>
                    {|#3:db.ExecuteAsync($"[{Schema}].[User_Read]", commandType: kind)|};

                private string Tenant => context.Request.Query["tenant"].ToString();
                public Task Count() =>
                    {|#4:db.ExecuteAsync($"[{Tenant}].[User_Count]", commandType: CommandType.StoredProcedure)|};
            }
            public class FilledLater
            {
                private readonly IDbConnection db;
                private readonly string name;
                public FilledLater(IDbConnection db, HttpRequest request)
                {
                    this.db = db;
                    name = request.Query["procedure"].ToString();
                    Kind = request.Query["kind"].ToString();
                }

                public string Schema { get; private set; } = "dbo";
                public string Kind { get; private set; }
                protected string Table { get; set; } = "User";
                public void Use(string schema) => Schema = schema;

                public Task Field() => {|#5:db.ExecuteAsync($"[dbo].[{name}]", commandType: CommandType.StoredProcedure)|};
                public Task Request() => {|#6:db.ExecuteAsync($"[dbo].[{Kind}]", commandType: CommandType.StoredProcedure)|};
                public Task Method() => {|#7:db.ExecuteAsync($"[{Schema}].[User_Read]", commandType: CommandType.StoredProcedure)|};
                public Task Subclass() => {|#8:db.ExecuteAsync($"[dbo].[{Table}]", commandType: CommandType.StoredProcedure)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(
            source,
            Error("CK0001", 0, "ExecuteAsync"),
            Error("CK0001", 1, "ExecuteAsync"),
            Error("CK0001", 2, "ExecuteAsync"),
            Error("CK0001", 3, "ExecuteAsync"),
            Error("CK0001", 4, "ExecuteAsync"),
            Error("CK0001", 5, "ExecuteAsync"),
            Error("CK0001", 6, "ExecuteAsync"),
            Error("CK0001", 7, "ExecuteAsync"),
            Error("CK0001", 8, "ExecuteAsync"));
    }

    // --- Rules that leave test code out ---

    private const string DatabaseQueries = """
        public class {NAME}(System.Data.IDbConnection db)
        {
            {TEST}
            public void Reset(string name)
            {
                {|#0:db.Execute($"CREATE DATABASE {name}")|};
                {|#1:db.Execute("DELETE FROM orders")|};
            }
        }
        """;

    // A class can hold a self test and run in production.
    [Fact]
    public async Task CK0001AndCK0031_ClassThatHoldsATest_Reports()
    {
        var source = DatabaseQueries.Replace("{NAME}", "Database").Replace("{TEST}", "[Fact] public void Works() => Reset(\"a\");");

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source.Replace("{|#1:", "").Replace("orders\")|}", "orders\")"), Error("CK0001", 0, "Execute"));
        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source.Replace("{|#0:", "").Replace("{name}\")|}", "{name}\")"), Error("CK0031", 1, "Execute"));
    }

    // The results of a laboratory, and no test.
    [Fact]
    public async Task CK0001AndCK0031_ClassNamedLikeATest_Reports()
    {
        var source = DatabaseQueries.Replace("{NAME}", "LabTests").Replace("{TEST}", "");

        await AnalyzerTestHelper.VerifyAsync<CK0001SqlTextAnalyzer>(source.Replace("{|#1:", "").Replace("orders\")|}", "orders\")"), Error("CK0001", 0, "Execute"));
        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(source.Replace("{|#0:", "").Replace("{name}\")|}", "{name}\")"), Error("CK0031", 1, "Execute"));
    }

    // A company that tests blood names its service like this.
    [Fact]
    public async Task CK0001AndCK0031_ProjectNamedLikeATest_Reports()
    {
        var source = DatabaseQueries.Replace("{NAME}", "Results").Replace("{TEST}", "");

        await AnalyzerTestHelper.VerifyFileAsync<CK0001SqlTextAnalyzer>(
            "Blood.Test", "/0/Results.cs", source.Replace("{|#1:", "").Replace("orders\")|}", "orders\")"), Error("CK0001", 0, "Execute"));
        await AnalyzerTestHelper.VerifyFileAsync<CK0031WriteNeedsWhereAnalyzer>(
            "Blood.Test", "/0/Results.cs", source.Replace("{|#0:", "").Replace("{name}\")|}", "{name}\")"), Error("CK0031", 1, "Execute"));
    }

    [Fact]
    public async Task CK0025_TestThatSendsNothing_Clean()
    {
        const string source = """
            using System;
            using System.Net;
            using System.Net.Http;
            using System.Threading.Tasks;
            public class ProxyTests
            {
                [Fact]
                public void Bypasses()
                {
                    var proxy = new WebProxy();
                    Assert.False(proxy.IsBypassed(new Uri("http://nas.shop.net:8080")));
                    Assert.Equal(new Uri("http://shop.net/"), new Uri("http://shop.net"));
                    Assert.Null(new CredentialCache().GetCredential(new Uri("http://shop.net"), "Basic"));
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(source);
    }

    [Fact]
    public async Task CK0025_TestThatSendsToARealHost_Reports()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading.Tasks;
            public class StagingTests
            {
                [Fact]
                public async Task SignsIn()
                {
                    using var client = new HttpClient();
                    var address = new Uri({|#0:"http://staging.shop.net/login"|});
                    await client.PostAsync(address, new StringContent("password=1"));
                    await client.GetStringAsync({|#1:"http://staging.shop.net/orders"|});
                    await Assert.ThrowsAsync<HttpRequestException>(() => client.GetStringAsync({|#3:"http://staging.shop.net/admin"|}));
                    await client.GetStringAsync({|#6:"http://example.com/orders"|});
                    await client.GetStringAsync(new System.Net.WebProxy().GetProxy(new Uri({|#7:"http://staging.shop.net/price"|})));
                }
            }
            public class ClientTests
            {
                private readonly HttpClient client = new() { BaseAddress = new Uri({|#4:"http://staging.shop.net"|}) };

                [Fact]
                public Task Reads() => client.GetStringAsync("/orders");

                [Fact]
                public void SignsIn() => new Shop(new Uri({|#5:"http://staging.shop.net"|})).SignIn("password=1");
            }
            public class Shop(Uri address)
            {
                public void SignIn(string form) => new HttpClient { BaseAddress = address }.PostAsync("/login", new StringContent(form)).Wait();
            }
            public class LabTests
            {
                public Uri Address { get; } = new Uri({|#2:"http://lab.example.com/results"|});
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(
            source,
            Warning("CK0025", 0, "http://staging.shop.net/login"),
            Warning("CK0025", 1, "http://staging.shop.net/orders"),
            Warning("CK0025", 2, "http://lab.example.com/results"),
            Warning("CK0025", 3, "http://staging.shop.net/admin"),
            Warning("CK0025", 4, "http://staging.shop.net"),
            Warning("CK0025", 5, "http://staging.shop.net"),
            Warning("CK0025", 6, "http://example.com/orders"),
            Warning("CK0025", 7, "http://staging.shop.net/price"));
    }

    // --- CK0025 plain-http ---

    // Tor encrypts the whole way to an onion service.
    [Fact]
    public async Task CK0025_OnionService_CleanOnlyAsTheLastPartOfTheHost()
    {
        const string source = """
            using System;
            public class Nodes
            {
                public Uri Onion { get; } = new Uri("http://explorerzydxu5ecjrkwceayqybizmpjjznk5izmitf2modhcusuqlid.onion/tx");
                public Uri Gateway { get; } = new Uri({|#0:"http://explorer.onion.example.com/tx"|});
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0025PlainHttpAnalyzer>(source, Warning("CK0025", 0, "http://explorer.onion.example.com/tx"));
    }

    // --- CK0030 select-columns ---

    // EF Core needs each column of the entity, and `TOP 0` copies the shape of a table without a row.
    [Fact]
    public async Task CK0030_QueryThatNeedsEachColumnOrNoRow_Clean()
    {
        const string source = """
            using System.Linq;
            using System.Threading.Tasks;
            public class Dog { public int Id { get; set; } }
            public class Shop : DbContext
            {
                public DbSet<Dog> Dogs => Set<Dog>();
                public Task<Dog[]> Locked(int id) => Dogs.FromSqlInterpolated($"SELECT * FROM dogs WHERE id = {id} FOR UPDATE").ToArrayAsync();
                public Task<Dog[]> Raw() => Dogs.FromSqlRaw("SELECT * FROM dogs").ToArrayAsync();
                public Task<Dog[]> Plain(int id) => Dogs.FromSql($"SELECT * FROM dogs WHERE id = {id}").ToArrayAsync();
            }
            public class Copies(DbConnection db)
            {
                public Task Shape() => db.ExecuteAsync("SELECT TOP 0 * INTO #TempDogs FROM [dbo].[Dogs]");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(source);
    }

    [Fact]
    public async Task CK0030_QueryThatReadsRows_Reports()
    {
        const string source = """
            using System.Linq;
            using System.Threading.Tasks;
            public record Dog(int Id);
            public class Shop : DbContext
            {
                public Task<Dog[]> Read() => {|#0:Database.SqlQuery<Dog>($"SELECT * FROM dogs")|}.ToArrayAsync();
            }
            public class Owner { public int Id { get; set; } }
            public class Kennel : DbContext
            {
                public DbSet<Owner> Owners => Set<Owner>();
                public Task<Owner[]> Joined() => {|#3:Owners.FromSqlRaw("SELECT o.*, k.* FROM owners o JOIN keys k ON k.owner_id = o.id")|}.ToArrayAsync();
                public Task<Owner[]> Star() => {|#4:Owners.FromSqlRaw("SELECT * FROM owners JOIN keys ON keys.owner_id = owners.id")|}.ToArrayAsync();
                public Task<Owner[]> Comma() => {|#5:Owners.FromSqlRaw("SELECT * FROM owners, keys")|}.ToArrayAsync();
            }
            public class Copies(DbConnection db)
            {
                public Task Shape() => {|#1:db.ExecuteAsync("SELECT TOP 1 * INTO #TempDogs FROM [dbo].[Dogs]")|};
                public Task Both() => {|#2:db.ExecuteAsync("SELECT TOP 0 * INTO #TempDogs FROM dogs; SELECT * FROM dogs")|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0030SelectColumnsAnalyzer>(
            source,
            Warning("CK0030", 0, "SELECT * FROM dogs"),
            Warning("CK0030", 1, "SELECT TOP 1 * INTO #TempDogs FROM [dbo].[Dogs]"),
            Warning("CK0030", 2, "SELECT TOP 0 * INTO #TempDogs FROM dogs; SELECT * FROM dogs"),
            Warning("CK0030", 3, "SELECT o.*, k.* FROM owners o JOIN keys k ON k.owner_id = o.id"),
            Warning("CK0030", 4, "SELECT * FROM owners JOIN keys ON keys.owner_id = owners.id"),
            Warning("CK0030", 5, "SELECT * FROM owners, keys"));
    }

    // --- CK0031 write-needs-where ---

    private const string OrderFilters = """
        using System;
        using System.Linq;
        using System.Linq.Expressions;
        using System.Threading.Tasks;
        public class Order { public int Id { get; set; } }
        public class Shop : DbContext { public DbSet<Order> Orders => Set<Order>(); }
        public static class Filters
        {
            public static IQueryable<T> WhereAnyOf<T>(this IQueryable<T> query, int[] ids, Expression<Func<T, int>> key) => query;
            public static IQueryable<T> WhereIf<T>(this IQueryable<T> query, bool condition, Expression<Func<T, bool>> filter) => condition ? query.Where(filter) : query;
            public static IQueryable<Order> WhereOwner(this IQueryable<Order> query, int? owner) => owner == null ? query : query.Where(order => order.Id == owner);
            public static IQueryable<T> Tagged<T>(this IQueryable<T> query) => query.TagWith("orders");
            public static IQueryable<Order> WhereVisible(this IQueryable<Order> query, string role) => role == "admin" ? query : query.Where(order => order.Id > 0);
            public static IQueryable<T> WhereIfAny<T>(this IQueryable<T> query, int[] ids, Expression<Func<T, int>> key) => ids.Length == 0 ? query : query.WhereAnyOf(ids, key);
        }

        """;

    [Fact]
    public async Task CK0031_FilterOfTheProject_Reports()
    {
        const string source = OrderFilters + """
            public class Cleaner(Shop shop)
            {
                public Task<int> Delete(int[] ids) => {|#5:shop.Orders.WhereAnyOf(ids, order => order.Id).ExecuteDeleteAsync()|};
                public Task<int> Maybe(int? id) => {|#0:shop.Orders.WhereIf(id != null, order => order.Id == id).ExecuteDeleteAsync()|};
                public Task<int> All() => {|#1:shop.Orders.Tagged().ExecuteDeleteAsync()|};
                public Task<int> Owned(int? owner) => {|#2:shop.Orders.WhereOwner(owner).ExecuteDeleteAsync()|};
                public Task<int> Visible(string role) => {|#3:shop.Orders.WhereVisible(role).ExecuteDeleteAsync()|};
                public Task<int> Some(int[] ids) => {|#4:shop.Orders.WhereIfAny(ids, order => order.Id).ExecuteDeleteAsync()|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0031WriteNeedsWhereAnalyzer>(
            source,
            Error("CK0031", 0, "ExecuteDeleteAsync"),
            Error("CK0031", 1, "ExecuteDeleteAsync"),
            Error("CK0031", 2, "ExecuteDeleteAsync"),
            Error("CK0031", 3, "ExecuteDeleteAsync"),
            Error("CK0031", 4, "ExecuteDeleteAsync"),
            Error("CK0031", 5, "ExecuteDeleteAsync"));
    }

    // --- CK0021 known-origin ---

    // The second round of the loop can take the other branch.
    [Fact]
    public async Task CK0021_OppositeBranchesInALoop_Reports()
    {
        const string source = """
            public class Policies
            {
                public CorsPolicy Create(string[] hosts)
                {
                    var builder = new CorsPolicyBuilder();
                    foreach (var host in hosts)
                    {
                        if (host == "*")
                        {
                            {|#0:builder.AllowAnyOrigin()|};
                        }
                        else
                        {
                            builder.AllowCredentials();
                        }
                    }

                    return builder.Build();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0021KnownOriginAnalyzer>(source, Error("CK0021", 0, "AllowAnyOrigin().AllowCredentials()"));
    }

    [Fact]
    public async Task CK0021_CredentialsAfterTheBranch_Reports()
    {
        const string source = """
            public class Policies
            {
                public CorsPolicy Create(string[] hosts)
                {
                    var builder = new CorsPolicyBuilder();
                    if (hosts.Length == 0)
                    {
                        {|#0:builder.AllowAnyOrigin()|};
                    }
                    else
                    {
                        builder.WithOrigins(hosts).AllowCredentials();
                    }

                    builder.AllowCredentials();
                    return builder.Build();
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0021KnownOriginAnalyzer>(source, Error("CK0021", 0, "AllowAnyOrigin().AllowCredentials()"));
    }

    // --- CK0006 error-text ---

    [Fact]
    public async Task CK0006_ErrorTextOnlyInDevelopment_Clean()
    {
        const string source = """
            using System;
            using System.Threading.Tasks;
            using Microsoft.Extensions.Hosting;
            public class Errors(IHostEnvironment environment)
            {
                public async Task Write(HttpContext context, Exception error)
                {
                    var text = environment.IsDevelopment() ? error.Message : "Something went wrong.";
                    await context.Response.WriteAsync(text);
                }

                public IResult Answer(Exception error)
                {
                    if (environment.IsDevelopment() && error.StackTrace != null)
                    {
                        return Results.Problem(error.ToString());
                    }

                    return Results.Problem("Something went wrong.");
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0006ErrorTextAnalyzer>(source);
    }

    [Fact]
    public async Task CK0006_ErrorTextOutsideDevelopment_Reports()
    {
        const string source = """
            using System;
            using Microsoft.Extensions.Hosting;
            public class Errors(IHostEnvironment environment)
            {
                public IResult Turned(Exception error) =>
                    {|#0:Results.Problem(environment.IsDevelopment() ? "Something went wrong." : error.Message)|};

                public IResult Production(Exception error) =>
                    {|#1:Results.Problem(environment.IsProduction() ? error.Message : "Something went wrong.")|};

                public IResult Either(Exception error, bool verbose)
                {
                    if (environment.IsDevelopment() || verbose)
                    {
                        return {|#2:Results.Problem(error.Message)|};
                    }

                    return Results.Problem("Something went wrong.");
                }

                public IResult After(Exception error)
                {
                    if (environment.IsDevelopment())
                    {
                        Console.WriteLine(error);
                    }

                    return {|#3:Results.Problem(error.Message)|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0006ErrorTextAnalyzer>(
            source,
            Error("CK0006", 0, "Message"),
            Error("CK0006", 1, "Message"),
            Error("CK0006", 2, "Message"),
            Error("CK0006", 3, "Message"));
    }

    // --- CK0007 server-html ---

    [Fact]
    public async Task CK0007_NumberOrBase64_Clean()
    {
        const string source = """
            using System;
            public class Safe
            {
                public IHtmlContent Image(int size, byte[] bytes) =>
                    new HtmlString($"<img width=\"{size}\" src=\"data:image/png;base64,{Convert.ToBase64String(bytes)}\" />");
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0007ServerHtmlAnalyzer>(source);
    }

    [Fact]
    public async Task CK0007_SanitizerOrContentOfTheProject_Reports()
    {
        const string source = """
            public class HtmlSanitizer
            {
                public string Sanitize(string html) => html.Replace("<script>", "");
            }
            public class RawText(string text) : IHtmlContent
            {
                public void WriteTo(System.IO.TextWriter writer, System.Text.Encodings.Web.HtmlEncoder encoder) => writer.Write(text);
            }
            public class Safe(IHtmlHelper html, HtmlSanitizer sanitizer)
            {
                public IHtmlContent Wrapped(RawText text) => {|#2:new HtmlString($"<b>{text}</b>")|};
                public IHtmlContent Comment(string text) => {|#0:html.Raw(sanitizer.Sanitize(text))|};
                public IHtmlContent Title(string text, int size) => {|#1:new HtmlString($"<h{size}>{text}</h{size}>")|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0007ServerHtmlAnalyzer>(
            source,
            Error("CK0007", 0, "Html.Raw"),
            Error("CK0007", 1, "HtmlString"),
            Error("CK0007", 2, "HtmlString"));
    }

    // --- CK0003 outbound-url ---

    // The request is one that the program itself sends, and a redirect or a proxy changes its address.
    [Fact]
    public async Task CK0003_HandlerOfOurOwnRequests_Clean()
    {
        const string source = """
            using System;
            using System.Net.Http;
            using System.Threading;
            using System.Threading.Tasks;
            public class RedirectHandler : DelegatingHandler
            {
                protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
                {
                    using var copy = new HttpRequestMessage(request.Method, request.RequestUri);
                    return await base.SendAsync(copy, token);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(source);
    }

    [Fact]
    public async Task CK0003_HandlerOfAMessage_Reports()
    {
        const string source = """
            using System.Net.Http;
            using System.Threading.Tasks;
            public class PreviewHandler(HttpClient client)
            {
                public Task<string> Handle(string url) => {|#0:client.GetStringAsync(url)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0003OutboundUrlAnalyzer>(source, Error("CK0003", 0, "GetStringAsync"));
    }

    // --- CK0004 file-path ---

    // Their own code calls them, a method of the project can check the path, and the first one is no controller.
    [Fact]
    public async Task CK0004_PathThatTheProjectGivesOrChecks_Clean()
    {
        const string source = """
            using IO = System.IO;
            public class RestoreHandler { public void Run(string path) => IO.File.Delete(path); }
            public static class Names { public static bool IsValid(string name) => !name.Contains(".."); }
            public class FilesController : ControllerBase
            {
                private static string Read(string path) => IO.File.ReadAllText(path);

                [HttpGet("/list")]
                public string List() => Read("/srv/list");

                [HttpGet("/file")]
                public string Get(string name)
                {
                    var path = IO.Path.Combine("/srv", name);
                    return Names.IsValid(name) ? IO.File.ReadAllText(path) : "";
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(source);
    }

    [Fact]
    public async Task CK0004_PathOfARequest_Reports()
    {
        const string source = """
            using IO = System.IO;
            public class FilesController : ControllerBase
            {
                [HttpGet("/file")]
                public string Get(string name) => {|#0:IO.File.ReadAllText("/srv/" + name)|};
                private string Header() => {|#1:IO.File.ReadAllText("/srv/" + Request.Query["name"])|};
            }
            public static class FileEndpoints
            {
                public static void Map(WebApplication app)
                {
                    app.MapGet("/lambda", (string name) => {|#2:IO.File.ReadAllText("/srv/" + name)|});
                    app.MapGet("/method", Download);
                }

                private static string Download(string name) => {|#3:IO.File.ReadAllText("/srv/" + name)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0004FilePathAnalyzer>(
            source,
            Error("CK0004", 0, "File.ReadAllText"),
            Error("CK0004", 1, "File.ReadAllText"),
            Error("CK0004", 2, "File.ReadAllText"),
            Error("CK0004", 3, "File.ReadAllText"));
    }

    // --- CK0014 guessable-token ---

    [Fact]
    public async Task CK0014_TokenByACount_Reports()
    {
        const string source = """
            using System;
            public class Codes(Random random)
            {
                public string TokenByDigitCount(int digits) => {|#0:random.Next(0, 1000000)|}.ToString("D" + digits);
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0014GuessableTokenAnalyzer>(source, Error("CK0014", 0, "TokenByDigitCount"));
    }

    // --- CK0020 fail-open ---

    // Nothing stands after the handler, and the caller goes on as if the check had passed.
    [Fact]
    public async Task CK0020_FunctionThatEndsAfterTheCatch_Reports()
    {
        const string source = """
            using System;
            using System.Net.Security;
            using System.Threading.Tasks;
            public class Servers
            {
                public async Task Serve(SslStream stream, SslServerAuthenticationOptions options)
                {
                    await Check();
                    await stream.WriteAsync(new byte[1]);

                    async Task Check()
                    {
                        try
                        {
                            await stream.AuthenticateAsServerAsync(options);
                        }
                        {|#0:catch (Exception)
                        {
                        }|}
                    }
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(source, Error("CK0020", 0, "AuthenticateAsServerAsync"));
    }

    [Fact]
    public async Task CK0020_LambdaThatGoesOnAfterTheCatch_Reports()
    {
        const string source = """
            using System;
            using System.Net.Security;
            using System.Threading.Tasks;
            public class Servers
            {
                public Task Serve(SslStream stream, SslServerAuthenticationOptions options) => Task.Run(async () =>
                {
                    try
                    {
                        await stream.AuthenticateAsServerAsync(options);
                    }
                    {|#0:catch (Exception)
                    {
                    }|}

                    await stream.WriteAsync(new byte[1]);
                });
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0020FailOpenAnalyzer>(source, Error("CK0020", 0, "AuthenticateAsServerAsync"));
    }

    // --- CK0013 safe-logs and CK0019 secret-answer ---

    // `UseResetPassword` says whether someone may reset a password, and a bool holds no secret.
    [Fact]
    public async Task CK0013AndCK0019_BoolNamedAfterASecret_Clean()
    {
        const string source = """
            public record Ability(bool UseResetPassword, bool? HidePassword);
            public class Orders(ILogger log) : ControllerBase
            {
                public IActionResult Read(Ability? ability)
                {
                    log.LogInformation("Reset allowed: {UseResetPassword}", ability?.UseResetPassword);
                    return Ok(ability);
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(source);
        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(source);
    }

    [Fact]
    public async Task CK0013AndCK0019_TextNamedAfterASecret_Reports()
    {
        const string source = """
            public record Ability(string ResetPassword);
            public class Orders(ILogger log) : ControllerBase
            {
                public IActionResult Read(Ability? ability)
                {
                    {|#0:log.LogInformation("Reset: {ResetPassword}", ability?.ResetPassword)|};
                    return {|#1:Ok(new { Password = ability?.ResetPassword })|};
                }
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0013SafeLogsAnalyzer>(
            source.Replace("{|#1:", "").Replace("})|};", "});"),
            Error("CK0013", 0, "LogInformation", "ResetPassword"));
        await AnalyzerTestHelper.VerifyAsync<CK0019SecretAnswerAnalyzer>(
            source.Replace("{|#0:", "").Replace("ability?.ResetPassword)|}", "ability?.ResetPassword)"),
            Error("CK0019", 1, "Password"));
    }
}
