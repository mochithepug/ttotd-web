/**
 * WebGL2 renderer emulating the Direct3D 7 fixed-function state Tod_e.exe uses for models.
 * Lighting here is a viewer approximation (one directional light + ambient); the game's exact
 * lights/fog are ported in a later milestone.
 */
import { CULL_TABLE, Cull, d3dLighting, DEFAULT_SCENE_LIGHT, meshState, type D3DLighting, type MeshState, type PolModel } from '@ttotd/formats';
import type { Mat4 } from '@ttotd/formats';
import { GlLayer2D } from './layer2d';
import { SCALE_COLUMNS, scales } from '../scales.ts';
import { CRACK_RANGE, damage, DAMAGE_PERIOD } from '../damage.ts';
import { ripples } from '../water.ts';

const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
uniform mat4 uWorld, uView, uProj;
uniform bool uLit;
// Direct3D 7 fixed-function lighting (one directional light, as light_setup_single sets up)
uniform vec3 uAmbientRS;   // AMBIENT render state
uniform vec3 uLd, uLs, uLa; // light diffuse / specular / ambient
uniform vec3 uToLight;     // world-space direction towards the light
uniform vec3 uEye;         // world-space eye (LOCALVIEWER = TRUE, the D3D7 default)
uniform vec3 uColor;       // material diffuse RGB
uniform float uAlpha;      // material diffuse alpha
uniform float uAmbientScale; // material ambient = colour × scale
uniform bool uNormalize;    // unit normals (the word boxes: drawn at a scale the exe does not use)
uniform vec3 uSpecular;
uniform float uPower;
// the second light set (light_setup_multi): up to 8 point / spot lights (type 0 = off)
uniform int uPType[8];
uniform vec3 uPPos[8], uPDir[8], uPDiff[8], uPAtt[8];
uniform float uPRange[8];
uniform float uEnvUp;    // -1: in a picture taken upside down (captureScenery)
uniform bool uEnv;        // FUN_004c2e90: the texture coordinates from the normal in the view (chrome)
uniform vec4 uUVX;        // the texture coordinates scaled and moved (models whose vertex UVs the exe rewrites)
out vec4 vDiffuse;
flat out vec4 vDiffuseFlat;
out vec3 vSpec;
flat out vec3 vSpecFlat;
out vec2 vUV;
out float vW;
#ifdef METAL
layout(location=3) in float aOpen;
out vec3 vNormal, vPos, vAt;
out float vOpen;
#endif
void main() {
  vec4 wp = uWorld * vec4(aPos, 1.0);
  vec4 clip = uProj * (uView * wp);
  gl_Position = vec4(clip.xy, clip.z * 2.0 - clip.w, clip.w); // D3D depth [0,1] → GL [-1,1]
  vW = clip.w; // eye depth for W-based table fog
#ifdef METAL
  vNormal = transpose(inverse(mat3(uWorld))) * aNormal;
  vPos = wp.xyz;
  vAt = aPos;
  vOpen = aOpen;
#endif
  vUV = aUV * uUVX.xy + uUVX.zw;
  if (uEnv) {
    vec3 en = mat3(uView) * (mat3(uWorld) * aNormal);
    vUV = vec2(1.0 - en.x, 1.0 + en.y * uEnvUp) * 0.5;
  }
  vec4 col = vec4(uColor, uAlpha);
  vec3 spec = vec3(0.0);
  if (uLit) {
    // normals by the inverse-transpose; NORMALIZENORMALS is FALSE, so no renormalisation
    vec3 n = transpose(inverse(mat3(uWorld))) * aNormal;
    if (uNormalize) n = normalize(n);
    vec3 l = normalize(uToLight);
    float ndl = dot(n, l);
    vec3 c = uColor * uAmbientScale * (uAmbientRS + uLa);
    if (ndl > 0.0) {
      c += uColor * uLd * ndl;
      if (uPower > 0.0) {
        vec3 h = normalize(l + normalize(uEye - wp.xyz));
        float ndh = dot(n, h);
        if (ndh > 0.0) spec = uSpecular * uLs * pow(ndh, uPower);
      }
    }
    // point / spot lights (D3D7: attenuation 1 / (a0 + a1·d + a2·d²) inside the range; spots: theta 0.5, phi 1.0,
    // falloff 100 — full inside cos(theta / 2), none outside cos(phi / 2))
    for (int i = 0; i < 8; i++) {
      if (uPType[i] == 0) continue;
      vec3 L = uPPos[i] - wp.xyz;
      float d = length(L);
      if (d > uPRange[i] || d <= 0.0) continue;
      vec3 ld = L / d;
      float att = 1.0 / max(uPAtt[i].x + uPAtt[i].y * d + uPAtt[i].z * d * d, 1e-6);
      if (uPType[i] == 2) {
        float rho = dot(normalize(uPDir[i]), -ld);
        float ct = cos(0.25), cp = cos(0.5);
        if (rho <= cp) continue;
        if (rho < ct) att *= pow((rho - cp) / (ct - cp), 100.0);
      }
      float ndl2 = dot(n, ld);
      if (ndl2 > 0.0) c += uColor * uPDiff[i] * ndl2 * att;
    }
    col = vec4(clamp(c, 0.0, 1.0), uAlpha);
    spec = clamp(spec, 0.0, 1.0);
  }
  vDiffuse = col; vDiffuseFlat = col; vSpec = spec; vSpecFlat = spec;
}`;

const FS = `#version 300 es
precision highp float;
in vec4 vDiffuse;
flat in vec4 vDiffuseFlat;
in vec3 vSpec;
flat in vec3 vSpecFlat;
in vec2 vUV;
in float vW;
uniform sampler2D uTex;
uniform bool uHasTex;
uniform bool uFlat;         // D3DSHADE_FLAT: colour of the triangle's first vertex
uniform bool uAlphaSelect;  // D3DTOP_SELECTARG1 for alpha (texture alpha only)
uniform bool uAlphaTest;    // ALPHAREF 1, ALPHAFUNC GREATEREQUAL
uniform bool uFog;          // FOGENABLE (scene fog on and the mesh allows it)
uniform vec3 uFogColor;
uniform vec2 uFogRange;     // FOGSTART, FOGEND (linear table fog on eye depth)
out vec4 outColor;
void main() {
  vec4 d = uFlat ? vDiffuseFlat : vDiffuse;
  vec3 sp = uFlat ? vSpecFlat : vSpec;
  vec4 t = uHasTex ? texture(uTex, vUV) : vec4(1.0);
  float a = uAlphaSelect ? t.a : t.a * d.a;
  if (uAlphaTest && a * 255.0 < 0.5) discard;
  vec3 c = t.rgb * d.rgb + sp;
  if (uFog) {
    float f = clamp((uFogRange.y - vW) / max(uFogRange.y - uFogRange.x, 1e-6), 0.0, 1.0);
    c = mix(uFogColor, c, f);
  }
  outColor = vec4(c, a);
}`;

/**
 * The opaque meshes' shader: they have no alpha test, and without a discard the GPU can test depth before shading.
 */
const FS_SOLID = FS.replace('  if (uAlphaTest && a * 255.0 < 0.5) discard;\n', '');

/** The texture's light and dark as heights (GLSL; BUMP: how high white stands over black, in the game's units). */
const BUMPED = `float height(vec2 uv) { return dot(texture(uTex, uv).rgb, vec3(0.3, 0.59, 0.11)); }
/** The normal bent by the texture's light and dark as heights (rivets, scratches), less where its texels get small. */
vec3 bumped(vec3 n) {
  vec2 size = vec2(textureSize(uTex, 0)), e = 1.5 / size; // (1.5 texels: smoother than the texture's own grain)
  vec3 px = dFdx(vPos), py = dFdy(vPos);
  vec2 tx = dFdx(vUV) * size, ty = dFdy(vUV) * size;
  vec2 g = 0.333 * vec2(height(vUV + vec2(e.x, 0.0)) - height(vUV - vec2(e.x, 0.0)), height(vUV + vec2(0.0, e.y)) - height(vUV - vec2(0.0, e.y)));
  vec3 a = cross(py, n), b = cross(n, px);
  float det = dot(px, a), texels = max(length(tx), length(ty));
  vec3 slope = sign(det) * (dot(g, tx) * a + dot(g, ty) * b);
  vec3 m = abs(det) * n - BUMP / (1.0 + texels * texels) * slope;
  return dot(m, m) > 0.0 ? normalize(m) : n;
}
`;

/** The cracks in the shiny metal at a place on it (damage.ts): crack, the hot core in it, its light on the metal beside it, and its lips. */
const CRACKED = `const float PERIOD = ${DAMAGE_PERIOD.toFixed(1)}, CRACK_RANGE = ${CRACK_RANGE.toFixed(1)};
void cracked(vec4 shape, vec4 marks, float px, float facing, out float crack, out float core, out float halo, out float lip) {
  // thin, of uneven width, and with gaps; how far off, along the surface (where one runs under it, the solid
  // picture's own distance would make a wide stain)
  float w = uWear, open = smoothstep(0.0, 0.6, w * 1.5 - 0.4 - 0.5 * marks.r), wide = (0.07 + 0.09 * w + 0.04 * min(uGlow, 1.0)) * open * smoothstep(0.36, 0.85, marks.g + 0.12 * open);
  vec2 off = (vec2(shape.a, marks.a) - 0.50196) * CRACK_RANGE * 2.0;
  vec2 slope = clamp(fwidth(off) / px, 0.25, 1.0);
  off = abs(off + (marks.b - 0.5) * 0.3) / slope; // (jagged)
  float d = min(off.x, off.y), there = smoothstep(0.0, 0.04, wide);
  crack = there * (1.0 - smoothstep(wide, wide + px, d));
  // hotter in some places than in others; not where the plate is seen edge-on (its rim would be drawn as a line)
  float heat = there * mix(0.6, 1.0, smoothstep(0.8, 0.4, marks.r)) * smoothstep(0.05, 0.4, facing);
  core = heat * (1.0 - smoothstep(0.0, wide + px, d));
  halo = heat * pow(1.0 - min(max(d - wide, 0.0) / 1.2, 1.0), 2.0);
  lip = there * smoothstep(wide, wide + px, d) * (1.0 - smoothstep(wide + px, wide + px + 0.15, d));
}
`;

/**
 * Shiny metal (PolModel.metal: the armour of the Stage 1 boss) — not in the original, which lights the corners only.
 * On top of the game's own colour, for every pixel: the scenery around it (captureScenery; without one, a made-up scene:
 * dark ground, bright horizon, blue sky), two lamps and the light's glint mirrored, tinted by the texture and stronger where it is bright (its dark, rusty places stay
 * dull) and at the outline. The texture also serves as heights (bumped). Its own program, so nothing else pays for it.
 * With the blows it takes (uWear) come scratches, then dents and soot, then dark cracks, each at its place (damage.ts).
 */
const METAL_VS = VS.replace('#version 300 es\n', '#version 300 es\n#define METAL\n');
const METAL_FS = FS_SOLID.replace('out vec4 outColor;\n', `out vec4 outColor;
const float BUMP = 0.09; // how high white stands over black, in the game's units
in vec3 vNormal, vPos;
in vec3 vAt; // the place on the piece
in float vOpen; // 1 free … 0 closed in by other parts (metal.ts)
uniform mat4 uWorld;
uniform float uWear; // 0 new … 1 wrecked
uniform float uGlow; // how hot it is in the cracks
uniform mediump sampler3D uShape, uMarks;
uniform vec3 uEye, uToLight, uLd, uAmbientRS;
uniform samplerCube uCube;  // the scenery around the metal (captureScenery)
uniform bool uHasCube;
uniform vec3 uCubeAt, uBoxMin, uBoxMax; // where it was taken, and the box that stands for its walls
/** The cube map's direction to what r meets from here: a wall of the box, not something endlessly far. */
vec3 toWall(vec3 r) {
  vec3 p = clamp(vPos, uBoxMin + 1.0, uBoxMax - 1.0), d = mix(r, vec3(1e-5), lessThan(abs(r), vec3(1e-5)));
  vec3 m = max((uBoxMin - p) / d, (uBoxMax - p) / d);
  return p + d * min(min(m.x, m.y), m.z) - uCubeAt;
}
/** What is seen in direction r; rough: 0 a clear mirror … 1 a wide blur (the cube map's small copies). */
vec3 mirrored(vec3 r, vec3 light, float rough) {
  vec2 near = mix(vec2(0.86, 0.88), vec2(0.3), rough);
  vec3 lamps = mix(1.0, 0.25, rough) * (vec3(1.0, 0.95, 0.85) * smoothstep(near.x, 0.97, dot(r, vec3(0.64, 0.42, 0.64)))
    + vec3(0.6, 0.75, 1.0) * smoothstep(near.y, 0.98, dot(r, vec3(-0.75, 0.3, -0.59))));
  if (uHasCube) {
    vec3 s = textureLod(uCube, toWall(r), mix(0.7, 4.5, rough)).rgb;
    float b = dot(s, vec3(0.3, 0.59, 0.11));
    s = mix(s, vec3(0.94, 1.0, 1.08) * b, 0.55); // (steel: half of the scenery's colour, and more contrast than it has)
    return s * (0.2 + 1.7 * b) + lamps * light;
  }
  vec3 e = mix(vec3(0.03, 0.025, 0.02), vec3(0.95, 0.9, 0.8), smoothstep(-0.3 - 0.4 * rough, 0.05 + 0.4 * rough, r.y));
  e = mix(e, vec3(0.16, 0.22, 0.34), smoothstep(0.05, 0.45, r.y));
  return (e + lamps) * light;
}
${BUMPED}${CRACKED}vec3 metal(vec3 c, vec3 t) {
  vec3 n = bumped(normalize(vNormal)), v = normalize(uEye - vPos);
  float scratch = 0.0, soot = 0.0, crack = 0.0, lip = 0.0, dull = 0.0, core = 0.0, halo = 0.0;
  if (uWear > 0.0) {
    vec3 at = vAt / PERIOD;
    vec4 shape = texture(uShape, at), marks = texture(uMarks, at);
    float w = uWear, worn = smoothstep(0.0, 0.45, w * 1.35 + 0.35 - marks.r), late = smoothstep(0.1, 1.0, w);
    float px = max(length(fwidth(vAt)), 1e-4); // a pixel's width on the piece
    // scratches: the grain drawn out long and thin, in two directions (from its full size: smaller, it is all grey)
    float g = max(textureLod(uMarks, vec3(dot(at, vec3(0.1, 0.04, 0.05)), dot(at, vec3(-0.5, 1.3, 0.6)), dot(at, vec3(0.6, -0.4, 1.2))), 0.0).b,
      textureLod(uMarks, vec3(dot(at, vec3(0.05, 0.1, -0.06)), dot(at, vec3(1.3, 0.7, 0.3)), dot(at, vec3(0.2, 0.5, 1.4))), 0.0).b);
    scratch = smoothstep(0.0, 0.45, w * 1.35 + 0.6 - marks.r) * smoothstep(0.82, 0.92, g) * (1.0 - smoothstep(0.2, 0.6, px));
    float from = mix(0.72, 0.38, late);
    soot = min(1.0, 2.5 * late) * smoothstep(from, from + 0.3, marks.g);
    cracked(shape, marks, px, dot(normalize(vNormal), v), crack, core, halo, lip);
    n = normalize(n + mat3(uWorld) * (shape.rgb * 2.0 - 1.0) * 1.7 * worn);
    dull = 0.6 * sqrt(w) + 0.2 * worn * late;
    t *= 1.0 - 0.85 * soot;
    c *= (1.0 - 0.8 * soot) * (1.0 - 0.25 * w);
  }
  vec3 r = reflect(-v, n);
  float lum = dot(t, vec3(0.3, 0.59, 0.11));
  float mask = 0.3 + 0.7 * smoothstep(0.03, 0.45, lum);
  // rust (brown: more red than blue) and dirt (dark) are rough, bare steel is smooth
  float rough = max(smoothstep(0.03, 0.17, t.r - t.b), 0.6 * (1.0 - smoothstep(0.05, 0.3, lum)));
  rough = max(rough, max(dull, soot));
  float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  vec3 tint = mix(vec3(1.0), t / max(lum, 0.2), 0.5);
  vec3 light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  float glint = pow(max(dot(r, normalize(uToLight)), 0.0), mix(60.0, 6.0, rough)) * mix(1.0, 0.2, rough);
  float k = mask * (0.55 + 0.35 * edge) * (1.0 - 0.4 * rough);
  // a gap between the plates sees other plates, not the scenery
  float open = smoothstep(0.15, 0.85, vOpen);
  k *= 1.0 - 0.8 * dull;
  vec3 m = c * (1.0 - 0.95 * k) * mix(0.45, 1.0, open) + (mirrored(r, light, rough) * tint * k + glint * mask * 0.8 * light) * mix(0.15, 1.0, open);
  if (uWear > 0.0) {
    m += (scratch * (1.0 - 0.6 * soot) * 0.55 + lip * 0.1) * light * mix(0.3, 1.0, open);
    m *= 1.0 - 0.93 * crack;
    // the hot core: dark red at a crack's sides, orange deeper in it, nearly white at the deepest; and its light on the
    // metal beside it, near it bright, on its bumps (what goes out into the air: spill)
    vec3 deep = mix(vec3(0.6, 0.05, 0.0), vec3(1.0, 0.5, 0.1), smoothstep(0.08, 0.45, core)) + vec3(0.4, 0.5, 0.45) * smoothstep(0.45, 0.95, core);
    m += uGlow * (deep * smoothstep(0.0, 0.25, core) + mix(vec3(1.0, 0.2, 0.02), vec3(1.0, 0.5, 0.15), halo) * halo * (1.0 - crack) * (0.25 + 1.6 * lum));
  }
  return m;
}
`).replace('t.rgb * d.rgb + sp;', 'metal(t.rgb * d.rgb + sp * 0.6, t.rgb);');

/** Only the light in the metal's cracks (black: what hides it), for what spills out of them (Renderer.spill). */
const SPILL_FS = `#version 300 es
precision highp float;
in vec3 vNormal, vPos, vAt;
uniform vec3 uEye;
uniform float uWear, uGlow;
uniform mediump sampler3D uShape, uMarks;
out vec4 outColor;
${CRACKED}void main() {
  outColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (uGlow <= 0.0) return;
  vec3 at = vAt / PERIOD;
  float crack, core, halo, lip;
  cracked(texture(uShape, at), texture(uMarks, at), max(length(fwidth(vAt)), 1e-4), dot(normalize(vNormal), normalize(uEye - vPos)), crack, core, halo, lip);
  outColor.rgb = min(uGlow, 1.0) * core * mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.46, 0.12), core);
}`;
const FLAT_VS = `#version 300 es
out vec2 vUV;
void main() {
  vUV = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(vUV * 2.0 - 1.0, 0.0, 1.0);
}`;
/** The cracks' light drawn out away from uFrom (the middle of him, where the heat is): rays through the air. */
const RAYS_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uFrom, uSize; // uSize: the longest ray, in the picture's own widths and heights
out vec4 outColor;
void main() {
  vec2 way = (uFrom - vUV) / uSize;
  float far = length(way);
  vec2 step = way / max(far, 1e-4) * min(1.0, far) * uSize / 20.0;
  vec3 c = vec3(0.0);
  for (int i = 0; i < 20; i++) c += texture(uTex, vUV + step * (float(i) + 0.5)).rgb * (1.0 - float(i) / 20.0);
  outColor = vec4(c / 5.0, 1.0);
}`;
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uSize; // a step
out vec4 outColor;
void main() {
  vec3 c = vec3(0.0);
  for (int i = -7; i <= 7; i++) c += texture(uTex, vUV + uSize * float(i)).rgb * exp(-float(i * i) / 16.0);
  outColor = vec4(c / 7.09, 1.0);
}`;
const SPILT_FS = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex, uRays;
out vec4 outColor;
void main() {
  // (the soft light only where it is strong, or many cracks together make a fog)
  vec3 soft = texture(uTex, vUV).rgb, rays = texture(uRays, vUV).rgb;
  vec3 c = soft * soft * 2.2 + soft * 0.25 + rays * rays * 1.7 + rays * 0.35;
  outColor = vec4(1.0 - exp(-c), 1.0);
}`;

