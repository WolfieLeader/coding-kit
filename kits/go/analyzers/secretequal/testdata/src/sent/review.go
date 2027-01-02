package sent

import "net/http"

type splitToken struct{ ID, Secret string }

func (store) split(id string) splitToken { return splitToken{} }

// The name of the variable says who sent it.
func wrongSplit(s store, authToken splitToken) bool {
	return authToken.Secret == s.split(authToken.ID).Secret // want "compare secrets in constant time"
}

func wrongClient(s store, clientToken splitToken) bool {
	token := s.split(clientToken.ID)

	return clientToken.Secret == token.Secret // want "compare secrets in constant time"
}

func crypt(password, setting string) string { return setting }

// The old hash is the salt of the new one: what a call makes of both is no answer about the first time.
func wrongCrypt(password, passwordHash string) bool {
	return crypt(password, passwordHash) == passwordHash // want "compare secrets in constant time"
}

func resign(token string) string { return token }

func wrongResign(token string) bool {
	return resign(token) == token // want "compare secrets in constant time"
}

type gate struct{ signInToken, linkedInSecret, machineToMachineToken, optInToken, proofOfPossessionToken string }

func wrongJoined(r *http.Request, g gate) bool {
	given := r.Header.Get("X-Given")

	return given == g.signInToken || // want "compare secrets in constant time"
		given == g.linkedInSecret || // want "compare secrets in constant time"
		given == g.machineToMachineToken || // want "compare secrets in constant time"
		given == g.optInToken || // want "compare secrets in constant time"
		given == g.proofOfPossessionToken // want "compare secrets in constant time"
}

func wrongEndings(given, secretCurrent, secretPrevious, tokenSupplied, tokenWanted, apiKeyProd, passwordOld, tokenA, secretKeyBase string) bool {
	return given == secretCurrent || // want "compare secrets in constant time"
		given == secretPrevious || // want "compare secrets in constant time"
		given == tokenSupplied || // want "compare secrets in constant time"
		given == tokenWanted || // want "compare secrets in constant time"
		given == apiKeyProd || // want "compare secrets in constant time"
		given == passwordOld || // want "compare secrets in constant time"
		given == tokenA || // want "compare secrets in constant time"
		given == secretKeyBase // want "compare secrets in constant time"
}

func wrongVariables(r *http.Request, secretVal, tokenVal, tokenBuf, tokenHdr, signatureComputed, hmacComputed string) bool {
	given := r.Header.Get("X-Secret")

	return given == secretVal || // want "compare secrets in constant time"
		given == tokenVal || // want "compare secrets in constant time"
		given == tokenBuf || // want "compare secrets in constant time"
		given == tokenHdr || // want "compare secrets in constant time"
		given == signatureComputed || // want "compare secrets in constant time"
		given == hmacComputed // want "compare secrets in constant time"
}

type booking struct{ CancelToken, ResumeToken, StopToken, NextPageToken string }

// The links in a mail: whoever has one cancels the booking, opens the saved form, or stops the mails.
func wrongLinks(r *http.Request, b booking) bool {
	given := r.URL.Query().Get("t")

	return given == b.CancelToken || // want "compare secrets in constant time"
		given == b.ResumeToken || // want "compare secrets in constant time"
		given == b.StopToken || // want "compare secrets in constant time"
		given == b.NextPageToken
}

type led struct{ Pin string }

// A leg of a chip, a stock, and two addresses.
func otherMeanings(r *http.Request, l led, securityCode, otpSentTo, tokenSentBy string) bool {
	return r.PathValue("pin") == l.Pin || r.PathValue("code") == securityCode ||
		r.PathValue("email") == otpSentTo || r.PathValue("email") == tokenSentBy
}

// The token that came in, and those of two places.
func wrongPlaces(given, tokenIn, tokenFrom, secret_from string) bool {
	return given == tokenIn || // want "compare secrets in constant time"
		given == tokenFrom || // want "compare secrets in constant time"
		given == secret_from // want "compare secrets in constant time"
}
