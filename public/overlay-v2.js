const SCENE_WIDTH = 1920;
const SCENE_HEIGHT = 1080;
const OPEN_Y = 300;
const GRAVITY = 980;
const GLIDE_SPEED = 44;
const SPAWN_GAP_MS = 650;
const CLOUD_COUNT = 9;
const FRAME_INTERVAL_MS = 70;
const CHARACTER_FRAME_MS = 90;
const ENTITY_RADIUS = 34;
const POOL_SETTLE_OFFSET = 18;
const PARACHUTE_ANCHOR_Y = 96;
const LEADER_STAR_SRC = "/vendor/pixelplush/gh/assets/icons/star.png";
const SPAWN_OUTSIDE_X = 140;
const SPAWN_MIN_Y = -340;
const SPAWN_MAX_Y = -150;
const SPAWN_X_RETRY = 8;
const WALL_BOUNCE = 1.22;
const MAX_HORIZONTAL_SPEED = 680;
const MAX_VERTICAL_SPEED = 420;
const MISS_FLOOR_Y = SCENE_HEIGHT - 56;
const LANDING_SOFT_ZONE = 180;
const GLIDE_VERTICAL_CLAMP = 58;
const SPEED_BUCKETS = [
  { min: 220, max: 300 },
  { min: 320, max: 430 },
  { min: 450, max: 560 },
];
const ISLAND_SETTLE_LIFT = 78;
const TARGET_BOTTOM_OFFSET = 104;
const BASE_PHYSICS_LAYOUT = {
  targetBottomInset: 0,
  surfaceFromTop: 230,
  wallSurfaceFromTop: 246,
  surfaceVisibleOffset: null,
  wallSurfaceVisibleOffset: null,
  poolSettle: 16,
  landSnap: 0,
  missSnap: 10,
  parachuteAnchor: 96,
};

const THEME_VISUALS = {
  christmas: { targetWidth: 428, targetHeight: 134, bodyWidth: 78, bodyHeight: 84, parachuteWidth: 228 },
  winter: { targetWidth: 428, targetHeight: 134, bodyWidth: 78, bodyHeight: 78, parachuteWidth: 228 },
  autumn: { targetWidth: 392, targetHeight: 114, bodyWidth: 78, bodyHeight: 81, parachuteWidth: 213 },
  default: { targetWidth: 368, targetHeight: 88, bodyWidth: 78, bodyHeight: 78, parachuteWidth: 201 },
  halloween: { targetWidth: 364, targetHeight: 164, bodyWidth: 78, bodyHeight: 88, parachuteWidth: 201 },
  pool_splash_red: { targetWidth: 384, targetHeight: 122, bodyWidth: 78, bodyHeight: 78, parachuteWidth: 201 },
};

const THEME_LAYOUTS = {
  christmas: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceFromTop: 223,
    wallSurfaceFromTop: 223,
    surfaceVisibleOffset: 26,
    wallSurfaceVisibleOffset: 26,
    poolSettle: 18,
    naturalMiss: true,
    targetFrameMs: 70,
  },
  winter: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceFromTop: 223,
    wallSurfaceFromTop: 223,
    surfaceVisibleOffset: 26,
    wallSurfaceVisibleOffset: 26,
    poolSettle: 18,
    naturalMiss: true,
    targetFrameMs: 70,
  },
  autumn: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceFromTop: 214,
    wallSurfaceFromTop: 214,
    surfaceVisibleOffset: 14,
    wallSurfaceVisibleOffset: 14,
    poolSettle: 18,
    naturalMiss: true,
    targetFrameMs: 70,
  },
  default: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceVisibleOffset: 0,
    wallSurfaceVisibleOffset: 0,
    targetFrameMs: 70,
  },
  halloween: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceVisibleOffset: 26,
    wallSurfaceVisibleOffset: 56,
    targetFrameMs: 26,
  },
  pool_splash_red: {
    ...BASE_PHYSICS_LAYOUT,
    surfaceVisibleOffset: 0,
    wallSurfaceVisibleOffset: 20,
    targetFrameMs: 55,
  },
};

const scene = document.querySelector("#v2-scene");
const background = document.querySelector("#v2-background");
const cloudsLayer = document.querySelector("#v2-clouds");
const targetBack = document.querySelector("#v2-target-back");
const targetOverlay = document.querySelector("#v2-target-overlay");
const entitiesLayer = document.querySelector("#v2-entities");
const targetFront = document.querySelector("#v2-target-front");
const effectsLayer = document.querySelector("#v2-effects");
const errorBox = document.querySelector("#v2-overlay-error");
const preloadedFrames = new Map();