/**
 * The demon's flesh (PolModel.flesh, web flesh.ts) — not in the original either. Skin: bumps, a damp shine and light around
 * the outline. Wings: the light behind shines through, redder and dimmer at the veins. Face: the skin, and embers in the eye
 * sockets, which no light or shade changes.
 */
const FLESH_FS = FS.replace('out vec4 outColor;\n', `out vec4 outColor;
const float BUMP = 0.06;
in vec3 vNormal, vPos;
uniform vec3 uEye, uToLight, uLd, uAmbientRS;
uniform int uFlesh; // 1 skin, 2 wing, 3 face
${BUMPED}
float ember(vec2 at) {
  vec2 d = (fract(vUV) - at) / vec2(0.06, 0.045);
  return exp(-dot(d, d));
}
vec3 flesh(vec3 c, vec3 t) {
  vec3 n = normalize(vNormal), v = normalize(uEye - vPos), l = normalize(uToLight);
  vec3 light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  float lum = dot(t, vec3(0.3, 0.59, 0.11));
  if (uFlesh == 2) {
    if (dot(n, v) < 0.0) n = -n;
    // the light from behind, most when looking towards it; and the sky's, seen from below
    float through = 0.7 * max(-dot(n, l), 0.0) + 0.8 * pow(max(-dot(v, l), 0.0), 3.0) + 0.3 * smoothstep(0.0, 0.6, -v.y);
    float skin = 1.0 - 0.75 * smoothstep(0.3, 0.6, lum); // the veins are thick
    return c + light * vec3(1.0, 0.27, 0.12) * through * skin * (0.15 + 1.6 * lum);
  }
  vec3 b = bumped(n), h = normalize(l + v);
  float wet = 0.25 + 0.75 * smoothstep(0.04, 0.4, lum), up = 0.5 + 0.5 * n.y;
  float shine = pow(max(dot(b, h), 0.0), 45.0) * step(0.0, dot(n, l));
  float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  c += light * (shine * wet * 0.5 * vec3(1.0, 0.92, 0.9) + edge * (0.12 + 0.3 * up) * vec3(0.85, 0.6, 0.65));
  if (uFlesh == 3) {
    float e = ember(vec2(0.33, 0.49)) + ember(vec2(0.67, 0.49));
    c += vec3(1.3, 0.25, 0.04) * e + vec3(0.4, 0.6, 0.25) * e * e * e;
  }
  return c;
}
`).replace('t.rgb * d.rgb + sp;', 'flesh(t.rgb * d.rgb + sp, t.rgb);');

