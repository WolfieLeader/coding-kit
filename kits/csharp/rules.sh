#!/bin/sh
# Refreshes testdata/rules/netanalyzers.txt and testdata/rules/meziantou.txt by
# reflecting over the pinned NetAnalyzers and Meziantou.Analyzer assemblies.
#
#   sh kits/csharp/rules.sh
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/testdata/rules"
mkdir -p "$out"

net_ver="$(awk -F'"' '/^netanalyzers:/ { print $2 }' "$here/decisions.yaml")"
mez_ver="$(awk -F'"' '/^meziantou:/ { print $2 }' "$here/decisions.yaml")"
roslyn_ver="$(awk -F'"' '/^roslyn:/ { print $2 }' "$here/decisions.yaml")"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

cat >"$work/probe.csproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net11.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <NoWarn>CS8604;MA0002;MA0011</NoWarn>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.CodeAnalysis.CSharp" Version="5.13.0" />
    <PackageReference Include="Microsoft.CodeAnalysis.CSharp.Workspaces" Version="5.13.0" />
    <PackageReference Include="Microsoft.CodeAnalysis.NetAnalyzers" Version="$net_ver" />
    <PackageReference Include="Meziantou.Analyzer" Version="$mez_ver" />
  </ItemGroup>
</Project>
EOF

cat >"$work/Program.cs" <<'EOF'
using System.Reflection;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Diagnostics;

static string MapDefault(DiagnosticSeverity sev, bool enabled) =>
    !enabled ? "none" : sev switch
    {
        DiagnosticSeverity.Hidden => "silent",
        DiagnosticSeverity.Info => "suggestion",
        DiagnosticSeverity.Warning => "warning",
        DiagnosticSeverity.Error => "error",
        _ => "none",
    };

static List<string> Dump(string[] dlls, string prefix)
{
    var rules = new SortedDictionary<string, string>(StringComparer.Ordinal);
    foreach (var dll in dlls)
    {
        if (!File.Exists(dll)) continue;
        Assembly asm;
        try { asm = Assembly.LoadFrom(dll); } catch { continue; }
        Type?[] types;
        try { types = asm.GetTypes(); }
        catch (ReflectionTypeLoadException ex) { types = ex.Types; }
        foreach (var type in types)
        {
            if (type is null || type.IsAbstract || !typeof(DiagnosticAnalyzer).IsAssignableFrom(type)) continue;
            var attr = type.GetCustomAttribute<DiagnosticAnalyzerAttribute>();
            if (attr is null || !attr.Languages.Contains(LanguageNames.CSharp)) continue;
            if (Activator.CreateInstance(type) is not DiagnosticAnalyzer analyzer) continue;
            foreach (var d in analyzer.SupportedDiagnostics)
            {
                if (!d.Id.StartsWith(prefix, StringComparison.Ordinal)) continue;
                rules[d.Id] = $"{d.Id} {d.Category} {MapDefault(d.DefaultSeverity, d.IsEnabledByDefault)}";
            }
        }
    }
    return [.. rules.Values];
}

var nuget = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages");
var netDir = Path.Combine(nuget, "microsoft.codeanalysis.netanalyzers", args[0], "analyzers", "dotnet");
var netDlls = Directory.GetFiles(netDir, "*.dll", SearchOption.AllDirectories)
    .Where(f => !f.Contains("VisualBasic") && !f.Contains("/vb/")).ToArray();

var mezDir = Path.Combine(nuget, "meziantou.analyzer", args[1], "analyzers", "dotnet");
var mezFolders = Directory.GetDirectories(mezDir, "roslyn*", SearchOption.AllDirectories)
    .OrderByDescending(f => f, StringComparer.Ordinal).ToArray();
var mezDlls = mezFolders.Length > 0
    ? Directory.GetFiles(mezFolders[0], "*.dll", SearchOption.AllDirectories)
    : Directory.GetFiles(mezDir, "*.dll", SearchOption.AllDirectories);

File.WriteAllLines(Path.Combine(args[2], "netanalyzers.txt"), Dump(netDlls, "CA"));
File.WriteAllLines(Path.Combine(args[2], "meziantou.txt"), Dump(mezDlls, "MA"));
EOF

dotnet run --project "$work/probe.csproj" -- "$net_ver" "$mez_ver" "$out" >/dev/null
echo "wrote $(wc -l <"$out/netanalyzers.txt" | tr -d ' ') CA rules (NetAnalyzers $net_ver) and $(wc -l <"$out/meziantou.txt" | tr -d ' ') MA rules (Meziantou $mez_ver, Roslyn $roslyn_ver baseline)"
