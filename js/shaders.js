// GLSL ES 3.00 shader sources.
//   LIT      - every surface in the game: textures, Blinn-Phong or toon lighting,
//              sun + lanterns + searchlight, shadow maps, fog, tone mapping
//   DEPTH    - shadow map pass (depth only, from a light's point of view)
//   PARTICLE - round, soft point sprites for dust, hay and sparkles
//   QUAD     - debug view of the sun's shadow map

const LIT_VS = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
in vec2 aUV;
in vec3 aOutline;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uSunMatrix;      // world -> sun light clip space
uniform mat4 uSpotMatrix;     // world -> searchlight clip space

uniform int   uTexMode;       // 0 = mesh uvs, 1 = box projection
uniform vec3  uTexScale;      // texture repeats along each axis
uniform vec2  uUVOffset;      // scrolls the texture (water, conveyor belt)
uniform float uOutlineWidth;  // > 0 only in the toon outline pass

out vec3 vWorld;
out vec3 vNormal;
out vec3 vLocal;
out vec2 vUV;
out vec4 vSunCoord;
out vec4 vSpotCoord;

void main() {
  // Inverse transpose keeps normals perpendicular under non-uniform scaling
  mat3 normalMatrix = transpose(inverse(mat3(uModel)));
  vec4 world = uModel * vec4(aPosition, 1.0);

  // Toon outline: push the surface outward so its back faces peek out
  // around the real object as a dark rim (the "inverted hull" trick).
  // Only the rotation of the model is used, so the rim is equally thick on
  // every side of a stretched box.
  if (uOutlineWidth > 0.0) {
    mat3 m = mat3(uModel);
    mat3 rotation = mat3(normalize(m[0]), normalize(m[1]), normalize(m[2]));
    world.xyz += rotation * aOutline * uOutlineWidth;
  }

  vWorld = world.xyz;
  vNormal = normalMatrix * aNormal;
  vLocal = aPosition;

  if (uTexMode == 1) {
    // Box projection: each face of a box takes its uvs from the two axes that
    // lie in that face, scaled by the box's size, so a long beam repeats the
    // wood texture instead of stretching it.
    vec3 p = (aPosition * 0.5 + 0.5) * uTexScale;
    vec3 n = abs(aNormal);
    vUV = n.x > 0.5 ? p.zy : (n.y > 0.5 ? p.xz : p.xy);
  } else {
    vUV = aUV * uTexScale.xy;
  }
  vUV += uUVOffset;

  vSunCoord = uSunMatrix * world;
  vSpotCoord = uSpotMatrix * world;
  gl_Position = uViewProj * world;
}
`;

const LIT_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

#define MAX_LIGHTS 8
#define LIGHT_RANGE 16.0

in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
in vec2 vUV;
in vec4 vSunCoord;
in vec4 vSpotCoord;

uniform vec3 uCameraPos;

// Sun: directional light with a shadow map
uniform vec3  uSunDir;              // unit vector pointing TOWARD the sun
uniform vec3  uSunColor;
uniform sampler2DShadow uSunShadow;
uniform float uSunTexel;            // 1 / shadow map size
uniform float uSunShadowStrength;

// Hemisphere ambient: sky color from above, bounce color from below
uniform vec3 uSkyAmbient;
uniform float uNight;                // 0 day, 1 night (darkens the sky dome)
uniform vec3 uGroundAmbient;

// Lanterns: the nearest point lights, picked on the CPU each frame
uniform int  uNumLights;
uniform vec3 uLightPos[MAX_LIGHTS];
uniform vec3 uLightColor[MAX_LIGHTS];

// The farmer's searchlight: a spotlight with its own shadow map
uniform vec3  uSpotPos;
uniform vec3  uSpotDir;
uniform vec3  uSpotColor;
uniform float uSpotCos;             // cos(cone half-angle); 0 = off
uniform sampler2DShadow uSpotShadow;
uniform float uSpotTexel;

uniform bool  uShadows;
uniform bool  uToon;
uniform vec3  uFogColor;
uniform float uFogDensity;
uniform float uExposure;
uniform float uWetness;
uniform float uCloudiness;
uniform float uTwilight;
uniform float uRainIntensity;
uniform float uTime;
uniform bool uIsWater;

// Material
uniform int   uMode;                // 0 lit, 1 glowing, 2 sky, 3 light shaft, 4 toon outline
uniform vec3  uColor;
uniform float uSpecular;
uniform float uShininess;
uniform float uEmissive;
uniform bool  uUseTexture;
uniform sampler2D uTexture;
uniform float uAlpha;
uniform bool  uUseNormalMap;
uniform sampler2D uNormalMap;       // tangent-space normals, color = n * 0.5 + 0.5
uniform float uBump;                // scales the map's tilt (1 = as baked)

out vec4 fragColor;

// Normal mapping. The map stores normals in tangent space: x along the
// texture's u direction, y along v, z straight out of the surface. To use one
// we need, at this pixel, the world-space directions T (u grows), B (v grows)
// and N (the surface normal). Our meshes don't store tangents, and box
// projection picks different uv axes per face, so T and B are worked out right
// here from screen-space derivatives (Schueler's "cotangent frame"):
// dFdx/dFdy say how the world position and the uv change between neighboring
// pixels, and solving those two equations for "which way does u grow" gives T
// and B. Then the map's normal is carried into world space by the matrix [T B N].
vec3 perturbNormal(vec3 N, vec3 pos, vec2 uv) {
  vec3 dp1 = dFdx(pos), dp2 = dFdy(pos);
  vec2 duv1 = dFdx(uv), duv2 = dFdy(uv);
  vec3 dp2perp = cross(dp2, N), dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float scale = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  mat3 TBN = mat3(T * scale, B * scale, N);
  vec3 n = texture(uNormalMap, uv).xyz * 2.0 - 1.0;
  n.xy *= uBump;
  return normalize(TBN * n);
}

// Percentage-closer filtering: the shadow sampler compares the fragment's depth
// against the stored depth (with bilinear filtering of the results), and we
// average a 3x3 block of those comparisons to soften the shadow edge.
float shadowPCF(sampler2DShadow map, vec4 coord, float texel, float bias) {
  vec3 p = coord.xyz / coord.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float sum = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      sum += texture(map, vec3(p.xy + vec2(x, y) * texel, p.z - bias));
  float lit = sum / 9.0;
  return uToon ? step(0.5, lit) : lit;
}

// Determine whether a fragment is exposed to rainfall
float weatherExposure(vec3 p) {
  if (
    p.x < -10.0 || p.x > 112.0 ||
    abs(p.z) > 14.0
  ) {
    return 1.0;
  }

  float roofHeight = 30.0 -
                     (10.0 / 14.0) * abs(p.z);

  return p.y >= roofHeight - 0.15 ? 1.0 : 0.0;
}

// Blinn-Phong lighting
vec3 shade(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo) {
  float diff = max(dot(N, L), 0.0);
  vec3 H = normalize(L + V);

  // Adjust material properties based on wetness
  float localWetness = uWetness * weatherExposure(vWorld);

  float wetSpecular = mix(
    uSpecular, max(uSpecular, 0.8), localWetness
  );

  float wetShininess = mix(
    uShininess, max(uShininess, 64.0), localWetness
  );

  float spec = diff > 0.0
    ? pow(max(dot(N, H), 0.0), wetShininess)
    : 0.0;

  if (uToon) {
    diff = diff > 0.55 ? 1.0 : (diff > 0.2 ? 0.55 : (diff > 0.0 ? 0.2 : 0.0));
    spec = step(0.6, spec);
  }

  return radiance * (diff * albedo + wetSpecular * spec);
}

// Filmic tone mapping (Narkowicz's ACES fit) squeezes bright lantern light into
// [0, 1] without clipping to flat white
vec3 toneMap(vec3 c) {
  c *= uExposure;
  return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
}

float fogFactor(float dist) {
  return exp(-pow(uFogDensity * dist, 2.0));   // exponential-squared fog
}

// Fog, tone map, then gamma-encode the linear color for the screen.
// Height fog also darkens everything below the barn floor (the cellar).
vec3 finalColor(vec3 linear, float dist) {
  vec3 c = mix(uFogColor, linear, fogFactor(dist));
  c = mix(c, uFogColor * 0.25, clamp(-vWorld.y / 10.0, 0.0, 0.9));
  return pow(toneMap(c), vec3(1.0 / 2.2));
}

// Deterministic pseudo-random value for each grid cell
float rainHash(vec2 p) {
  return fract(
    sin(dot(p, vec2(127.1, 311.7))) * 43758.5453
  );
}

// Procedural rain ripple height field
float rainRippleHeight(vec2 p) {
  vec2 cell = floor(p);
  float height = 0.0;

  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      vec2 id = cell + vec2(float(x), float(y));

      vec2 center = id + vec2(
        rainHash(id),
        rainHash(id + vec2(19.7, 8.3))
      );

      // Each ripple begins at a different time
      float age = fract(
        uTime * 1.4 + rainHash(id + vec2(5.2, 9.1))
      );

      float radius = age * 0.8;
      float distanceToCenter = length(p - center);
      float ring = distanceToCenter - radius;

      // Expanding ring that fades over time
      float envelope = exp(-80.0 * ring * ring);
      float fade = (1.0 - age) *
                   smoothstep(0.0, 0.08, age);

      height += sin(ring * 28.0) * envelope * fade;
    }
  }

  return height * 0.035 * uRainIntensity;
}

void main() {
  vec3 toCamera = uCameraPos - vWorld;
  float dist = length(toCamera);
  vec3 V = toCamera / dist;

  if (uMode == 2) {
    // Sky dome: gradient from horizon to zenith plus a sun disk
    vec3 dir = normalize(vLocal);
    vec3 sky = mix(vec3(0.95, 0.72, 0.45), vec3(0.18, 0.38, 0.85), smoothstep(-0.02, 0.55, dir.y));
    sky = mix(vec3(0.25, 0.35, 0.15), sky, smoothstep(-0.15, 0.0, dir.y));
    sky = mix(sky, vec3(0.01, 0.015, 0.04), uNight);   // night sky
    
    // Sunrise and sunset sky gradient
    vec3 twilightHorizon = vec3(1.0, 0.32, 0.12);
    vec3 twilightZenith = vec3(0.16, 0.08, 0.28);

    vec3 twilightSky = mix(
      twilightHorizon,
      twilightZenith,
      smoothstep(0.0, 0.65, dir.y)
    );

    // Blend the twilight colors into the existing sky
    sky = mix(sky, twilightSky, uTwilight);

    // Overcast sky during rainy weather
    vec3 overcastSky = mix(
      vec3(0.25, 0.28, 0.32),
      vec3(0.015, 0.02, 0.035),
      uNight
    );
    sky = mix(sky, overcastSky, uCloudiness);
    float s = max(dot(dir, uSunDir), 0.0);
    sky += uSunColor *
       (pow(s, 600.0) * 8.0 + pow(s, 12.0) * 0.25) *
       (1.0 - uCloudiness);
    fragColor = vec4(pow(toneMap(sky), vec3(1.0 / 2.2)), 1.0);
    return;
  }

  if (uMode == 3) {
    // Hide the end caps of rectangular sunlight shafts
    if (abs(vLocal.y) > 0.999) {
      discard;
    }
    // Additive light shaft (drawn with blending ONE, ONE): brightest at the
    // source end, fading along its length and toward its silhouette edges.
    // For shafts, uShininess sets how quickly the light fades along the length.
    float along = clamp(0.5 * (vLocal.y + 1.0), 0.0, 1.0);
    float edge = abs(dot(normalize(vNormal), V));
    float near = smoothstep(2.0, 6.0, dist);   // fade out right next to the camera so it doesn't haze the view
    fragColor = vec4(uColor * pow(along, uShininess) * edge * near * uAlpha * fogFactor(dist), 1.0);
    return;
  }

  if (uMode == 4) {
    fragColor = vec4(finalColor(vec3(0.012, 0.008, 0.005), dist), 1.0);
    return;
  }

  vec3 albedo = uColor;
  if (uUseTexture) albedo *= texture(uTexture, vUV).rgb;

  if (uMode == 1) {
    fragColor = vec4(finalColor(albedo * uEmissive, dist), 1.0);
    return;
  }

  // Wet surfaces absorb more diffuse light
  albedo *= mix(
    1.0, 0.75,
    uWetness * weatherExposure(vWorld)
  );

  // Ng: the real (geometric) surface normal. N: the one used for lighting,
  // tilted per pixel by the normal map.
  vec3 Ng = normalize(vNormal);
  if (!gl_FrontFacing) Ng = -Ng;        // two-sided lighting for open shapes
  vec3 N = uUseNormalMap ? perturbNormal(Ng, vWorld, vUV) : Ng;

  // Rain-induced procedural bump mapping on water
  if (uIsWater && uRainIntensity > 0.01 && Ng.y > 0.5 && weatherExposure(vWorld) > 0.5) {
    vec2 p = vWorld.xz * 2.5;

    float epsilon = 0.01;

    float h = rainRippleHeight(p);

    float hx = rainRippleHeight(
      p + vec2(epsilon, 0.0)
    );

    float hz = rainRippleHeight(
      p + vec2(0.0, epsilon)
    );

    float dx = (hx - h) / epsilon;
    float dz = (hz - h) / epsilon;

    N = normalize(
      N + vec3(-dx, 0.0, -dz)
    );
  }

  vec3 ambient = mix(uGroundAmbient, uSkyAmbient, 0.5 + 0.5 * N.y);
  if (uToon) ambient = mix(uGroundAmbient, uSkyAmbient, 0.75);
  vec3 color = albedo * (ambient + uEmissive);

  // Sun. Whether a surface faces the sun, and the shadow bias, use the real
  // normal: a bump can't make the back of a wall catch sunlight.
  float NdotL = dot(Ng, uSunDir);

  // Smoothly fade direct sunlight at grazing angles
  float facing = smoothstep(0.0, 0.2, NdotL);

  if (NdotL > 0.0) {
    float lit = 1.0;

    if (uShadows) {
      float shadow = shadowPCF(
        uSunShadow,
        vSunCoord,
        uSunTexel,
        max(0.0025 * (1.0 - NdotL), 0.0006)
      );

      lit = mix(1.0, shadow, uSunShadowStrength);
    }

    color += shade(
      N, V, uSunDir,
      uSunColor * lit * facing,
      albedo
    );
  }

  // Lantern point lights with a smooth range cut-off, so a light can be swapped
  // out of the nearest-8 list without a visible pop
  for (int i = 0; i < MAX_LIGHTS; i++) {
    if (i >= uNumLights) break;
    vec3 toLight = uLightPos[i] - vWorld;
    float d = length(toLight);
    float window = clamp(1.0 - pow(d / LIGHT_RANGE, 4.0), 0.0, 1.0);
    float atten = window * window / (1.0 + 0.12 * d * d);
    color += shade(N, V, toLight / d, uLightColor[i] * atten, albedo);
  }

  // Searchlight
  if (uSpotCos > 0.0) {
    vec3 toSpot = uSpotPos - vWorld;
    float d = length(toSpot);
    vec3 L = toSpot / d;
    float c = dot(-L, uSpotDir);
    float cone = smoothstep(uSpotCos, uSpotCos + 0.004, c);
    if (cone > 0.0) {
      float lit = uShadows ? shadowPCF(uSpotShadow, vSpotCoord, uSpotTexel, 0.0004) : 1.0;
      // A brighter band just inside the cone's edge outlines the pool of light,
      // which is exactly the area where the farmer can see the pig
      float ring = cone - smoothstep(uSpotCos + 0.005, uSpotCos + 0.011, c);
      color += shade(N, V, L, uSpotColor * (cone + 4.0 * ring) * lit / (1.0 + 0.003 * d * d), albedo);
    }
  }

  fragColor = vec4(finalColor(color, dist), uAlpha);
}
`;