const state = {
  settings: null,
  theme: null,
  signature: "",
  targetX: SCENE_WIDTH / 2,
  targetDirection: 1,
  targetRockPhase: 0,
  queue: [],
  entities: [],
  clouds: [],
  lastFrame: performance.now(),
  lastSpawnAt: 0,
  audioEnabled: true,
  stream: null,
  animationHandle: 0,
  seenMessageIds: new Set(),
  leaderEntityId: null,
  leaderScore: 0,
  frameIntervals: [],
  recentSpawnXs: [],
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function createImage(src, className = "") {
  const image = document.createElement("img");
  image.src = src;
  image.alt = "";
  if (className) {
    image.className = className;
  }
  return image;
}

function preloadFrames(frames) {
  if (!frames?.length) {
    return;
  }

  for (const frame of frames) {
    if (preloadedFrames.has(frame)) {
      continue;
    }

    const image = new Image();
    image.decoding = "sync";
    image.src = frame;
    preloadedFrames.set(frame, image);
  }
}

function createFallbackCharacter() {
  const fallback = document.createElement("div");
  fallback.className = "v2-entity-character-fallback";
  return fallback;
}

function clearNode(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function resetOverlayState() {
  for (const interval of state.frameIntervals) {
    window.clearInterval(interval);
  }
  state.frameIntervals = [];
  clearNode(entitiesLayer);
  clearNode(effectsLayer);
  state.entities = [];
  state.queue = [];
  state.seenMessageIds.clear();
  state.leaderEntityId = null;
  state.leaderScore = 0;
  state.recentSpawnXs = [];
}

function getThemeLayout(theme) {
  return THEME_LAYOUTS[theme?.id] ?? {
    targetBottomInset: 0,
    surfaceFromTop: 232,
    wallSurfaceFromTop: 188,
    poolSettle: POOL_SETTLE_OFFSET,
    landSnap: 0,
    missSnap: 10,
    parachuteAnchor: PARACHUTE_ANCHOR_Y,
    targetFrameMs: FRAME_INTERVAL_MS,
  };
}

function getThemeVisuals(theme) {
  if (!theme) {
    return { targetWidth: 368, targetHeight: 88, bodyWidth: 78, bodyHeight: 78, parachuteWidth: 67 };
  }

  return THEME_VISUALS[theme.id] ?? {
    targetWidth: Math.max(320, Number(theme.targetWidth) || 368),
    targetHeight: 96,
    bodyWidth: 78,
    bodyHeight: 78,
    parachuteWidth: 67,
  };
}

async function fetchJson(url) {
  const response = await fetch(url, {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache",
    },
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({ message: "Bilinmeyen hata" }));
    throw new Error(payload.message ?? `Istek basarisiz: ${response.status}`);
  }

  return response.json();
}

function playSound(url, volume = 0.5) {
  if (!state.audioEnabled || state.settings?.soundEnabled === false || !url) {
    return;
  }

  const masterVolume = clamp(Number(state.settings?.soundVolume ?? 70) / 100, 0, 1);
  if (masterVolume <= 0) {
    return;
  }

  const audio = new Audio(url);
  audio.volume = clamp(volume * masterVolume, 0, 1);
  audio.play().catch(() => {
    state.audioEnabled = false;
  });
}

function announceScoreToChat(entity) {
  if (!state.settings?.scoreChatEnabled || entity.scoreChatAnnounced) {
    return;
  }

  if (entity.message?.badges?.includes("Test")) {
    entity.scoreChatAnnounced = true;
    return;
  }

  entity.scoreChatAnnounced = true;

  fetch("/api/chat/score", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
    },
    cache: "no-store",
    keepalive: true,
    body: JSON.stringify({
      username: entity.message?.username ?? entity.id,
      score: entity.score,
    }),
  }).catch(() => {
    return;
  });
}

function releaseAutoCooldown(entity) {
  if (!state.settings?.autoCooldown || entity.cooldownReleased || entity.message?.badges?.includes("Test")) {
    return;
  }

  entity.cooldownReleased = true;

  fetch("/api/overlay/complete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-cache",
    },
    cache: "no-store",
    keepalive: true,
    body: JSON.stringify({
      id: entity.id,
      username: entity.message?.username ?? "",
      score: entity.score,
    }),
  }).catch(() => {
    return;
  });
}

function cycleFrames(node, frames, intervalMs = FRAME_INTERVAL_MS) {
  if (!frames || frames.length === 0) {
    return null;
  }

  preloadFrames(frames);
  const frontImage = createImage(frames[0], "v2-layer-image");
  const backImage = createImage(frames[1] ?? frames[0], "v2-layer-image");
  backImage.style.opacity = "0";
  node.appendChild(frontImage);
  node.appendChild(backImage);

  if (frames.length === 1) {
    return null;
  }

  let index = 0;
  let showingFront = true;
  const interval = window.setInterval(() => {
    index = (index + 1) % frames.length;
    const nextFrame = frames[index];
    const cached = preloadedFrames.get(nextFrame);
    const incoming = showingFront ? backImage : frontImage;
    const outgoing = showingFront ? frontImage : backImage;
    incoming.src = cached?.src ?? nextFrame;
    incoming.style.opacity = "1";
    outgoing.style.opacity = "0";
    showingFront = !showingFront;
  }, intervalMs);
  state.frameIntervals.push(interval);
  return interval;
}

function showError(message) {
  errorBox.hidden = false;
  errorBox.textContent = message;
}

function hideError() {
  errorBox.hidden = true;
  errorBox.textContent = "";
}

function applyTextSizing() {
  const labelSize = Math.min(48, Math.max(12, Number(state.settings?.labelFontSize ?? 34)));
  const scoreSize = Math.min(40, Math.max(12, Number(state.settings?.scoreFontSize ?? 24)));
  const starSize = Math.min(40, Math.max(10, Number(state.settings?.starSize ?? 20)));

  scene.style.setProperty("--overlay-label-size", `${labelSize}px`);
  scene.style.setProperty("--overlay-score-size", `${scoreSize}px`);
  scene.style.setProperty("--overlay-star-size", `${starSize}px`);
}

