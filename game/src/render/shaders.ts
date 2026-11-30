export const filterVertex = /* glsl */ `
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`;

/** Tło proceduralne reagujące na muzykę: 5 scen (Zorza, Rap, Klubowa, Pop, Klasyczna) z płynnym przenikaniem. */
export const backgroundFragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform float uTime;
uniform vec2 uRes;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uBeat;
uniform float uIntensity;
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec4 uMix;     // tunnel, beams, grid, glitch
uniform float uSmoke;
uniform float uFlash;
uniform float uDrop;
uniform float uSeed;
uniform vec4 uScene;   // wagi: rap, klubowa, pop, klasyczna
uniform float uMenu;   // waga: zorza
uniform vec2 uPan;     // kursor (-1..1): warstwy zorzy przesuwają się z różną głębią

float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm2(vec2 p) { return noise(p) * 0.65 + noise(p * 2.13 + 7.7) * 0.35; }
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}

// gwiazdy / pyłki: jedna warstwa punktów w siatce, każdy w innym miejscu komórki i z własnym migotaniem
float dots(vec2 p, float scale, float density, float size, vec2 drift) {
  vec2 sp = p * scale + drift;
  vec2 cell = floor(sp);
  float h = hash21(cell + uSeed);
  if (h < 1.0 - density) return 0.0;
  vec2 off = vec2(hash21(cell + 3.1), hash21(cell + 9.7)) - 0.5;
  float d = length(fract(sp) - 0.5 - off * 0.6);
  float tw = 0.65 + 0.35 * sin(uTime * (0.6 + h * 2.0) + h * 40.0);
  return smoothstep(size, 0.0, d) * tw;
}

// ---------------- ZORZA (menu) ----------------
vec3 sceneAurora(vec2 p, float t) {
  vec3 col = mix(vec3(0.006, 0.008, 0.028), vec3(0.016, 0.014, 0.055), smoothstep(0.5, -0.5, p.y));
  col += vec3(0.75, 0.82, 1.0) * dots(p + uPan * 0.012, 26.0, 0.07, 0.06, vec2(t * 0.02, 0.0)) * 0.85;
  col += vec3(0.9, 0.92, 1.0) * dots(p + uPan * 0.035, 11.0, 0.06, 0.045, vec2(t * 0.05, t * 0.012)) * 0.7;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 moved = p + uPan * vec2(0.03 + fi * 0.028, 0.012 + fi * 0.01); // bliższe pasma ruszają się mocniej
    float x = moved.x * (0.9 + fi * 0.17);
    float wave = sin(x * 2.1 + t * (0.09 + fi * 0.021) + fi * 2.1) * 0.075
               + (fbm2(vec2(x * 1.3 + fi * 7.0 - t * 0.045, t * 0.04 + fi)) - 0.5) * 0.34;
    float yc = -0.2 + fi * 0.135 + wave;
    float d = moved.y - yc;
    // ostra dolna krawędź, długa poświata w górę
    float band = d < 0.0 ? exp(d * (6.0 + fi)) : exp(-d * d * 2600.0);
    band += exp(-d * d * 5200.0) * 0.45; // jaśniejsza dolna krawędź
    float stria = 0.42 + 0.58 * noise(vec2(x * 24.0 + fbm2(vec2(x * 3.0, t * 0.09)) * 7.0, t * 0.22 + fi * 3.0));
    float fade = 0.45 + 0.55 * fbm2(vec2(x * 0.8 - t * 0.06 + fi * 4.0, fi));
    vec3 c = i == 0 ? uColA : (i == 1 ? uColB : (i == 2 ? uColC : mix(uColB, uColA, 0.5)));
    col += c * band * stria * fade * (0.38 - fi * 0.045) * (1.0 + uBass * 0.35 + uBeat * 0.12);
  }
  // trzy powolne reflektory z góry (klubowy charakter jak w grze)
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 d = p - vec2((fi - 1.0) * 0.62, -0.72);
    float ang = atan(d.x, d.y) - sin(t * (0.11 + fi * 0.035) + fi * 2.4) * 0.45;
    float cone = exp(-ang * ang * 55.0) + exp(-ang * ang * 900.0) * 0.5;
    col += mix(uColA, uColB, fi * 0.5) * cone * exp(-length(d) * 1.25) * 0.13 * (1.0 + uBass * 0.6 + uBeat * 0.25);
  }
  // podłoga w perspektywie płynąca w stronę patrzącego
  float fy = p.y - 0.2;
  if (fy > 0.0) {
    float z = 0.11 / (fy + 0.025);
    float gx = abs(fract((p.x + uPan.x * 0.02) * z * 2.4) - 0.5);
    float gz = abs(fract(z * 1.6 + t * 0.16) - 0.5);
    float grid = max(smoothstep(0.465, 0.5, gx), smoothstep(0.45, 0.5, gz));
    col += mix(uColA, uColB, 0.5 + p.x * 0.4) * grid * smoothstep(0.0, 0.26, fy) * 0.12 * (1.0 + uBeat * 0.8);
  }
  // łuna horyzontu
  col += mix(uColA, uColB, 0.5 + 0.5 * sin(p.x * 1.7 + t * 0.1)) * exp(-(p.y - 0.56) * (p.y - 0.56) * 25.0) * 0.09;
  return col;
}

