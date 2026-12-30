package dev.codingkit.kotlin

object SqlTokenizer {
    const val HOLE: Char = '\u0000'

    enum class Sort { WORD, NAME, TEXT, VALUE, HOLE, SIGN, END }

    data class Token(val sort: Sort, val text: String, val depth: Int) {
        fun isWord(vararg words: String): Boolean = sort == Sort.WORD && text in words
        fun isWordIn(words: Set<String>): Boolean = sort == Sort.WORD && text in words
        fun isSign(vararg signs: String): Boolean = sort == Sort.SIGN && text in signs
        fun isNameLike(): Boolean = sort in setOf(Sort.WORD, Sort.NAME, Sort.VALUE, Sort.HOLE)
        fun isPart(): Boolean = sort == Sort.VALUE || sort == Sort.HOLE
    }

    private val END_TOKEN = Token(Sort.END, "", -1)

    private val CLAUSES = setOf(
        "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "FETCH", "FOR",
        "WINDOW", "UNION", "EXCEPT", "INTERSECT", "RETURNING", "SET",
    )

    private val NO_ALIAS = setOf(
        "AS", "ON", "USING", "JOIN", "INNER", "LEFT", "RIGHT", "FULL", "CROSS",
        "NATURAL", "OUTER", "TABLESAMPLE",
    )

    private val NO_SESSION_SET = setOf("LOCAL", "TRANSACTION", "CONSTRAINTS", "GLOBAL", "PERSIST", "PERSIST_ONLY")

    private val SESSION_LOCKS = setOf(
        "PG_ADVISORY_LOCK", "PG_ADVISORY_LOCK_SHARED", "PG_TRY_ADVISORY_LOCK",
        "PG_TRY_ADVISORY_LOCK_SHARED", "PG_ADVISORY_UNLOCK", "PG_ADVISORY_UNLOCK_SHARED",
        "PG_ADVISORY_UNLOCK_ALL",
    )

    fun statements(query: String): List<List<Token>> {
        val out = mutableListOf(mutableListOf<Token>())
        var i = 0
        var depth = 0
        val n = query.length
        while (i < n) {
            val ch = query[i]
            val next = query.getOrNull(i + 1) ?: ' '
            when {
                ch == HOLE -> {
                    out.last().add(Token(Sort.HOLE, "\u0000", depth))
                    i++
                }
                ch.isWhitespace() -> i++
                ch == '-' && next == '-' -> {
                    val nl = query.indexOf('\n', i + 2)
                    i = if (nl < 0) n else nl + 1
                }
                ch == '/' && next == '*' -> {
                    val end = query.indexOf("*/", i + 2)
                    i = if (end < 0) n else end + 2
                }
                ch == '\'' -> {
                    var j = i + 1
                    while (j < n) {
                        if (query[j] == '\'') {
                            if (query.getOrNull(j + 1) == '\'') {
                                j += 2
                            } else {
                                j++
                                break
                            }
                        } else {
                            j++
                        }
                    }
                    out.last().add(Token(Sort.TEXT, query.substring(i + 1, (j - 1).coerceAtLeast(i + 1)), depth))
                    i = j
                }
                ch == '"' || ch == '`' -> {
                    val end = query.indexOf(ch, i + 1)
                    val j = if (end < 0) n else end + 1
                    out.last().add(Token(Sort.NAME, query.substring(i + 1, (j - 1).coerceAtLeast(i + 1)).uppercase(), depth))
                    i = j
                }
                ch == ';' && depth == 0 -> {
                    out.add(mutableListOf())
                    i++
                }
                ch == '?' -> {
                    var j = i + 1
                    while (j < n && query[j].isDigit()) j++
                    out.last().add(Token(Sort.VALUE, query.substring(i, j), depth))
                    i = j
                }
                ch == '$' && next.isDigit() -> {
                    var j = i + 1
                    while (j < n && query[j].isDigit()) j++
                    out.last().add(Token(Sort.VALUE, query.substring(i, j), depth))
                    i = j
                }
                ch == ':' && next == ':' -> {
                    out.last().add(Token(Sort.SIGN, "::", depth))
                    i += 2
                }
                (ch == ':' || ch == '@') && (next == '_' || next.isLetter()) -> {
                    var j = i + 1
                    while (j < n && (query[j] == '_' || query[j].isLetterOrDigit())) j++
                    out.last().add(Token(Sort.VALUE, query.substring(i, j), depth))
                    i = j
                }
                ch == '_' || ch.isLetter() -> {
                    var j = i + 1
                    while (j < n && (query[j] == '_' || query[j] == '$' || query[j].isLetterOrDigit())) j++
                    out.last().add(Token(Sort.WORD, query.substring(i, j).uppercase(), depth))
                    i = j
                }
                ch == '(' -> {
                    out.last().add(Token(Sort.SIGN, "(", depth))
                    depth++
                    i++
                }
                ch == ')' -> {
                    depth = (depth - 1).coerceAtLeast(0)
                    out.last().add(Token(Sort.SIGN, ")", depth))
                    i++
                }
                ch in "<>!==" -> {
                    var j = i + 1
                    while (j < n && query[j] in "<>!=") j++
                    out.last().add(Token(Sort.SIGN, query.substring(i, j), depth))
                    i = j
                }
                else -> {
                    out.last().add(Token(Sort.SIGN, ch.toString(), depth))
                    i++
                }
            }
        }
        return out.filter { it.isNotEmpty() }
    }

