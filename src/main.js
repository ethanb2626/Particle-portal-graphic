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

  const g = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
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

/* ======================
   TWEAKS YOU ASKED FOR
   1) More free-flowing band width (not stuck to a rigid strip)
   2) Wider suction into portal (less needle-like)
====================== */

// How much extra "free roam" outside the original band (in world units)
// Higher = more free flowing. Keep modest so it doesn't hit top/bottom too much.
const FREE_ROAM = 0.38;

// Stronger sideways wandering (still subtle). Higher = less “stuck in a tube”.
const WANDER_STRENGTH = 0.11;

// Make the portal suction zone start earlier and collapse less
// Wider + less skinny: start suction earlier + reduce center pull
const SUCK_ZONE_EXTRA = 2.2; // makes “suck area” wider (starts earlier)
const CENTER_PULL = 1.25;    // lower = less skinny (was 2.7)
const PORTAL_SWIRL = 0.55;   // adds rotational pull so it doesn't form a straight needle

function randBandY() {
  // still center-weighted, but allow extra roam so it feels less confined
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

  // start the portal influence earlier -> feels wider/longer, less needle
  sinkStartX = viewW / 2 - (6.8 + SUCK_ZONE_EXTRA);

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

  positions[k + 0] = leftSpawnX - Math.random() * 0.25;

  // give it a little more freedom vertically on spawn
  positions[k + 1] = randBandY() + (Math.random() * 2 - 1) * FREE_ROAM;
  positions[k + 2] = 0;

  speeds[i] = baseSpeed + Math.random() * speedVar;
  jitter[i] = Math.random() * 10;
}

/*
  STARTUP: true left->right flow (not pre-filled mid-screen)
*/
const leftEdge = -viewW / 2;
const edgeBand = 0.35;
const queueLen = viewW * 0.9;

for (let i = 0; i < COUNT; i++) {
  const k = i * 3;

  const r = Math.random();

  if (r < 0.35) {
    positions[k + 0] = leftEdge - 0.05 + Math.random() * edgeBand;
  } else {
    const t = Math.random() ** 2;
    positions[k + 0] = (leftEdge - 0.05) - t * queueLen;
  }

  // more freedom at start so it doesn't look like a strict rectangle band
  positions[k + 1] = randBandY() + (Math.random() * 2 - 1) * FREE_ROAM;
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
  opacity: 1.8,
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

  // portal target slightly inside the right glow so suction feels wider
  const portalX = rightGlow.position.x + 1.35;
  const portalY = bandY;

  for (let i = 0; i < COUNT; i++) {
    const k = i * 3;

    let x = positions[k + 0];
    let y = positions[k + 1];

    // base motion
    x += speeds[i] * dt;

    // MORE FREE FLOW:
    // combine a couple of sines + per-particle phase to avoid looking “clipped to a tube”
    const w1 = Math.sin(now * 0.0018 + jitter[i]) * WANDER_STRENGTH;
    const w2 = Math.sin(now * 0.0011 + jitter[i] * 1.7) * (WANDER_STRENGTH * 0.65);
    y += (w1 + w2) * dt;

    // keep within a soft band, but not hard-clamped:
    // pull back gently if it goes too far
    const maxY = bandY + bandH * 0.5 + FREE_ROAM;
    const minY = bandY - bandH * 0.5 - FREE_ROAM;
    if (y > maxY) y += (maxY - y) * dt * 1.6;
    if (y < minY) y += (minY - y) * dt * 1.6;

    // WIDER PORTAL SUCK:
    // - start earlier (sinkStartX adjusted)
    // - reduce center pull (CENTER_PULL)
    // - add swirl so it doesn't collapse into a skinny line
    if (x > sinkStartX) {
      const pull = THREE.MathUtils.clamp(
        (x - sinkStartX) / (rightKillX - sinkStartX),
        0,
        1
      );

      // forward accel into sink
      x += pull * dt * 1.2;

      // attraction to portal center (gentle)
      const dx = portalX - x;
      const dy = portalY - y;
      const dist = Math.sqrt(dx * dx + dy * dy) + 1e-5;
      const nx = dx / dist;
      const ny = dy / dist;

      // pull toward portal without fully collapsing y
      x += nx * pull * dt * 0.85;
      y += ny * pull * dt * CENTER_PULL;

      // swirl component (keeps it wide instead of a needle)
      const sx = -ny;
      const sy = nx;
      y += sy * pull * dt * PORTAL_SWIRL;
      x += sx * pull * dt * (PORTAL_SWIRL * 0.35);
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

  for (let i = 0; i < COUNT; i++) {
    const k = i * 3;
    positions[k + 0] = -viewW / 2 + Math.random() * viewW;
    positions[k + 1] = randBandY() + (Math.random() * 2 - 1) * FREE_ROAM;
    positions[k + 2] = 0;

    speeds[i] = baseSpeed + Math.random() * speedVar;
    jitter[i] = Math.random() * 10;
  }

  geo.attributes.position.needsUpdate = true;
});
