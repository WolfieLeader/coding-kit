package dev.codingkit.kotlin

object Names {
    val HOST_HEADERS = setOf("host", "x-forwarded-host", "x-forwarded-server", "x-original-host")
    val CACHE_HEADERS = setOf("cdn-cache-control", "cloudflare-cdn-cache-control", "surrogate-control")

    /** A cache looks at the address alone, unless `Vary` names one of these. */
    val VARYING_HEADERS = setOf(
        "authorization", "cookie", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-scheme",
    )

    private val NON_SECRET_TOKEN_PREFIXES = setOf(
        "page", "next", "prev", "previous", "continuation", "cursor", "sync", "resume",
        "scroll", "cancel", "cancellation", "abort", "ast", "lex", "lexer", "syntax",
        "design", "color", "theme", "css", "prompt", "completion", "idempotency",
        "first", "last", "stop", "max", "per", "cur", "known", "special", "suppress",
        "wildcard", "open", "close", "pad", "bos", "eos",
    )

    private val LABEL_SUFFIXES = setOf(
        "name", "type", "kind", "id", "count", "len", "length", "size", "index",
        "header", "field", "param", "keyname", "env", "var", "label", "status", "error", "message",
    )

    private val SECRET_ENDINGS = setOf(
        "secret", "token", "password", "passwd", "passphrase", "pwd", "pw",
        "apikey", "secretkey", "privatekey", "signingkey", "encryptionkey",
        "accesskey", "clientsecret", "sessionkey", "sessionid", "bearer",
        "credential", "credentials", "authheader", "authorization", "cookie", "setcookie",
    )

    private val UNGUESSABLE_ENDINGS = setOf(
        "token", "accesstoken", "refreshtoken", "sessiontoken", "secret", "clientsecret",
        "password", "passwd", "passphrase", "passcode", "apikey", "secretkey",
        "signingkey", "encryptionkey", "privatekey", "accesskey", "otp", "totp",
        "hotp", "nonce", "csrf", "csrftoken", "sessionid", "sessionkey",
        "resetcode", "invitecode", "verificationcode", "recoverycode", "onetimecode",
    )

    private val PASSWORD_WORDS = setOf("password", "passwd", "passphrase", "pwd", "pw", "pin", "passcode")
    private val PASSWORD_FORMS = setOf("bytes", "input", "plain", "raw", "str", "string", "text", "value")
    private val PROGRAM_PASSWORDS = setOf(
        "database", "db", "dsn", "mysql", "pg", "postgres", "proxy", "redis", "service", "smtp",
    )
    private val DONE_MODIFIERS = setOf("encrypted", "hashed", "masked", "redacted", "digest", "hash")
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

    private val PERSONAL_KEYS = setOf(
        "email", "emailaddress", "phone", "phonenumber", "mobile", "ssn", "socialsecurity",
        "password", "passwd", "token", "secret", "apikey", "authorization", "cookie",
        "creditcard", "cardnumber", "pan", "cvv", "ip", "ipaddress", "clientip",
        "address", "streetaddress", "fullname", "firstname", "lastname", "dob", "dateofbirth",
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

    fun isBooleanPrefix(words: List<String>): Boolean =
        words.firstOrNull() in setOf("is", "has", "can", "should")

    fun endsWithAny(name: String, candidates: Set<String>): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.isEmpty()) return false
        val last = w.last()
        val lastTwo = if (w.size >= 2) w[w.size - 2] + last else last
        val lastThree = if (w.size >= 3) w[w.size - 3] + lastTwo else lastTwo
        return last in candidates || lastTwo in candidates || lastThree in candidates
    }

    fun isNonSecretToken(words: List<String>): Boolean =
        words.size >= 2 && words.last() == "token" && words[words.size - 2] in NON_SECRET_TOKEN_PREFIXES

    fun isSecret(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.isEmpty() || isBooleanPrefix(w) || isNonSecretToken(w)) return false
        if (w.last() in LABEL_SUFFIXES && w.size >= 2 && w.last() != "id") return false
        if (w.last() == "id" && w.size >= 2 && w[w.size - 2] != "session") return false
        if (w.any { it in DONE_MODIFIERS }) return false
        return endsWithAny(name, SECRET_ENDINGS)
    }

    fun isPasswordHash(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.size < 2 || isBooleanPrefix(w)) return false
        return w.last() in setOf("hash", "digest") && w.dropLast(1).any { it in PASSWORD_WORDS }
    }

    fun isSecretHash(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.size < 2 || isBooleanPrefix(w)) return false
        return isPasswordHash(name) || (w.last() == "hash" && w.dropLast(1).any { it in HASHED_SECRET_WORDS })
    }

    fun isLoginCode(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.isEmpty() || isBooleanPrefix(w)) return false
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
        if (w.isEmpty() || isBooleanPrefix(w) || isNonSecretToken(w)) return false
        if (w.size > 1 && w.first() in ACTION_PREFIXES) return false
        if (w.last() in setOf("name", "type", "kind", "label", "checksum", "crc", "etag")) return false
        if (endsWithAny(base, PROOF_ENDINGS)) return w.first() != "verify"
        return isSecret(base) || isLoginCode(base) || isSecretHash(base)
    }

    fun isTypedPassword(name: String): Boolean {
        val w = words(name).toMutableList()
        if (w.isEmpty() || isBooleanPrefix(w)) return false
        if (w.any { it in DONE_MODIFIERS } || w.any { it in PROGRAM_PASSWORDS }) return false
        while (w.size > 1 && w.last() in PASSWORD_FORMS) {
            w.removeAt(w.lastIndex)
        }
        return w.last() in PASSWORD_WORDS
    }

    fun isUnguessableName(name: String): Boolean {
        val w = words(stripTrailingDigits(name))
        if (w.isEmpty() || isBooleanPrefix(w) || isNonSecretToken(w)) return false
        return endsWithAny(name, UNGUESSABLE_ENDINGS)
    }

    fun isPersonalKey(key: String): Boolean {
        val w = words(key)
        if (w.isEmpty()) return false
        val squeezed = w.joinToString("")
        val last = w.last()
        val lastTwo = if (w.size >= 2) w[w.size - 2] + last else last
        if (squeezed in PERSONAL_KEYS || last in PERSONAL_KEYS || lastTwo in PERSONAL_KEYS) return true
        return isLoggedSecret(key)
    }

    fun isHighCardinalityMetricKey(key: String): Boolean {
        val w = words(key)
        if (w.isEmpty()) return false
        val squeezed = w.joinToString("")
        return squeezed in HIGH_CARDINALITY_METRIC_KEYS ||
            (w.size >= 2 && w.last() == "id" && w.first() !in setOf("status", "region", "env", "tier"))
    }
}
