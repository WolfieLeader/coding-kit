package clean

import (
	"context"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"os/exec"
	"syscall"
	"time"

	"connectrpc.com/connect/v2"
)

// The enums in this file belong to another package, which adds members when it likes. The default
// branch is the answer for the rest of them.

// Status maps the codes that a client acts on.
func Status(code connect.Code) int {
	switch code {
	case connect.CodeNotFound:
		return http.StatusNotFound
	case connect.CodeUnavailable:
		return http.StatusServiceUnavailable
	default:
		return http.StatusInternalServerError
	}
}

// Color picks the color of a log line. A level can also lie between two names.
func Color(level slog.Level) string {
	switch level {
	case slog.LevelError:
		return "red"
	case slog.LevelWarn:
		return "yellow"
	default:
		return ""
	}
}

// Reason explains the errors that an operator can fix.
func Reason(errno syscall.Errno) string {
	switch errno {
	case syscall.ENOSPC:
		return "the disk is full"
	case syscall.EACCES:
		return "no access to the file"
	default:
		return errno.Error()
	}
}

// Stops reports whether a signal asks the program to end.
func Stops(sig syscall.Signal) bool {
	switch sig {
	case syscall.SIGINT, syscall.SIGTERM:
		return true
	default:
		return false
	}
}

// tokenURL is an address, whatever its name and its path say.
const tokenURL = "https://auth.example.com/oauth/token"

// TokenURL returns where a client gets a token.
func TokenURL() string { return tokenURL }

// Resolve asks git for a commit. No shell reads ref, and git takes it for no option.
func Resolve(ctx context.Context, ref string) (string, error) {
	out, err := exec.CommandContext(ctx, "git", "rev-parse", "--verify", "--end-of-options", ref).Output()
	if err != nil {
		return "", fmt.Errorf("resolve %s: %w", ref, err)
	}

	return string(out), nil
}

// ResolveIn does the same in another folder: -C is no -c.
func ResolveIn(ctx context.Context, dir, ref string) (string, error) {
	out, err := exec.CommandContext(ctx, "git", "-C", dir, "rev-parse", ref).Output()
	if err != nil {
		return "", fmt.Errorf("resolve %s in %s: %w", ref, dir, err)
	}

	return string(out), nil
}

// Apply gives a program options that run nothing, though they start or end as the ones of a shell do.
func Apply(ctx context.Context, dir, name string) error {
	if err := exec.CommandContext(ctx, "kubectl", "-l", name, "--exclude", dir, "-config", dir, "-f", "-").Run(); err != nil {
		return fmt.Errorf("apply %s: %w", name, err)
	}

	if err := exec.CommandContext(ctx, "helm", "template", "-cert", dir, "-ca-file", dir, "--cached", name).Run(); err != nil {
		return fmt.Errorf("render %s: %w", name, err)
	}

	return nil
}

// List hands a folder over behind "--", so that ls takes it for no option.
func List(ctx context.Context, dir string) error {
	if err := exec.CommandContext(ctx, "ls", "--", dir).Run(); err != nil {
		return fmt.Errorf("list %s: %w", dir, err)
	}

	return nil
}

// Backoff waits longer after each attempt. The spread keeps clients apart, and nobody gains from guessing it.
func Backoff(attempt int) time.Duration {
	return time.Second<<attempt + rand.N(time.Second)
}

// Waits holds how long a client waits between two attempts.
type Waits struct{ MaxDelay time.Duration }

// Pick returns a wait that no other client has.
func (w Waits) Pick() time.Duration { return rand.N(w.MaxDelay) }

// Deal shuffles in an order that a test can repeat.
func Deal(cards []string, seed uint64) {
	source := rand.New(rand.NewPCG(seed, seed))
	source.Shuffle(len(cards), func(i, j int) { cards[i], cards[j] = cards[j], cards[i] })
	rand.Shuffle(len(cards), func(i, j int) { cards[i], cards[j] = cards[j], cards[i] })
}

// Interpret runs a script that the code names, and hands it a value.
func Interpret(ctx context.Context, name string) error {
	if err := exec.CommandContext(ctx, "python3", "scripts/report.py", "-r", name).Run(); err != nil {
		return fmt.Errorf("report %s: %w", name, err)
	}

	if err := exec.CommandContext(ctx, "python3", "-m", "report", name).Run(); err != nil {
		return fmt.Errorf("report module %s: %w", name, err)
	}

	if err := exec.CommandContext(ctx, "node", "render.js", name).Run(); err != nil {
		return fmt.Errorf("render %s: %w", name, err)
	}

	return nil
}

// Copy names programs that end as an interpreter does.
func Copy(ctx context.Context, from, to string) error {
	for _, cmd := range []*exec.Cmd{
		exec.CommandContext(ctx, "cp", "-r", from, to),
		exec.CommandContext(ctx, "mv", from, to),
		exec.CommandContext(ctx, "ln", "-s", from, to),
		exec.CommandContext(ctx, "bzip2", from),
		exec.CommandContext(ctx, "curl", "-r", "0-99", from),
		exec.CommandContext(ctx, "gs", "-q", from),
		exec.CommandContext(ctx, "git", "log", "-p", from),
		exec.CommandContext(ctx, "java", "-jar", from),
	} {
		if err := cmd.Run(); err != nil {
			return fmt.Errorf("copy %s: %w", from, err)
		}
	}

	return nil
}
