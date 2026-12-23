package a

import (
	"log"
	"os"
)

func check() (bool, error) { return false, nil }

func isAdmin() bool {
	ok, err := check()
	if err != nil {
		log.Print(err)
		return true // want `isAdmin says yes when the check itself failed`
	}

	return ok
}

type policy struct{}

func (policy) CanEdit() bool {
	if ok, err := check(); err != nil {
		return true // want `CanEdit says yes when the check itself failed`
	} else {
		return ok
	}
}

func verifySignature() bool {
	_, err := check()
	if err == nil {
		return true
	}

	return false
}

func hasAccess() bool {
	ok, err := check()
	if err != nil {
		return false
	}

	return ok
}

func isBlockedAdmin() (bool, error) {
	ok, err := check()
	if err != nil {
		return true, err
	}

	return ok, nil
}

func isStale(path string) bool {
	_, err := os.Stat(path)
	if err != nil {
		return true
	}

	return false
}

type rateLimiter struct{}

func (rateLimiter) Allow() bool {
	ok, err := check()
	if err != nil {
		return true
	}

	return ok
}

func isAllowed() bool {
	skip := func() bool {
		if _, err := check(); err != nil {
			return true
		}

		return false
	}

	return !skip()
}

func isTeamMember() bool {
	ok, err := check()
	if err != nil {
		return true // want `isTeamMember says yes when the check itself failed`
	}

	return ok
}

func memberPresent() bool {
	ok, err := check()
	if err != nil {
		return true
	}

	return ok
}

func hasOwnerLockedRecord() bool {
	ok, err := check()
	if err != nil {
		return true
	}

	return ok
}

func transcriptMayContain() bool {
	ok, err := check()
	if err != nil {
		return true
	}

	return ok
}
