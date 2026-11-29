# Poultrix configuration report (2026-11-29)

> **Superseded in part (later on 2026-11-29):** feed amounts, sessions and temperature ranges now come from the stage standards (`raspberry-pi/standards.py`): PCARRD (Broiler Production Committee, 2006) by default, or the owner's custom set. The 35 / 90 / 135 g "prototype estimates" below are no longer used, and the app now shows the real lighting rule (100 lux / 250 lux for 4 s).

This report covers the system's normal live operation: real sensor readings, the camera AI and scheduled feeding. Every value below was read directly from the code; nothing is estimated. "Wins" means the value that takes effect at runtime. Line numbers refer to branch `feat/always-live-firmware` on 2026-11-29. Values that are not in the code are marked **not found**.

## 1. Growth stages

| | Value | Where |
|---|---|---|
| Starter | from day 1 (day 1 = batch start date) | `raspberry-pi/stage_schedule.py:39`, `:69-74` |
| Grower | may be confirmed **from day 11** | `stage_schedule.py:25` |
| Finisher | may be confirmed **from day 25** | `stage_schedule.py:26` |
| End of Finisher | **no end in the code**. "25–42" appears only as a reference label | `raspberry-pi/app.py:970` |

**How the stage is decided:**

- The AI confirms the stage; the batch day only decides which stage it may confirm (`stage_schedule.py:77-89`). The day count alone never changes the stage.
- **Daily check window:** opens at 10:00 Asia/Manila (`:29`) and may only start before 11:00 (`:33`). Up to 6 AI cycles (`:34`), 300 s apart (`:35`).
- **Confirmation:** the stage changes only after **3 consecutive confident cycles** detect the same new stage (`:36`, `app.py:76`).
- **Forward only:** Starter → Grower → Finisher (`:42`, `:77-89`).
- **Pre-checks:** on day 10 and day 24 the AI checks without being able to change the stage. It can only raise a "looks ready" alert (`:27`, `:92-104`).
- **When the AI and the day count disagree:**
  - A detection that isn't an allowed forward stage for that day doesn't count, and the stage stays as it is.
  - A tied or low-confidence cycle resets the 3-cycle count (`app.py:1898-1900`).
  - If the stage isn't confirmed, the check runs again the next day and the overdue days are reported.
  - The app shows a detection only when it agrees with the confirmed stage; otherwise it shows "—".
- **New batch:** saving a new batch start date on days 1–10 sets Starter (`app.py`, `start_new_batch()`).
- **Arduino:** stores the last confirmed stage in EEPROM and uses Starter if none is stored (`arduino/firmware/poultrix_arduino.ino:104-128`).

## 2. Computer vision

| | Value | Where |
|---|---|---|
| Model | **YOLOv8s-cls** (image classification, not detection), fine-tuned from `yolov8s-cls.pt` | `app.py:1407`; `best.pt` training arguments |
| Model file | `best.pt` | `app.py:58` |
| Classes | Finisher, Grower, Starter | `best.pt` class names |
| Camera | 1280 × 720 at 15 fps | `app.py:54-56` |
| Model input size | **224 px** (`imgsz=224`) | `app.py:1484` |
| Frames per check | **up to 30**: 1 frame per second for 30 s; frames that fail to classify are not counted | `app.py:71-72` |
| Frame confidence | the model's top-1 class probability × 100 | `app.py:1495-1497` |
| Check confidence | the **mean confidence of the frames that voted for the winning stage** | `raspberry-pi/ai_votes.py:47-50` |

**Majority-vote rule** (`ai_votes.py:31-58`):

| Result | Rule | Where |
|---|---|---|
| **Ready** | one stage has the most votes **and** its mean confidence is **≥ 60 %** **and** at least **10** frames were classified **and** it has **≥ 60 %** of the votes | `app.py:68, 79, 80`; `ai_votes.py:51-55` |
| **Low confidence** | one stage has the most votes but fails any rule above | `ai_votes.py:55` |
| **Tie** | two or more stages share the most votes; rejected, no stage chosen | `ai_votes.py:44-46` |
| No votes | no frame was classified | `ai_votes.py:41-42` |

