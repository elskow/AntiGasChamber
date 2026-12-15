package mqtt

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"

	mochi "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/listeners"
	"github.com/mochi-mqtt/server/v2/packets"

	"github.com/unesa/agc/internal/alert"
)

type SecretStore interface {
	DeviceSecret(ctx context.Context, deviceID string) (string, error)
}

type Broker struct {
	server  *mochi.Server
	secrets SecretStore
}

type NodeConfig struct {
	AlarmPPM      float64 `json:"alarmPpm"`
	ClearPPM      float64 `json:"clearPpm"`
	Confirmations int     `json:"confirmations"`
	R0            float64 `json:"r0"`
	Slope         float64 `json:"slope"`
	Intercept     float64 `json:"intercept"`
}

func NewBroker(secrets SecretStore) *Broker {
	return &Broker{
		secrets: secrets,
		server: mochi.New(&mochi.Options{
			InlineClient: true,
			Logger:       slog.Default(),
		}),
	}
}

func (b *Broker) Start(address string, onTelemetry func(alert.Reading), onStatus func(deviceID, status string)) error {
	if err := b.server.AddHook(newAuthHook(b.secrets), nil); err != nil {
		return fmt.Errorf("add mqtt auth hook: %w", err)
	}
	if err := b.server.AddListener(listeners.NewTCP(listeners.Config{ID: "nodes", Address: address})); err != nil {
		return fmt.Errorf("listen mqtt %s: %w", address, err)
	}
	if err := b.server.Subscribe(telemetryPrefix+"+/telemetry", 1, func(_ *mochi.Client, _ packets.Subscription, pk packets.Packet) {
		msg, deviceID, err := parseTelemetry(pk.TopicName, pk.Payload)
		if err != nil {
			slog.Warn("telemetry rejected", "topic", pk.TopicName, "reason", err)
			return
		}
		onTelemetry(alert.Reading{DeviceID: deviceID, PPM: msg.PPM, Temperature: msg.Temp})
	}); err != nil {
		return fmt.Errorf("subscribe telemetry: %w", err)
	}
	if err := b.server.Subscribe(telemetryPrefix+"+/status", 1, func(_ *mochi.Client, _ packets.Subscription, pk packets.Packet) {
		onStatus(DeviceFromTopic(pk.TopicName), string(pk.Payload))
	}); err != nil {
		return fmt.Errorf("subscribe status: %w", err)
	}
	go func() {
		if err := b.server.Serve(); err != nil {
			slog.Error("mqtt broker stopped", "err", err)
		}
	}()
	slog.Info("embedded mqtt broker listening", "addr", address)
	return nil
}

func (b *Broker) PublishConfig(deviceID string, cfg NodeConfig) error {
	payload, err := json.Marshal(cfg)
	if err != nil {
		return err
	}
	return b.server.Publish(ConfigTopic(deviceID), payload, true, 1)
}

func (b *Broker) ClearConfig(deviceID string) error {
	return b.server.Publish(ConfigTopic(deviceID), nil, true, 1)
}

func (b *Broker) Stop() {
	if err := b.server.Close(); err != nil {
		slog.Warn("close mqtt broker", "err", err)
	}
}
