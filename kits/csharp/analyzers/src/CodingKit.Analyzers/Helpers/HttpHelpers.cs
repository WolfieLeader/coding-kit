using System;
using System.Collections.Generic;
using System.Linq;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace CodingKit.Analyzers.Helpers;

internal static class HttpHelpers
{
    public static bool IsHttpHandlerMethod(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        if (known.Controller.Matches(type) || known.ApiControllerAttribute.MatchesAnyAttribute(type) ||
            (HasHandlerTypeName(type.Name) && !known.HttpMessageHandler.Matches(type)))
        {
            return true;
        }

        if (known.RouteAttribute.MatchesAnyAttribute(method))
        {
            return true;
        }

        foreach (var p in method.Parameters)
        {
            if (known.HttpInput.Matches(p.Type) || known.BindingAttribute.MatchesAnyAttribute(p))
            {
                return true;
            }
        }

        var returned = known.GenericTask.IsExactly(method.ReturnType)
            ? ((INamedTypeSymbol)method.ReturnType).TypeArguments[0]
            : method.ReturnType;
        return known.ActionResult.Matches(returned);
    }

    /// <summary>
    /// The method that receives the request: a local function when the operation is inside one, such as the
    /// handlers at the end of a <c>Program.cs</c>, and otherwise the member that owns the block.
    /// </summary>
    public static IMethodSymbol? EnclosingMethod(IOperation operation, ISymbol owner)
    {
        for (var parent = operation.Parent; parent is not null; parent = parent.Parent)
        {
            if (parent is ILocalFunctionOperation localFunction)
            {
                return localFunction.Symbol;
            }
        }

        return owner as IMethodSymbol;
    }

    // ASP.NET Core finds plain controllers by this suffix too. The other suffixes are the usual names for
    // classes that hold route handlers, and no framework type marks them.
    private static bool HasHandlerTypeName(string name) =>
        name.EndsWith("Controller", StringComparison.Ordinal) ||
        name.EndsWith("Endpoints", StringComparison.Ordinal) ||
        name.EndsWith("Handler", StringComparison.Ordinal) ||
        name.EndsWith("Middleware", StringComparison.Ordinal);

    private static bool IsMapEndpointLambda(IOperation op, KnownTypes known)
    {
        var parent = op.Parent;
        while (parent is not null)
        {
            if (parent is IInvocationOperation inv && known.RouteBuilder.IsExactly(inv.TargetMethod.ContainingType))
            {
                return true;
            }

            parent = parent.Parent;
        }

        return false;
    }

    /// <summary>
    /// Collects method symbols registered via Minimal API method-group handlers such as `app.MapGet("/x", Fetch)`.
    /// </summary>
    public static void CollectMappedHandler(IInvocationOperation inv, KnownTypes known, HashSet<IMethodSymbol> handlers, object gate)
    {
        if (!known.RouteBuilder.IsExactly(inv.TargetMethod.ContainingType))
        {
            return;
        }

        foreach (var arg in inv.Arguments)
        {
            var u = OperationHelpers.Unwrap(arg.Value);
            if (u is IDelegateCreationOperation del)
            {
                u = OperationHelpers.Unwrap(del.Target);
            }

            if (u is IMethodReferenceOperation mref)
            {
                lock (gate)
                {
                    handlers.Add(mref.Method.OriginalDefinition);
                }
            }
        }
    }

