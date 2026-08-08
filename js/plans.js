/**
 * Restart Running — distance, pace, and level-aware plan builder.
 *
 * Workouts include:
 *  - distance (km or meters)
 *  - target pace (min/km)
 *  - target total time
 *  - session structure by age group + standard (school → elite)
 */

const PLAN_META = {
  short: {
    id: "short",
    label: "2–6 week break",
    weeks: 4,
    blurb: "Fitness mostly intact. Rebuild consistency with controlled easy km first.",
  },
  medium: {
    id: "medium",
    label: "1–3 month break",
    weeks: 6,
    blurb: "Gradual rebuild: shorter distances early, then return toward your old volume.",
  },
  long: {
    id: "long",
    label: "3–6 month break",
    weeks: 8,
    blurb: "Protect tendons. Start with walk–run or short track reps, then rebuild km.",
  },
  extended: {
    id: "extended",
    label: "6+ months / restart",
    weeks: 8,
    blurb: "Fresh start. Short sessions, clear pace caps, zero ego.",
  },
};

/** Age-group / life-stage standard (NOT skill level) */
const STANDARDS = {
  kids: {
    id: "kids",
    label: "Kids (5–10)",
    ageMin: 5,
    ageMax: 10,
    blurb: "Playful short runs, games, and tiny intervals.",
    maxSessionKm: 2.5,
    preferTrack: true,
  },
  school: {
    id: "school",
    label: "School (11–14)",
    ageMin: 11,
    ageMax: 14,
    blurb: "Intro track skills and short easy continuous runs.",
    maxSessionKm: 5,
    preferTrack: true,
  },
  highschool: {
    id: "highschool",
    label: "High school (15–18)",
    ageMin: 15,
    ageMax: 18,
    blurb: "Structured intervals and developing aerobic base.",
    maxSessionKm: 10,
    preferTrack: true,
  },
  university: {
    id: "university",
    label: "University (19–30)",
    ageMin: 19,
    ageMax: 30,
    blurb: "Full adult patterns: km base + quality sessions.",
    maxSessionKm: 18,
    preferTrack: false,
  },
  adult: {
    id: "adult",
    label: "Working adults (30+)",
    ageMin: 30,
    ageMax: 85,
    blurb: "Sustainable return-to-run with recovery-aware volume.",
    maxSessionKm: 16,
    preferTrack: false,
  },
};

/** Skill ladder for past level and target level */
const SKILL_LEVELS = {
  beginner: { id: "beginner", label: "Beginner", rank: 0 },
  novice: { id: "novice", label: "Novice", rank: 1 },
  intermediate: { id: "intermediate", label: "Intermediate", rank: 2 },
  advanced: { id: "advanced", label: "Advanced", rank: 3 },
  elite: { id: "elite", label: "Elite", rank: 4 },
};

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const STYLE_MULT = { gentle: 0.88, balanced: 1, ambitious: 1.12 };

/** Base easy pace (sec/km) by skill + gender */
const BASE_EASY_SEC_BY_SKILL = {
  beginner: { female: 420, male: 390, other: 405 },
  novice: { female: 390, male: 360, other: 375 },
  intermediate: { female: 360, male: 330, other: 345 },
  advanced: { female: 330, male: 300, other: 315 },
  elite: { female: 300, male: 270, other: 285 },
};

const BASE_HARD_SEC_BY_SKILL = {
  beginner: { female: 360, male: 330, other: 345 },
  novice: { female: 330, male: 300, other: 315 },
  intermediate: { female: 300, male: 270, other: 285 },
  advanced: { female: 255, male: 225, other: 240 },
  elite: { female: 225, male: 200, other: 212 },
};

const STANDARD_PACE_FACTOR = {
  kids: 1.2,
  school: 1.12,
  highschool: 1.05,
  university: 1.0,
  adult: 1.03,
};

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function formatPace(secPerKm) {
  const s = Math.round(secPerKm);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}/km`;
}

function formatDuration(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m ${String(r).padStart(2, "0")}s`;
  if (m > 0) return `${m} min ${String(r).padStart(2, "0")}s`;
  return `${r}s`;
}

