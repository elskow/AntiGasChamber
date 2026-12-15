package mqtt

import (
	"context"
	"crypto/subtle"
	"log/slog"
	"time"

	mochi "github.com/mochi-mqtt/server/v2"
	"github.com/mochi-mqtt/server/v2/packets"
)

type authHook struct {
	mochi.HookBase
	secrets SecretStore
}

func newAuthHook(secrets SecretStore) *authHook {
	return &authHook{secrets: secrets}
}

func (h *authHook) ID() string {
	return "agc-auth"
}

func (h *authHook) Provides(b byte) bool {
	return b == mochi.OnConnectAuthenticate || b == mochi.OnACLCheck
}

func (h *authHook) OnConnectAuthenticate(_ *mochi.Client, pk packets.Packet) bool {
	deviceID := string(pk.Connect.Username)
	secret := string(pk.Connect.Password)
	if deviceID == "" || secret == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	stored, err := h.secrets.DeviceSecret(ctx, deviceID)
	if err != nil {
		slog.Debug("mqtt auth rejected", "device", deviceID, "err", err)
		return false
	}
	return subtle.ConstantTimeCompare([]byte(secret), []byte(stored)) == 1
}

func (h *authHook) OnACLCheck(cl *mochi.Client, topic string, write bool) bool {
	deviceID := string(cl.Properties.Username)
	if deviceID == "" {
		return false
	}
	if !write {
		return topic == ConfigTopic(deviceID)
	}
	return topic == TelemetryTopic(deviceID) || topic == StatusTopic(deviceID)
}
