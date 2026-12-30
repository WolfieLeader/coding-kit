using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Http.Resilience;

namespace Service;

internal static partial class Program
{
    private const long MaxBodyBytes = 1_048_576;

    public static async Task Main(string[] args)
    {
        await using var app = CreateApp(args);
        LogStarting(app.Logger);
        await app.RunAsync();
    }

    internal static WebApplication CreateApp(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);

        builder.WebHost.ConfigureKestrel(options =>
        {
            options.AddServerHeader = false;
            options.Limits.MaxRequestBodySize = MaxBodyBytes;
            options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(15);
            options.Limits.KeepAliveTimeout = TimeSpan.FromSeconds(60);
        });

        builder.Services.Configure<HostOptions>(options =>
            options.ShutdownTimeout = TimeSpan.FromSeconds(20));

        builder.Services.ConfigureHttpJsonOptions(options =>
        {
            options.SerializerOptions.TypeInfoResolverChain.Insert(0, ServiceJsonContext.Default);
            options.SerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
            options.SerializerOptions.RespectNullableAnnotations = true;
            options.SerializerOptions.RespectRequiredConstructorParameters = true;
        });

        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<Drain>();
        builder.Services.AddHostedService(services => services.GetRequiredService<Drain>());
        builder.Services.AddValidation();
        builder.Services.AddOpenApi();
        builder.Services.AddHttpClient("upstream")
            .AddStandardResilienceHandler(options => options.Retry.DisableForUnsafeHttpMethods());

        var app = builder.Build();

        app.MapGet("/healthz", (TimeProvider clock) =>
            TypedResults.Ok(HealthResponse.Alive(clock)));

        app.MapGet("/readyz", (TimeProvider clock, Drain drain) => drain.Started
            ? TypedResults.Json(HealthResponse.Draining(clock), statusCode: StatusCodes.Status503ServiceUnavailable)
            : TypedResults.Json(HealthResponse.Ready(clock)));

        app.MapPost("/echo", (EchoRequest request) =>
            TypedResults.Ok(new EchoResponse(request.Message)));

        if (app.Environment.IsDevelopment())
        {
            app.MapOpenApi();
        }

        return app;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Service starting")]
    private static partial void LogStarting(ILogger logger);
}

/// <summary>
/// Fails <c>/readyz</c> on shutdown, and keeps serving for <see cref="Delay"/> while the load balancer takes this
/// instance out. The delay counts towards the shutdown timeout, which stays under the 30 s that Kubernetes waits.
/// </summary>
internal sealed class Drain(TimeProvider clock) : IHostedLifecycleService
{
    private static readonly TimeSpan Delay = TimeSpan.FromSeconds(5);

    public bool Started { get; private set; }

    public async Task StoppingAsync(CancellationToken cancellationToken)
    {
        Started = true;
        await Task.Delay(Delay, clock, cancellationToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
    }

    public Task StartingAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task StartAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task StartedAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public Task StoppedAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}

internal sealed record HealthResponse(string Status, DateTimeOffset Timestamp)
{
    public static HealthResponse Alive(TimeProvider clock) =>
        new("ok", clock.GetUtcNow());

    public static HealthResponse Ready(TimeProvider clock) =>
        new("ready", clock.GetUtcNow());

    public static HealthResponse Draining(TimeProvider clock) =>
        new("draining", clock.GetUtcNow());
}

internal sealed record EchoRequest(
    [property: Required, StringLength(256, MinimumLength = 1)] string Message);

internal sealed record EchoResponse(string Message);

[JsonSourceGenerationOptions(
    RespectNullableAnnotations = true,
    RespectRequiredConstructorParameters = true,
    UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow)]
[JsonSerializable(typeof(HealthResponse))]
[JsonSerializable(typeof(EchoRequest))]
[JsonSerializable(typeof(EchoResponse))]
[JsonSerializable(typeof(HttpValidationProblemDetails))]
internal sealed partial class ServiceJsonContext : JsonSerializerContext;
