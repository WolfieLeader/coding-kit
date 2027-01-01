using System.Collections.Immutable;
using System.Runtime.CompilerServices;
using Microsoft.CodeAnalysis;

namespace CodingKit.Analyzers.Helpers;

/// <summary>
/// Types that the rules look for, resolved by metadata name once per compilation and shared by every rule.
/// A type that only has the same simple name never matches.
/// </summary>
internal sealed class KnownTypes
{
    private static readonly ConditionalWeakTable<Compilation, KnownTypes> Cache = new();

    private readonly Compilation compilation;

    private KnownTypes(Compilation compilation)
    {
        this.compilation = compilation;

        // .NET
        Exception = Resolve("System.Exception");
        FormattableString = Resolve("System.FormattableString");
        Environment = Resolve("System.Environment");
        Console = Resolve("System.Console");
        AppDomain = Resolve("System.AppDomain");
        PosixSignalRegistration = Resolve("System.Runtime.InteropServices.PosixSignalRegistration");
        CancellationToken = Resolve("System.Threading.CancellationToken");
        ExpressionTree = Resolve("System.Linq.Expressions.Expression`1");
        TimeSpan = Resolve("System.TimeSpan");
        Guid = Resolve("System.Guid");
        Convert = Resolve("System.Convert");
        DateOnly = Resolve("System.DateOnly");
        PathString = Resolve("Microsoft.AspNetCore.Http.PathString");
        Timeout = Resolve("System.Threading.Timeout");
        Thread = Resolve("System.Threading.Thread");
        Task = Resolve("System.Threading.Tasks.Task", "System.Threading.Tasks.ValueTask");
        GenericTask = Resolve("System.Threading.Tasks.Task`1", "System.Threading.Tasks.ValueTask`1");
        PeriodicTimer = Resolve("System.Threading.PeriodicTimer");
        TimeProvider = Resolve("System.TimeProvider");
        ClockOrWait = Resolve(
            "System.Threading.Thread",
            "System.Threading.Tasks.Task",
            "System.Threading.PeriodicTimer",
            "System.DateTime",
            "System.DateTimeOffset",
            "System.Diagnostics.Stopwatch",
            "System.TimeSpan");
        ByteBuffer = Resolve("System.Span`1", "System.ReadOnlySpan`1", "System.Memory`1", "System.ReadOnlyMemory`1");
        StringValues = Resolve("Microsoft.Extensions.Primitives.StringValues");
        SequenceEqualOwner = Resolve("System.Linq.Enumerable", "System.MemoryExtensions");

        // Processes, files and code loading
        Process = Resolve("System.Diagnostics.Process");
        ProcessStartInfo = Resolve("System.Diagnostics.ProcessStartInfo");
        File = Resolve("System.IO.File");
        Directory = Resolve("System.IO.Directory");
        Path = Resolve("System.IO.Path");
        PathOpeningStream = Resolve("System.IO.FileStream", "System.IO.StreamReader", "System.IO.StreamWriter", "System.IO.FileInfo");
        StreamReader = Resolve("System.IO.StreamReader");
        CompressionStream = Resolve(
            "System.IO.Compression.GZipStream",
            "System.IO.Compression.BrotliStream",
            "System.IO.Compression.DeflateStream",
            "System.IO.Compression.ZLibStream",
            "System.IO.Compression.ZstandardStream");
        CompressionLevel = Resolve("System.IO.Compression.CompressionLevel");
        CSharpScript = Resolve("Microsoft.CodeAnalysis.CSharp.Scripting.CSharpScript");
        Assembly = Resolve("System.Reflection.Assembly");
        AssemblyLoadContext = Resolve("System.Runtime.Loader.AssemblyLoadContext");
        SystemType = Resolve("System.Type");
        TemplateEngine = Resolve(
            "Fluid.FluidParser",
            "Fluid.FluidParserExtensions",
            "Scriban.Template",
            "DotLiquid.Template",
            "RazorLight.IRazorLightEngine",
            "RazorEngineCore.IRazorEngine");

        // Cryptography and tokens
        CryptographicOperations = Resolve("System.Security.Cryptography.CryptographicOperations");
        AeadCipher = Resolve("System.Security.Cryptography.AesGcm", "System.Security.Cryptography.ChaCha20Poly1305");
        RandomNumberGenerator = Resolve("System.Security.Cryptography.RandomNumberGenerator");
        Random = Resolve("System.Random");
        Hmac = Resolve("System.Security.Cryptography.HMAC");
        HashAlgorithm = Resolve("System.Security.Cryptography.HashAlgorithm");
        FastHash = Resolve(
            "System.Security.Cryptography.SHA256",
            "System.Security.Cryptography.SHA384",
            "System.Security.Cryptography.SHA512",
            "System.Security.Cryptography.SHA3_256",
            "System.Security.Cryptography.SHA3_384",
            "System.Security.Cryptography.SHA3_512");
        JwtHandler = Resolve(
            "System.IdentityModel.Tokens.Jwt.JwtSecurityTokenHandler",
            "Microsoft.IdentityModel.JsonWebTokens.JsonWebTokenHandler",
            "Microsoft.IdentityModel.Tokens.TokenHandler");
        JwtSecurityToken = Resolve("System.IdentityModel.Tokens.Jwt.JwtSecurityToken");
        JsonWebToken = Resolve("Microsoft.IdentityModel.JsonWebTokens.JsonWebToken");
        SecurityTokenDescriptor = Resolve("Microsoft.IdentityModel.Tokens.SecurityTokenDescriptor");

        // Outbound HTTP
        Uri = Resolve("System.Uri");
        UriOrBuilder = Resolve("System.Uri", "System.UriBuilder");
        HttpClient = Resolve("System.Net.Http.HttpClient");
        HttpClientCalls = Resolve("System.Net.Http.HttpClient", "System.Net.Http.Json.HttpClientJsonExtensions");
        HttpRequestMessage = Resolve("System.Net.Http.HttpRequestMessage");
        HttpMessageHandler = Resolve("System.Net.Http.HttpMessageHandler");
        NetworkClient = Resolve(
            "System.Net.Http.HttpClient",
            "System.Net.Http.Json.HttpClientJsonExtensions",
            "System.Net.WebSockets.ClientWebSocket",
            "Grpc.Net.Client.GrpcChannel");

        // ASP.NET Core
        HttpInput = Resolve(
            "Microsoft.AspNetCore.Http.HttpContext",
            "Microsoft.AspNetCore.Http.HttpRequest",
            "Microsoft.AspNetCore.Http.IQueryCollection",
            "Microsoft.AspNetCore.Http.IFormCollection",
            "Microsoft.AspNetCore.Http.IHeaderDictionary",
            "Microsoft.AspNetCore.Http.IRequestCookieCollection",
            "Microsoft.AspNetCore.Http.IFormFile",
            "Microsoft.AspNetCore.Http.IFormFileCollection",
            "Microsoft.AspNetCore.Http.HttpRequestJsonExtensions",
            "Microsoft.AspNetCore.Http.RequestFormReaderExtensions",
            "Microsoft.AspNetCore.Http.Extensions.UriHelper");
        HttpContext = Resolve("Microsoft.AspNetCore.Http.HttpContext");
        HostEnvironment = Resolve(
            "Microsoft.Extensions.Hosting.HostEnvironmentEnvExtensions",
            "Microsoft.AspNetCore.Hosting.HostingEnvironmentExtensions");
        HttpRequest = Resolve("Microsoft.AspNetCore.Http.HttpRequest");
        HttpResponse = Resolve("Microsoft.AspNetCore.Http.HttpResponse");
        ResponseWriter = Resolve(
            "Microsoft.AspNetCore.Http.HttpResponse",
            "Microsoft.AspNetCore.Http.HttpResponseWritingExtensions",
            "Microsoft.AspNetCore.Http.HttpResponseJsonExtensions");
        ContentTypeOwner = Resolve("Microsoft.AspNetCore.Http.HttpResponse", "Microsoft.AspNetCore.Http.IHeaderDictionary");
        UriHelper = Resolve("Microsoft.AspNetCore.Http.Extensions.UriHelper");
        HeaderDictionary = Resolve("Microsoft.AspNetCore.Http.IHeaderDictionary");
        ProxyOrCredentials = Resolve("System.Net.IWebProxy", "System.Net.ICredentials", "System.Net.ICredentialsByHost");
        RequestCookies = Resolve("Microsoft.AspNetCore.Http.IRequestCookieCollection");
        Dictionary = Resolve("System.Collections.Generic.IDictionary`2", "System.Collections.Generic.IReadOnlyDictionary`2");
        LoggableHeaders = Resolve("Microsoft.AspNetCore.Http.IHeaderDictionary", "System.Net.Http.Headers.HttpHeaders");
        ResponseCookies = Resolve("Microsoft.AspNetCore.Http.IResponseCookies");
        Results = Resolve("Microsoft.AspNetCore.Http.Results", "Microsoft.AspNetCore.Http.TypedResults");
        Controller = Resolve(
            "Microsoft.AspNetCore.Mvc.ControllerBase",
            "Microsoft.AspNetCore.Mvc.RazorPages.PageModel",
            "Microsoft.AspNetCore.Mvc.RazorPages.PageBase");
        ActionResult = Resolve("Microsoft.AspNetCore.Http.IResult", "Microsoft.AspNetCore.Mvc.IActionResult", "Microsoft.AspNetCore.Mvc.ActionResult`1");
        RouteBuilder = Resolve(
            "Microsoft.AspNetCore.Builder.EndpointRouteBuilderExtensions",
            "Microsoft.AspNetCore.Builder.UseExtensions",
            "Microsoft.AspNetCore.Builder.RunExtensions");
        RouteAttribute = Resolve(
            "Microsoft.AspNetCore.Mvc.Routing.IRouteTemplateProvider",
            "Microsoft.AspNetCore.Mvc.Routing.IActionHttpMethodProvider");
        ApiControllerAttribute = Resolve("Microsoft.AspNetCore.Mvc.ApiControllerAttribute");
        BindingAttribute = Resolve(
            "Microsoft.AspNetCore.Http.Metadata.IFromQueryMetadata",
            "Microsoft.AspNetCore.Http.Metadata.IFromRouteMetadata",
            "Microsoft.AspNetCore.Http.Metadata.IFromBodyMetadata",
            "Microsoft.AspNetCore.Http.Metadata.IFromFormMetadata",
            "Microsoft.AspNetCore.Http.Metadata.IFromHeaderMetadata",
            "Microsoft.AspNetCore.Http.AsParametersAttribute");
        ServiceAttribute = Resolve(
            "Microsoft.AspNetCore.Http.Metadata.IFromServiceMetadata",
            "Microsoft.Extensions.DependencyInjection.FromKeyedServicesAttribute");
        UrlHelper = Resolve("Microsoft.AspNetCore.Mvc.IUrlHelper", "Microsoft.AspNetCore.Mvc.UrlHelperExtensions");
        FrameworkCalled = Resolve("Microsoft.AspNetCore.SignalR.Hub", "Microsoft.AspNetCore.Mvc.ViewComponent");
        ViewComponentAttribute = Resolve("Microsoft.AspNetCore.Mvc.ViewComponentAttribute");
        CorsPolicyBuilder = Resolve("Microsoft.AspNetCore.Cors.Infrastructure.CorsPolicyBuilder");
        WebSocketManager = Resolve("Microsoft.AspNetCore.Http.WebSocketManager");
        WebSocketOptions = Resolve("Microsoft.AspNetCore.Builder.WebSocketOptions");
        BodySizeOwner = Resolve(
            "Microsoft.AspNetCore.Server.Kestrel.Core.KestrelServerLimits",
            "Microsoft.AspNetCore.Http.Features.IHttpMaxRequestBodySizeFeature",
            "Microsoft.AspNetCore.Server.HttpSys.HttpSysOptions",
            "Microsoft.AspNetCore.Builder.IISServerOptions");
        DisableRequestSizeLimitAttribute = Resolve("Microsoft.AspNetCore.Mvc.DisableRequestSizeLimitAttribute");
        HtmlString = Resolve("Microsoft.AspNetCore.Html.HtmlString", "Microsoft.AspNetCore.Components.MarkupString");
        HtmlHelper = Resolve("Microsoft.AspNetCore.Mvc.Rendering.IHtmlHelper");
        HtmlEncoder = Resolve("System.Text.Encodings.Web.HtmlEncoder", "System.Net.WebUtility", "System.Web.HttpUtility");
        JsonIgnoreAttribute = Resolve("System.Text.Json.Serialization.JsonIgnoreAttribute");

        // Databases
        DbConnection = Resolve("System.Data.IDbConnection");
        DbCommand = Resolve("System.Data.IDbCommand", "System.Data.Common.DbBatchCommand");
        DbDataSource = Resolve("System.Data.Common.DbDataSource");
        ConnectionScopedTransaction = Resolve("Npgsql.NpgsqlConnection", "Microsoft.Data.Sqlite.SqliteConnection");
        Dapper = Resolve("Dapper.SqlMapper");
        CommandDefinition = Resolve("Dapper.CommandDefinition");
        DbSet = Resolve("Microsoft.EntityFrameworkCore.DbSet`1");
        EfRawSql = Resolve(
            "Microsoft.EntityFrameworkCore.RelationalDatabaseFacadeExtensions",
            "Microsoft.EntityFrameworkCore.RelationalQueryableExtensions");
        EfBulkWrite = Resolve(
            "Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions",
            "Microsoft.EntityFrameworkCore.RelationalQueryableExtensions");

        // Logs, telemetry and tests
        Logger = Resolve("Microsoft.Extensions.Logging.ILogger", "Microsoft.Extensions.Logging.LoggerExtensions");
        LoggerMessageAttribute = Resolve("Microsoft.Extensions.Logging.LoggerMessageAttribute");
        RedactionAttribute = Resolve(
            "Microsoft.Extensions.Compliance.Classification.DataClassificationAttribute",
            "Microsoft.Extensions.Logging.LogPropertyIgnoreAttribute");
        LogMetadata = Resolve(
            "Microsoft.Extensions.Logging.ILogger",
            "Microsoft.Extensions.Logging.EventId",
            "Microsoft.Extensions.Logging.LogLevel",
            "System.Exception");
        Activity = Resolve("System.Diagnostics.Activity");
        TelemetrySpan = Resolve("OpenTelemetry.Trace.TelemetrySpan");
        MetricInstrument = Resolve(
            "System.Diagnostics.Metrics.Counter`1",
            "System.Diagnostics.Metrics.Histogram`1",
            "System.Diagnostics.Metrics.UpDownCounter`1");
        KeyValuePair = Resolve("System.Collections.Generic.KeyValuePair`2");
        TagList = Resolve("System.Diagnostics.TagList");
        TestAttribute = Resolve(
            "Xunit.FactAttribute",
            "NUnit.Framework.TestAttribute",
            "NUnit.Framework.TestCaseAttribute",
            "NUnit.Framework.TestCaseSourceAttribute",
            "Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute");
        PropertyTestAttribute = Resolve("FsCheck.Xunit.PropertyAttribute");
        TestCaseSourceAttribute = Resolve("NUnit.Framework.TestCaseSourceAttribute");
        TestClassAttribute = Resolve(
            "NUnit.Framework.TestFixtureAttribute",
            "Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute");
        Assertion = Resolve(
            "Xunit.Assert",
            "NUnit.Framework.Assert",
            "NUnit.Framework.CollectionAssert",
            "NUnit.Framework.StringAssert",
            "NUnit.Framework.Legacy.ClassicAssert",
            "NUnit.Framework.Legacy.CollectionAssert",
            "NUnit.Framework.Legacy.StringAssert",
            "NUnit.Framework.Legacy.FileAssert",
            "NUnit.Framework.Legacy.DirectoryAssert",
            "Microsoft.VisualStudio.TestTools.UnitTesting.Assert",
            "Microsoft.VisualStudio.TestTools.UnitTesting.CollectionAssert",
            "Microsoft.VisualStudio.TestTools.UnitTesting.StringAssert",
            "Shouldly.Should",
            "NSubstitute.Received",
            "VerifyXunit.Verifier");
        BrowserAssertion = Resolve(
            "Microsoft.Playwright.ILocatorAssertions",
            "Microsoft.Playwright.IPageAssertions",
            "Microsoft.Playwright.IAPIResponseAssertions");
        SubstituteAssertion = Resolve(
            "NSubstitute.SubstituteExtensions",
            "NSubstitute.ReceivedExtensions.ReceivedExtensions");
    }