// ---------------- RAP ----------------
vec3 sceneRap(vec2 p, float t) {
  float asp = uRes.x / uRes.y;
  vec3 col = mix(vec3(0.007, 0.003, 0.016), vec3(0.028, 0.008, 0.052), smoothstep(-0.5, 0.5, p.y));
  // snopy złota z dwóch reflektorów u góry
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? -1.0 : 1.0;
    vec2 d = p - vec2(side * 0.42 * min(asp, 1.2), -0.68);
    float ang = atan(d.x, d.y) + side * 0.5 + sin(t * 0.21 + side * 2.0) * 0.16;
    float cone = exp(-ang * ang * 22.0);
    float shafts = 0.45 + 0.55 * noise(vec2(ang * 34.0 + side * 7.0, t * 0.32));
    col += uColB * cone * shafts * exp(-length(d) * 1.15) * (0.3 + uMid * 0.22 + uIntensity * 0.1);
  }
  // dym w dwóch warstwach (głębia)
  vec2 w = vec2(fbm2(p * 1.4 + vec2(t * 0.025, 0.0)), fbm2(p * 1.4 + vec2(5.2, -t * 0.03)));
  float far = fbm(p * 1.3 + w * 1.2 + vec2(t * 0.012, -t * 0.018));
  float near = fbm(p * 2.6 + w * 2.0 + vec2(-t * 0.02, -t * 0.05));
  col += uColC * far * far * uSmoke * (0.42 + uBass * 0.18);
  col += mix(uColA, uColB, smoothstep(0.55, 0.85, near) * 0.5) * pow(near, 3.0) * uSmoke * (0.26 + uBass * 0.3);
  // płyta winylowa: rowki, obracający się połysk, złota etykieta; oddycha z basem
  vec2 vp = p - vec2(0.0, -0.04);
  float r = length(vp) / (1.0 + uBass * 0.035 + uBeat * 0.012);
  float disc = smoothstep(0.345, 0.34, r);
  float rim = exp(-(r - 0.343) * (r - 0.343) * 90000.0);
  float groove = pow(abs(sin(r * 520.0)), 8.0) * smoothstep(0.12, 0.14, r);
  float a = atan(vp.y, vp.x);
  float sheen = pow(abs(sin(a * 1.0 - t * 0.7)), 14.0) * 0.8 + pow(abs(sin(a * 1.0 - t * 0.7 + 1.7)), 30.0) * 0.4;
  col = mix(col, col * 0.45, disc);
  col += uColA * disc * groove * (0.018 + sheen * 0.09);
  col += uColB * disc * sheen * 0.025 * smoothstep(0.12, 0.34, r);
  col += mix(uColB, uColA, 0.25) * rim * (0.16 + uBass * 0.35);
  float label = smoothstep(0.108, 0.104, r);
  col += uColB * label * (0.05 + uBeat * 0.04);
  col += uColB * exp(-(r - 0.106) * (r - 0.106) * 120000.0) * 0.28;
  // złoty pył unoszący się w świetle
  col += uColB * dots(p, 9.0, 0.12, 0.07, vec2(sin(t * 0.13) * 0.4, t * 0.14)) * 0.55;
  col += uColB * dots(p, 19.0, 0.1, 0.06, vec2(0.0, t * 0.26)) * (0.3 + uHigh * 0.3);
  // equalizer przy dolnej krawędzi (poniżej linii trafienia, żeby nie mylił momentu)
  float bx = p.x * 34.0;
  float cell = floor(bx);
  float amp = 0.018 + 0.075 * noise(vec2(cell * 0.55, t * 3.4)) * (0.35 + uBass * 0.9 + uMid * 0.4);
  float bar = step(0.14, fract(bx)) * step(fract(bx), 0.74) * step(0.5 - amp, p.y);
  float top = smoothstep(0.5 - amp + 0.02, 0.5 - amp, p.y);
  col += mix(uColA, uColB, smoothstep(0.5, 0.4, p.y) + top) * bar * 0.2;
  return col;
}

