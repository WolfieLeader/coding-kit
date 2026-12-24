# sqlrowserr

Ask `sql.Rows` for its error after the loop.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Always

## Why

`Next` returns false at the end and also when the connection breaks. Without `Err()` you get half of the rows and no error. This pass comes from `golang.org/x/tools`.

## ❌ Bad

```go
import "database/sql"

func names(db *sql.DB) ([]string, error) {
	rows, err := db.Query("SELECT name FROM users")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		names = append(names, name)
	}

	return names, nil
}
```

## ✅ Good

```go
import "database/sql"

func names(db *sql.DB) ([]string, error) {
	rows, err := db.Query("SELECT name FROM users")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		names = append(names, name)
	}

	return names, rows.Err()
}
```

## Details

`sql.Rows` loop missing a final `rows.Err()` check.
