import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LineSegments,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from 'three';
import { createNoise2D } from 'simplex-noise';

const HALF_WIDTH = 30;
const Z_NEAR = 6;
const Z_FAR = -84;
const COLS = 240;
const ROWS = 116;
const REVEAL_SECONDS = 3.4;

const SAND = new Color('#cdb894');
const DUSK = new Color('#7d7390');
const GLOW = new Color('#f3e3b8');

function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const noise = createNoise2D(seeded(1729));

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function terrainHeight(x: number, z: number) {
  const across = Math.abs(x) / HALF_WIDTH;
  const walls = Math.pow(across, 2.1) * 10;

  let detail = 0;
  let amplitude = 1;
  let frequency = 0.045;
  for (let octave = 0; octave < 4; octave++) {
    detail += noise(x * frequency, z * frequency) * amplitude;
    amplitude *= 0.5;
    frequency *= 2.05;
  }

  const ridge = 1 - Math.abs(noise(x * 0.028 + 11, z * 0.028 - 7));
  const floorCalm = 0.22 + across * 1.5;
  const distance = smoothstep(-44, -82, z);

  return (
    walls +
    detail * 2 * floorCalm +
    ridge * ridge * 3.2 * across +
    distance * distance * (7 + detail * 3)
  );
}

function breath(x: number, z: number, time: number) {
  return Math.sin(x * 0.18 + time * 0.35 + z * 0.12) * 0.12 + Math.sin(z * 0.21 - time * 0.22) * 0.1;
}

const terrainVertex = /* glsl */ `
  uniform float uTime;
  uniform float uReveal;
  attribute float aDepth;
  varying float vDist;
  varying float vEdge;
  varying float vHeight;
  varying float vReveal;

  void main() {
    vec3 p = position;
    float start = (1.0 - aDepth) * 0.62;
    float t = clamp((uReveal - start) / 0.38, 0.0, 1.0);
    float eased = 1.0 - pow(1.0 - t, 3.0);
    p.y = p.y * eased + sin(p.x * 0.18 + uTime * 0.35 + p.z * 0.12) * 0.12 + sin(p.z * 0.21 - uTime * 0.22) * 0.1;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vDist = -mv.z;
    vEdge = abs(p.x) / ${HALF_WIDTH.toFixed(1)};
    vHeight = p.y;
    vReveal = t;
    gl_Position = projectionMatrix * mv;
  }
`;

const lineFragment = /* glsl */ `
  uniform vec3 uNear;
  uniform vec3 uFar;
  varying float vDist;
  varying float vEdge;
  varying float vHeight;
  varying float vReveal;

  void main() {
    float fog = 1.0 - smoothstep(20.0, 100.0, vDist);
    float nearFade = smoothstep(1.0, 7.0, vDist);
    float edge = 1.0 - smoothstep(0.72, 1.0, vEdge);
    vec3 color = mix(uNear, uFar, smoothstep(6.0, 70.0, vDist));
    color += 0.12 * smoothstep(5.0, 12.0, vHeight);
    float alpha = fog * nearFade * edge * vReveal * 0.85;
    gl_FragColor = vec4(color, alpha);
  }
`;

const occluderFragment = /* glsl */ `
  void main() { gl_FragColor = vec4(0.0); }
`;

const sentinelVertex = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uPulse;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = (22.0 + uPulse * 18.0) * uPixelRatio * (24.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;

const sentinelFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float core = smoothstep(0.22, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 3.0) * 0.55;
    gl_FragColor = vec4(uColor, (core + halo) * uOpacity);
  }
`;

const poleFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() { gl_FragColor = vec4(uColor, 0.55 * uOpacity); }
`;