**Training results.** There is no `results.csv` or `args.yaml` in the repository. The values below are stored inside `best.pt`:

| | Value |
|---|---|
| Training date | 2026-10-07 (Ultralytics 8.4.174) |
| Base model | `yolov8s-cls.pt` (pretrained) |
| Epochs | 100 set; **39 completed** (early stopping, patience 20) |
| Settings | batch 16, image size 224, optimizer AdamW, lr0 0.001429, evaluated on the `val` split |
| Final top-1 accuracy | **1.000** |
| Final top-5 accuracy | **1.000** |
| Final validation loss | 0.00296 |
| Dataset size per class (train / val / test) | **not found** |
| Test-set results | **not found** (only the validation split was used) |

Top-1 accuracy per epoch (1–39): 0.8809, 0.9277, 0.9234, 0.9915, 0.966, 0.983, 0.9787, 0.9489, 0.9277, 0.9915, 0.9957, 0.9872, 0.9447, 0.9915, 0.9957, 0.9787, 0.9957, 0.9957, 1.0, 0.9872, 1.0, 1.0, 1.0, 1.0, 0.9872, 0.9957, 1.0, 0.9957, 0.9915, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.9957.

With only 3 classes, top-5 accuracy is always 1.0.

## 3. Feeding

| | Starter | Grower | Finisher | Where |
|---|---|---|---|---|
| Feed per bird per day | **35 g** | **90 g** | **135 g** | `app.py:3863` |
| Sessions per day | 6 | 4 | 4 | `app.py:3864` |
| Session times (Asia/Manila) | 06:00, 09:00, 12:00, 15:00, 18:00, 21:00 | 06:00, 10:00, 14:00, 18:00 | 06:00, 10:00, 14:00, 18:00 | `app.py:3898` |
| Feed / compartment | Booster, compartment 1 | Integra 2, compartment 2 | Integra 2, compartment 2 | `app.py:4785-4790`; `raspberry-pi/feed_inventory.json` |

- **Source of the feed amounts:** the code comment says only "Fixed stage-based daily allowance (g/bird/day), configurable prototype estimates" (`app.py:3862`) and cites no source.
  - The values match section 5, "Feed Quantities for 10 Birds", of the project's `documents/POULTRIX_Philippine_Standards.txt:173-186`, with the same 6 / 4 / 4 sessions per day.
  - 35 g is the top of Starter days 8–10 (30–35 g), 90 g lies inside Grower days 15–21 (80–100 g), and 135 g lies inside Finisher days 25–35 (120–150 g).
  - That table has **no PCARRD page reference**, and it isn't listed in the file's source table (`:191-200`), unlike the stage days, temperatures and lighting.
- **Session times:** the times above are the defaults. A `times` list in `feeding_config.json` would replace them; the repository copy has none (`[]`).
- **Amount per session:** number of birds × feed per bird per day ÷ sessions per day (`app.py:3903-3904`). Example: 7 Grower birds give 7 × 90 ÷ 4 = **157.5 g** per session.
- **Compartment choice:** the compartment whose feed is listed for the confirmed stage and whose stock is above its low threshold (`app.py:4828-4841`).

**Gate calibration.** Each compartment has 5 holes, which open **one after another**. The gate time is the time each hole stays open, and the firmware waits 1 s between holes (`.ino:199-200`; `feeding_schedule.py:54-55`).

