#include <Wire.h>
#include <WiFi.h>
#include <time.h>
#include <PubSubClient.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Preferences.h>
#include <NimBLEDevice.h>
#include <ArduinoJson.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <esp_system.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>

#define DEVICE_ID "AGC-001"

#define MQ2_PIN 34
#define BUTTON_PIN 32
#define ECHO_PIN 17
#define TRIG_PIN 5
#define BUZZER_PIN 33
#define SDA_PIN 18
#define SCL_PIN 19

#define SCREEN_WIDTH 128
#define SCREEN_HEIGHT 64
#define SSD1306_ADDR 0x3C

#define MQ2_SAMPLE_INTERVAL_MS 10UL
#define MQ2_OVERSAMPLE 16
#define DIST_FILTER_SIZE 5
#define DIST_MAX_TIMEOUTS 3
#define DIST_SAMPLE_INTERVAL_MS 100UL
#define GAS_EVAL_INTERVAL_MS 200UL
#define DISPLAY_INTERVAL_MS 250UL
#define TELEMETRY_INTERVAL_MS 1000UL

const bool ACTIVE_BUZZER = false;

const float V_VCC_MQ2 = 5.0f;
const float LR_MODULE_KOHM = 10.0f;
const float DIV_TOP_KOHM = 10.0f;
const float DIV_BOTTOM_KOHM = 20.0f;
const float DIV_FACTOR = (DIV_TOP_KOHM + DIV_BOTTOM_KOHM) / DIV_BOTTOM_KOHM;
const float LR_KOHM = (LR_MODULE_KOHM * (DIV_TOP_KOHM + DIV_BOTTOM_KOHM)) /
                      (LR_MODULE_KOHM + DIV_TOP_KOHM + DIV_BOTTOM_KOHM);
const float DEFAULT_LPG_SLOPE_M = -0.473f;
const float DEFAULT_LPG_INTERCEPT_B = 1.413f;
const float DEFAULT_R0_CALIBRATION = 0.98f;

const float DEFAULT_ALARM_PPM = 800.0f;
const float DEFAULT_CLEAR_PPM = 100.0f;
const int DEFAULT_ALERT_CONFIRMATIONS = 3;
const float MAX_PERSON_DISTANCE_CM = 100.0f;

const unsigned long WARMUP_MS = 60000UL;
const unsigned long BUTTON_DEBOUNCE_MS = 250UL;
const unsigned long SILENCE_TIMEOUT_MS = 120000UL;
const unsigned long MQTT_RETRY_MS = 5000UL;
const unsigned long WIFI_RETRY_MS = 10000UL;
const unsigned long WIFI_PROVISION_TIMEOUT_MS = 20000UL;
const uint16_t MQTT_SOCKET_TIMEOUT_SECONDS = 2;

const char *NTP_SERVER = "pool.ntp.org";

#define MQTT_DEFAULT_PORT 1883
#define MQTT_TELEMETRY_TOPIC "agc/v1/nodes/" DEVICE_ID "/telemetry"
#define MQTT_STATUS_TOPIC "agc/v1/nodes/" DEVICE_ID "/status"
#define MQTT_CONFIG_TOPIC "agc/v1/nodes/" DEVICE_ID "/config"

#define PROVISION_SERVICE_UUID "5f1b0001-7a4e-4d2b-9b1a-2f0c3c4d5e6f"
#define PROVISION_WRITE_UUID "5f1b0002-7a4e-4d2b-9b1a-2f0c3c4d5e6f"
#define PROVISION_STATUS_UUID "5f1b0003-7a4e-4d2b-9b1a-2f0c3c4d5e6f"

#define PROVISION_LINE_MAX 768
#define BLE_CHUNK_SIZE 18
#define PROVISION_FINISH_DELAY_MS 2000UL

struct DeviceConfig
{
  String wifiSsid;
  String wifiPassword;
  String mqttHost;
  uint16_t mqttPort;
  String mqttPassword;
};

struct ProvisionMessage
{
  char data[PROVISION_LINE_MAX];
};

DeviceConfig config;

volatile int wifiStatus = 0;
volatile int mqttStatus = 0;

float gasBuffer[MQ2_OVERSAMPLE];
int gasIndex = 0;
bool gasBufferFull = false;
double gasSum = 0.0;
volatile float gasValue = 0.0f;
unsigned long lastGasSampleAt = 0;
volatile float alarmPpm = DEFAULT_ALARM_PPM;
volatile float clearPpm = DEFAULT_CLEAR_PPM;
volatile int alertConfirmations = DEFAULT_ALERT_CONFIRMATIONS;
volatile float r0Calibration = DEFAULT_R0_CALIBRATION;
volatile float lpgSlopeM = DEFAULT_LPG_SLOPE_M;
volatile float lpgInterceptB = DEFAULT_LPG_INTERCEPT_B;

