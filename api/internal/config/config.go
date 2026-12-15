package config

import (
	"fmt"
	"net"
	"os"
	"strconv"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/joho/godotenv"
)

type Config struct {
	TokenSecret       string `env:"AGC_TOKEN_SECRET"`
	TokenHours        int    `env:"AGC_TOKEN_HOURS" envDefault:"24"`
	HTTPAddress       string `env:"AGC_HTTP_ADDRESS" envDefault:":8080"`
	MQTTListenAddress string `env:"AGC_MQTT_LISTEN_ADDRESS" envDefault:":1883"`
	MQTTPublicHost    string `env:"AGC_MQTT_PUBLIC_HOST"`
	MQTTPublicPort    int    `env:"AGC_MQTT_PUBLIC_PORT"`
	DatabasePath      string `env:"AGC_DATABASE" envDefault:"agc.db"`
}

func (c Config) TokenTTL() time.Duration {
	return time.Duration(c.TokenHours) * time.Hour
}

func (c Config) PublicMQTT() (string, int) {
	host := c.MQTTPublicHost
	if host == "" {
		host = "127.0.0.1"
	}
	port := c.MQTTPublicPort
	if port == 0 {
		if _, raw, err := net.SplitHostPort(c.MQTTListenAddress); err == nil {
			if value, convErr := strconv.Atoi(raw); convErr == nil {
				port = value
			}
		}
	}
	if port == 0 {
		port = 1883
	}
	return host, port
}

func Load(dotenvPaths ...string) (Config, error) {
	for _, path := range dotenvPaths {
		if _, err := os.Stat(path); err != nil {
			continue
		}
		if err := godotenv.Load(path); err != nil {
			return Config{}, fmt.Errorf("load %s: %w", path, err)
		}
	}

	var cfg Config
	if err := env.Parse(&cfg); err != nil {
		return Config{}, err
	}
	return cfg, nil
}
