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
                public Task {|#1:Unchecked|}() => AddAsync("a");

                [Fact]
                public void {|#2:Empty|}() { }

                [Fact]
                public void Constants() => {|#3:Assert.Equal(1, 1)|};
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Nothing", "contains no assertion"),
            Warning("CK0028", 1, "Unchecked", "contains no assertion"),
            Warning("CK0028", 2, "Empty", "has an empty body"),
            Warning("CK0028", 3, "Constants", "compares only compile-time constants"));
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
                public Task {|#0:Unchecked|}(string name) => Task.FromResult(name.ToLowerInvariant());

                [TestCase("Order")]
                public ValueTask {|#1:Nothing|}(string name) => ValueTask.CompletedTask;

                [Fact]
                public int {|#2:Sum|}() => 1 + 1;

                [Fact]
                public Task<int> {|#3:SumAsync|}() => Task.FromResult(1 + 1);

                [TestCase("Order")]
                public string {|#4:NotCompared|}(string name) => name.ToLowerInvariant();
            }
            """;

        await AnalyzerTestHelper.VerifyAsync<CK0028FailableTestsAnalyzer>(
            source,
            Warning("CK0028", 0, "Unchecked", "contains no assertion"),
            Warning("CK0028", 1, "Nothing", "contains no assertion"),
            Warning("CK0028", 2, "Sum", "contains no assertion"),
            Warning("CK0028", 3, "SumAsync", "contains no assertion"),
            Warning("CK0028", 4, "NotCompared", "contains no assertion"));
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
                public void {|#0:OwnMethod|}() => Save(Row().Id);

                [Fact]
                public void {|#1:OtherType|}() => System.Console.WriteLine(Row().Id);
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
}
