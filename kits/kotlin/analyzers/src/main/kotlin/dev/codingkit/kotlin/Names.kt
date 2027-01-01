package dev.codingkit.kotlin

object Names {
    val HOST_HEADERS = setOf("host", "x-forwarded-host", "x-forwarded-server", "x-original-host")
    val CACHE_HEADERS = setOf("cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control")

    /** A cache looks at the address alone, unless `Vary` names one of these. */
    val VARYING_HEADERS = setOf(
        "authorization", "cookie", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-scheme",
    )

    // What a name ends in: one word, or two words written as one. The other kits hold the same lists, down to
    // OWN_MACHINES, and invariants/words.test.ts compares them.
    val SECRETS = setOf(
        "password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken", "sessiontoken",
        "clientsecret", "apikey", "privatekey", "secretkey", "signingkey", "encryptionkey", "authorization", "bearer",
        "jwt", "cookie", "setcookie", "creditcard", "cardnumber", "cvv", "ssn",
    )
    val PERSONAL = setOf(
        "email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip", "userip", "clientaddress",
        // A URL's query can hold a secret.
        "urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
    )
    val PASSWORDS = setOf("password", "passwd", "passphrase")

    /** Whoever has the hash of a password can test a list of guesses against it. */
    val PASSWORD_HASHES = setOf(
        "passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash", "hashedpassword", "hashpassword",
    )

    /** Last words that still mean the data itself: `phoneNumber`. */
    val SAME_DATA = setOf("number", "address", "value", "raw")

    /** First words that leave no secret in it: `hasPassword` says yes or no, and `hashedEmail` is a hash. */
    val HIDDEN = setOf("has", "is", "hashed", "masked", "redacted", "encrypted")

    /** Words before "token" for a token of a page or of a language model: `nextPageToken`, `timeToFirstToken`. */
    val OPENS_NOTHING = setOf(
        "page", "next", "prev", "previous", "cursor", "continuation", "first", "last", "stop", "max", "per",
    )

    /** They come before an address that is ours, and not a visitor's. */
    val OWN_MACHINES = setOf("server", "host", "node", "pod")

    private val SECRET_ENDINGS = SECRETS + setOf(
        "pwd", "pw", "accesskey", "sessionkey", "sessionid", "credential", "credentials", "authheader",
    )

    /** Last words that still mean the secret: `tokenValue`, and not `tokenAddress` or `tokenNumber`. */
    private val SAME_SECRET = setOf("value", "raw")
    private val PERSONAL_ENDINGS = PERSONAL + setOf(
        "socialsecurity", "address", "fullname", "firstname", "lastname", "ofbirth", "mobile", "pan",
    )

    /** They come before an address that is nobody's home. */
    private val OTHER_ADDRESSES = OWN_MACHINES + setOf("token", "contract")

    /** Words before "token" for one of a parser, a design or a task. */
    private val TOKENS_OF_TOOLS = OPENS_NOTHING + setOf(
        "sync", "resume", "scroll", "cancel", "cancellation", "abort", "ast", "lex", "lexer", "syntax",
        "design", "color", "theme", "css", "prompt", "completion", "idempotency",
        "cur", "known", "special", "suppress", "wildcard", "open", "close", "pad", "bos", "eos",
    )

    private val UNGUESSABLE_ENDINGS = setOf(
        "token", "accesstoken", "refreshtoken", "sessiontoken", "secret", "clientsecret",
        "password", "passwd", "passphrase", "apikey", "secretkey", "signingkey", "encryptionkey",
        "privatekey", "accesskey", "nonce", "csrf", "csrftoken", "sessionid", "sessionkey", "invitecode",
    )

    private val TYPED_PASSWORDS = PASSWORDS + setOf("pwd", "pw", "pin", "passcode")
    private val PASSWORD_FORMS = setOf("bytes", "input", "plain", "raw", "str", "string", "text", "value")
    private val PROGRAM_PASSWORDS = setOf(
        "database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp",
    )
    private val DONE = setOf("encrypted", "hashed", "masked", "redacted")
    private val ACTION_PREFIXES = setOf(
        "add", "build", "change", "create", "delete", "disable", "enable", "generate",
        "get", "make", "parse", "remove", "set", "update", "verify", "validate", "check",
    )
    private val OPEN_PEM_WORDS = setOf("ca", "cert", "certificate", "chain", "crt", "csr", "public", "root")
    private val HASHED_SECRET_WORDS = setOf("signature", "hmac", "password", "passwd", "passphrase", "pin", "otp")
    private val PROOF_ENDINGS = setOf("signature", "hmac", "accesskey", "authheader", "digest")

    private val LOGIN_CODE_SUFFIXES = listOf(
        " otp", " hotp", " totp", " passcode", " otp code", " hotp code", " totp code",
        " one time code", " recovery code", " reset code", " two factor code", " verification code",
    )

    private val HIGH_CARDINALITY_METRIC_KEYS = setOf(
        "userid", "accountid", "customerid", "tenantid", "orgid", "organizationid",
        "requestid", "correlationid", "traceid", "spanid", "sessionid", "orderid",
        "transactionid", "paymentid", "invoiceid", "deviceid", "clientid", "memberid",
        "email", "ip", "ipaddress", "url", "path",
    )