    public TypeSet Exception { get; }
    public TypeSet FormattableString { get; }
    public TypeSet Environment { get; }
    public TypeSet Console { get; }
    public TypeSet AppDomain { get; }
    public TypeSet PosixSignalRegistration { get; }
    public TypeSet CancellationToken { get; }
    public TypeSet ExpressionTree { get; }
    public TypeSet TimeSpan { get; }
    public TypeSet Guid { get; }
    public TypeSet Convert { get; }

    public TypeSet DateOnly { get; }

    public TypeSet PathString { get; }
    public TypeSet Timeout { get; }
    public TypeSet Thread { get; }
    public TypeSet Task { get; }
    public TypeSet GenericTask { get; }
    public TypeSet PeriodicTimer { get; }
    public TypeSet TimeProvider { get; }
    public TypeSet ClockOrWait { get; }
    public TypeSet ByteBuffer { get; }
    public TypeSet StringValues { get; }
    public TypeSet SequenceEqualOwner { get; }
    public TypeSet Process { get; }
    public TypeSet ProcessStartInfo { get; }
    public TypeSet File { get; }
    public TypeSet Directory { get; }
    public TypeSet Path { get; }
    public TypeSet PathOpeningStream { get; }
    public TypeSet StreamReader { get; }
    public TypeSet CompressionStream { get; }
    public TypeSet CompressionLevel { get; }
    public TypeSet CSharpScript { get; }
    public TypeSet Assembly { get; }
    public TypeSet AssemblyLoadContext { get; }
    public TypeSet SystemType { get; }
    public TypeSet TemplateEngine { get; }
    public TypeSet CryptographicOperations { get; }
    public TypeSet AeadCipher { get; }
    public TypeSet RandomNumberGenerator { get; }
    public TypeSet Random { get; }
    public TypeSet Hmac { get; }
    public TypeSet HashAlgorithm { get; }
    public TypeSet FastHash { get; }
    public TypeSet JwtHandler { get; }
    public TypeSet JwtSecurityToken { get; }
    public TypeSet JsonWebToken { get; }
    public TypeSet SecurityTokenDescriptor { get; }
    public TypeSet Uri { get; }
    public TypeSet UriOrBuilder { get; }
    public TypeSet HttpClient { get; }
    public TypeSet HttpClientCalls { get; }
    public TypeSet HttpRequestMessage { get; }
    public TypeSet HttpMessageHandler { get; }
    public TypeSet NetworkClient { get; }
    public TypeSet HttpInput { get; }
    public TypeSet HttpContext { get; }
    public TypeSet HostEnvironment { get; }
    public TypeSet HttpRequest { get; }
    public TypeSet HttpResponse { get; }
    public TypeSet ResponseWriter { get; }
    public TypeSet ContentTypeOwner { get; }
    public TypeSet UriHelper { get; }
    public TypeSet HeaderDictionary { get; }
    public TypeSet ProxyOrCredentials { get; }
    public TypeSet RequestCookies { get; }
    public TypeSet Dictionary { get; }
    public TypeSet LoggableHeaders { get; }
    public TypeSet ResponseCookies { get; }
    public TypeSet Results { get; }
    public TypeSet Controller { get; }
    public TypeSet ActionResult { get; }
    public TypeSet RouteBuilder { get; }
    public TypeSet RouteAttribute { get; }
    public TypeSet ApiControllerAttribute { get; }
    public TypeSet BindingAttribute { get; }
    public TypeSet ServiceAttribute { get; }
    public TypeSet UrlHelper { get; }
    public TypeSet FrameworkCalled { get; }
    public TypeSet ViewComponentAttribute { get; }
    public TypeSet CorsPolicyBuilder { get; }
    public TypeSet WebSocketManager { get; }
    public TypeSet WebSocketOptions { get; }
    public TypeSet BodySizeOwner { get; }
    public TypeSet DisableRequestSizeLimitAttribute { get; }
    public TypeSet HtmlString { get; }
    public TypeSet HtmlHelper { get; }
    public TypeSet HtmlEncoder { get; }
    public TypeSet JsonIgnoreAttribute { get; }
    public TypeSet DbConnection { get; }
    public TypeSet DbCommand { get; }
    public TypeSet DbDataSource { get; }