    private fun at(tokens: List<Token>, i: Int): Token = tokens.getOrElse(i) { END_TOKEN }

    private fun isAlias(token: Token): Boolean =
        (token.sort == Sort.WORD || token.sort == Sort.NAME) &&
            !token.isWordIn(CLAUSES) && !token.isWordIn(NO_ALIAS)

    private fun namedCtes(tokens: List<Token>): Set<String> {
        val found = mutableSetOf<String>()
        for (i in tokens.indices) {
            if (!tokens[i].isWord("AS")) continue
            var after = i + 1
            while (at(tokens, after).isWord("NOT", "MATERIALIZED")) after++
            if (at(tokens, after).isSign("(")) {
                var nameIdx = i - 1
                if (at(tokens, nameIdx).isSign(")")) {
                    nameIdx--
                    while (nameIdx >= 0 && at(tokens, nameIdx).depth > tokens[i].depth) nameIdx--
                    nameIdx--
                }
                if (nameIdx >= 0) found.add(at(tokens, nameIdx).text)
            }
        }
        return found
    }

    private fun collectTables(tokens: List<Token>, start: Int, depth: Int, ctes: Set<String>): Map<String, Boolean> {
        val found = mutableMapOf<String, Boolean>()
        var i = start
        var expectingSource = true
        while (at(tokens, i).depth >= depth) {
            val tok = at(tokens, i)
            i++
            if (tok.depth > depth) continue
            if (tok.isWordIn(CLAUSES)) break
            if (tok.isWord("JOIN") || tok.isSign(",")) {
                expectingSource = true
            } else if (expectingSource && !tok.isWord("LATERAL", "ONLY")) {
                expectingSource = false
                var name = tok
                while (at(tokens, i).isSign(".") && tok.isNameLike()) {
                    name = at(tokens, i + 1)
                    i += 2
                }
                val isCatalog = tok.text in setOf("INFORMATION_SCHEMA", "PG_CATALOG") ||
                    name.text.startsWith("SQLITE_") || name.text.startsWith("PG_")
                val isTable = (name.sort == Sort.WORD || name.sort == Sort.NAME) &&
                    !isCatalog && name.text !in ctes && !at(tokens, i).isSign("(")
                while (at(tokens, i).depth > depth || at(tokens, i).isSign("(", ")")) i++
                if (at(tokens, i).isWord("AS")) i++
                val alias = at(tokens, i)
                val shown = if (isAlias(alias)) alias else name
                found[shown.text] = isTable
            }
        }
        return found
    }

