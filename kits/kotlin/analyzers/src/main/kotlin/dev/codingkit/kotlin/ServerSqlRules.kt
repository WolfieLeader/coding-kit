package dev.codingkit.kotlin

import org.jetbrains.kotlin.com.intellij.psi.PsiElement
import org.jetbrains.kotlin.lexer.KtTokens
import org.jetbrains.kotlin.psi.KtAnnotationEntry
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtClassOrObject
import org.jetbrains.kotlin.psi.KtDotQualifiedExpression
import org.jetbrains.kotlin.psi.KtExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
import org.jetbrains.kotlin.psi.KtNameReferenceExpression
import org.jetbrains.kotlin.psi.KtNamedFunction
import org.jetbrains.kotlin.psi.KtProperty
import org.jetbrains.kotlin.psi.KtStringTemplateExpression

object ServerSqlRules {
    private val SERVICE_ONLY = setOf(Profile.SERVICE)
    private val SERVICE_AND_MOBILE = setOf(Profile.SERVICE, Profile.MOBILE)

    val rules: List<RuleSpec> = listOf(
        RuleSpec(
            name = "select-columns",
            summary = "SQL query selecting every column with SELECT * or RETURNING *",
            profiles = SERVICE_AND_MOBILE,
            check = ::checkSelectColumns,
        ),
        RuleSpec(
            name = "write-needs-where",
            summary = "UPDATE or DELETE SQL statement with no WHERE or LIMIT clause",
            // A forgotten WHERE and a write to the whole table look the same in one file.
            profiles = emptySet(),
            check = ::checkWriteNeedsWhere,
        ),
        RuleSpec(
            name = "transaction-handle",
            summary = "query executed on the outer pool/DB handle inside a transaction block",
            profiles = SERVICE_ONLY,
            check = ::checkTransactionHandle,
        ),
        RuleSpec(
            name = "stale-write",
            summary = "read-modify-write UPDATE using a previously read numeric value without row locking or CAS",
            profiles = SERVICE_ONLY,
            check = ::checkStaleWrite,
        ),
        RuleSpec(
            name = "pooled-session",
            summary = "session-scoped SET, advisory lock, LISTEN, or temp table on a pooled connection",
            profiles = SERVICE_ONLY,
            check = ::checkPooledSession,
        ),
    )

    private val SQL_SINK_METHODS = setOf(
        "execute", "executeQuery", "executeUpdate", "prepareStatement", "prepareCall",
        "rawQuery", "execSQL", "exec", "query", "queryForObject", "queryForList", "update", "sql",
    )

    // -------------------------------------------------------------------------
    // 15. select-columns
    // -------------------------------------------------------------------------

    private fun checkSelectColumns(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        if (!source.text.contains("*")) return emptyList()
        val reports = mutableListOf<Report>()
        val reportedLines = mutableSetOf<Int>()

        for ((elem, sql) in collectSqlStrings(source)) {
            if (fillsObject(elem) || isMigration(source, elem)) continue
            if (SqlTokenizer.readsEveryColumn(sql)) {
                val report = source.reportAt(
                    elem,
                    "SELECT * or RETURNING * fetches unnecessary and future sensitive columns: list the required columns explicitly",
                )
                if (reportedLines.add(report.line)) {
                    reports.add(report)
                }
            }
        }
        return reports
    }

    private val ROWS_WITHOUT_TYPE = Regex(""".*\b(?:Any|Cursor|Object|Record|ResultSet|Row|Tuple|(?:Array|Map)<String)\b.*""", RegexOption.DOT_MATCHES_ALL)

    /** Room checks the columns of a `@Query` against the class that it returns, and a native query of an entity needs each of them. */
    private fun fillsObject(elem: PsiElement): Boolean {
        val returns = (elem as? KtAnnotationEntry)?.enclosingFunction()?.typeReference?.text ?: return false
        return !ROWS_WITHOUT_TYPE.matches(returns)
    }

    // -------------------------------------------------------------------------
    // 16. write-needs-where
    // -------------------------------------------------------------------------

