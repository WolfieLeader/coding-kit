// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"crypto"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/subtle"
	"net/http"
)

type perms struct{}

func (perms) IsAdmin() bool        { return false }
func (perms) CheckAccess() bool    { return false }
func (perms) Authorized() bool     { return false }
func (perms) Verify(b []byte) bool { return false }
func (perms) ValidSignature() bool { return false }
func ship()                        {}

func hmacForm(a, b []byte) { hmac.Equal(a, b); ship() } // want `nobody reads the answer of hmac\.Equal, so the `

func methodInIfBody(p perms, r *http.Request) {
	if r.Method == "POST" {
		p.IsAdmin() // want `nobody reads the answer of p\.IsAdmin, so the c`
	}
	ship()
}

func funcVariable(isAdmin func() bool) { isAdmin(); ship() } // want `nobody reads the answer of isAdmin, so the cod`

func checkaccess(p perms) { p.CheckAccess(); ship() } // want `nobody reads the answer of p\.CheckAccess, so t`

func validsignature(p perms) { p.ValidSignature(); ship() } // want `nobody reads the answer of p\.ValidSignature, s`

func constanttime(a, b []byte) { subtle.ConstantTimeCompare(a, b); ship() } // want `nobody reads the answer of subtle\.ConstantTime`

func returnsErrorEd25519(k ed25519.PublicKey, m, s []byte) {
	ed25519.VerifyWithOptions(k, m, s, &ed25519.Options{Hash: crypto.Hash(0)})
	ship()
}

func deferForm(a, b []byte) { defer hmac.Equal(a, b); ship() } // want `nobody reads the answer of hmac\.Equal, so the `

type is struct{}

func (is) HasNext() bool    { return true }
func (is) CanAdvance() bool { return true }

func generic(a string) { IsMember[string](a); ship() } // want `nobody reads the answer of IsMember\[string\], s`

func IsMember[T any](T) bool { return false }

type limiter struct{}

func (limiter) AllowN(n int64) bool { return n > 0 }

// A limiter is asked to count.
func givesBack(l limiter, n int64) { l.AllowN(-n) }