    private fun collectStars(tokens: List<Token>, start: Int): Pair<Int, List<String?>> {
        val depth = tokens[start].depth
        val stars = mutableListOf<String?>()
        var end = start + 1
        while (at(tokens, end).depth >= depth && !at(tokens, end).isWord("FROM") && !at(tokens, end).isWordIn(CLAUSES)) {
            val prev = at(tokens, end - 1)
            if (tokens[end].isSign("*")) {
                when {
                    prev.isSign(".") -> stars.add(at(tokens, end - 2).text)
                    prev.isWord("SELECT", "RETURNING", "DISTINCT", "ALL") || prev.isSign(",") -> stars.add(null)
                }
            }
            end++
            while (at(tokens, end).depth > depth) end++
        }
        return end to stars
    }

    private fun hasLimitZero(tokens: List<Token>, start: Int, depth: Int): Boolean {
        var i = start
        while (i < tokens.size && tokens[i].depth >= depth) {
            if (tokens[i].depth == depth && tokens[i].isWord("LIMIT") && at(tokens, i + 1).text == "0") {
                return true
            }
            i++
        }
        return false
    }

    fun readsEveryColumn(query: String): Boolean = statements(query).any { tokens ->
        if (tokens[0].isWord("CREATE", "EXPLAIN")) return@any false
        val ctes = namedCtes(tokens)
        val lists = tokens.indices.filter { i ->
            tokens[i].isWord("SELECT", "RETURNING") && !at(tokens, i - 2).isWord("EXISTS")
        }
        if (lists.isEmpty()) return@any false
        val outerDepth = lists.minOf { tokens[it].depth }
        var insideStar = false
        var passedOn = false
        for (i in lists) {
            val depth = tokens[i].depth
            val (end, stars) = collectStars(tokens, i)
            val isSelect = at(tokens, end).isWord("FROM")
            val tables = if (isSelect) collectTables(tokens, end + 1, depth, ctes) else emptyMap()
            val isEvery = if (tokens[i].isWord("RETURNING")) {
                stars.isNotEmpty()
            } else {
                isSelect && !hasLimitZero(tokens, end, depth) && stars.any { owner ->
                    if (owner != null) tables[owner] ?: true else tables.values.any { it }
                }
            }
            if (depth > outerDepth) {
                insideStar = insideStar || isEvery
                continue
            }
            if (isEvery) return@any true
            passedOn = passedOn || stars.isNotEmpty()
        }
        insideStar && passedOn
    }

    fun hasUnboundedWrite(query: String): Boolean = statements(query).any { tokens ->
        if (tokens[0].isWord("CREATE")) return@any false
        for (i in tokens.indices) {
            val tok = tokens[i]
            val isUpdate = tok.isWord("UPDATE")
            var tableIdx = when {
                isUpdate -> i + 1
                tok.isWord("DELETE") && at(tokens, i + 1).isWord("FROM") -> i + 2
                else -> continue
            }
            if (at(tokens, tableIdx).isWord("ONLY")) tableIdx++
            if (isUpdate && at(tokens, tableIdx).isWord("OR")) tableIdx += 2
            if (!at(tokens, tableIdx).isNameLike() || at(tokens, tableIdx).isWord("SET")) continue
            var start = tableIdx + 1
            while (at(tokens, start).isSign(".")) start += 2
            if (at(tokens, start).isWord("AS")) start++
            if (isAlias(at(tokens, start))) start++
            if (isUpdate && !at(tokens, start).isWord("SET")) continue
            var end = start
            while (end < tokens.size && tokens[end].depth >= tok.depth) end++
            val rest = tokens.subList(start.coerceAtMost(tokens.size), end)
            val hasFilter = rest.indices.any { idx ->
                val cur = rest[idx]
                val prev = rest.getOrNull(idx - 1) ?: END_TOKEN
                val isValueAfterOp = prev.isSign("=", "+", "-", "*", "/", "|", "::", "<", ">")
                cur.depth == tok.depth && (cur.isWord("WHERE", "LIMIT") || (cur.isPart() && !isValueAfterOp))
            }
            if (!hasFilter) return@any true
        }
        false
    }

