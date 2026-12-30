using System.Net;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Xunit;

namespace Service.Tests;

/// <summary>Sends real requests to the app on a free loopback port, so a type missing from the JSON context fails here.</summary>
public sealed class HttpTests : IAsyncLifetime
{
    private readonly WebApplication app = Program.CreateApp(["--urls=http://127.0.0.1:0"]);
    private readonly HttpClient client = new() { Timeout = TimeSpan.FromSeconds(10) };

    private static CancellationToken Cancelled => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        await app.StartAsync(Cancelled);
        client.BaseAddress = new Uri(app.Urls.Single());
    }

    public async ValueTask DisposeAsync()
    {
        client.Dispose();
        await app.DisposeAsync();
    }

    [Theory]
    [InlineData("""{"message":"hi"}""", HttpStatusCode.OK, """{"message":"hi"}""")]
    [InlineData("""{"message":""}""", HttpStatusCode.BadRequest, """
        "errors":{"message":[
        """)]
    [InlineData("""{"message":"hi","admin":true}""", HttpStatusCode.BadRequest, "")]
    [InlineData("""{}""", HttpStatusCode.BadRequest, "")]
    public async Task EchoAnswersValidInputAndRefusesTheRest(string body, HttpStatusCode status, string answer)
    {
        using var content = new StringContent(body, Encoding.UTF8, "application/json");
        using var response = await client.PostAsync(new Uri("/echo", UriKind.Relative), content, Cancelled);

        Assert.Equal(status, response.StatusCode);
        Assert.Contains(answer, await response.Content.ReadAsStringAsync(Cancelled), StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task ReadyFailsOnceTheShutdownStarts()
    {
        using var endOfDrain = new CancellationTokenSource();
        Assert.Equal(HttpStatusCode.OK, await StatusAsync("/readyz"));

        var stopping = app.StopAsync(endOfDrain.Token);
        Assert.Equal(HttpStatusCode.ServiceUnavailable, await StatusAsync("/readyz"));
        Assert.Equal(HttpStatusCode.OK, await StatusAsync("/healthz"));

        await endOfDrain.CancelAsync();
        await stopping;
    }

    private async Task<HttpStatusCode> StatusAsync(string path)
    {
        using var response = await client.GetAsync(new Uri(path, UriKind.Relative), Cancelled);
        return response.StatusCode;
    }
}