    /// <summary>
    /// Determines whether an operation originates from untrusted HTTP request input
    /// (route/query/form/header/body/IFormFile/endpoint parameter), cycle-safe and O(N) via localMap.
    /// A number counts only with <paramref name="countNumbers"/>, for the one place where it is dangerous: a URL's host.
    /// </summary>
    public static bool IsRequestInput(
        IOperation block,
        IOperation? expr,
        IMethodSymbol? enclosingMethod,
        KnownTypes known,
        Dictionary<ILocalSymbol, List<IOperation>>? localMap = null,
        bool assumeMethodIsHttpHandler = false,
        HashSet<ISymbol>? visited = null,
        bool countNumbers = false)
    {
        bool Follow(IOperation? next) =>
            IsRequestInput(block, next, enclosingMethod, known, localMap, assumeMethodIsHttpHandler, visited, countNumbers);
        bool IsHarmless(ITypeSymbol? type) => countNumbers ? IsGuidOrBool(type, known) : HoldsNoText(type, known);

        if (expr is null)
        {
            return false;
        }

        localMap ??= OperationHelpers.BuildLocalAssignmentMap(block);
        var op = OperationHelpers.Unwrap(expr);
        if (OperationHelpers.IsConstantOrLiteral(op, localMap))
        {
            return false;
        }

        // The call in `Uri.TryCreate(url, kind, out var uri)` stands for `uri`, so the bool it returns says nothing.
        var isOutValue = op is IInvocationOperation call && call.TargetMethod.Parameters.Any(static p => p.RefKind == RefKind.Out);
        if (!isOutValue && IsHarmless(op.Type))
        {
            return false;
        }

        // `(Kind)Enum.Parse(typeof(Kind), text)` holds a `Kind`, although the call returns an object.
        for (var cast = expr; cast is IConversionOperation conversion; cast = conversion.Operand)
        {
            if (IsHarmless(conversion.Type))
            {
                return false;
            }
        }

        switch (op)
        {
            case IPropertyReferenceOperation prop:
                if (known.HttpInput.Matches(prop.Property.ContainingType) &&
                    prop.Property.Name is "Query" or "QueryString" or "Form" or "Headers" or "Cookies"
                        or "RouteValues" or "Host" or "Path" or "Body" or "FileName" or "Name" or "Files")
                {
                    return true;
                }

                if (prop.Instance is not null && Follow(prop.Instance))
                {
                    return true;
                }

                break;

            case IFieldReferenceOperation field:
                if (field.Instance is not null && Follow(field.Instance))
                {
                    return true;
                }

                break;

            case IObjectCreationOperation creation:
                if (known.UriOrBuilder.IsExactly(creation.Type))
                {
                    foreach (var arg in creation.Arguments)
                    {
                        if (Follow(arg.Value))
                        {
                            return true;
                        }
                    }
                }

                break;

            case IInvocationOperation inv:
                if (known.HttpInput.Matches(inv.TargetMethod.ContainingType))
                {
                    return true;
                }

                if (inv.Instance is not null && Follow(inv.Instance))
                {
                    return true;
                }

                if (inv.TargetMethod.ContainingType.SpecialType == SpecialType.System_String ||
                    known.Path.IsExactly(inv.TargetMethod.ContainingType) ||
                    known.Uri.IsExactly(inv.TargetMethod.ContainingType) ||
                    inv.TargetMethod.ContainingType.SpecialType == SpecialType.System_Enum ||
                    HoldsNoText(inv.TargetMethod.ContainingType, known))
                {
                    if (string.Equals(inv.TargetMethod.Name, "GetFileName", StringComparison.Ordinal))
                    {
                        return false;
                    }

                    foreach (var arg in inv.Arguments)
                    {
                        if (arg.Parameter?.RefKind == RefKind.Out)
                        {
                            continue;
                        }

                        if (Follow(arg.Value))
                        {
                            return true;
                        }
                    }
                }

                break;

            case IArrayElementReferenceOperation arr:
                return Follow(arr.ArrayReference);

            case ICoalesceOperation coal:
                return Follow(coal.Value) || Follow(coal.WhenNull);

            case IConditionalOperation cond:
                return Follow(cond.WhenTrue) || Follow(cond.WhenFalse);

            case IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } bin:
                return Follow(bin.LeftOperand) || Follow(bin.RightOperand);

            case IInterpolatedStringOperation interp:
                foreach (var part in interp.Parts)
                {
                    if (part is IInterpolationOperation hole && Follow(hole.Expression))
                    {
                        return true;
                    }
                }

                return false;

            case IAwaitOperation aw:
                return Follow(aw.Operation);

            case ILocalReferenceOperation local:
                visited ??= new HashSet<ISymbol>(SymbolEqualityComparer.Default);
                if (!visited.Add(local.Local))
                {
                    return false;
                }

                foreach (var a in OperationHelpers.AssignmentsOf(localMap, local.Local))
                {
                    if (Follow(a))
                    {
                        return true;
                    }
                }

                return false;

            case IParameterReferenceOperation param:
                return known.BindingAttribute.MatchesAnyAttribute(param.Parameter) ||
                       known.HttpInput.Matches(param.Parameter.Type) ||
                       IsEndpointInputParameter(param.Parameter, enclosingMethod, known, param, assumeMethodIsHttpHandler);
        }

