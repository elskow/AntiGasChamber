#include <Wire.h>
#include <WiFi.h>
#include <time.h>
#include <PubSubClient.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define DEVICE_ID "AGC-001"
#define MQTT_PASS "b9cbd2a05cb603d849d9067c0b44423e"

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
const float LPG_SLOPE_M = -0.473f;
const float LPG_INTERCEPT_B = 1.413f;
const float R0_CALIBRATION = 0.98f;

const float ALARM_PPM = 800.0f;
const float CLEAR_PPM = 100.0f;
const int ALARM_CONFIRMATIONS = 3;
const int CLEAR_CONFIRMATIONS = 3;
const float MAX_PERSON_DISTANCE_CM = 100.0f;

const unsigned long WARMUP_MS = 60000UL;
const unsigned long BUTTON_DEBOUNCE_MS = 250UL;
const unsigned long SILENCE_TIMEOUT_MS = 120000UL;
const unsigned long MQTT_RETRY_MS = 5000UL;
const unsigned long WIFI_RETRY_MS = 10000UL;

const char* WIFI_SSID = "RPL 2G";
const char* WIFI_PASSWORD = "adminlabrpl";

const char* MQTT_BROKER = "10.0.20.144";
const int MQTT_PORT = 1883;
const char* MQTT_USER = DEVICE_ID;
const char* MQTT_TOPIC = "agc/v1/nodes/" DEVICE_ID "/telemetry";
const char* STATUS_TOPIC = "agc/v1/nodes/" DEVICE_ID "/status";
const char* NTP_SERVER = "pool.ntp.org";

int wifiStatus = 0;
int mqttStatus = 0;

float gasBuffer[MQ2_OVERSAMPLE];
int gasIndex = 0;
bool gasBufferFull = false;
double gasSum = 0.0;
float gasValue = 0.0f;
unsigned long lastGasSampleAt = 0;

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
bool warmupDone = false;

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

float calcRS(float vOut) {
  if (vOut <= 0.01f) return -1.0f;
  if (vOut >= V_VCC_MQ2) vOut = V_VCC_MQ2 - 0.01f;
  return ((V_VCC_MQ2 - vOut) / vOut) * LR_KOHM;
}

float voltageToPpm(float vOut) {
  float rS = calcRS(vOut);
  if (rS <= 0.0f) return 10000.0f;
  float ratio = rS / R0_CALIBRATION;
  float logPpm = (log10f(ratio) - LPG_INTERCEPT_B) / LPG_SLOPE_M;
  float ppm = powf(10.0f, logPpm);
  if (ppm < 0.0f) return 0.0f;
  if (ppm > 10000.0f) return 10000.0f;
  return ppm;
}

void updateGas(unsigned long now) {
  if (now - lastGasSampleAt < MQ2_SAMPLE_INTERVAL_MS) return;
  lastGasSampleAt = now;

  float voltage = (analogReadMilliVolts(MQ2_PIN) / 1000.0f) * DIV_FACTOR;
  float ppm = voltageToPpm(voltage);

  if (gasBufferFull) {
    gasSum -= gasBuffer[gasIndex];
  }
  gasBuffer[gasIndex] = ppm;
  gasSum += ppm;
  gasIndex++;
  if (gasIndex >= MQ2_OVERSAMPLE) {
    gasIndex = 0;
    gasBufferFull = true;
  }
  int count = gasBufferFull ? MQ2_OVERSAMPLE : gasIndex;
  if (count > 0) gasValue = (float)(gasSum / count);
}

float updateDistanceFilter(float raw) {
  if (raw <= 0.0f) {
    distTimeouts++;
    if (distTimeouts >= DIST_MAX_TIMEOUTS) {
      distCount = 0;
      distIndex = 0;
      distSum = 0.0f;
    }
    return distCount > 0 ? distSum / distCount : 0.0f;
  }

  distTimeouts = 0;

  if (distCount == DIST_FILTER_SIZE) {
    distSum -= distBuffer[distIndex];
  } else {
    distCount++;
  }

  distBuffer[distIndex] = raw;
  distSum += raw;
  distIndex = (distIndex + 1) % DIST_FILTER_SIZE;

  return distSum / distCount;
}