    private fun checkWriteNeedsWhere(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val upper = source.text.uppercase()
        if (!upper.contains("UPDATE") && !upper.contains("DELETE")) return emptyList()
        val reports = mutableListOf<Report>()
        val reportedLines = mutableSetOf<Int>()

        for ((elem, sql) in collectSqlStrings(source)) {
            if (isMigration(source, elem)) continue
            if (SqlTokenizer.hasUnboundedWrite(sql)) {
                val report = source.reportAt(
                    elem,
                    "UPDATE or DELETE without a WHERE clause modifies every row in the table: add an explicit WHERE predicate",
                )
                if (reportedLines.add(report.line)) {
                    reports.add(report)
                }
            }
        }
        return reports
    }

    /** What Room, Flyway and SQLite call once for each version, and the types that declare it. */
    private val MIGRATIONS = mapOf(
        "migrate" to setOf("Migration", "BaseJavaMigration", "JavaMigration"),
        "onPostMigrate" to setOf("AutoMigrationSpec"),
        "onUpgrade" to setOf("SQLiteOpenHelper"),
        "onDowngrade" to setOf("SQLiteOpenHelper"),
    )
    private val MIGRATION_PACKAGES = listOf("androidx.room.", "androidx.room3.", "org.flywaydb.", "android.database.sqlite.", "net.zetetic.", "net.sqlcipher.")

    /** `override fun migrate` of a framework's own `Migration` runs once, for every row, and on the columns of its version. */
    private fun isMigration(source: KotlinSource, elem: PsiElement): Boolean {
        val function = elem.enclosingFunction()?.takeIf { it.hasModifier(KtTokens.OVERRIDE_KEYWORD) } ?: return false
        val own = source.ktFile.descendants<KtClassOrObject>().mapNotNull { it.name }
        return function.enclosingClassOrObject()?.superTypeShortNames().orEmpty().any { type ->
            type in MIGRATIONS[function.name].orEmpty() && type !in own &&
                source.imports[type]?.let { from -> MIGRATION_PACKAGES.any(from::startsWith) } != false
        }
    }

    // -------------------------------------------------------------------------
    // 17. transaction-handle
    // -------------------------------------------------------------------------

    private val TX_OPENERS = setOf(
        "transaction", "suspendTransaction", "inTransaction", "withTransaction",
        "runInTransaction", "newSuspendedTransaction", "executeInTransaction",
    )

    private val POOL_HANDLE_WORDS = setOf("db", "database", "pool", "datasource", "jdbctemplate", "client")

    private val TX_NAMES = setOf("tx", "trx", "txn", "transaction")

