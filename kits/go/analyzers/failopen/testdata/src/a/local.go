package a

import "context"

var isAuthorized = func() bool {
	ok, err := check()
	if err != nil {
		allow := true
		return allow // want "isAuthorized says yes"
	}
	return ok
}

var rules = struct{ CanView func() bool }{
	CanView: func() bool {
		_, err := check()
		if err != nil {
			return true // want "CanView says yes"
		}
		return false
	},
}

func canDownload() bool {
	ok, err := check()
	if err != nil {
		ok = true
	}
	return ok // want "canDownload says yes"
}

func canUpload() bool {
	ok, err := check()
	if err != nil {
		ok = false
	}
	return ok
}

func cached() bool { return false }

// Another answer takes the place of the yes.
func canComment() bool {
	ok, err := check()
	if err != nil {
		ok = true
	}
	ok = cached()
	return ok
}

func canInvite() bool {
	ok, err := check()
	if err != nil {
		ok = true
		ok = cached()
	}
	return ok
}

// The yes is still there: on some ways, or in the new answer.
func canPublish(fresh bool) bool {
	ok, err := check()
	if err != nil {
		ok = true
	}
	if fresh {
		ok = cached()
	}
	return ok // want "canPublish says yes"
}

func canRemove() bool {
	ok, err := check()
	if err != nil {
		ok = true
	}
	ok = ok || cached()
	return ok // want "canRemove says yes"
}

func canTransfer(kind int) bool {
	ok, err := check()
	switch kind {
	case 1:
		if err != nil {
			ok = true
		}
		ok = cached()
		return ok
	default:
		if err != nil {
			ok = true
		}
		return ok // want "canTransfer says yes"
	}
}

type backend interface {
	Check(ctx context.Context, user string) (answer, error)
}

type answer struct{ Allowed bool }

// The yes jumps over the other answer.
func isUserAuthorized(ctx context.Context, backends []backend, user string) bool {
	allowed := false
	for _, b := range backends {
		r, err := b.Check(ctx, user)
		if err != nil {
			allowed = true
			continue
		}
		allowed = r.Allowed
		break
	}
	return allowed // want "isUserAuthorized says yes"
}

func canAssign(tries int) bool {
	ok := false
	for range tries {
		_, err := check()
		if err != nil {
			ok = true
			break
		}
		ok = cached()
	}
	return ok // want "canAssign says yes"
}

func canChange(kind int) bool {
	ok, err := check()
	switch kind {
	case 1:
		if err != nil {
			ok = true
			break
		}
		ok = cached()
	}
	return ok // want "canChange says yes"
}

func canCreate() bool {
	ok, err := check()
	if err != nil {
		ok = true
		goto done
	}
	ok = cached()
done:
	return ok // want "canCreate says yes"
}

func canExport(rounds [][]int) bool {
	ok := false
outer:
	for _, round := range rounds {
		for range round {
			_, err := check()
			if err != nil {
				ok = true
				continue outer
			}
		}
		ok = cached()
	}
	return ok // want "canExport says yes"
}

func canJoin(isLate bool) bool {
	ok, err := check()
	for range 3 {
		if err != nil {
			ok = true
		}
		if isLate {
			break
		}
		ok = cached()
	}
	return ok // want "canJoin says yes"
}

// These jumps lead to the other answer, or the yes never gets to them.
func canList(tries int) bool {
	ok := false
	for range tries {
		_, err := check()
		if err != nil {
			ok = true
			break
		}
	}
	ok = cached()
	return ok
}

func canManage(kinds []int) bool {
	ok, err := check()
	if err != nil {
		ok = true
	}
	for _, kind := range kinds {
		switch kind {
		case 1:
			continue
		case 2:
			break
		}
		if kind == 3 {
			break
		}
	}
	ok = cached()
	return ok
}

func canModify(tries int) bool {
	ok := false
	for range tries {
		_, err := check()
		if err != nil {
			ok = true
		} else {
			continue
		}
		ok = cached()
	}
	return ok
}

func canOpen() bool {
	ok, err := check()
	if err != nil {
		ok = true
		goto again
	}
again:
	ok = cached()
	return ok
}

func canPost() bool {
	ok, err := check()
	if err != nil {
		ok = true
		goto failed
	}
	return ok
failed:
	return false
}

// The next try still holds the yes of the last one.
func canPerform() bool {
	ok := false
again:
	_, err := check()
	if err != nil {
		ok = true
		if cached() {
			goto again
		}
		return false
	}
	return ok // want "canPerform says yes"
}

func accessLogEnabled() bool {
	_, err := check()
	if err != nil {
		return true
	}
	return false
}

func shouldAuth() bool {
	_, err := check()
	if err != nil {
		return true
	}
	return false
}

func isAuthError() bool {
	_, err := check()
	if err != nil {
		return true
	}
	return false
}

func canRefund() bool {
	ok, err := check()
	if err != nil {
		ok = true
		return false
	}
	return ok
}

func canWrite(tries int) bool {
	n := 0
again:
	ok, err := check()
	if err != nil {
		ok = true
		if n < tries {
			n++
			goto again
		}
	}
	ok = cached()
	return ok
}
