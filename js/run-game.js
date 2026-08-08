/**
 * Map chase game: Pac-Man eats calorie-coins along the run path.
 * A chaser (Blink) closes in if you slow, pause, or quit early.
 * 3 hearts (lives). Fail = eaten + "don't give up". Finish = score board.
 */
window.RunGame = (() => {
  const LIVES_KEY = "restart-running-lives-v1";
  const MAX_LIVES = 3;

  let active = false;
  let score = 0;
  let coinsEaten = 0;
  let calories = 0;
  let threat = 0; // 0–100, chaser proximity
  let coins = []; // { id, lat, lng, kcal, points, marker, eaten }
  let coinId = 0;
  let lastSpawnDistM = 0;
  let lastMoveAt = 0;
  let lastPos = null;
  let tickTimer = null;
  let finishedClean = false;
  let sessionTargetMin = 20;
  let map = null;
  let pacMarker = null;
  let chaseMarker = null;
  let listeners = new Set();

  function emit(ev, data) {
    listeners.forEach((fn) => {
      try {
        fn(ev, data);
      } catch {
        /* ignore */
      }
    });
  }

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getLives() {
    const n = Number(localStorage.getItem(LIVES_KEY));
    if (!Number.isFinite(n) || n < 0) return MAX_LIVES;
    return Math.min(MAX_LIVES, n);
  }

  function setLives(n) {
    const v = Math.max(0, Math.min(MAX_LIVES, n));
    localStorage.setItem(LIVES_KEY, String(v));
    emit("lives", { lives: v });
    return v;
  }

  function heartsHtml(lives) {
    let s = "";
    for (let i = 0; i < MAX_LIVES; i++) {
      s += i < lives ? "❤️" : "🖤";
    }
    return s;
  }

  function snapshot() {
    return {
      score,
      coinsEaten,
      calories: Math.round(calories),
      threat: Math.round(threat),
      lives: getLives(),
      hearts: heartsHtml(getLives()),
      active,
      finishedClean,
    };
  }

  function randomOffset(lat, lng, meters) {
    const dLat = (meters / 111320) * (Math.random() - 0.5) * 2;
    const dLng = (meters / (111320 * Math.cos((lat * Math.PI) / 180))) * (Math.random() - 0.5) * 2;
    return { lat: lat + dLat, lng: lng + dLng };
  }

  function coinIcon(kcal) {
    if (!window.L) return null;
    return L.divIcon({
      className: "game-coin-marker",
      html: `<div class="game-coin" title="${kcal} kcal">●<span>${kcal}</span></div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }

  function pacIcon() {
    return L.divIcon({
      className: "game-entity-marker",
      html: `<div class="map-pac"></div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
  }

  function chaseIcon() {
    return L.divIcon({
      className: "game-entity-marker",
      html: `<div class="map-ghost">☠</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
  }

  function ensureEntities(lat, lng) {
    if (!map || !window.L) return;
    if (!pacMarker) {
      pacMarker = L.marker([lat, lng], { icon: pacIcon(), zIndexOffset: 1000 }).addTo(map);
    } else {
      pacMarker.setLatLng([lat, lng]);
    }
    // chaser trails behind based on threat (higher threat = closer)
    const backM = Math.max(8, 90 - threat * 0.75);
    const ang = Math.random() * Math.PI * 2;
    const dLat = (backM / 111320) * Math.cos(ang);
    const dLng = (backM / (111320 * Math.cos((lat * Math.PI) / 180))) * Math.sin(ang);
    const cLat = lat - dLat;
    const cLng = lng - dLng;
    if (!chaseMarker) {
      chaseMarker = L.marker([cLat, cLng], { icon: chaseIcon(), zIndexOffset: 900 }).addTo(map);
    } else {
      chaseMarker.setLatLng([cLat, cLng]);
    }
  }

  function spawnCoinNear(lat, lng) {
    if (!map || !window.L) return;
    // calorie coin values
    const table = [
      { kcal: 5, points: 50 },
      { kcal: 8, points: 80 },
      { kcal: 12, points: 120 },
      { kcal: 15, points: 180 },
      { kcal: 25, points: 300 }, // power pellet style
    ];
    const pick = table[Math.floor(Math.random() * table.length)];
    const pos = randomOffset(lat, lng, 18 + Math.random() * 35);
    const id = ++coinId;
    const marker = L.marker([pos.lat, pos.lng], { icon: coinIcon(pick.kcal) }).addTo(map);
    coins.push({
      id,
      lat: pos.lat,
      lng: pos.lng,
      kcal: pick.kcal,
      points: pick.points,
      marker,
      eaten: false,
    });
    // cap coins on map
    while (coins.filter((c) => !c.eaten).length > 18) {
      const old = coins.find((c) => !c.eaten);
      if (!old) break;
      old.eaten = true;
      if (old.marker) map.removeLayer(old.marker);
    }
  }

  function haversineM(a, b) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function tryEatCoins(lat, lng) {
    const reach = 22; // meters
    coins.forEach((c) => {
      if (c.eaten) return;
      const d = haversineM({ lat, lng }, c);
      if (d <= reach) {
        c.eaten = true;
        coinsEaten += 1;
        calories += c.kcal;
        score += c.points;
        if (c.marker && map) map.removeLayer(c.marker);
        // eating slows the chaser a bit
        threat = Math.max(0, threat - 8);
        emit("coin", { ...snapshot(), coin: c });
        waka();
      }
    });
  }

  function waka() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "square";
      o.frequency.value = 520;
      g.gain.value = 0.025;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      o.frequency.linearRampToValueAtTime(280, ctx.currentTime + 0.08);
      o.stop(ctx.currentTime + 0.09);
    } catch {
      /* optional */
    }
  }

  function start({ mapInstance, targetMinutes }) {
    stopInternal(false);
    map = mapInstance || null;
    sessionTargetMin = targetMinutes || 20;
    score = 0;
    coinsEaten = 0;
    calories = 0;
    threat = 12;
    coins = [];
    coinId = 0;
    lastSpawnDistM = 0;
    lastMoveAt = Date.now();
    lastPos = null;
    finishedClean = false;
    active = true;

    // seed coins if we already have a map center
    if (map) {
      const c = map.getCenter();
      for (let i = 0; i < 5; i++) spawnCoinNear(c.lat, c.lng);
      ensureEntities(c.lat, c.lng);
    }

    tickTimer = setInterval(gameTick, 500);
    emit("start", snapshot());
    emit("update", snapshot());
  }

  function onDistance({ lat, lng, distanceM, moving }) {
    if (!active) return;
    if (lat == null || lng == null) return;

    if (moving) lastMoveAt = Date.now();
    lastPos = { lat, lng };

    ensureEntities(lat, lng);
    tryEatCoins(lat, lng);

    // spawn coins every ~40–60 m of travel
    if (distanceM - lastSpawnDistM > 45 + Math.random() * 20) {
      lastSpawnDistM = distanceM;
      spawnCoinNear(lat, lng);
      // occasional second coin
      if (Math.random() > 0.55) spawnCoinNear(lat, lng);
    }

    // movement reduces threat
    if (moving) threat = Math.max(0, threat - 1.2);
    emit("update", snapshot());
  }

  /** Treadmill / no GPS: virtual lane forward */
  let virtualM = 0;
  function onVirtualProgress({ distanceKm, speedKmh }) {
    if (!active) return;
    const distM = (distanceKm || 0) * 1000;
    const moving = (speedKmh || 0) > 3;
    if (moving) lastMoveAt = Date.now();

    // fake lat/lng path for markers when no GPS
    if (!lastPos) lastPos = { lat: 1.3521, lng: 103.8198 };
    const step = Math.max(0, distM - virtualM);
    virtualM = distM;
    if (step > 0) {
      lastPos = {
        lat: lastPos.lat + step / 111320,
        lng: lastPos.lng + step / 111320 / 2,
      };
    }
    onDistance({ lat: lastPos.lat, lng: lastPos.lng, distanceM: distM, moving });
  }

  function gameTick() {
    if (!active) return;
    const idleMs = Date.now() - lastMoveAt;
    // Temple-run pressure: idle or slow = chaser gains
    if (idleMs > 2500) {
      threat = Math.min(100, threat + 3.5);
    } else if (idleMs > 1200) {
      threat = Math.min(100, threat + 1.5);
    } else {
      threat = Math.min(100, threat + 0.15); // always slight pressure
    }

    // keep chaser visually close
    if (lastPos) ensureEntities(lastPos.lat, lastPos.lng);

    emit("update", snapshot());

    if (threat >= 100) {
      // caught mid-run
      caught("The chaser caught up — keep moving next time!");
    }
  }

  function caught(reason) {
    if (!active) return;
    active = false;
    finishedClean = false;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    const lives = setLives(getLives() - 1);
    emit("caught", {
      ...snapshot(),
      lives,
      reason: reason || "Caught!",
      message: lives > 0 ? "DON'T GIVE UP!" : "NO LIVES LEFT — REST & COME BACK!",
    });
  }

  function completeSuccess() {
    if (!active && finishedClean) return snapshot();
    active = false;
    finishedClean = true;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    // bonus for finishing
    const bonus = 500 + coinsEaten * 10;
    score += bonus;
    // heal one heart if not full
    if (getLives() < MAX_LIVES) setLives(getLives() + 1);
    emit("victory", { ...snapshot(), bonus });
    return snapshot();
  }

  function abandon() {
    // quit / reset without finishing
    if (!active) return;
    caught("Workout not finished — the chaser got you!");
  }

  function stopInternal() {
    active = false;
    if (tickTimer) clearInterval(tickTimer);
    tickTimer = null;
    coins.forEach((c) => {
      if (c.marker && map) {
        try {
          map.removeLayer(c.marker);
        } catch {
          /* */
        }
      }
    });
    coins = [];
    if (pacMarker && map) {
      try {
        map.removeLayer(pacMarker);
      } catch {
        /* */
      }
    }
    if (chaseMarker && map) {
      try {
        map.removeLayer(chaseMarker);
      } catch {
        /* */
      }
    }
    pacMarker = null;
    chaseMarker = null;
    virtualM = 0;
  }

  function resetBoard() {
    stopInternal();
    score = 0;
    coinsEaten = 0;
    calories = 0;
    threat = 0;
    emit("update", snapshot());
  }

  return {
    on,
    start,
    onDistance,
    onVirtualProgress,
    completeSuccess,
    abandon,
    resetBoard,
    snapshot,
    getLives,
    setLives,
    heartsHtml,
    MAX_LIVES,
  };
})();
