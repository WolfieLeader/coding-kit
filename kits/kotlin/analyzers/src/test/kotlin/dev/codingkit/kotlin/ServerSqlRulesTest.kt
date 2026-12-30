package dev.codingkit.kotlin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class ServerSqlRulesTest {
    private fun runRule(ruleName: String, code: String): List<Finding> {
        val rule = RuleRegistry.byName.getValue(ruleName)
        val source = KotlinSource.parse("Repo.kt", code)
        return Analyzer.analyze(source, listOf(rule))
    }

    // 15. select-columns
    @Test
    fun selectColumnsFlagsSelectStarAndRoomQueryStarButAllowsCountAndExists() {
        val bad = """
            package demo
            interface UserDao {
                @Query("SELECT * FROM users WHERE id = :id")
                fun findById(id: Long): Any
            }
            fun loadAll(conn: java.sql.Connection) {
                conn.prepareStatement("SELECT u.* FROM users u JOIN orders o ON o.user_id = u.id")
                conn.prepareStatement("INSERT INTO users (name) VALUES (?) RETURNING *")
            }
        """.trimIndent()
        assertEquals(3, runRule("select-columns", bad).size)

        val good = """
            package demo
            interface UserDao {
                @Query("SELECT id, email FROM users WHERE id = :id")
                fun findById(id: Long): Any
                @Query("SELECT COUNT(*) FROM users")
                fun countUsers(): Int
            }
            fun safeQueries(conn: java.sql.Connection) {
                conn.prepareStatement("SELECT EXISTS (SELECT * FROM users WHERE id = ?)")
                conn.prepareStatement("SELECT * FROM users LIMIT 0")
                conn.prepareStatement("EXPLAIN SELECT * FROM users")
                conn.prepareStatement("WITH recent AS (SELECT id FROM users) SELECT * FROM recent")
                conn.prepareStatement("SELECT * FROM information_schema.tables")
            }
        """.trimIndent()
        assertTrue(runRule("select-columns", good).isEmpty())
    }

    // 16. write-needs-where
    @Test
    fun writeNeedsWhereFlagsUnboundedUpdateAndDeleteButAllowsWhereAndOnConflict() {
        val bad = """
            package demo
            interface UserDao {
                @Query("DELETE FROM users")
                fun wipeAll()
            }
            fun mutate(conn: java.sql.Connection) {
                conn.prepareStatement("UPDATE users SET active = false")
                conn.prepareStatement("DELETE FROM sessions")
            }
        """.trimIndent()
        assertEquals(3, runRule("write-needs-where", bad).size)

        val good = """
            package demo
            interface UserDao {
                @Query("DELETE FROM users WHERE id = :id")
                fun deleteById(id: Long)
            }
            fun mutate(conn: java.sql.Connection) {
                conn.prepareStatement("UPDATE users SET active = false WHERE id = ?")
                conn.prepareStatement("INSERT INTO users (id, name) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name")
                conn.prepareStatement("CREATE TRIGGER tr AFTER INSERT ON users BEGIN DELETE FROM audit; END")
            }
        """.trimIndent()
        assertTrue(runRule("write-needs-where", good).isEmpty())
    }

    // 17. transaction-handle
    @Test
    fun transactionHandleFlagsOuterPoolUseInsideTxButAllowsTxHandle() {
        val bad = """
            package demo
            fun transfer(db: Any, pool: Any) {
                db.inTransaction { tx ->
                    tx.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
                    db.execute("UPDATE accounts SET balance = balance + 10 WHERE id = 2")
                }
                transaction {
                    pool.execute("INSERT INTO ledger (amount) VALUES (10)")
                }
            }
        """.trimIndent()
        assertEquals(2, runRule("transaction-handle", bad).size)

        val good = """
            package demo
            fun transfer(db: Any) {
                db.inTransaction { tx ->
                    tx.execute("UPDATE accounts SET balance = balance - 10 WHERE id = 1")
                    tx.execute("UPDATE accounts SET balance = balance + 10 WHERE id = 2")
                }
                db.execute("SELECT id FROM accounts WHERE id = 1")
            }
        """.trimIndent()
        assertTrue(runRule("transaction-handle", good).isEmpty())
    }

    // 18. stale-write
    @Test
    fun staleWriteFlagsReadModifyWriteWithoutLockOrCas() {
        val bad = """
            package demo
            fun withdraw(conn: java.sql.Connection, id: Long, amount: Long) {
                val rs = conn.prepareStatement("SELECT balance FROM accounts WHERE id = ?").executeQuery()
                val balance = rs.getLong(1)
                val next = balance - amount
                conn.prepareStatement("UPDATE accounts SET balance = ? WHERE id = ?").executeUpdate()
            }
        """.trimIndent()
        assertEquals(1, runRule("stale-write", bad).size)

        val goodAtomic = """
            package demo
            fun withdrawAtomic(conn: java.sql.Connection, id: Long, amount: Long) {
                conn.prepareStatement("SELECT balance FROM accounts WHERE id = ?").executeQuery()
                conn.prepareStatement("UPDATE accounts SET balance = balance - ? WHERE id = ?").executeUpdate()
            }
            fun withdrawLocked(conn: java.sql.Connection, id: Long, amount: Long) {
                val rs = conn.prepareStatement("SELECT balance FROM accounts WHERE id = ? FOR UPDATE").executeQuery()
                val next = rs.getLong(1) - amount
                conn.prepareStatement("UPDATE accounts SET balance = ? WHERE id = ?").executeUpdate()
            }
            fun withdrawCas(conn: java.sql.Connection, id: Long, amount: Long) {
                val rs = conn.prepareStatement("SELECT balance, version FROM accounts WHERE id = ?").executeQuery()
                val next = rs.getLong(1) - amount
                conn.prepareStatement("UPDATE accounts SET balance = ?, version = version + 1 WHERE id = ? AND version = ?").executeUpdate()
            }
        """.trimIndent()
        assertTrue(runRule("stale-write", goodAtomic).isEmpty())
    }

    // 19. pooled-session
    @Test
    fun pooledSessionFlagsSessionStateButAllowsLocalAndOnCommitDrop() {
        val bad = """
            package demo
            fun configure(conn: java.sql.Connection) {
                conn.execute("SET search_path TO tenant_a")
                conn.execute("SET TIME ZONE 'UTC'")
                conn.execute("SELECT set_config('app.tenant', '42', false)")
                conn.execute("SELECT pg_advisory_lock(123)")
                conn.execute("LISTEN events")
                conn.execute("CREATE TEMP TABLE scratch (id int)")
                conn.execute("PREPARE plan1 AS SELECT 1")
                conn.execute("DEALLOCATE plan1")
                conn.execute("DISCARD ALL")
            }
        """.trimIndent()
        assertEquals(9, runRule("pooled-session", bad).size)

        val good = """
            package demo
            fun configure(conn: java.sql.Connection) {
                conn.execute("SET LOCAL search_path TO tenant_a")
                conn.execute("SELECT set_config('app.tenant', '42', true)")
                conn.execute("SELECT pg_advisory_xact_lock(123)")
                conn.execute("CREATE TEMP TABLE scratch (id int) ON COMMIT DROP")
                conn.execute("UPDATE users SET name = 'a' WHERE id = 1")
            }
        """.trimIndent()
        assertTrue(runRule("pooled-session", good).isEmpty())
    }
}
