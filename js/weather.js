// Dynamic Weather System
const WEATHER = {
  clear: {
    rain: 0,
    cloudiness: 0,
    wetness: 0,
    lightning: false
  },
  rain: {
    rain: 0.6,
    cloudiness: 0.7,
    wetness: 0.7,
    lightning: false
  },
  storm: {
    rain: 1.0,
    cloudiness: 1.0,
    wetness: 1.0,
    lightning: true
  }
};

const weather = {
  mode: "clear",
  rain: 0,
  cloudiness: 0,
  wetness: 0,
  flash: 0
};

function setWeather(mode) {
  if (WEATHER[mode]) {
    weather.mode = mode;
  }
}

function updateWeather(dt) {
  const target = WEATHER[weather.mode];

  weather.rain = damp(
    weather.rain, target.rain, 1.5, dt
  );

  weather.cloudiness = damp(
    weather.cloudiness, target.cloudiness, 1.5, dt
  );

  weather.wetness = damp(
    weather.wetness, target.wetness, 0.5, dt
  );
}

const MAX_RAIN_DROPS = 1200;
const RAIN_RADIUS = 18;
const RAIN_HEIGHT = 16;

const rainDrops = [];
const rainVertices = new Float32Array(MAX_RAIN_DROPS * 6);

function resetRainDrop(drop, center, randomHeight = false) {
  drop.x = center[0] + rand(-RAIN_RADIUS, RAIN_RADIUS);

  drop.y = center[1] + (
    randomHeight ? rand(-5, RAIN_HEIGHT) : RAIN_HEIGHT
  );

  drop.z = center[2] + rand(-RAIN_RADIUS, RAIN_RADIUS);
  drop.speed = rand(18, 25);
  drop.length = rand(0.25, 0.5);
}

function updateRain(dt, center) {
  const count = Math.floor(MAX_RAIN_DROPS * weather.rain);

  while (rainDrops.length < count) {
    const drop = {};
    resetRainDrop(drop, center, true);
    rainDrops.push(drop);
  }

  while (rainDrops.length > count) {
    rainDrops.pop();
  }

  for (let i = 0; i < rainDrops.length; i++) {
    const drop = rainDrops[i];

    // Falling motion and wind
    drop.x += 2.5 * dt;
    drop.y -= drop.speed * dt;

    // Recycle drops outside the active region
    if (
      drop.y < center[1] - 5 ||
      drop.y > center[1] + RAIN_HEIGHT + 2 ||
      Math.abs(drop.x - center[0]) > RAIN_RADIUS ||
      Math.abs(drop.z - center[2]) > RAIN_RADIUS
    ) {
      resetRainDrop(drop, center);
    }

    const offset = i * 6;

    // Bottom of raindrop
    rainVertices[offset] = drop.x;
    rainVertices[offset + 1] = drop.y;
    rainVertices[offset + 2] = drop.z;

    // Top of raindrop
    rainVertices[offset + 3] =
      drop.x - 2.5 * drop.length / drop.speed;

    rainVertices[offset + 4] =
      drop.y + drop.length;

    rainVertices[offset + 5] = drop.z;
  }
}

function getWeatherLighting(night) {
  const cloudiness = weather.cloudiness;

  const clearSun = night
    ? [0.12, 0.15, 0.3]
    : [2.1, 1.85, 1.5];

  const overcastSun = night
    ? [0.03, 0.04, 0.08]
    : [0.35, 0.40, 0.50];

  const clearSky = night
    ? [0.03, 0.04, 0.07]
    : [0.2, 0.22, 0.28];

  const overcastSky = night
    ? [0.02, 0.025, 0.04]
    : [0.12, 0.14, 0.18];

  const clearGround = night
    ? [0.02, 0.015, 0.01]
    : [0.14, 0.1, 0.07];

  const overcastGround = night
    ? [0.01, 0.01, 0.01]
    : [0.07, 0.08, 0.09];

  return {
    sunColor: vlerp(clearSun, overcastSun, cloudiness),
    skyAmbient: vlerp(clearSky, overcastSky, cloudiness),
    groundAmbient: vlerp(clearGround, overcastGround, cloudiness)
  };
}