// ---------------- KLUBOWA ----------------
vec3 sceneClub(vec2 p, float t) {
  float r = length(p);
  float a = atan(p.y, p.x);
  float spd = 0.25 + uIntensity * 0.9;
  vec3 col = mix(vec3(0.004, 0.004, 0.008), uColB * 0.045, smoothstep(-0.6, 0.6, p.y));
  float glow = exp(-r * 2.6);
  col += uColA * glow * (0.035 + uBass * 0.16 + uBeat * 0.05) * (0.5 + uIntensity);
  if (uMix.x > 0.001) {
    float z = 0.28 / (r + 0.015);
    float tz = z + t * spd + uBass * 0.35;
    float ring = pow(abs(sin(tz * 3.14159 * 1.4)), 26.0);
    float seg = 14.0;
    float twist = a + t * 0.06 * (1.0 + uIntensity) + z * 0.04;
    float spoke = pow(abs(sin(twist * seg * 0.5)), 40.0);
    float tun = (ring * 0.9 + spoke * 0.55) * smoothstep(0.02, 0.5, r) * exp(-z * 0.035);
    float panel = step(0.5, fract(tz * 0.7)) * step(0.5, fract(twist * seg / 6.2831 * 0.5 + 0.25));
    vec3 tcol = mix(uColA, uColB, 0.5 + 0.5 * sin(tz * 0.35 + t * 0.2));
    col += tcol * tun * uMix.x * (0.18 + uBass * 0.55 + uIntensity * 0.25);
    col += tcol * panel * smoothstep(0.04, 0.6, r) * 0.012 * uMix.x * (1.0 + uMid * 2.0);
  }
  if (uMix.y > 0.001) {
    vec2 d = p - vec2(0.0, 0.62);
    float ang = atan(d.x, -d.y);
    float dist = length(d);
    float beams = 0.0;
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float s = sin(t * (0.35 + fi * 0.11) + fi * 1.7 + uBass * 0.6);
      float target = s * (0.55 + 0.35 * uIntensity);
      float w = 0.007 + uBeat * 0.004;
      float da = abs(ang - target);
      float core = exp(-da * da / (w * w * 3.0));
      float halo = exp(-da * da / (w * w * 70.0)) * 0.25;
      beams += (core + halo) * exp(-dist * 0.55) * (0.6 + 0.4 * hash11(fi + 3.0));
    }
    float shut = step(0.12, fract(t * (0.35 + uIntensity * 1.2)));
    vec3 bc = mix(uColA, uColC, 0.5 + 0.5 * sin(t * 0.3));
    col += bc * beams * uMix.y * (0.12 + uMid * 0.4 + uIntensity * 0.25) * mix(1.0, shut, 0.5);
  }
  if (uMix.z > 0.001) {
    float y = abs(p.y) + 0.0001;
    float zf = 0.18 / y;
    float gx = abs(fract(p.x * zf * 0.9) - 0.5);
    float gz = abs(fract(zf * 0.55 - t * spd * 0.9) - 0.5);
    float lx = smoothstep(0.48 - 0.02 * zf * 0.08, 0.5, gx);
    float lz = smoothstep(0.47, 0.5, gz);
    float g = max(lx, lz) * exp(-zf * 0.07) * smoothstep(0.0, 0.25, y);
    float floorSide = smoothstep(-0.05, -0.4, p.y) * 0.9 + smoothstep(0.05, 0.4, p.y) * 0.35;
    col += mix(uColB, uColC, 0.4) * g * floorSide * uMix.z * (0.12 + uBass * 0.35);
  }
  float sm = fbm(p * 1.6 + vec2(t * 0.03, -t * 0.05) + uSeed) * fbm2(p * 3.1 - t * 0.04);
  col += mix(uColB, uColA, noise(p * 2.0 + t * 0.1)) * sm * uSmoke * (0.06 + uBass * 0.12 + uIntensity * 0.07);
  float pulseR = 0.1 + (1.0 - uBeat) * 0.9;
  float ringw = 0.012 + (1.0 - uBeat) * 0.03;
  float sh = (r - pulseR) / ringw;
  col += uColA * exp(-sh * sh) * uBeat * (0.1 + uIntensity * 0.35);
  col += mix(uColA, vec3(1.0), 0.5) * dots(p, 14.0, 0.07, 0.045, vec2(0.0, -t * (0.6 + uIntensity))) * (0.2 + uHigh * 0.8) * 0.5;
  col += uColA * uDrop * glow * 0.8;
  return col;
}