function applyThemeVisualSizing() {
  const visuals = getThemeVisuals(state.theme);
  const labelOffset = Math.round(visuals.bodyHeight / 2 + 33);
  const scoreOffset = Math.round(visuals.bodyHeight / 2 + 57);
  const parachuteTop = visuals.parachuteWidth >= 200 ? -22 : -8;

  scene.style.setProperty("--entity-body-width", `${visuals.bodyWidth}px`);
  scene.style.setProperty("--entity-body-height", `${visuals.bodyHeight}px`);
  scene.style.setProperty("--entity-parachute-width", `${visuals.parachuteWidth}px`);
  scene.style.setProperty("--entity-label-offset", `${labelOffset}px`);
  scene.style.setProperty("--entity-score-offset", `${scoreOffset}px`);
  scene.style.setProperty("--entity-parachute-top", `${parachuteTop}px`);
}

function buildClouds() {
  clearNode(cloudsLayer);
  state.clouds = [];
  cloudsLayer.style.display = "none";
}

function placeTargetDecorations(list, container, className) {
  list.forEach((src, index) => {
    const image = createImage(src, `v2-layer-image ${className}`);
    image.dataset.index = String(index);
    container.appendChild(image);
  });
}

function buildTarget() {
  clearNode(targetBack);
  clearNode(targetOverlay);
  clearNode(targetFront);
  clearNode(effectsLayer);

  const theme = state.theme;
  if (!theme) {
    return;
  }

  const targetDisplay = state.settings?.targetVisible === false ? "none" : "block";
  targetBack.style.display = targetDisplay;
  targetOverlay.style.display = targetDisplay;
  targetFront.style.display = targetDisplay;
  effectsLayer.style.display = state.settings?.effectsVisible === false ? "none" : "block";

  if (state.settings?.targetVisible === false) {
    return;
  }

  if (theme.target.length > 1) {
    cycleFrames(targetBack, theme.target, getThemeLayout(theme).targetFrameMs);
  } else if (theme.target[0]) {
    targetBack.appendChild(createImage(theme.target[0], "v2-target-image"));
  }

  if (theme.targetOverlay.length) {
    cycleFrames(targetOverlay, theme.targetOverlay, getThemeLayout(theme).targetFrameMs);
  }

  if (theme.targetFrontlay.length) {
    cycleFrames(targetFront, theme.targetFrontlay, getThemeLayout(theme).targetFrameMs);
  }

  if (theme.targetFront.length) {
    if (theme.targetFront.length > 1) {
      cycleFrames(targetFront, theme.targetFront, getThemeLayout(theme).targetFrameMs);
    } else {
      const frontFrame = createImage(theme.targetFront[0], "v2-target-image v2-target-front-image");
      targetFront.appendChild(frontFrame);
    }
  }

  if (theme.targetStickies.length && theme.id !== "pool_splash_red") {
    const stickyList =
      theme.id === "pool_splash_red" ? [...theme.targetStickies].reverse() : theme.targetStickies;
    placeTargetDecorations(stickyList, targetFront, "v2-target-sticky");
  }
}

function setTargetStageVisible(visible) {
  const display = visible && state.settings?.targetVisible !== false ? "block" : "none";
  for (const node of [targetBack, targetOverlay, targetFront]) {
    node.style.display = display;
  }
}

function hasVisibleRunInProgress() {
  if (state.queue.length > 0) {
    return true;
  }

  return state.entities.some((entity) => {
    if (entity.removeNow || entity.elementRemoved) {
      return false;
    }

    if (!entity.landed) {
      return true;
    }

    return state.leaderEntityId !== entity.id;
  });
}

function syncTargetStageVisibility() {
  setTargetStageVisible(hasVisibleRunInProgress());
}

function calculateTargetAnchorY() {
  return calculateTargetTop() + 320;
}

function calculateTargetTop() {
  const theme = state.theme;
  if (!theme) {
    return SCENE_HEIGHT - 88;
  }

  const layout = getThemeLayout(theme);
  const visuals = getThemeVisuals(theme);
  return SCENE_HEIGHT - visuals.targetHeight + layout.targetBottomInset;
}

function calculateLandingY() {
  const theme = state.theme;
  if (!theme) {
    return calculateTargetTop() + 232;
  }

  const layout = getThemeLayout(theme);
  const visuals = getThemeVisuals(theme);
  if (theme.targetWalls > 0) {
    if (typeof layout.wallSurfaceVisibleOffset === "number") {
      return calculateTargetTop() + layout.wallSurfaceVisibleOffset;
    }

    const hiddenPadding = 320 - visuals.targetHeight;
    return calculateTargetTop() + Math.max(0, layout.wallSurfaceFromTop - hiddenPadding);
  }

  if (typeof layout.surfaceVisibleOffset === "number") {
    return calculateTargetTop() + layout.surfaceVisibleOffset;
  }

  const hiddenPadding = 320 - visuals.targetHeight;
  return calculateTargetTop() + Math.max(0, layout.surfaceFromTop - hiddenPadding);
}

function updateTargetPlacement() {
  const theme = state.theme;
  if (!theme) {
    return;
  }

  const targetTop = calculateTargetTop();
  const visuals = getThemeVisuals(theme);

  for (const node of [targetBack, targetOverlay, targetFront]) {
    node.style.left = `${state.targetX - visuals.targetWidth / 2}px`;
    node.style.top = `${targetTop}px`;
    node.style.width = `${visuals.targetWidth}px`;
    node.style.height = `${visuals.targetHeight}px`;
  }
}

