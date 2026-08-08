(() => {
  const STORAGE_KEY = "restart-running-v6";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const state = {
    profile: null,
    plan: null,
    completed: {},
    view: "today",
    selectedWeek: null,
    selectedDayIndex: null,
    timer: {
      running: false,
      paused: false,
      stepIndex: 0,
      stepRemaining: 0,
      totalElapsed: 0,
      totalDuration: 0,
      intervalId: null,
    },
    surface: "outdoor",
  };

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (
        data.profile &&
        data.plan?.athlete?.standard &&
        data.plan.athlete.runnerType &&
        data.plan.athlete.pastLevel
      ) {
        state.profile = data.profile;
        state.plan = data.plan;
        state.completed = data.completed || {};
      }
    } catch {
      /* ignore */
    }
  }

  function save() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        profile: state.profile,
        plan: state.plan,
        completed: state.completed,
      })
    );
  }

  function todayDate() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }

  function parseDate(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function daysBetween(a, b) {
    return Math.round((b - a) / 86400000);
  }

  function getCurrentPlanPosition() {
    if (!state.profile || !state.plan) return { week: 1, dayIndex: 0 };
    const start = parseDate(state.profile.startDate);
    const offset = Math.max(0, daysBetween(start, todayDate()));
    const totalDays = state.plan.totalWeeks * 7;
    const clamped = Math.min(offset, totalDays - 1);
    return {
      week: Math.floor(clamped / 7) + 1,
      dayIndex: clamped % 7,
    };
  }

  function getSession(week, dayIndex) {
    const w = state.plan.weeks.find((x) => x.week === week);
    if (!w) return null;
    return w.days.find((d) => d.dayIndex === dayIndex) || null;
  }

  function sessionKey(week, dayIndex) {
    return `w${week}-d${dayIndex}`;
  }

  function isComplete(week, dayIndex) {
    return Boolean(state.completed[sessionKey(week, dayIndex)]);
  }

  function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function typeClass(type) {
    if (type === "rest") return "rest";
    if (type === "strength") return "strength";
    if (type === "quality") return "quality";
    if (type === "hiit") return "hiit";
    return "run";
  }

  function typeLabel(type, session) {
    if (type === "hiit") return "HIIT";
    if (session?.isInterval || (session?.structure && /\d+\s*m/.test(session.structure))) return "Intervals";
    return (
      {
        run: "Easy run",
        quality: "Hard / quality",
        rest: "Rest",
        strength: "Strength",
        hiit: "HIIT",
      }[type] || "Session"
    );
  }

  function effortLabel(effort) {
    if (effort === "hard") return "Hard";
    if (effort === "easy") return "Easy";
    return effort || "Easy";
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showView(name) {
    state.view = name;
    $$(".view").forEach((el) => {
      const id = el.id.replace("view-", "");
      const active = id === name;
      el.hidden = !active;
      el.classList.toggle("active", active);
    });

    const nav = $("#main-nav");
    if (state.plan) {
      nav.hidden = false;
      $$(".nav-btn").forEach((btn) => btn.classList.toggle("active", btn.dataset.view === name));
    } else {
      nav.hidden = true;
    }

    ensureAthleteBanner();
    if (name === "today") renderToday();
    if (name === "week") renderWeek();
    if (name === "plan") renderPlan();
    if (name === "progress") renderProgress();
    if (name === "settings") renderSettings();
  }

  function ensureAthleteBanner() {
    const banner = $("#athlete-banner");
    if (!banner) return;
    if (!state.plan?.athlete || state.view === "onboard") {
      banner.hidden = true;
      return;
    }
    const a = state.plan.athlete;
    banner.hidden = false;
    banner.innerHTML = `
      <strong>${escapeHtml(a.standardLabel || "")}</strong>
      · <strong>${escapeHtml(a.runnerTypeLabel || "")}</strong>
      · ${escapeHtml(a.pastLevelLabel || "")} → <strong>${escapeHtml(a.targetLevelLabel || "")}</strong>
      · ${escapeHtml(a.runModeLabel || "")}
      · 2× ${escapeHtml(a.conditionPlaceLabel || "")} HIIT
      · easy <strong>${escapeHtml(a.easyPaceLabel || "")}</strong>
    `;
  }

  function activeSessionRef() {
    const pos = getCurrentPlanPosition();
    const week = state.selectedWeek || pos.week;
    const dayIndex = state.selectedDayIndex != null ? state.selectedDayIndex : pos.dayIndex;
    return { session: getSession(week, dayIndex), week, dayIndex, pos };
  }

  function renderToday() {
    const { session, week, dayIndex, pos } = activeSessionRef();
    if (!session) return;

    if (state.selectedDayIndex == null) {
      // use today
    }

    $("#today-meta").textContent = `Week ${week} · ${session.dayName}${
      week === pos.week && dayIndex === pos.dayIndex ? " · Today" : ""
    } · ${effortLabel(session.effort)}`;
    $("#today-title").textContent = session.title;
    $("#today-summary").textContent = session.summary;

    const typeBadge = $("#today-type");
    typeBadge.textContent = typeLabel(session.type, session);
    typeBadge.className = `badge ${typeClass(session.type)}`;
    $("#today-duration").textContent = `${session.totalMinutes} min`;
    $("#today-distance").textContent = session.distanceLabel || "—";
    $("#today-pace").textContent = session.paceLabel || "—";

    const targets = $("#targets-card");
    const live = $("#live-run-card");
    const surfaceCard = $("#surface-card");
    const rest = $("#rest-panel");
    const stepsEl = $("#session-steps");

    if (session.type === "rest") {
      live.hidden = true;
      surfaceCard.hidden = true;
      targets.hidden = true;
      rest.hidden = false;
      stepsEl.innerHTML = "";
      rest.innerHTML = `
        <p class="eyebrow">Recovery day</p>
        <p class="big">${escapeHtml(session.title)}</p>
        <p class="lead">${escapeHtml(session.summary)}</p>
      `;
    } else {
      rest.hidden = true;
      live.hidden = false;
      const isRunLike = session.type === "run" || session.type === "quality";
      surfaceCard.hidden = !isRunLike;
      targets.hidden = false;

      if (session.type === "hiit" || session.type === "strength") {
        $("#target-distance").textContent = session.distanceLabel || "Conditioning";
        $("#target-pace").textContent = effortLabel(session.effort);
        $("#target-time").textContent = `${session.totalMinutes} min`;
        $("#target-structure").textContent = session.structure || session.summary;
      } else {
        $("#target-distance").textContent = session.isInterval
          ? session.distanceLabel || session.structure
          : session.distanceLabel || "—";
        $("#target-pace").textContent = session.paceLabel || "Conversational";
        $("#target-time").textContent = session.targetTimeLabel || `${session.totalMinutes} min`;
        $("#target-structure").textContent = session.structure || session.summary;
      }

      renderSteps(session);
      updateTimerUI(session);
      applySurfaceUI();
      // prepare map when outdoor
      if (state.surface === "outdoor" && isRunLike && window.RunTracker) {
        window.RunTracker.ensureMap($("#run-map"));
        window.RunTracker.resize();
      }
    }

    $("#today-tips").innerHTML = `
      <h3>Coach notes</h3>
      <ul>${(session.tips || []).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}
        <li>Effort guide: RPE ${session.rpe}/10 (${effortLabel(session.effort)}).</li>
      </ul>
    `;

    const done = isComplete(week, dayIndex);
    const btn = $("#mark-complete");
    const status = $("#complete-status");
    if (done) {
      btn.textContent = "Completed ✓";
      btn.disabled = true;
      status.textContent = `Logged ${new Date(state.completed[sessionKey(week, dayIndex)].at).toLocaleString()}`;
    } else {
      btn.textContent = "Mark session complete";
      btn.disabled = false;
      status.textContent = "";
    }

    btn.onclick = () => {
      const liveKm = window.RunTracker ? window.RunTracker.getDistanceKm() : 0;
      let gameSnap = null;
      if (window.RunGame && (state.timer.running || state.timer.paused || state.timer.totalElapsed > 0)) {
        // Manual complete counts as finish if they spent time
        if (state.timer.totalElapsed >= Math.max(60, (session.totalMinutes * 60) * 0.5)) {
          gameSnap = window.RunGame.completeSuccess();
          showGameResult({ mode: "victory", data: gameSnap });
        } else if (state.timer.running || state.timer.paused) {
          window.RunGame.abandon();
          return; // caught overlay handles UI
        }
      }
      if (state.timer.intervalId) clearInterval(state.timer.intervalId);
      state.timer.running = false;
      state.timer.paused = false;
      if (window.RunTracker) window.RunTracker.pause();
      state.completed[sessionKey(week, dayIndex)] = {
        at: new Date().toISOString(),
        title: session.title,
        minutes: session.totalMinutes,
        distanceKm: liveKm > 0.05 ? Math.round(liveKm * 100) / 100 : session.distanceKm || 0,
        week,
        dayIndex,
        dayName: session.dayName,
        surface: state.surface,
        score: gameSnap?.score || 0,
        calories: gameSnap?.calories || 0,
      };
      save();
      renderToday();
    };
  }

  function renderSteps(session) {
    const t = state.timer;
    $("#session-steps").innerHTML = session.steps
      .map((step, i) => {
        const cls = [
          i === t.stepIndex && (t.running || t.paused) ? "active" : "",
          i < t.stepIndex ? "done" : "",
        ]
          .filter(Boolean)
          .join(" ");
        const chips = [];
        if (step.distanceKm > 0) chips.push(`<span class="step-chip accent">${step.distanceKm} km</span>`);
        if (step.distanceM) chips.push(`<span class="step-chip accent">${step.distanceM} m</span>`);
        if (step.paceLabel) chips.push(`<span class="step-chip">${escapeHtml(step.paceLabel)}</span>`);
        if (step.targetTimeLabel) chips.push(`<span class="step-chip">${escapeHtml(step.targetTimeLabel)}</span>`);
        return `
          <li class="${cls}">
            <span class="step-num">${i + 1}</span>
            <div class="step-body">
              <strong>${escapeHtml(step.name)}</strong>
              <span>${escapeHtml(step.detail)}</span>
              ${chips.length ? `<div class="step-meta">${chips.join("")}</div>` : ""}
            </div>
            <span class="step-time">${step.duration} min</span>
          </li>`;
      })
      .join("");
  }

  function updateTimerUI(session) {
    const t = state.timer;
    const display = $("#timer-display");
    const phase = $("#timer-phase");
    const fill = $("#timer-progress");
    const startBtn = $("#timer-start");
    const pauseBtn = $("#timer-pause");
    const resetBtn = $("#timer-reset");

    if (!t.running && !t.paused && t.totalElapsed === 0) {
      display.textContent = formatTime(session.totalMinutes * 60);
      phase.textContent =
        state.surface === "outdoor"
          ? "Outdoor ready — map will track your path"
          : "Treadmill ready — set your belt speed";
      fill.style.width = "0%";
      startBtn.textContent = "Start session";
      startBtn.disabled = false;
      pauseBtn.disabled = true;
      resetBtn.disabled = true;
      return;
    }

    display.textContent = formatTime(t.stepRemaining);
    const step = session.steps[t.stepIndex];
    phase.textContent = step
      ? `${step.name} · ${t.stepIndex + 1}/${session.steps.length}`
      : "Session complete";
    const pct = t.totalDuration ? (t.totalElapsed / t.totalDuration) * 100 : 0;
    fill.style.width = `${Math.min(100, pct)}%`;
    startBtn.textContent = t.paused ? "Resume" : "Start session";
    startBtn.disabled = t.running;
    pauseBtn.disabled = !t.running;
    resetBtn.disabled = !t.running && !t.paused && t.totalElapsed === 0;
  }

  function updateLiveDistanceUI(snap) {
    if (!snap) return;
    $("#live-distance").textContent = `${(snap.distanceKm || 0).toFixed(2)} km`;
    const elapsed = state.timer.totalElapsed || 0;
    const pace =
      elapsed > 0 && snap.distanceKm > 0.02
        ? window.RunTracker.formatPace(elapsed / snap.distanceKm)
        : "—";
    $("#live-pace").textContent = pace;

    // Feed chase game
    if (window.RunGame && state.timer.running) {
      if (state.surface === "outdoor" && snap.last) {
        const prev = state._lastDistM || 0;
        const moved = (snap.distanceM || 0) - prev > 1.5;
        state._lastDistM = snap.distanceM || 0;
        window.RunGame.onDistance({
          lat: snap.last.lat,
          lng: snap.last.lng,
          distanceM: snap.distanceM || 0,
          moving: moved,
        });
      } else if (state.surface === "treadmill") {
        const speed = Number($("#tm-speed")?.value) || 8;
        window.RunGame.onVirtualProgress({
          distanceKm: snap.distanceKm || 0,
          speedKmh: state.timer.running ? speed : 0,
        });
      }
    }
  }

  function updateGameHud(snap) {
    if (!snap) snap = window.RunGame ? window.RunGame.snapshot() : null;
    if (!snap) return;
    if ($("#game-hearts")) $("#game-hearts").textContent = snap.hearts;
    if ($("#game-score")) $("#game-score").textContent = String(snap.score);
    if ($("#game-coins")) $("#game-coins").textContent = String(snap.coinsEaten);
    if ($("#game-kcal")) $("#game-kcal").textContent = String(snap.calories);
    if ($("#chase-meter-fill")) $("#chase-meter-fill").style.width = `${Math.min(100, snap.threat)}%`;
    if ($("#chase-hint")) {
      if (snap.threat > 80) $("#chase-hint").textContent = "⚠ CHASER IS CLOSE — MOVE NOW!";
      else if (snap.threat > 50) $("#chase-hint").textContent = "Chaser gaining… pick up the pace & eat coins!";
      else $("#chase-hint").textContent = "Keep moving — coins = calories. Don't let the chaser catch you!";
    }
  }

  function showGameResult({ mode, data }) {
    const overlay = $("#game-overlay");
    const card = $("#game-result-card");
    if (!overlay || !card) return;
    overlay.hidden = false;
    card.classList.toggle("caught", mode === "caught");
    card.classList.toggle("victory", mode === "victory");
    $("#game-result-eyebrow").textContent = mode === "victory" ? "STAGE CLEAR" : "CAUGHT!";
    $("#game-result-title").textContent = mode === "victory" ? "Workout complete" : "Don't give up!";
    $("#game-result-msg").textContent =
      mode === "victory"
        ? "You finished the session. Pac-Man banked the coins you earned on the route."
        : data?.reason || "The chaser got you because the workout wasn't finished or you stopped too long.";
    $("#result-score").textContent = String(data?.score ?? 0);
    $("#result-coins").textContent = String(data?.coinsEaten ?? 0);
    $("#result-kcal").textContent = String(data?.calories ?? 0);
    $("#result-hearts").textContent = data?.hearts || "🖤🖤🖤";
    const lives = data?.lives ?? 0;
    $("#game-result-tagline").textContent =
      mode === "victory"
        ? `BONUS +${data?.bonus || 0} · LIFE RESTORED IF NEEDED`
        : lives > 0
          ? `LIFE ${lives} OF 3 LEFT · DON'T GIVE UP!`
          : "0 LIVES · REST TODAY · COME BACK STRONGER";
  }

  function hideGameResult() {
    const overlay = $("#game-overlay");
    if (overlay) overlay.hidden = true;
  }

  function applySurfaceUI() {
    const outdoor = state.surface === "outdoor";
    $("#map-shell").hidden = !outdoor;
    $("#treadmill-panel").hidden = outdoor;
    $$('input[name="surface"]').forEach((r) => {
      r.checked = r.value === state.surface;
    });
    if (outdoor && window.RunTracker) {
      window.RunTracker.ensureMap($("#run-map"));
      window.RunTracker.resize();
    }
  }

  function resetTimerState(opts = {}) {
    const t = state.timer;
    const wasActive = t.running || t.paused;
    if (t.intervalId) clearInterval(t.intervalId);
    // Abandon = chaser wins if workout not finished
    if (opts.abandon && wasActive && window.RunGame) {
      window.RunGame.abandon();
    } else if (window.RunGame && !opts.keepGame) {
      window.RunGame.resetBoard();
    }
    state.timer = {
      running: false,
      paused: false,
      stepIndex: 0,
      stepRemaining: 0,
      totalElapsed: 0,
      totalDuration: 0,
      intervalId: null,
    };
    state._lastDistM = 0;
    if (window.RunTracker) window.RunTracker.reset();
    updateLiveDistanceUI({ distanceKm: 0 });
    if ($("#location-label")) $("#location-label").textContent = "Location: waiting…";
    if ($("#gps-status")) $("#gps-status").textContent = "GPS idle · coin pellets spawn as you run";
    updateGameHud(window.RunGame ? window.RunGame.snapshot() : { hearts: "❤️❤️❤️", score: 0, coinsEaten: 0, calories: 0, threat: 12 });
  }

  function startTimer() {
    const { session } = activeSessionRef();
    if (!session || session.type === "rest") return;

    const t = state.timer;
    if (t.paused) {
      t.paused = false;
      t.running = true;
      t.intervalId = setInterval(tickTimer, 1000);
      if (window.RunTracker) {
        window.RunTracker.resume({ mapEl: $("#run-map") });
      }
      updateTimerUI(session);
      renderSteps(session);
      return;
    }

    resetTimerState({ keepGame: true });
    if (window.RunTracker) window.RunTracker.setSurface(state.surface);

    const nt = state.timer;
    nt.running = true;
    nt.stepIndex = 0;
    nt.stepRemaining = session.steps[0].duration * 60;
    nt.totalElapsed = 0;
    nt.totalDuration = session.totalMinutes * 60;
    nt.intervalId = setInterval(tickTimer, 1000);

    const isRunLike =
      session.type === "run" || session.type === "quality" || session.type === "hiit";

    if (window.RunTracker && (session.type === "run" || session.type === "quality")) {
      if (state.surface === "treadmill") {
        window.RunTracker.setTreadmillSpeed(Number($("#tm-speed").value) || 8);
      }
      window.RunTracker.start({ surface: state.surface, mapEl: $("#run-map") });
      $("#gps-status").textContent =
        state.surface === "outdoor" ? "GPS + coin chase active" : "Treadmill coin chase active";
    }

    // Always start chase game for timed sessions
    if (window.RunGame && isRunLike) {
      const map = window.RunTracker && state.surface === "outdoor" ? window.RunTracker.ensureMap($("#run-map")) : null;
      window.RunGame.start({
        mapInstance: map,
        targetMinutes: session.totalMinutes,
      });
      updateGameHud();
    }

    updateTimerUI(session);
    renderSteps(session);
  }

  function pauseTimer() {
    const t = state.timer;
    if (!t.running) return;
    clearInterval(t.intervalId);
    t.intervalId = null;
    t.running = false;
    t.paused = true;
    if (window.RunTracker) window.RunTracker.pause();
    // Pausing makes chaser aggressive (handled by idle timer in RunGame)
    const { session } = activeSessionRef();
    if (session) {
      updateTimerUI(session);
      renderSteps(session);
    }
  }

  function tickTimer() {
    const { session, week, dayIndex } = activeSessionRef();
    if (!session) return;
    const t = state.timer;
    t.stepRemaining -= 1;
    t.totalElapsed += 1;

    // refresh live pace from tracker
    if (window.RunTracker) {
      updateLiveDistanceUI(
        window.RunTracker.snapshot({ elapsedSec: t.totalElapsed })
      );
    }

    if (t.stepRemaining <= 0) {
      if (t.stepIndex < session.steps.length - 1) {
        t.stepIndex += 1;
        t.stepRemaining = session.steps[t.stepIndex].duration * 60;
        beep();
      } else {
        clearInterval(t.intervalId);
        t.intervalId = null;
        t.running = false;
        t.paused = false;
        t.stepRemaining = 0;
        if (window.RunTracker) window.RunTracker.pause();
        beep(true);
        const liveKm = window.RunTracker ? window.RunTracker.getDistanceKm() : 0;
        let gameSnap = null;
        if (window.RunGame) {
          gameSnap = window.RunGame.completeSuccess();
        }
        if (window.RunTracker) window.RunTracker.pause();
        if (!isComplete(week, dayIndex)) {
          state.completed[sessionKey(week, dayIndex)] = {
            at: new Date().toISOString(),
            title: session.title,
            minutes: session.totalMinutes,
            distanceKm: liveKm > 0.05 ? Math.round(liveKm * 100) / 100 : session.distanceKm || 0,
            week,
            dayIndex,
            dayName: session.dayName,
            surface: state.surface,
            score: gameSnap?.score || 0,
            calories: gameSnap?.calories || 0,
          };
          save();
        }
        $("#timer-phase").textContent = "Session complete — score board!";
        if (gameSnap) showGameResult({ mode: "victory", data: gameSnap });
        renderToday();
        return;
      }
    }
    updateTimerUI(session);
    renderSteps(session);
    if (window.RunGame) updateGameHud();
  }

  function beep(double = false) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = double ? 880 : 660;
      g.gain.value = 0.035;
      o.start();
      o.stop(ctx.currentTime + (double ? 0.22 : 0.1));
    } catch {
      /* optional */
    }
  }

  function renderWeek() {
    const pos = getCurrentPlanPosition();
    const week = state.plan.weeks.find((w) => w.week === pos.week) || state.plan.weeks[0];
    $("#week-title").textContent = `Week ${week.week}`;
    $("#week-focus").textContent = week.focus;
    const grid = $("#week-grid");
    grid.innerHTML = week.days
      .map((day) => {
        const done = isComplete(week.week, day.dayIndex);
        const isToday = week.week === pos.week && day.dayIndex === pos.dayIndex;
        const dist = day.distanceLabel && day.distanceLabel !== "—" ? ` · ${day.distanceLabel}` : "";
        return `
          <button type="button" class="day-card ${done ? "complete" : ""} ${isToday ? "today" : ""}"
            data-week="${week.week}" data-day="${day.dayIndex}">
            <div class="day-card-top">
              <h3>${day.dayName}${isToday ? " · Today" : ""}${done ? " ✓" : ""}</h3>
              <span class="badge ${typeClass(day.type)}">${typeLabel(day.type, day)} · ${day.totalMinutes}m${dist}</span>
            </div>
            <p><strong>${escapeHtml(day.title)}</strong> — ${escapeHtml(day.summary)}</p>
            ${day.structure ? `<p class="hint" style="margin-top:0.3rem">${escapeHtml(day.structure)}</p>` : ""}
          </button>`;
      })
      .join("");
    $$(".day-card", grid).forEach((btn) => {
      btn.addEventListener("click", () => {
        resetTimerState();
        state.selectedWeek = Number(btn.dataset.week);
        state.selectedDayIndex = Number(btn.dataset.day);
        showView("today");
      });
    });
  }

  function renderPlan() {
    const a = state.plan.athlete;
    $("#plan-overview").textContent = `${state.plan.label} · ${state.plan.totalWeeks} weeks · ${a.standardLabel} · ${a.runnerTypeLabel} · ${a.pastLevelLabel} → ${a.targetLevelLabel} · ${a.runModeLabel}. Easy ${a.easyPaceLabel}. ${state.plan.blurb}`;
    const root = $("#plan-weeks");
    root.innerHTML = state.plan.weeks
      .map((week) => {
        const cards = week.days
          .filter((d) => d.type !== "rest")
          .map((day) => {
            const done = isComplete(week.week, day.dayIndex);
            return `
              <button type="button" class="day-card ${done ? "complete" : ""}"
                data-week="${week.week}" data-day="${day.dayIndex}">
                <div class="day-card-top">
                  <h3>${day.dayName}${done ? " ✓" : ""}</h3>
                  <span class="badge ${typeClass(day.type)}">${typeLabel(day.type, day)} · ${day.totalMinutes}m</span>
                </div>
                <p><strong>${escapeHtml(day.title)}</strong> — ${escapeHtml(day.summary)}</p>
              </button>`;
          })
          .join("");
        return `<section class="week-block"><h3>Week ${week.week}</h3><p class="week-desc">${escapeHtml(week.focus)}</p><div class="week-grid">${cards}</div></section>`;
      })
      .join("");
    $$(".day-card", root).forEach((btn) => {
      btn.addEventListener("click", () => {
        resetTimerState();
        state.selectedWeek = Number(btn.dataset.week);
        state.selectedDayIndex = Number(btn.dataset.day);
        showView("today");
      });
    });
  }

  function renderProgress() {
    const entries = Object.values(state.completed);
    const km = Math.round(entries.reduce((s, e) => s + (e.distanceKm || 0), 0) * 10) / 10;
    const minutes = entries.reduce((s, e) => s + (e.minutes || 0), 0);
    $("#stats-grid").innerHTML = `
      <div class="stat-card"><div class="stat-value">${entries.length}</div><div class="stat-label">Sessions</div></div>
      <div class="stat-card"><div class="stat-value">${km}</div><div class="stat-label">Km logged</div></div>
      <div class="stat-card"><div class="stat-value">${minutes}</div><div class="stat-label">Minutes</div></div>
      <div class="stat-card"><div class="stat-value">${calcStreak()}</div><div class="stat-label">Day streak</div></div>`;
    const list = $("#history-list");
    if (!entries.length) {
      list.innerHTML = `<li class="empty">No sessions yet — complete today’s workout.</li>`;
      return;
    }
    list.innerHTML = entries
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .slice(0, 30)
      .map(
        (e) => `
        <li>
          <span><strong>${escapeHtml(e.title)}</strong><br /><span class="muted">Week ${e.week} · ${e.dayName}${e.surface ? " · " + e.surface : ""}</span></span>
          <span class="muted">${e.distanceKm ? e.distanceKm + " km · " : ""}${e.minutes} min<br />${new Date(e.at).toLocaleDateString()}</span>
        </li>`
      )
      .join("");
  }

  function calcStreak() {
    const dates = new Set(
      Object.values(state.completed).map((e) => {
        const d = new Date(e.at);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      })
    );
    let streak = 0;
    const d = todayDate();
    for (;;) {
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      if (dates.has(key)) {
        streak += 1;
        d.setDate(d.getDate() - 1);
      } else break;
    }
    return streak;
  }

  function renderSettings() {
    const p = state.profile;
    const a = state.plan.athlete;
    $("#settings-summary").innerHTML = `
      <p><strong>Runner:</strong> ${escapeHtml(p.name || "Athlete")}</p>
      <p><strong>Age / gender:</strong> ${p.age} · ${escapeHtml(p.gender)}</p>
      <p><strong>Standard:</strong> ${escapeHtml(a.standardLabel)}</p>
      <p><strong>Specialty:</strong> ${escapeHtml(a.runnerTypeLabel)}</p>
      <p><strong>Past → target:</strong> ${escapeHtml(a.pastLevelLabel)} → ${escapeHtml(a.targetLevelLabel)}</p>
      <p><strong>Run style:</strong> ${escapeHtml(a.runModeLabel)}</p>
      <p><strong>HIIT place:</strong> ${escapeHtml(a.conditionPlaceLabel)}</p>
      <p><strong>Easy / hard pace:</strong> ${escapeHtml(a.easyPaceLabel)} · ${escapeHtml(a.hardPaceLabel)}</p>
      <p><strong>Schedule:</strong> ${p.days} days/week · ${p.style}</p>
      <p><strong>Started:</strong> ${p.startDate}</p>
    `;
  }

  function bindChrome() {
    $$(".nav-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.view === "today") {
          state.selectedWeek = null;
          state.selectedDayIndex = null;
        }
        showView(btn.dataset.view);
      });
    });

    $("#timer-start").addEventListener("click", startTimer);
    $("#timer-pause").addEventListener("click", pauseTimer);
    $("#timer-reset").addEventListener("click", () => {
      // Reset without finishing = chaser eats you
      resetTimerState({ abandon: true });
      const { session } = activeSessionRef();
      if (session) {
        updateTimerUI(session);
        renderSteps(session);
      }
    });

    if ($("#game-result-close")) {
      $("#game-result-close").addEventListener("click", () => {
        hideGameResult();
        updateGameHud();
      });
    }

    if (window.RunGame) {
      window.RunGame.on((event, data) => {
        if (event === "update" || event === "coin" || event === "lives" || event === "start") {
          updateGameHud(data);
          if (event === "coin" && $("#timer-phase")) {
            $("#timer-phase").textContent = `Coin! +${data.coin?.kcal || 0} kcal · score ${data.score}`;
          }
        }
        if (event === "caught") {
          // stop session hard
          const t = state.timer;
          if (t.intervalId) clearInterval(t.intervalId);
          t.intervalId = null;
          t.running = false;
          t.paused = false;
          if (window.RunTracker) window.RunTracker.pause();
          showGameResult({ mode: "caught", data });
          updateGameHud(data);
          const { session } = activeSessionRef();
          if (session) updateTimerUI(session);
        }
        if (event === "victory") {
          updateGameHud(data);
        }
      });
      updateGameHud(window.RunGame.snapshot());
    }

    $$('input[name="surface"]').forEach((r) => {
      r.addEventListener("change", () => {
        if (!r.checked) return;
        state.surface = r.value;
        if (window.RunTracker) window.RunTracker.setSurface(state.surface);
        applySurfaceUI();
        const { session } = activeSessionRef();
        if (session) updateTimerUI(session);
      });
    });

    $("#tm-speed").addEventListener("change", () => {
      if (window.RunTracker) window.RunTracker.setTreadmillSpeed(Number($("#tm-speed").value) || 8);
    });
    $("#tm-add-btn").addEventListener("click", () => {
      const km = Number($("#tm-add-km").value) || 0.5;
      if (window.RunTracker) {
        window.RunTracker.addManualKm(km);
        updateLiveDistanceUI(window.RunTracker.snapshot({ elapsedSec: state.timer.totalElapsed }));
      }
    });

    $("#reset-progress").addEventListener("click", () => {
      if (confirm("Clear completed sessions? Plan stays.")) {
        state.completed = {};
        save();
        showView("progress");
      }
    });
    $("#reset-all").addEventListener("click", () => {
      if (confirm("Delete plan and progress and re-run the coach quiz?")) {
        resetTimerState();
        state.profile = null;
        state.plan = null;
        state.completed = {};
        localStorage.removeItem(STORAGE_KEY);
        $("#athlete-banner").hidden = true;
        location.reload();
      }
    });

    if (window.RunTracker) {
      window.RunTracker.on((event, data) => {
        if (event === "update") updateLiveDistanceUI(data);
        if (event === "location" && data?.label) {
          $("#location-label").textContent = `Location: ${data.label}`;
        }
        if (event === "gps" && data?.status) {
          $("#gps-status").textContent = data.status;
        }
      });
    }
  }

  function startQuiz() {
    window.RestartQuiz.create({
      els: {
        speech: $("#quiz-speech"),
        panel: $("#quiz-panel"),
        progress: $("#quiz-progress"),
        stepLabel: $("#quiz-step-label"),
        next: $("#quiz-next"),
        back: $("#quiz-back"),
        pacman: $("#pacman"),
        pellets: $("#pellet-lane"),
        log: $("#eaten-log"),
      },
      onComplete: (profile) => {
        const plan = window.RestartPlans.buildPlan(profile);
        state.profile = profile;
        state.plan = plan;
        state.completed = {};
        state.selectedWeek = null;
        state.selectedDayIndex = null;
        resetTimerState();
        save();
        showView("today");
      },
      onError: (msg) => {
        $("#quiz-speech").textContent = msg;
        if ($("#eaten-log")) $("#eaten-log").textContent = msg;
      },
    });
  }

  function boot() {
    load();
    bindChrome();
    if (state.plan && state.profile) {
      showView("today");
    } else {
      showView("onboard");
      startQuiz();
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
