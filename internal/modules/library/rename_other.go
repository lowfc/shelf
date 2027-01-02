//go:build !linux && !darwin

package library

import (
	"os"
	"path/filepath"
	"syscall"
)

func renameExclusive(int, string, int, string) error { return syscall.ENOSYS }

// renameNoReplaceDirAt fails on platforms without an atomic no-replace directory rename.
func renameNoReplaceDirAt(parent *os.File, _, newName string) error {
	base := ""
	if parent != nil {
		base = parent.Name()
	}
	return &os.PathError{Op: "rename", Path: filepath.Join(base, newName), Err: syscall.ENOSYS}
}

// renameNoReplaceDir fails on platforms without an atomic no-replace directory rename.
func renameNoReplaceDir(parentDir, _, newName string) error {
	return &os.PathError{Op: "rename", Path: filepath.Join(parentDir, newName), Err: syscall.ENOSYS}
}