function formatDurationShort(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function metersLabel(m) {
  if (m >= 1000 && m % 1000 === 0) return `${m / 1000} km`;
  if (m >= 1000) return `${round2(m / 1000)} km`;
  return `${m} m`;
}

function ageBand(age) {
  if (age < 12) return "u12";
  if (age < 15) return "u15";
  if (age < 18) return "u18";
  if (age < 25) return "y25";
  if (age < 35) return "a35";
  if (age < 45) return "a45";
  if (age < 55) return "a55";
  return "a55plus";
}

/** Age multiplies easy pace (older → slightly slower target) */
function agePaceFactor(age) {
  if (age < 18) return 1.05; // youth: protect with slightly easier caps
  if (age < 30) return 1.0;
  if (age < 40) return 1.04;
  if (age < 50) return 1.1;
  if (age < 60) return 1.16;
  return 1.22;
}

/** Break multiplies distance down and pace slower early */
function breakFactors(breakId) {
  return (
    {
      short: { dist: 0.85, pace: 1.05, weeks: 4 },
      medium: { dist: 0.65, pace: 1.12, weeks: 6 },
      long: { dist: 0.45, pace: 1.2, weeks: 8 },
      extended: { dist: 0.35, pace: 1.28, weeks: 8 },
    }[breakId] || { dist: 0.6, pace: 1.12, weeks: 6 }
  );
}

/**
 * Derive runner physics: paces + baseline distance from profile.
 */
const AIM_LABELS = {
  rebuild: "Rebuild form",
  fat_loss: "Fat loss / fitness",
  speed: "Speed / power",
  endurance: "Endurance",
};

const RUN_MODE_LABELS = {
  km: "Km / continuous runs",
  short: "Short / track intervals",
  mix: "Mix of km + intervals",
};

const PLACE_LABELS = {
  home: "Home",
  outdoor: "Outside",
  gym: "Gym",
};

/** Specialty before the break — shapes interval distances & long-run rebuild */
const RUNNER_TYPES = {
  sprint: {
    id: "sprint",
    label: "Sprinter (≤400 m)",
    blurb: "Speed, short reps, power. Continuous km stays light.",
    defaultPrevKm: 1.5,
    longBias: 0.55,
    preferShort: true,
    intervalBias: ["hundred_float", "two_hundred", "four_hundred", "mixed_sprint"],
    maxRepM: 400,
  },
  middle: {
    id: "middle",
    label: "Middle / long track (400 m–5 km)",
    blurb: "Classic 400–1500–5k style: mix of reps and easy continuous.",
    defaultPrevKm: 5,
    longBias: 0.9,
    preferShort: false,
    intervalBias: ["four_hundred", "eight_hundred", "mixed_ladder", "hundred_float", "kilo"],
    maxRepM: 1000,
  },
  cross_country: {
    id: "cross_country",
    label: "Cross country",
    blurb: "Hills, surges, steady effort on mixed terrain.",
    defaultPrevKm: 8,
    longBias: 1.05,
    preferShort: false,
    intervalBias: ["eight_hundred", "kilo", "mixed_ladder", "four_hundred", "hundred_float"],
    maxRepM: 1200,
    outdoorBias: true,
  },
  half_marathon: {
    id: "half_marathon",
    label: "Half marathon",
    blurb: "Aerobic base and longer continuous rebuild toward ~21 km fitness.",
    defaultPrevKm: 15,
    longBias: 1.2,
    preferShort: false,
    intervalBias: ["kilo", "eight_hundred", "four_hundred", "mixed_ladder"],
    maxRepM: 1600,
  },
  marathon: {
    id: "marathon",
    label: "Marathon",
    blurb: "Highest long-run bias; quality is controlled, not sprint-heavy.",
    defaultPrevKm: 25,
    longBias: 1.35,
    preferShort: false,
    intervalBias: ["kilo", "eight_hundred", "mixed_ladder", "four_hundred"],
    maxRepM: 2000,
  },
};

function skillRank(id) {
  return (SKILL_LEVELS[id] || SKILL_LEVELS.intermediate).rank;
}

function skillId(id) {
  return SKILL_LEVELS[id] ? id : "intermediate";
}

/** Effective skill for a given plan week (lerp past → target) */
function effectiveSkillId(athlete, week, totalWeeks) {
  const from = athlete.pastRank;
  const to = athlete.targetRank;
  if (totalWeeks <= 1) return athlete.targetLevel;
  const t = clamp((week - 1) / (totalWeeks - 1), 0, 1);
  // Don't leap above past too fast after a break; ease toward target
  const rank = Math.round(from + (to - from) * t);
  const ids = ["beginner", "novice", "intermediate", "advanced", "elite"];
  return ids[clamp(rank, 0, 4)];
}

function deriveAthlete(profile) {
  const age = Number(profile.age) || 30;
  const gender = profile.gender || "other";
  const standard = STANDARDS[profile.standard] ? profile.standard : "adult";
  const standardMeta = STANDARDS[standard];
  const pastLevel = skillId(profile.pastLevel || "intermediate");
  const targetLevel = skillId(profile.targetLevel || pastLevel);
  const pastRank = skillRank(pastLevel);
  const targetRank = skillRank(targetLevel);
  // Start capacity = past level (never assume higher than they were)
  const startSkill = pastLevel;
  const prevKm = Math.max(1, Number(profile.prevDistanceKm) || 5);
  const gKey = gender === "female" || gender === "male" ? gender : "other";
  const bf = breakFactors(profile.breakId);
  const styleMult = STYLE_MULT[profile.style] || 1;
  const ageF = agePaceFactor(age);
  const stdF = STANDARD_PACE_FACTOR[standard] || 1;
  const runnerType = RUNNER_TYPES[profile.runnerType] ? profile.runnerType : "middle";
  const runnerMeta = RUNNER_TYPES[runnerType];
  const runMode = profile.runMode || "mix";
  const aim = profile.aim || "rebuild";
  const conditionPlace = profile.conditionPlace || "home";

  let easySec = BASE_EASY_SEC_BY_SKILL[startSkill][gKey] * ageF * stdF * bf.pace;
  let hardSec = BASE_HARD_SEC_BY_SKILL[startSkill][gKey] * ageF * stdF * Math.min(bf.pace, 1.15);

  // Specialty pace tweaks
  if (runnerType === "sprint") {
    hardSec *= 0.92; // faster short reps
    easySec *= 1.04; // easy continuous still easy
  } else if (runnerType === "marathon" || runnerType === "half_marathon") {
    easySec *= 0.98;
    hardSec *= 1.04; // quality is more tempo than pure speed
  } else if (runnerType === "cross_country") {
    hardSec *= 1.02; // trail effort often a touch slower per km
  }

  // Target skill slightly influences end-goal pace (for display / later weeks)
  const targetEasySec = BASE_EASY_SEC_BY_SKILL[targetLevel][gKey] * ageF * stdF;
  const targetHardSec = BASE_HARD_SEC_BY_SKILL[targetLevel][gKey] * ageF * stdF;

  if (prevKm >= 10) {
    easySec *= 0.97;
    hardSec *= 0.98;
  } else if (prevKm <= 3) {
    easySec *= 1.05;
    hardSec *= 1.04;
  }

  if (profile.style === "gentle") {
    easySec *= 1.06;
    hardSec *= 1.08;
  } else if (profile.style === "ambitious") {
    easySec *= 0.97;
    hardSec *= 0.96;
  }

  // Climbing many skill ranks → more conservative early volume
  const climb = Math.max(0, targetRank - pastRank);
  const climbDistFactor = 1 - climb * 0.06;

  easySec = clamp(easySec, 180, 540);
  hardSec = clamp(hardSec, 150, 420);

  // Specialty raises/lowers long-run ceiling within standard max
  const specialtyMaxBoost =
    runnerType === "marathon" ? 1.25 : runnerType === "half_marathon" ? 1.15 : runnerType === "sprint" ? 0.7 : 1;
  const maxKm = standardMeta.maxSessionKm * (pastRank >= 4 ? 1.2 : pastRank >= 3 ? 1.1 : 1) * specialtyMaxBoost;
  // Kids/school still hard-capped by standard
  const hardCap =
    standard === "kids" ? 2.5 : standard === "school" ? 5 : standard === "highschool" ? 12 : maxKm;
  const rebuildTargetKm = clamp(
    prevKm * bf.dist * styleMult * climbDistFactor * runnerMeta.longBias,
    runnerType === "sprint" ? 0.8 : 1,
    Math.min(maxKm, hardCap)
  );

  return {
    age,
    ageBand: ageBand(age),
    gender: gKey,
    standard,
    standardLabel: standardMeta.label,
    standardMeta,
    pastLevel,
    pastLevelLabel: SKILL_LEVELS[pastLevel].label,
    pastRank,
    targetLevel,
    targetLevelLabel: SKILL_LEVELS[targetLevel].label,
    targetRank,
    runnerType,
    runnerTypeLabel: runnerMeta.label,
    runnerMeta,
    // compat aliases used elsewhere
    level: pastLevel,
    levelMeta: {
      label: `${standardMeta.label} · ${runnerMeta.label} · ${SKILL_LEVELS[pastLevel].label} → ${SKILL_LEVELS[targetLevel].label}`,
    },
    prevKm,
    easyPaceSec: Math.round(easySec),
    hardPaceSec: Math.round(hardSec),
    easyPaceLabel: formatPace(easySec),
    hardPaceLabel: formatPace(hardSec),
    targetEasyPaceLabel: formatPace(targetEasySec),
    targetHardPaceLabel: formatPace(targetHardSec),
    rebuildTargetKm: round1(rebuildTargetKm),
    maxSessionKm: Math.min(maxKm, hardCap),
    breakId: profile.breakId,
    daysPerWeek: Number(profile.days) || 4,
    style: profile.style || "balanced",
    styleMult,
    bf,
    runMode,
    runModeLabel: RUN_MODE_LABELS[runMode] || RUN_MODE_LABELS.mix,
    aim,
    aimLabel: AIM_LABELS[aim] || AIM_LABELS.rebuild,
    conditionPlace,
    conditionPlaceLabel: PLACE_LABELS[conditionPlace] || PLACE_LABELS.home,
    isYouth: standard === "kids" || standard === "school" || standard === "highschool",
    isKids: standard === "kids",
  };
}

function warmUp(minutes, note) {
  return {
    name: "Warm-up",
    duration: minutes,
    distanceKm: 0,
    detail: note || "Brisk walk or very easy jog. Loosen ankles, hips, shoulders.",
    kind: "warmup",
  };
}

function coolDown(minutes, note) {
  return {
    name: "Cool-down",
    duration: minutes,
    distanceKm: 0,
    detail: note || "Easy walk + light stretch (calves, hips, quads).",
    kind: "cooldown",
  };
}

function block(opts) {
  return {
    name: opts.name,
    duration: opts.duration,
    distanceKm: opts.distanceKm ?? 0,
    distanceM: opts.distanceM,
    detail: opts.detail,
    kind: opts.kind || "main",
    paceSec: opts.paceSec,
    paceLabel: opts.paceLabel,
    targetTimeSec: opts.targetTimeSec,
    targetTimeLabel: opts.targetTimeLabel,
    effort: opts.effort,
  };
}

function pickTrainDays(daysPerWeek) {
  if (daysPerWeek === 3) return [0, 2, 4];
  if (daysPerWeek === 5) return [0, 1, 2, 4, 5];
  return [0, 2, 4, 5];
}

function fillWeek(trainingSpecs, daysPerWeek) {
  const trainDays = pickTrainDays(daysPerWeek);
  const days = [];
  let ti = 0;
  for (let d = 0; d < 7; d++) {
    if (trainDays.includes(d) && ti < trainingSpecs.length) {
      const spec = finalizeSession(trainingSpecs[ti++], d);
      days.push(spec);
    } else {
      days.push(
        finalizeSession(
          {
            type: "rest",
            title: "Rest / recovery",
            summary: "No structured run. Optional easy walk 15–30 min.",
            effort: "easy",
            rpe: 1,
            distanceKm: 0,
            tips: ["Sleep and food rebuild more than junk miles.", "Light mobility OK if legs feel good."],
            steps: [
              block({
                name: "Full rest or easy walk",
                duration: 20,
                detail: "Optional walk. Hydrate. No pace targets today.",
                kind: "rest",
              }),
            ],
          },
          d
        )
      );
    }
  }
  return days;
}

function finalizeSession(spec, dayIndex) {
  const steps = (spec.steps || []).map((s) => ({
    ...s,
    duration: Math.max(1, Math.round(s.duration)),
  }));
  const totalMinutes = steps.reduce((a, s) => a + s.duration, 0);
  const distanceKm =
    spec.distanceKm != null
      ? round2(spec.distanceKm)
      : round2(steps.reduce((a, s) => a + (s.distanceKm || 0), 0));

  let targetTimeSec = spec.targetTimeSec;
  if (targetTimeSec == null && spec.paceSec && distanceKm > 0) {
    targetTimeSec = Math.round(spec.paceSec * distanceKm);
  }

  return {
    dayIndex,
    dayName: DAY_NAMES[dayIndex],
    type: spec.type,
    title: spec.title,
    summary: spec.summary,
    effort: spec.effort || (spec.type === "quality" ? "hard" : "easy"),
    rpe: spec.rpe || 3,
    tips: spec.tips || [],
    steps,
    totalMinutes,
    distanceKm,
    distanceLabel: spec.distanceLabel || (distanceKm > 0 ? `${distanceKm} km` : "—"),
    paceSec: spec.paceSec,
    paceLabel: spec.paceLabel || (spec.paceSec ? formatPace(spec.paceSec) : null),
    targetTimeSec,
    targetTimeLabel: targetTimeSec != null ? formatDuration(targetTimeSec) : null,
    structure: spec.structure || null,
    isInterval: Boolean(spec.isInterval),
  };
}

/** Progressive fraction of rebuild target across plan weeks */
function weekDistFactor(week, totalWeeks, breakId) {
  const start = breakId === "short" ? 0.55 : breakId === "medium" ? 0.4 : 0.28;
  const end = breakId === "short" ? 0.95 : breakId === "medium" ? 0.9 : 0.85;
  if (totalWeeks <= 1) return end;
  const t = (week - 1) / (totalWeeks - 1);
  return start + (end - start) * t;
}

function easyRunSession(athlete, km, title, extraTips) {
  const distanceKm = round1(Math.max(1, km));
  const paceSec = athlete.easyPaceSec;
  const targetTimeSec = Math.round(paceSec * distanceKm);
  const mainMin = Math.max(8, Math.round(targetTimeSec / 60));
  return {
    type: "run",
    title: title || "Easy run",
    summary: `Easy continuous run · ${distanceKm} km @ ${formatPace(paceSec)} · finish near ${formatDuration(targetTimeSec)}.`,
    effort: "easy",
    rpe: 3,
    distanceKm,
    paceSec,
    paceLabel: formatPace(paceSec),
    targetTimeSec,
    structure: `${distanceKm} km easy`,
    tips: [
      `Target pace: ~${formatPace(paceSec)} (slower is fine).`,
      `Total distance time goal: about ${formatDuration(targetTimeSec)}.`,
      "Talk test: full sentences. If not, slow down.",
      ...(extraTips || []),
    ],
    steps: [
      warmUp(5, "5 min walk/jog — no pace stress."),
      block({
        name: `Easy run ${distanceKm} km`,
        duration: mainMin,
        distanceKm,
        detail: `Hold ~${formatPace(paceSec)}. Aim to complete ${distanceKm} km in ~${formatDurationShort(targetTimeSec)}.`,
        kind: "run",
        paceSec,
        paceLabel: formatPace(paceSec),
        targetTimeSec,
        targetTimeLabel: formatDuration(targetTimeSec),
        effort: "easy",
      }),
      coolDown(5),
    ],
  };
}

function hardRunSession(athlete, km, title, week, totalWeeks) {
  // Hard sessions only after early rebuild weeks
  const unlockWeek = athlete.breakId === "short" ? 2 : athlete.breakId === "medium" ? 3 : 4;
  if (week < unlockWeek) {
    return easyRunSession(athlete, km * 0.85, "Controlled easy (no hard yet)");
  }

  const distanceKm = round1(Math.max(1.5, km));
  // Hard pace is capped; after break still not race pace
  const paceSec = Math.round(athlete.hardPaceSec * (1 + (totalWeeks - week) * 0.02));
  const targetTimeSec = Math.round(paceSec * distanceKm);
  const mainMin = Math.max(10, Math.round(targetTimeSec / 60));

  return {
    type: "quality",
    title: title || "Harder continuous run",
    summary: `Quality run · ${distanceKm} km @ ~${formatPace(paceSec)} · target finish ~${formatDuration(targetTimeSec)}.`,
    effort: "hard",
    rpe: 6,
    distanceKm,
    paceSec,
    paceLabel: formatPace(paceSec),
    targetTimeSec,
    structure: `${distanceKm} km @ hard-easy`,
    tips: [
      `Hard pace target: ~${formatPace(paceSec)} per km (controlled, not sprint).`,
      `Whole-run time goal: about ${formatDuration(targetTimeSec)}.`,
      "Stop if form collapses or pain appears.",
    ],
    steps: [
      warmUp(8, "8 min easy jog + 2 light strides."),
      block({
        name: `Quality run ${distanceKm} km`,
        duration: mainMin,
        distanceKm,
        detail: `Aim ${formatPace(paceSec)}. Total target ~${formatDurationShort(targetTimeSec)} for ${distanceKm} km.`,
        kind: "run",
        paceSec,
        paceLabel: formatPace(paceSec),
        targetTimeSec,
        targetTimeLabel: formatDuration(targetTimeSec),
        effort: "hard",
      }),
      coolDown(8, "Easy jog/walk until breathing settles."),
    ],
  };
}

/**
 * Generic interval session.
 * Each set item:
 *  { workM, reps, restSec?, jogM?, restLabel?, paceFactor? }
 * Examples:
 *  400 m × 6, rest 90s
 *  100 m hard + 100 m jog × 3
 *  800 m × 4, rest 2 min
 */
function intervalSession(athlete, opts) {
  const {
    title,
    sets,
    week = 1,
    warmMin = 10,
    coolMin = 8,
    rpe = 6,
    intro,
  } = opts;

  const hardPace = athlete.hardPaceSec;
  const easyPace = athlete.easyPaceSec;

  let workSec = 0;
  let recoverSec = 0;
  let workM = 0;
  let jogM = 0;

  const structureParts = [];
  const detailParts = [];

  sets.forEach((set) => {
    const reps = set.reps;
    const wM = set.workM;
    const jM = set.jogM || 0;
    const restSec = set.restSec || 0;
    const paceFactor = set.paceFactor != null ? set.paceFactor : wM <= 150 ? 0.82 : wM <= 450 ? 1 : wM <= 900 ? 1.05 : 1.08;
    const repPace = Math.round(hardPace * paceFactor);
    const repTime = Math.round((wM / 1000) * repPace);
    const jogTime = jM > 0 ? Math.round((jM / 1000) * easyPace) : 0;

    workM += wM * reps;
    jogM += jM * reps;
    workSec += repTime * reps;
    recoverSec += (restSec + jogTime) * reps;

    if (jM > 0) {
      structureParts.push(`${wM} m hard + ${jM} m jog × ${reps}`);
      detailParts.push(
        `${reps} rounds: ${wM} m hard (~${formatDurationShort(repTime)}) + ${jM} m easy jog (~${formatDurationShort(jogTime)})`
      );
    } else {
      const restTxt = restSec >= 60 ? `${Math.round(restSec / 60)} min rest` : `${restSec}s rest`;
      structureParts.push(`${wM} m × ${reps}`);
      detailParts.push(
        `${reps}× ${wM} m in ~${formatDurationShort(repTime)} each, then ${set.restLabel || restTxt}`
      );
    }
  });

  const totalM = workM + jogM;
  const distanceKm = round2(totalM / 1000);
  const mainMin = Math.max(12, Math.round((workSec + recoverSec) / 60));
  const structure = structureParts.join("  ·  ");

  // Representative pace label from main work (first set)
  const mainSet = sets[0];
  const mainFactor = mainSet.paceFactor != null ? mainSet.paceFactor : mainSet.workM <= 150 ? 0.82 : 1;
  const paceSec = Math.round(hardPace * mainFactor);

  return {
    type: "quality",
    title: title || "Interval training",
    summary: `${structure}. Work time ~${formatDuration(workSec)}; full set block ~${mainMin} min.`,
    effort: "hard",
    rpe,
    isInterval: true,
    distanceKm,
    distanceLabel: `${workM} m work` + (jogM ? ` + ${jogM} m jog` : ""),
    paceSec,
    paceLabel: formatPace(paceSec),
    targetTimeSec: Math.round(workSec),
    structure,
    tips: [
      intro || "Run the hard reps controlled — smooth, not a desperate sprint (especially after a break).",
      `Hard effort guide ~${formatPace(paceSec)} (faster on short reps is OK).`,
      "Jog recoveries should be easy enough to talk. Stand/walk rest if you need it.",
      "Stop the session if form or landing quality falls apart.",
    ],
    steps: [
      warmUp(
        warmMin,
        `${warmMin} min easy jog + mobility + 2–3 short strides (not full speed).`
      ),
      block({
        name: "Interval block",
        duration: mainMin,
        distanceKm,
        distanceM: totalM,
        detail: detailParts.join(" · "),
        kind: "run",
        paceSec,
        paceLabel: formatPace(paceSec),
        targetTimeSec: Math.round(workSec),
        targetTimeLabel: formatDuration(workSec) + " hard work",
        effort: "hard",
      }),
      coolDown(coolMin, `${coolMin} min easy jog/walk + stretch calves, hips, quads.`),
    ],
  };
}

/** Pick a meter-based interval workout for this week (rotates styles). */
function pickIntervalWorkout(athlete, week, totalWeeks) {
  const unlock = athlete.breakId === "short" ? 1 : athlete.breakId === "medium" ? 2 : 3;
  if (week < unlock) {
    // Early return: gentle float intervals, not continuous km
    return intervalSession(athlete, {
      title: "Easy stride intervals",
      week,
      rpe: 3,
      warmMin: 8,
      coolMin: 6,
      intro: "Very gentle — practice rhythm, not speed.",
      sets: [{ workM: 100, jogM: 100, reps: athlete.isKids ? 3 : athlete.isYouth ? 4 : 5, paceFactor: 1.15 }],
    });
  }

  const longBreak = athlete.breakId === "long" || athlete.breakId === "extended";
  const std = athlete.standard;
  const effSkill = effectiveSkillId(athlete, week, totalWeeks);
  const effRank = skillRank(effSkill);
  const isKids = std === "kids";
  const isSchool = std === "school";
  const isHS = std === "highschool";
  const isYouth = athlete.isYouth;
  const band = athlete.ageBand;
  const phase = week / totalWeeks;

  // Families: specialty bias × standard/skill filters
  const specialtyBias = (athlete.runnerMeta && athlete.runnerMeta.intervalBias) || null;
  let families;
  if (isKids) {
    families = ["hundred_float", "two_hundred", "hundred_float", "mixed_sprint"];
  } else if (specialtyBias && specialtyBias.length) {
    // Filter specialty list to what standard/skill can handle
    families = specialtyBias.filter((f) => {
      if (isSchool && (f === "kilo" || f === "eight_hundred")) return effRank >= 2 && f === "eight_hundred";
      if (isHS && f === "kilo") return effRank >= 3;
      if (f === "kilo" || f === "eight_hundred") return effRank >= 1 && !isKids;
      return true;
    });
    if (!families.length) families = ["hundred_float", "two_hundred", "four_hundred"];
    // Sprinters: never schedule 800/kilo early after break
    if (athlete.runnerType === "sprint") {
      families = families.filter((f) => f !== "kilo" && (f !== "eight_hundred" || week > totalWeeks * 0.6));
      if (!families.length) families = ["hundred_float", "two_hundred", "four_hundred", "mixed_sprint"];
    }
  } else if (isSchool) {
    families = ["hundred_float", "two_hundred", "four_hundred", "mixed_sprint", "four_hundred"];
  } else if (isHS) {
    families =
      effRank >= 2
        ? ["hundred_float", "four_hundred", "eight_hundred", "mixed_sprint", "four_hundred"]
        : ["hundred_float", "two_hundred", "four_hundred", "mixed_sprint"];
  } else {
    families =
      effRank >= 3
        ? ["hundred_float", "four_hundred", "eight_hundred", "mixed_ladder", "kilo", "eight_hundred"]
        : effRank >= 2
          ? ["hundred_float", "four_hundred", "eight_hundred", "mixed_ladder", "four_hundred"]
          : ["hundred_float", "two_hundred", "four_hundred", "hundred_float"];
  }

  const family = families[(week - 1) % families.length];
  const early = week <= 2 || phase < 0.3;

  const trim = (n) => {
    let r = n;
    if (longBreak) r -= 1;
    if (early) r = Math.ceil(r * 0.75);
    if (athlete.style === "gentle") r -= 1;
    if (athlete.style === "ambitious" && !early) r += 1;
    if (effRank >= 4 && !early) r += 1;
    if (effRank <= 0) r = Math.min(r, 3);
    if (isKids) r = Math.min(r, 4);
    if (band === "u12") r = Math.min(r, 4);
    return Math.max(2, r);
  };

  if (family === "hundred_float") {
    return intervalSession(athlete, {
      title: isKids ? "Fun 100 m relays" : "100 m float intervals",
      week,
      rpe: early ? 3 : isKids ? 4 : 6,
      intro: isKids
        ? "Playful: run 100 m quick, jog 100 m easy. Smile and stay tall."
        : "Classic track feel: accelerate 100 m, jog 100 m, repeat.",
      sets: [{ workM: 100, jogM: 100, reps: trim(isKids ? 4 : isYouth ? 6 : 8), paceFactor: 0.85 }],
    });
  }

  if (family === "two_hundred") {
    return intervalSession(athlete, {
      title: "200 m intervals",
      week,
      rpe: early ? 4 : 6,
      intro: "Smooth 200s — quick but relaxed arms and shoulders.",
      sets: [{ workM: 200, reps: trim(isKids ? 3 : isYouth ? 4 : 5), restSec: early ? 90 : 75, paceFactor: 0.9 }],
    });
  }

  if (family === "four_hundred") {
    const reps = trim(effRank >= 4 ? 6 : effRank >= 3 ? 5 : isYouth ? 3 : 4);
    return intervalSession(athlete, {
      title: "400 m interval training",
      week,
      rpe: early ? 5 : 7,
      intro: "Even pace each 400 m. Don't blast the first rep.",
      sets: [
        {
          workM: 400,
          reps,
          restSec: early ? 150 : 120,
          restLabel: early ? "2.5 min walk/jog rest" : "2 min jog/walk rest",
          paceFactor: 1,
        },
      ],
    });
  }

  if (family === "eight_hundred") {
    // Not for kids; low skill → fewer
    const reps = trim(effRank >= 4 ? 5 : effRank >= 2 ? 4 : 3);
    return intervalSession(athlete, {
      title: "800 m interval training",
      week,
      rpe: early ? 5 : 7,
      warmMin: 12,
      intro: "Strong but controlled 800s. Last 200 m stays composed.",
      sets: [
        {
          workM: 800,
          reps,
          restSec: early ? 180 : 150,
          restLabel: early ? "3 min easy jog rest" : "2.5 min easy jog rest",
          paceFactor: 1.05,
        },
      ],
    });
  }

  if (family === "mixed_sprint") {
    return intervalSession(athlete, {
      title: "Mixed track session",
      week,
      rpe: isKids ? 4 : 6,
      intro: "Short speed first, then longer reps.",
      sets: isKids
        ? [
            { workM: 100, jogM: 100, reps: trim(4), paceFactor: 0.9 },
            { workM: 200, reps: trim(2), restSec: 120, paceFactor: 0.95 },
          ]
        : [
            { workM: 100, jogM: 100, reps: trim(4), paceFactor: 0.85 },
            { workM: 400, reps: trim(3), restSec: 150, paceFactor: 1 },
          ],
    });
  }

  if (family === "mixed_ladder") {
    if (early || longBreak || effRank < 2) {
      return intervalSession(athlete, {
        title: "Short ladder intervals",
        week,
        rpe: 5,
        sets: [
          { workM: 200, reps: 2, restSec: 90, paceFactor: 0.9 },
          { workM: 400, reps: 2, restSec: 120, paceFactor: 1 },
          { workM: 200, reps: 2, restSec: 90, paceFactor: 0.9 },
        ],
      });
    }
    return intervalSession(athlete, {
      title: "Ladder intervals",
      week,
      rpe: 7,
      warmMin: 12,
      intro: "200 → 400 → 800 → 400 → 200. The 800 is controlled, not a race.",
      sets: [
        { workM: 200, reps: 1, restSec: 90, paceFactor: 0.9 },
        { workM: 400, reps: 1, restSec: 120, paceFactor: 1 },
        { workM: 800, reps: 1, restSec: 150, paceFactor: 1.05 },
        { workM: 400, reps: 1, restSec: 120, paceFactor: 1 },
        { workM: 200, reps: 1, restSec: 90, paceFactor: 0.9 },
      ],
    });
  }

  if (family === "kilo") {
    return intervalSession(athlete, {
      title: "1000 m intervals",
      week,
      rpe: 7,
      warmMin: 12,
      coolMin: 10,
      intro: "Longer quality reps. Strong tempo, not sprint.",
      sets: [
        {
          workM: 1000,
          reps: trim(effRank >= 4 ? 4 : 3),
          restSec: 120,
          restLabel: "2 min jog rest",
          paceFactor: 1.06,
        },
      ],
    });
  }

  return intervalSession(athlete, {
    title: "400 m interval training",
    week,
    sets: [{ workM: 400, reps: trim(4), restSec: 120, paceFactor: 1 }],
  });
}

function schoolTrackSession(athlete, week, totalWeeks) {
  return pickIntervalWorkout(athlete, week, totalWeeks);
}

function mixedIntervals(athlete, week, totalWeeks) {
  return pickIntervalWorkout(athlete, week, totalWeeks);
}

function strengthSession(athlete) {
  const youth = athlete.isYouth;
  return {
    type: "strength",
    title: youth ? "Youth strength & form" : "Runner strength",
    summary: youth
      ? "Bodyweight circuit for posture, hops, and injury resilience."
      : "Hips, calves, single-leg strength for road durability.",
    effort: "easy",
    rpe: 4,
    distanceKm: 0,
    tips: ["Stop before form fails.", "Sore muscles OK; joint pain is not."],
    steps: [
      warmUp(5, "March, leg swings, arm circles."),
      block({
        name: "Strength circuit",
        duration: youth ? 15 : 20,
        detail: youth
          ? "2–3 rounds: 10 bodyweight squats, 10 glute bridges, 20s wall sit, 10 calf raises, 20s plank."
          : "2–3 rounds: 12 glute bridges, 10 reverse lunges/side, 12 calf raises, 30s side plank/side, 10 single-leg RDLs/side (no weight or light).",
        kind: "strength",
      }),
      coolDown(5),
    ],
  };
}

function walkRunSession(athlete, runMin, walkMin, rounds, title) {
  const totalMin = rounds * (runMin + walkMin);
  // Approximate distance from easy pace during run portions only
  const runMinutes = rounds * runMin;
  const distanceKm = round1((runMinutes * 60) / athlete.easyPaceSec);
  return {
    type: "run",
    title: title || "Walk–run rebuild",
    summary: `${rounds}× (${runMin} min run / ${walkMin} min walk) · ~${distanceKm} km of running @ easy pace.`,
    effort: "easy",
    rpe: 3,
    distanceKm,
    paceSec: athlete.easyPaceSec,
    paceLabel: formatPace(athlete.easyPaceSec),
    targetTimeSec: totalMin * 60,
    structure: `${rounds}× ${runMin}' run / ${walkMin}' walk`,
    tips: [
      `Run segments at ~${formatPace(athlete.easyPaceSec)} or slower.`,
      "Walk is part of the workout, not failure.",
    ],
    steps: [
      warmUp(5, "Easy walk."),
      block({
        name: "Walk–run set",
        duration: Math.max(10, totalMin),
        distanceKm,
        detail: `${rounds} rounds: ${runMin} min easy run + ${walkMin} min walk. Running ~${distanceKm} km total.`,
        kind: "run",
        paceSec: athlete.easyPaceSec,
        paceLabel: formatPace(athlete.easyPaceSec),
        effort: "easy",
      }),
      coolDown(5),
    ],
  };
}

/**
 * HIIT / conditioning session — home, outdoor, or gym.
 * Tailored by age + aim. Always non-running or light-impact depending on place.
 */
function hiitSession(athlete, variant /* 1 | 2 */) {
  const place = athlete.conditionPlace || "home";
  const aim = athlete.aim || "rebuild";
  const age = athlete.age;
  const youth = age < 18;
  const master = age >= 45;
  const senior = age >= 60;

  // Work:rest and rounds by age + aim
  let workSec = 40;
  let restSec = 20;
  let rounds = 6;
  if (youth) {
    workSec = 30;
    restSec = 30;
    rounds = 5;
  }
  if (master) {
    workSec = 30;
    restSec = 30;
    rounds = 5;
  }
  if (senior) {
    workSec = 25;
    restSec = 35;
    rounds = 4;
  }
  if (aim === "fat_loss") {
    workSec = Math.min(45, workSec + 5);
    restSec = Math.max(15, restSec - 5);
    rounds += 1;
  }
  if (aim === "speed") {
    workSec = Math.min(workSec, 25);
    restSec = Math.max(restSec, 35);
  }
  if (aim === "endurance") {
    workSec = Math.min(50, workSec + 10);
    restSec = Math.max(15, restSec - 5);
    rounds += youth ? 0 : 1;
  }
  if (aim === "rebuild" || athlete.breakId === "long" || athlete.breakId === "extended") {
    restSec += 10;
    rounds = Math.max(4, rounds - 1);
  }
  if (athlete.style === "gentle") {
    restSec += 5;
    rounds = Math.max(4, rounds - 1);
  }
  if (athlete.style === "ambitious" && aim !== "rebuild") {
    rounds += 1;
  }

  const totalCircuitMin = Math.max(12, Math.round((rounds * (workSec + restSec)) / 60) + 2);

  // Move libraries by place + variant + age
  let moves;
  let placeTitle;
  let equipment;

  if (place === "home") {
    placeTitle = "Home HIIT";
    equipment = "No equipment (optional backpack for load)";
    if (variant === 1) {
      moves = senior
        ? ["March in place", "Sit-to-stand from chair", "Wall push-ups", "Standing hip hinges", "Heel raises", "Standing knee lifts"]
        : master
          ? ["Step jacks (low impact)", "Bodyweight squats", "Incline push-ups (wall/counter)", "Glute bridges", "Reverse lunges", "Plank shoulder taps"]
          : youth
            ? ["High knees (easy)", "Squats", "Push-ups (knee OK)", "Jumping jacks or step jacks", "Mountain climbers (slow)", "Superman holds"]
            : ["Squats", "Push-ups", "Reverse lunges", "Mountain climbers", "Glute bridges", "Burpees (step-back if needed)"];
    } else {
      moves = senior
        ? ["Side steps", "Chair sits", "Wall angels", "Calf raises", "Standing bird-dog", "Easy shadow boxing"]
        : master
          ? ["Lateral lunges", "Hip bridges", "Dead bugs", "Standing marches", "Wall sits", "Slow climbers"]
          : youth
            ? ["Skater steps", "Frog squats", "Plank holds", "Bunny hops (soft)", "Arm circles + punches", "Glute bridges"]
            : aim === "speed"
              ? ["Jump squats (soft land)", "Push-up to down-dog", "Split lunges", "Fast feet", "Plank jacks", "Broad step-backs"]
              : ["Sumo squats", "Pike push-ups", "Walking lunges", "Bicycle crunch", "Side plank dips", "High-knee runs in place"];
    }
  } else if (place === "outdoor") {
    placeTitle = "Outdoor conditioning";
    equipment = "Park / street / stairs — no gym needed";
    if (variant === 1) {
      moves = senior
        ? ["Brisk walk blocks", "Park bench sit-to-stand", "Curb calf raises", "Standing marches", "Arm swings", "Easy pole/tree push-ups"]
        : master
          ? ["Brisk walk / easy jog pickups", "Bench step-ups", "Incline push-ups on bench", "Walking lunges", "Park bench triceps dips", "Side shuffles"]
          : youth
            ? ["Playground shuttle runs (easy)", "Bench step-ups", "Bear crawls short", "Jump rope mimic", "Hill walks", "Tree push-ups"]
            : aim === "speed"
              ? ["Hill sprints (short)", "Walking recovery", "Bounding strides", "Push-ups", "Lateral bounds (soft)", "Sprint-arm drills"]
              : ["Stair climbs", "Walking lunges", "Bench push-ups", "Park loops easy", "Side shuffles", "Step-ups"];
    } else {
      moves = senior
        ? ["Scenic walk intervals", "Gentle mobility on grass", "Curb balance holds", "Seated rest breathing"]
        : master
          ? ["Walk 2 min / march 1 min", "Bench sits", "Standing core twists", "Calf raises", "Hip openers"]
          : aim === "endurance"
            ? ["Continuous easy circuit jog between stations", "Longer stair sets", "Walking lunges", "Plank on grass"]
            : ["Sprint 20–40 m + walk back", "Bodyweight squats", "Push-ups", "Burpee (step)", "Core holds"];
    }
  } else {
    // gym
    placeTitle = "Gym HIIT / circuit";
    equipment = "Dumbbells, cable or machines, rower/bike optional";
    if (variant === 1) {
      moves = senior
        ? ["Recumbent bike easy", "Sit-to-stand", "Light chest press", "Seated row", "Leg press light", "Standing marches"]
        : master
          ? ["Bike or rower easy", "Goblet squat light", "Cable row", "Dumbbell press", "Hip hinge / RDL light", "Pallof press"]
          : youth
            ? ["Assault bike or easy bike", "Goblet squat", "TRX or assisted row", "Push-ups", "Medicine ball slams (light)", "Plank"]
            : aim === "speed"
              ? ["Bike sprints", "Trap-bar or DB deadlift light-moderate", "Box step-ups", "Med-ball throws", "Cable chops", "Sled push if available"]
              : ["Rower intervals", "DB thrusters light", "Kettlebell swings (smooth)", "Push-ups / chest press", "Walking lunges", "Hanging knee raises or dead bugs"];
    } else {
      moves = senior
        ? ["Elliptical easy", "Light machines full body", "Balance holds", "Mobility finisher"]
        : master
          ? ["Treadmill incline walk", "Cable face pulls", "Leg press moderate", "Chest supported row", "Core anti-rotation"]
          : aim === "fat_loss"
            ? ["Bike 40s hard / 20s easy", "DB snatch light alternating", "Battle ropes if available", "Farmer carries", "Mountain climbers", "Ab wheel or dead bugs"]
            : ["Complex: row + squat + press light", "Split squats", "Lat pulldown", "Hip thrusts", "Side planks"];
    }
  }

  // Aim-specific cue
  const aimCue =
    {
      rebuild: "Keep 2–3 reps in reserve. Smooth breathing. This supports your return to running — not a max test.",
      fat_loss: "Steady work rate. Short rests. You should finish warm and able to talk in short phrases.",
      speed: "Quality of each burst matters more than total sweat. Full recovery when marked.",
      endurance: "Slightly longer efforts, controlled heart rate. Finish able to continue if needed.",
    }[aim] || "Train with control.";

  const moveList = moves.map((m, i) => `${i + 1}. ${m}`).join(" · ");
  const structure = `${rounds} rounds · ${workSec}s work / ${restSec}s rest · ${placeTitle}`;

  return {
    type: "hiit",
    title: variant === 1 ? `${placeTitle} A` : `${placeTitle} B`,
    summary: `${athlete.aimLabel} focus · ${athlete.conditionPlaceLabel} · ${rounds}× (${workSec}s on / ${restSec}s off).`,
    effort: aim === "rebuild" ? "easy" : "hard",
    rpe: aim === "rebuild" || senior ? 4 : aim === "speed" ? 7 : 6,
    distanceKm: 0,
    distanceLabel: "Conditioning",
    structure,
    tips: [
      aimCue,
      `Equipment: ${equipment}.`,
      youth ? "Youth: land softly, no max lifts, stop if anything feels sharp." : "Land softly; skip jumps if joints complain.",
      master || senior ? "Masters: prefer low-impact options listed; extend rest anytime." : "Modify any move (knees down, shorter range) as needed.",
      "Hydrate. Stop for dizziness, chest pain, or sharp joint pain.",
    ],
    steps: [
      warmUp(6, "6 min easy march/bike/walk + arm circles + leg swings."),
      block({
        name: `HIIT circuit (${rounds} rounds)`,
        duration: totalCircuitMin,
        detail: `${workSec}s hard on each move, ${restSec}s easy transition. Cycle moves: ${moveList}`,
        kind: "hiit",
        effort: aim === "rebuild" ? "easy" : "hard",
      }),
      block({
        name: "Core finisher",
        duration: senior ? 4 : 5,
        detail:
          youth || senior
            ? "2 rounds: 20s dead bug + 20s side plank each side (knees OK) + 20s rest."
            : "2 rounds: 30s plank + 20s side plank each side + 10 glute bridges.",
        kind: "strength",
      }),
      coolDown(5, "Walk easy 3 min + stretch hips, calves, chest."),
    ],
  };
}

/**
 * Build run days according to runMode: km | short | mix
 */
function buildRunDays(athlete, week, totalWeeks, runSlots) {
  const f = weekDistFactor(week, totalWeeks, athlete.breakId);
  const effRank = skillRank(effectiveSkillId(athlete, week, totalWeeks));
  const baseKm = round1(athlete.rebuildTargetKm * f);
  const longMult = effRank >= 4 ? 1.35 : athlete.isKids ? 1.1 : athlete.isYouth ? 1.15 : 1.25;
  let longKm = round1(baseKm * longMult);
  let easyKm = round1(Math.max(athlete.isKids ? 0.8 : 1.5, baseKm * 0.9));
  let qualityKm = round1(baseKm * (effRank >= 3 ? 0.85 : 0.7));
  // Cap all continuous km by standard max session
  const cap = athlete.maxSessionKm || athlete.standardMeta.maxSessionKm;
  longKm = Math.min(longKm, cap);
  easyKm = Math.min(easyKm, cap);
  qualityKm = Math.min(qualityKm, cap);
  let longTarget = round1(
    Math.min(cap, athlete.prevKm, Math.max(longKm, athlete.aim === "endurance" ? longKm * 1.1 : longKm))
  );

  const needWalkRun =
    (athlete.breakId === "long" || athlete.breakId === "extended") && week <= Math.ceil(totalWeeks * 0.4);

  const mode = athlete.runMode || "mix";
  const runs = [];

  if (runSlots <= 0) return runs;

  if (needWalkRun && week <= 2) {
    // Always gentle early regardless of mode
    for (let i = 0; i < runSlots; i++) {
      if (mode === "short" && i === runSlots - 1) {
        runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
      } else {
        runs.push(walkRunSession(athlete, 1 + (i % 2), 1, 6 + i, `Walk–run day ${i + 1}`));
      }
    }
    return runs;
  }

  // Specialty-aware continuous distances
  const rt = athlete.runnerType || "middle";
  if (rt === "sprint") {
    easyKm = Math.min(easyKm, athlete.isKids ? 1.2 : 3);
    longTarget = Math.min(longTarget, athlete.isKids ? 1.5 : 4);
    qualityKm = Math.min(qualityKm, 2.5);
  } else if (rt === "half_marathon") {
    longTarget = Math.min(cap, Math.max(longTarget, round1(longTarget * 1.1)));
  } else if (rt === "marathon") {
    longTarget = Math.min(cap, Math.max(longTarget, round1(longTarget * 1.2)));
  } else if (rt === "cross_country") {
    // XC: slightly longer easy, quality stays controlled
    longTarget = Math.min(cap, round1(longTarget * 1.05));
  }

  const longTitle =
    rt === "marathon"
      ? "Long run (marathon rebuild)"
      : rt === "half_marathon"
        ? "Long run (half-marathon rebuild)"
        : rt === "cross_country"
          ? "XC-style steady long"
          : rt === "sprint"
            ? "Easy continuous (sprinter base)"
            : athlete.aim === "endurance"
              ? "Longer endurance km"
              : "Longer easy km";

  if (mode === "km") {
    if (runSlots >= 1) runs.push(easyRunSession(athlete, easyKm, "Easy km run"));
    if (runSlots >= 2) {
      if (week >= 3 && (athlete.aim === "speed" || rt === "sprint")) {
        runs.push(
          rt === "sprint"
            ? pickIntervalWorkout(athlete, week, totalWeeks)
            : hardRunSession(athlete, Math.max(2, qualityKm), "Steady continuous quality", week, totalWeeks)
        );
      } else {
        runs.push(easyRunSession(athlete, round1(easyKm * 1.05), "Easy km run #2"));
      }
    }
    if (runSlots >= 3) {
      runs.push(easyRunSession(athlete, longTarget, longTitle));
    }
    if (runSlots >= 4) {
      if (rt === "sprint") {
        runs.push(pickIntervalWorkout(athlete, week + 1, totalWeeks + 1));
      } else {
        runs.push(
          hardRunSession(athlete, Math.min(athlete.prevKm, Math.max(3, qualityKm)), "Tempo-style continuous", week, totalWeeks)
        );
      }
    }
    while (runs.length < runSlots) {
      runs.push(easyRunSession(athlete, easyKm, "Easy top-up km"));
    }
    return runs.slice(0, runSlots);
  }

  if (mode === "short") {
    if (runSlots >= 1) runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
    if (runSlots >= 2) {
      if (rt === "marathon" || rt === "half_marathon" || athlete.aim === "endurance") {
        runs.push(easyRunSession(athlete, Math.max(2, easyKm * 0.75), "Easy aerobic (supports intervals)"));
      } else {
        runs.push(pickIntervalWorkout(athlete, week + 1, totalWeeks + 1));
      }
    }
    if (runSlots >= 3) {
      if (rt === "marathon" || rt === "half_marathon") {
        runs.push(easyRunSession(athlete, longTarget, longTitle));
      } else {
        runs.push(pickIntervalWorkout(athlete, week + 2, totalWeeks + 2));
      }
    }
    if (runSlots >= 4) {
      runs.push(easyRunSession(athlete, Math.max(athlete.isKids ? 1 : 2, easyKm * 0.65), "Very easy recovery jog"));
    }
    while (runs.length < runSlots) {
      runs.push(pickIntervalWorkout(athlete, week + runs.length, totalWeeks + runs.length));
    }
    return runs.slice(0, runSlots);
  }

  // mix — specialty tilts the balance
  if (rt === "sprint") {
    // More short sessions, light continuous
    if (runSlots >= 1) runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
    if (runSlots >= 2) runs.push(easyRunSession(athlete, easyKm, "Easy continuous (sprinter)"));
    if (runSlots >= 3) runs.push(pickIntervalWorkout(athlete, week + 2, totalWeeks + 2));
    if (runSlots >= 4) runs.push(easyRunSession(athlete, longTarget, longTitle));
  } else if (rt === "marathon" || rt === "half_marathon") {
    if (runSlots >= 1) runs.push(easyRunSession(athlete, easyKm, "Easy km run"));
    if (runSlots >= 2) runs.push(easyRunSession(athlete, longTarget, longTitle));
    if (runSlots >= 3) runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
    if (runSlots >= 4) {
      runs.push(
        hardRunSession(athlete, Math.min(cap, Math.max(qualityKm, 5)), "Steady tempo continuous", week, totalWeeks)
      );
    }
  } else if (rt === "cross_country") {
    if (runSlots >= 1) runs.push(easyRunSession(athlete, easyKm, "Easy XC / trail pace"));
    if (runSlots >= 2) runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
    if (runSlots >= 3) runs.push(easyRunSession(athlete, longTarget, longTitle));
    if (runSlots >= 4) runs.push(pickIntervalWorkout(athlete, week + 2, totalWeeks + 2));
  } else {
    // middle / track 400–5k
    if (runSlots >= 1) runs.push(easyRunSession(athlete, easyKm, "Easy km run"));
    if (runSlots >= 2) runs.push(pickIntervalWorkout(athlete, week, totalWeeks));
    if (runSlots >= 3) runs.push(easyRunSession(athlete, longTarget, longTitle));
    if (runSlots >= 4) runs.push(pickIntervalWorkout(athlete, week + 2, totalWeeks + 2));
  }
  while (runs.length < runSlots) {
    if (runs.length % 2 === 0) runs.push(easyRunSession(athlete, easyKm, "Easy km"));
    else runs.push(pickIntervalWorkout(athlete, week + runs.length, totalWeeks + runs.length));
  }
  return runs.slice(0, runSlots);
}

/**
 * Build week: always 2 HIIT days + remaining slots as runs (by runMode).
 * If total days < 3, still prioritise 1 HIIT + runs; if 2 days: 1 run + 1 HIIT each week alternating...
 * Spec: 2 HIIT days when possible.
 */
function buildWeekSessions(athlete, week, totalWeeks) {
  const total = athlete.daysPerWeek;
  // Reserve 2 days for HIIT when total >= 3; if only 3 days → 1 run + 2 HIIT; if 4 → 2 run + 2 HIIT; if 5 → 3 run + 2 HIIT
  let hiitDays = total >= 3 ? 2 : 1;
  if (total === 2) hiitDays = 1; // edge
  if (total === 1) hiitDays = 0;

  const runSlots = Math.max(0, total - hiitDays);
  const runs = buildRunDays(athlete, week, totalWeeks, runSlots);

  const sessions = [];
  // Interleave: run, HIIT A, run, HIIT B, run...
  const hiitA = hiitSession(athlete, 1);
  const hiitB = hiitSession(athlete, 2);

  let ri = 0;
  if (total <= 2) {
    if (runSlots > 0) sessions.push(runs[ri++] || easyRunSession(athlete, 2, "Easy run"));
    if (hiitDays >= 1) sessions.push(hiitA);
    if (runSlots > 1) sessions.push(runs[ri++] || pickIntervalWorkout(athlete, week, totalWeeks));
    if (hiitDays >= 2) sessions.push(hiitB);
  } else {
    // Pattern for 3+: R, H, R, H, R...
    const queue = [];
    for (let i = 0; i < runSlots; i++) queue.push({ kind: "run", i });
    queue.splice(1, 0, { kind: "hiit", v: 1 });
    if (hiitDays >= 2) {
      const insertAt = Math.min(queue.length, 3);
      queue.splice(insertAt, 0, { kind: "hiit", v: 2 });
    }
    // Ensure we don't exceed total
    while (queue.length > total) queue.pop();
    // If short on items, pad
    while (queue.length < total) {
      queue.push({ kind: "run", i: ri++ });
    }

    let runIdx = 0;
    queue.slice(0, total).forEach((item) => {
      if (item.kind === "hiit") {
        sessions.push(item.v === 1 ? hiitA : hiitB);
      } else {
        sessions.push(runs[runIdx++] || easyRunSession(athlete, 2, "Easy run"));
      }
    });
  }

  return sessions.slice(0, total);
}

function weekFocus(athlete, week, totalWeeks) {
  const mode = athlete.runModeLabel;
  const place = athlete.conditionPlaceLabel;
  const eff = effectiveSkillId(athlete, week, totalWeeks);
  const effLabel = SKILL_LEVELS[eff].label;
  const specialty = athlete.runnerTypeLabel || "Runner";
  if (week === 1) {
    return `${athlete.standardLabel} · ${specialty} · past ${athlete.pastLevelLabel} → ${athlete.targetLevelLabel} · ${mode}. 2× ${place} HIIT. Easy ~${athlete.easyPaceLabel}.`;
  }
  if (week <= Math.ceil(totalWeeks * 0.35)) {
    return `Rebuild (${specialty}) as ~${effLabel}. Style: ${mode}. ${place} HIIT for ${athlete.aimLabel}.`;
  }
  if (week <= Math.ceil(totalWeeks * 0.7)) {
    return `Toward ${athlete.targetLevelLabel} (${specialty}, ~${effLabel}). ${mode}. Hard ~${athlete.hardPaceLabel}.`;
  }
  return `Consolidate ${specialty} near ${athlete.targetLevelLabel}. Prior ${athlete.prevKm} km · ${mode}.`;
}

/**
 * @param {object} profile
 *  - breakId, days, style, age, gender, level, prevDistanceKm, name, startDate
 */
function buildPlan(profile) {
  const athlete = deriveAthlete(profile);
  const meta = PLAN_META[profile.breakId] || PLAN_META.medium;
  const totalWeeks = meta.weeks;
  const planWeeks = [];

  for (let w = 1; w <= totalWeeks; w++) {
    const specs = buildWeekSessions(athlete, w, totalWeeks);
    planWeeks.push({
      week: w,
      focus: weekFocus(athlete, w, totalWeeks),
      days: fillWeek(specs, athlete.daysPerWeek),
    });
  }

  return {
    breakId: profile.breakId,
    label: meta.label,
    blurb: meta.blurb,
    daysPerWeek: athlete.daysPerWeek,
    style: athlete.style,
    weeks: planWeeks,
    totalWeeks,
    athlete: {
      age: athlete.age,
      ageBand: athlete.ageBand,
      gender: athlete.gender,
      standard: athlete.standard,
      standardLabel: athlete.standardLabel,
      pastLevel: athlete.pastLevel,
      pastLevelLabel: athlete.pastLevelLabel,
      targetLevel: athlete.targetLevel,
      targetLevelLabel: athlete.targetLevelLabel,
      runnerType: athlete.runnerType,
      runnerTypeLabel: athlete.runnerTypeLabel,
      levelLabel: athlete.levelMeta.label,
      prevKm: athlete.prevKm,
      easyPaceLabel: athlete.easyPaceLabel,
      hardPaceLabel: athlete.hardPaceLabel,
      targetEasyPaceLabel: athlete.targetEasyPaceLabel,
      targetHardPaceLabel: athlete.targetHardPaceLabel,
      easyPaceSec: athlete.easyPaceSec,
      hardPaceSec: athlete.hardPaceSec,
      rebuildTargetKm: athlete.rebuildTargetKm,
      runMode: athlete.runMode,
      runModeLabel: athlete.runModeLabel,
      aim: athlete.aim,
      aimLabel: athlete.aimLabel,
      conditionPlace: athlete.conditionPlace,
      conditionPlaceLabel: athlete.conditionPlaceLabel,
    },
  };
}

window.RestartPlans = {
  PLAN_META,
  STANDARDS,
  SKILL_LEVELS,
  RUNNER_TYPES,
  AIM_LABELS,
  RUN_MODE_LABELS,
  PLACE_LABELS,
  buildPlan,
  deriveAthlete,
  DAY_NAMES,
  formatPace,
  formatDuration,
};