    fun sessionStateHazard(query: String): String? {
        for (tokens in statements(query)) {
            val first = at(tokens, 0)
            val second = at(tokens, 1)
            if (first.isWord("SET") && !second.isWordIn(NO_SESSION_SET)) {
                var i = 2
                while (at(tokens, i).isSign(".")) i += 2
                val isSetting = second.isNameLike() && second.sort != Sort.VALUE &&
                    (at(tokens, i).isSign("=") || at(tokens, i).isWord("TO"))
                val isZone = second.isWord("TIME") && at(tokens, 2).isWord("ZONE")
                if (isSetting || isZone || second.isWord("SESSION", "ROLE")) {
                    return "SET without LOCAL stays on the pooled connection: use SET LOCAL inside a transaction"
                }
            }
            if (first.isWord("LISTEN", "UNLISTEN") && (second.isNameLike() || second.isSign("*"))) {
                return "LISTEN/UNLISTEN belongs to a dedicated connection, not a pooled one"
            }
            if (first.isWord("DISCARD") && second.isWord("ALL", "PLANS", "SEQUENCES", "TEMP", "TEMPORARY")) {
                return "DISCARD alters session state on a pooled connection"
            }
            if (first.isWord("DEALLOCATE") && second.isNameLike()) {
                return "DEALLOCATE alters prepared-statement state on a pooled connection"
            }
            if (first.isWord("PREPARE") && !second.isWord("TRANSACTION")) {
                return "PREPARE leaves a named statement behind on a pooled connection"
            }
            if (first.isWord("CREATE") && second.isWord("TEMP", "TEMPORARY") && at(tokens, 2).isWord("TABLE")) {
                val hasOnCommitDrop = tokens.zipWithNext().any { (a, b) -> a.isWord("COMMIT") && b.isWord("DROP") }
                if (!hasOnCommitDrop) {
                    return "CREATE TEMP TABLE without ON COMMIT DROP persists on the pooled connection"
                }
            }
            for (i in tokens.indices) {
                val tok = tokens[i]
                if (tok.sort != Sort.WORD || !at(tokens, i + 1).isSign("(")) continue
                if (tok.isWordIn(SESSION_LOCKS)) {
                    return "session-level advisory lock outlives the request on a pooled connection: use pg_advisory_xact_lock"
                }
                if (tok.isWord("SET_CONFIG")) {
                    var commas = 0
                    var j = i + 2
                    while (j < tokens.size && tokens[j].depth > tok.depth) {
                        if (tokens[j].depth == tok.depth + 1 && tokens[j].isSign(",")) {
                            commas++
                            if (commas == 2) {
                                val arg = at(tokens, j + 1)
                                val isFalse = arg.isWord("FALSE") ||
                                    (arg.sort == Sort.TEXT && arg.text.lowercase() in setOf("f", "false"))
                                if (isFalse) {
                                    return "set_config(..., false) persists across pooled requests: pass true for is_local in a transaction"
                                }
                            }
                        }
                        j++
                    }
                }
            }
        }
        return null
    }

    fun hasRowLockOrSerializable(query: String): Boolean {
        val words = statements(query).flatten().filter { it.sort == Sort.WORD }.map { it.text }
        fun hasSeq(vararg seq: String): Boolean =
            words.windowed(seq.size).any { it == seq.toList() }
        return hasSeq("FOR", "UPDATE") ||
            hasSeq("FOR", "NO", "KEY", "UPDATE") ||
            hasSeq("ISOLATION", "LEVEL", "SERIALIZABLE") ||
            hasSeq("ISOLATION", "LEVEL", "REPEATABLE", "READ") ||
            hasSeq("BEGIN", "IMMEDIATE") ||
            hasSeq("BEGIN", "EXCLUSIVE") ||
            words.any { it.startsWith("PG_") && it.contains("ADVISORY_") && it.contains("LOCK") }
    }
}