| | Compartment 1 (Booster) | Compartment 2 (Integra 2) | Where |
|---|---|---|---|
| Flow model (grams = offset + rate × seconds per hole) | **−12.1 g + 174.5 g/s** | **−10.1 g + 177.0 g/s** | `app.py:160-161` |
| Measured | 2026-11-27, holes caught one by one: 0.3 s → 40 g, 0.4 s → 50 g, 0.7 s → 110 g, 1.0 s → 180 g, 1.5 s → 240 g (0.2 s → 0 g) | 2026-11-27, holes opened in sequence: 0.3 s → 40 g, 0.4 s → 70 g, 0.7 s → 110 g, 1.0 s → 160 g, 1.5 s → 260 g | `app.py:3870-3878` |

- **Opening time:** seconds per hole = (grams − offset) ÷ rate (`feeding_schedule.py:63-66`). Total time = 5 × seconds per hole + 4 × 1 s (`feeding_schedule.py:58-60`). Example: 157.5 g from compartment 2 gives (157.5 + 10.1) ÷ 177.0 = 0.947 s per hole, about 8.7 s in total.
- **Minimum:** the shortest gate time is **0.1 s** (`feeding_schedule.py:47`). The model gives about 7.6 g (compartment 2) or 5.35 g (compartment 1) at 0.1 s, but compartment 1 delivered **0 g at 0.2 s** when measured (`app.py:3871-3872`).
- **Maximum:** 10 s per session (`feeding_schedule.py:40`) and 10 s per hole on the Arduino (`.ino:188`). A session that would need more is dispensed at the cap and marked "partial".
- **The previous model** (52.2 g + 124.1 g/s, measured 2026-11-08 with all five holes open at once) has been replaced (`app.py:3865-3869, 3876-3878`).

**Load cells:**

- The trough load cell is used **for checking only**. The gate runs for the computed time and is never stopped by weight.
- **Before a session:** the session is skipped only if a valid trough reading is more than 100 g above the session target (`feeding_schedule.py:43, 146`). If the trough can't be read, the session still feeds.
- **After a session:** the Pi waits 20 s, reads the trough again, and flags the session "low rise" if the weight rose by less than 50 % of the grams dispensed (`app.py:4213-4214, 4356-4364`).
- **Trough calibration (wins):** the Pi converts the raw HX711 counts with its own zero and counts-per-gram, stored on the Pi in `trough_calibration.json` (`app.py:244, 307-312`). That file isn't in the repository, so the current values are **not found**.
- The firmware's trough constants (zero 377696, 83.97 counts/g, `.ino:340-341`) are **not** used for the trough grams.
- **Hopper calibration (wins):** firmware, zero 1029390, 19.746 counts/g (`.ino:338-339`); the code calls it preliminary.

## 4. Temperature control (Arduino)

| | Starter | Grower | Finisher | Where |
|---|---|---|---|---|
| Lower / upper limit | **32.2 / 35.0 °C** | **26.7 / 29.4 °C** | **24.0 / 26.0 °C** | `.ino:891-892`, `:910-911`, `:929-930` |
| Heat lamps on / off | below 32.2 / at 32.5 °C | below 26.7 / at 27.0 °C | below 24.0 / at 24.3 °C | `.ino:948`, `:1008-1009` |
| Fan 1 on / off | above 35.0 / at 34.7 °C | above 29.4 / at 29.1 °C | above 26.0 / at 25.7 °C | `.ino:949`, `:1013-1017` |

- **Deadband:** 0.3 °C for the heat lamps and for each fan (`.ino:948-949`).
- **Fan staging:** fan k (1–4) turns on above the upper limit + (k − 1) °C, so fans 2, 3 and 4 come on at +1, +2 and +3 °C. Each fan turns off 0.3 °C below its own threshold (`.ino:1011-1017`).
- **Fans and heat lamps never run together:** while the heat lamps are on, all fans are kept off (`.ino:1018-1019`).
- **Where the limits are used:** the Arduino applies them. The Pi's `/api/environment/standards` (`app.py:968-970`) repeats them for display only and marks Finisher "provisional".
- **Sources:**
  - Starter 32.2–35.0 °C matches PCARRD week 1 (`documents/POULTRIX_Philippine_Standards.txt:195`).
  - Grower 26.7–29.4 °C matches PCARRD days 14–21 (same line).
  - Finisher 24.0–26.0 °C has no source in the repository; PCARRD only says to "provide heat only when necessary".
  - The comments next to these values in the firmware don't match them (see section 8).
