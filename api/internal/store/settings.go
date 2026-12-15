package store

import (
	"context"
	"encoding/json"
	"time"

	"github.com/unesa/agc/internal/settings"
)

func (db *DB) Settings(ctx context.Context) (settings.Settings, bool, error) {
	var raw string
	err := db.QueryRowContext(ctx, `SELECT data FROM settings WHERE id = 1`).Scan(&raw)
	if err != nil {
		if NotFound(err) {
			return settings.Settings{}, false, nil
		}
		return settings.Settings{}, false, err
	}
	var value settings.Settings
	if err := json.Unmarshal([]byte(raw), &value); err != nil {
		return settings.Settings{}, false, err
	}
	return value, true, nil
}

func (db *DB) SaveSettings(ctx context.Context, value settings.Settings) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	_, err = db.ExecContext(ctx,
		`INSERT INTO settings (id, data, updated_at) VALUES (1, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
		string(data), timestamp(time.Now()))
	return err
}