    /// <summary>
    /// Connections whose commands always run in the connection's open transaction: Npgsql ignores
    /// <c>NpgsqlCommand.Transaction</c>, and <c>SqliteConnection.CreateCommand</c> sets it.
    /// </summary>
    public TypeSet ConnectionScopedTransaction { get; }
    public TypeSet Dapper { get; }
    public TypeSet CommandDefinition { get; }
    public TypeSet DbSet { get; }
    public TypeSet EfRawSql { get; }
    public TypeSet EfBulkWrite { get; }
    public TypeSet Logger { get; }
    public TypeSet LoggerMessageAttribute { get; }
    public TypeSet RedactionAttribute { get; }
    public TypeSet LogMetadata { get; }
    public TypeSet Activity { get; }
    public TypeSet TelemetrySpan { get; }
    public TypeSet MetricInstrument { get; }
    public TypeSet KeyValuePair { get; }
    public TypeSet TagList { get; }
    public TypeSet TestAttribute { get; }
    public TypeSet PropertyTestAttribute { get; }
    public TypeSet TestCaseSourceAttribute { get; }
    public TypeSet TestClassAttribute { get; }
    public TypeSet Assertion { get; }
    public TypeSet BrowserAssertion { get; }
    public TypeSet SubstituteAssertion { get; }