- **Timing:**
  - Control loop and DHT22 reading: every **2 s** (`SENSOR_INTERVAL = 2000`, `.ino:171`, `:726-732`).
  - Minimum time between automatic changes of a fan or heater relay: **30 s** (`AUTO_MIN_DWELL_MS = 30000`, `.ino:950`); confirmed.
  - Minimum time between LED changes: 4 s (`.ino:982`).
  - If the DHT22 reading fails, the heat lamps and fans are switched off at once (`.ino:849-853`, `:998-1002`).
- **Outputs:** 4 fan relays (`.ino:24-27`); 1 heater relay that switches **both** heat lamps (`.ino:33`).

## 5. Lighting control (Arduino)

| | Value | Where |
|---|---|---|
| Light ON | when the LDR reads **below 100 lux** (and at least 4 s after the last light change) | `.ino:1035`, `:982`, `:1053-1056` |
| Light OFF | when the LDR reads **above 250 lux for 4 s** (two 2 s readings in a row), so about 4–6 s after bright light arrives | `.ino:1041-1042`, `:1059-1064` |
| Lux conversion | lux = 5.91 × raw − 49.62 (never below 0) | `.ino:788`, `:796-805` |
| LDR reading | average of 50 ADC samples on A0 | `.ino:741-763` |

- **No "5 minutes above 250 lux" rule.** The firmware comment says it "was 5 min; shortened for the lighting response trial, 2026-11-25: off in ~4-6 s" (`.ino:1039-1040`). That's why the light turns off in about 5 seconds during testing: the 4 s rule is working as intended.
- **Calibration range:** the lux conversion was calibrated with a phone lux meter from 0 to 50 lux only (`.ino:775-783`). The 100 lux and 250 lux thresholds lie outside that range.
- **Purely LDR-based.** No per-stage lighting schedule (24 h, 23L:1D, 18–20L, 16L) was found.
- **Heat-lamp interlock:** while the heat lamps are on, the light is kept off (`.ino:1047-1051`). The comment's reason: the heat lamps provide light.
- **Light device:** the code calls it "LED" and drives it from one relay, pin D32 (`.ino:29`). The code doesn't say how many bulbs there are. "Light tube" isn't found anywhere.

## 6. Logging

- **What the Arduino sends:** every 2 s a status block over serial, including `TEMPERATURE:`, `HUMIDITY:`, `LIGHT_RAW:`, `LUX:`, `FAN_STATUS:`, `HEATER_STATUS:`, `LED_STATUS:` (`.ino:1490-1711`). When the light changes on its own it also sends **`AUTO_LED:ON_DARK`** or **`AUTO_LED:OFF_BRIGHT`** (`.ino:990`). The Arduino adds no timestamp.
- **What the Pi logs:** every line received from the Arduino goes to the service log as **`[ARDUINO RX] <line>`** (`app.py:592-594`). Read it with `journalctl -u poultrix`. The timestamp is the Pi's system time when the line was printed. `journalctl -o short-iso` shows whole seconds; `-o short-precise` shows microseconds.
- **Possible delay:** the print isn't flushed explicitly, and the service file isn't in the repository. Whether output is unbuffered is **not found**; if it isn't, log lines can appear slightly later than they were received.
- **Lighting trial:**
  - T_start = log time of the first `[ARDUINO RX] LUX:` line below 100.
  - T_end = log time of the `[ARDUINO RX] AUTO_LED:ON_DARK` line.
  - Because the Arduino checks the light every 2 s, results have a resolution of about 2 s.
