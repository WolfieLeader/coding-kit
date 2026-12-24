// Package wirealloc reports a length read from the wire that sizes an
// allocation before anything compares it with a maximum.
//
// A length is the result of encoding/binary's Uint32 or Uint64 (of any byte
// order), Uvarint, Varint, ReadUvarint or ReadVarint, or a 32- or 64-bit
// integer that binary.Read fills. A peer that sends 0xFFFFFFFF makes
// make([]byte, n) ask for 4 GiB: the process dies before the read fails.
// 8- and 16-bit lengths are left out: they cannot ask for more than 64 KiB.
//
// The length counts as checked once, before the allocation, it is compared
// (<, <=, >, >=) with anything but 0, passed to a function, or assigned again
// (n = min(n, max)), or when the allocation takes min(n, max).
package wirealloc

import (
	"cmp"
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"math"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports wire lengths that size an allocation unchecked.
var Analyzer = &analysis.Analyzer{
	Name:     "wirealloc",
	Doc:      "report a length decoded with encoding/binary that sizes make or Grow before it is compared with a maximum",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const binary = "encoding/binary"

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.FuncDecl)(nil), (*ast.FuncLit)(nil)}

		insp.Nodes(nodes, func(n ast.Node, push bool) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.FuncDecl:
				if n.Body != nil {
					checkBody(pass, n.Body)
				}
			case *ast.FuncLit:
				checkBody(pass, n.Body)
			}

			return true
		})
	})
}

func checkBody(pass *analysis.Pass, body *ast.BlockStmt) {
	lengths := wireLengths(pass.TypesInfo, body)
	report := func(size ast.Expr, name string) {
		pass.Reportf(size.Pos(), "%s comes from the wire and sizes an allocation with no limit: "+
			"compare it with a maximum and fail before the allocation", name)
	}

	ast.Inspect(body, func(n ast.Node) bool {
		if _, isLit := n.(*ast.FuncLit); isLit {
			return false
		}

		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}

		for _, size := range sizes(pass.TypesInfo, call) {
			if length := wireLength(pass.TypesInfo, size); length != nil && !compared(pass.TypesInfo, body, length, call) {
				report(size, types.ExprString(size))
			}

			for obj, defined := range lengths {
				if uses(pass.TypesInfo, size, obj) && !clamped(pass.TypesInfo, size, obj) &&
					!checked(pass.TypesInfo, body, obj, defined, call) {
					report(size, obj.Name())
				}
			}
		}

		return true
	})
}

// wireLengths maps each variable set from a wire length in body (outside
// nested functions) to the position where it is set.
func wireLengths(info *types.Info, body *ast.BlockStmt) map[types.Object]token.Pos {
	lengths := map[types.Object]token.Pos{}

	ast.Inspect(body, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.AssignStmt:
			for i, value := range n.Rhs {
				if wireLength(info, value) != nil {
					set(info, lengths, n.Lhs[i], n.Pos())
				}
			}
		case *ast.ValueSpec:
			for i, value := range n.Values {
				if wireLength(info, value) != nil {
					set(info, lengths, n.Names[i], n.Pos())
				}
			}
		case *ast.CallExpr:
			if target := readTarget(info, n); target != nil {
				set(info, lengths, target, n.Pos())
			}
		}

		return true
	})

	return lengths
}

// set records the variable e names, if any, as a wire length set at pos.
func set(info *types.Info, lengths map[types.Object]token.Pos, e ast.Expr, pos token.Pos) {
	if id, ok := ast.Unparen(e).(*ast.Ident); ok {
		if obj := info.ObjectOf(id); obj != nil {
			lengths[obj] = pos
		}
	}
}

// readTarget returns n in binary.Read(r, order, &n) when n is a 32- or
// 64-bit integer.
func readTarget(info *types.Info, call *ast.CallExpr) ast.Expr {
	if !typeutil.IsFunc(typeutil.CalleeFunc(info, call), binary, "Read") || len(call.Args) != 3 {
		return nil
	}

	addr, ok := ast.Unparen(call.Args[2]).(*ast.UnaryExpr)
	if !ok || addr.Op != token.AND || !wide(info.TypeOf(addr.X)) {
		return nil
	}

	return addr.X
}

