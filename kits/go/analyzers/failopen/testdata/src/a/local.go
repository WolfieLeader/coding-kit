package a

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