// ---------------- POP ----------------
vec3 scenePop(vec2 p, float t) {
  vec3 col = mix(vec3(0.012, 0.012, 0.04), vec3(0.03, 0.014, 0.058), smoothstep(-0.5, 0.5, p.y));
  // płynne plamy koloru
  vec2 q = p + vec2(fbm2(p * 1.6 + t * 0.07), fbm2(p * 1.6 - t * 0.06 + 4.0)) * 0.34 - 0.17;
  float asp = uRes.x / uRes.y;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 c = vec2(sin(t * (0.11 + fi * 0.031) + fi * 1.9) * 0.42 * asp, cos(t * (0.09 + fi * 0.023) + fi * 2.6) * 0.38);
    float d = length(q - c);
    vec3 k = i == 0 ? uColA : (i == 1 ? uColB : (i == 2 ? uColC : mix(uColA, uColB, 0.5)));
    col += k * exp(-d * d * 13.0) * (0.17 + uBass * 0.09 + uIntensity * 0.04);
  }
  // miękkie bokeh unoszące się w górę
  col += mix(uColA, vec3(1.0), 0.45) * dots(p, 5.0, 0.2, 0.19, vec2(sin(t * 0.1) * 0.3, t * 0.12)) * 0.07;
  col += mix(uColB, vec3(1.0), 0.45) * dots(p, 9.0, 0.14, 0.12, vec2(0.0, t * 0.28)) * (0.09 + uHigh * 0.12);
  // dwie świetlne fale na dole
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float y = 0.385 + fi * 0.05 + sin(p.x * (3.2 + fi) + t * (0.7 - fi * 0.25)) * (0.035 + uBass * 0.03);
    float d = p.y - y;
    col += (i == 0 ? uColA : uColB) * (exp(-d * d * 9000.0) * 0.28 + exp(-d * d * 300.0) * 0.06) * (0.7 + uBeat * 0.6);
  }
  float luma = dot(col, vec3(0.3, 0.59, 0.11));
  return max(mix(vec3(luma), col, 1.35), 0.0);
}

// ---------------- KLASYCZNA ----------------
vec3 sceneClassic(vec2 p, float t) {
  vec3 col = mix(vec3(0.005, 0.01, 0.03), vec3(0.014, 0.024, 0.062), smoothstep(0.55, -0.35, p.y));
  // ciepłe światło jak z żyrandola
  vec2 l = (p - vec2(0.0, -0.52)) * vec2(0.8, 1.3);
  col += uColA * exp(-dot(l, l) * 4.2) * (0.13 + uMid * 0.05);
  col += uColB * exp(-(p.y - 0.5) * (p.y - 0.5) * 20.0) * 0.05;
  // jedwabne złote linie
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float y = 0.415 + sin(p.x * 1.7 + t * 0.13 + fi * 0.34) * (0.065 + uMid * 0.02)
            + sin(p.x * 3.4 - t * 0.095 + fi * 0.72) * 0.03 + (fi - 4.0) * 0.013 * (1.0 + 0.6 * sin(p.x * 2.0 + t * 0.07));
    float d = p.y - y;
    float line = exp(-d * d * 260000.0) * 0.55 + exp(-d * d * 5000.0) * 0.055;
    float shimmer = 0.55 + 0.45 * noise(vec2(p.x * 4.0 - t * 0.25 + fi, fi * 3.0));
    col += mix(uColA, uColC, fi / 12.0) * line * shimmer * (0.55 + 0.45 * (1.0 - abs(fi - 4.0) / 5.0));
  }
  col += uColC * dots(p, 12.0, 0.07, 0.07, vec2(sin(t * 0.05) * 0.4, t * 0.06)) * 0.4;
  col += uColC * dots(p, 24.0, 0.07, 0.06, vec2(0.0, t * 0.1)) * 0.22;
  return col;
}