float distBuffer[DIST_FILTER_SIZE];
int distIndex = 0;
int distCount = 0;
int distTimeouts = 0;
float distSum = 0.0f;
float distance = 0.0f;
bool personPresent = false;
unsigned long lastDistanceAt = 0;

bool gasHazard = false;
int overCount = 0;
int clearCount = 0;
unsigned long lastStateEvalAt = 0;

bool silenced = false;
unsigned long silencedAt = 0;
volatile bool warmupDone = false;

bool lastRawButton = HIGH;
bool stableButton = HIGH;
unsigned long lastButtonChangeAt = 0;

uint16_t currentTone = 0;
unsigned long lastMqttAttempt = 0;
unsigned long lastWifiAttempt = 0;
unsigned long lastTelemetryAt = 0;
unsigned long lastDisplayAt = 0;

String clientId;
WiFiClient espClient;
PubSubClient mqttClient(espClient);
Adafruit_SSD1306 oled(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

volatile bool provisionMode = false;
bool provisionConfigured = false;
bool networkTaskStarted = false;
unsigned long provisionFinishedAt = 0;
String setupApName;
String setupCode;
String provisionStatus = "Waiting for setup";
String bleLine;
WebServer setupServer(80);
DNSServer dnsServer;
QueueHandle_t provisionQueue = nullptr;

NimBLEServer *bleServer = nullptr;
NimBLECharacteristic *bleWriteCharacteristic = nullptr;
NimBLECharacteristic *bleStatusCharacteristic = nullptr;

void startNetworkTask();

static const char PORTAL_HTML[] PROGMEM = R"HTML(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AntiGasChamber setup</title>
<style>
body{margin:0;background:#f4f4f4;color:#161616;font-family:system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:34rem;margin:0 auto;padding:1.5rem}
h1{font-size:1.5rem;font-weight:500;margin:0 0 .5rem}
p{line-height:1.5;color:#525252}
form{background:#fff;border:1px solid #e0e0e0;padding:1.25rem;margin-top:1rem}
label{display:block;font-size:.8rem;color:#525252;margin:1rem 0 .35rem}
input{box-sizing:border-box;width:100%;padding:.75rem;border:0;border-bottom:1px solid #8d8d8d;background:#f4f4f4;font-size:1rem}
button{margin-top:1.5rem;padding:.75rem 1rem;border:0;background:#0f62fe;color:#fff;font-size:1rem;cursor:pointer}
button:active{background:#002d9c}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
</style>
</head>
<body>
<main>
<h1>Set up %DEVICE_ID%</h1>
<p>Enter the Wi-Fi network for this node and the MQTT credentials issued by the console. The six-digit code is shown on the node OLED.</p>
<form method="post" action="/api/config" autocomplete="off">
<label for="code">Setup code</label>
<input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required>
<label for="ssid">Wi-Fi name</label>
<input id="ssid" name="ssid" maxlength="32" required>
<label for="password">Wi-Fi password</label>
<input id="password" name="password" type="password" maxlength="64">
<label for="mqttHost">MQTT host</label>
<input id="mqttHost" name="mqttHost" maxlength="64" required>
<label for="mqttPort">MQTT port</label>
<input id="mqttPort" name="mqttPort" type="number" min="1" max="65535" value="1883" required>
<label for="mqttPassword">MQTT password</label>
<input id="mqttPassword" name="mqttPassword" type="password" maxlength="128" required>
<button type="submit">Save network settings</button>
</form>
</main>
</body>
</html>)HTML";

class ProvisionServerCallbacks : public NimBLEServerCallbacks
{
  void onConnect(NimBLEServer *server, NimBLEConnInfo &connInfo) override
  {
    provisionStatus = "Bluetooth connected";
  }

  void onDisconnect(NimBLEServer *server, NimBLEConnInfo &connInfo, int reason) override
  {
    bleLine = "";
    if (provisionMode)
    {
      NimBLEDevice::startAdvertising();
    }
  }
};

class ProvisionWriteCallbacks : public NimBLECharacteristicCallbacks
{
  void onWrite(NimBLECharacteristic *characteristic, NimBLEConnInfo &connInfo) override
  {
    NimBLEAttValue value = characteristic->getValue();
    for (size_t i = 0; i < value.size(); i++)
    {
      char c = static_cast<char>(value.data()[i]);
      if (c == '\n')
      {
        if (bleLine.length() > 0 && provisionQueue != nullptr)
        {
          ProvisionMessage msg;
          size_t len = bleLine.length();
          if (len >= PROVISION_LINE_MAX)
            len = PROVISION_LINE_MAX - 1;
          memcpy(msg.data, bleLine.c_str(), len);
          msg.data[len] = '\0';
          xQueueSend(provisionQueue, &msg, 0);
        }
        bleLine = "";
      }
      else if (bleLine.length() < PROVISION_LINE_MAX - 1)
      {
        bleLine += c;
      }
    }
  }
};

static ProvisionServerCallbacks provisionServerCallbacks;
static ProvisionWriteCallbacks provisionWriteCallbacks;

float calcRS(float vOut)
{
  if (vOut <= 0.01f)
    return -1.0f;
  if (vOut >= V_VCC_MQ2)
    vOut = V_VCC_MQ2 - 0.01f;
  return ((V_VCC_MQ2 - vOut) / vOut) * LR_KOHM;
}

float voltageToPpm(float vOut)
{
  float rS = calcRS(vOut);
  if (rS <= 0.0f)
    return 10000.0f;
  float ratio = rS / r0Calibration;
  float logPpm = (log10f(ratio) - lpgInterceptB) / lpgSlopeM;
  float ppm = powf(10.0f, logPpm);
  if (ppm < 0.0f)
    return 0.0f;
  if (ppm > 10000.0f)
    return 10000.0f;
  return ppm;
}

void updateGas(unsigned long now)
{
  if (now - lastGasSampleAt < MQ2_SAMPLE_INTERVAL_MS)
    return;
  lastGasSampleAt = now;

  float voltage = (analogReadMilliVolts(MQ2_PIN) / 1000.0f) * DIV_FACTOR;
  float ppm = voltageToPpm(voltage);

  if (gasBufferFull)
  {
    gasSum -= gasBuffer[gasIndex];
  }
  gasBuffer[gasIndex] = ppm;
  gasSum += ppm;
  gasIndex++;
  if (gasIndex >= MQ2_OVERSAMPLE)
  {
    gasIndex = 0;
    gasBufferFull = true;
  }
  int count = gasBufferFull ? MQ2_OVERSAMPLE : gasIndex;
  if (count > 0)
    gasValue = (float)(gasSum / count);
}

float updateDistanceFilter(float raw)
{
  if (raw <= 0.0f)
  {
    distTimeouts++;
    if (distTimeouts >= DIST_MAX_TIMEOUTS)
    {
      distCount = 0;
      distIndex = 0;
      distSum = 0.0f;
    }
    return distCount > 0 ? distSum / distCount : 0.0f;
  }

  distTimeouts = 0;

  if (distCount == DIST_FILTER_SIZE)
  {
    distSum -= distBuffer[distIndex];
  }
  else
  {
    distCount++;
  }

  distBuffer[distIndex] = raw;
  distSum += raw;
  distIndex = (distIndex + 1) % DIST_FILTER_SIZE;

  return distSum / distCount;
}

float getDistance()
{
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 30000UL);
  if (duration == 0)
    return 0.0f;
  return duration * 0.0343f / 2.0f;
}

void updateButton(unsigned long now)
{
  bool raw = digitalRead(BUTTON_PIN);
  if (raw != lastRawButton)
  {
    lastRawButton = raw;
    lastButtonChangeAt = now;
  }
  if (now - lastButtonChangeAt < BUTTON_DEBOUNCE_MS)
    return;
  if (raw == stableButton)
    return;

  stableButton = raw;
  if (stableButton == LOW && gasHazard && personPresent)
  {
    silenced = true;
    silencedAt = now;
  }
}

void updateGasState(unsigned long now)
{
  if (!warmupDone)
  {
    gasHazard = false;
    overCount = 0;
    clearCount = 0;
    return;
  }
  if (now - lastStateEvalAt < GAS_EVAL_INTERVAL_MS)
    return;
  lastStateEvalAt = now;

  if (!gasHazard)
  {
    if (gasValue >= alarmPpm)
    {
      overCount++;
      if (overCount >= alertConfirmations)
      {
        gasHazard = true;
        overCount = 0;
        clearCount = 0;
        silenced = false;
      }
    }
    else
    {
      overCount = 0;
    }
  }
  else
  {
    if (gasValue < clearPpm)
    {
      clearCount++;
      if (clearCount >= alertConfirmations)
      {
        gasHazard = false;
        clearCount = 0;
        overCount = 0;
        silenced = false;
      }
    }
    else
    {
      clearCount = 0;
    }
  }
}

void updateSilence(unsigned long now)
{
  if (!gasHazard)
  {
    silenced = false;
    return;
  }
  if (silenced && !personPresent)
    silenced = false;
  if (silenced && now - silencedAt >= SILENCE_TIMEOUT_MS)
    silenced = false;
}

void updateBuzzer()
{
  uint16_t frequency = 0;
  if (warmupDone && gasHazard && !silenced)
  {
    frequency = personPresent ? 2000 : 1000;
  }

  if (ACTIVE_BUZZER)
  {
    digitalWrite(BUZZER_PIN, frequency != 0 ? HIGH : LOW);
    return;
  }

  if (frequency == currentTone)
    return;
  currentTone = frequency;
  if (frequency == 0)
  {
    noTone(BUZZER_PIN);
  }
  else
  {
    tone(BUZZER_PIN, frequency);
  }
}

String clipText(const String &value, size_t maxChars)
{
  if (value.length() <= maxChars)
    return value;
  return value.substring(0, maxChars);
}

void display()
{
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);

  if (provisionMode)
  {
    oled.setCursor(0, 0);
    oled.println("SETUP MODE");
    oled.setCursor(0, 12);
    oled.println(clipText(setupApName, 21));
    oled.setCursor(0, 24);
    oled.println("192.168.4.1");
    oled.setCursor(0, 36);
    oled.print("Code: ");
    oled.println(setupCode);
    oled.setCursor(0, 48);
    oled.println(clipText(provisionStatus, 21));
    oled.display();
    return;
  }

  const char *wifiIndicator = wifiStatus == 0 ? "-" : "*";
  const char *mqttIndicator = mqttStatus == 0 ? "-" : (mqttStatus == 1 ? "*" : "~");

  oled.setCursor(42, 0);
  oled.println("GAS LEAK");

  oled.setCursor(0, 14);
  oled.printf("Net    : %s %s", wifiIndicator, mqttIndicator);
  oled.setCursor(0, 24);
  oled.printf("Gas    : %.1f ppm", gasValue);
  oled.setCursor(0, 34);
  oled.printf("Jarak  : %.1f cm", distance);

  const char *alarmText = !warmupDone ? "WARMUP" : (gasHazard ? (silenced ? "SILENT" : "ON") : "OFF");
  oled.setCursor(0, 44);
  oled.printf("Alarm  : %s", alarmText);
  oled.setCursor(0, 54);
  oled.printf("Button : %s", stableButton == LOW ? "DITEKAN" : "-");

  oled.display();
}

String isoNow()
{
  struct tm t;
  if (!getLocalTime(&t, 10))
    return "";
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &t);
  return String(buf);
}

bool hasConfig()
{
  return config.wifiSsid.length() > 0 && config.mqttHost.length() > 0 && config.mqttPassword.length() > 0 && config.mqttPort > 0;
}

bool validConfig(const DeviceConfig &candidate)
{
  return candidate.wifiSsid.length() > 0 && candidate.wifiSsid.length() <= 32 &&
         candidate.wifiPassword.length() <= 64 &&
         candidate.mqttHost.length() > 0 && candidate.mqttHost.length() <= 64 &&
         candidate.mqttPassword.length() > 0 && candidate.mqttPassword.length() <= 128 &&
         candidate.mqttPort > 0;
}

void loadConfig()
{
  Preferences prefs;
  if (!prefs.begin("agc", true))
    return;
  config.wifiSsid = prefs.getString("wifiSsid", "");
  config.wifiPassword = prefs.getString("wifiPassword", "");
  config.mqttHost = prefs.getString("mqttHost", "");
  config.mqttPort = prefs.getUShort("mqttPort", MQTT_DEFAULT_PORT);
  config.mqttPassword = prefs.getString("mqttPassword", "");
  alarmPpm = prefs.getFloat("alarmPpm", DEFAULT_ALARM_PPM);
  clearPpm = prefs.getFloat("clearPpm", DEFAULT_CLEAR_PPM);
  alertConfirmations = prefs.getInt("confirmations", DEFAULT_ALERT_CONFIRMATIONS);
  r0Calibration = prefs.getFloat("r0Calibration", DEFAULT_R0_CALIBRATION);
  lpgSlopeM = prefs.getFloat("lpgSlopeM", DEFAULT_LPG_SLOPE_M);
  lpgInterceptB = prefs.getFloat("lpgInterceptB", DEFAULT_LPG_INTERCEPT_B);
  prefs.end();
}

void saveConfig(const DeviceConfig &candidate)
{
  Preferences prefs;
  if (!prefs.begin("agc", false))
    return;
  prefs.putString("wifiSsid", candidate.wifiSsid);
  prefs.putString("wifiPassword", candidate.wifiPassword);
  prefs.putString("mqttHost", candidate.mqttHost);
  prefs.putUShort("mqttPort", candidate.mqttPort);
  prefs.putString("mqttPassword", candidate.mqttPassword);
  prefs.end();
}

void saveNodeConfig()
{
  Preferences prefs;
  if (!prefs.begin("agc", false))
    return;
  prefs.putFloat("alarmPpm", alarmPpm);
  prefs.putFloat("clearPpm", clearPpm);
  prefs.putInt("confirmations", alertConfirmations);
  prefs.putFloat("r0Calibration", r0Calibration);
  prefs.putFloat("lpgSlopeM", lpgSlopeM);
  prefs.putFloat("lpgInterceptB", lpgInterceptB);
  prefs.end();
}

void notifyProvisionLine(const String &line)
{
  if (!provisionMode || bleStatusCharacteristic == nullptr)
    return;
  String framed = line + "\n";
  for (size_t offset = 0; offset < framed.length(); offset += BLE_CHUNK_SIZE)
  {
    size_t len = framed.length() - offset;
    if (len > BLE_CHUNK_SIZE)
      len = BLE_CHUNK_SIZE;
    bleStatusCharacteristic->notify(
        reinterpret_cast<const uint8_t *>(framed.c_str() + offset), len);
    delay(10);
  }
}

void sendProvisionStatus(const char *state)
{
  notifyProvisionLine(String("{\"state\":\"") + state + "\"}");
}

void sendProvisionError(const char *message)
{
  provisionStatus = String("Error: ") + message;
  display();
  notifyProvisionLine(String("{\"state\":\"error\",\"message\":\"") + message + "\"}");
}

void startBleProvisioning()
{
  provisionQueue = xQueueCreate(3, sizeof(ProvisionMessage));
  NimBLEDevice::init(DEVICE_ID);
  bleServer = NimBLEDevice::createServer();
  bleServer->setCallbacks(&provisionServerCallbacks, false);

  NimBLEService *service = bleServer->createService(PROVISION_SERVICE_UUID);
  bleWriteCharacteristic = service->createCharacteristic(
      PROVISION_WRITE_UUID, NIMBLE_PROPERTY::WRITE);
  bleWriteCharacteristic->setCallbacks(&provisionWriteCallbacks);
  bleStatusCharacteristic = service->createCharacteristic(
      PROVISION_STATUS_UUID, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);

  NimBLEAdvertising *advertising = NimBLEDevice::getAdvertising();
  advertising->setName(DEVICE_ID);
  advertising->addServiceUUID(PROVISION_SERVICE_UUID);
  advertising->enableScanResponse(true);
  advertising->start();
}

String portalPage(const String &title, const String &message)
{
  String html = FPSTR(PORTAL_HTML);
  html.replace("%DEVICE_ID%", DEVICE_ID);
  if (title.length() > 0)
  {
    html = String("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>") +
           title + "</title><style>body{margin:0;background:#f4f4f4;color:#161616;font-family:system-ui,sans-serif}main{max-width:34rem;margin:0 auto;padding:1.5rem}h1{font-weight:500}p{line-height:1.5;color:#525252}a{color:#0f62fe}</style></head><body><main><h1>" +
           title + "</h1><p>" + message + "</p><p><a href=\"/\">Back to setup</a></p></main></body></html>";
  }
  return html;
}

void handlePortalRoot()
{
  setupServer.send(200, "text/html", portalPage("", ""));
}

void handlePortalNotFound()
{
  setupServer.sendHeader("Location", String("http://") + WiFi.softAPIP().toString() + "/", true);
  setupServer.send(302, "text/plain", "");
}

void handlePortalConfig()
{
  if (!setupServer.hasArg("code") || !setupServer.hasArg("ssid") ||
      !setupServer.hasArg("mqttHost") || !setupServer.hasArg("mqttPassword"))
  {
    setupServer.send(400, "text/html", portalPage("Missing fields", "Fill in every required field and try again."));
    return;
  }
  if (setupServer.arg("code") != setupCode)
  {
    setupServer.send(403, "text/html", portalPage("Wrong setup code", "Use the six-digit code shown on the node OLED."));
    return;
  }

  DeviceConfig candidate;
  candidate.wifiSsid = setupServer.arg("ssid");
  candidate.wifiPassword = setupServer.arg("password");
  candidate.mqttHost = setupServer.arg("mqttHost");
  int port = setupServer.hasArg("mqttPort") ? setupServer.arg("mqttPort").toInt() : MQTT_DEFAULT_PORT;
  if (port <= 0 || port > 65535)
    port = MQTT_DEFAULT_PORT;
  candidate.mqttPort = static_cast<uint16_t>(port);
  candidate.mqttPassword = setupServer.arg("mqttPassword");

  if (!validConfig(candidate))
  {
    setupServer.send(400, "text/html", portalPage("Invalid settings", "Check the Wi-Fi name, MQTT host, and MQTT password."));
    return;
  }

  applyProvisioningConfig(candidate);

  if (provisionConfigured)
  {
    setupServer.send(200, "text/html", portalPage("Connected", "The node is connected to Wi-Fi and MQTT. You can return to your normal network."));
  }
  else
  {
    setupServer.send(200, "text/html", portalPage("Connection failed", "Check the Wi-Fi password and MQTT settings, then try again. The exact error is shown on the node OLED."));
  }
}

void startSoftAp()
{
  setupApName = String(DEVICE_ID) + "-Setup";
  IPAddress apIp(192, 168, 4, 1);
  IPAddress netMask(255, 255, 255, 0);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAPConfig(apIp, apIp, netMask);
  WiFi.softAP(setupApName.c_str());
  dnsServer.start(53, "*", apIp);
  setupServer.on("/", HTTP_GET, handlePortalRoot);
  setupServer.on("/api/config", HTTP_POST, handlePortalConfig);
  setupServer.onNotFound(handlePortalNotFound);
  setupServer.begin();
}

void startProvisioning()
{
  provisionMode = true;
  provisionConfigured = false;
  wifiStatus = 0;
  mqttStatus = 0;
  setupCode = String(100000 + (esp_random() % 900000));
  provisionStatus = "Waiting for setup";
  startSoftAp();
  startBleProvisioning();
  display();
  Serial.printf("[Setup] AP=%s code=%s\n", setupApName.c_str(), setupCode.c_str());
}

void stopProvisioning()
{
  provisionMode = false;
  if (provisionQueue != nullptr)
  {
    vQueueDelete(provisionQueue);
    provisionQueue = nullptr;
  }
  NimBLEDevice::deinit(true);
  bleServer = nullptr;
  bleWriteCharacteristic = nullptr;
  bleStatusCharacteristic = nullptr;
  dnsServer.stop();
  setupServer.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  wifiStatus = WiFi.status() == WL_CONNECTED ? 1 : 0;
  display();
  startNetworkTask();
}

bool applyProvisioningConfig(const DeviceConfig &candidate)
{
  provisionStatus = "Connecting Wi-Fi";
  display();
  sendProvisionStatus("connecting_wifi");

  WiFi.mode(WIFI_AP_STA);
  WiFi.disconnect();
  WiFi.begin(candidate.wifiSsid.c_str(), candidate.wifiPassword.c_str());
  unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < WIFI_PROVISION_TIMEOUT_MS)
  {
    delay(100);
  }
  if (WiFi.status() != WL_CONNECTED)
  {
    Serial.println("[WiFi] provisioning connection failed");
    sendProvisionError("wifi_failed");
    return false;
  }

  wifiStatus = 1;
  configTime(0, 0, NTP_SERVER);
  provisionStatus = "Connecting MQTT";
  display();
  sendProvisionStatus("connecting_mqtt");

  mqttClient.disconnect();
  mqttClient.setServer(candidate.mqttHost.c_str(), candidate.mqttPort);
  if (!mqttClient.connect(clientId.c_str(), DEVICE_ID, candidate.mqttPassword.c_str(),
                          MQTT_STATUS_TOPIC, 1, true, "offline"))
  {
    Serial.printf("[MQTT] provisioning connection failed rc=%d\n", mqttClient.state());
    sendProvisionError("mqtt_failed");
    return false;
  }

  if (!mqttClient.subscribe(MQTT_CONFIG_TOPIC, 1))
  {
    Serial.println("[MQTT] config subscribe failed");
  }
  mqttClient.publish(MQTT_STATUS_TOPIC, "online", true);
  mqttStatus = 1;
  saveConfig(candidate);
  config = candidate;
  provisionConfigured = true;
  provisionFinishedAt = millis() + PROVISION_FINISH_DELAY_MS;
  provisionStatus = "Connected";
  display();
  sendProvisionStatus("online");
  return true;
}

void handleProvisionMessage(const char *line)
{
  JsonDocument doc;
  if (deserializeJson(doc, line))
  {
    sendProvisionError("invalid_config");
    return;
  }
  if (String(doc["type"] | "") != "configure")
  {
    sendProvisionError("invalid_config");
    return;
  }
  if (String(doc["code"] | "") != setupCode)
  {
    sendProvisionError("invalid_code");
    return;
  }
  String requestedDevice = String(doc["deviceId"] | "");
  if (requestedDevice.length() > 0 && requestedDevice != DEVICE_ID)
  {
    sendProvisionError("wrong_device");
    return;
  }

  DeviceConfig candidate;
  candidate.wifiSsid = String(doc["ssid"] | "");
  candidate.wifiPassword = String(doc["password"] | "");
  candidate.mqttHost = String(doc["mqttHost"] | "");
  int port = doc["mqttPort"] | MQTT_DEFAULT_PORT;
  if (port <= 0 || port > 65535)
  {
    sendProvisionError("invalid_config");
    return;
  }
  candidate.mqttPort = static_cast<uint16_t>(port);
  candidate.mqttPassword = String(doc["mqttPassword"] | "");

  if (!validConfig(candidate))
  {
    sendProvisionError("invalid_config");
    return;
  }
  applyProvisioningConfig(candidate);
}

void mqttCallback(char *topic, byte *payload, unsigned int length)
{
  if (strcmp(topic, MQTT_CONFIG_TOPIC) != 0)
    return;
  String message;
  for (unsigned int i = 0; i < length; i++)
  {
    message += static_cast<char>(payload[i]);
  }
  JsonDocument doc;
  if (deserializeJson(doc, message))
    return;
  float nextAlarm = doc["alarmPpm"] | -1.0f;
  float nextClear = doc["clearPpm"] | -1.0f;
  int nextConfirmations = doc["confirmations"] | 0;
  float nextR0 = doc["r0"] | r0Calibration;
  float nextSlope = doc["slope"] | lpgSlopeM;
  float nextIntercept = doc["intercept"] | lpgInterceptB;
  if (nextAlarm <= 0.0f || nextClear < 0.0f || nextClear >= nextAlarm ||
      nextConfirmations < 1 || nextConfirmations > 100 ||
      !isfinite(nextR0) || nextR0 <= 0.0f ||
      !isfinite(nextSlope) || nextSlope >= 0.0f ||
      !isfinite(nextIntercept))
  {
    return;
  }
  alarmPpm = nextAlarm;
  clearPpm = nextClear;
  alertConfirmations = nextConfirmations;
  r0Calibration = nextR0;
  lpgSlopeM = nextSlope;
  lpgInterceptB = nextIntercept;
  saveNodeConfig();
  Serial.printf("[MQTT] node config alarm=%.1f clear=%.1f confirmations=%d r0=%.3f slope=%.3f intercept=%.3f\n",
                alarmPpm, clearPpm, alertConfirmations, r0Calibration, lpgSlopeM, lpgInterceptB);
}

void maintainWifi(unsigned long now)
{
  if (!hasConfig())
  {
    wifiStatus = 0;
    return;
  }
  if (WiFi.status() == WL_CONNECTED)
  {
    wifiStatus = 1;
    lastWifiAttempt = 0;
    return;
  }
  wifiStatus = 0;
  if (lastWifiAttempt != 0 && now - lastWifiAttempt < WIFI_RETRY_MS)
    return;
  lastWifiAttempt = now;
  Serial.println("[Wi-Fi] reconnecting...");
  WiFi.disconnect();
  WiFi.begin(config.wifiSsid.c_str(), config.wifiPassword.c_str());
}

void maintainMqtt(unsigned long now, bool force)
{
  if (!hasConfig())
  {
    mqttStatus = 0;
    return;
  }
  if (WiFi.status() != WL_CONNECTED)
  {
    wifiStatus = 0;
    if (mqttClient.connected())
      mqttClient.disconnect();
    mqttStatus = 0;
    return;
  }

  if (mqttClient.connected())
  {
    mqttClient.loop();
    if (mqttStatus == 0)
      mqttStatus = 1;
    lastMqttAttempt = 0;
    return;
  }

  mqttStatus = 0;
  if (!force && lastMqttAttempt != 0 && now - lastMqttAttempt < MQTT_RETRY_MS)
    return;
  lastMqttAttempt = now;

  mqttClient.setServer(config.mqttHost.c_str(), config.mqttPort);
  Serial.printf("[MQTT] connecting to %s as %s...\n", config.mqttHost.c_str(), DEVICE_ID);
  if (mqttClient.connect(clientId.c_str(), DEVICE_ID, config.mqttPassword.c_str(),
                         MQTT_STATUS_TOPIC, 1, true, "offline"))
  {
    Serial.println("[MQTT] connected");
    mqttStatus = 1;
    if (!mqttClient.subscribe(MQTT_CONFIG_TOPIC, 1))
    {
      Serial.println("[MQTT] config subscribe failed");
    }
    mqttClient.publish(MQTT_STATUS_TOPIC, "online", true);
  }
  else
  {
    Serial.printf("[MQTT Error] rc=%d, retry in %lus\n", mqttClient.state(), MQTT_RETRY_MS / 1000);
  }
}

void publishTelemetry()
{
  if (!mqttClient.connected())
  {
    mqttStatus = 0;
    return;
  }

  String payload = "{\"deviceId\":\"" DEVICE_ID "\",\"ppm\":";
  payload += String(gasValue, 1);
  String ts = isoNow();
  if (ts.length() > 0)
  {
    payload += ",\"sentAt\":\"" + ts + "\"";
  }
  payload += "}";

  if (mqttClient.publish(MQTT_TELEMETRY_TOPIC, payload.c_str()))
  {
    mqttStatus = 2;
  }
  else
  {
    Serial.println("[MQTT Error] publish failed");
  }
}

void networkTask(void *parameter)
{
  (void)parameter;
  for (;;)
  {
    unsigned long now = millis();
    maintainWifi(now);
    maintainMqtt(now, false);
    if (mqttClient.connected() && warmupDone && now - lastTelemetryAt >= TELEMETRY_INTERVAL_MS)
    {
      lastTelemetryAt = now;
      publishTelemetry();
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

void startNetworkTask()
{
  if (networkTaskStarted)
    return;
  if (xTaskCreate(networkTask, "agc-net", 8192, nullptr, 1, nullptr) == pdPASS)
  {
    networkTaskStarted = true;
    return;
  }
  Serial.println("[Task] network task failed to start");
}

void setup()
{
  Serial.begin(115200);

  Wire.begin(SDA_PIN, SCL_PIN);
  if (!oled.begin(SSD1306_SWITCHCAPVCC, SSD1306_ADDR))
  {
    Serial.println(F("Gagal start SSD1306 OLED"));
    while (1)
    {
    }
  }

  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(ECHO_PIN, INPUT);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(MQ2_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  noTone(BUZZER_PIN);

  analogReadResolution(12);
  analogSetPinAttenuation(MQ2_PIN, ADC_11db);

  stableButton = digitalRead(BUTTON_PIN);
  lastRawButton = stableButton;
  bool forceSetup = stableButton == LOW;

  loadConfig();
  clientId = String("agc-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  mqttClient.setBufferSize(256);
  mqttClient.setKeepAlive(15);
  mqttClient.setSocketTimeout(MQTT_SOCKET_TIMEOUT_SECONDS);
  mqttClient.setCallback(mqttCallback);

  if (forceSetup || !hasConfig())
  {
    startProvisioning();
    return;
  }

  WiFi.mode(WIFI_STA);
  configTime(0, 0, NTP_SERVER);
  display();
  startNetworkTask();
}

void loop()
{
  unsigned long now = millis();

  if (provisionMode)
  {
    dnsServer.processNextRequest();
    setupServer.handleClient();
    if (provisionQueue != nullptr)
    {
      ProvisionMessage message;
      while (xQueueReceive(provisionQueue, &message, 0) == pdTRUE)
      {
        handleProvisionMessage(message.data);
      }
    }
    if (provisionConfigured && millis() >= provisionFinishedAt)
    {
      stopProvisioning();
    }
    if (now - lastDisplayAt >= DISPLAY_INTERVAL_MS)
    {
      lastDisplayAt = now;
      display();
    }
    return;
  }

  if (now - lastDistanceAt >= DIST_SAMPLE_INTERVAL_MS)
  {
    lastDistanceAt = now;
    distance = updateDistanceFilter(getDistance());
    personPresent = distance > 0.0f && distance <= MAX_PERSON_DISTANCE_CM;
  }

  updateButton(now);
  updateGas(now);

  if (!warmupDone && now >= WARMUP_MS)
  {
    warmupDone = true;
    lastStateEvalAt = now;
  }

  updateGasState(now);
  updateSilence(now);
  updateBuzzer();

  if (now - lastDisplayAt >= DISPLAY_INTERVAL_MS)
  {
    lastDisplayAt = now;
    display();
  }
}
