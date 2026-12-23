// Hero 3D emblem: a satin-finished logo rotating around the vertical axis on a transparent canvas.
// Separate ES module (projectConfig.json → "moduleJs"), built to build/js/hero-emblem.min.js
// and loaded by hero.js with import(). It is not a part of script.min.js.
// The color comes from the CSS token --hero-emblem; the other settings are per theme (THEME_SETTINGS)
// and blend smoothly when the theme switches.
// The settings are picked in the material lab (artifact "Материал эмблемы") and pasted here.

import {
  Box3,
  BufferAttribute,
  DirectionalLight,
  Group,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const ROTATION_SPEED = 0.6; // radians per second
const FIT = 0.85; // share of the emblem box the front view of the model fills (as in the design)
const DEPTH_SCALE = 1.5; // thickness of the model: 1 = as modelled
const MAX_PIXEL_RATIO = 2;

// Narrow lens from far away: little perspective, so the parts turning towards the camera
// do not grow out of the box (with a wide lens close up they were cut off)
const FOV = 15; // degrees
const CAMERA_DISTANCE = 12;
const KEY_LIGHT_Z = 6; // main light distance towards the viewer (x and y are per theme)

// Satin brushing. Same for both themes: a direction cannot blend between the themes
const BRUSH_MODE = 'circular'; // 'linear' | 'circular' | 'radial'
const BRUSH_ANGLE = 0; // degrees, linear mode only

// Per theme. Keep ANISOTROPY above 0 in both themes: 0 in one of them rebuilds the shader on every switch (a visible hitch).
// Grain and rim from the lab are off, so they are not supported here
const THEME_SETTINGS = {
  light: {
    ROUGHNESS: 0,
    SPECULAR: 0.51,
    CLEARCOAT: 0,
    CLEARCOAT_ROUGHNESS: 0.1,
    ENV_INTENSITY: 0.7,
    KEY_LIGHT_INTENSITY: 3.8,
    KEY_LIGHT_X: 0,
    KEY_LIGHT_Y: 0,
    METALNESS: 0.5,
    ANISOTROPY: 0.8,
    STREAKS: 0.25,
    STREAK_LENGTH: 80,
  },
  dark: {
    ROUGHNESS: 0,
    SPECULAR: 0.5,
    CLEARCOAT: 0,
    CLEARCOAT_ROUGHNESS: 0.1,
    ENV_INTENSITY: 1.15,
    KEY_LIGHT_INTENSITY: 3.7,
    KEY_LIGHT_X: 0,
    KEY_LIGHT_Y: 0,
    METALNESS: 0.5,
    ANISOTROPY: 0.8,
    STREAKS: 0.25,
    STREAK_LENGTH: 80,
  },
};

const COLOR_TOKEN = '--hero-emblem';
const THEME_DELAY = 350; // ms, the theme switch animates the tokens: keep in sync with $transition-time (+ margin)
const SETTINGS_BLEND = 300; // ms, the settings blend as long as the page colors ($transition-time)

const READY_CLASS = 'hero__emblem--ready';
const STATIC_CLASS = 'hero__emblem--static'; // keep in sync with hero.js

const BRUSH_MODES = { linear: 0, circular: 1, radial: 2 };

// Shader additions: satin brushing (stretched highlight along the brushing + hairline streaks).
// The model has no UVs, so the brushing direction is computed here from the model coordinates
const SHADER_VERTEX = `
varying vec3 vObjPos;`;

const SHADER_COMMON = `
#define BRUSH_MODE ${BRUSH_MODES[BRUSH_MODE] ?? 1}
varying vec3 vObjPos;
uniform float uUnitsPerPx, uBrushAngle, uStreaks, uStreakLength;
uniform vec3 uCenter;
uniform mat4 modelViewMatrix;

// Hash without sine (Dave Hoskins)
float brushHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

// Smooth value noise, 0..1
float brushNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(brushHash(i), brushHash(i + vec3(1, 0, 0)), f.x), mix(brushHash(i + vec3(0, 1, 0)), brushHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(brushHash(i + vec3(0, 0, 1)), brushHash(i + vec3(1, 0, 1)), f.x), mix(brushHash(i + vec3(0, 1, 1)), brushHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}

// Brushing direction in model space
vec3 brushDir() {
  vec2 q = vObjPos.xy - uCenter.xy;
  #if BRUSH_MODE == 2
    return vec3(normalize(q + 1e-4), 0.0);
  #elif BRUSH_MODE == 1
    return vec3(normalize(vec2(-q.y, q.x) + 1e-4), 0.0);
  #else
    return vec3(cos(uBrushAngle), sin(uBrushAngle), 0.0);
  #endif
}

// Hairline streaks, 0..1: long along the brushing, about a pixel across, no seams
float brushStreak() {
  vec2 q = vObjPos.xy - uCenter.xy;
  float across = uUnitsPerPx;
  float along = uStreakLength * uUnitsPerPx;
  #if BRUSH_MODE == 2
    return brushNoise(vec3(normalize(q + 1e-4) * 200.0, length(q) / along));
  #elif BRUSH_MODE == 1
    return brushNoise(vec3(q / along, length(q) / across));
  #else
    vec2 d = vec2(cos(uBrushAngle), sin(uBrushAngle));
    return brushNoise(vec3(dot(q, d) / along, dot(q, vec2(-d.y, d.x)) / across, 0.0));
  #endif
}`;

export async function initEmblem(container, modelUrl) {
  // Created before the model is fetched: if WebGL fails, nothing else is downloaded
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });

  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.toneMapping = NeutralToneMapping; // keeps the base color close to the token (ACES greys out white)

  const canvas = renderer.domElement;

  canvas.classList.add('hero__canvas');

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 100);

  camera.position.set(0, 0, CAMERA_DISTANCE);

  // Main light. It stays put while the emblem turns
  const keyLight = new DirectionalLight(0xffffff, 0);

  scene.add(keyLight);

  // Soft studio lighting (built-in environment, no files to download).
  // Set on the material, not on scene.environment: since r163 envMapIntensity works only with the material's own envMap
  const pmrem = new PMREMGenerator(renderer);
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  pmrem.dispose();

  const material = new MeshPhysicalMaterial({ envMap: envTexture });

  const uniforms = {
    uUnitsPerPx: { value: 1 },
    uBrushAngle: { value: (BRUSH_ANGLE * Math.PI) / 180 },
    uStreaks: { value: 0 },
    uStreakLength: { value: 80 },
    uCenter: { value: new Vector3() },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${SHADER_VERTEX}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position;');

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${SHADER_COMMON}`)
      // Streaks: slightly darker and rougher lines
      .replace('#include <color_fragment>', `#include <color_fragment>
float streakValue = uStreaks > 0.0 ? brushStreak() : 0.5;
diffuseColor.rgb *= 1.0 - uStreaks * 0.5 * streakValue;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + uStreaks * (streakValue - 0.5), 0.04, 1.0);`)
      // Own tangent frame along the brushing: the highlight stretches along it
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
#ifdef USE_ANISOTROPY
{
  vec3 t = mat3(modelViewMatrix) * brushDir();
  t -= normal * dot(normal, t);
  if (dot(t, t) < 1e-6) t = cross(normal, vec3(0.0, 1.0, 0.0)); // faces across the brushing
  t = normalize(t);
  tbn = mat3(t, cross(normal, t), normal);
}
#endif`);
  };

  // ---------- Theme ----------

  const getTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

  // What is drawn now: during a theme switch it moves between the two sets
  let shown = { ...THEME_SETTINGS[getTheme()] };

  const applySettings = (settings) => {
    material.roughness = settings.ROUGHNESS;
    material.specularIntensity = settings.SPECULAR;
    material.clearcoat = settings.CLEARCOAT;
    material.clearcoatRoughness = settings.CLEARCOAT_ROUGHNESS;
    material.envMapIntensity = settings.ENV_INTENSITY;
    material.metalness = settings.METALNESS;
    material.anisotropy = settings.ANISOTROPY;
    keyLight.intensity = settings.KEY_LIGHT_INTENSITY;
    keyLight.position.set(settings.KEY_LIGHT_X, settings.KEY_LIGHT_Y, KEY_LIGHT_Z);
    uniforms.uStreaks.value = settings.STREAKS;
    uniforms.uStreakLength.value = settings.STREAK_LENGTH;
  };

  // Reads the color token. The canvas normalizes any CSS color (rgb() with spaces too) to a form Three.js understands
  const probe = document.createElement('canvas').getContext('2d');

  const applyColor = () => {
    probe.fillStyle = '#fff';
    probe.fillStyle = getComputedStyle(container).getPropertyValue(COLOR_TOKEN).trim();
    material.color.setStyle(probe.fillStyle);
  };

  applySettings(shown);
  applyColor();

  // ---------- Model ----------

  const gltf = await new GLTFLoader().loadAsync(modelUrl);
  const model = gltf.scene;
  let meshScale = 1; // scale of the mesh inside the file (it may be modelled in mm and scaled down)

  model.updateMatrixWorld(true);
  model.traverse((child) => {
    if (!child.isMesh) return;

    child.material = material;

    const { geometry } = child;

    // Anisotropy needs a uv attribute. The model has none and the tangents come from the shader, so zeros are enough
    if (!geometry.attributes.uv) {
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    }

    // Center of the circular / radial brushing
    geometry.computeBoundingBox();
    geometry.boundingBox.getCenter(uniforms.uCenter.value);
    meshScale = child.getWorldScale(new Vector3()).x;
  });

  model.scale.z = DEPTH_SCALE;

  // Center the model and scale it to fill FIT of the visible square.
  // Precise box (by vertices): the model is turned inside the file, and the default box of a turned
  // object is bigger than the logo itself, which made the logo small and off-center
  const box = new Box3().setFromObject(model, true);
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  const visibleSize = 2 * CAMERA_DISTANCE * Math.tan((FOV * Math.PI) / 360);

  model.position.sub(center);

  // The pivot rotates around Y; the model is centered inside it
  const pivot = new Group();
  const pivotScale = (visibleSize * FIT) / Math.max(size.x, size.y);

  pivot.scale.setScalar(pivotScale);
  pivot.add(model);
  scene.add(pivot);

  // ---------- Loop ----------

  let frameId = 0;
  let lastTime = 0;
  let isVisible = true;
  let isLost = false;

  const render = () => renderer.render(scene, camera);

  const tick = (time) => {
    pivot.rotation.y += ((time - lastTime) / 1000) * ROTATION_SPEED;
    lastTime = time;
    render();
    frameId = requestAnimationFrame(tick);
  };

  const start = () => {
    if (frameId || isLost) return;

    lastTime = performance.now(); // the time spent on pause is skipped
    frameId = requestAnimationFrame(tick);
  };

  const stop = () => {
    cancelAnimationFrame(frameId);
    frameId = 0;
  };

  const updateLoop = () => {
    if (isVisible && !document.hidden) {
      start();
    } else {
      stop();
    }
  };

  // Keep the canvas size in sync with the emblem box
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container;

    if (!width || !height) return;

    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    // Model units per CSS pixel: keeps the streak width at about a pixel on any screen
    uniforms.uUnitsPerPx.value = visibleSize / (pivotScale * meshScale * height);
  };

  resize();
  render();
  container.append(canvas);

  // The first frame is in the canvas: fade it in
  requestAnimationFrame(() => container.classList.add(READY_CLASS));

  new ResizeObserver(() => {
    resize();
    render();
  }).observe(container);

  // Pause when the emblem is off screen or the tab is hidden
  new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting;
    updateLoop();
  }).observe(container);

  document.addEventListener('visibilitychange', updateLoop);

  // Theme switch: read the color token every frame while the page animates its colors,
  // and blend the settings to the new theme over the same time
  let themeFrame = 0;

  const followTheme = () => {
    const startTime = performance.now();
    const until = startTime + THEME_DELAY;
    const from = { ...shown };
    const to = THEME_SETTINGS[getTheme()];

    const step = (time) => {
      const progress = Math.min(Math.max((time - startTime) / SETTINGS_BLEND, 0), 1);
      const eased = progress * progress * (3 - 2 * progress);

      Object.keys(to).forEach((key) => {
        shown[key] = from[key] + (to[key] - from[key]) * eased;
      });

      applySettings(shown);
      applyColor();

      if (!frameId) render(); // the loop is paused: draw the change here

      themeFrame = time < until ? requestAnimationFrame(step) : 0;
    };

    cancelAnimationFrame(themeFrame);
    themeFrame = requestAnimationFrame(step);
  };

  new MutationObserver(followTheme)
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // GPU reset or too many contexts: stop and give the place back to the poster
  canvas.addEventListener('webglcontextlost', () => {
    isLost = true;
    stop();
    container.classList.remove(READY_CLASS);
    container.classList.add(STATIC_CLASS);
  });

  updateLoop();
}
