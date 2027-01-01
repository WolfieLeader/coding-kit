using System;
using System.Collections.Immutable;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using CodingKit.Analyzers.Rules;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Testing;
using Microsoft.CodeAnalysis.Diagnostics;
using Microsoft.CodeAnalysis.Testing;
using Xunit;

namespace CodingKit.Analyzers.Tests;

internal static class AnalyzerTestHelper
{
    private static readonly Lazy<MetadataReference[]> References = new(LoadReferences);

    /// <summary>
    /// The usings a web project has, so that a test shows only the code it is about.
    /// </summary>
    private const string GlobalUsings = """
        global using System.Data.Common;
        global using System.IdentityModel.Tokens.Jwt;
        global using System.Linq;
        global using System.Text.Json.Serialization;
        global using Dapper;
        global using Fluid;
        global using Microsoft.AspNetCore.Builder;
        global using Microsoft.AspNetCore.Components;
        global using Microsoft.AspNetCore.Cors.Infrastructure;
        global using Microsoft.AspNetCore.Html;
        global using Microsoft.AspNetCore.Http;
        global using Microsoft.AspNetCore.Http.Extensions;
        global using Microsoft.AspNetCore.Mvc;
        global using Microsoft.AspNetCore.Mvc.Rendering;
        global using Microsoft.AspNetCore.Server.Kestrel.Core;
        global using Microsoft.CodeAnalysis.CSharp.Scripting;
        global using Microsoft.EntityFrameworkCore;
        global using Microsoft.Extensions.Logging;
        global using Microsoft.Extensions.Time.Testing;
        global using Microsoft.IdentityModel.JsonWebTokens;
        global using Microsoft.IdentityModel.Tokens;
        global using OpenTelemetry.Trace;
        global using Xunit;
        """;

    /// <summary>
    /// The few packages that the tests do not reference, declared in their real namespaces.
    /// Every other type in a test comes from the real assembly.
    /// </summary>
    private const string UnreferencedPackages = """
        namespace Microsoft.CodeAnalysis.CSharp.Scripting
        {
            public static class CSharpScript
            {
                public static System.Threading.Tasks.Task<object> EvaluateAsync(string code) => System.Threading.Tasks.Task.FromResult<object>(code);
            }
        }

        namespace Fluid
        {
            public sealed class FluidParser
            {
                public bool TryParse(string template) => true;
            }
        }

        namespace OpenTelemetry.Trace
        {
            public sealed class TelemetrySpan
            {
                public TelemetrySpan SetAttribute(string key, string value) => this;
            }
        }

        namespace NUnit.Framework
        {
            [System.AttributeUsage(System.AttributeTargets.Method, AllowMultiple = true)]
            public sealed class TestCaseAttribute(params object[] arguments) : System.Attribute
            {
                public object[] Arguments { get; } = arguments;
                public object? ExpectedResult { get; set; }
            }

            [System.AttributeUsage(System.AttributeTargets.Method, AllowMultiple = true)]
            public sealed class TestCaseSourceAttribute(string sourceName) : System.Attribute
            {
                public string SourceName { get; } = sourceName;
            }
        }

        namespace FsCheck.Xunit
        {
            public sealed class PropertyAttribute : FactAttribute { }
        }

        namespace Microsoft.Extensions.Time.Testing
        {
            public sealed class FakeTimeProvider : System.TimeProvider { }
        }
        """;

    public static Task VerifyAsync<TAnalyzer>(string source, params DiagnosticResult[] expected)
        where TAnalyzer : DiagnosticAnalyzer, new() =>
        VerifyFileAsync<TAnalyzer>("TestProject", "/0/Test0.cs", source, expected);

    /// <summary>For a rule that reads the name of the project or of the file.</summary>
    public static async Task VerifyFileAsync<TAnalyzer>(string assemblyName, string fileName, string source, params DiagnosticResult[] expected)
        where TAnalyzer : DiagnosticAnalyzer, new()
    {
        var test = new CSharpAnalyzerTest<TAnalyzer, DefaultVerifier>
        {
            ReferenceAssemblies = new ReferenceAssemblies(string.Empty),
        };
        test.TestState.Sources.Add((fileName, source));
        test.SolutionTransforms.Add((solution, project) => solution.WithProjectAssemblyName(project, assemblyName));
        test.TestState.Sources.Add(("GlobalUsings.cs", GlobalUsings));
        test.TestState.Sources.Add(("UnreferencedPackages.cs", UnreferencedPackages));
        test.TestState.AdditionalReferences.AddRange(References.Value);
        test.ExpectedDiagnostics.AddRange(expected);
        await test.RunAsync();
    }