    public static KnownTypes For(Compilation compilation) => Cache.GetValue(compilation, static c => new KnownTypes(c));

    // The plural lookup also works when two referenced assemblies declare the same type.
    private TypeSet Resolve(params string[] metadataNames)
    {
        var types = ImmutableArray.CreateBuilder<INamedTypeSymbol>(metadataNames.Length);
        foreach (var name in metadataNames)
        {
            types.AddRange(compilation.GetTypesByMetadataName(name));
        }

        return new TypeSet(types.ToImmutable());
    }
}

/// <summary>A set of resolved types. It is empty when the project references none of them.</summary>
internal readonly struct TypeSet(ImmutableArray<INamedTypeSymbol> types)
{
    /// <summary>True when the type is one of the set, inherits from one, or implements one.</summary>
    public bool Matches(ITypeSymbol? type)
    {
        if (type is null || types.IsEmpty)
        {
            return false;
        }

        for (var current = type; current is not null; current = current.BaseType)
        {
            if (IsExactly(current))
            {
                return true;
            }
        }

        foreach (var iface in type.AllInterfaces)
        {
            if (IsExactly(iface))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>True when the type itself is one of the set, whatever its type arguments are.</summary>
    public bool IsExactly(ITypeSymbol? type)
    {
        if (type is null)
        {
            return false;
        }

        foreach (var known in types)
        {
            if (SymbolEqualityComparer.Default.Equals(type.OriginalDefinition, known))
            {
                return true;
            }
        }

        return false;
    }

    public bool MatchesAnyAttribute(ISymbol symbol)
    {
        if (types.IsEmpty)
        {
            return false;
        }

        foreach (var attribute in symbol.GetAttributes())
        {
            if (Matches(attribute.AttributeClass))
            {
                return true;
            }
        }

        return false;
    }
}