function buildTerrain() {
  const count = COLS * ROWS;
  const positions = new Float32Array(count * 3);
  const depth = new Float32Array(count);
  let sentinel = new Vector3(0, -Infinity, 0);

  for (let row = 0; row < ROWS; row++) {
    const v = row / (ROWS - 1);
    const z = Z_NEAR + (Z_FAR - Z_NEAR) * v;
    for (let col = 0; col < COLS; col++) {
      const x = -HALF_WIDTH + (2 * HALF_WIDTH * col) / (COLS - 1);
      const y = terrainHeight(x, z);
      const i = row * COLS + col;
      positions.set([x, y, z], i * 3);
      depth[i] = v;

      const inWatchZone = z < -26 && z > -42 && x > 2 && x < 6.5;
      if (inWatchZone && y > sentinel.y) sentinel = new Vector3(x, y, z);
    }
  }

  const lineIndex: number[] = [];
  const triangleIndex: number[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS - 1; col++) {
      const a = row * COLS + col;
      lineIndex.push(a, a + 1);
      if (row < ROWS - 1) {
        const b = a + COLS;
        triangleIndex.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  const position = new BufferAttribute(positions, 3);
  const aDepth = new BufferAttribute(depth, 1);

  const lines = new BufferGeometry();
  lines.setAttribute('position', position);
  lines.setAttribute('aDepth', aDepth);
  lines.setIndex(lineIndex);

  const surface = new BufferGeometry();
  surface.setAttribute('position', position);
  surface.setAttribute('aDepth', aDepth);
  surface.setIndex(triangleIndex);

  return { lines, surface, sentinel };
}

type ValleyOptions = { reducedMotion: boolean };

export function createValley(canvas: HTMLCanvasElement, { reducedMotion }: ValleyOptions) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(42, 1, 0.1, 200);
  const { lines, surface, sentinel } = buildTerrain();

  const shared = {
    uTime: { value: 0 },
    uReveal: { value: reducedMotion ? 1 : 0 },
  };

  const occluder = new Mesh(
    surface,
    new ShaderMaterial({
      vertexShader: terrainVertex,
      fragmentShader: occluderFragment,
      uniforms: shared,
      colorWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  );
  occluder.renderOrder = 0;

  const ridgeLines = new LineSegments(
    lines,
    new ShaderMaterial({
      vertexShader: terrainVertex,
      fragmentShader: lineFragment,
      uniforms: { ...shared, uNear: { value: SAND }, uFar: { value: DUSK } },
      transparent: true,
      depthWrite: false,
    }),
  );
  ridgeLines.renderOrder = 1;

  const sentinelOpacity = { value: reducedMotion ? 1 : 0 };
  const pulse = { value: 0 };
  const pixelRatio = { value: 1 };
  const POLE = 1.1;

  const beacon = new Points(
    new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3), 3)),
    new ShaderMaterial({
      vertexShader: sentinelVertex,
      fragmentShader: sentinelFragment,
      uniforms: { uColor: { value: GLOW }, uOpacity: sentinelOpacity, uPulse: pulse, uPixelRatio: pixelRatio },
      transparent: true,
      depthWrite: false,
    }),
  );
  beacon.renderOrder = 2;

  const pole = new LineSegments(
    new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(6), 3)),
    new ShaderMaterial({
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: poleFragment,
      uniforms: { uColor: { value: GLOW }, uOpacity: sentinelOpacity },
      transparent: true,
      depthWrite: false,
    }),
  );
  pole.renderOrder = 2;

  scene.add(occluder, ridgeLines, pole, beacon);

  const pointer = { x: 0, y: 0 };
  const eased = { x: 0, y: 0 };
  const look = new Vector3();

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    pixelRatio.value = ratio;
    camera.aspect = width / height;
    camera.fov = camera.aspect < 1 ? 62 : 42;
    camera.updateProjectionMatrix();
  }

  function placeSentinel(time: number) {
    const y = sentinel.y + breath(sentinel.x, sentinel.z, time);
    const base = pole.geometry.getAttribute('position') as BufferAttribute;
    base.setXYZ(0, sentinel.x, y, sentinel.z);
    base.setXYZ(1, sentinel.x, y + POLE, sentinel.z);
    base.needsUpdate = true;
    const point = beacon.geometry.getAttribute('position') as BufferAttribute;
    point.setXYZ(0, sentinel.x, y + POLE, sentinel.z);
    point.needsUpdate = true;
  }

  function frame(elapsed: number, delta: number) {
    const follow = reducedMotion ? 1 : 1 - Math.exp(-delta * 3);
    eased.x += (pointer.x - eased.x) * follow;
    eased.y += (pointer.y - eased.y) * follow;

    const time = reducedMotion ? 0 : elapsed;
    shared.uTime.value = time;

    if (!reducedMotion) {
      shared.uReveal.value = Math.min(1, elapsed / REVEAL_SECONDS);
      sentinelOpacity.value = smoothstep(REVEAL_SECONDS * 0.85, REVEAL_SECONDS + 1.2, elapsed);
      pulse.value = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
    }

    const drift = reducedMotion ? 0 : Math.sin(elapsed * 0.05) * 0.8;
    camera.position.set(eased.x * 1.6 + drift, 2.6 + eased.y * 0.6, 6);
    look.set(eased.x * 0.6, 2, -40);
    camera.lookAt(look);

    placeSentinel(time);
    renderer.render(scene, camera);
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  }

  function resetPointer() {
    pointer.x = 0;
    pointer.y = 0;
  }

  let raf = 0;
  let last = performance.now();
  const startedAt = last;

  function loop(now: number) {
    const delta = Math.min(0.1, (now - last) / 1000);
    last = now;
    frame((now - startedAt) / 1000, delta);
    raf = requestAnimationFrame(loop);
  }

  function renderOnce() {
    frame(0, 0);
  }

  resize();
  window.addEventListener('resize', reducedMotion ? () => (resize(), renderOnce()) : resize);

  if (reducedMotion) {
    renderOnce();
  } else {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', resetPointer);
    window.addEventListener('blur', resetPointer);
    raf = requestAnimationFrame(loop);
  }

  return () => cancelAnimationFrame(raf);
}

export function supportsWebGL() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(probe.getContext('webgl2') || probe.getContext('webgl'));
  } catch {
    return false;
  }
}