function pickTargetX(mode) {
  const theme = state.theme;
  const visuals = getThemeVisuals(theme);
  const margin = Math.max(120, visuals.targetWidth / 2 + 80);
  const positions = {
    left: margin,
    center: SCENE_WIDTH / 2,
    right: SCENE_WIDTH - margin,
  };

  if (mode === "random") {
    return positions[pickRandom(["left", "center", "right"])];
  }

  return positions[mode] ?? positions.center;
}

function createEntityElement(message, parachuteSrc, characterFrames) {
  const root = document.createElement("article");
  root.className = "v2-entity";

  const parachute = createImage(parachuteSrc, "v2-entity-parachute");
  const body = document.createElement("div");
  body.className = "v2-entity-body";

  let character = null;
  let fallback = null;

  if (characterFrames?.front?.length) {
    character = createImage(characterFrames.front[0], "v2-entity-character");
    character.addEventListener(
      "load",
      () => {
        character.dataset.loaded = "true";
      },
      { once: true },
    );
    character.addEventListener(
      "error",
      () => {
        character.remove();
        if (!fallback) {
          fallback = createFallbackCharacter();
          body.appendChild(fallback);
        }
      },
      { once: true },
    );
    body.appendChild(character);
  } else {
    fallback = createFallbackCharacter();
    body.appendChild(fallback);
  }

  const label = document.createElement("div");
  label.className = "v2-entity-label";
  label.textContent = message.username;
  label.style.color = message.color || "#f3fbff";
  label.style.display = state.settings?.labelsVisible === false ? "none" : "block";

  const meta = document.createElement("div");
  meta.className = "v2-entity-meta";

  const scoreWrap = document.createElement("div");
  scoreWrap.className = "v2-entity-score-wrap";
  scoreWrap.style.display = "none";

  const leaderStar = createImage(LEADER_STAR_SRC, "v2-entity-leader-star");
  leaderStar.style.display = "none";

  const score = document.createElement("div");
  score.className = "v2-entity-score";
  score.textContent = "";

  scoreWrap.appendChild(leaderStar);
  scoreWrap.appendChild(score);
  meta.appendChild(scoreWrap);
  meta.appendChild(label);

  root.appendChild(parachute);
  root.appendChild(body);
  entitiesLayer.appendChild(root);
  effectsLayer.appendChild(meta);

  return { root, meta, parachute, body, label, scoreWrap, score, leaderStar, character };
}

function removeEntityElement(entity) {
  if (entity.elementRemoved) {
    return;
  }

  entity.elementRemoved = true;
  releaseAutoCooldown(entity);
  if (state.leaderEntityId === entity.id) {
    state.leaderEntityId = null;
    state.leaderScore = 0;
  }
  entity.element.root.remove();
  entity.element.meta?.remove();
}

function triggerEffect(frameList, x, y, className) {
  if (!frameList?.length || state.settings?.effectsVisible === false) {
    return;
  }

  const effect = document.createElement("div");
  effect.className = `v2-effect ${className}`;
  effect.style.left = `${x}px`;
  effect.style.top = `${y}px`;
  const image = createImage(frameList[0], "v2-effect-image");
  effect.appendChild(image);
  effectsLayer.appendChild(effect);

  let index = 0;
  const interval = window.setInterval(() => {
    index += 1;
    if (index >= frameList.length) {
      window.clearInterval(interval);
      effect.remove();
      return;
    }

    image.src = frameList[index];
  }, FRAME_INTERVAL_MS);
}

function triggerLandingEffects(theme, x, y) {
  const frames =
    theme.targetSplishsplash.length
      ? theme.targetSplishsplash
      : theme.targetBoosh.length
        ? theme.targetBoosh
        : theme.targetSplash;

  if (!frames?.length) {
    return;
  }

  if (theme.id === "autumn") {
    triggerEffect(frames, x - 34, y - 2, "v2-side-effect v2-autumn-side-effect");
    triggerEffect(frames, x + 34, y - 2, "v2-side-effect v2-autumn-side-effect");
    return;
  }

  triggerEffect(frames, x - 26, y + 6, "v2-side-effect");
  triggerEffect(frames, x + 26, y + 6, "v2-side-effect");
}

