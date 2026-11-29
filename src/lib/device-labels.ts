// Display wording for devices and the lighting rule. The behaviour itself is
// in the Arduino firmware (LIGHT_ON_BELOW_LUX, LIGHT_DAYLIGHT_LUX,
// LIGHT_DAYLIGHT_CONFIRM_MS); this text only describes it.

/** The heater relay switches both heating bulbs (one relay, D28 / IN7). */
export const HEATING_LABEL = "Heating bulbs (2 × 60 W incandescent)";

/** Firmware rule: on below 100 lux, off after 4 s above 250 lux. */
export const LIGHTING_RULE = "On below 100 lux · Off above 250 lux for 4 s";

/** Why the LED stays off while the heating bulbs are on. */
export const HEATING_LIGHT_REASON = "The heating bulbs also provide light.";