    private fun checkTransactionHandle(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val importsRoom = source.imports.values.any { it.startsWith("androidx.room") }
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.isInsideTestFunction()) continue
            val callee = call.calleeName()
            val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression()
                ?: call.allArgExpressions().lastOrNull() as? KtLambdaExpression
                ?: continue
            val explicitParam = lambda.valueParameters.firstOrNull()?.name
            val body = lambda.bodyExpression ?: continue
            // `withRetries { tx -> tx.execute(...) }` is one of our own, and `payments.forEach { tx -> ... }` isn't.
            val isDatabase = callee in TX_OPENERS || (explicitParam in TX_NAMES && runsQuery(body, explicitParam.orEmpty()))
            if (!isDatabase && (explicitParam !in TX_NAMES || Names.words(callee).none { it in TX_NAMES })) continue
            // Room's `db.withTransaction { ... }` takes `suspend () -> R` with NO transaction handle parameter,
            // so queries inside it legitimately use `db` or DAOs.
            if (callee == "withTransaction" && explicitParam == null &&
                (importsRoom || !lambda.hasReferenceNamed("it"))
            ) {
                continue
            }
            // `db.transaction { ... }`, or `withTx(db) { ... }`
            val handle = (call.receiverExpression() ?: call.allArgExpressions().first()).takeIf { it is KtNameReferenceExpression || it is KtDotQualifiedExpression }
            reports += outerQueries(source, body, explicitParam, handle?.text?.removePrefix("this."), isDatabase, callee)
        }
        // A callback with a name: `fun addUser(tx: Transaction)`, which runs a query on `tx`.
        for (function in source.ktFile.descendants<KtNamedFunction>()) {
            val body = function.bodyExpression ?: continue
            val tx = function.valueParameters.mapNotNull { it.name }.firstOrNull { it in TX_NAMES && runsQuery(body, it) } ?: continue
            reports += outerQueries(source, body, tx, handle = null, isDatabase = true, function.name.orEmpty())
        }
        return reports.distinctBy { it.line to it.column }
    }

    private fun runsQuery(body: KtExpression, handle: String): Boolean =
        body.descendantsAndSelf<KtCallExpression>().any { it.calleeName() in SQL_SINK_METHODS && it.receiverExpression()?.text == handle }

    /** They write a handle down, or ask whether it is there. */
    private val NO_QUERY_CALLS = setOf("trace", "debug", "info", "warn", "error", "print", "println", "requireNotNull", "checkNotNull")

    /**
     * The queries in [body] that leave the transaction [tx], and the helpers that get the [handle] which opened it.
     * In a transaction of a database, a query on any `pool` or `db` leaves it. An argument named `client` can be a customer.
     */
    private fun outerQueries(source: KotlinSource, body: KtExpression, tx: String?, handle: String?, isDatabase: Boolean, opener: String): List<Report> {
        val locals = body.enclosingFunction()?.localValInitializers().orEmpty()
        fun isPool(name: String) = Names.words(name.substringAfterLast('.')).lastOrNull() in POOL_HANDLE_WORDS
        fun isOuter(name: String, isQuery: Boolean): Boolean =
            name != (tx ?: "it") && name != "this" && !name.startsWith("$tx.") &&
                (name.removePrefix("this.") == handle || (isPool(name) && if (isQuery) isDatabase else name.startsWith("this.")) ||
                    locals[name]?.text?.let { isOuter(it, isQuery) } == true)
        return body.descendantsAndSelf<KtCallExpression>().mapNotNull { inner ->
            val args = inner.allArgExpressions().map { it.text }
            val outer = if (inner.calleeName() in SQL_SINK_METHODS) {
                inner.receiverExpression()?.text?.trim()?.takeIf { isOuter(it, isQuery = true) }
            } else {
                // `addUser(pool)`, but not `bind(pool, tx)`
                args.firstOrNull { isOuter(it, isQuery = false) }?.takeIf { tx != null && tx !in args && inner.calleeName() !in NO_QUERY_CALLS }
            } ?: return@mapNotNull null
            source.reportAt(
                inner,
                "query inside '$opener' runs on outer handle '$outer' instead of the transaction handle: rollbacks will not cover it and it can deadlock the pool",
            )
        }
    }

    // -------------------------------------------------------------------------
    // 18. stale-write
    // -------------------------------------------------------------------------

    private val COUNTER_COLUMNS = setOf(
        "balance", "amount", "count", "counter", "stock", "quantity", "qty",
        "credits", "points", "quota", "seats", "inventory", "remaining", "used", "version",
    )

    private fun checkStaleWrite(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val upper = source.text.uppercase()
        if (!upper.contains("SELECT") || !upper.contains("UPDATE")) return emptyList()
        val reports = mutableListOf<Report>()
        val topVals = source.ktFile.topLevelValInitializers()

        for (scope in source.scopes) {
            val locals = scope.localValInitializers(topVals)
            val sqlCalls = scope.descendantsAndSelf<KtCallExpression>()
                .filter { it.calleeName() in SQL_SINK_METHODS }
                .mapNotNull { call ->
                    val sql = call.allArgExpressions().firstOrNull()?.stringTemplateTextWithHoles(locals)
                    if (sql != null) call to sql else null
                }
            if (sqlCalls.size < 2) continue

            val hasLocking = sqlCalls.any { (_, sql) -> SqlTokenizer.hasRowLockOrSerializable(sql) } ||
                scope.hasReferenceNamed("TRANSACTION_SERIALIZABLE", "TRANSACTION_REPEATABLE_READ", "SERIALIZABLE", "REPEATABLE_READ")
            if (hasLocking) continue

            val selectedCounters = mutableSetOf<String>()
            for ((_, sql) in sqlCalls) {
                val u = sql.uppercase()
                if (u.contains("SELECT")) {
                    for (col in COUNTER_COLUMNS) {
                        if (Regex("\\b${col.uppercase()}\\b").containsMatchIn(u)) {
                            selectedCounters.add(col)
                        }
                    }
                }
            }
            if (selectedCounters.isEmpty()) continue

            val hasArithmeticOnCounter = scope.descendantsAndSelf<KtBinaryExpression>().any { bin ->
                bin.operationReference.text in setOf("+", "-")
            }
            if (!hasArithmeticOnCounter) continue

            for ((call, sql) in sqlCalls) {
                val u = sql.uppercase()
                if (!u.contains("UPDATE") || !u.contains("SET")) continue
                val setClause = u.substringAfter("SET").substringBefore("WHERE")
                val whereClause = u.substringAfter("WHERE", "")
                val touchesCounter = selectedCounters.any { col ->
                    val cu = col.uppercase()
                    setClause.contains(cu) && !Regex("$cu\\s*=\\s*$cu\\s*[+-]").containsMatchIn(setClause)
                }
                val hasCasGuard = whereClause.contains("VERSION") ||
                    selectedCounters.any { whereClause.contains(it.uppercase()) }
                if (touchesCounter && !hasCasGuard) {
                    reports.add(
                        source.reportAt(
                            call,
                            "read-modify-write UPDATE overwrites concurrent changes: update atomically (`SET col = col - ?`), lock with `FOR UPDATE`, or guard with optimistic `AND version = ?`",
                        ),
                    )
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // 19. pooled-session
    // -------------------------------------------------------------------------

    private fun checkPooledSession(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val reports = mutableListOf<Report>()
        val topVals = source.ktFile.topLevelValInitializers()
        for (scope in source.scopes) {
            val locals = scope.localValInitializers(topVals)
            val isDedicatedAndReset = scope.hasCallNamed("getConnection") &&
                scope.hasReferenceNamed("DriverManager") &&
                scope.descendantsAndSelf<KtStringTemplateExpression>().any {
                    it.stringLiteralValue()?.uppercase()?.contains("RESET") == true
                }
            if (isDedicatedAndReset) continue
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                if (call.calleeName() !in SQL_SINK_METHODS) continue
                val arg = call.allArgExpressions().firstOrNull() ?: continue
                val sql = arg.stringTemplateTextWithHoles(locals) ?: continue
                val hazard = SqlTokenizer.sessionStateHazard(sql)
                if (hazard != null) {
                    reports.add(source.reportAt(call, hazard))
                }
            }
        }
        return reports
    }

    // -------------------------------------------------------------------------
    // Shared SQL literal collector (calls + Room @Query annotations)
    // -------------------------------------------------------------------------

    private fun collectSqlStrings(source: KotlinSource): List<Pair<PsiElement, String>> {
        val out = mutableListOf<Pair<PsiElement, String>>()
        val topVals = source.ktFile.topLevelValInitializers()

        for (ann in source.ktFile.descendants<KtAnnotationEntry>()) {
            if (ann.shortName?.asString() == "Query") {
                val arg = ann.valueArguments.firstOrNull()?.getArgumentExpression()
                val sql = arg?.stringTemplateTextWithHoles(topVals)
                if (sql != null) {
                    out.add(ann to sql)
                }
            }
        }

        for (scope in source.scopes) {
            val locals = scope.localValInitializers(topVals)
            for (call in scope.descendantsAndSelf<KtCallExpression>()) {
                val callee = call.calleeName()
                if (callee !in SQL_SINK_METHODS && callee !in setOf("SimpleSQLiteQuery", "RoomRawQuery")) continue
                val arg = call.allArgExpressions().firstOrNull() ?: continue
                val sql = arg.stringTemplateTextWithHoles(locals) ?: continue
                out.add(call to sql)
            }
        }

        for (prop in source.ktFile.descendants<KtProperty>()) {
            if (prop.isLocal) continue
            val init = prop.initializer as? KtStringTemplateExpression ?: continue
            val sql = init.stringTemplateTextWithHoles(topVals) ?: continue
            val trimmed = sql.trim().uppercase()
            if (trimmed.startsWith("SELECT ") || trimmed.startsWith("WITH ") ||
                trimmed.startsWith("UPDATE ") || trimmed.startsWith("DELETE ")
            ) {
                out.add(init to sql)
            }
        }
        return out
    }
}
