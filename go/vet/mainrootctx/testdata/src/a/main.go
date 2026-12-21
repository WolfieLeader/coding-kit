package main

import "context"

func main() {
	ctx := context.Background()
	run(ctx)

	_ = func() {
		_ = context.Background() // want "only allowed in func main"
	}
}

func run(ctx context.Context) {
	_ = ctx
}

func helper() {
	_ = context.Background() // want "only allowed in func main"
	_ = context.TODO()       // want "only allowed in func main"
}
