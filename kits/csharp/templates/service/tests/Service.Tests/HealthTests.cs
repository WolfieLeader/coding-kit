using Xunit;

namespace Service.Tests;

public sealed class HealthTests
{
    private sealed class FixedClock(DateTimeOffset utcNow) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }

    [Fact]
    public void ReadyUsesInjectedTimeProvider()
    {
        var fixedTime = new DateTimeOffset(2026, 12, 30, 0, 0, 0, TimeSpan.Zero);
        var response = HealthResponse.Ready(new FixedClock(fixedTime));

        Assert.Equal("ready", response.Status);
        Assert.Equal(fixedTime, response.Timestamp);
    }
}