/**
 * Moving water (PolModel.water) — not in the original either, where the picture at most drifts. The surface is taken as
 * level (some of Stage 2's has normals lying down) and gets ripples: two layers of one picture of slopes (water.ts
 * ripples) sliding across each other. They bend the game's own texture a little, the scenery mirrored (captureScenery,
 * taken as endlessly far) and the light's glint; water mirrors little seen from above and much along the surface.
 */
const WATER_FS = FS_SOLID.replace('out vec4 outColor;\n', `out vec4 outColor;
in vec3 vNormal, vPos;
uniform vec3 uEye, uToLight, uLd, uAmbientRS;
uniform samplerCube uCube;
uniform bool uHasCube;
uniform float uCubeLight; // the light now against that in the cube map
uniform sampler2D uRipples;
uniform vec4 uDrift;      // how far the two layers have slid
vec2 slopes() {
  vec2 a = texture(uRipples, vPos.xz / 75.0 + uDrift.xy).xy, b = texture(uRipples, vPos.zx / 31.0 + uDrift.zw).yx;
  return (a - 0.502) * 0.62 + (b - 0.502) * 0.45;
}
vec3 water(vec3 c, vec2 s) {
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y)), v = normalize(uEye - vPos), r = reflect(-v, n);
  r.y = abs(r.y); // (what would meet the water again)
  vec3 light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  float f = 0.03 + 0.72 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
  vec3 seen = uHasCube ? textureLod(uCube, r, 1.5).rgb * uCubeLight : vec3(0.05, 0.07, 0.11) * light;
  // the scene's light is often level with the water: its glint as from a lamp a little above it
  vec3 l = normalize(uToLight + vec3(0.0, 0.35, 0.0));
  float glint = pow(max(dot(r, l), 0.0), 90.0);
  return c * (1.0 - f) + seen * f + glint * 0.8 * light * vec3(0.8, 0.9, 1.0);
}
`).replace('texture(uTex, vUV)', 'texture(uTex, vUV + bend * 0.12)').replace('  vec4 t = ', '  vec2 bend = slopes();\n  vec4 t = ').replace('t.rgb * d.rgb + sp;', 'water(t.rgb * d.rgb + sp, bend);');

/**
 * Glossy paint and chrome (PolModel.gloss: boats and cars) — not in the original either. The game's own colour stays, and
 * a clear coat over it mirrors the scenery (captureScenery, taken as endlessly far) and two lamps: a little seen straight
 * on, much at a slant, with the light's glint. Chrome mirrors more, tinted by its texture, and its dark parts (tyres) stay dull.
 * Worn steel is dented (bumped), blurs what it mirrors, and its rust and dirt stay dull. Brushed silver blurs too, and keeps its painted shading.
 */
const GLOSS_FS = FS.replace('out vec4 outColor;\n', `out vec4 outColor;
const float BUMP = 0.07;
in vec3 vNormal, vPos;
uniform vec3 uEye, uToLight, uLd, uAmbientRS;
uniform samplerCube uCube;
uniform bool uHasCube;
uniform float uCubeLight;
uniform int uGloss; // 1 paint, 2 chrome, 3 worn steel, 4 brushed silver
${BUMPED}vec3 gloss(vec3 c, vec3 t) {
  vec3 n = normalize(vNormal), v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0) n = uGloss == 4 ? normalize(n - 1.05 * dot(n, v) * v) : -n;
  float rough = 0.0;
  if (uGloss == 3) {
    n = bumped(n);
    rough = max(smoothstep(0.04, 0.2, t.r - t.b), 0.5 * (1.0 - smoothstep(0.05, 0.3, dot(t, vec3(0.3, 0.59, 0.11)))));
  }
  if (uGloss == 4) {
    n = normalize(mix(n, bumped(n), 0.5));
    rough = 0.2;
  }
  vec3 r = reflect(-v, n), light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0), lum = dot(t, vec3(0.3, 0.59, 0.11));
  float blur = 1.0 + 3.0 * rough;
  // (a body mirrors the room very small: as blurred as a pixel is wide, or thin bright lines in it break up into dots)
  if (uGloss == 4) blur = max(blur, log2(64.0 * length(fwidth(r)) + 1.0) + 1.0);
  vec3 seen = uHasCube ? textureLod(uCube, r, blur).rgb * uCubeLight
    : mix(vec3(0.05, 0.045, 0.04), vec3(0.3, 0.34, 0.42), smoothstep(-0.15, 0.25, r.y)) * light;
  seen *= 0.6 + 1.8 * dot(seen, vec3(0.3, 0.59, 0.11)); // (more contrast than the scenery has)
  // the armour's two lamps, and a soft band of sky along what faces up
  seen += light * (vec3(1.0, 0.95, 0.85) * smoothstep(0.8 - 0.5 * rough, 0.97, dot(r, vec3(0.64, 0.42, 0.64)))
    + vec3(0.6, 0.75, 1.0) * smoothstep(0.82 - 0.5 * rough, 0.98, dot(r, vec3(-0.75, 0.3, -0.59)))
    + vec3(0.45, 0.5, 0.6) * smoothstep(0.1, 0.3, r.y) * smoothstep(0.75, 0.4, r.y));
  float glint = pow(max(dot(r, normalize(uToLight)), 0.0), 120.0);
  if (uGloss == 3) {
    float k = (0.25 + 0.75 * smoothstep(0.03, 0.35, lum)) * (0.5 + 0.4 * edge) * (1.0 - 0.55 * rough);
    vec3 tint = mix(vec3(1.0), t / max(lum, 0.2), 0.6);
    vec3 shine = min((seen * 1.3 * tint + pow(max(dot(r, normalize(uToLight)), 0.0), 40.0) * light) * k, 1.0);
    return c * (1.0 - 0.3 * k) + shine * (1.0 - 0.85 * min(c, 1.0)); // (pale rust does not burn out)
  }
  if (uGloss == 4) {
    // darker than the paint, but where it mirrors something bright; the painted muscles stay, what is painted dark stays dull
    float k = smoothstep(0.04, 0.35, lum) * (0.7 + 0.3 * edge), g = max(dot(r, normalize(uToLight)), 0.0);
    vec3 tint = mix(vec3(0.95, 1.0, 1.08), t / max(lum, 0.2), smoothstep(0.02, 0.12, t.r - t.b)); // (bronze stays bronze)
    vec3 shine = seen * tint * (0.7 + 1.1 * lum) + (0.35 * pow(g, 14.0) + 0.8 * pow(g, 90.0)) * light;
    return c * (1.0 - 0.55 * k) + min(shine, 1.1) * k * (1.0 - 0.35 * min(c, 1.0));
  }
  if (uGloss == 2) {
    float k = 0.7 * smoothstep(0.05, 0.4, lum);
    return c * (1.0 - 0.3 * k) + (seen * 1.4 * mix(vec3(1.0), t, 0.4) + glint * light) * k;
  }
  float f = 0.2 + 0.6 * edge;
  // over dark paint in full, over white less: its lines stay readable
  vec3 coat = min(seen * 1.1 * f + glint * 0.6 * light, 1.0);
  return c * (1.0 - 0.35 * f) + coat * (1.0 - 0.8 * min(c, 1.0));
}
`).replace('t.rgb * d.rgb + sp;', 'gloss(t.rgb * d.rgb + sp, t.rgb);');

/**
 * The Stage 3 boss's scales (PolModel.scales, web scales.ts) — not in the original either. The game's own colours and
 * stripes stay; over them lie rows of overlapping scales, wound around a neck and laid on a head from its three sides
 * (by the place on the piece: they do not slide). Each takes the light by its own slope, is dark under its neighbour's end
 * and wet; so are the gums and the tongue (the purple parts of the heads' pictures), and the teeth are glossy.
 */