void main() {
  vec2 q = vTextureCoord;
  float aspect = uRes.x / uRes.y;
  float t = uTime;

  // glitch (tylko klubowa)
  if (uScene.y > 0.001) {
    float gl = (uMix.w * (0.15 + uHigh * 0.5) * (0.25 + uBeat) + uDrop * 0.6) * uScene.y;
    float row = floor(q.y * 36.0);
    float slot = floor(uTime * 12.0);
    float gate = step(0.93 - gl * 0.35, hash21(vec2(row, slot + uSeed)));
    q.x += gate * (hash21(vec2(row + 7.0, slot)) - 0.5) * 0.09 * (0.3 + gl) * step(0.001, gl);
  }

  vec2 p = (q - 0.5) * vec2(aspect, 1.0);
  float r = length(p);

  // liczymy tylko widoczne sceny
  vec3 col = vec3(0.0);
  if (uMenu > 0.001) col += sceneAurora(p, t) * uMenu;
  if (uScene.x > 0.001) col += sceneRap(p, t) * uScene.x;
  if (uScene.y > 0.001) col += sceneClub(p, t) * uScene.y;
  if (uScene.z > 0.001) col += scenePop(p, t) * uScene.z;
  if (uScene.w > 0.001) col += sceneClassic(p, t) * uScene.w;

  // błyski w kolorze motywu, nigdy białe
  col += mix(uColA, uColB, 0.35) * uFlash * 0.3 * (1.0 - r * 0.5);

  col *= 1.0 - smoothstep(0.55, 1.15, r * 1.15) * 0.8;
  col = 1.0 - exp(-col * 1.35);
  // lekki dithering usuwa pasy na gładkich przejściach
  col += (hash21(q * uRes + fract(t)) - 0.5) / 255.0;
  finalColor = vec4(col, 1.0);
}
`;

/** Final post-processing: chromatic aberration, vignette, grain, scanlines. */
export const postFragment = /* glsl */ `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;

uniform float uTime;
uniform vec2 uRes;
uniform float uCA;
uniform float uGrain;
uniform float uVig;
uniform float uScan;
uniform float uWarp;
uniform float uGlitch;

float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

void main() {
  vec2 uv = vTextureCoord;
  vec2 c = uv - 0.5;
  float r2 = dot(c, c);
  // gentle barrel warp that breathes with the kick
  uv = 0.5 + c * (1.0 + r2 * uWarp);
  // glitch slice
  float row = floor(uv.y * 48.0);
  float g = step(1.0 - uGlitch * 0.35, hash21(vec2(row, floor(uTime * 20.0))));
  uv.x += g * (hash21(vec2(row, floor(uTime * 20.0) + 4.0)) - 0.5) * 0.04 * uGlitch;
  vec2 dir = normalize(c + 1e-5);
  float amt = uCA * (0.4 + r2 * 3.0);
  float rr = texture(uTexture, uv + dir * amt).r;
  float gg = texture(uTexture, uv).g;
  float bb = texture(uTexture, uv - dir * amt).b;
  vec3 col = vec3(rr, gg, bb);
  // scanlines
  float sl = 0.5 + 0.5 * sin(uv.y * uRes.y * 3.14159);
  col *= 1.0 - uScan * (1.0 - sl) * 0.5;
  // vignette
  col *= 1.0 - smoothstep(0.25, 0.95, r2 * 2.2) * uVig;
  // grain
  float n = hash21(uv * uRes + fract(uTime) * 91.7) - 0.5;
  col += n * uGrain;
  finalColor = vec4(col, 1.0);
}
`;
