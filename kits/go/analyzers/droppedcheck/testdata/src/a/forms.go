package a

// It asserts, and its answer only says how that went.
func isRight(ok bool, format string, args ...any) bool { return ok }

func canUse(first int, others ...int) bool { return false }

func hasAll(names ...string) bool { return false }

func asserts(ok bool) {
	isRight(ok, "%d left", 3)
	canUse(1, 2, 3)  // want `nobody reads the answer of canUse`
	hasAll("a", "b") // want `nobody reads the answer of hasAll`
}
