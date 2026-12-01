// Dynamic Day/Night Cycle

const DAY_NIGHT_DURATION = 120;

const dayNight = {
  time: 0.25,
  sunElevation: 1.0,
  daylight: 1.0,
  nightAmount: 0.0,
  twilight: 0.0
};

function updateDayNight(dt, enabled, night) {
  if (enabled) {
    // Advance time and wrap around after a full cycle
    dayNight.time = (
      dayNight.time + dt / DAY_NIGHT_DURATION
    ) % 1.0;
  } else {
    // Preserve the original day and night presets
    dayNight.time = night ? 0.75 : 0.25;
  }

  // Calculate the elevation of the sun
  const angle = dayNight.time * 2 * Math.PI;

  dayNight.sunElevation = Math.sin(angle);

  // Calculate a smooth transition between day and night
  const t = Math.max(
    0, Math.min(
      1, (dayNight.sunElevation + 0.2) / 0.4
    )
  );

  dayNight.daylight = t * t * (3 - 2 * t);
  dayNight.nightAmount = 1.0 - dayNight.daylight;

  // Calculate twilight intensity near sunrise and sunset
  dayNight.twilight = enabled
    ? Math.exp(-25.0 * dayNight.sunElevation ** 2)
    : 0.0;
}

// Calculate the direction of the sun or moon
function getDayNightSunDir(enabled, originalSunDir) {
  if (!enabled) {
    return originalSunDir;
  }

  const angle = dayNight.time * 2 * Math.PI;

  return vnormalize([
    Math.cos(angle),
    Math.max(0.08, Math.abs(Math.sin(angle))),
    -0.3
  ]);
}