float getDistance() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 30000UL);
  if (duration == 0) return 0.0f;
  return duration * 0.0343f / 2.0f;
}

void updateButton(unsigned long now) {
  bool raw = digitalRead(BUTTON_PIN);
  if (raw != lastRawButton) {
    lastRawButton = raw;
    lastButtonChangeAt = now;
  }
  if (now - lastButtonChangeAt < BUTTON_DEBOUNCE_MS) return;
  if (raw == stableButton) return;

  stableButton = raw;
  if (stableButton == LOW && gasHazard && personPresent) {
    silenced = true;
    silencedAt = now;
  }
}

void updateGasState(unsigned long now) {
  if (!warmupDone) {
    gasHazard = false;
    overCount = 0;
    clearCount = 0;
    return;
  }
  if (now - lastStateEvalAt < GAS_EVAL_INTERVAL_MS) return;
  lastStateEvalAt = now;

  if (!gasHazard) {
    if (gasValue >= ALARM_PPM) {
      overCount++;
      if (overCount >= ALARM_CONFIRMATIONS) {
        gasHazard = true;
        overCount = 0;
        clearCount = 0;
        silenced = false;
      }
    } else {
      overCount = 0;
    }
  } else {
    if (gasValue <= CLEAR_PPM) {
      clearCount++;
      if (clearCount >= CLEAR_CONFIRMATIONS) {
        gasHazard = false;
        clearCount = 0;
        overCount = 0;
        silenced = false;
      }
    } else {
      clearCount = 0;
    }
  }
}

void updateSilence(unsigned long now) {
  if (!gasHazard) {
    silenced = false;
    return;
  }
  if (silenced && !personPresent) silenced = false;
  if (silenced && now - silencedAt >= SILENCE_TIMEOUT_MS) silenced = false;
}

void updateBuzzer() {
  uint16_t frequency = 0;
  if (warmupDone && gasHazard && !silenced) {
    frequency = personPresent ? 2000 : 1000;
  }

  if (ACTIVE_BUZZER) {
    digitalWrite(BUZZER_PIN, frequency != 0 ? HIGH : LOW);
    return;
  }

  if (frequency == currentTone) return;
  currentTone = frequency;
  if (frequency == 0) {
    noTone(BUZZER_PIN);
  } else {
    tone(BUZZER_PIN, frequency);
  }
}

void display() {
  const char* wifiIndicator = wifiStatus == 0 ? "-" : "*";
  const char* mqttIndicator = mqttStatus == 0 ? "-" : (mqttStatus == 1 ? "*" : "~");

  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);

  oled.setCursor(42, 0);
  oled.println("GAS LEAK");

  oled.setCursor(0, 14);
  oled.printf("Net    : %s %s", wifiIndicator, mqttIndicator);
  oled.setCursor(0, 24);
  oled.printf("Gas    : %.1f ppm", gasValue);
  oled.setCursor(0, 34);
  oled.printf("Jarak  : %.1f cm", distance);

  const char* alarmText = !warmupDone ? "WARMUP" : (gasHazard ? (silenced ? "SILENT" : "ON") : "OFF");
  oled.setCursor(0, 44);
  oled.printf("Alarm  : %s", alarmText);
  oled.setCursor(0, 54);
  oled.printf("Button : %s", stableButton == LOW ? "DITEKAN" : "-");

  oled.display();
}

String isoNow() {
  struct tm t;
  if (!getLocalTime(&t, 10)) return "";
  char buf[32];
  strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%SZ", &t);
  return String(buf);
}

