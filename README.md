This is a Kotlin Multiplatform project targeting Android, iOS, built with the [Kotlin Toolchain](https://kotlin-toolchain.org/dev/).

- [/androidApp](./androidApp) contains the Android application.
- [/iosApp](./iosApp) contains the iOS application.
- [/shared](./shared) holds the code shared across your applications — Compose UI, business logic, and platform-specific implementations. [src](./shared/src) is for common code; the sibling `src@<platform>` folders (for example `src@android`) hold code compiled only for the platform named in the folder.

The `kotlin` (macOS/Linux) and `kotlin.bat` (Windows) scripts in the project root are self-bootstrapping wrappers for the Kotlin Toolchain: they download the pinned toolchain version on first use, so no separate installation is required. Build the whole project with `./kotlin build`.

### Running

Use the run configurations provided by the run widget in your IDE's toolbar. You can also run each module from the command line:

- Android app: `./kotlin run -m androidApp`
- iOS app: `./kotlin run -m iosApp`

### Testing

Run the project's tests with `./kotlin test`, or `./kotlin test -m <module>` for a single module.

---

 Learn more about [Kotlin Multiplatform](https://www.jetbrains.com/help/kotlin-multiplatform-dev/get-started.html), [Kotlin Toolchain](https://kotlin-toolchain.org/dev/), [Compose Multiplatform](https://kotlinlang.org/compose-multiplatform/).

### Web console
The Go backend embeds a Carbon Design System React console from `api/internal/webui/dist` and serves it at `http://localhost:8080`.
- Develop with hot reload: `cd web && npm install && npm run dev`, then open `http://localhost:5173`. Vite proxies `/api` and `/ws` to the backend on port 8080.
- Rebuild the embedded bundle: `cd web && npm run build`.
- Run the backend: `cd api && go run ./cmd/agc`.

### Docker
The container image builds the web console and embeds it into a static Go binary. SQLite data lives in `/data`.
```bash
docker build -t antigaschamber .
docker run --rm -p 8080:8080 -p 1883:1883 \
  -v agc-data:/data \
  -e AGC_TOKEN_SECRET=change-me \
  -e AGC_MQTT_PUBLIC_HOST=192.168.1.50 \
  antigaschamber
```
Open `http://localhost:8080` for the console. Set `AGC_MQTT_PUBLIC_HOST` to the LAN address reachable by ESP32 nodes. GitHub Actions builds the image on pushes and pull requests and publishes `ghcr.io/<owner>/<repo>` from `main`.
Upload the Firebase service account JSON under Settings -> Push notifications to configure FCM; it is stored in the `/data` volume and the project ID is filled automatically. FCM falls back to `GOOGLE_APPLICATION_CREDENTIALS` when no uploaded file exists.

### Backend MQTT
The Go backend runs its own MQTT broker on `AGC_MQTT_LISTEN_ADDRESS` (default `:1883`) in the same process as the HTTP API. No external EMQX instance is required.
- Device credentials are checked against SQLite on connect, so provisioning, secret rotation, and deletion take effect immediately.
- Devices can publish only to `agc/v1/nodes/{deviceId}/telemetry` and `agc/v1/nodes/{deviceId}/status`, and subscribe only to `agc/v1/nodes/{deviceId}/config` for retained node config.
- Set `AGC_MQTT_PUBLIC_HOST` to the LAN or public address the ESP32 can reach. Provisioning responses return this address and the MQTT port to apps and the console.
- Each device has per-node MQ-2 calibration (`r0`, `slope`, `intercept`) editable from Fleet -> Calibrate in the web console and mobile app. Calibration is stored in SQLite and published with thresholds in the retained `/config` payload; firmware stores it in NVS.

### Runtime settings
Open Settings in the web console or the mobile app to change alert thresholds, confirmations, alert cooldown, reading retention, offline timeout, and APNs/FCM push delivery. Changes apply immediately without restarting the backend and persist in SQLite. Alert thresholds are also published as a retained MQTT config message to every node; the firmware stores alarm threshold, clear threshold, and confirmation count in NVS so local alarm behavior works while offline. Defaults are built in; leave APNs key path or FCM project ID blank for dry-run logging.

### Node provisioning
A node enters setup mode on first boot, or when its button is held while powering on. The OLED shows the setup Wi-Fi network `<DEVICE_ID>-Setup`, the portal address `http://192.168.4.1`, a six-digit setup code, and the current state.
- **KMP app:** Fleet → `+` → `Nearby Bluetooth`. Scan for the node, enter Wi-Fi and the OLED code. The app creates or rotates backend credentials and sends them over BLE.
- **Web console:** `Pair nearby` uses Web Bluetooth in Chrome or Edge on `localhost` or HTTPS. Browsers without Web Bluetooth, including iOS Safari, can use manual provisioning instead.
- **Node setup hotspot:** Provision a device manually in the console to get MQTT host, port, username, password, and topic. Join `<DEVICE_ID>-Setup`, open `http://192.168.4.1`, enter the OLED code, and save the Wi-Fi and MQTT settings.
- After connection succeeds, the node stores the settings in NVS and turns off BLE and the setup hotspot.

### Firmware
Install the ESP32 Arduino core and these libraries: `NimBLE-Arduino`, `ArduinoJson`, `PubSubClient`, `Adafruit SSD1306`, and `Adafruit GFX Library`. Keep `build_opt.h` beside `iot.ino`; it disables unused NimBLE roles. The sketch is close to the default 4 MB app partition limit, so select the Huge APP partition scheme when flashing.
