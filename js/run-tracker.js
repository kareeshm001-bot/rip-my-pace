/**
 * Outdoor GPS tracking + treadmill distance helper.
 */
window.RunTracker = (() => {
  let watchId = null;
  let map = null;
  let marker = null;
  let pathLine = null;
  let points = [];
  let distanceM = 0;
  let surface = "outdoor";
  let running = false;
  let lastTick = null;
  let tmSpeedKmh = 8;
  let tmTimer = null;

  const listeners = new Set();

  function emit(event, data) {
    listeners.forEach((fn) => {
      try {
        fn(event, data);
      } catch {
        /* ignore */
      }
    });
  }

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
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

  function formatPace(secPerKm) {
    if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return "—";
    const s = Math.round(secPerKm);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, "0")}/km`;
  }

  function ensureMap(container) {
    if (!window.L) return null;
    if (map) {
      setTimeout(() => map.invalidateSize(), 100);
      return map;
    }
    map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
    }).setView([1.3521, 103.8198], 14); // default SG-ish until GPS

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    pathLine = L.polyline([], {
      color: "#e69500",
      weight: 5,
      opacity: 0.9,
    }).addTo(map);

    const icon = L.divIcon({
      className: "runner-marker",
      html: '<div class="runner-avatar"></div>',
      iconSize: [28, 28],
      iconAnchor: [14, 28],
    });
    marker = L.marker(map.getCenter(), { icon }).addTo(map);
    setTimeout(() => map.invalidateSize(), 150);
    return map;
  }

  function setSurface(s) {
    surface = s === "treadmill" ? "treadmill" : "outdoor";
    emit("surface", { surface });
  }

  function setTreadmillSpeed(kmh) {
    tmSpeedKmh = Math.max(1, Math.min(30, Number(kmh) || 8));
  }

  function addManualKm(km) {
    distanceM += Math.max(0, Number(km) || 0) * 1000;
    emit("update", snapshot());
  }

  function snapshot(extra = {}) {
    const km = distanceM / 1000;
    return {
      surface,
      distanceM,
      distanceKm: Math.round(km * 1000) / 1000,
      points: points.slice(),
      last: points[points.length - 1] || null,
      paceLabel: extra.elapsedSec > 0 && km > 0.02 ? formatPace(extra.elapsedSec / km) : "—",
      ...extra,
    };
  }

  function onPosition(pos) {
    if (!running || surface !== "outdoor") return;
    const { latitude, longitude, accuracy } = pos.coords;
    if (accuracy && accuracy > 80) {
      emit("gps", { status: `Weak GPS (±${Math.round(accuracy)} m)` });
      // still accept but soft
    }
    const pt = { lat: latitude, lng: longitude, t: Date.now(), accuracy };
    if (points.length) {
      const d = haversineM(points[points.length - 1], pt);
      // filter GPS noise
      if (d > 1.2 && d < 80) distanceM += d;
    }
    points.push(pt);
    if (marker) marker.setLatLng([pt.lat, pt.lng]);
    if (pathLine) {
      pathLine.addLatLng([pt.lat, pt.lng]);
    }
    if (map) {
      map.panTo([pt.lat, pt.lng], { animate: true, duration: 0.4 });
    }
    reverseGeocode(pt.lat, pt.lng);
    emit("update", snapshot());
    emit("gps", { status: accuracy ? `GPS ±${Math.round(accuracy)} m` : "GPS active" });
  }

  let geoTimer = 0;
  function reverseGeocode(lat, lng) {
    const now = Date.now();
    if (now - geoTimer < 12000) return;
    geoTimer = now;
    // Nominatim — polite usage, low frequency
    fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
      { headers: { Accept: "application/json" } }
    )
      .then((r) => r.json())
      .then((data) => {
        const label =
          data.address?.suburb ||
          data.address?.neighbourhood ||
          data.address?.city ||
          data.address?.town ||
          data.address?.village ||
          data.name ||
          data.display_name?.split(",").slice(0, 2).join(",") ||
          `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        emit("location", { label, lat, lng, raw: data.display_name });
      })
      .catch(() => {
        emit("location", { label: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lng });
      });
  }

  function startOutdoor(mapEl) {
    ensureMap(mapEl);
    if (!navigator.geolocation) {
      emit("gps", { status: "Geolocation not supported on this device" });
      return false;
    }
    watchId = navigator.geolocation.watchPosition(onPosition, (err) => {
      emit("gps", { status: err.message || "GPS error" });
    }, {
      enableHighAccuracy: true,
      maximumAge: 1000,
      timeout: 15000,
    });
    // seed one fix
    navigator.geolocation.getCurrentPosition(onPosition, () => {}, { enableHighAccuracy: true });
    return true;
  }

  function startTreadmill() {
    lastTick = Date.now();
    if (tmTimer) clearInterval(tmTimer);
    tmTimer = setInterval(() => {
      if (!running || surface !== "treadmill") return;
      const now = Date.now();
      const dtH = (now - lastTick) / 3600000;
      lastTick = now;
      distanceM += tmSpeedKmh * dtH * 1000;
      emit("update", snapshot());
    }, 1000);
  }

  function start({ surface: s, mapEl }) {
    setSurface(s);
    running = true;
    if (surface === "outdoor") startOutdoor(mapEl);
    else startTreadmill();
    emit("start", snapshot());
  }

  function pause() {
    running = false;
    if (watchId != null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (tmTimer) {
      clearInterval(tmTimer);
      tmTimer = null;
    }
    emit("pause", snapshot());
  }

  function resume({ mapEl }) {
    running = true;
    if (surface === "outdoor") startOutdoor(mapEl);
    else {
      lastTick = Date.now();
      startTreadmill();
    }
    emit("resume", snapshot());
  }

  function reset() {
    pause();
    points = [];
    distanceM = 0;
    if (pathLine) pathLine.setLatLngs([]);
    emit("reset", snapshot());
  }

  function resize() {
    if (map) setTimeout(() => map.invalidateSize(), 80);
  }

  return {
    on,
    start,
    pause,
    resume,
    reset,
    setSurface,
    setTreadmillSpeed,
    addManualKm,
    ensureMap,
    resize,
    snapshot,
    formatPace,
    getDistanceKm: () => distanceM / 1000,
    getSurface: () => surface,
  };
})();