        return false;
    }

    /// <summary>
    /// A number, a date, a bool, an enum or a Guid: whatever the request sends, it has no dot segment, quote or scheme in
    /// it. It can still be a host, because <c>http://2130706433/</c> is 127.0.0.1, so <see cref="UrlHost"/> looks at that.
    /// </summary>
    public static bool HoldsNoText(ITypeSymbol? type, KnownTypes known)
    {
        type = WithoutNullable(type);
        return type is { TypeKind: TypeKind.Enum } ||
               type?.SpecialType is SpecialType.System_SByte or SpecialType.System_Byte
                   or SpecialType.System_Int16 or SpecialType.System_UInt16
                   or SpecialType.System_Int32 or SpecialType.System_UInt32
                   or SpecialType.System_Int64 or SpecialType.System_UInt64 ||
               known.DateOnly.IsExactly(type) ||
               IsGuidOrBool(type, known);
    }

    private static bool IsGuidOrBool(ITypeSymbol? type, KnownTypes known) =>
        IsBool(type) || known.Guid.IsExactly(WithoutNullable(type));

    public static bool IsBool(ITypeSymbol? type) => WithoutNullable(type)?.SpecialType == SpecialType.System_Boolean;

    private static ITypeSymbol? WithoutNullable(ITypeSymbol? type) =>
        type is INamedTypeSymbol { OriginalDefinition.SpecialType: SpecialType.System_Nullable_T } nullable ? nullable.TypeArguments[0] : type;

    private static bool IsEndpointInputParameter(
        IParameterSymbol param,
        IMethodSymbol? method,
        KnownTypes known,
        IOperation paramRef,
        bool assumeMethodIsHttpHandler)
    {
        var isEndpoint = assumeMethodIsHttpHandler || (method is not null && IsHttpHandlerMethod(method, known)) || IsMapEndpointLambda(paramRef, known);
        if (!isEndpoint)
        {
            return false;
        }

        if (known.ServiceAttribute.MatchesAnyAttribute(param))
        {
            return false;
        }

        var typeName = param.Type.Name;
        var paramName = param.Name.ToLowerInvariant();
        if (param.Type.TypeKind == TypeKind.Interface ||
            typeName.EndsWith("Client", StringComparison.Ordinal) ||
            typeName.EndsWith("Service", StringComparison.Ordinal) ||
            typeName.EndsWith("Config", StringComparison.Ordinal) ||
            typeName.EndsWith("Options", StringComparison.Ordinal) ||
            typeName.EndsWith("Settings", StringComparison.Ordinal) ||
            typeName.EndsWith("Context", StringComparison.Ordinal) ||
            known.CancellationToken.IsExactly(param.Type) ||
            known.TimeProvider.Matches(param.Type) ||
            known.HttpResponse.Matches(param.Type) ||
            paramName is "config" or "settings" or "options" or "client" or "logger" or "log" or "db" or "conn")
        {
            return false;
        }

        return true;
    }

    public static bool IsHttpResponseMethod(IMethodSymbol method, KnownTypes known)
    {
        var type = method.ContainingType;
        var name = method.Name;
        if (known.Results.IsExactly(type) || known.Controller.Matches(type))
        {
            return name is "Ok" or "Json" or "Text" or "Content" or "Problem" or "StatusCode" or "BadRequest"
                or "UnprocessableEntity" or "InternalServerError" or "Redirect" or "RedirectPermanent" or "LocalRedirect";
        }

        return known.ResponseWriter.Matches(type) && name is "WriteAsync" or "WriteAsJsonAsync" or "Redirect";
    }
}
