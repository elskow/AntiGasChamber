package dispatch

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strconv"

	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/messaging"
	"google.golang.org/api/option"

	"github.com/unesa/agc/internal/alert"
)

type androidSender struct {
	client *messaging.Client
}

func newAndroidSender(projectID, credentialsPath string) sender {
	if projectID == "" {
		slog.Warn("fcm dry-run: project ID not set")
		return androidSender{}
	}

	var opts []option.ClientOption
	if credentialsPath != "" {
		if info, err := os.Stat(credentialsPath); err == nil && info.Mode().IsRegular() && info.Size() > 0 {
			opts = append(opts, option.WithAuthCredentialsFile(option.ServiceAccount, credentialsPath))
		}
	}
	ctx := context.Background()
	app, err := firebase.NewApp(ctx, &firebase.Config{ProjectID: projectID}, opts...)
	if err != nil {
		slog.Warn("fcm dry-run: init failed", "err", err)
		return androidSender{}
	}
	client, err := app.Messaging(ctx)
	if err != nil {
		slog.Warn("fcm dry-run: client failed", "err", err)
		return androidSender{}
	}
	return androidSender{client: client}
}

func (s androidSender) send(ctx context.Context, target PushTarget, e alert.Event) error {
	if s.client == nil {
		slog.Info("fcm dry-run send", "alertId", e.ID, "token", target.Token)
		return nil
	}
	_, err := s.client.Send(ctx, &messaging.Message{
		Token: target.Token,
		Data: map[string]string{
			"alertId":  e.ID,
			"deviceId": e.DeviceID,
			"severity": string(e.Severity),
			"peakPpm":  fmt.Sprintf("%.0f", e.PeakPPM),
			"cleared":  strconv.FormatBool(e.Cleared),
		},
		Notification: &messaging.Notification{Title: e.Title(), Body: e.Body()},
		Android:      &messaging.AndroidConfig{Priority: "high"},
	})
	return err
}
