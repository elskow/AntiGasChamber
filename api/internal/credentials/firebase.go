package credentials

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

type FirebaseStore struct {
	path string
}

func NewFirebaseStore(databasePath string) *FirebaseStore {
	abs, err := filepath.Abs(databasePath)
	if err != nil {
		abs = databasePath
	}
	return &FirebaseStore{path: filepath.Join(filepath.Dir(abs), "secrets", "firebase-service-account.json")}
}

func (s *FirebaseStore) Path() string {
	if s == nil {
		return ""
	}
	return s.path
}

func (s *FirebaseStore) Exists() bool {
	if s == nil {
		return false
	}
	info, err := os.Stat(s.path)
	return err == nil && info.Mode().IsRegular() && info.Size() > 0
}

func ParseFirebaseProjectID(data []byte) (string, error) {
	var account struct {
		Type        string `json:"type"`
		ProjectID   string `json:"project_id"`
		PrivateKey  string `json:"private_key"`
		ClientEmail string `json:"client_email"`
	}
	if err := json.Unmarshal(data, &account); err != nil {
		return "", errors.New("file is not valid JSON")
	}
	account.Type = strings.TrimSpace(account.Type)
	account.ProjectID = strings.TrimSpace(account.ProjectID)
	account.ClientEmail = strings.TrimSpace(account.ClientEmail)
	if account.Type != "service_account" {
		return "", errors.New("file must be a service account JSON with type service_account")
	}
	if account.ProjectID == "" {
		return "", errors.New("service account JSON is missing project_id")
	}
	if account.ClientEmail == "" {
		return "", errors.New("service account JSON is missing client_email")
	}
	if !strings.Contains(account.PrivateKey, "PRIVATE KEY") {
		return "", errors.New("service account JSON is missing a private_key")
	}
	return account.ProjectID, nil
}

func (s *FirebaseStore) Save(data []byte) error {
	if s == nil {
		return errors.New("credential store is not configured")
	}
	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".firebase-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	remove := true
	defer func() {
		if remove {
			_ = os.Remove(tmpName)
		}
	}()
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return err
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, s.path); err != nil {
		return err
	}
	remove = false
	return nil
}

func (s *FirebaseStore) Remove() error {
	if s == nil {
		return nil
	}
	err := os.Remove(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}
