package dev.codingkit.kotlin

import org.jetbrains.kotlin.psi.KtAnnotationEntry
import org.jetbrains.kotlin.psi.KtBinaryExpression
import org.jetbrains.kotlin.psi.KtCallExpression
import org.jetbrains.kotlin.psi.KtLambdaExpression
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
            profiles = SERVICE_AND_MOBILE,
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

    // -------------------------------------------------------------------------
    // 17. transaction-handle
    // -------------------------------------------------------------------------

    private val TX_OPENERS = setOf(
        "transaction", "suspendTransaction", "inTransaction", "withTransaction",
        "runInTransaction", "newSuspendedTransaction", "executeInTransaction",
    )

    private val POOL_HANDLE_WORDS = setOf("db", "database", "pool", "datasource", "jdbctemplate", "client")

    private fun checkTransactionHandle(source: KotlinSource): List<Report> {
        if (source.isTest) return emptyList()
        val importsRoom = source.imports.values.any { it.startsWith("androidx.room") }
        val reports = mutableListOf<Report>()
        for (call in source.ktFile.descendants<KtCallExpression>()) {
            if (call.isInsideTestFunction()) continue
            val callee = call.calleeName()
            if (callee !in TX_OPENERS) continue
            val outerRecv = call.receiverExpression()?.text?.trim()
            val lambda = call.lambdaArguments.firstOrNull()?.getLambdaExpression()
                ?: call.allArgExpressions().lastOrNull() as? KtLambdaExpression
                ?: continue
            val explicitParam = lambda.valueParameters.firstOrNull()?.name
            // Room's `db.withTransaction { ... }` takes `suspend () -> R` with NO transaction handle parameter,
            // so queries inside it legitimately use `db` or DAOs.
            if (callee == "withTransaction" && explicitParam == null &&
                (importsRoom || !lambda.hasReferenceNamed("it"))
            ) {
                continue
            }
            val txParamName = explicitParam ?: "it"
            val body = lambda.bodyExpression ?: continue

            for (innerCall in body.descendants<KtCallExpression>()) {
                if (innerCall.calleeName() !in SQL_SINK_METHODS) continue
                val innerRecv = innerCall.receiverExpression()?.text?.trim() ?: continue
                if (innerRecv == txParamName || innerRecv == "this") continue
                val isOuterPool = (outerRecv != null && innerRecv == outerRecv) ||
                    Names.words(innerRecv.substringAfterLast('.')).lastOrNull() in POOL_HANDLE_WORDS
                if (isOuterPool) {
                    reports.add(
                        source.reportAt(
                            innerCall,
                            "query inside '$callee' runs on outer handle '$innerRecv' instead of the transaction handle: rollbacks will not cover it and it can deadlock the pool",
                        ),
                    )
                }
            }
        }
        return reports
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

    private fun collectSqlStrings(source: KotlinSource): List<Pair<org.jetbrains.kotlin.com.intellij.psi.PsiElement, String>> {
        val out = mutableListOf<Pair<org.jetbrains.kotlin.com.intellij.psi.PsiElement, String>>()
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
