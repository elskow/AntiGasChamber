package mqtt

import (
	"encoding/json"
	"fmt"
	"time"
)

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
	deviceID := DeviceFromTopic(topic)
	if deviceID == "" {
		return msg, "", fmt.Errorf("topic does not contain a device id")
	}
	if msg.DeviceID != "" && msg.DeviceID != deviceID {
		return msg, deviceID, fmt.Errorf("payload deviceId does not match topic")
	}
	return msg, deviceID, nil
}