- **Temperature trial:** `raspberry-pi/tools/q3_temperature_log.py` polls `/api/status` once a second and writes the Pi's local time to the second (`:5-10`, `:34`).
  - T_start = the first reading past the limit ("PAST LIMIT").
  - T_end = "FAN1 ON" or "HEATER ON".
- **History database:** the Pi saves temperature, humidity, raw LDR and lux every **15 s** with an ISO-8601 UTC timestamp in milliseconds (`app.py:88-91`, `:4591-4603`). Relay and light states are not saved there.

## 7. Hardware (from the code)

The relays are on an **8-channel, active-LOW relay module** (`.ino:22`).

| Arduino pin | Controls | Where |
|---|---|---|
| D22 | Fan 1 | `.ino:24` |
| D23 | Fan 2 | `.ino:25` |
| D31 (moved from D24) | Fan 3 | `.ino:26` |
| D25 | Fan 4 | `.ino:27` |
| D32 (moved from D26) | LED light | `.ino:29` |
| D27 | unused ("Relay CH6 unused") | `.ino:31` |
| D28 | both heat lamps ("IN7") | `.ino:33` |
| D29 | unused | `.ino:34` |

The code labels only CH6 and IN7. It doesn't state which relay channel the other pins use.

Other parts in the code:

- Arduino Mega with DHT22 on D30 (`.ino:13-14`) and LDR on A0 (`.ino:19`).
- 2 × HX711 load-cell amplifiers: hopper on D3/D2, trough on D5/D4 (`.ino:336-337`).
- PCA9685 servo driver with 10 servos: channels 0–4 for compartment 1, 11–15 for compartment 2; 0° closed, 90° open (`.ino:391-393`).
- 20×4 I2C LCD at address 0x27 (`.ino:371`).
- Status LEDs: green on D35, yellow on D36 (`.ino:346-347`).
- Raspberry Pi 5 (`app.py:1211`) with a camera through `picamera2`; the camera module model is **not found**.

Compared with the parts list (Pi 5, Mega 2560, Pi Camera, DHT22, LDR, load cells + HX711, PCA9685 + servos, 220 V AC fan, ceramic heat lamp, light tube, 5 V relay module, 20×4 LCD):

- The code drives **4 fans**, not one.
- The light is called an **LED**, not a light tube.
- There are **2 heat lamps** on one relay.
- The relay module's voltage and the 220 V ratings aren't in the code.

## 8. Mismatches (documents or text vs. code)

1. **Firmware comments** next to the stage values don't match the code:
   - Starter (`.ino:883-886`): comment says "Temperature: 28-34 C"; code uses 32.2–35.0 °C.
   - Grower (`.ino:902-905`): comment says "Day 11-21", "26-28 C"; code uses 26.7–29.4 °C.
   - Finisher (`.ino:921-924`): comment says "Day 22-35", "24-26 C".
   - The schedule uses day 11 and day 25 with no end, and PCARRD gives days 25–42.
2. **Per-stage lux values** (20–40, 10–20, 5–10 lux, `.ino:894-933`) appear in the firmware comments and status report but are **not used** for control. The light uses only 100 lux and 250 lux.
3. **50 lux in the app and API:**
   - The Environment page says "ON below 50 lux; OFF above 50 lux" (`src/routes/environment.tsx:20`).
   - `/api/environment/standards` returns `lightingThresholdLux: 50.0` (`app.py:967`).
   - The code uses 100 lux on and 250 lux for 4 s off.
