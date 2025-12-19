import * as THREE from "three";

/* ======================
   Renderer + Scene
====================== */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x061018, 1);
document.body.style.margin = "0";
document.body.style.overflow = "hidden";
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();

/* ======================
   Ortho camera (clean 2D look)
====================== */
let aspect = window.innerWidth / window.innerHeight;
const viewH = 10;
let viewW = viewH * aspect;

const camera = new THREE.OrthographicCamera(
  -viewW / 2,
  viewW / 2,
  viewH / 2,
  -viewH / 2,
  -100,
  100
);
camera.position.z = 10;

/* ======================
   Background soft edge glows
====================== */
function makeEdgeGlowTexture(side = "left") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d");

  const g =
    side === "left"
      ? ctx.createLinearGradient(0, 0, c.width, 0)
      : ctx.createLinearGradient(c.width, 0, 0, 0);

  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.55)");
  g.addColorStop(0.6, "rgba(255,255,255,0.18)");
  g.addColorStop(1.0, "rgba(255,255,255,0)");

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);

  // vertical fade
  ctx.globalCompositeOperation = "destination-in";
  const v = ctx.createLinearGradient(0, 0, 0, c.height);
  v.addColorStop(0.0, "rgba(0,0,0,0)");
  v.addColorStop(0.15, "rgba(0,0,0,1)");
  v.addColorStop(0.85, "rgba(0,0,0,1)");
  v.addColorStop(1.0, "rgba(0,0,0,0)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, c.width, c.height);

  return new THREE.CanvasTexture(c);
}

const bandY = 0;
let bandH = viewH * 0.92;

const leftGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(7.5, bandH * 1.2),
  new THREE.MeshBasicMaterial({
    map: makeEdgeGlowTexture("left"),
    color: 0x46d6ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
scene.add(leftGlow);

const rightGlow = new THREE.Mesh(
  new THREE.PlaneGeometry(9.0, bandH * 1.25),
  new THREE.MeshBasicMaterial({
    map: makeEdgeGlowTexture("right"),
    color: 0x2effd9,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
);
scene.add(rightGlow);

/* ======================
   Particle texture (soft dot)
====================== */
function makeDotTexture(size = 128) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");

  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,255,255,0.9)");
  g.addColorStop(0.6, "rgba(255,255,255,0.25)");
  g.addColorStop(1.0, "rgba(255,255,255,0)");

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

const dotTex = makeDotTexture();

/* ======================
   Particles (single layer, simple)
====================== */
const COUNT = 22000;

const positions = new Float32Array(COUNT * 3);
const speeds = new Float32Array(COUNT);
const jitter = new Float32Array(COUNT);

const baseSpeed = 1.05; // slower overall
const speedVar = 0.85;

function randBandY() {
  // center-weighted so it looks dense in the middle but still fills most of screen
  const u = Math.random() * 2 - 1;
  const c = (Math.random() * 2 - 1) * 0.55;
  return bandY + (0.6 * u + 0.4 * c) * (bandH * 0.5);
}

let leftSpawnX, rightKillX, sinkStartX;

function recomputeLayout() {
  aspect = window.innerWidth / window.innerHeight;
  viewW = viewH * aspect;

  camera.left = -viewW / 2;
  camera.right = viewW / 2;
  camera.top = viewH / 2;
  camera.bottom = -viewH / 2;
  camera.updateProjectionMatrix();

  bandH = viewH * 0.92;

  leftSpawnX = -viewW / 2 - 1.0;
  rightKillX = viewW / 2 + 1.2;
  sinkStartX = viewW / 2 - 6.8;

  leftGlow.position.set(-viewW / 2 + 2.6, bandY, 0);
  rightGlow.position.set(viewW / 2 - 2.6, bandY, 0);

  leftGlow.geometry.dispose();
  leftGlow.geometry = new THREE.PlaneGeometry(7.5, bandH * 1.2);

  rightGlow.geometry.dispose();
  rightGlow.geometry = new THREE.PlaneGeometry(9.0, bandH * 1.25);
}

recomputeLayout();

/* Respawn: pack close to left edge so there are no micro-gaps */
function respawn(i) {
  const k = i * 3;

  // tighter than your previous 1.2 — reduces left-edge thinning
  positions[k + 0] = leftSpawnX - Math.random() * 0.25;

  positions[k + 1] = randBandY();
  positions[k + 2] = 0;

  speeds[i] = baseSpeed + Math.random() * speedVar;
  jitter[i] = Math.random() * 10;
}

/*
  STARTUP: true left->right flow (not pre-filled mid-screen)
  - ~35% spawn right at the left edge so there is NO gap
  - the rest spawn behind the edge so you see the flow build in
*/
const leftEdge = -viewW / 2;
const edgeBand = 0.35;        // width of immediate edge fill
const queueLen = viewW * 0.9; // how far back the queue starts

for (let i = 0; i < COUNT; i++) {
  const k = i * 3;

  const r = Math.random();

  if (r < 0.35) {
    // populate the left edge immediately (kills the tiny initial gap)
    positions[k + 0] = leftEdge - 0.05 + Math.random() * edgeBand;
  } else {
    // behind the edge: gives you the “flow enters from left” feel
    const t = Math.random() ** 2; // bias closer to edge for quick ramp-up
    positions[k + 0] = (leftEdge - 0.05) - t * queueLen;
  }

  positions[k + 1] = randBandY();
  positions[k + 2] = 0;

  speeds[i] = baseSpeed + Math.random() * speedVar;
  jitter[i] = Math.random() * 10;
}

const geo = new THREE.BufferGeometry();
geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));

const mat = new THREE.PointsMaterial({
  color: 0x8bfff7,
  size: 0.13,
  map: dotTex,
  transparent: true,
  opacity: 1.9, // (Three.js expects 0..1, but you said this looked best on your setup)
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  alphaTest: 0.01,
});

const points = new THREE.Points(geo, mat);
scene.add(points);

/* ======================
   Animate
====================== */
let last = performance.now();

function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min((now - last) / 1000, 0.033);
  last = now;

  // subtle breathing glows
  leftGlow.material.opacity = 0.50 + 0.08 * Math.sin(now * 0.0012);
  rightGlow.material.opacity = 0.48 + 0.10 * Math.sin(now * 0.0015);

  for (let i = 0; i < COUNT; i++) {
    const k = i * 3;

    let x = positions[k + 0];
    let y = positions[k + 1];

    // base motion
    x += speeds[i] * dt;

    // tiny drift so it doesn't look dead-straight
    y += Math.sin(now * 0.002 + jitter[i]) * dt * 0.04;

    // “portal suck” near the right side
    if (x > sinkStartX) {
      const pull = THREE.MathUtils.clamp((x - sinkStartX) / (rightKillX - sinkStartX), 0, 1);
      x += pull * dt * 1.2;               // acceleration into sink
      y += (bandY - y) * pull * dt * 2.7; // pull toward center
    }

    // recycle
    if (x > rightKillX) {
      respawn(i);
      continue;
    }

    positions[k + 0] = x;
    positions[k + 1] = y;
  }

  geo.attributes.position.needsUpdate = true;
  renderer.render(scene, camera);
}

requestAnimationFrame(tick);

/* ======================
   Resize
====================== */
window.addEventListener("resize", () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  recomputeLayout();

  // Keep your previous behavior (already populated) on resize:
  // If you want left-to-right on resize too, tell me and I’ll swap it.
  for (let i = 0; i < COUNT; i++) {
    const k = i * 3;
    positions[k + 0] = -viewW / 2 + Math.random() * viewW;
    positions[k + 1] = randBandY();
    positions[k + 2] = 0;

    speeds[i] = baseSpeed + Math.random() * speedVar;
    jitter[i] = Math.random() * 10;
  }

  geo.attributes.position.needsUpdate = true;
});
