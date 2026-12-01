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