    fun words(identifier: String): List<String> {
        if (identifier.isBlank()) return emptyList()
        val result = mutableListOf<String>()
        val current = StringBuilder()
        for (i in identifier.indices) {
            val ch = identifier[i]
            if (!ch.isLetterOrDigit()) {
                if (current.isNotEmpty()) {
                    result.add(current.toString().lowercase())
                    current.clear()
                }
                continue
            }
            val prev = identifier.getOrNull(i - 1)
            val next = identifier.getOrNull(i + 1)
            val boundary = current.isNotEmpty() && (
                (ch.isUpperCase() && prev != null && prev.isLowerCase()) ||
                    (ch.isUpperCase() && prev != null && prev.isUpperCase() && next != null && next.isLowerCase()) ||
                    (ch.isDigit() && prev != null && prev.isLetter()) ||
                    (ch.isLetter() && prev != null && prev.isDigit())
                )
            if (boundary) {
                result.add(current.toString().lowercase())
                current.clear()
            }
            current.append(ch)
        }
        if (current.isNotEmpty()) {
            result.add(current.toString().lowercase())
        }
        return result
    }

    fun stripTrailingDigits(name: String): String {
        val trimmed = name.trimEnd { it.isDigit() }
        return if (trimmed.length == name.length) name else trimmed.trimEnd('_')
    }

    fun isYesOrNo(words: List<String>): Boolean =
        words.firstOrNull() in setOf("is", "has", "can", "should")

    /** Where the listed name starts, or -1 when the words don't end in one. */
    private fun find(words: List<String>, listed: Set<String>, sameData: Set<String> = SAME_DATA): Int {
        if (words.firstOrNull() in HIDDEN) return -1
        for (last in words.indices.reversed()) {
            if (last > 0 && words[last - 1] + words[last] in listed) return last - 1
            if (words[last] in listed) return last
            if (words[last] !in sameData) return -1
        }
        return -1
    }

    private fun isAfter(words: List<String>, at: Int, word: String, before: Set<String>): Boolean =
        at > 0 && words[at] == word && words[at - 1] in before

    private fun endsIn(name: String, listed: Set<String>): Boolean {
        val w = words(stripTrailingDigits(name))
        val at = find(w, listed, SAME_SECRET)
        return at >= 0 && !isYesOrNo(w) && !isAfter(w, at, "token", TOKENS_OF_TOOLS)
    }

    fun isSecret(name: String): Boolean = endsIn(name, SECRET_ENDINGS) && words(name).none { it in DONE }

    fun isPasswordHash(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        return !isYesOrNo(w) && (w.lastOrNull() in PASSWORD_HASHES || w.takeLast(2).joinToString("") in PASSWORD_HASHES)
    }

    fun isSecretHash(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.size < 2 || isYesOrNo(w)) return false
        return isPasswordHash(name) || (w.last() == "hash" && w.dropLast(1).any { it in HASHED_SECRET_WORDS })
    }

    fun isLoginCode(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.isEmpty() || isYesOrNo(w)) return false
        val joined = " " + w.joinToString(" ")
        return LOGIN_CODE_SUFFIXES.any { joined.endsWith(it) }
    }

    fun isKeyPem(name: String): Boolean {
        val w = words(name)
        return w.size > 1 && w.last() == "pem" && w.none { it in OPEN_PEM_WORDS }
    }

    fun isLoggedSecret(name: String): Boolean =
        isSecret(name) || isPasswordHash(name) || isLoginCode(name) || isKeyPem(name)

    fun isComparedSecret(name: String): Boolean {
        val base = stripTrailingDigits(name)
        val w = words(base)
        if (w.isEmpty() || isYesOrNo(w)) return false
        if (w.size > 1 && w.first() in ACTION_PREFIXES) return false
        if (w.last() in setOf("name", "type", "kind", "label", "checksum", "crc", "etag")) return false
        if (endsIn(base, PROOF_ENDINGS)) return w.first() != "verify"
        return isSecret(base) || isLoginCode(base) || isSecretHash(base)
    }

    fun isTypedPassword(name: String): Boolean {
        val w = words(name).toMutableList()
        if (w.isEmpty() || isYesOrNo(w)) return false
        if (w.any { it in DONE } || w.any { it in PROGRAM_PASSWORDS }) return false
        while (w.size > 1 && w.last() in PASSWORD_FORMS) {
            w.removeAt(w.lastIndex)
        }
        return w.last() in TYPED_PASSWORDS
    }

    fun isUnguessableName(name: String): Boolean = endsIn(name, UNGUESSABLE_ENDINGS) || isLoginCode(name)

    fun isPersonalKey(key: String): Boolean {
        val w = words(key)
        if (isLoggedSecret(key) || isVisitorIp(w)) return true
        val at = find(w, PERSONAL_ENDINGS)
        return at >= 0 && !isAfter(w, at, "ip", OWN_MACHINES) && !isAfter(w, at, "address", OTHER_ADDRESSES)
    }

    /** `ip`, `visitor.ip` and `customer_ip`, and not `server.ip`. */
    private fun isVisitorIp(words: List<String>): Boolean = words.lastOrNull() == "ip" && !isAfter(words, words.lastIndex, "ip", OWN_MACHINES)

    fun isHighCardinalityMetricKey(key: String): Boolean {
        val w = words(key)
        if (w.isEmpty()) return false
        val squeezed = w.joinToString("")
        return squeezed in HIGH_CARDINALITY_METRIC_KEYS || squeezed in PERSONAL || isVisitorIp(w) ||
            (w.size >= 2 && w.last() == "id" && w.first() !in setOf("status", "region", "env", "tier"))
    }
}