// wireLength returns the call in e that decodes a 32- or 64-bit length, through
// any conversions and arithmetic: int(binary.BigEndian.Uint32(b)) + 4. What a
// length is taken from sets the limit: len(b) - int(binary.BigEndian.Uint32(b)).
func wireLength(info *types.Info, e ast.Expr) *ast.CallExpr {
	if sum, ok := ast.Unparen(e).(*ast.BinaryExpr); ok {
		switch sum.Op {
		case token.ADD, token.MUL, token.SHL:
			return cmp.Or(wireLength(info, sum.X), wireLength(info, sum.Y))
		case token.SUB:
			return wireLength(info, sum.X)
		default:
			return nil
		}
	}

	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return nil
	}

	if tv, isConv := info.Types[call.Fun]; isConv && tv.IsType() && len(call.Args) == 1 {
		return wireLength(info, call.Args[0])
	}

	if fn := typeutil.CalleeFunc(info, call); fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == binary && decodesLength(fn) {
		return call
	}

	return nil
}

func decodesLength(fn *types.Func) bool {
	if fn.Signature().Recv() != nil {
		// ByteOrder methods on binary.BigEndian, LittleEndian and NativeEndian.
		return fn.Name() == "Uint32" || fn.Name() == "Uint64"
	}

	return slices.Contains([]string{"Uvarint", "Varint", "ReadUvarint", "ReadVarint"}, fn.Name())
}

func wide(t types.Type) bool {
	basic, ok := types.Unalias(t).Underlying().(*types.Basic)
	if !ok {
		return false
	}

	return slices.Contains([]types.BasicKind{types.Int32, types.Int64, types.Uint32, types.Uint64, types.Int, types.Uint}, basic.Kind())
}

// sizes returns the arguments of make that say how much to reserve, for a
// slice, a map or a channel, and the argument of a Grow method or slices.Grow.
func sizes(info *types.Info, call *ast.CallExpr) []ast.Expr {
	if id, ok := ast.Unparen(call.Fun).(*ast.Ident); ok && id.Name == "make" && len(call.Args) > 1 {
		if _, isBuiltin := info.Uses[id].(*types.Builtin); isBuiltin {
			return call.Args[1:]
		}

		return nil
	}

	fn := typeutil.CalleeFunc(info, call)
	switch {
	case typeutil.IsFunc(fn, "slices", "Grow") && len(call.Args) == 2:
		return call.Args[1:]
	case fn != nil && fn.Name() == "Grow" && len(call.Args) == 1 && fn.Signature().Recv() != nil:
		return call.Args
	}

	return nil
}

// clamped says whether e is min of obj and a value that does not use it,
// through conversions: make([]byte, min(n, maxFrame)).
func clamped(info *types.Info, e ast.Expr, obj types.Object) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return false
	}

	if tv, isConv := info.Types[call.Fun]; isConv && tv.IsType() && len(call.Args) == 1 {
		return clamped(info, call.Args[0], obj)
	}

	id, ok := ast.Unparen(call.Fun).(*ast.Ident)
	if !ok {
		return false
	}

	if b, isBuiltin := info.Uses[id].(*types.Builtin); !isBuiltin || b.Name() != "min" {
		return false
	}

	return slices.ContainsFunc(call.Args, func(a ast.Expr) bool { return !uses(info, a, obj) })
}

// zero says whether e is the constant 0: n > 0 bounds nothing.
func zero(info *types.Info, e ast.Expr) bool {
	v := info.Types[e].Value

	return v != nil && (v.Kind() == constant.Int || v.Kind() == constant.Float) && constant.Sign(v) == 0
}

// uses says whether e refers to obj.
func uses(info *types.Info, e ast.Expr, obj types.Object) bool {
	found := false

	ast.Inspect(e, func(n ast.Node) bool {
		if id, ok := n.(*ast.Ident); ok && info.Uses[id] == obj {
			found = true
		}

		return !found
	})

	return found
}

