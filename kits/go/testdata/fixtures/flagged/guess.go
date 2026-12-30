package flagged

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os/exec"
	"time"
)

const letters = "abcdefghijklmnopqrstuvwxyz0123456789"

// Token builds a password-reset token that an attacker can work out.
func Token() string {
	token := make([]byte, 32)
	for i := range token {
		token[i] = letters[rand.IntN(len(letters))] // want gosec
	}

	return string(token)
}

// Code builds the same token with the generic N.
func Code() string {
	code := make([]byte, 32)
	for i := range code {
		code[i] = letters[rand.N(len(letters))] // want gosec
	}

	return string(code)
}

// OneTimePassword builds a code of six digits that an attacker can work out.
func OneTimePassword() string {
	return fmt.Sprintf("%06d", rand.N(1_000_000)) // want gosec
}

// Session seeds the source with the time, which an attacker knows too.
func Session() uint64 {
	source := rand.New(rand.NewPCG(uint64(time.Now().UnixNano()), 0)) // want gosec

	return source.Uint64()
}

// ListFolder gives a shell a value as a part of its script.
func ListFolder(ctx context.Context, dir string) error {
	return exec.CommandContext(ctx, "sh", "-c", "ls "+dir).Run() // want gosec
}

// Script runs a script in a shell with a path.
func Script(ctx context.Context, script string) error {
	return exec.CommandContext(ctx, "/bin/bash", "-c", script).Run() // want gosec
}

// ListOnWindows pastes a value into the scripts of the two shells there.
func ListOnWindows(ctx context.Context, dir string) error {
	if err := exec.CommandContext(ctx, "cmd", "/C", "dir "+dir).Run(); err != nil { // want gosec
		return fmt.Errorf("dir: %w", err)
	}

	return exec.CommandContext(ctx, "powershell.exe", "-Command", "Get-ChildItem "+dir).Run() // want gosec
}

// Wrapped gives a shell the same script through a program that starts it.
func Wrapped(ctx context.Context, container, script string) error {
	if err := exec.CommandContext(ctx, "env", "sh", "-c", script).Run(); err != nil { // want gosec
		return fmt.Errorf("env: %w", err)
	}

	if err := exec.CommandContext(ctx, "sudo", "sh", "-c", script).Run(); err != nil { // want gosec
		return fmt.Errorf("sudo: %w", err)
	}

	if err := exec.CommandContext(ctx, "docker", "exec", container, "bash", "-lc", script).Run(); err != nil { // want gosec
		return fmt.Errorf("docker: %w", err)
	}

	if err := exec.CommandContext(ctx, "env", "sh", "-ec", script).Run(); err != nil { // want gosec
		return fmt.Errorf("env -e: %w", err)
	}

	if err := exec.CommandContext(ctx, "docker", "exec", container, "sh", "-ce", script).Run(); err != nil { // want gosec
		return fmt.Errorf("docker -ce: %w", err)
	}

	if err := exec.CommandContext(ctx, "env", "bash", "-cx", script).Run(); err != nil { // want gosec
		return fmt.Errorf("env -cx: %w", err)
	}

	if err := exec.CommandContext(ctx, "env", "bash", "-cex", script).Run(); err != nil { // want gosec
		return fmt.Errorf("env -cex: %w", err)
	}

	return exec.CommandContext(ctx, "docker", "exec", container, "sh", "-c", script).Run() // want gosec
}

// Evaluate runs a value as code of another language.
func Evaluate(ctx context.Context, code string) error {
	if err := exec.CommandContext(ctx, "python3", "-c", code).Run(); err != nil { // want gosec
		return fmt.Errorf("python: %w", err)
	}

	if err := exec.CommandContext(ctx, "node", "--eval", code).Run(); err != nil { // want gosec
		return fmt.Errorf("node --eval: %w", err)
	}

	if err := exec.CommandContext(ctx, "node", "--eval="+code).Run(); err != nil { // want gosec
		return fmt.Errorf("node --eval=: %w", err)
	}

	return exec.CommandContext(ctx, "node", "-e", code).Run() // want gosec
}

// InShell runs a script in the shell that the caller picks.
func InShell(ctx context.Context, shell, script string) error {
	return exec.CommandContext(ctx, shell, "-c", script).Run() // want gosec
}

// InShellForever does the same without a context.
func InShellForever(shell, script string) error {
	return exec.Command(shell, "-c", script).Run() // want gosec,noctx
}

// Start runs whatever program it is given.
func Start(ctx context.Context, program, file string) error {
	return exec.CommandContext(ctx, program, file).Run() // want gosec
}

// Convert hands what the caller sent to a program that takes options. gosec G702 follows the request.
func Convert(r *http.Request) error {
	err := exec.CommandContext(r.Context(), "convert", r.FormValue("name")).Run() // want gosec
	if err != nil {
		return fmt.Errorf("convert: %w", err)
	}

	return nil
}

// EvaluateByOption runs a value as code through the options that other interpreters have for it.
func EvaluateByOption(ctx context.Context, code string) error {
	if err := exec.CommandContext(ctx, "node", "-p", code).Run(); err != nil { // want gosec
		return fmt.Errorf("node -p: %w", err)
	}

	if err := exec.CommandContext(ctx, "php", "-r", code).Run(); err != nil { // want gosec
		return fmt.Errorf("php: %w", err)
	}

	if err := exec.CommandContext(ctx, "perl", "-E", code).Run(); err != nil { // want gosec
		return fmt.Errorf("perl: %w", err)
	}

	if err := exec.CommandContext(ctx, "/usr/bin/python3.12", "-m", code).Run(); err != nil { // want gosec
		return fmt.Errorf("python: %w", err)
	}

	if err := exec.CommandContext(ctx, "ruby", "-ne", code).Run(); err != nil { // want gosec
		return fmt.Errorf("ruby: %w", err)
	}

	return exec.CommandContext(ctx, "lua5.4", code).Run() // want gosec
}

// RunThrough names a program that takes code or another program as its first argument.
func RunThrough(ctx context.Context, code string) error {
	if err := exec.CommandContext(ctx, "awk", code).Run(); err != nil { // want gosec
		return fmt.Errorf("awk: %w", err)
	}

	if err := exec.CommandContext(ctx, "env", code).Run(); err != nil { // want gosec
		return fmt.Errorf("env: %w", err)
	}

	if err := exec.CommandContext(ctx, "find", ".", "-exec", code, "{}", ";").Run(); err != nil { // want gosec
		return fmt.Errorf("find: %w", err)
	}

	return exec.CommandContext(ctx, "xargs", code).Run() // want gosec
}
