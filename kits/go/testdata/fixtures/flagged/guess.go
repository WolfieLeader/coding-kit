package flagged

import (
	"context"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os/exec"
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