const SCALES_FS = FS_SOLID.replace('out vec4 outColor;\n', `out vec4 outColor;
in vec3 vNormal, vPos, vAt;
uniform mat4 uWorld;
uniform vec3 uEye, uToLight, uLd, uAmbientRS;
uniform int uScales; // 1 blue neck, 2 blue head, 3 red neck, 4 red head, 5 teeth
uniform sampler2D uScaleMap;
vec3 scaly(vec3 c, vec3 t) {
  vec3 n = normalize(vNormal), v = normalize(uEye - vPos), l = normalize(uToLight), b = n;
  vec3 light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  float lum = dot(t, vec3(0.3, 0.59, 0.11)), wet = 0.0, gum = 0.0, open = 1.0;
  if (uScales == 5) wet = 0.5 + 0.5 * smoothstep(0.2, 0.7, lum);
  else {
    bool blue = uScales < 3;
    vec3 o = normalize(n * mat3(uWorld)), slope; // (the piece's own directions; x runs along the neck, to the head)
    float wide = uScales == 1 ? 1.57 : uScales == 2 ? 1.3 : uScales == 3 ? 0.98 : 0.8; // a scale's width, in the game's units
    vec4 s;
    if (uScales == 1 || uScales == 3) {
      float r = max(length(vAt.yz), 0.05), turns = (blue ? 12.0 : 16.0) / ${SCALE_COLUMNS.toFixed(1)}, k = 1.0 / (wide * ${SCALE_COLUMNS.toFixed(1)});
      vec3 round = vec3(0.0, -vAt.z, vAt.y) / r, dx = dFdx(vAt), dy = dFdy(vAt);
      float a = turns / (6.2831853 * r);
      s = textureGrad(uScaleMap, vec2(atan(vAt.z, vAt.y) / 6.2831853 * turns, vAt.x * k), vec2(dot(dx, round) * a, dx.x * k), vec2(dot(dy, round) * a, dy.x * k));
      slope = (s.r * 2.0 - 1.0039) * round + vec3(s.g * 2.0 - 1.0039, 0.0, 0.0);
    } else {
      vec3 w = o * o, at = vAt / (wide * ${SCALE_COLUMNS.toFixed(1)});
      w *= w * w;
      w *= w;
      w /= w.x + w.y + w.z;
      vec4 X = texture(uScaleMap, at.zy), Y = texture(uScaleMap, at.zx), Z = texture(uScaleMap, at.yx);
      s = X * w.x + Y * w.y + Z * w.z;
      X = X * 2.0 - 1.0039, Y = Y * 2.0 - 1.0039, Z = Z * 2.0 - 1.0039;
      slope = vec3(0.0, X.g, X.r) * w.x + vec3(Y.g, 0.0, Y.r) * w.y + vec3(Z.g, Z.r, 0.0) * w.z;
      gum = smoothstep(0.12, 0.3, (min(t.r, t.b) - t.g) / (max(t.r, t.b) + 0.03));
    }
    slope *= 1.0 - gum;
    b = normalize(mat3(uWorld) * normalize(o - 1.2 * (slope - o * dot(slope, o))));
    // the blue one's painted pattern is as strong as the scales: half of it
    if (blue) c *= mix(1.0, clamp(0.27 / (lum + 0.02), 0.5, 2.5), 0.5 * (1.0 - gum));
    // the light on the corners, moved to the scale's own slope; and from above and the front, where the lamp does not reach
    float was = 0.35 + max(dot(n, l), 0.0), now = 0.35 + max(dot(b, l), 0.0);
    c *= clamp(now / was, 0.4, 1.6) * clamp(1.0 + 0.9 * (b.y - n.y) + 0.9 * (dot(b, v) - dot(n, v)), 0.35, 1.6);
    open = mix(s.b, 1.0, 0.8 * gum);
    c *= mix(0.1, 1.0, open) * mix((blue ? 0.95 : 0.85) + 0.4 * s.a, 1.0, gum);
    wet = mix(0.3 + 0.25 * smoothstep(0.05, 0.4, lum), 0.4 + 1.2 * smoothstep(0.03, 0.3, lum), gum);
  }
  // wet: the lamp's glint, and a cold light from above behind the player on every slope that faces it
  float shine = pow(max(dot(b, normalize(l + v)), 0.0), 60.0) * step(0.0, dot(n, l));
  float sky = pow(max(dot(b, normalize(v + vec3(0.0, 0.9, 0.0))), 0.0), 22.0);
  float edge = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  c += light * open * (wet * (0.8 * shine * vec3(1.0, 0.97, 0.9) + 0.35 * sky * vec3(0.75, 0.88, 1.0)) + edge * (0.1 + 0.2 * (0.5 + 0.5 * b.y)) * vec3(0.55, 0.75, 1.0));
  return c;
}
`).replace('t.rgb * d.rgb + sp;', 'scaly(t.rgb * (d.rgb + sp * 0.2), t.rgb);');

/**
 * The Stage 6 boss's glass (PolModel.glass, web glass.ts) — not in the original either, which puts one picture of a blue
 * sky on him. He mirrors what is around him (captureScenery, always anew: game.ts mirrorGlass), most at his outline; through his
 * body is seen what has been drawn behind it (grabScene), bent by its slope, a little more in blue than in red; through his
 * balls, solid, the scenery bent. Nothing of the original's picture stays, and his heart glows and lights the glass around it.
 */
const GLASS_FS = FS.replace('out vec4 outColor;\n', `out vec4 outColor;
in vec3 vNormal, vPos;
uniform mat4 uView, uProj;
uniform vec3 uEye, uLd, uAmbientRS, uToLight;
uniform samplerCube uCube;
uniform bool uHasCube;
uniform float uCubeLight;
uniform vec3 uCubeAt, uBoxMin; // where the cube map was taken, and (y) how high the floor is
uniform sampler2D uScene;
uniform vec2 uSceneSize; // 0: no picture of what is behind
uniform vec4 uHeart;     // where his heart is, and how strongly it glows
uniform int uGlass;      // 1 see-through, 2 solid, 3 the heart
float cover = 1.0;
vec3 around(vec3 r, float blur) {
  // the floor is met where it really is, under him; all else is taken as endlessly far
  if (r.y < -1e-3 && uBoxMin.y < vPos.y) r = vPos + r * ((uBoxMin.y - vPos.y) / r.y) - uCubeAt;
  vec3 c = uHasCube ? textureLod(uCube, r, blur).rgb * uCubeLight : mix(vec3(0.03, 0.035, 0.05), vec3(0.2, 0.26, 0.38), smoothstep(-0.2, 0.5, r.y));
  return c;
}
vec3 glass(vec3 t) {
  vec3 n = normalize(vNormal), v = normalize(uEye - vPos), light = clamp(uLd + uAmbientRS, 0.0, 1.0);
  const vec3 PINK = vec3(1.0, 0.24, 0.5);
  if (uGlass == 3) {
    float f = clamp(abs(dot(n, v)), 0.0, 1.0);
    return t * (0.9 + 0.9 * uHeart.w) + PINK * uHeart.w * (0.25 + 0.5 * f * f) + vec3(1.0, 0.75, 0.8) * uHeart.w * 0.45 * pow(f, 6.0);
  }
  if (dot(n, v) < 0.0) n = -n;
  vec3 r = reflect(-v, n);
  float facing = clamp(dot(n, v), 0.0, 1.0), edge = pow(1.0 - facing, 3.0), blur = log2(float(textureSize(uCube, 0).x) * 0.4 * length(fwidth(r)) + 1.0);
  vec3 seen = around(r, blur + (uGlass == 1 ? 1.2 : 0.3));
  // what glitters on cut glass: a cold light over the player's shoulder and one from the side, seen in the view (they stay as he turns)
  vec3 rv = mat3(uView) * r;
  float glint = 0.6 * smoothstep(0.9, 0.99, dot(rv, normalize(vec3(-0.45, 0.6, -0.66)))) + 0.4 * smoothstep(0.92, 0.99, dot(rv, normalize(vec3(0.75, 0.25, -0.6))));
  vec3 through;
  if (uGlass == 1 && uSceneSize.x > 0.0) {
    vec2 at = gl_FragCoord.xy / uSceneSize, bend = (uProj * vec4(-(mat3(uView) * n).xy * (0.35 + 0.9 * edge), 0.0, 0.0)).xy * 0.5 / vW;
    through = vec3(texture(uScene, at + bend * 0.9).r, texture(uScene, at + bend).g, texture(uScene, at + bend * 1.1).b);
  } else through = vec3(around(refract(-v, n, 0.7), blur).r, around(refract(-v, n, 0.67), blur).g, around(refract(-v, n, 0.64), blur).b);
  // his heart is seen well through the glass before it
  vec3 h = uHeart.xyz - vPos;
  float past = dot(h, -v), clear = uGlass == 1 && uHeart.w > 0.0 ? (1.0 - smoothstep(1.0, 2.2, length(h + v * past))) * smoothstep(0.0, 0.8, past) : 0.0;
  // a mirror first, and glass only a little
  float f = ((uGlass == 1 ? 0.72 : 0.85) + (uGlass == 1 ? 0.28 : 0.15) * edge) * (1.0 - 0.6 * clear);
  // what he mirrors is what is really around him now, not the original's painted sky; with the light and contrast of that
  // picture, which make it chrome: the night sky deep blue above and bright at the horizon, its clouds pale, the floor dark
  float bright = dot(seen, vec3(0.3, 0.59, 0.11)), up = clamp(r.y, 0.0, 1.0), down = clamp(-r.y, 0.0, 1.0);
  float cloud = smoothstep(0.085, 0.19, bright);
  vec3 above = seen * vec3(0.8, 0.95, 1.45) + vec3(0.02, 0.05, 0.14) * pow(1.0 - up, 3.0)
    + cloud * vec3(0.3, 0.41, 0.58) * (0.3 + 0.7 * (1.0 - up)) + pow(1.0 - up, 20.0) * vec3(0.66, 0.8, 0.95);
  vec3 below = seen * mix(0.5, 1.35, smoothstep(0.1, 0.36, bright)) * (0.55 + 0.75 * pow(1.0 - down, 3.0)) + pow(1.0 - down, 24.0) * vec3(0.4, 0.48, 0.56);
  vec3 mirror = mix(below, above, smoothstep(-0.02, 0.02, r.y)) * light;
  mirror *= (uGlass == 1 ? 0.4 : 1.0) + (uGlass == 1 ? 0.85 : 0.35) * smoothstep(0.08, 0.6, dot(mirror, vec3(0.3, 0.59, 0.11)));
  // (some of what is seen through is what is drawn already, unbent: his other arm behind this one)
  float open = uGlass == 1 && uSceneSize.x > 0.0 ? 0.5 * (1.0 - f) : 0.0;
  cover = 1.0 - open;
  vec3 c = through * vec3(0.7, 0.82, 1.0) * (1.0 - f - open) + mirror * f + (0.28 * edge * vec3(0.45, 0.65, 1.0) + 1.1 * glint * vec3(0.8, 0.9, 1.0)) * light;
  float d2 = dot(h, h), side = 0.5 + 0.5 * abs(dot(n, h)) * inversesqrt(max(d2, 1e-4));
  c += PINK * uHeart.w * (side * (0.2 + 0.5 * (1.0 - facing)) / (1.0 + 0.6 * d2));
  return mix(c, 0.75 + (c - 0.75) * 0.35, step(0.75, c)); // (never all white)
}
`).replace('vec3 c = t.rgb * d.rgb + sp;', 'vec3 c = glass(t.rgb);').replace('c = mix(uFogColor, c, f);', 'c = mix(uFogColor * cover, c, f);').replace('outColor = vec4(c, a);', 'outColor = vec4(c, cover) * uAlpha;').replace('uniform bool uHasTex;', 'uniform bool uHasTex;\nuniform float uAlpha;')
  .replace('  if (uAlphaTest && a * 255.0 < 0.5) discard;\n', '');

