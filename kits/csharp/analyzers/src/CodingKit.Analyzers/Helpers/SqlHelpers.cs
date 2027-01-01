using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Helpers;

internal static class SqlHelpers
{
    // Stands for text that is only known at run time, which could hold the WHERE clause.
    private const string UnknownText = "{...}";

    private static readonly Regex LeadingCommentsRe = new Regex(
        @"^(?:\s*(?:--[^\r\n]*(?:\r?\n|$)|/\*[\s\S]*?\*/))+",
        RegexOptions.Compiled);

    private static readonly Regex SqlKeywordRe = new Regex(
        @"^\s*(?:WITH\b[\s\S]+?)?(SELECT|INSERT|UPDATE|DELETE|MERGE|ALTER|DROP|CREATE|TRUNCATE|SET|LISTEN|CALL|EXEC)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex SelectWildcardRe = new Regex(
        @"\bSELECT\s+(?:DISTINCT\s+)?(?:TOP\s+\d+\s+)?(?:[^;]*?,\s*)?(?:[A-Za-z_][A-Za-z0-9_]*\.)?\*",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ReturningWildcardRe = new Regex(
        @"\bRETURNING\s+(?:[^;]*?,\s*)?(?:[A-Za-z_][A-Za-z0-9_]*\.)?\*",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ExistsSubqueryRe = new Regex(
        @"\bEXISTS\s*\(\s*SELECT\s+\*",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // `SELECT TOP 0 * INTO #temp FROM orders` copies the shape of a table, and reads no row.
    private static readonly Regex NoRowsRe = new Regex(
        @"\bSELECT\s+TOP\s*(?:0|\(\s*0\s*\))\s*\*",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex OneTableRe = new Regex(
        @"^SELECT\s+\*\s+FROM\s(?![\s\S]*\b(?:JOIN|APPLY|SELECT)\b)[^,]*$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex CountStarRe = new Regex(
        @"\bCOUNT\s*\(\s*\*\s*\)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex UpdateOrDeleteRe = new Regex(
        @"^\s*(?:UPDATE\s+\S+(?:\s+(?:AS\s+)?[A-Za-z_][A-Za-z0-9_]*)?\s+SET\b|DELETE\s+FROM\s+\S+)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex WhereClauseRe = new Regex(
        @"\bWHERE\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ForUpdateRe = new Regex(
        @"\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex SqlServerSetRe = new Regex(
        @"^\s*SET\s+(?:NOCOUNT|XACT_ABORT|ANSI_NULLS|QUOTED_IDENTIFIER|ARITHABORT)\s+(?:ON|OFF)\b",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex SetSessionRe = new Regex(
        @"^\s*SET\s+(?!LOCAL\b)(?!TRANSACTION\b)(?!CONSTRAINTS\b)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // Text and comments can hold a `;`, a `,` or a quote that means nothing.
    private static readonly Regex TextOrCommentRe = new Regex(
        @"'[^']*'|--[^\r\n]*|/\*[\s\S]*?\*/",
        RegexOptions.Compiled);

    private static readonly Regex InnerParenthesesRe = new Regex(@"\([^()]*\)", RegexOptions.Compiled);

    // `SET @total = 0;` sets a variable of a SQL Server batch, which ends with it. `SET @@SESSION.x` in MySQL is a setting.
    private static readonly Regex LeadingVariableRe = new Regex(
        @"^\s*SET\s+@(?!@)[^;]*(?:;|$)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    // MySQL sets several at once: `SET @total = 0, sql_mode = ''`. A list after another keyword belongs to a new
    // statement. `IF` is a function there, and the statement after an `IF` of SQL Server starts with a keyword of its own.
    private static readonly Regex SettingAfterVariableRe = new Regex(
        @"^\s*SET\s+(?:(?!\b(?:SELECT|SET|INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DECLARE|WITH|WHILE|BEGIN|PRINT|RETURN)\b)[^;])*?,(?!\s*@[^@])[^,;=]*=",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex SetConfigFalseRe = new Regex(
        @"\bset_config\s*\([^)]*,\s*false\s*\)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex AdvisorySessionLockRe = new Regex(
        @"\bpg_(?:try_)?advisory_lock(?:_shared)?\s*\(",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ListenRe = new Regex(
        @"^\s*LISTEN\s+\S+",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static string StripLeadingComments(string sql) => LeadingCommentsRe.Replace(sql, string.Empty).TrimStart();

    public static bool LooksLikeSql(string text) => SqlKeywordRe.IsMatch(StripLeadingComments(text));

    public static bool HasWildcardColumn(string sql)
    {
        var stripped = StripLeadingComments(sql);
        if (!SqlKeywordRe.IsMatch(stripped))
        {
            return false;
        }

        var cleaned = CountStarRe.Replace(stripped, "COUNT(1)");
        cleaned = ExistsSubqueryRe.Replace(cleaned, "EXISTS (SELECT 1");
        cleaned = NoRowsRe.Replace(cleaned, "SELECT 1");
        return SelectWildcardRe.IsMatch(cleaned) || ReturningWildcardRe.IsMatch(cleaned);
    }

    /// <summary>
    /// <c>FromSql("SELECT * FROM orders WHERE ...")</c> fills an entity, and EF Core needs each of its columns:
    /// https://learn.microsoft.com/en-us/ef/core/querying/sql-queries#limitations. A join brings the columns of another table.
    /// </summary>
    public static bool ReadsOneTable(string sql) => OneTableRe.IsMatch(StripLeadingComments(sql));

    public static bool IsUnfilteredWrite(string sql)
    {
        var stripped = StripLeadingComments(sql);
        return UpdateOrDeleteRe.IsMatch(stripped) &&
               !WhereClauseRe.IsMatch(stripped) &&
               stripped.IndexOf(UnknownText, StringComparison.Ordinal) < 0;
    }

    public static bool HasForUpdate(string sql) => ForUpdateRe.IsMatch(sql);

    public static string? FindPooledSessionStatement(string sql)
    {
        var stripped = StripLeadingComments(sql);
        var afterVariables = TextOrCommentRe.Replace(stripped, static match => match.Value[0] == '\'' ? "''" : " ");
        while (InnerParenthesesRe.IsMatch(afterVariables))
        {
            afterVariables = InnerParenthesesRe.Replace(afterVariables, " ");
        }

        while (LeadingVariableRe.Match(afterVariables) is { Success: true } variable)
        {
            if (SettingAfterVariableRe.IsMatch(variable.Value))
            {
                return "SET (without LOCAL)";
            }

            afterVariables = afterVariables.Substring(variable.Length);
        }

        // Exempt SQL Server batch directives (e.g. SET NOCOUNT ON; ...).
        if (SqlServerSetRe.IsMatch(afterVariables))
        {
            return null;
        }

        if (SetSessionRe.IsMatch(afterVariables))
        {
            return "SET (without LOCAL)";
        }

        if (SetConfigFalseRe.IsMatch(stripped))
        {
            return "set_config(..., false)";
        }

        if (AdvisorySessionLockRe.IsMatch(stripped))
        {
            return "pg_advisory_lock";
        }

        if (ListenRe.IsMatch(afterVariables))
        {
            return "LISTEN";
        }

        return null;
    }

    public static bool IsDapperSinkMethod(IMethodSymbol method, KnownTypes known) =>
        known.Dapper.IsExactly(method.ContainingType) && IsQueryOrExecute(method.Name);

    public static bool IsSqlSinkMethod(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        if (known.Dapper.IsExactly(type) || known.EfRawSql.IsExactly(type))
        {
            return IsQueryOrExecute(method.Name) || method.Name.StartsWith("FromSql", StringComparison.Ordinal) || method.Name.StartsWith("SqlQuery", StringComparison.Ordinal);
        }

        return (known.DbConnection.Matches(type) || known.DbDataSource.Matches(type)) &&
               (IsQueryOrExecute(method.Name) || method.Name is "CreateCommand" or "CreateDbCommand");
    }

    /// <summary>True for a parameter whose name says that it takes the text of a query.</summary>
    public static bool IsSqlText(IParameterSymbol? parameter) =>
        parameter is { Type.SpecialType: SpecialType.System_String, Name: "sql" or "sqlText" or "commandText" or "cmdText" or "query" or "queryText" or "statement" };

    private static bool IsQueryOrExecute(string name) =>
        name.StartsWith("Query", StringComparison.Ordinal) || name.StartsWith("Execute", StringComparison.Ordinal);

    /// <summary>
    /// Resolves SQL text from a literal, FormattableString interpolated SQL (for ExecuteSqlAsync),
    /// CommandDefinition, or local variable (cycle-safe).
    /// </summary>
    public static string? ResolveSqlText(
        IOperation expr,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>> localMap,
        HashSet<ISymbol>? visited = null)
    {
        var constant = OperationHelpers.GetConstantString(expr);
        if (constant is not null)
        {
            return constant;
        }

        var op = OperationHelpers.Unwrap(expr);

        // EF Core sends the holes of a FormattableString as parameters: Database.ExecuteSqlAsync($"... {id}").
        var isParameterized = expr is IConversionOperation conversion && known.FormattableString.IsExactly(conversion.Type);
        if (op is IInterpolatedStringOperation interp)
        {
            var sb = new StringBuilder();
            foreach (var part in interp.Parts)
            {
                if (part is IInterpolatedStringTextOperation text)
                {
                    sb.Append(OperationHelpers.GetConstantString(text.Text));
                }
                else
                {
                    sb.Append(isParameterized ? "@p" : UnknownText);
                }
            }

            return sb.ToString();
        }

        // Dapper CommandDefinition: new CommandDefinition("DELETE FROM users", ...)
        if (op is IObjectCreationOperation creation &&
            known.CommandDefinition.IsExactly(creation.Type))
        {
            var cmdText = OperationHelpers.GetArgument(creation.Arguments, "commandText", 0);
            if (cmdText is not null)
            {
                return ResolveSqlText(cmdText, known, localMap, visited);
            }
        }

        if (op is IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } concat)
        {
            var left = ResolveSqlText(concat.LeftOperand, known, localMap, visited);
            var right = ResolveSqlText(concat.RightOperand, known, localMap, visited);
            return left is null && right is null ? null : (left ?? UnknownText) + (right ?? UnknownText);
        }

        if (op is ILocalReferenceOperation local && localMap.TryGetValue(local.Local, out var assigns))
        {
            visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
            if (!visited.Add(local.Local))
            {
                return string.Empty;
            }

            // Text built in steps, such as `sql += " WHERE id = @id"`, only means something as a whole.
            var builtInSteps = assigns.Exists(assign => AppendsTo(assign, local.Local));
            StringBuilder? steps = null;
            foreach (var assign in assigns)
            {
                var text = ResolveSqlText(assign, known, localMap, visited);
                if (text is not null && !builtInSteps)
                {
                    return text;
                }

                if (builtInSteps)
                {
                    (steps ??= new StringBuilder()).Append(text ?? UnknownText);
                }
            }

            return steps?.ToString();
        }

        return null;
    }

    private static bool AppendsTo(IOperation assigned, ILocalSymbol local)
    {
        if (assigned.Parent is ICompoundAssignmentOperation)
        {
            return true;
        }

        foreach (var node in assigned.DescendantsAndSelf())
        {
            if (node is ILocalReferenceOperation reference && SymbolEqualityComparer.Default.Equals(reference.Local, local))
            {
                return true;
            }
        }

        return false;
    }
}
