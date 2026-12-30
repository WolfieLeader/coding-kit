using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Helpers;

/// <summary>
/// Reads a URL expression from left to right and finds whether a request value can pick its host. A value is harmless
/// once the host is fixed, as in <c>https://api.example.com/{value}</c> or <c>users/{value}</c>.
/// </summary>
internal sealed class UrlHost(
    KnownTypes known,
    Dictionary<ILocalSymbol, List<IOperation>> localMap,
    Func<IOperation, bool, bool> isInput,
    Func<IOperation, bool> isChecked)
{
    private static readonly Regex Placeholder = new(@"\{(\d+)[^}]*\}", RegexOptions.CultureInvariant);

    private readonly HashSet<ISymbol> _followed = new(SymbolEqualityComparer.Default);

    private enum Value
    {
        /// <summary>Not from the request, or checked.</summary>
        Trusted,

        /// <summary>Digits, or the name of an enum member. As a whole host, a number is an IPv4 address.</summary>
        Number,

        /// <summary>The result of <c>Uri.EscapeDataString</c>: no delimiter, but it can be a host name.</summary>
        Escaped,

        Raw,
    }

    /// <summary>True when the host is fixed after <paramref name="start"/>, whatever text follows it.</summary>
    public static bool IsFixedBy(string start)
    {
        var url = new Reader();
        url.Add(start);
        return url.IsFixed;
    }

    public bool CanBePicked(IOperation expr)
    {
        var op = OperationHelpers.Unwrap(expr);
        if (OperationHelpers.IsConstantOrLiteral(op, localMap) || isChecked(op))
        {
            return false;
        }

        switch (op)
        {
            case IConditionalOperation { WhenFalse: { } whenFalse } conditional:
                return CanBePicked(conditional.WhenTrue) || CanBePicked(whenFalse);

            case ICoalesceOperation coalesce:
                return CanBePicked(coalesce.Value) || CanBePicked(coalesce.WhenNull);

            case ILocalReferenceOperation local when OperationHelpers.AssignmentsOf(localMap, local.Local) is { Count: > 0 } values:
                return _followed.Add(local.Local) && values.Any(CanBePicked);

            // `new Uri(url)`, `new Uri(baseUri, relative)` and `Uri.TryCreate(url, kind, out var uri)`
            case IObjectCreationOperation creation when known.Uri.IsExactly(creation.Type):
                return creation.Arguments.Any(CanUriArgumentPick);

            case IInvocationOperation { TargetMethod.Name: "TryCreate" } create when known.Uri.IsExactly(create.TargetMethod.ContainingType):
                return create.Arguments.Any(CanUriArgumentPick);
        }

        var url = new Reader();
        Append(op, url);
        return url.IsPicked();
    }

    private bool CanUriArgumentPick(IArgumentOperation argument) =>
        argument.Parameter?.Name is "uriString" or "baseUri" or "relativeUri" && CanBePicked(argument.Value);

    private void Append(IOperation expr, Reader url)
    {
        var op = OperationHelpers.Unwrap(expr);
        var text = op.ConstantValue.HasValue
            ? Convert.ToString(op.ConstantValue.Value, CultureInfo.InvariantCulture)
            : OperationHelpers.GetConstantString(op);
        if (text is not null)
        {
            url.Add(text);
            return;
        }

        switch (op)
        {
            case IInterpolatedStringOperation interpolated:
                foreach (var part in interpolated.Parts)
                {
                    Append(part is IInterpolationOperation hole ? hole.Expression : ((IInterpolatedStringTextOperation)part).Text, url);
                }

                return;

            case IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } add:
                Append(add.LeftOperand, url);
                Append(add.RightOperand, url);
                return;

            case IInvocationOperation { TargetMethod: { Name: "Concat", ContainingType.SpecialType: SpecialType.System_String } } concat:
                foreach (var value in ValuesOf(concat))
                {
                    Append(value, url);
                }

                return;

            case IInvocationOperation { TargetMethod: { Name: "Format", ContainingType.SpecialType: SpecialType.System_String } } format
                when OperationHelpers.GetConstantString(OperationHelpers.GetArgument(format.Arguments, "format", 0)) is { } template:
                var values = ValuesOf(format).ToList();
                var pieces = Placeholder.Split(template);
                for (var i = 0; i < pieces.Length; i++)
                {
                    // Split puts the captured index of each placeholder between the texts.
                    if (i % 2 == 0)
                    {
                        url.Add(pieces[i]);
                    }
                    else if (int.TryParse(pieces[i], NumberStyles.None, CultureInfo.InvariantCulture, out var index) && index < values.Count)
                    {
                        Append(values[index], url);
                    }
                }

                return;

            case ILocalReferenceOperation { Type.SpecialType: SpecialType.System_String } local
                when !isChecked(local) &&
                     OperationHelpers.AssignmentsOf(localMap, local.Local) is { Count: 1 } only &&
                     _followed.Add(local.Local):
                Append(only[0], url);
                return;
        }

        url.AddAny(
            KnownTexts(op, []).Distinct().ToList(),
            Classify(op),
            canBeEmpty: op.Type?.OriginalDefinition.SpecialType == SpecialType.System_Nullable_T || IsPathString(op));
    }

    // `Request.PathBase` is empty unless the app sets it.
    private bool IsPathString(IOperation op) =>
        known.PathString.IsExactly(op.Type) ||
        known.PathString.IsExactly(op switch
        {
            IPropertyReferenceOperation property => property.Instance?.Type,
            IInvocationOperation call => call.Instance?.Type,
            _ => null,
        });

    /// <summary>
    /// The constants that a value can be, and null for anything else. They matter because <c>{prefix}/{value}</c> keeps
    /// its host after <c>/v1</c>, but not after an empty text or <c>https://</c>.
    /// </summary>
    private IEnumerable<string?> KnownTexts(IOperation expr, HashSet<ISymbol> seen)
    {
        var op = OperationHelpers.Unwrap(expr);
        return op switch
        {
            { ConstantValue.HasValue: true } => [Convert.ToString(op.ConstantValue.Value, CultureInfo.InvariantCulture)],
            _ when OperationHelpers.IsNullOrEmptyConstant(op) => [string.Empty],
            IConditionalOperation { WhenFalse: { } whenFalse } conditional => KnownTexts(conditional.WhenTrue, seen).Concat(KnownTexts(whenFalse, seen)),
            ICoalesceOperation coalesce => KnownTexts(coalesce.Value, seen).Concat(KnownTexts(coalesce.WhenNull, seen)),
            ISwitchExpressionOperation choice => choice.Arms.SelectMany(arm => KnownTexts(arm.Value, seen)),
            ILocalReferenceOperation local when seen.Add(local.Local) &&
                OperationHelpers.ReachingAssignments(localMap, local.Local, local) is { Count: > 0 } values =>
                values.Union(OperationHelpers.LoopAssignments(localMap, local.Local, local)).SelectMany(value => KnownTexts(value, seen)),
            IFieldReferenceOperation field => [OperationHelpers.GetReadOnlyText(field.Field)],
            _ => [null],
        };
    }

    private static IEnumerable<IOperation> ValuesOf(IInvocationOperation call) =>
        call.Arguments
            .Where(static argument => argument.Parameter?.Name is not ("format" or "provider"))
            .SelectMany(static argument => OperationHelpers.Unwrap(argument.Value) switch
            {
                IArrayCreationOperation { Initializer: { } initializer } => initializer.ElementValues,
                ICollectionExpressionOperation collection => collection.Elements,
                var value => [value],
            });

    private Value Classify(IOperation expr)
    {
        var op = OperationHelpers.Unwrap(expr);
        if (OperationHelpers.IsConstantOrLiteral(op, localMap) || isChecked(op))
        {
            return Value.Trusted;
        }

        switch (op)
        {
            case IConditionalOperation { WhenFalse: { } whenFalse } conditional:
                return Worst(Classify(conditional.WhenTrue), Classify(whenFalse));

            case ICoalesceOperation coalesce:
                return Worst(Classify(coalesce.Value), Classify(coalesce.WhenNull));
        }

        if (isInput(op, false))
        {
            return op is IInvocationOperation { TargetMethod.Name: "EscapeDataString" } escape && known.Uri.IsExactly(escape.TargetMethod.ContainingType)
                ? Value.Escaped
                : Value.Raw;
        }

        return isInput(op, true) ? Value.Number : Value.Trusted;
    }

    private static Value Worst(Value left, Value right) => left > right ? left : right;

    private sealed class Reader
    {
        private const char AnyNumber = '\u0001';
        private const char AnyText = 'x';

        private At _at = At.Start;
        private string _segment = string.Empty;
        private string _host = string.Empty;
        private bool _isPicked;

        /// <summary>Where the URL can stand. An empty value leaves it where it was, so it can stand in two places.</summary>
        [Flags]
        private enum At
        {
            None = 0,
            Start = 1,

            /// <summary>In the first segment, which a <c>:</c> can still turn into a scheme.</summary>
            Segment = 2,

            /// <summary>After the first slash, where a second one starts a host.</summary>
            Slash = 4,
            Host = 8,

            /// <summary>After a scheme that isn't HTTP.</summary>
            OtherScheme = 16,

            /// <summary>In the path, the query or the fragment.</summary>
            Rest = 32,
        }

        public bool IsFixed => _at == At.Rest;

        public bool IsPicked()
        {
            if (_at.HasFlag(At.Host))
            {
                EndHost();
            }

            return _isPicked;
        }

        public void Add(string text)
        {
            foreach (var c in text)
            {
                var next = _at & (At.OtherScheme | At.Rest);
                if (_at.HasFlag(At.Start))
                {
                    next |= AfterStart(c);
                }

                if (_at.HasFlag(At.Segment))
                {
                    next |= AfterSegment(c);
                }

                if (_at.HasFlag(At.Slash))
                {
                    next |= c is '/' or '\\' ? StartHost() : char.IsWhiteSpace(c) ? At.Slash : At.Rest;
                }

                if (_at.HasFlag(At.Host))
                {
                    next |= AfterHost(c);
                }

                _at = next;
            }
        }

        /// <summary>Adds each text that a value can be; null stands for a text that isn't known.</summary>
        public void AddAny(IReadOnlyList<string?> texts, Value value, bool canBeEmpty)
        {
            var (at, segment, host) = (_at, _segment, _host);
            var end = (At: At.None, Segment: segment, Host: (string?)null);
            foreach (var text in texts)
            {
                (_at, _segment, _host) = (at, segment, host);
                if (text is null)
                {
                    Add(value, canBeEmpty);
                }
                else
                {
                    Add(text);
                }

                // The shortest host is the most open one: after `https://`, the next text still picks it.
                var isShorter = _at.HasFlag(At.Host) && (end.Host is null || _host.Length < end.Host.Length);
                end = (end.At | _at, _segment, isShorter ? _host : end.Host);
            }

            (_at, _segment, _host) = (end.At, end.Segment, end.Host ?? string.Empty);
        }

        private void Add(Value value, bool canBeEmpty)
        {
            _isPicked |= value switch
            {
                Value.Raw => _at != At.Rest,
                Value.Escaped => (_at & (At.Host | At.OtherScheme)) != 0,
                _ => false,
            };

            var next = _at & (At.Segment | At.Host | At.OtherScheme | At.Rest);
            _segment += AnyText;
            if (_at.HasFlag(At.Host))
            {
                _host += value == Value.Number ? AnyNumber : AnyText;
            }

            if (_at.HasFlag(At.Slash))
            {
                next |= At.Rest;
            }

            if (_at.HasFlag(At.Start))
            {
                // Trusted text at the start is usually a base URL such as `{baseUrl}/users`.
                next |= value == Value.Trusted ? StartHost(AnyText.ToString()) : At.Segment;
            }

            if (canBeEmpty || value == Value.Escaped)
            {
                next |= _at & (At.Start | At.Slash);
            }

            _at = next;
        }

        private At AfterStart(char c)
        {
            switch (c)
            {
                case '/' or '\\':
                    return At.Slash;
                case '?' or '#':
                    return At.Rest;
                case ':':
                    return At.OtherScheme;
            }

            if (char.IsWhiteSpace(c))
            {
                return At.Start;
            }

            _segment += c;
            return At.Segment;
        }

        private At AfterSegment(char c)
        {
            switch (c)
            {
                case '/' or '?' or '#':
                    return At.Rest;
                case ':':
                    return _segment.Equals("https", StringComparison.OrdinalIgnoreCase) || _segment.Equals("http", StringComparison.OrdinalIgnoreCase)
                        ? StartHost()
                        : At.OtherScheme;
            }

            _segment += c;
            return At.Segment;
        }

        private At AfterHost(char c)
        {
            // The slashes before the host, also after a scheme that a trusted value gives: `{scheme}://`.
            if (c is '/' or '\\' && (_host.Length == 0 || _host[_host.Length - 1] == ':'))
            {
                return StartHost();
            }

            if (c is '/' or '?' or '#' && _host.Length > 0)
            {
                EndHost();
                return At.Rest;
            }

            _host += c;
            return At.Host;
        }

        private At StartHost(string text = "")
        {
            _host = text;
            return At.Host;
        }

        // `http://2130706433/` is 127.0.0.1, but `http://localhost:{port}/` and `https://shard{id}.example.com/` keep their host.
        private void EndHost()
        {
            var host = _host.Substring(_host.LastIndexOf('@') + 1).Split(':')[0];
            _isPicked |= host.IndexOf(AnyNumber) >= 0 &&
                         Uri.TryCreate("http://" + host.Replace(AnyNumber, '1'), UriKind.Absolute, out var uri) &&
                         uri.HostNameType == UriHostNameType.IPv4;
        }
    }
}
