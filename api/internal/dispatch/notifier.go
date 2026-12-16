package dispatch

import (
	"context"
	"log/slog"
	"strings"
	"sync"

	"github.com/unesa/agc/internal/alert"
	"github.com/unesa/agc/internal/settings"
)

type PushTarget struct {
	Token    string
	Platform string
}

type TokenSource interface {
	PushTokens(ctx context.Context) ([]PushTarget, error)
}

// TokenDeleter removes dead push tokens (FCM "unregistered").
type TokenDeleter interface {
	DeletePushToken(ctx context.Context, token string) error
}

type sender interface {
	send(ctx context.Context, target PushTarget, e alert.Event) error
}

type Notifier struct {
	mu                      sync.RWMutex
	tokens                  TokenSource
	senders                 map[string]sender
	deleter                 TokenDeleter
	firebaseCredentialsPath string
}

func New(cfg settings.Settings, tokens TokenSource, deleter TokenDeleter, firebaseCredentialsPath string) *Notifier {
	return &Notifier{
		tokens:                  tokens,
		deleter:                 deleter,
		firebaseCredentialsPath: firebaseCredentialsPath,
		senders:                 sendersFromSettings(cfg, firebaseCredentialsPath),
	}
}

func sendersFromSettings(cfg settings.Settings, firebaseCredentialsPath string) map[string]sender {
	return map[string]sender{
		"android": newAndroidSender(cfg.FCMProjectID, firebaseCredentialsPath),
		"ios":     newIOSSender(cfg),
	}
}

func (n *Notifier) UpdateSettings(cfg settings.Settings) {
	senders := sendersFromSettings(cfg, n.firebaseCredentialsPath)
	n.mu.Lock()
	n.senders = senders
	n.mu.Unlock()
}

func (n *Notifier) Send(ctx context.Context, e alert.Event) error {
	targets, err := n.tokens.PushTokens(ctx)
	if err != nil {
		return err
	}

	n.mu.RLock()
	senders := n.senders
	n.mu.RUnlock()

	for _, target := range targets {
		sender, ok := senders[target.Platform]
		if !ok {
			continue
		}
		if err := sender.send(ctx, target, e); err != nil {
			if n.deleter != nil && isInvalidToken(err) {
				if delErr := n.deleter.DeletePushToken(ctx, target.Token); delErr != nil {
					slog.Warn("remove push token", "err", delErr)
				} else {
					slog.Info("push token removed", "platform", target.Platform)
				}
			}
			slog.Warn("push failed", "platform", target.Platform, "alertId", e.ID, "err", err)
		}
	}
	return nil
}

func isInvalidToken(err error) bool {
	msg := err.Error()
	return strings.Contains(msg, "registration token is not valid") ||
		strings.Contains(msg, "requested entity was not found") ||
		strings.Contains(msg, "UNREGISTERED") ||
		strings.Contains(msg, "BadDeviceToken") ||
		strings.Contains(msg, "Unregistered") ||
		strings.Contains(msg, "DeviceTokenNotForTopic")
}
