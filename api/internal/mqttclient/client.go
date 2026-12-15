package mqttclient

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	pahomqtt "github.com/eclipse/paho.mqtt.golang"

	"github.com/unesa/agc/internal/alert"
)

const (
	telemetryPrefix = "agc/v1/nodes/"
	telemetrySuffix = "/telemetry"
	statusSuffix    = "/status"
)

type Config struct {
	BrokerURL string
	Username  string
	Password  string
	APIBase   string
	APIKey    string
	APISecret string
}

type Client struct {
	cfg    Config
	client pahomqtt.Client
}

func New(cfg Config) *Client { return &Client{cfg: cfg} }

func (c *Client) Start(ctx context.Context, onTelemetry func(alert.Reading), onStatus func(deviceID, status string)) error {
	opts := pahomqtt.NewClientOptions().
		AddBroker(c.cfg.BrokerURL).
		SetClientID("agc-backend").
		SetUsername(c.cfg.Username).
		SetPassword(c.cfg.Password).
		SetOrderMatters(false).
		SetAutoReconnect(true).
		SetConnectRetry(true).
		SetConnectRetryInterval(5 * time.Second).
		SetConnectTimeout(10 * time.Second)

	opts.OnConnect = func(cl pahomqtt.Client) {
		slog.Info("connected to external mqtt broker", "url", c.cfg.BrokerURL)
		for _, topic := range []string{
			telemetryPrefix + "+/telemetry",
			telemetryPrefix + "+/status",
		} {
			if tok := cl.Subscribe(topic, 1, c.handler(onTelemetry, onStatus)); tok.WaitTimeout(5*time.Second) && tok.Error() != nil {
				slog.Warn("subscribe failed", "topic", topic, "err", tok.Error())
			}
		}
	}

	c.client = pahomqtt.NewClient(opts)
	tok := c.client.Connect()
	if !tok.WaitTimeout(15 * time.Second) {
		return fmt.Errorf("mqtt connect timeout to %s", c.cfg.BrokerURL)
	}
	if err := tok.Error(); err != nil {
		return err
	}

	go func() {
		<-ctx.Done()
		c.client.Disconnect(250)
	}()
	return nil
}

func (c *Client) handler(onTelemetry func(alert.Reading), onStatus func(deviceID, status string)) pahomqtt.MessageHandler {
	return func(_ pahomqtt.Client, m pahomqtt.Message) {
		switch {
		case strings.HasSuffix(m.Topic(), telemetrySuffix):
			msg, deviceID, err := parseTelemetry(m.Topic(), m.Payload())
			if err != nil {
				slog.Warn("telemetry rejected", "topic", m.Topic(), "reason", err)
				return
			}
			onTelemetry(alert.Reading{DeviceID: deviceID, PPM: msg.PPM, Temperature: msg.Temp})
		case strings.HasSuffix(m.Topic(), statusSuffix):
			onStatus(deviceFromTopic(m.Topic()), string(m.Payload()))
		}
	}
}

type telemetryMessage struct {
	DeviceID string    `json:"deviceId"`
	PPM      float64   `json:"ppm"`
	Temp     *float64  `json:"temp"`
	SentAt   time.Time `json:"sentAt"`
}

func parseTelemetry(topic string, raw []byte) (telemetryMessage, string, error) {
	var msg telemetryMessage
	if err := json.Unmarshal(raw, &msg); err != nil {
		return msg, "", err
	}
	deviceID := deviceFromTopic(topic)
	if deviceID == "" {
		return msg, "", fmt.Errorf("topic does not contain a device id")
	}
	if msg.DeviceID != "" && msg.DeviceID != deviceID {
		return msg, deviceID, fmt.Errorf("payload deviceId does not match topic")
	}
	return msg, deviceID, nil
}

func deviceFromTopic(topic string) string {
	rest, ok := strings.CutPrefix(topic, telemetryPrefix)
	if !ok {
		return ""
	}
	id, _, ok := strings.Cut(rest, "/")
	if !ok {
		return ""
	}
	return id
}

type Credential struct {
	DeviceID string `json:"device_id"`
	Secret   string `json:"secret"`
}

func (c *Client) usersBase() string {
	return strings.TrimRight(c.cfg.APIBase, "/") + "/api/v5/authentication/password_based:built_in_database/users"
}

func (c *Client) SyncUsers(creds []Credential) error {
	if c.cfg.APIBase == "" {
		return nil
	}
	type builtInUser struct {
		UserID   string `json:"user_id"`
		Password string `json:"password"`
		IsSuper  bool   `json:"is_superuser"`
	}
	users := []builtInUser{{UserID: c.cfg.Username, Password: c.cfg.Password, IsSuper: true}}
	for _, cr := range creds {
		users = append(users, builtInUser{UserID: cr.DeviceID, Password: cr.Secret})
	}
	base := c.usersBase()
	for _, u := range users {
		body, _ := json.Marshal(u)
		req, err := http.NewRequest("POST", base, bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.SetBasicAuth(c.cfg.APIKey, c.cfg.APISecret)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			return err
		}
		resp.Body.Close()
		if resp.StatusCode == http.StatusBadRequest || resp.StatusCode == http.StatusConflict {
			upd, _ := json.Marshal(map[string]string{"password": u.Password})
			req2, _ := http.NewRequest("PUT", base+"/"+url.PathEscape(u.UserID), bytes.NewReader(upd))
			req2.Header.Set("Content-Type", "application/json")
			req2.SetBasicAuth(c.cfg.APIKey, c.cfg.APISecret)
			resp2, err := http.DefaultClient.Do(req2)
			if err != nil {
				return err
			}
			resp2.Body.Close()
			if resp2.StatusCode >= 300 {
				return fmt.Errorf("emqx update user %s: status %d", u.UserID, resp2.StatusCode)
			}
		} else if resp.StatusCode >= 300 {
			return fmt.Errorf("emqx create user %s: status %d", u.UserID, resp.StatusCode)
		}
	}
	slog.Info("emqx users synced", "count", len(users))
	return nil
}

func (c *Client) DeleteUser(deviceID string) error {
	if c.cfg.APIBase == "" {
		return nil
	}
	req, _ := http.NewRequest("DELETE", c.usersBase()+"/"+url.PathEscape(deviceID), nil)
	req.SetBasicAuth(c.cfg.APIKey, c.cfg.APISecret)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("emqx delete user %s: status %d", deviceID, resp.StatusCode)
	}
	return nil
}