4. **Trial data sheet** (`documents/Poultrix Trial Data Sheets.html:247`) says the light turns on below 50 lux and off "only after 5 minutes above 250 lux". The code uses 100 lux and 4 s.
5. **PCARRD notes vs. code** (`documents/POULTRIX_Philippine_Standards.txt`):
   - The notes put the heat lamps on CH7–CH8 and the LED on CH5–CH6 (`:149`, `:151`). The code uses one LED relay (D32), one heat-lamp relay (D28) and leaves CH6 unused.
   - The notes plan Starter lights ON for 24 h and night lighting in later stages (`:127-131`). The code has no schedule: it uses only the LDR, and the light stays off while the heat lamps run.
   - PCARRD lowers the temperature to 29.4–32.2 °C from day 8 and gives the same for days 11–14 (`:47-48`, `:60`). The code keeps 32.2–35.0 °C for all of Starter and uses 26.7–29.4 °C for all of Grower.
6. **Outdated gate model in documents:**
   - `POULTRIX_CONTEXT.md:156-157` still gives 52.2 g + 124.1 g/s and "compartment 1 unmeasured".
   - `SPEC-auto-feeding.md:28` still gives 101.39 / 103.00 g/s and "grams / rate".
   - The comment heading at `app.py:3865` still says "all five gates open".
7. **Feed amounts** (35 / 90 / 135 g):
   - The code calls them "prototype estimates" (`app.py:3862`).
   - They fit the project's own feed table (`POULTRIX_Philippine_Standards.txt:173-186`), but that table has no page reference.
   - It gives ranges by day, while the code uses one fixed value per stage.
8. **AI check frequency text:** `src/components/poultrix/v3.tsx:293` says "Checks every 5 minutes, plus 30 s before each feeding". The code checks once a day in the 10:00 window.
9. **Firmware flag:** `AUTOMATIC_FEEDING_ENABLED = false` (`.ino:52`) only means the Arduino doesn't schedule feeds itself. The Pi schedules them and sends each dispense command.

## Summary

| Parameter | Starter | Grower | Finisher | File:line |
|---|---|---|---|---|
| First day the stage may be confirmed | 1 | 11 | 25 (no end) | `stage_schedule.py:25-26, 39` |
| AI check | daily 10:00, up to 6 cycles 5 min apart, 3 consecutive confident | same | same | `stage_schedule.py:29-36` |
| Frames per check | up to 30 (1/s for 30 s) | same | same | `app.py:71-72` |
| Ready rule | ≥ 10 frames, ≥ 60 % of votes, ≥ 60 % mean confidence | same | same | `app.py:68, 79-80`; `ai_votes.py:51-55` |
| Temperature limits | 32.2–35.0 °C | 26.7–29.4 °C | 24.0–26.0 °C | `.ino:891-892, 910-911, 929-930` |
| Heat lamps on / off | < 32.2 / 32.5 °C | < 26.7 / 27.0 °C | < 24.0 / 24.3 °C | `.ino:948, 1008-1009` |
| Fan 1 on / off | > 35.0 / 34.7 °C | > 29.4 / 29.1 °C | > 26.0 / 25.7 °C | `.ino:949, 1013-1017` |
| Min time between relay changes | 30 s (light 4 s) | same | same | `.ino:950, 982` |
| Control loop / DHT22 read | 2 s | same | same | `.ino:171` |
| Light on / off | < 100 lux / > 250 lux for 4 s | same | same | `.ino:1035, 1041-1042` |
| Feed per bird per day | 35 g | 90 g | 135 g | `app.py:3863` |
| Sessions per day | 6 | 4 | 4 | `app.py:3864` |
| Session times | 06, 09, 12, 15, 18, 21:00 | 06, 10, 14, 18:00 | 06, 10, 14, 18:00 | `app.py:3898` |
| Compartment / feed | 1 / Booster | 2 / Integra 2 | 2 / Integra 2 | `app.py:4785-4790` |
| Gate flow model (per hole) | −12.1 g + 174.5 g/s | −10.1 g + 177.0 g/s | −10.1 g + 177.0 g/s | `app.py:160-161` |
| Trough load cell | check only: skip if > target + 100 g; low-rise check 20 s after | same | same | `feeding_schedule.py:43`; `app.py:4356-4364` |