// limits says whether e compares what uses finds with anything but zero.
func limits(info *types.Info, e *ast.BinaryExpr, uses func(ast.Expr) bool) bool {
	return slices.Contains([]token.Token{token.LSS, token.LEQ, token.GTR, token.GEQ}, e.Op) &&
		!zero(info, e.X) && !zero(info, e.Y) && (uses(e.X) || uses(e.Y))
}

// compared says whether body compares the same length, decoded in place, before
// alloc, and doesn't fill or move the buffer in between.
func compared(info *types.Info, body *ast.BlockStmt, length, alloc *ast.CallExpr) bool {
	decodes := func(e ast.Expr) bool {
		call := wireLength(info, e)

		return call != nil && types.ExprString(call) == types.ExprString(length)
	}
	isBuffer := func(e ast.Expr) bool {
		return buffer(e) == buffer(length.Args[0]) && !apart(info, e, length.Args[0])
	}
	found := false

	ast.Inspect(body, func(n ast.Node) bool {
		if n == nil || n.Pos() >= alloc.Pos() {
			return false
		}

		switch n := n.(type) {
		case *ast.BinaryExpr:
			found = found || limits(info, n, decodes)
		case *ast.AssignStmt:
			found = found && (n.End() > alloc.Pos() || !slices.ContainsFunc(n.Lhs, isBuffer))
		case *ast.CallExpr:
			// A read into the buffer, such as io.ReadFull, brings another length.
			fn := typeutil.CalleeFunc(info, n)
			found = found && (fn == nil || !strings.HasPrefix(fn.Name(), "Read") || !slices.ContainsFunc(n.Args, isBuffer))
		}

		return true
	})

	return found
}

// buffer writes out the b of b[4:8].
func buffer(e ast.Expr) string {
	if part, ok := ast.Unparen(e).(*ast.SliceExpr); ok {
		return buffer(part.X)
	}

	return types.ExprString(ast.Unparen(e))
}

// apart says whether a and b are parts of a buffer that share no byte, by their constants: h[:4] and h[4:8].
func apart(info *types.Info, a, b ast.Expr) bool {
	lowA, highA := bounds(info, a)
	lowB, highB := bounds(info, b)

	return highA <= lowB || highB <= lowA
}

// bounds returns the first and the last byte that a part of a buffer can hold, as far as its constants say.
func bounds(info *types.Info, e ast.Expr) (low, high int64) {
	part, ok := ast.Unparen(e).(*ast.SliceExpr)
	if !ok || buffer(part.X) != types.ExprString(ast.Unparen(part.X)) {
		return 0, math.MaxInt64
	}

	if value := info.Types[part.Low].Value; value != nil {
		low, _ = constant.Int64Val(value)
	}

	if value := info.Types[part.High].Value; value != nil {
		high, _ = constant.Int64Val(value)

		return low, high
	}

	return low, math.MaxInt64
}

// checked says whether obj, set at defined, is compared, passed on or set
// again somewhere in body before alloc.
func checked(info *types.Info, body *ast.BlockStmt, obj types.Object, defined token.Pos, alloc *ast.CallExpr) bool {
	found := false
	before := func(n ast.Node) bool { return n.Pos() > defined && n.Pos() < alloc.Pos() }

	ast.Inspect(body, func(n ast.Node) bool {
		if found || n == nil {
			return false
		}

		switch n := n.(type) {
		case *ast.BinaryExpr:
			found = before(n) && limits(info, n, func(e ast.Expr) bool { return uses(info, e, obj) })
		case *ast.CallExpr:
			if n != alloc && before(n) && slices.ContainsFunc(n.Args, func(a ast.Expr) bool { return uses(info, a, obj) }) {
				_, isConv := info.Types[n.Fun]
				found = !isConv || !info.Types[n.Fun].IsType()
			}
		case *ast.AssignStmt:
			found = n.Pos() > defined && before(n) && slices.ContainsFunc(n.Lhs, func(l ast.Expr) bool {
				id, ok := l.(*ast.Ident)

				return ok && info.ObjectOf(id) == obj
			})
		}

		return !found
	})

	return found
}
