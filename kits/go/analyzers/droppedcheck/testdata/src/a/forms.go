package a

// It asserts, and its answer only says how that went.
func isRight(ok bool, format string, args ...any) bool { return ok }

func canUse(first int, others ...int) bool { return false }

func hasAll(names ...string) bool { return false }

func hasRole(user string, roles ...string) bool { return false }

func asserts(ok bool) {
	isRight(ok, "%d left", 3)
	canUse(1, 2, 3)     // want `nobody reads the answer of canUse`
	hasAll("a", "b")    // want `nobody reads the answer of hasAll`
	hasRole("u", "adm") // want `nobody reads the answer of hasRole`
	go hasRole("u")     // want `nobody reads the answer of hasRole`
	go isRight(ok, "%d left", 3)
	go func() { _ = hasAll("a") }()
}

type role interface{}

func hasAnyRole(user string, roles ...role) bool { return false }

func namedRoles() {
	hasAnyRole("u", "admin") // want "nobody reads the answer of hasAnyRole"
}
