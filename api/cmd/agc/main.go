package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/unesa/agc/internal/alert"
	"github.com/unesa/agc/internal/auth"
	"github.com/unesa/agc/internal/config"
	"github.com/unesa/agc/internal/credentials"
	"github.com/unesa/agc/internal/dispatch"
	"github.com/unesa/agc/internal/httpapi"
	"github.com/unesa/agc/internal/live"
	"github.com/unesa/agc/internal/mqtt"
	"github.com/unesa/agc/internal/settings"
	"github.com/unesa/agc/internal/store"
	"github.com/unesa/agc/internal/watchdog"
	"github.com/unesa/agc/internal/webui"
)

func main() {
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, nil)))

	cfg, err := config.Load(".env", "../.env")
	if err != nil {
		slog.Error("config", "err", err)
		os.Exit(1)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	db, err := store.Open(ctx, cfg.DatabasePath)
	if err != nil {
		slog.Error("open database", "path", cfg.DatabasePath, "err", err)
		os.Exit(1)
	}
	defer db.Close()

	if cfg.TokenSecret == "" {
		cfg.TokenSecret = auth.DevelopmentSecret()
		slog.Warn("using development signing secret; set AGC_TOKEN_SECRET for production")
	}
	tokens := auth.NewToken([]byte(cfg.TokenSecret), cfg.TokenTTL())

	settingsManager, err := settings.Load(ctx, db, settings.Defaults())
	if err != nil {
		slog.Error("load settings", "err", err)
		os.Exit(1)
	}

	hub := live.NewHub()
	initialSettings := settingsManager.Get()
	engine := alert.NewEngine(db, alertConfig(initialSettings))
	firebaseCredentials := credentials.NewFirebaseStore(cfg.DatabasePath)
	notifier := dispatch.New(initialSettings, db, db, firebaseCredentials.Path())
	engine.OnAlert(func(e alert.Event) {
		hub.BroadcastAlert(e)
		if err := notifier.Send(ctx, e); err != nil {
			slog.Error("send alert notification", "alertId", e.ID, "err", err)
		}
	})
	pipeline := alert.NewPipeline(db, engine, hub)

	broker := mqtt.NewBroker(db)
	if err := broker.Start(cfg.MQTTListenAddress,
		func(r alert.Reading) { pipeline.Accept(ctx, r) },
		func(deviceID, status string) {
			if deviceID == "" {
				return
			}
			if err := db.SetStatus(ctx, deviceID, status); err != nil {
				slog.Warn("record device status", "device", deviceID, "err", err)
			}
		}); err != nil {
		slog.Error("start embedded mqtt broker", "err", err)
		os.Exit(1)
	}
	defer broker.Stop()

	nodeConfig := func(s settings.Settings, r0, slope, intercept float64) mqtt.NodeConfig {
		return mqtt.NodeConfig{
			AlarmPPM:      s.AlarmPPM,
			ClearPPM:      s.WarningPPM - s.ClearMarginPPM,
			Confirmations: s.Confirmations,
			R0:            r0,
			Slope:         slope,
			Intercept:     intercept,
		}
	}
	publishAllConfigs := func(s settings.Settings) {
		devices, err := db.Devices(ctx)
		if err != nil {
			slog.Warn("list devices for config sync", "err", err)
			return
		}
		for _, device := range devices {
			if err := broker.PublishConfig(device.DeviceID, nodeConfig(s, device.R0, device.Slope, device.Intercept)); err != nil {
				slog.Warn("publish node config", "device", device.DeviceID, "err", err)
			}
		}
	}
	publishAllConfigs(initialSettings)
	settingsManager.OnChange(func(next settings.Settings) {
		engine.UpdateConfig(alertConfig(next))
		notifier.UpdateSettings(next)
		publishAllConfigs(next)
	})
	syncDeviceConfig := func(deviceID string, present bool) {
		if present {
			r0, slope, intercept, err := db.DeviceCalibration(ctx, deviceID)
			if err != nil {
				slog.Warn("load device calibration", "device", deviceID, "err", err)
				return
			}
			if err := broker.PublishConfig(deviceID, nodeConfig(settingsManager.Get(), r0, slope, intercept)); err != nil {
				slog.Warn("publish node config", "device", deviceID, "err", err)
			}
			return
		}
		if err := broker.ClearConfig(deviceID); err != nil {
			slog.Warn("clear node config", "device", deviceID, "err", err)
		}
	}

	watch := watchdog.NewDynamic(db, 10*time.Second, func() time.Duration {
		return settingsManager.Get().OfflineTimeout()
	})
	go watch.Run(ctx)

	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				cutoff := time.Now().Add(-settingsManager.Get().ReadingRetention())
				n, err := db.PruneReadings(ctx, cutoff)
				if err != nil {
					slog.Warn("prune readings", "err", err)
					continue
				}
				if n > 0 {
					slog.Info("pruned readings", "rows", n, "olderThan", cutoff.Format(time.RFC3339))
				}
			}
		}
	}()
	webConsole, err := webui.Handler()
	if err != nil {
		slog.Error("load web console", "err", err)
		os.Exit(1)
	}
	mqttHost, mqttPort := cfg.PublicMQTT()
	apiHandler := httpapi.New(db, auth.NewLogin(db, tokens), tokens, hub.Handler(tokens), pipeline, httpapi.MQTTEndpoint{Host: mqttHost, Port: mqttPort}, settingsManager, syncDeviceConfig, firebaseCredentials)
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" || r.URL.Path == "/ws" || r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") {
			apiHandler.ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			apiHandler.ServeHTTP(w, r)
			return
		}
		webConsole.ServeHTTP(w, r)
	})
	api := &http.Server{
		Addr:              cfg.HTTPAddress,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	slog.Info("http listening", "addr", api.Addr)
	go func() {
		if err := api.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			slog.Error("http server", "err", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := api.Shutdown(shutdownCtx); err != nil {
		slog.Error("http shutdown", "err", err)
	}
}

func alertConfig(s settings.Settings) alert.Config {
	return alert.Config{
		WarningPPM:       s.WarningPPM,
		AlarmPPM:         s.AlarmPPM,
		ClearMarginPPM:   s.ClearMarginPPM,
		Confirmations:    s.Confirmations,
		MinAlertInterval: s.MinAlertInterval(),
	}
}
