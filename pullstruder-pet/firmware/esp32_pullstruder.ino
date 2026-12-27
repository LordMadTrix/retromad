/*
 * Firmware ESP32 - Pullstruder PET (Anet A8 + ESP32)
 * Contrôle PID de la cartouche chauffante (GPIO 25) via MOSFET IRLZ44N
 * Lecture thermistance NTC 100k (GPIO 34) en pont diviseur (R = 4.7 kOhm vers 3.3V)
 * Commande moteur NEMA 17 (Driver A4988 / TMC2208) : STEP=GPIO18, DIR=GPIO19
 */

#include <Arduino.h>
#include <math.h>

// --- Broches ---
const int PIN_HEATER_PWM  = 25; // MOSFET IRLZ44N
const int PIN_THERMISTOR  = 34; // Entrée ADC (NTC 100k)
const int PIN_STEP        = 18; // Driver STEP
const int PIN_DIR         = 19; // Driver DIR

// --- Paramètres Thermistance NTC 100k (3950K) ---
const float SERIES_RESISTOR   = 4700.0;   // Résistance de pont diviseur (4.7 kOhm)
const float NOMINAL_RES       = 100000.0; // 100 kOhm à 25°C
const float NOMINAL_TEMP_C    = 25.0;
const float BETA_COEFFICIENT  = 3950.0;
const float ADC_MAX           = 4095.0;

// --- Paramètres PID ---
float targetTempC = 215.0; // Température par défaut : 215°C (PET transparent)
float Kp = 18.0, Ki = 0.8, Kd = 45.0;
float integral = 0.0, prevError = 0.0;
unsigned long lastPidMs = 0;

// --- Paramètres Moteur (2 à 5 mm/s) ---
bool motorEnabled = false;
unsigned long stepIntervalUs = 3500; // À ajuster selon réducteur (1:10 à 1:15) et diamètre bobine
unsigned long lastStepUs = 0;
bool stepState = false;

// --- PWM ESP32 ---
const int PWM_CHANNEL = 0;
const int PWM_FREQ    = 1000;
const int PWM_RES     = 8; // 0 - 255

float readTemperatureC() {
  long sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogRead(PIN_THERMISTOR);
  }
  float adc = sum / 16.0;
  if (adc <= 10.0 || adc >= ADC_MAX - 10.0) return -999.0; // Erreur sonde

  // Pont diviseur : 3.3V -> R_series -> ADC -> NTC -> GND
  float resistance = SERIES_RESISTOR * (adc / (ADC_MAX - adc));
  float steinhart = resistance / NOMINAL_RES;
  steinhart = log(steinhart);
  steinhart /= BETA_COEFFICIENT;
  steinhart += 1.0 / (NOMINAL_TEMP_C + 273.15);
  steinhart = 1.0 / steinhart;
  return steinhart - 273.15;
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_STEP, OUTPUT);
  pinMode(PIN_DIR, OUTPUT);
  digitalWrite(PIN_DIR, HIGH);

  ledcSetup(PWM_CHANNEL, PWM_FREQ, PWM_RES);
  ledcAttachPin(PIN_HEATER_PWM, PWM_CHANNEL);
  ledcWrite(PWM_CHANNEL, 0);

  Serial.println("=== Pullstruder PET ESP32 ===");
  Serial.println("Commandes Serie: T<temp> (ex: T220), M1 (marche moteur), M0 (arret), S<us> (intervalle pas)");
}

void handleSerial() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd.startsWith("T") || cmd.startsWith("t")) {
    float t = cmd.substring(1).toFloat();
    if (t >= 0 && t <= 270) {
      targetTempC = t;
      Serial.printf("Cible temperature: %.1f C\n", targetTempC);
    }
  } else if (cmd == "M1") {
    motorEnabled = true;
    Serial.println("Moteur: MARCHE");
  } else if (cmd == "M0") {
    motorEnabled = false;
    Serial.println("Moteur: ARRET");
  } else if (cmd.startsWith("S") || cmd.startsWith("s")) {
    long us = cmd.substring(1).toInt();
    if (us >= 500 && us <= 50000) {
      stepIntervalUs = (unsigned long)us;
      Serial.printf("Intervalle pas: %lu us\n", stepIntervalUs);
    }
  }
}

void loop() {
  handleSerial();

  unsigned long nowMs = millis();
  if (nowMs - lastPidMs >= 250) {
    float dt = (nowMs - lastPidMs) / 1000.0;
    lastPidMs = nowMs;

    float currentTemp = readTemperatureC();
    if (currentTemp < 0 || currentTemp > 280.0) {
      // Sécurité thermique : coupure chauffe si sonde débranchée ou surchauffe
      ledcWrite(PWM_CHANNEL, 0);
      Serial.println("ALERTE SECURITE: Sonde hors plage ou surchauffe!");
    } else if (targetTempC <= 0) {
      ledcWrite(PWM_CHANNEL, 0);
    } else {
      float error = targetTempC - currentTemp;
      integral = constrain(integral + error * dt, -50.0, 50.0);
      float derivative = (error - prevError) / dt;
      prevError = error;

      int output = constrain((int)(Kp * error + Ki * integral + Kd * derivative), 0, 255);
      ledcWrite(PWM_CHANNEL, output);

      static int logCount = 0;
      if (++logCount >= 4) { // Log toutes les secondes
        logCount = 0;
        Serial.printf("Temp: %.1f / %.1f C | PWM: %d | Moteur: %s\n",
                      currentTemp, targetTempC, output, motorEnabled ? "ON" : "OFF");
      }
    }
  }

  if (motorEnabled) {
    unsigned long nowUs = micros();
    if (nowUs - lastStepUs >= stepIntervalUs) {
      lastStepUs = nowUs;
      stepState = !stepState;
      digitalWrite(PIN_STEP, stepState);
    }
  }
}
