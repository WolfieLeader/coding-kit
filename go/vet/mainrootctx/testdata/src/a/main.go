package main

import "context"

func main() {
	ctx := context.Background()
	run(ctx)

	_ = func() {
		_ = context.Background() // want `only allowed in func main\(\); pass ctx in, and for shutdown work that must outlive it use context.WithTimeout\(context.WithoutCancel\(ctx\), d\)`
	}
}

func run(ctx context.Context) {
	_ = ctx
}

func helper() {
	_ = context.Background() // want `only allowed in func main\(\); pass ctx in, and for shutdown work that must outlive it use context.WithTimeout\(context.WithoutCancel\(ctx\), d\)`
	_ = context.TODO()       // want "only allowed in func main"
}
