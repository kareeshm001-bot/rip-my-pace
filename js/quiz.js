/**
 * Pac-Man style text quiz.
 * Pick / type an answer → Pac chomps it → moves along pellets → next stage.
 * Font: Arcade Classic style (Press Start 2P).
 */
window.RestartQuiz = (() => {
  const STEPS = [
    {
      id: "name",
      speech: "PLAYER NAME? (OR SKIP)",
      type: "text",
      key: "name",
      placeholder: "TYPE NAME…",
      optional: true,
    },
    {
      id: "age",
      speech: "HOW OLD ARE YOU?",
      type: "number",
      key: "age",
      min: 5,
      max: 85,
      value: 30,
    },
    {
      id: "gender",
      speech: "PACE BAND — PICK ONE",
      type: "choice",
      key: "gender",
      options: [
        { value: "female", label: "Female" },
        { value: "male", label: "Male" },
        { value: "other", label: "Other / skip" },
      ],
    },
    {
      id: "standard",
      speech: "TRAINING STANDARD (AGE GROUP)",
      type: "choice",
      key: "standard",
      options: [
        { value: "kids", label: "Kids 5-10", hint: "Short playful runs" },
        { value: "school", label: "School 11-14", hint: "Intro track" },
        { value: "highschool", label: "High school 15-18", hint: "Base + intervals" },
        { value: "university", label: "University 19-30", hint: "Adult training" },
        { value: "adult", label: "Working adult 30+", hint: "Sustainable rebuild" },
      ],
    },
    {
      id: "pastLevel",
      speech: "YOUR PAST LEVEL (BEFORE BREAK)",
      type: "choice",
      key: "pastLevel",
      options: [
        { value: "beginner", label: "Beginner" },
        { value: "novice", label: "Novice" },
        { value: "intermediate", label: "Intermediate" },
        { value: "advanced", label: "Advanced" },
        { value: "elite", label: "Elite" },
      ],
    },
    {
      id: "targetLevel",
      speech: "LEVEL YOU WANT TO REACH",
      type: "choice",
      key: "targetLevel",
      options: [
        { value: "beginner", label: "Beginner" },
        { value: "novice", label: "Novice" },
        { value: "intermediate", label: "Intermediate" },
        { value: "advanced", label: "Advanced" },
        { value: "elite", label: "Elite" },
      ],
    },
    {
      id: "runnerType",
      speech: "WHAT KIND OF RUNNER WERE YOU?",
      type: "choice",
      key: "runnerType",
      options: [
        { value: "sprint", label: "Sprinter", hint: "Up to 400m" },
        { value: "middle", label: "Middle / track", hint: "400m to 5km" },
        { value: "cross_country", label: "Cross country", hint: "Trails & hills" },
        { value: "half_marathon", label: "Half marathon", hint: "21.1 km" },
        { value: "marathon", label: "Marathon", hint: "42.2 km" },
      ],
    },
    {
      id: "prevDistanceKm",
      speech: "TYPICAL DISTANCE BEFORE (KM)",
      type: "number",
      key: "prevDistanceKm",
      min: 1,
      max: 50,
      step: 0.5,
      value: 5,
    },
    {
      id: "runMode",
      speech: "RUN WORKOUT STYLE",
      type: "choice",
      key: "runMode",
      options: [
        { value: "km", label: "Km continuous", hint: "Distance runs" },
        { value: "short", label: "Short / track", hint: "100-800m reps" },
        { value: "mix", label: "Mix both", hint: "Intervals + km" },
      ],
    },
    {
      id: "aim",
      speech: "MAIN QUEST AIM",
      type: "choice",
      key: "aim",
      options: [
        { value: "rebuild", label: "Rebuild form" },
        { value: "fat_loss", label: "Fat loss / fit" },
        { value: "speed", label: "Speed / power" },
        { value: "endurance", label: "Endurance" },
      ],
    },
    {
      id: "conditionPlace",
      speech: "2X HIIT DAYS — WHERE?",
      type: "choice",
      key: "conditionPlace",
      options: [
        { value: "home", label: "Home" },
        { value: "outdoor", label: "Outside" },
        { value: "gym", label: "Gym" },
      ],
    },
    {
      id: "break",
      speech: "HOW LONG WAS THE BREAK?",
      type: "choice",
      key: "breakId",
      options: [
        { value: "short", label: "2-6 weeks" },
        { value: "medium", label: "1-3 months" },
        { value: "long", label: "3-6 months" },
        { value: "extended", label: "6+ months" },
      ],
    },
    {
      id: "days",
      speech: "TRAINING DAYS PER WEEK",
      type: "choice",
      key: "days",
      options: [
        { value: "3", label: "3 days" },
        { value: "4", label: "4 days" },
        { value: "5", label: "5 days" },
      ],
    },
    {
      id: "style",
      speech: "EFFORT STYLE",
      type: "choice",
      key: "style",
      options: [
        { value: "gentle", label: "Gentle" },
        { value: "balanced", label: "Balanced" },
        { value: "ambitious", label: "Ambitious" },
      ],
    },
    {
      id: "start",
      speech: "WHEN DOES STAGE 1 START?",
      type: "date",
      key: "startDate",
    },
  ];

  const DEFAULTS = {
    name: "",
    age: 30,
    gender: "male",
    standard: "adult",
    pastLevel: "intermediate",
    targetLevel: "intermediate",
    runnerType: "middle",
    prevDistanceKm: 5,
    runMode: "mix",
    aim: "rebuild",
    conditionPlace: "home",
    breakId: "medium",
    days: 4,
    style: "gentle",
    startDate: null,
  };

  const RUNNER_DEFAULT_KM = {
    sprint: 1.5,
    middle: 5,
    cross_country: 8,
    half_marathon: 15,
    marathon: 25,
  };

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function create(opts) {
    const answers = { ...DEFAULTS, startDate: todayISO() };
    let index = 0;
    let busy = false;
    const els = opts.els;
    const eatenHistory = [];

    function buildPellets() {
      const lane = els.pellets;
      if (!lane) return;
      // keep pacman node
      const pac = els.pacman;
      lane.innerHTML = "";
      if (pac) lane.appendChild(pac);
      const n = Math.max(8, STEPS.length + 2);
      for (let i = 0; i < n; i++) {
        const d = document.createElement("span");
        d.className = "pellet" + (i === n - 1 ? " power" : "");
        lane.appendChild(d);
      }
      // place pac at start
      if (pac) {
        pac.style.left = "0px";
      }
    }

    function movePacToProgress() {
      const lane = els.pellets;
      const pac = els.pacman;
      if (!lane || !pac) return;
      const pellets = [...lane.querySelectorAll(".pellet")];
      const maxL = Math.max(0, lane.clientWidth - 30);
      const t = STEPS.length <= 1 ? 0 : index / (STEPS.length - 1);
      const x = Math.round(t * maxL);
      pac.classList.add("chomping");
      pac.style.left = `${x}px`;
      // eat pellets behind
      pellets.forEach((p, i) => {
        const threshold = (i / Math.max(1, pellets.length - 1)) * maxL;
        if (threshold <= x + 8) p.classList.add("eaten");
      });
    }

    function render() {
      const step = STEPS[index];
      const pct = ((index + 1) / STEPS.length) * 100;
      els.progress.style.width = `${pct}%`;
      if (els.stepLabel) els.stepLabel.textContent = `STAGE ${index + 1}/${STEPS.length}`;
      els.speech.textContent = step.speech;
      els.back.hidden = index === 0 || busy;
      els.next.disabled = busy;
      els.next.textContent = index === STEPS.length - 1 ? "FINISH / CHOMP" : "CHOMP / NEXT";

      const panel = els.panel;
      panel.innerHTML = "";

      if (step.type === "text" || step.type === "number" || step.type === "date") {
        const label = document.createElement("label");
        label.className = "field";
        const input = document.createElement("input");
        input.type = step.type === "text" ? "text" : step.type;
        input.id = `quiz-${step.key}`;
        if (step.placeholder) input.placeholder = step.placeholder;
        if (step.min != null) input.min = step.min;
        if (step.max != null) input.max = step.max;
        if (step.step != null) input.step = step.step;
        if (step.type === "date") input.value = answers.startDate || todayISO();
        else if (step.type === "number") input.value = answers[step.key] != null ? answers[step.key] : step.value;
        else input.value = answers[step.key] || "";
        label.appendChild(input);
        panel.appendChild(label);
        setTimeout(() => input.focus(), 50);
      } else if (step.type === "choice") {
        const wrap = document.createElement("div");
        wrap.className = "quiz-options";
        step.options.forEach((opt) => {
          const lab = document.createElement("label");
          lab.className = "quiz-option";
          const input = document.createElement("input");
          input.type = "radio";
          input.name = `quiz-${step.key}`;
          input.value = opt.value;
          if (String(answers[step.key]) === String(opt.value)) input.checked = true;
          const span = document.createElement("span");
          span.innerHTML = opt.hint
            ? `<strong>${opt.label}</strong><small>${opt.hint}</small>`
            : `<strong>${opt.label}</strong>`;
          lab.appendChild(input);
          lab.appendChild(span);
          // click option also auto-highlights
          lab.addEventListener("click", () => {
            input.checked = true;
          });
          wrap.appendChild(lab);
        });
        if (![...wrap.querySelectorAll("input")].some((i) => i.checked)) {
          const first = wrap.querySelector("input");
          if (first) first.checked = true;
        }
        panel.appendChild(wrap);
      }

      movePacToProgress();
      if (els.log) {
        els.log.textContent = eatenHistory.length
          ? `ATE: ${eatenHistory.slice(-3).join(" · ")}`
          : "PAC-MAN READY";
      }
    }

    function readStep() {
      const step = STEPS[index];
      if (step.type === "choice") {
        const picked = els.panel.querySelector(`input[name="quiz-${step.key}"]:checked`);
        if (!picked) return { ok: false, message: "PICK ONE TO CHOMP!" };
        answers[step.key] = step.key === "days" ? Number(picked.value) : picked.value;
        if (step.key === "runnerType" && RUNNER_DEFAULT_KM[picked.value] != null) {
          answers.prevDistanceKm = RUNNER_DEFAULT_KM[picked.value];
        }
        const label =
          picked.parentElement?.querySelector("strong")?.textContent ||
          picked.value;
        return { ok: true, label, targetEl: picked.closest(".quiz-option") };
      }
      const input = els.panel.querySelector("input");
      if (!input) return { ok: true, label: "OK", targetEl: null };
      if (step.type === "text") {
        answers[step.key] = input.value.trim();
        return {
          ok: true,
          label: answers[step.key] || "SKIP",
          targetEl: input.closest(".field") || input,
        };
      }
      if (step.type === "number") {
        const n = Number(input.value);
        if (!Number.isFinite(n)) return { ok: false, message: "ENTER A NUMBER!" };
        if (step.min != null && n < step.min) return { ok: false, message: `MIN ${step.min}` };
        if (step.max != null && n > step.max) return { ok: false, message: `MAX ${step.max}` };
        answers[step.key] = n;
        return { ok: true, label: String(n), targetEl: input.closest(".field") || input };
      }
      if (step.type === "date") {
        if (!input.value) return { ok: false, message: "PICK A DATE!" };
        answers[step.key] = input.value;
        return { ok: true, label: input.value, targetEl: input.closest(".field") || input };
      }
      return { ok: true, label: "OK", targetEl: null };
    }

    async function chompAndAdvance() {
      if (busy) return null;
      const r = readStep();
      if (!r.ok) {
        if (opts.onError) opts.onError(r.message);
        else {
          els.speech.textContent = r.message;
        }
        return null;
      }

      busy = true;
      els.next.disabled = true;
      els.back.hidden = true;

      const pac = els.pacman;
      if (pac) pac.classList.add("chomping");

      // dim non-selected choices
      els.panel.querySelectorAll(".quiz-option").forEach((opt) => {
        if (opt !== r.targetEl) opt.classList.add("dimmed");
      });

      // eat selected
      if (r.targetEl) {
        if (r.targetEl.classList?.contains("quiz-option")) {
          r.targetEl.classList.add("being-eaten");
        } else {
          r.targetEl.classList.add("field-eaten");
        }
      }

      eatenHistory.push(String(r.label).toUpperCase().slice(0, 18));
      if (els.log) els.log.textContent = `NOM NOM… ATE “${String(r.label).toUpperCase()}”`;

      // waka sound optional
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "square";
        o.frequency.value = 480;
        g.gain.value = 0.03;
        o.connect(g);
        g.connect(ctx.destination);
        o.start();
        o.frequency.linearRampToValueAtTime(220, ctx.currentTime + 0.12);
        o.stop(ctx.currentTime + 0.14);
      } catch {
        /* silent */
      }

      await sleep(580);

      // move pac along lane
      if (index < STEPS.length - 1) {
        index += 1;
        render();
        movePacToProgress();
        busy = false;
        els.next.disabled = false;
        els.back.hidden = index === 0;
        return null;
      }

      // finished
      if (pac) {
        const lane = els.pellets;
        if (lane) pac.style.left = `${Math.max(0, lane.clientWidth - 32)}px`;
        lane?.querySelectorAll(".pellet").forEach((p) => p.classList.add("eaten"));
      }
      if (els.log) els.log.textContent = "STAGE CLEAR — BUILDING PLAN…";
      await sleep(400);
      busy = false;

      return {
        name: answers.name || "",
        age: Number(answers.age),
        gender: answers.gender,
        standard: answers.standard,
        pastLevel: answers.pastLevel,
        targetLevel: answers.targetLevel,
        prevDistanceKm: Number(answers.prevDistanceKm),
        runnerType: answers.runnerType,
        runMode: answers.runMode,
        aim: answers.aim,
        conditionPlace: answers.conditionPlace,
        breakId: answers.breakId,
        days: Number(answers.days),
        style: answers.style,
        startDate: answers.startDate,
      };
    }

    function back() {
      if (busy || index === 0) return;
      index -= 1;
      render();
    }

    els.next.addEventListener("click", async () => {
      const profile = await chompAndAdvance();
      if (profile && opts.onComplete) opts.onComplete(profile);
    });
    els.back.addEventListener("click", back);

    els.panel.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        els.next.click();
      }
    });

    buildPellets();
    render();
    window.addEventListener("resize", movePacToProgress);

    return { render, answers };
  }

  return { create, STEPS };
})();