    /// <summary>Runs the whole package on one file, and fails when the file itself does not compile.</summary>
    public static async Task<ImmutableArray<Diagnostic>> RunAllRulesAsync(string source)
    {
        var compilation = Compile(source);
        var rules = typeof(CK0001SqlTextAnalyzer).Assembly.GetTypes()
            .Where(static type => type.IsSubclassOf(typeof(DiagnosticAnalyzer)))
            .Select(static type => (DiagnosticAnalyzer)Activator.CreateInstance(type)!)
            .ToImmutableArray();
        Assert.Equal(35, rules.Length);
        return await compilation.WithAnalyzers(rules).GetAnalyzerDiagnosticsAsync();
    }

    /// <summary>The time that one rule itself takes on a file, without the compiler's share.</summary>
    public static async Task<TimeSpan> TimeRuleAsync(DiagnosticAnalyzer rule, string source)
    {
        var run = await Compile(source).WithAnalyzers([rule]).GetAnalysisResultAsync(TestContext.Current.CancellationToken);
        Assert.Empty(run.GetAllDiagnostics());
        return run.AnalyzerTelemetryInfo[rule].ExecutionTime;
    }

    /// <summary>
    /// Runs one rule on a project that references other assemblies. The path says what each one is: the build gives a
    /// project of the solution as a file in its <c>obj</c> or <c>bin</c> folder, and a package as one in the folder of all packages.
    /// </summary>
    public static async Task<string[]> RunBesideAsync(DiagnosticAnalyzer rule, string source, params (string Path, string Source)[] libraries)
    {
        var references = Array.ConvertAll(libraries, static library =>
        {
            using var image = new MemoryStream();
            var built = Compile(library.Source).WithAssemblyName(Path.GetFileNameWithoutExtension(library.Path.Split('/', '\\')[^1])).Emit(image);
            Assert.True(built.Success);
            return (MetadataReference)AssemblyMetadata.CreateFromImage(image.ToArray()).GetReference(filePath: library.Path);
        });
        var found = await Compile(source, references).WithAnalyzers([rule]).GetAnalyzerDiagnosticsAsync();
        return [.. found.Select(static diagnostic => diagnostic.Location.SourceTree!.GetText().ToString(diagnostic.Location.SourceSpan)).Order(StringComparer.Ordinal)];
    }

    private static CSharpCompilation Compile(string source, params MetadataReference[] others)
    {
        var parse = new CSharpParseOptions(LanguageVersion.Latest);
        var compilation = CSharpCompilation.Create(
            "RuleTest",
            Array.ConvertAll([source, GlobalUsings, UnreferencedPackages], text => CSharpSyntaxTree.ParseText(text, parse)),
            [.. References.Value, .. others],
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary, nullableContextOptions: NullableContextOptions.Enable));
        Assert.Empty(compilation.GetDiagnostics().Where(static d => d.Severity == DiagnosticSeverity.Error));
        return compilation;
    }

    public static DiagnosticResult Diagnostic(string id) => new(id, DiagnosticSeverity.Error);

    public static DiagnosticResult Warning(string id) => new(id, DiagnosticSeverity.Warning);

    // The host lists every assembly of the framework and of the referenced packages. The test's own build copied them to
    // its `bin` folder, where a real build finds only projects, so each gets the path of a package.
    private static MetadataReference[] LoadReferences()
    {
        var assemblies = (string)AppContext.GetData("TRUSTED_PLATFORM_ASSEMBLIES")!;
        return Array.ConvertAll(
            Array.FindAll(assemblies.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries), static path => !Path.GetFileName(path).StartsWith("CodingKit.", StringComparison.Ordinal)),
            static path => (MetadataReference)AssemblyMetadata.CreateFromFile(path).GetReference(filePath: "/packages/" + Path.GetFileName(path)));
    }
}