/** Which of Renderer.progs draws a mesh; `solid`: in the opaque pass. */
const programOf = (m: GpuMesh, o: DrawOptions, solid: boolean) => (o.spill ? 8 : o.lit && m.glass && !o.plain ? 7 : o.lit && m.metal ? 2 : o.lit && m.flesh ? 3 : o.lit && m.water && o.waterTime !== undefined ? 4 : o.lit && m.gloss ? 5 : o.lit && m.scales && solid ? 6 : solid ? 1 : 0);

/** How bright a lighting is, for the water's mirrored scenery. */
const brightness = (l: D3DLighting = DEFAULT_LIGHTING) => Math.max(0.05, l.ambient[1]! + l.lightDiffuse[1]!);

const CUBE_SIZE = 128;
type V3 = readonly [number, number, number];
/** A cube map's faces (+x, −x, +y, −y, +z, −z): where its picture's right, up (the texture's t) and forward point. */
const CUBE_FACES: readonly (readonly [V3, V3, V3])[] = [
  [[0, 0, -1], [0, -1, 0], [1, 0, 0]], [[0, 0, 1], [0, -1, 0], [-1, 0, 0]],
  [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
  [[1, 0, 0], [0, -1, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],
];

const DEFAULT_LIGHTING = d3dLighting(DEFAULT_SCENE_LIGHT);

export interface TextureSource {
  /** RGBA8 texels in the exe's memory order (row 0 first), or undefined if unavailable. */
  get(index: number): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer> } | undefined;
  /** The same as the game stores it, 16 bits a texel in OpenGL's bit order: used for the GPU when there is one (half the memory). */
  get16?(index: number): { width: number; height: number; texels: Uint16Array<ArrayBuffer>; layout: '565' | '5551' | '4444' } | undefined;
  key: string;
}

interface GpuPrim {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
  count: number;
  list: boolean;
  cull: number;
  smooth: boolean;
  env: boolean;
}
interface GpuMesh {
  state: MeshState;
  texture: number;
  color: [number, number, number];
  alpha: number;
  ambientScale: number;
  specular: [number, number, number];
  power: number;
  /** Mesh centre from the file (model space): the exe means to sort translucent draws by its view depth, see hasTranslucent. */
  center: [number, number, number];
  /** Drawn as the demon's flesh (FLESH_FS): its kind, else 0. */
  flesh: number;
  /** Drawn as glossy paint, chrome, worn steel or silver (GLOSS_FS): which, else 0. */
  gloss: number;
  /** Drawn as the Stage 3 boss's scales or teeth (SCALES_FS): which, else 0. */
  scales: number;
  /** Drawn as the Stage 6 boss's glass (GLASS_FS): which kind, else 0. */
  glass: number;
  /** Drawn with the metal program (METAL_FS). */
  metal: boolean;
  /** Drawn with the water program (WATER_FS), given a waterTime. */
  water: boolean;
  prims: GpuPrim[];
}
export interface GpuModel {
  meshes: GpuMesh[];
  dispose(): void;
}

export interface DrawOptions {
  world: Mat4;
  view: Mat4;
  proj: Mat4;
  lit: boolean;
  culling: boolean;
  /** Direct3D lighting/fog state (see @ttotd/formats scenelight); defaults to the exe's reset values. */
  lighting?: D3DLighting;
  /** World-space eye (for specular and fog depth). */
  eye?: [number, number, number];
  fog?: { color: [number, number, number] } | false;
  /** Replace every mesh's material colour (the exe's per-model colour override, FUN_00489140). */
  colorOverride?: [number, number, number];
  /**
   * Which meshes to draw. The game draws every model's opaque meshes first and defers all translucent
   * meshes to one pass after (model_draw / model_draw_deferred); draw 'opaque' for everything, then
   * 'translucent'. Default: both, model by model (fine for single-model views).
   */
  pass?: 'opaque' | 'translucent';
  /** Faded draw (FUN_004c2de0): the material alpha times this, every mesh blended (in the translucent pass). */
  alphaScale?: number;
  /** Texture coordinates × (su, sv) + (ou, ov) (FUN_00458af0 / FUN_00458ce0 rewrite some models' UVs). */
  uvTransform?: [number, number, number, number];
  /**
   * Unit normals. The word boxes are placed through a ×0.1 scale the exe does not have (game view space at a tenth);
   * without this their normals grow ×10 and the danger colour saturates to yellow.
   */
  normalizeNormals?: boolean;
  /** Seconds the water has moved; without it, it is the original's still picture. */
  waterTime?: number;
  /** How worn the shiny metal is, and how hot in its cracks (DrawItem.wear, glow). */
  wear?: number;
  glow?: number;
  /** Glass as the original draws it: how it is seen in what mirrors it. */
  plain?: boolean;
  /** Only the light in its cracks (Renderer.spill). */
  spill?: boolean;
  /** The Stage 6 boss's heart: its place, and how strongly it glows (glass.ts). */
  heart?: [number, number, number, number];
  /** Seen the other way round (captureScenery's faces): the winding of what is culled turns over. */
  mirrored?: boolean;
}

/**
 * Whether a model goes into the exe's deferred pass (model_draw). Its sort key DAT_0087a6b4 is meant to be the largest
 * view depth of the translucent meshes' centres, but it starts at +FLT_MAX (@004c07a9, 0x7f7fffff) and is only ever
 * raised: every key is equal, and model_draw_deferred draws a group in the order the models came. (Its qsort also moves
 * one or a few entries among the equals; not ported.)
 */
export function hasTranslucent(model: GpuModel): boolean {
  return model.meshes.some((m) => !m.state.opaque);
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  /** [0] the translucent meshes' program (FS), [1] the opaque ones' (FS_SOLID), [2] shiny metal's (METAL_FS), [3] the demon's (FLESH_FS), [4] the water's (WATER_FS), [5] glossy paint's (GLOSS_FS), [6] the Stage 3 boss's scales' (SCALES_FS), [7] the Stage 6 boss's glass (GLASS_FS), [8] the light in the metal's cracks alone (SPILL_FS), each with its uniforms. */
  private readonly progs: { prog: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }[];
  /** The uniforms of the program in use. */
  private u: Record<string, WebGLUniformLocation | null> = {};
  private textures = new Map<string, WebGLTexture | null>();
  private samplers = new Map<string, WebGLSampler>();
  readonly canvas: HTMLCanvasElement;
  private markerProg?: WebGLProgram;
  private markerVao?: WebGLVertexArrayObject;
  private markerU: Record<string, WebGLUniformLocation | null> = {};
  private markerCount = 0;
  /**
   * Values the main program's uniforms already hold, and the GL state draw() last set: each is sent only when it
   * changes. A frame is ~140 model draws of ~6 meshes, and resending every uniform and state each time came to ~21,000
   * WebGL calls a frame — cheap on a desktop, but on an old phone the calls themselves were most of the frame time.
   * Uniforms belong to the program (only draw() sets them); `st` is reset wherever other code changes GL state.
   */
  private readonly uVec = new Map<WebGLUniformLocation, Float64Array>();
  private readonly uNum = new Map<WebGLUniformLocation, number>();
  private st: { prog?: number; depthTest?: boolean; depthFunc?: number; depthMask?: boolean; blend?: boolean; src?: number; dst?: number; cull?: boolean; front?: number; tex?: WebGLTexture | null; sampler?: WebGLSampler; vao?: WebGLVertexArrayObject | null } = {};
  private readonly pTypes = new Int32Array(8);
  private readonly pPos = new Float32Array(24);
  private readonly pDir = new Float32Array(24);
  private readonly pDiff = new Float32Array(24);
  private readonly pAtt = new Float32Array(24);
  private readonly pRange = new Float32Array(8);
  private readonly fogRange = new Float32Array(2);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // No destination alpha, like the game's 16-bit back buffer (DESTALPHA reads as 1).
    // (preserveDrawingBuffer stays off: it costs a copy of every frame. So each frame starts with clear(), and the picture
    // can only be read back in the animation frame that drew it.)
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    gl.vertexAttrib1f(3, 1); // aOpen where a mesh has none
    this.progs = [[VS, FS], [VS, FS_SOLID], [METAL_VS, METAL_FS], [METAL_VS, FLESH_FS], [METAL_VS, WATER_FS], [METAL_VS, GLOSS_FS], [METAL_VS, SCALES_FS], [METAL_VS, GLASS_FS], [METAL_VS, SPILL_FS]].map(([vs, fs]) => {
      const prog = this.link(vs!, fs!), u: Record<string, WebGLUniformLocation | null> = {};
      for (const n of ['uWorld', 'uView', 'uProj', 'uLit', 'uAmbientRS', 'uLd', 'uLs', 'uLa', 'uToLight', 'uEye', 'uColor', 'uAlpha', 'uAmbientScale', 'uNormalize', 'uSpecular', 'uPower',
        'uTex', 'uHasTex', 'uFlat', 'uAlphaSelect', 'uAlphaTest', 'uFog', 'uFogColor', 'uFogRange', 'uUVX', 'uEnv', 'uEnvUp', 'uFlesh', 'uGloss', 'uGlass', 'uScene', 'uSceneSize', 'uHeart', 'uCube', 'uHasCube', 'uCubeAt', 'uBoxMin', 'uBoxMax', 'uCubeLight', 'uRipples', 'uDrift', 'uWear', 'uGlow', 'uShape', 'uMarks', 'uScales', 'uScaleMap']) {
        u[n] = gl.getUniformLocation(prog, n);
      }
      for (const n of ['uPType', 'uPPos', 'uPDir', 'uPDiff', 'uPAtt', 'uPRange']) u[n] = gl.getUniformLocation(prog, n + '[0]');
      // the cube map's unit, before any draw: two kinds of texture on one unit are an error
      if (u.uCube) gl.useProgram(prog), gl.uniform1i(u.uCube, 1);
      if (u.uRipples) gl.uniform1i(u.uRipples, 2);
      if (u.uShape) gl.useProgram(prog), gl.uniform1i(u.uShape, 3);
      if (u.uMarks) gl.uniform1i(u.uMarks, 4);
      if (u.uScaleMap) gl.useProgram(prog), gl.uniform1i(u.uScaleMap, 5);
      if (u.uScene) gl.useProgram(prog), gl.uniform1i(u.uScene, 6);
      return { prog, u };
    });
  }

  private link(vs: string, fs: string) {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
    return p;
  }

  /**
   * Upload models. Each mesh's primitives are batched per cull mode into one triangle list:
   * strip triangle i uses (i, i+1, i+2) for even i and (i+1, i, i+2) for odd i — the same winding
   * D3D and GL give strips — so the result draws identically with far fewer draw calls.
   */
  upload(models: PolModel[]): GpuModel {
    const gl = this.gl;
    const bufs: WebGLBuffer[] = [];
    const vaos: WebGLVertexArrayObject[] = [];
    const meshes: GpuMesh[] = [];
    for (const m of models) {
      for (const mesh of m.meshes) {
        // Batch per (cull mode, shade mode) into triangle lists. Each triangle keeps D3D's winding and
        // is rotated so D3D's *first* vertex (the flat-shading colour source) is last — GL's provoking
        // vertex. Strip triangle i is (i, i+1, i+2) for even i and (i, i+2, i+1) for odd i.
        const groups = new Map<string, { cull: number; smooth: boolean; env: boolean; data: number[]; open: number[] }>();
        for (const p of mesh.prims) {
          const cull = CULL_TABLE[p.cull]!;
          const env = !!m.envMap && (p.flags & 0x100) !== 0;
          const key = `${cull}|${p.smooth}|${env}`;
          let g = groups.get(key);
          if (!g) groups.set(key, (g = { cull, smooth: p.smooth, env, data: [], open: [] }));
          const out = g.data, free = g.open;
          const v = p.vertices, n = v.length / 8;
          const push = (i: number) => { for (let c = 0; c < 8; c++) out.push(v[i * 8 + c]!); free.push(p.open?.[i] ?? 1); };
          const tri = (a: number, b: number, c: number) => { push(b); push(c); push(a); };
          if (p.list) for (let i = 0; i + 2 < n; i += 3) tri(i, i + 1, i + 2);
          else for (let i = 0; i + 2 < n; i++) {
            if (i & 1) tri(i, i + 2, i + 1); else tri(i, i + 1, i + 2);
          }
        }
        const prims: GpuPrim[] = [];
        for (const { cull, smooth, env, data, open } of groups.values()) {
          if (!data.length) continue;
          const vao = gl.createVertexArray()!;
          const buf = gl.createBuffer()!;
          gl.bindVertexArray(vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 32, 12);
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 32, 24);
          bufs.push(buf);
          if (open.some((x) => x < 1)) { // (without: the constant 1 set at the start)
            const shade = gl.createBuffer()!;
            gl.bindBuffer(gl.ARRAY_BUFFER, shade);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(open), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(3);
            gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, 0);
            bufs.push(shade);
          }
          vaos.push(vao);
          prims.push({ vao, buf, count: data.length / 8, list: true, cull, smooth, env });
        }
        meshes.push({
          state: meshState(mesh),
          texture: mesh.texture,
          color: mesh.color,
          alpha: mesh.alpha,
          ambientScale: mesh.ambientScale,
          specular: mesh.specular,
          power: mesh.specularPower > 0 ? 1 << mesh.specularPower : 0,
          center: mesh.center,
          metal: !!m.metal?.includes(mesh.texture),
          water: !!m.water?.includes(mesh.texture),
          flesh: m.flesh?.[mesh.texture] ?? 0,
          gloss: m.gloss?.[mesh.texture] ?? 0,
          scales: m.scales?.[mesh.texture] ?? 0,
          glass: m.glass?.[mesh.texture] ?? 0,
          prims,
        });
      }
    }
    gl.bindVertexArray(null);
    this.st.vao = null;
    if (!this.damaged && meshes.some((m) => m.metal)) this.loadDamage();
    if (!this.scaled && meshes.some((m) => m.scales)) this.loadScales();
    return {
      meshes,
      dispose: () => {
        bufs.forEach((b) => gl.deleteBuffer(b));
        vaos.forEach((v) => gl.deleteVertexArray(v));
        this.st.vao = undefined;
      },
    };
  }

  private texture(src: TextureSource, index: number): WebGLTexture | null {
    const key = `${src.key}#${index}`;
    if (this.textures.has(key)) return this.textures.get(key)!;
    const gl = this.gl;
    const t16 = src.get16?.(index), t = t16 ?? src.get(index);
    let tex: WebGLTexture | null = null;
    if (t) {
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, (this.st.tex = tex));
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      // Rows uploaded unchanged: v = 0 is the first row, exactly as in the D3D surface.
      if ('rgba' in t) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.width, t.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, t.rgba);
      else {
        const [internal, format, type] = t.layout === '565' ? [gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5]
          : t.layout === '5551' ? [gl.RGB5_A1, gl.RGBA, gl.UNSIGNED_SHORT_5_5_5_1] : [gl.RGBA4, gl.RGBA, gl.UNSIGNED_SHORT_4_4_4_4];
        gl.texImage2D(gl.TEXTURE_2D, 0, internal, t.width, t.height, 0, format, type, t.texels);
      }
    }
    this.textures.set(key, tex);
    return tex;
  }

  private sampler(s: MeshState): WebGLSampler {
    const key = `${s.addressU}/${s.addressV}/${s.linear}`;
    let sm = this.samplers.get(key);
    if (!sm) {
      const gl = this.gl;
      const wrap = (a: number) => (a === 2 ? gl.MIRRORED_REPEAT : a === 3 ? gl.CLAMP_TO_EDGE : gl.REPEAT);
      sm = gl.createSampler()!;
      gl.samplerParameteri(sm, gl.TEXTURE_WRAP_S, wrap(s.addressU));
      gl.samplerParameteri(sm, gl.TEXTURE_WRAP_T, wrap(s.addressV));
      const f = s.linear ? gl.LINEAR : gl.NEAREST;
      gl.samplerParameteri(sm, gl.TEXTURE_MIN_FILTER, f);
      gl.samplerParameteri(sm, gl.TEXTURE_MAG_FILTER, f);
      this.samplers.set(key, sm);
    }
    return sm;
  }

  /** Whether uniform `l` already holds `v` (recording `v` if not). */
  private holds(l: WebGLUniformLocation, v: ArrayLike<number>): boolean {
    let c = this.uVec.get(l);
    if (c && c.length === v.length) {
      let i = 0;
      while (i < v.length && c[i] === v[i]) i++;
      if (i === v.length) return true;
    } else this.uVec.set(l, (c = new Float64Array(v.length)));
    c.set(v);
    return false;
  }
  private setI(n: string, v: number) {
    const l = this.u[n];
    if (l && this.uNum.get(l) !== v) this.uNum.set(l, v), this.gl.uniform1i(l, v);
  }
  private setF(n: string, v: number) {
    const l = this.u[n];
    if (l && this.uNum.get(l) !== v) this.uNum.set(l, v), this.gl.uniform1f(l, v);
  }
  private setV(n: string, v: Float32List, f: 'uniform3fv' | 'uniform4fv' | 'uniform2fv' | 'uniform1fv') {
    const l = this.u[n];
    if (l && !this.holds(l, v)) this.gl[f](l, v);
  }
  private setIV(n: string, v: Int32Array) {
    const l = this.u[n];
    if (l && !this.holds(l, v)) this.gl.uniform1iv(l, v);
  }
  private setM(n: string, v: Float32List) {
    const l = this.u[n];
    if (l && !this.holds(l, v)) this.gl.uniformMatrix4fv(l, false, v);
  }
  private depthMask(on: boolean) {
    if (this.st.depthMask !== on) this.gl.depthMask((this.st.depthMask = on));
  }

  /** The scenery as the shiny metal mirrors it: a cube map on texture unit 1. */
  private cube?: { tex: WebGLTexture; fbo: WebGLFramebuffer; depth: WebGLRenderbuffer; at: V3; box: { min: V3; max: V3 }; light: number; size: number };

  /**
   * Takes the six pictures of the scenery around `eye` for the shiny metal: `draw` draws it with each face's view and
   * projection. `faces`: only these are drawn anew; `empty`: the colour where nothing is. `box`: where its walls about are. `like`: a view and projection of the game, for the winding. The canvas is
   * the target again after.
   */
  captureScenery(eye: V3, box: { min: V3; max: V3 }, like: { view: Mat4; proj: Mat4; lighting?: D3DLighting }, draw: (o: { view: Mat4; proj: Mat4; mirrored: boolean }, axes: readonly [V3, V3, V3]) => void, faces?: readonly number[], empty: V3 = [0, 0, 0], size = CUBE_SIZE) {
    const gl = this.gl, S = size;
    if (this.cube && this.cube.size !== S) this.dropScenery();
    let c = this.cube;
    gl.activeTexture(gl.TEXTURE1);
    if (!c) {
      c = this.cube = { tex: gl.createTexture()!, fbo: gl.createFramebuffer()!, depth: gl.createRenderbuffer()!, at: eye, box, light: 1, size: S };
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, c.tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(S) + 1, gl.RGBA8, S, S);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindRenderbuffer(gl.RENDERBUFFER, c.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, S, S);
      gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, c.depth);
    }
    [c.at, c.box, c.light] = [eye, box, brightness(like.lighting)];
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); // (not read while it is drawn to)
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, c.fbo);
    gl.viewport(0, 0, S, S);
    const near = 2, far = 8000, q = far / (far - near);
    const proj: Mat4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, q, 1, 0, 0, -q * near, 0]);
    const v = like.view, P = like.proj;
    const det = v[0]! * (v[5]! * v[10]! - v[6]! * v[9]!) - v[4]! * (v[1]! * v[10]! - v[2]! * v[9]!) + v[8]! * (v[1]! * v[6]! - v[2]! * v[5]!);
    const mirrored = det * P[0]! * P[5]! * P[11]! > 0; // the faces' own is −1
    CUBE_FACES.forEach(([R, U, F], i) => {
      if (faces && !faces.includes(i)) return;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, c.tex, 0);
      this.depthMask(true);
      gl.clearColor(...empty, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const m = new Float32Array(16);
      [R, U, F].forEach((a, r) => {
        for (let k = 0; k < 3; k++) m[r + k * 4] = a[k]!;
        m[r + 12] = -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
      });
      m[15] = 1;
      draw({ view: m, proj, mirrored }, [R, U, F]);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, c.tex);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** The cracks' light by itself, a quarter as wide and high as the canvas, and what is made of it. */
  private light?: { w: number; h: number; tex: WebGLTexture[]; fbo: WebGLFramebuffer[]; depth: WebGLRenderbuffer };
  private flats?: { rays: WebGLProgram; blur: WebGLProgram; spilt: WebGLProgram; vao: WebGLVertexArrayObject };

  /**
   * The light that spills out of the hot cracks of `list` (what is drawn already, all of one figure with its middle at
   * `from`), over the picture: a soft one around each crack, and rays away from his middle, `reach` of the game's units long.
   */
  spill(list: readonly { model: GpuModel; o: DrawOptions }[], from: V3, reach: number) {
    const gl = this.gl, w = Math.max(1, this.canvas.width >> 2), h = Math.max(1, this.canvas.height >> 2), o = list[0]!.o;
    const e = (m: Mat4, r: number, v: readonly number[]) => m[r]! * v[0]! + m[r + 4]! * v[1]! + m[r + 8]! * v[2]! + m[r + 12]!;
    const at = [0, 1, 2].map((r) => e(o.view, r, from)), W = o.proj[11]! * at[2]!;
    if (W < 1) return;
    if (this.light?.w !== w || this.light.h !== h) {
      this.dropLight();
      const l = (this.light = { w, h, tex: [], fbo: [], depth: gl.createRenderbuffer()! } as NonNullable<Renderer['light']>);
      gl.bindRenderbuffer(gl.RENDERBUFFER, l.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      for (let i = 0; i < 3; i++) {
        gl.bindTexture(gl.TEXTURE_2D, (l.tex[i] = gl.createTexture()!));
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, (l.fbo[i] = gl.createFramebuffer()!));
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, l.tex[i]!, 0);
        if (!i) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, l.depth);
      }
    }
    this.flats ??= { rays: this.link(FLAT_VS, RAYS_FS), blur: this.link(FLAT_VS, BLUR_FS), spilt: this.link(FLAT_VS, SPILT_FS), vao: gl.createVertexArray()! };
    const l = this.light!, f = this.flats;
    this.st.tex = undefined;
    gl.viewport(0, 0, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, l.fbo[0]!);
    this.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const { model, o } of list) this.draw(model, undefined, { ...o, pass: 'opaque', spill: true });
    gl.bindVertexArray(f.vao);
    gl.bindSampler(0, null);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    const flat = (prog: WebGLProgram, from: number, to: number | null, size: [number, number], middle?: [number, number]) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to === null ? null : l.fbo[to]!);
      gl.useProgram(prog);
      gl.bindTexture(gl.TEXTURE_2D, l.tex[from]!);
      gl.uniform2f(gl.getUniformLocation(prog, 'uSize'), ...size);
      if (middle) gl.uniform2f(gl.getUniformLocation(prog, 'uFrom'), ...middle);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // a unit of the game there, in the picture's widths and heights
    const ux = Math.abs(o.proj[0]!) / W / 2, uy = Math.abs(o.proj[5]!) / W / 2, step = Math.min(1.8, (reach * 0.2 * uy * h) / 7);
    flat(f.rays, 0, 1, [reach * ux, reach * uy], [(o.proj[0]! * at[0]! / W + 1) / 2, (o.proj[5]! * at[1]! / W + 1) / 2]);
    flat(f.blur, 0, 2, [step / w, 0]);
    flat(f.blur, 2, 0, [0, step / h]);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); // (it lightens what is there, but never past white)
    gl.activeTexture(gl.TEXTURE6);
    const kept = this.behind?.tex ?? null;
    gl.bindTexture(gl.TEXTURE_2D, l.tex[1]!);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(f.spilt);
    gl.uniform1i(gl.getUniformLocation(f.spilt, 'uRays'), 6);
    flat(f.spilt, 0, null, [0, 0]);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, kept);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
    this.st = {}; // its programs and state: draw() sets everything again
  }

  private dropLight() {
    const gl = this.gl, l = this.light;
    if (!l) return;
    l.tex.forEach((t) => gl.deleteTexture(t));
    l.fbo.forEach((f) => gl.deleteFramebuffer(f));
    gl.deleteRenderbuffer(l.depth);
    this.light = undefined;
  }

  /** What has been drawn so far, on texture unit 6, for the glass in front of it; `now`: it is this frame's. */
  private behind?: { tex: WebGLTexture; w: number; h: number; now: boolean };

  /** Keeps what has been drawn around `balls` (in the world) for the glass drawn after it; none: the glass has nothing to show. */
  grabScene(balls: readonly { at: V3; radius: number }[], view: Mat4, proj: Mat4) {
    const gl = this.gl, w = this.canvas.width, h = this.canvas.height;
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    for (const { at: [x, y, z], radius } of balls) {
      const e = (r: number) => view[r]! * x + view[r + 4]! * y + view[r + 8]! * z + view[r + 12]!;
      const X = e(0), Y = e(1), Z = e(2), W = proj[11]! * Z;
      if (W <= -radius) continue;
      if (W <= radius + 1) [x0, y0, x1, y1] = [0, 0, w, h]; // right at the eye
      else {
        const cx = (X * proj[0]! / W + 1) * w / 2, cy = (Y * proj[5]! / W + 1) * h / 2;
        const rx = Math.abs(proj[0]!) * radius / (W - radius) * w / 2, ry = Math.abs(proj[5]!) * radius / (W - radius) * h / 2;
        [x0, y0, x1, y1] = [Math.min(x0, cx - rx), Math.min(y0, cy - ry), Math.max(x1, cx + rx), Math.max(y1, cy + ry)];
      }
    }
    [x0, y0, x1, y1] = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(w, Math.ceil(x1)), Math.min(h, Math.ceil(y1))];
    if (x1 <= x0 || y1 <= y0) {
      if (this.behind) this.behind.now = false;
      return;
    }
    gl.activeTexture(gl.TEXTURE6);
    if (this.behind?.w !== w || this.behind.h !== h) {
      if (this.behind) gl.deleteTexture(this.behind.tex);
      this.behind = { tex: gl.createTexture()!, w, h, now: true };
      gl.bindTexture(gl.TEXTURE_2D, this.behind.tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB8, w, h);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    }
    this.behind.now = true;
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x0, y0, x1 - x0, y1 - y0);
    gl.activeTexture(gl.TEXTURE0);
  }

  private rippled = false;
  /** The ripples' picture on texture unit 2, where nothing else goes. */
  private loadRipples() {
    const gl = this.gl, S = 256;
    this.rippled = true;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, ripples(S));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  }

  private damaged = false;
  /** The marks of blows on the shiny metal, on texture units 3 and 4: made as it is uploaded, not in the middle of a fight. */
  private loadDamage() {
    const gl = this.gl, S = 48;
    this.damaged = true;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const { shape, marks } = damage(S);
    [shape, marks].forEach((texels, i) => {
      gl.activeTexture(gl.TEXTURE3 + i);
      gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, S, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, texels);
      gl.generateMipmap(gl.TEXTURE_3D);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  private scaled = false;
  /** The picture of scales on texture unit 5. */
  private loadScales() {
    const gl = this.gl, S = 256;
    this.scaled = true;
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, scales(S));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** No scenery any more: the metal mirrors its made-up scene again. */
  dropScenery() {
    if (!this.cube) return;
    this.gl.deleteTexture(this.cube.tex);
    this.gl.deleteFramebuffer(this.cube.fbo);
    this.gl.deleteRenderbuffer(this.cube.depth);
    this.cube = undefined;
  }

  private layer?: GlLayer2D;
  /** Flat pictures over what has been drawn (layer2d.ts); `draw` is to use it at once. */
  layer2D(draw: (layer: GlLayer2D) => void) {
    this.layer ??= new GlLayer2D(this.gl, (vs, fs) => this.link(vs, fs));
    this.layer.begin();
    draw(this.layer);
    this.gl.bindVertexArray(null);
    this.st = {}; // its program and state: draw() sets everything again
  }

  /** What is drawn from here on lies in front of everything drawn before. */
  clearDepth() {
    this.depthMask(true);
    this.gl.clear(this.gl.DEPTH_BUFFER_BIT);
  }

  clear(r = 0.15, g = 0.15, b = 0.18) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    this.depthMask(true);
    gl.clearColor(r, g, b, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Program `i` of progs. */
  private use(i: number) {
    if (this.st.prog === i) return;
    this.gl.useProgram(this.progs[i]!.prog);
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.st.prog = i;
    this.u = this.progs[i]!.u;
  }

  private cullState(p: GpuPrim, culling: boolean, mirrored = false) {
    const gl = this.gl, st = this.st;
    const cull = culling && p.cull !== Cull.NONE;
    if (st.cull !== cull) {
      st.cull = cull;
      if (cull) gl.enable(gl.CULL_FACE), gl.cullFace(gl.BACK);
      else gl.disable(gl.CULL_FACE);
    }
    if (cull) {
      // D3DCULL_CCW keeps triangles that are clockwise in D3D screen space. Verified against the
      // exact game pipeline (game view + fixed z-flip view matrix, M7b): that corresponds to GL
      // front = CW, cull BACK (and D3DCULL_CW to front = CCW).
      const front = (p.cull === Cull.CCW) !== mirrored ? gl.CW : gl.CCW;
      if (st.front !== front) gl.frontFace((st.front = front));
    }
  }

  /**
   * The opaque meshes of a scene's models, one by one in order. (A pass for their depths alone before the colours, 7a30989,
   * was meant for slow graphics chips; it draws every mesh twice, and in play the frame rate was lower with it.)
   */
  drawOpaque(list: readonly { model: GpuModel; textures: TextureSource | undefined; o: DrawOptions }[]) {
    for (const { model, textures, o } of list) this.draw(model, textures, { ...o, pass: 'opaque' });
  }

  /** Draw like the game: opaque meshes first with blending off, then translucent ones blended. */
  draw(model: GpuModel, textures: TextureSource | undefined, o: DrawOptions) {
    for (const pass of o.pass === 'opaque' ? [true] : o.pass === 'translucent' ? [false] : [true, false]) {
      if (model.meshes.some((m) => m.state.opaque === pass || (!pass && o.alphaScale !== undefined))) this.drawPass(model, textures, o, pass);
    }
  }

  /** Program `i` in use, with the uniforms all of a model's meshes share. */
  private useFor(i: number, o: DrawOptions) {
    this.use(i);
    this.setM('uWorld', o.world);
    this.setM('uView', o.view);
    this.setM('uProj', o.proj);
    const L = o.lighting ?? DEFAULT_LIGHTING;
    this.setI('uLit', o.lit ? 1 : 0);
    this.setV('uAmbientRS', L.ambient, 'uniform3fv');
    this.setV('uLd', L.lightDiffuse, 'uniform3fv');
    this.setV('uLs', L.lightSpecular, 'uniform3fv');
    this.setV('uLa', L.lightAmbient, 'uniform3fv');
    this.setV('uToLight', L.toLight, 'uniform3fv');
    const P = L.points ?? [];
    const { pTypes: types, pPos: pos, pDir: dir, pDiff: diff, pAtt: att, pRange: range } = this;
    for (const a of [types, pos, dir, diff, att, range]) a.fill(0);
    for (let i = 0; i < Math.min(8, P.length); i++) {
      const q = P[i]!;
      types[i] = q.type;
      pos.set(q.pos, i * 3);
      dir.set(q.dir, i * 3);
      diff.set(q.diffuse, i * 3);
      att.set(q.att, i * 3);
      range[i] = q.range;
    }
    this.setIV('uPType', types);
    this.setV('uPPos', pos, 'uniform3fv');
    this.setV('uPDir', dir, 'uniform3fv');
    this.setV('uPDiff', diff, 'uniform3fv');
    this.setV('uPAtt', att, 'uniform3fv');
    this.setV('uPRange', range, 'uniform1fv');
    this.setV('uUVX', o.uvTransform ?? [1, 1, 0, 0], 'uniform4fv');
    this.setV('uEye', o.eye ?? [0, 0, -1000], 'uniform3fv');
    this.fogRange[0] = L.fogStart;
    this.fogRange[1] = L.fogEnd;
    this.setV('uFogRange', this.fogRange, 'uniform2fv');
    this.setV('uFogColor', o.fog ? o.fog.color : [0, 0, 0], 'uniform3fv');
    this.setI('uTex', 0);
    this.setI('uHasCube', this.cube ? 1 : 0);
    if (this.cube) {
      this.setV('uCubeAt', [...this.cube.at], 'uniform3fv');
      this.setV('uBoxMin', [...this.cube.box.min], 'uniform3fv');
      this.setV('uBoxMax', [...this.cube.box.max], 'uniform3fv');
    }
    this.setI('uNormalize', o.normalizeNormals ? 1 : 0);
    if (i === 4) {
      if (!this.rippled) this.loadRipples();
      const t = o.waterTime ?? 0;
      this.setV('uDrift', [0.021 * t, 0.034 * t, -0.052 * t, 0.037 * t].map((x) => x % 1), 'uniform4fv');
    }
    if (i === 2 || i === 8) this.setF('uWear', o.wear ?? 0), this.setF('uGlow', o.glow ?? 0);
    if (i === 7) {
      this.setV('uHeart', o.heart ?? [0, 0, 0, 0], 'uniform4fv');
      this.setV('uSceneSize', this.behind?.now ? [this.behind.w, this.behind.h] : [0, 0], 'uniform2fv');
    }
    if (i === 4 || i === 5 || i === 7) this.setF('uCubeLight', this.cube ? Math.min(1.5, brightness(L) / this.cube.light) : 1);
  }

  private drawPass(model: GpuModel, textures: TextureSource | undefined, o: DrawOptions, pass: boolean) {
    const gl = this.gl, st = this.st;
    let prog = -1;
    if (!st.depthTest) gl.enable(gl.DEPTH_TEST), (st.depthTest = true);
    for (const m of model.meshes) {
      const faded = o.alphaScale !== undefined;
      if (m.state.opaque !== pass && !(faded && !pass)) continue;
      const i = programOf(m, o, pass);
      if (prog !== i) this.useFor((prog = i), o);
      const s = m.state;
      if (st.blend !== !pass) (st.blend = !pass) ? gl.enable(gl.BLEND) : gl.disable(gl.BLEND);
      const zf = 0x200 + s.zFunc - 1; // D3DCMP_* 1..8 → gl.NEVER..gl.ALWAYS
      if (st.depthFunc !== zf) gl.depthFunc((st.depthFunc = zf));
      this.depthMask(s.zWrite && !faded);
      if (!pass) {
        // faded (model_draw_fade: TSP & 0x3ffff7f | 0x94000080): always alpha blended, the texture's alpha modulated
        const [src, dst] = i === 7 ? [gl.ONE, gl.ONE_MINUS_SRC_ALPHA] : faded ? [gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA] : [glBlend(gl, s.srcBlend), glBlend(gl, s.destBlend)];
        if (st.src !== src || st.dst !== dst) gl.blendFunc((st.src = src), (st.dst = dst));
      }
      const tex = textures && m.texture >= 0 ? this.texture(textures, m.texture) : null;
      if (st.tex !== tex) gl.bindTexture(gl.TEXTURE_2D, (st.tex = tex));
      const sm = this.sampler(s);
      if (st.sampler !== sm) gl.bindSampler(0, (st.sampler = sm));
      this.setI('uHasTex', tex ? 1 : 0);
      this.setI('uAlphaSelect', s.alphaOp === 2 && !faded ? 1 : 0);
      this.setI('uAlphaTest', s.alphaTest ? 1 : 0);
      this.setV('uColor', o.colorOverride ?? m.color, 'uniform3fv');
      this.setF('uAlpha', (i === 7 ? 1 : m.alpha) * (o.alphaScale ?? 1));
      this.setF('uAmbientScale', m.ambientScale);
      this.setV('uSpecular', m.specular, 'uniform3fv');
      this.setF('uPower', m.power);
      if (i === 3) this.setI('uFlesh', m.flesh);
      if (i === 5) this.setI('uGloss', m.gloss);
      if (i === 6) this.setI('uScales', m.scales);
      if (i === 7) this.setI('uGlass', m.glass);
      if (i === 8) this.setF('uGlow', m.metal ? o.glow ?? 0 : 0);
      this.setI('uFog', o.fog && s.fogEnable ? 1 : 0);
      for (const p of m.prims) {
        this.cullState(p, o.culling, o.mirrored);
        this.setI('uFlat', p.smooth ? 0 : 1);
        this.setI('uEnv', p.env ? 1 : 0);
        if (p.env) this.setF('uEnvUp', o.plain ? -1 : 1);
        if (st.vao !== p.vao) gl.bindVertexArray((st.vao = p.vao));
        gl.drawArrays(p.list ? gl.TRIANGLES : gl.TRIANGLE_STRIP, 0, p.count);
      }
    }
    this.depthMask(true);
  }

  private initMarkers() {
    if (this.markerProg) return;
    const gl = this.gl;
    this.markerProg = this.link(MARKER_VS, MARKER_FS);
    for (const n of ['uVP', 'uCenter', 'uSize', 'uColor'])
      this.markerU[n] = gl.getUniformLocation(this.markerProg, n);
    // Diamond shape: 8 triangles (top pyramid + bottom pyramid)
    const S = 1;
    const verts = new Float32Array([
      // top pyramid (4 faces)
      0, S, 0, S, 0, 0, 0, 0, S,
      0, S, 0, 0, 0, S, -S, 0, 0,
      0, S, 0, -S, 0, 0, 0, 0, -S,
      0, S, 0, 0, 0, -S, S, 0, 0,
      // bottom pyramid (4 faces)
      0, -S, 0, 0, 0, S, S, 0, 0,
      0, -S, 0, -S, 0, 0, 0, 0, S,
      0, -S, 0, 0, 0, -S, -S, 0, 0,
      0, -S, 0, S, 0, 0, 0, 0, -S,
    ]);
    this.markerCount = verts.length / 3;
    this.markerVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.markerVao);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    gl.bindVertexArray(null);
  }

  drawMarkers(markers: Marker3D[], view: Mat4, proj: Mat4) {
    if (!markers.length) return;
    this.initMarkers();
    const gl = this.gl;
    gl.useProgram(this.markerProg!);
    // VP = proj * view
    const vp = new Float32Array(16);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += proj[r + k * 4]! * view[k + c * 4]!;
      vp[r + c * 4] = s;
    }
    gl.uniformMatrix4fv(this.markerU.uVP!, false, vp);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.markerVao!);
    for (const m of markers) {
      gl.uniform3fv(this.markerU.uCenter!, m.pos);
      gl.uniform1f(this.markerU.uSize!, m.size ?? 3);
      gl.uniform3fv(this.markerU.uColor!, m.color);
      gl.drawArrays(gl.TRIANGLES, 0, this.markerCount);
    }
    gl.bindVertexArray(null);
    this.st = {}; // its program and state: draw() sets everything again
  }

  /** Project a 3D world point to canvas pixel coordinates (or undefined if behind the camera). */
  project(pos: [number, number, number], view: Mat4, proj: Mat4): [number, number] | undefined {
    // clip = proj * view * [x,y,z,1]
    const v = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += view[r + k * 4]! * (k < 3 ? pos[k]! : 1);
      v[r] = s;
    }
    const c = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += proj[r + k * 4]! * v[k]!;
      c[r] = s;
    }
    if (c[3]! <= 0) return undefined;
    const ndc = [c[0]! / c[3]!, c[1]! / c[3]!];
    return [(ndc[0]! * 0.5 + 0.5) * this.canvas.clientWidth, (1 - (ndc[1]! * 0.5 + 0.5)) * this.canvas.clientHeight];
  }
}

export interface Marker3D {
  pos: [number, number, number];
  color: [number, number, number];
  size?: number;
  label?: string;
}

const MARKER_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uVP;
uniform vec3 uCenter;
uniform float uSize;
uniform vec3 uColor;
out vec3 vColor;
void main() {
  vec3 wp = aPos * uSize + uCenter;
  gl_Position = uVP * vec4(wp, 1.0);
  gl_Position.z = gl_Position.z * 2.0 - gl_Position.w;
  vColor = uColor * (0.6 + 0.4 * aPos.y);
}`;
const MARKER_FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`;

function glBlend(gl: WebGL2RenderingContext, d3d: number): number {
  switch (d3d) {
    case 1: return gl.ZERO;
    case 2: return gl.ONE;
    case 3: return gl.SRC_COLOR;
    case 4: return gl.ONE_MINUS_SRC_COLOR;
    case 5: return gl.SRC_ALPHA;
    case 6: return gl.ONE_MINUS_SRC_ALPHA;
    case 7: return gl.DST_ALPHA;
    case 8: return gl.ONE_MINUS_DST_ALPHA;
    case 9: return gl.DST_COLOR;
    case 10: return gl.ONE_MINUS_DST_COLOR;
    default: return gl.ONE;
  }
}