void maintainWifi(unsigned long now) {
  if (WiFi.status() == WL_CONNECTED) {
    wifiStatus = 1;
    return;
  }
  wifiStatus = 0;
  if (now - lastWifiAttempt < WIFI_RETRY_MS) return;
  lastWifiAttempt = now;
  Serial.println("[Wi-Fi] reconnecting...");
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void maintainMqtt(unsigned long now, bool force) {
  if (WiFi.status() != WL_CONNECTED) {
    wifiStatus = 0;
    if (mqttClient.connected()) mqttClient.disconnect();
    mqttStatus = 0;
    return;
  }

  if (mqttClient.connected()) {
    mqttClient.loop();
    if (mqttStatus == 0) mqttStatus = 1;
    return;
  }

  mqttStatus = 0;
  if (!force && now - lastMqttAttempt < MQTT_RETRY_MS) return;
  lastMqttAttempt = now;

  Serial.printf("[MQTT] connecting to %s as %s...\n", MQTT_BROKER, clientId.c_str());
  if (mqttClient.connect(clientId.c_str(), MQTT_USER, MQTT_PASS, STATUS_TOPIC, 1, true, "offline")) {
    Serial.println("[MQTT] connected");
    mqttStatus = 1;
    mqttClient.publish(STATUS_TOPIC, "online", true);
  } else {
    Serial.printf("[MQTT Error] rc=%d, retry in %lus\n", mqttClient.state(), MQTT_RETRY_MS / 1000);
  }
}

void publishTelemetry() {
  if (!mqttClient.connected()) {
    mqttStatus = 0;
    return;
  }

  String payload = "{\"deviceId\":\"" DEVICE_ID "\",\"ppm\":";
  payload += String(gasValue, 1);
  String ts = isoNow();
  if (ts.length() > 0) {
    payload += ",\"sentAt\":\"" + ts + "\"";
  }
  payload += "}";

  if (mqttClient.publish(MQTT_TOPIC, payload.c_str())) {
    mqttStatus = 2;
  } else {
    Serial.println("[MQTT Error] publish failed");
  }
}

void setup() {
  Serial.begin(115200);

  Wire.begin(SDA_PIN, SCL_PIN);
  if (!oled.begin(SSD1306_SWITCHCAPVCC, SSD1306_ADDR)) {
    Serial.println(F("Gagal start SSD1306 OLED"));
    while (1) {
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

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(250);
    Serial.print(".");
    attempts++;
  }
  wifiStatus = WiFi.status() == WL_CONNECTED ? 1 : 0;
  lastWifiAttempt = millis();
  Serial.println(WiFi.status() == WL_CONNECTED
                     ? "\n[Wi-Fi] connected, IP: " + WiFi.localIP().toString()
                     : "\n[Wi-Fi] offline, local detection stays active");

  configTime(0, 0, NTP_SERVER);

  clientId = String("agc-") + DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  mqttClient.setServer(MQTT_BROKER, MQTT_PORT);
  mqttClient.setBufferSize(256);
  mqttClient.setKeepAlive(15);

  display();
  maintainMqtt(millis(), true);
}

void loop() {
  unsigned long now = millis();

  maintainWifi(now);
  maintainMqtt(now, false);

  if (now - lastDistanceAt >= DIST_SAMPLE_INTERVAL_MS) {
    lastDistanceAt = now;
    distance = updateDistanceFilter(getDistance());
    personPresent = distance > 0.0f && distance <= MAX_PERSON_DISTANCE_CM;
  }

  updateButton(now);
  updateGas(now);

  if (!warmupDone && now >= WARMUP_MS) {
    warmupDone = true;
    lastStateEvalAt = now;
  }

  updateGasState(now);
  updateSilence(now);
  updateBuzzer();

  if (warmupDone && now - lastTelemetryAt >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryAt = now;
    publishTelemetry();
  }

  if (now - lastDisplayAt >= DISPLAY_INTERVAL_MS) {
    lastDisplayAt = now;
    display();
  }
}