const DEPTH_VS = `#version 300 es
in vec3 aPosition;
uniform mat4 uLightMatrix;
uniform mat4 uModel;
void main() {
  gl_Position = uLightMatrix * uModel * vec4(aPosition, 1.0);
}
`;

// No color output: only the depth buffer is written
const DEPTH_FS = `#version 300 es
precision mediump float;
void main() {}
`;

const PARTICLE_VS = `#version 300 es
in vec3 aPosition;
in vec4 aColor;
in float aSize;

uniform mat4 uViewProj;
uniform vec3 uCameraPos;
uniform float uPointScale;    // viewport height / (2 tan(fov/2)): world size -> pixels
uniform float uFogDensity;

out vec4 vColor;

void main() {
  gl_Position = uViewProj * vec4(aPosition, 1.0);
  gl_PointSize = aSize * uPointScale / gl_Position.w;   // perspective: farther = smaller
  float fog = exp(-pow(uFogDensity * distance(aPosition, uCameraPos), 2.0));
  vColor = vec4(aColor.rgb, aColor.a * fog);
}
`;

const PARTICLE_FS = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;   // -1..1 across the point sprite
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;                // round, not square
  float soft = 1.0 - r2;
  fragColor = vec4(vColor.rgb, vColor.a * soft * soft);
}
`;

// Draws a screen rectangle with no vertex buffer: gl_VertexID 0..3 -> corners
const QUAD_VS = `#version 300 es
uniform vec4 uRect;           // x, y, width, height in clip space
out vec2 vUV;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUV = c;
  gl_Position = vec4(uRect.xy + c * uRect.zw, 0.0, 1.0);
}
`;

const QUAD_FS = `#version 300 es
precision highp float;
uniform sampler2D uDepth;
in vec2 vUV;
out vec4 fragColor;
void main() {
  float d = texture(uDepth, vUV).r;
  fragColor = vec4(vec3(d * d), 1.0);
}
`;

const RAIN_VS = `#version 300 es
in vec3 aPosition;

uniform mat4 uViewProj;

void main() {
  gl_Position = uViewProj * vec4(aPosition, 1.0);
}
`;

const RAIN_FS = `#version 300 es
precision mediump float;

uniform float uRainIntensity;

out vec4 fragColor;

void main() {
  fragColor = vec4(
    0.65, 0.75, 0.9,
    0.45 * uRainIntensity
  );
}
`;