function getCurrentLeader() {
  if (!state.leaderEntityId) {
    return null;
  }

  return state.entities.find((entity) => entity.id === state.leaderEntityId) ?? null;
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function pickSpawnX() {
  const min = -SPAWN_OUTSIDE_X;
  const max = SCENE_WIDTH + SPAWN_OUTSIDE_X;
  let best = randomBetween(min, max);
  let bestScore = -1;

  for (let attempt = 0; attempt < SPAWN_X_RETRY; attempt += 1) {
    const candidate = randomBetween(min, max);
    const nearestDistance = state.recentSpawnXs.length
      ? Math.min(...state.recentSpawnXs.map((value) => Math.abs(value - candidate)))
      : 9999;

    if (nearestDistance > bestScore) {
      best = candidate;
      bestScore = nearestDistance;
    }
  }

  state.recentSpawnXs.push(best);
  if (state.recentSpawnXs.length > 10) {
    state.recentSpawnXs.shift();
  }

  return best;
}

function createSpawnMotion() {
  const directionRoll = Math.random();
  const bucket = pickRandom(SPEED_BUCKETS);
  const magnitude = randomBetween(bucket.min, bucket.max);
  const direction = directionRoll < 0.34 ? -1 : directionRoll > 0.66 ? 1 : (Math.random() - 0.5) * 0.45;
  return {
    x: pickSpawnX(),
    y: randomBetween(SPAWN_MIN_Y, SPAWN_MAX_Y),
    vx: magnitude * direction,
    vy: randomBetween(0, 18),
    driftStrength: randomBetween(26, 62),
    driftFrequency: randomBetween(1.0, 2.1),
    driftPhase: Math.random() * Math.PI * 2,
    turbulence: randomBetween(10, 28),
    descentBias: randomBetween(34, 56),
  };
}

function spawnMessage(message) {
  if (!state.theme) {
    return;
  }

  setTargetStageVisible(true);
  const theme = state.theme;
  const parachuteSrc = pickRandom(theme.parachutes) || "";
  const characterFrames = pickRandom(theme.characters || []) || null;
  const element = createEntityElement(message, parachuteSrc, characterFrames);
  const spawnMotion = createSpawnMotion();

  const entity = {
    id: message.id,
    message,
    x: spawnMotion.x,
    y: spawnMotion.y,
    vx: spawnMotion.vx,
    vy: spawnMotion.vy,
    rotationOffset: Math.random() * Math.PI,
    landed: false,
    landedAt: 0,
    parachuteScale: 0,
    characterFrames,
    frameIndex: Math.floor(Math.random() * 10),
    frameTimer: 0,
    score: 0,
    targetRelativeX: 0,
    flapPlayed: false,
    isLeader: false,
    removeNow: false,
    scoreChatAnnounced: false,
    cooldownReleased: false,
    elementRemoved: false,
    driftStrength: spawnMotion.driftStrength,
    driftFrequency: spawnMotion.driftFrequency,
    driftPhase: spawnMotion.driftPhase,
    turbulence: spawnMotion.turbulence,
      descentBias: spawnMotion.descentBias,
      missed: false,
      element,
    };

  state.entities.push(entity);
  playSound(theme.sounds.drop, 0.5);
}

function queueMessage(message) {
  if (!message?.id || state.seenMessageIds.has(message.id)) {
    return;
  }

  state.seenMessageIds.add(message.id);
  state.queue.push(message);
  setTargetStageVisible(true);
}

function getCollisionHitbox(entity) {
  const sprite = entity.element.character;
  const naturalWidth = sprite?.naturalWidth || 64;
  const naturalHeight = sprite?.naturalHeight || 64;
  const fitSize = 72;
  const aspect = naturalWidth / Math.max(1, naturalHeight);

  let renderedWidth = fitSize;
  let renderedHeight = fitSize;

  if (aspect > 1) {
    renderedHeight = fitSize / aspect;
  } else {
    renderedWidth = fitSize * aspect;
  }

  const width = Math.max(24, renderedWidth * 0.68);
  const height = Math.max(28, renderedHeight * 0.8);

  return {
    centerX: entity.x,
    centerY: entity.y + 8,
    halfWidth: width / 2,
    halfHeight: height / 2,
  };
}

function resolveEntityCollisions(dt) {
  for (let index = 0; index < state.entities.length; index += 1) {
    const first = state.entities[index];
    if (first.landed) {
      continue;
    }

      for (let inner = index + 1; inner < state.entities.length; inner += 1) {
        const second = state.entities[inner];
        if (second.landed) {
          continue;
        }

        const firstBox = getCollisionHitbox(first);
        const secondBox = getCollisionHitbox(second);
        const dx = secondBox.centerX - firstBox.centerX;
        const dy = secondBox.centerY - firstBox.centerY;
        const overlapX = firstBox.halfWidth + secondBox.halfWidth - Math.abs(dx);
        const overlapY = firstBox.halfHeight + secondBox.halfHeight - Math.abs(dy);

        if (overlapX <= 0 || overlapY <= 0) {
          continue;
        }

        const distance = Math.hypot(dx, dy) || 0.0001;
        const nx = dx / distance;
        const ny = dy / distance;
        const overlap = Math.min(overlapX, overlapY);

        first.x -= nx * overlap * 0.5;
        first.y -= ny * overlap * 0.5;
        second.x += nx * overlap * 0.5;
        second.y += ny * overlap * 0.5;

      const relativeVelocityX = second.vx - first.vx;
      const relativeVelocityY = second.vy - first.vy;
      const separatingSpeed = relativeVelocityX * nx + relativeVelocityY * ny;

      if (separatingSpeed > 0) {
        continue;
      }

      const impactSpeed = Math.abs(separatingSpeed);
        const bounce = 1.28;
        const impulse = (-(1 + bounce) * separatingSpeed) / 2;
        const impulseX = impulse * nx;
        const impulseY = impulse * ny;
        const tangentX = -ny;
        const tangentY = nx;
        const tangentJitter = (Math.random() - 0.5) * Math.max(72, impactSpeed * 0.82);
        const verticalJitter = (Math.random() - 0.5) * Math.max(20, impactSpeed * 0.18);

      first.vx -= impulseX + tangentX * tangentJitter;
      first.vy -= impulseY + tangentY * tangentJitter + verticalJitter;
      second.vx += impulseX + tangentX * tangentJitter;
      second.vy += impulseY + tangentY * tangentJitter - verticalJitter;

      first.vx = clamp(first.vx, -MAX_HORIZONTAL_SPEED, MAX_HORIZONTAL_SPEED);
      second.vx = clamp(second.vx, -MAX_HORIZONTAL_SPEED, MAX_HORIZONTAL_SPEED);
      first.vy = clamp(first.vy, -MAX_VERTICAL_SPEED, MAX_VERTICAL_SPEED);
      second.vy = clamp(second.vy, -MAX_VERTICAL_SPEED, MAX_VERTICAL_SPEED);

      first.rotationOffset -= dt * (8 + impactSpeed * 0.02);
      second.rotationOffset += dt * (8 + impactSpeed * 0.02);
    }
  }
}

function updateClouds(dt) {
  for (const cloud of state.clouds) {
    cloud.x -= cloud.speed * dt;

    if (cloud.x < -300) {
      cloud.x = SCENE_WIDTH + 200;
      cloud.y = Math.random() * 340;
      cloud.speed = 18 + Math.random() * 90;
    }

    cloud.image.style.transform = `translate(${cloud.x}px, ${cloud.y}px) scale(${cloud.scale})`;
  }
}

function updateTarget(dt) {
  const theme = state.theme;
  if (!theme) {
    return;
  }
  state.targetRockPhase = 0;

  for (const node of [targetBack, targetOverlay, targetFront]) {
    node.style.left = `${state.targetX - theme.targetWidth / 2}px`;
    node.style.top = `${calculateTargetTop()}px`;
  }
}

function updateEntity(entity, dt, now) {
  const theme = state.theme;
  if (!theme) {
    return;
  }

  const layout = getThemeLayout(theme);
  const landingY = calculateLandingY();
  const targetHalf = theme.targetWidth / 2;
  const dxFromTarget = entity.x - state.targetX;
  const distanceFromTarget = Math.abs(dxFromTarget);
  const hasTargetWalls = theme.targetWalls > 0;
  const poolInnerHalf = Math.max(10, targetHalf - theme.targetWalls - 8);
  const poolOuterHalf = targetHalf - 6;
  const poolInnerLeft = state.targetX - poolInnerHalf + 6;
  const poolInnerRight = state.targetX + poolInnerHalf - 6;

    if (!entity.landed) {
        if (entity.y <= OPEN_Y) {
          entity.vy += GRAVITY * dt;
        } else {
        const glideTarget =
          entity.descentBias +
          Math.sin(now / 1000 * (entity.driftFrequency * 0.9) + entity.driftPhase * 0.6) * 3.6;
        entity.vy += (glideTarget - entity.vy) * Math.min(1, dt * 7.6);
        entity.vy += GRAVITY * dt * 0.045;
        entity.vy = Math.min(entity.vy, GLIDE_VERTICAL_CLAMP + entity.descentBias * 0.12);
        entity.parachuteScale = clamp(0.3 * (entity.y - OPEN_Y), 0, 3);

        if (!entity.flapPlayed && entity.parachuteScale > 0) {
          playSound(theme.sounds.parachute, 0.4);
          entity.flapPlayed = true;
      }
    }

    const driftForce =
      Math.sin(now / 1000 * entity.driftFrequency + entity.driftPhase) * entity.driftStrength;
      const turbulenceForce =
        Math.sin(now / 1000 * (entity.driftFrequency * 2.4) + entity.driftPhase * 1.7) *
        entity.turbulence;
      entity.vx += (driftForce + turbulenceForce) * dt;
      entity.vy += Math.sin(now / 1000 * (entity.driftFrequency * 1.7) + entity.driftPhase) * 4 * dt;

      entity.x += entity.vx * dt;
      entity.y += entity.vy * dt;
      entity.vx *= entity.y > OPEN_Y ? 0.99997 : 0.9996;
      entity.vy *= entity.y > OPEN_Y ? 0.99998 : 1;

        if (!entity.missed && entity.y >= landingY - LANDING_SOFT_ZONE) {
          const landingMix = clamp((entity.y - (landingY - LANDING_SOFT_ZONE)) / LANDING_SOFT_ZONE, 0, 1);
          const softDescent = Math.min(entity.descentBias, GLIDE_SPEED + 8);
          entity.vy += (softDescent - entity.vy) * Math.min(1, dt * (1.8 + landingMix * 0.8));
          entity.vx *= 1 - 0.012 * landingMix;
        }

      if (entity.x < 18 || entity.x > SCENE_WIDTH - 18) {
        const bouncedSpeed = Math.max(220, Math.abs(entity.vx) * (WALL_BOUNCE + Math.random() * 0.05));
        entity.vx = clamp(entity.x < 18 ? bouncedSpeed : -bouncedSpeed, -MAX_HORIZONTAL_SPEED, MAX_HORIZONTAL_SPEED);
        entity.x = clamp(entity.x, 18, SCENE_WIDTH - 18);
        entity.vy = clamp(entity.vy + randomBetween(-16, 12), -MAX_VERTICAL_SPEED, MAX_VERTICAL_SPEED);
        entity.rotationOffset += entity.vx > 0 ? 0.35 : -0.35;
      }

      if (
        !entity.missed &&
        hasTargetWalls &&
        entity.y >= landingY - 34 &&
        distanceFromTarget > poolInnerHalf &&
        distanceFromTarget < poolOuterHalf
        ) {
        const direction = dxFromTarget >= 0 ? 1 : -1;
        entity.vx = -direction * Math.max(220, Math.abs(entity.vx) * 1.12);
        entity.vy = clamp(entity.vy + randomBetween(-20, 14), -MAX_VERTICAL_SPEED, MAX_VERTICAL_SPEED);
        entity.rotationOffset += direction * 0.45;
      }

      if (entity.missed) {
        entity.parachuteScale = 0;
        entity.vy += GRAVITY * dt * 0.16;
        entity.vy = clamp(entity.vy, -MAX_VERTICAL_SPEED, MAX_VERTICAL_SPEED);
        if (entity.y >= MISS_FLOOR_Y) {
          entity.landed = true;
          entity.landedAt = now;
          entity.score = 0;
          entity.y = MISS_FLOOR_Y;
        }
      } else if (entity.y >= landingY) {
        const touchY = entity.y;
        const score =
          theme.targetWalls > 0
            ? distanceFromTarget <= poolInnerHalf
              ? (100 * Math.max(0, poolInnerHalf - Math.abs(state.targetX - entity.x))) /
                Math.max(1, poolInnerHalf)
              : 0
            : (100 * Math.max(0, targetHalf - Math.abs(state.targetX - entity.x))) /
              Math.max(1, targetHalf);
        entity.score = score;

        if (score > 0) {
          entity.landed = true;
          entity.landedAt = now;
          entity.targetRelativeX = entity.x - state.targetX;
          entity.parachuteScale = 0;
        }

        if (score > state.leaderScore) {
          const previousLeaderId = state.leaderEntityId;
          state.leaderScore = score;
          state.leaderEntityId = entity.id;

        if (previousLeaderId && previousLeaderId !== entity.id) {
          const previousLeader = state.entities.find((item) => item.id === previousLeaderId);
          if (previousLeader) {
            previousLeader.removeNow = true;
            removeEntityElement(previousLeader);
          }
        }
      }

        if (score > 0) {
          triggerLandingEffects(theme, entity.x, touchY);
          entity.y = touchY;
          entity.targetRelativeX = entity.x - state.targetX;
          announceScoreToChat(entity);
          releaseAutoCooldown(entity);
          playSound(theme.sounds.target, 0.55);
        } else if (layout.naturalMiss) {
          entity.missed = true;
          entity.parachuteScale = 0;
          entity.vy = Math.max(entity.vy, 110);
        } else {
          entity.landed = true;
          entity.landedAt = now;
          entity.parachuteScale = 0;
          entity.y = Math.max(touchY, MISS_FLOOR_Y);
        }
      }
  } else {
    entity.isLeader = state.leaderEntityId === entity.id;

    if (entity.removeNow) {
      return false;
    }

    if (now - entity.landedAt >= Math.max(1, Number(state.settings?.displaySeconds ?? 8)) * 1000) {
      removeEntityElement(entity);
      return false;
    }
  }

  const frontFrameCount = entity.characterFrames?.front?.length ?? 1;
  if (!entity.landed) {
    entity.frameTimer += dt * 1000;
    if (entity.frameTimer >= CHARACTER_FRAME_MS) {
      entity.frameTimer = 0;
      entity.frameIndex = (entity.frameIndex + 1) % Math.max(1, frontFrameCount);
    }
  }

  const angle = Math.sin(entity.rotationOffset + now / 1000) * (Math.PI / 16);
  const visualScale = entity.parachuteScale / 3;
  const parachuteAnchorY = getThemeLayout(theme).parachuteAnchor - theme.parachuteOffset;
  const landedOpacity = entity.landed && entity.score <= 0 ? "0.5" : "1";
  const hasScore = entity.landed && entity.score > 0;

  entity.element.root.style.left = "0px";
  entity.element.root.style.top = "0px";
  entity.element.root.style.transform = `translate(${entity.x - 110}px, ${entity.y - 110}px)`;
  entity.element.meta.style.left = "0px";
  entity.element.meta.style.top = "0px";
  entity.element.meta.style.transform = `translate(${entity.x - 110}px, ${entity.y - 110}px)`;
  entity.element.root.dataset.landed = entity.landed ? "true" : "false";
  entity.element.meta.dataset.leader = entity.isLeader ? "true" : "false";
  entity.element.parachute.style.opacity = entity.parachuteScale > 0 ? "1" : "0";
  entity.element.parachute.style.transform = `translate(-50%, -100%) rotate(${angle}rad) scale(${visualScale})`;
  entity.element.parachute.style.top = `${parachuteAnchorY}px`;
  entity.element.body.style.transform = entity.landed
    ? "translate(-50%, -50%) rotate(0rad)"
    : `translate(-50%, -50%) rotate(${angle * 0.45}rad)`;
  entity.element.body.style.opacity = landedOpacity;
  entity.element.label.style.opacity = entity.landed ? landedOpacity : "0.96";
  entity.element.scoreWrap.style.display = hasScore ? "inline-flex" : "none";
  entity.element.score.textContent = hasScore ? `${entity.score.toFixed(2)}` : "";
  entity.element.scoreWrap.style.opacity = landedOpacity;
  entity.element.root.dataset.leader = entity.isLeader ? "true" : "false";

  if (entity.element.character && entity.characterFrames) {
    const frameList = entity.characterFrames.front;
    const nextFrame = frameList?.[entity.frameIndex % frameList.length];
    if (nextFrame) {
      entity.element.character.src = nextFrame;
    }
  }

  return true;
}

function flushQueue(now) {
  if (!state.queue.length) {
    return;
  }

  const burstMode = state.queue[0]?.badges?.includes("Burst");
  if (burstMode) {
    while (state.queue[0]?.badges?.includes("Burst")) {
      spawnMessage(state.queue.shift());
    }
    state.lastSpawnAt = now;
    return;
  }

  if (now - state.lastSpawnAt < SPAWN_GAP_MS) {
    return;
  }

  state.lastSpawnAt = now;
  spawnMessage(state.queue.shift());
}

function animate(now) {
  const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
  state.lastFrame = now;

  flushQueue(now);
  updateClouds(dt);
  updateTarget(dt);

  state.entities = state.entities.filter((entity) => updateEntity(entity, dt, now) !== false);
  resolveEntityCollisions(dt);
  const leader = getCurrentLeader();
  state.entities.forEach((entity) => {
    updateEntity(entity, 0, now);
    entity.element.leaderStar.style.display = leader && leader.id === entity.id ? "block" : "none";
  });
  syncTargetStageVisibility();
  state.animationHandle = window.requestAnimationFrame(animate);
}

function attachStream() {
  if (state.stream) {
    state.stream.close();
  }

  const stream = new EventSource("/api/stream");
  stream.onmessage = (event) => {
    const payload = JSON.parse(event.data);
    if (payload.type === "ready") {
      return;
    }

    if (payload.type === "reset") {
      resetOverlayState();
      return;
    }

    if (payload.type === "reload") {
      window.location.reload();
      return;
    }

    queueMessage(payload);
  };

  state.stream = stream;
}

function setSceneScale(theme) {
  const width = theme.sceneWidth || SCENE_WIDTH;
  const height = theme.sceneHeight || SCENE_HEIGHT;
  const scale = Math.min(window.innerWidth / width, window.innerHeight / height);

  scene.style.width = `${width}px`;
  scene.style.height = `${height}px`;
  scene.style.transform = `translateX(-50%) scale(${scale})`;
}

async function loadConfig() {
  const payload = await fetchJson("/api/v2/config");
  state.settings = payload.data.settings;
  state.theme = payload.data.theme;
  setSceneScale(state.theme);
  applyTextSizing();
  state.signature = JSON.stringify({
    theme: state.settings.theme,
    targetMovement: state.settings.targetMovement,
    autoCooldown: state.settings.autoCooldown,
    displaySeconds: state.settings.displaySeconds,
    labelFontSize: state.settings.labelFontSize,
    scoreFontSize: state.settings.scoreFontSize,
    starSize: state.settings.starSize,
    soundEnabled: state.settings.soundEnabled,
    soundVolume: state.settings.soundVolume,
    scoreChatEnabled: state.settings.scoreChatEnabled,
    backgroundVisible: state.settings.backgroundVisible,
    command: state.settings.command,
    cloudsVisible: state.settings.cloudsVisible,
    targetVisible: state.settings.targetVisible,
    effectsVisible: state.settings.effectsVisible,
    labelsVisible: state.settings.labelsVisible,
  });
}

function buildScene() {
  hideError();

  if (!state.theme) {
    showError("Tema bilgisi yuklenemedi.");
    return;
  }

  applyThemeVisualSizing();
  background.removeAttribute("src");
  background.style.display = "none";
  state.targetX = pickTargetX(state.settings?.targetMovement);
  state.targetDirection = Math.random() > 0.5 ? 1 : -1;
  resetOverlayState();
  buildClouds();
  buildTarget();
  updateTargetPlacement();
  syncTargetStageVisibility();
}

async function refreshIfChanged() {
  try {
    const payload = await fetchJson("/api/v2/config");
    const nextSignature = JSON.stringify({
      theme: payload.data.settings.theme,
      targetMovement: payload.data.settings.targetMovement,
      autoCooldown: payload.data.settings.autoCooldown,
      displaySeconds: payload.data.settings.displaySeconds,
      labelFontSize: payload.data.settings.labelFontSize,
      scoreFontSize: payload.data.settings.scoreFontSize,
      starSize: payload.data.settings.starSize,
      soundEnabled: payload.data.settings.soundEnabled,
      soundVolume: payload.data.settings.soundVolume,
      scoreChatEnabled: payload.data.settings.scoreChatEnabled,
      backgroundVisible: payload.data.settings.backgroundVisible,
      cloudsVisible: payload.data.settings.cloudsVisible,
      targetVisible: payload.data.settings.targetVisible,
      effectsVisible: payload.data.settings.effectsVisible,
      labelsVisible: payload.data.settings.labelsVisible,
      command: payload.data.settings.command,
    });

    if (nextSignature !== state.signature) {
      const hasActiveRun = state.entities.length > 0 || state.queue.length > 0;

      if (hasActiveRun) {
        return;
      }

      window.location.reload();
    }
  } catch {
    return;
  }
}

async function bootstrap() {
  await loadConfig();
  buildScene();
  attachStream();

  if (state.animationHandle) {
    window.cancelAnimationFrame(state.animationHandle);
  }

  state.lastFrame = performance.now();
  state.animationHandle = window.requestAnimationFrame(animate);
  window.addEventListener("resize", () => {
    if (state.theme) {
      setSceneScale(state.theme);
    }
  });
}

bootstrap().catch((error) => {
  showError(error instanceof Error ? error.message : "Overlay baslatilamadi.");
});
