package settings

import (
	"context"
	"sync"
	"time"
)

type Settings struct {
	WarningPPM              float64 `json:"warningPpm"`
	AlarmPPM                float64 `json:"alarmPpm"`
	ClearMarginPPM          float64 `json:"clearMarginPpm"`
	Confirmations           int     `json:"confirmations"`
	MinAlertIntervalMinutes int     `json:"minAlertIntervalMinutes"`
	ReadingRetentionDays    int     `json:"readingRetentionDays"`
	OfflineTimeoutSeconds   int     `json:"offlineTimeoutSeconds"`
	APNSKeyPath             string  `json:"apnsKeyPath"`
	APNSKeyID               string  `json:"apnsKeyId"`
	APNSTeamID              string  `json:"apnsTeamId"`
	APNSBundleID            string  `json:"apnsBundleId"`
	APNSProduction          bool    `json:"apnsProduction"`
	FCMProjectID            string  `json:"fcmProjectId"`
}

type FieldError struct {
	Field   string
	Message string
}

func Defaults() Settings {
	return Settings{
		WarningPPM:              200,
		AlarmPPM:                800,
		ClearMarginPPM:          100,
		Confirmations:           3,
		MinAlertIntervalMinutes: 10,
		ReadingRetentionDays:    30,
		OfflineTimeoutSeconds:   90,
		APNSBundleID:            "org.unesa.agc.AntiGasChamber",
	}
}

func (s Settings) MinAlertInterval() time.Duration {
	return time.Duration(s.MinAlertIntervalMinutes) * time.Minute
}

func (s Settings) ReadingRetention() time.Duration {
	return time.Duration(s.ReadingRetentionDays) * 24 * time.Hour
}

func (s Settings) OfflineTimeout() time.Duration {
	return time.Duration(s.OfflineTimeoutSeconds) * time.Second
}

func Validate(s Settings) []FieldError {
	var fields []FieldError
	add := func(ok bool, field, message string) {
		if !ok {
			fields = append(fields, FieldError{Field: field, Message: message})
		}
	}
	add(s.WarningPPM > 0, "warningPpm", "must be greater than 0")
	add(s.AlarmPPM > s.WarningPPM, "alarmPpm", "must be greater than warningPpm")
	add(s.ClearMarginPPM >= 0 && s.ClearMarginPPM < s.WarningPPM, "clearMarginPpm", "must be at least 0 and less than warningPpm")
	add(s.Confirmations >= 1 && s.Confirmations <= 100, "confirmations", "must be between 1 and 100")
	add(s.MinAlertIntervalMinutes >= 0 && s.MinAlertIntervalMinutes <= 43200, "minAlertIntervalMinutes", "must be between 0 and 43200")
	add(s.ReadingRetentionDays >= 1 && s.ReadingRetentionDays <= 3650, "readingRetentionDays", "must be between 1 and 3650")
	add(s.OfflineTimeoutSeconds >= 10 && s.OfflineTimeoutSeconds <= 86400, "offlineTimeoutSeconds", "must be between 10 and 86400")
	if s.APNSKeyPath != "" {
		add(s.APNSKeyID != "", "apnsKeyId", "required when apnsKeyPath is set")
		add(s.APNSTeamID != "", "apnsTeamId", "required when apnsKeyPath is set")
		add(s.APNSBundleID != "", "apnsBundleId", "required when apnsKeyPath is set")
	}
	return fields
}

type Store interface {
	Settings(ctx context.Context) (Settings, bool, error)
	SaveSettings(ctx context.Context, value Settings) error
}

type Manager struct {
	mu        sync.RWMutex
	store     Store
	current   Settings
	listeners []func(Settings)
}

func Load(ctx context.Context, store Store, defaults Settings) (*Manager, error) {
	current, ok, err := store.Settings(ctx)
	if err != nil {
		return nil, err
	}
	if !ok {
		if err := store.SaveSettings(ctx, defaults); err != nil {
			return nil, err
		}
		current = defaults
	}
	return &Manager{store: store, current: current}, nil
}

func (m *Manager) Get() Settings {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.current
}

func (m *Manager) OnChange(listener func(Settings)) {
	m.mu.Lock()
	m.listeners = append(m.listeners, listener)
	m.mu.Unlock()
}

func (m *Manager) Update(ctx context.Context, next Settings) error {
	if err := m.store.SaveSettings(ctx, next); err != nil {
		return err
	}
	m.mu.Lock()
	m.current = next
	listeners := append([]func(Settings){}, m.listeners...)
	m.mu.Unlock()
	for _, listener := range listeners {
		listener(next)
	}
	return nil
}
