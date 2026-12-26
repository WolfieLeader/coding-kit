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
