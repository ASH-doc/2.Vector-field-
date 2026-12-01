"use strict";

const polar = (radius, degrees) => [radius * Math.cos(degrees * Math.PI / 180), radius * Math.sin(degrees * Math.PI / 180)];

const trainingLevels = [
  {
    name: "First Orbit",
    field: "Vortex",
    equation: ["-y", "x"],
    brief: "Ride the outer orbit through three checkpoints.",
    start: polar(3, -145),
    gates: [-48, 37, 127].map((angle) => polar(3, angle)),
    hazards: [],
    speed: 0.9,
    time: 12,
  },
  {
    name: "Saddle Run",
    field: "Saddle",
    equation: ["x", "-y"],
    brief: "Follow the bend and keep clear of the red zones.",
    start: [0.55, 3.48],
    gates: [[0.95, 2.01], [1.9, 1.01], [3.8, 0.50]],
    hazards: [[1.47, 2.32, 0.42], [2.78, 1.35, 0.44]],
    speed: 0.88,
    time: 12,
  },
  {
    name: "Wave Rider",
    field: "Wave",
    equation: ["1", "sin(x)"],
    brief: "Follow one continuous wave from left to right.",
    start: [-2.95, 0.44],
    gates: [[-1.65, -0.46], [0.4, -1.46], [3.45, 0.41]],
    hazards: [[1.35, -0.04, 0.42]],
    speed: 1.6,
    time: 11,
  },
  {
    name: "Spiral Relay",
    field: "Spiral",
    equation: ["-y - 0.18x", "x - 0.18y"],
    brief: "The spiral tightens on the way in. Aim toward the inside edge of the launch zone to slip past the hazards.",
    start: [-3.5, -2.5],
    gates: [[0.18, -3.50], [2.61, -1.32], [1.78, 1.61]],
    hazards: [[-1.6, -2.48, 0.44], [1.1, -2.05, 0.43], [2.9, 0.58, 0.41]],
    speed: 1.05,
    time: 12,
    guideTime: 3.8,
  },
  {
    name: "Outward Rush",
    field: "Source",
    equation: ["x", "y"],
    brief: "Accelerate away from the source and hit four gates before leaving the field.",
    start: [0.8, -0.4],
    gates: [[1.55, -0.78], [2.57, -1.29], [3.62, -1.81], [4.67, -2.34]],
    hazards: [[2.88, -0.88, 0.38], [3.9, -2.65, 0.43]],
    speed: 0.72,
    time: 10,
  },
  {
    name: "Quiet Center",
    field: "Sink",
    equation: ["-x", "-y"],
    brief: "Ride the inward current. The particle slows as it approaches the center.",
    start: [3.8, 2.85],
    gates: [[2.9, 2.18], [1.94, 1.46], [0.99, 0.74], [0.20, 0.15]],
    hazards: [[2.8, 1.46, 0.4], [1.53, 1.82, 0.37]],
    speed: 0.62,
    time: 12,
  },
  {
    name: "Rebound",
    field: "Parabolic flow",
    equation: ["1", "0.36x"],
    brief: "The particle holds at checkpoint 2. Reverse the current there to reach checkpoint 3.",
    start: [-3.44, 1.8],
    gates: [[-1.65, 0.16], [1.55, 0.10], [-3.96, 2.49]],
    hazards: [[0.2, 0.43, 0.37]],
    reverseAt: 2,
    speed: 1.65,
    time: 14,
  },
  {
    name: "Jet Stream",
    field: "Shear flow",
    equation: ["1.45 + 0.16y", "0.74 sin(1.7x)"],
    brief: "Aim slightly above center to thread the narrow channel through four gates.",
    start: [-4.15, -1.85],
    gates: [[-2.85, -1.43], [-1.05, -1.30], [1.35, -1.15], [4, -1.71]],
    hazards: [[-2, -2.06, 0.43], [0.6, -2, 0.37], [2.72, -1.87, 0.39]],
    speed: 1.24,
    time: 13,
  },
];

const trialLevels = [
  ...trainingLevels.map((level, i) => ({ ...level, session: "training", chapter: i + 1 })),
  ...campaignLevels,
];

function createTrials({ onField, onDraw, onEnterPlot }) {
  const ui = (id) => document.getElementById(id);
  const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const sessions = new Map(campaignSessions.map((session) => [session.id, session]));
  const progressKey = "field-lab-campaign-v2";
  const { launchRadius, boundary } = flight;
  const trainingCount = trainingLevels.length;
  const sessionStarts = new Map(campaignSessions.map(({ id }) => [id, trialLevels.findIndex((level) => level.session === id)]));
  const lockedDialog = ui("locked-preview");
  function cleanScores(values, size) {
    const track = Array.from({ length: size }, (_, i) => {
      const score = values?.[i];
      return Number.isInteger(score) && score >= 0 && score <= 3 ? score : 0;
    });
    const gap = track.indexOf(0);
    if (gap !== -1) track.fill(0, gap);
    return track;
  }
  let scores;
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    const previous = saved?.training ?? JSON.parse(localStorage.getItem("field-lab-trials-v1"));
    scores = [...cleanScores(previous, trainingCount), ...cleanScores(saved?.campaign, campaignLevels.length)];
  } catch {
    scores = Array(trialLevels.length).fill(0);
  }

  function campaignStart() {
    const next = scores.findIndex((score, i) => i >= trainingCount && score === 0);
    return next === -1 ? trainingCount : next;
  }

  let index = campaignStart();
  let selectedSession = trialLevels[index].session;
  let field = flight.compile(trialLevels[index]);
  let attempt;
  let previewOrigin;
  let preview;
  let lockedIndex = null;
  let lastTime = "";

  const level = () => trialLevels[index];
  const session = () => sessions.get(level().session);
  const launches = () => level().shots ?? (["gravity", "horizon"].includes(level().session) ? 4 : 3);
  const inspecting = () => lockedDialog.open;
  const unlocked = (i) => Number.isInteger(i) && Boolean(trialLevels[i])
    && scores.slice(i < trainingCount ? 0 : trainingCount, i).every((score) => score > 0);
  const chapterLabel = (course) => `${course.session === "training" ? "Course" : "Chapter"} ${String(course.chapter).padStart(2, "0")}`;
  const inPad = (point) => point && Math.hypot(point[0] - level().start[0], point[1] - level().start[1]) <= launchRadius;
  const timePassed = () => attempt.shot.tick * flight.step;
  const vector = (x, y) => {
    const [vx, vy] = field(x, y);
    const sign = attempt?.shot.sign ?? 1;
    return [sign * vx, sign * vy];
  };

  function starsMarkup(count) {
    return Array.from({ length: 3 }, (_, i) => `<span class="${i < count ? "earned" : ""}">${icon("star")}</span>`).join("");
  }

  function showActiveInList() {
    const list = ui("trial-levels");
    const active = list.querySelector('[aria-current="step"]');
    if (!active || list.scrollHeight <= list.clientHeight) return;
    const listRect = list.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < listRect.top) list.scrollTop += itemRect.top - listRect.top - 3;
    if (itemRect.bottom > listRect.bottom) list.scrollTop += itemRect.bottom - listRect.bottom + 5;
  }

  function syncCampaign() {
    const chapterScores = scores.slice(trainingCount);
    ui("campaign-count").textContent = `${chapterScores.filter(Boolean).length} / ${campaignLevels.length} chapters`;
    ui("star-count").textContent = `${chapterScores.reduce((total, score) => total + score, 0)} / ${campaignLevels.length * 3}`;
    ui("campaign-track").innerHTML = campaignSessions.slice(1).map((_, i) => {
      const completed = chapterScores.slice(i * 10, i * 10 + 10).filter(Boolean).length;
      return `<span style="--level-progress:${completed * 10}%"></span>`;
    }).join("");

    for (const button of ui("trial-sessions").querySelectorAll("[data-session-id]")) {
      const id = button.dataset.sessionId;
      const locked = !unlocked(sessionStarts.get(id));
      button.setAttribute("aria-pressed", String(id === selectedSession));
      button.classList.toggle("live", id === level().session);
      button.classList.toggle("is-locked", locked);
      button.querySelector(".session-padlock").hidden = !locked;
      button.setAttribute("aria-label", `${sessions.get(id).name}${locked ? ", locked session" : ""}`);
    }

    const visible = trialLevels.flatMap((item, i) => item.session === selectedSession ? [{ item, i }] : []);
    const selected = sessions.get(selectedSession);
    const cleared = visible.filter(({ i }) => scores[i] > 0).length;
    ui("session-name").textContent = selected.name;
    ui("session-rule").textContent = selected.rule;
    ui("session-progress").textContent = `${cleared} / ${visible.length} cleared`;
    const first = sessionStarts.get(selectedSession);
    ui("session-lock").hidden = unlocked(first);
    if (!unlocked(first)) ui("session-unlock").textContent = `Clear ${chapterLabel(trialLevels[first - 1])} to open this session.`;
    ui("trial-levels").innerHTML = visible.map(({ item, i }) => {
      const locked = !unlocked(i);
      const award = locked ? icon("lock") : scores[i] ? starsMarkup(scores[i]) : "";
      const subtitle = item.clearRate === undefined ? item.field : `~${Math.round(item.clearRate)}% random aim`;
      const description = locked ? "locked, view read-only preview" : scores[i] ? `${scores[i]} of 3 stars` : "available";
      return `<li><button class="level-button${locked ? " is-locked" : ""}" type="button" data-level="${i}" aria-label="${chapterLabel(item)}, ${item.name}, ${subtitle}, ${description}" ${i === index ? 'aria-current="step"' : ""} ${locked ? 'data-locked="true" aria-haspopup="dialog"' : ""}>
        <span class="level-number">${String(item.chapter).padStart(2, "0")}</span>
        <span class="level-title"><strong>${item.name}</strong><small>${locked ? "Locked · " : ""}${subtitle}</small></span>
        <span class="level-award" aria-hidden="true">${award}</span>
      </button></li>`;
    }).join("");
  }

  function syncTime() {
    const time = Math.max(0, level().time - timePassed());
    const text = time.toFixed(1) + " s";
    if (text !== lastTime) {
      ui("trial-time").textContent = text;
      lastTime = text;
    }
    ui("trial-time-bar").style.transform = `scaleX(${time / level().time})`;
    ui("trial-clock").classList.toggle("urgent", time < 3);
  }

  function syncAimControls(ready) {
    const [x, y] = attempt.aim;
    const [startX, startY] = level().start;
    ui("aim-x").value = (x - startX).toFixed(3);
    ui("aim-y").value = (y - startY).toFixed(3);
    ui("aim-x-value").textContent = (x - startX).toFixed(3);
    ui("aim-y-value").textContent = (y - startY).toFixed(3);
    ui("aim-x").disabled = !ready;
    ui("aim-y").disabled = !ready;
    ui("aim-center").disabled = !ready;
    ui("fine-aim-open").setAttribute("aria-disabled", String(!ready));
    if (!ready) ui("fine-aim").open = false;
  }

  function syncControls() {
    const running = attempt.phase === "running";
    const ready = attempt.phase === "ready";
    ui("trial-gates").textContent = `${attempt.shot.gate} / ${level().gates.length}`;
    ui("gate-track").innerHTML = level().gates.map((_, i) => `<span class="${i < attempt.shot.gate ? "charged" : ""}"></span>`).join("");
    const lives = ui("trial-lives");
    ui("launch-count").textContent = `${attempt.launches} left`;
    lives.innerHTML = Array.from({ length: launches() }, (_, i) => `<span class="${i < attempt.launches ? "charged" : ""}"></span>`).join("");
    ui("trial-launch").hidden = attempt.awaitingReverse;
    ui("trial-launch").disabled = !ready;
    const pause = ui("trial-pause");
    const pauseAction = attempt.paused ? "Resume" : "Pause";
    pause.disabled = !running || attempt.awaitingReverse;
    pause.setAttribute("aria-label", pauseAction);
    pause.title = pauseAction;
    pause.querySelector("use").setAttribute("href", attempt.paused ? "#i-play" : "#i-pause");
    ui("trial-flip").hidden = !attempt.awaitingReverse;
    ui("trial-status").textContent = attempt.message;
    ui("trial-status").dataset.phase = attempt.phase;
    syncAimControls(ready);
    syncTime();
  }

  function reset(next = index) {
    if (inspecting() || !unlocked(next)) return;
    index = next;
    selectedSession = level().session;
    field = flight.compile(level());
    attempt = {
      phase: "ready", paused: false, awaitingReverse: false, launches: launches(),
      shot: flight.start(level().start), aim: level().start, trail: [], accumulator: 0,
      message: "Set your aim inside the launch ring, then launch.",
    };
    previewOrigin = null;
    ui("workspace").dataset.session = session().id;
    ui("trial-result").hidden = true;
    ui("trial-brief").textContent = level().brief;
    ui("trial-course").innerHTML = `${session().code} <span></span> ${chapterLabel(level())}`;
    ui("difficulty").hidden = level().clearRate === undefined;
    ui("trial-clear-rate").textContent = level().clearRate === undefined ? "" : `~${Math.round(level().clearRate)}%`;
    syncCampaign();
    showActiveInList();
    syncControls();
    onField(true);
  }

  function guideStyle() {
    const difficulty = level().session === "training" ? 0 : (level().chapter - 1) / (campaignLevels.length - 1);
    return {
      opacity: 0.74 - 0.66 * difficulty,
      width: 1.65 - 0.74 * difficulty,
      gap: 5 + 6 * difficulty,
      duration: Math.min((level().guideTime ?? 7) * (1 - 0.5 * difficulty), level().time),
    };
  }

  function buildPreview(point) {
    if (point === previewOrigin) return preview;
    previewOrigin = point;
    const shot = flight.start(point);
    const path = [point];
    const limit = guideStyle().duration;
    let event;
    for (let i = 0; i < Math.floor(limit / flight.step); i++) {
      event = flight.advance(level(), field, shot);
      path.push(shot.point);
      if (event && event !== "gate") break;
    }
    preview = { path, gate: shot.gate, event, limit };
    return preview;
  }

  function aim(point) {
    if (inspecting() || attempt.phase !== "ready") return;
    if (!inPad(point)) {
      attempt.message = "Choose a point inside the launch ring.";
      syncControls();
      return;
    }
    attempt.aim = point;
    const plan = buildPreview(point);
    attempt.message = !ui("trial-guide").checked ? "Aim set. Ready to launch."
      : plan.event === "reverse" ? "Aim guide reaches the relay gate."
      : level().session !== "training" && (!plan.event || plan.event === "gate") ? `Guide · first ${plan.limit.toFixed(1)} s`
      : `Aim guide reaches ${plan.gate} of ${level().gates.length} checkpoints.`;
    syncControls();
    onDraw();
  }

  function setFineAim(axis, value) {
    if (inspecting() || attempt.phase !== "ready") return;
    const start = level().start;
    const offsets = attempt.aim.map((coordinate, i) => coordinate - start[i]);
    const extent = Math.sqrt(Math.max(0, launchRadius ** 2 - offsets[1 - axis] ** 2 - 1e-8));
    offsets[axis] = Math.max(-extent, Math.min(extent, value));
    aim(offsets.map((offset, i) => offset + start[i]));
  }

  function nudge(offset, precision) {
    for (const [axis, direction] of offset.entries()) {
      if (direction) setFineAim(axis, attempt.aim[axis] - level().start[axis] + direction * (precision ? 0.006 : 0.09));
    }
  }

  function launch() {
    if (inspecting() || attempt.phase !== "ready") return;
    attempt.launches--;
    attempt.phase = "running";
    attempt.shot = flight.start(attempt.aim);
    attempt.trail = [attempt.aim];
    attempt.accumulator = 0;
    attempt.message = "Checkpoint 1 is active.";
    syncControls();
    onDraw();
  }

  function nextLevel() {
    if (index === trainingCount - 1) return campaignStart();
    return index === trialLevels.length - 1 ? trainingCount : index + 1;
  }

  function showResult(won, score, detail) {
    const stars = ui("result-stars");
    const last = index === trialLevels.length - 1;
    const school = index === trainingCount - 1;
    const following = sessions.get(trialLevels[nextLevel()].session);
    const newSession = following.id !== session().id && !school && !last;
    stars.innerHTML = won ? starsMarkup(score) : icon("reset");
    stars.setAttribute("aria-label", won ? `${score} of 3 stars` : "");
    ui("result-heading").textContent = !won ? "Out of launches" : last ? "Campaign cleared!" : school ? "Flight School cleared" : newSession ? "Session cleared!" : "Course cleared!";
    ui("result-detail").textContent = detail;
    ui("result-action").textContent = !won ? "Try again" : last ? "Replay campaign" : school ? "Enter campaign" : newSession ? `Enter ${following.name}` : "Next course";
    ui("trial-result").hidden = false;
    ui("result-action").focus({ preventScroll: true });
  }

  function endRun(won, reason = "") {
    attempt.paused = false;
    attempt.awaitingReverse = false;
    if (won) {
      attempt.phase = "won";
      const score = Math.max(1, 3 - (launches() - attempt.launches - 1));
      scores[index] = Math.max(scores[index], score);
      try {
        localStorage.setItem(progressKey, JSON.stringify({ training: scores.slice(0, trainingCount), campaign: scores.slice(trainingCount) }));
      } catch {
        // Keep this session's unlocks if the browser blocks storage.
      }
      syncCampaign();
      attempt.message = "All checkpoints cleared.";
      showResult(true, score, `All ${attempt.shot.gate} checkpoints in ${timePassed().toFixed(1)} seconds.`);
    } else {
      attempt.phase = attempt.launches ? "ready" : "lost";
      attempt.message = attempt.launches ? `${reason} Adjust your aim and relaunch.` : reason;
      if (attempt.launches) {
        const reversed = attempt.shot.sign < 0;
        attempt.shot = flight.start(attempt.aim);
        attempt.trail = [];
        if (reversed) onField();
      } else {
        showResult(false, 0, reason);
      }
    }
    syncControls();
  }

  const lossMessages = {
    hazard: "Particle hit a red hazard.",
    shutter: "Particle hit a closed shutter.",
    boundary: "Particle left the field.",
    time: "Time ran out.",
  };

  function update(elapsed) {
    if (inspecting() || attempt.phase !== "running" || attempt.paused) return;
    attempt.accumulator += elapsed;
    while (attempt.accumulator + 1e-8 >= flight.step && attempt.phase === "running" && !attempt.paused) {
      attempt.accumulator -= flight.step;
      const event = flight.advance(level(), field, attempt.shot);
      attempt.trail.push(attempt.shot.point);
      if (attempt.trail.length > 78) attempt.trail.shift();
      if (event === "clear") return endRun(true);
      if (lossMessages[event]) return endRun(false, lossMessages[event]);
      if (event === "reverse") {
        attempt.awaitingReverse = true;
        attempt.paused = true;
        attempt.accumulator = 0;
        attempt.message = `Checkpoint ${attempt.shot.gate} reached. Reverse to fly back.`;
        syncControls();
        ui("trial-flip").focus({ preventScroll: true });
      } else if (event === "gate") {
        attempt.message = `Checkpoint ${attempt.shot.gate + 1} is active.`;
        syncControls();
      }
    }
    syncTime();
  }

  function togglePause() {
    if (inspecting() || attempt.phase !== "running" || attempt.awaitingReverse) return;
    attempt.paused = !attempt.paused;
    syncControls();
    onDraw();
  }

  function flip() {
    if (inspecting() || !attempt.awaitingReverse) return;
    attempt.shot.sign = -1;
    attempt.awaitingReverse = false;
    attempt.paused = false;
    attempt.message = `Current reversed. Head back to checkpoint ${attempt.shot.gate + 1}.`;
    syncControls();
    onField();
  }

  function strokePath(context, points, pixel) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...pixel(...points[0]));
    for (let i = 1; i < points.length; i++) context.lineTo(...pixel(...points[i]));
    context.stroke();
  }

  function ring(context, x, y, radius, fill, stroke, weight = 1.5) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = stroke;
    context.lineWidth = weight;
    context.stroke();
  }

  function drawPreview(context, pixel) {
    if (!ui("trial-guide").checked) return;
    const plan = buildPreview(attempt.aim);
    const style = guideStyle();
    context.save();
    context.globalAlpha = style.opacity;
    context.setLineDash([3, style.gap]);
    context.strokeStyle = session().palette[4];
    context.lineWidth = style.width;
    strokePath(context, plan.path, pixel);
    context.setLineDash([]);
    if (lossMessages[plan.event]) {
      const [x, y] = pixel(...plan.path.at(-1));
      ring(context, x, y, 2.5, "#ff8ba4", "#ff8ba4");
    }
    context.restore();
  }

  function drawShutters(context, pixel, unit, time, shutters) {
    for (const shutter of shutters ?? []) {
      const center = flight.shutterCenter(shutter, time);
      const [x, top] = pixel(shutter.x, boundary);
      const [, bottom] = pixel(shutter.x, -boundary);
      const [, gapTop] = pixel(shutter.x, center + shutter.gap);
      const gapBottom = gapTop + 2 * shutter.gap * unit;
      context.fillStyle = "#ff498b24";
      context.fillRect(x - 5, top, 10, gapTop - top);
      context.fillRect(x - 5, gapBottom, 10, bottom - gapBottom);
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, gapTop);
      context.moveTo(x, gapBottom);
      context.lineTo(x, bottom);
      context.strokeStyle = "#ff7fa784";
      context.lineWidth = 2;
      context.stroke();
      context.strokeStyle = "#ffd1e1";
      context.beginPath();
      context.moveTo(x - 5, gapTop);
      context.lineTo(x + 5, gapTop);
      context.moveTo(x - 5, gapBottom);
      context.lineTo(x + 5, gapBottom);
      context.stroke();
    }
  }

  function draw(context, pixel, unit, aimPoint) {
    paintCourse(context, pixel, unit, level(), session(), attempt, aimPoint);
  }

  function paintCourse(context, pixel, unit, current, theme, run, aimPoint) {
    const [left, top] = pixel(-boundary, boundary);
    const size = boundary * 2 * unit;
    const [bright, middle, dark, gridColor, accent] = theme.palette;
    context.save();
    context.fillStyle = dark + "b9";
    context.beginPath();
    context.rect(0, 0, left * 2 + size, top * 2 + size);
    context.rect(left, top, size, size);
    context.fill("evenodd");
    context.strokeStyle = gridColor + "59";
    context.lineWidth = 1;
    context.strokeRect(left, top, size, size);
    context.strokeStyle = accent + "98";
    context.lineWidth = 1.5;
    for (const [x, y, dx, dy] of [[left, top, 1, 1], [left + size, top, -1, 1], [left, top + size, 1, -1], [left + size, top + size, -1, -1]]) {
      context.beginPath();
      context.moveTo(x + dx * 11, y);
      context.lineTo(x, y);
      context.lineTo(x, y + dy * 11);
      context.stroke();
    }

    const time = (run?.shot.tick ?? 0) * flight.step;
    drawShutters(context, pixel, unit, time, current.shutters);
    for (const [i, hazard] of current.hazards.entries()) {
      const [px, py] = pixel(...flight.position(hazard, current.sweepers?.[i], time).slice(0, 2));
      const radius = hazard[2] * unit;
      if (current.sweepers) {
        const [ax, ay] = pixel(...hazard.slice(0, 2));
        ring(context, ax, ay, 2, "#fcb19084", "#fcb19084");
        context.beginPath();
        context.moveTo(ax, ay);
        context.lineTo(px, py);
        context.strokeStyle = "#e3816680";
        context.stroke();
      }
      ring(context, px, py, radius, "#7f3e3a73", "#ff9381");
      const cross = Math.max(3, radius * 0.27);
      context.beginPath();
      context.moveTo(px - cross, py - cross);
      context.lineTo(px + cross, py + cross);
      context.moveTo(px + cross, py - cross);
      context.lineTo(px - cross, py + cross);
      context.stroke();
    }

    const ready = run?.phase === "ready";
    if (ready) drawPreview(context, pixel);
    current.gates.forEach((point, i) => {
      const motion = current.gateMotion?.[i];
      const [px, py] = pixel(...flight.position(point, motion, time));
      const physicsRadius = i === current.gates.length - 1 ? current.finalRadius ?? flight.gateRadius : current.gateRadius ?? flight.gateRadius;
      const actualRadius = physicsRadius * unit;
      const radius = Math.max(7, actualRadius);
      const done = i < (run?.shot.gate ?? 0);
      const active = i === run?.shot.gate;
      const deferred = current.reverseAt && i >= current.reverseAt && (run?.shot.sign ?? 1) > 0;
      const stroke = done ? "#79e9c9" : active ? accent : gridColor;
      if (motion) {
        const [ax, ay] = pixel(...point);
        context.beginPath();
        context.moveTo(ax, ay);
        context.lineTo(px, py);
        context.strokeStyle = gridColor + "80";
        context.lineWidth = 1;
        context.stroke();
        ring(context, ax, ay, 2, gridColor, gridColor);
      }
      if (active) ring(context, px, py, radius + 5, accent + "15", accent + "66", 1);
      if (deferred) context.setLineDash([3, 3]);
      ring(context, px, py, radius, middle + "ed", stroke, active ? 2 : 1.25);
      context.setLineDash([]);
      if (actualRadius < 7 && !done) {
        ring(context, px, py, Math.max(1.05, actualRadius), accent, accent, 0.5);
      }
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `700 ${Math.max(10, Math.min(18, radius * 0.85))}px system-ui, sans-serif`;
      context.fillStyle = stroke;
      context.fillText(done ? "✓" : String(i + 1), px, actualRadius < 7 && !done ? py - radius - 7 : py);
    });

    if (ready || !run) {
      const [px, py] = pixel(...current.start);
      const radius = launchRadius * unit;
      ring(context, px, py, radius + 4, accent + "0c", accent + "38");
      ring(context, px, py, radius, bright + "ab", accent, 1.75);
      if (ready) {
        const [ax, ay] = pixel(...run.aim);
        ring(context, ax, ay, 7, accent + "22", accent + "77");
        ring(context, ax, ay, 3.2, "#f0fff8", accent);
      }
      context.font = '650 10px ui-monospace, monospace';
      context.textAlign = "center";
      context.textBaseline = "top";
      context.fillStyle = accent;
      context.fillText("LAUNCH ZONE", px, py + radius + 8);
      if (ready && inPad(aimPoint)) {
        const [hx, hy] = pixel(...aimPoint);
        ring(context, hx, hy, 5, accent + "2a", accent + "aa");
      }
    }

    if (run?.trail.length) {
      const [px, py] = pixel(...run.shot.point);
      const [tx, ty] = pixel(...run.trail[0]);
      const tail = context.createLinearGradient(tx, ty, px, py);
      tail.addColorStop(0, accent + "08");
      tail.addColorStop(1, accent);
      context.strokeStyle = tail;
      context.lineWidth = 3;
      strokePath(context, run.trail, pixel);
      ring(context, px, py, 12, accent + "32", accent + "2f");
      ring(context, px, py, 4.5, "#effff8", accent);
    }
    context.restore();
  }

  function drawLockedField() {
    if (!inspecting() || lockedIndex === null) return;
    const course = trialLevels[lockedIndex];
    const theme = sessions.get(course.session);
    const canvas = ui("locked-field");
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const unit = Math.min(width, height) / 11.4;
    const pixel = (x, y) => [width / 2 + x * unit, height / 2 - y * unit];
    const [bright, , dark, grid, accent] = theme.palette;
    const background = context.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, width * 0.62);
    background.addColorStop(0, bright);
    background.addColorStop(1, dark);
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const vector = flight.compile(course);
    context.lineWidth = 0.85;
    for (let x = -boundary; x <= boundary; x++) {
      for (let y = -boundary; y <= boundary; y++) {
        const [px, py] = pixel(x, y);
        context.strokeStyle = grid + "26";
        context.strokeRect(px, py, unit, unit);
        const [u, v] = vector(x, y);
        const strength = Math.hypot(u, v);
        if (strength < 1e-8) continue;
        const length = Math.min(unit * 0.39, 3 + strength * 2.2);
        const dx = u / strength;
        const dy = -v / strength;
        const tipX = px + dx * length;
        const tipY = py + dy * length;
        context.strokeStyle = accent + "75";
        context.beginPath();
        context.moveTo(px - dx * length / 2, py - dy * length / 2);
        context.lineTo(tipX, tipY);
        context.lineTo(tipX - dx * 3 - dy * 2, tipY - dy * 3 + dx * 2);
        context.moveTo(tipX, tipY);
        context.lineTo(tipX - dx * 3 + dy * 2, tipY - dy * 3 - dx * 2);
        context.stroke();
      }
    }
    paintCourse(context, pixel, unit, course, theme);
  }

  function inspectLocked(next) {
    const course = trialLevels[next];
    if (inspecting() || !course || unlocked(next)) return;
    lockedIndex = next;
    const theme = sessions.get(course.session);
    const training = course.session === "training";
    lockedDialog.style.setProperty("--locked-accent", theme.palette[4]);
    ui("locked-course").textContent = `${theme.name} · ${chapterLabel(course)}`;
    ui("locked-title").textContent = course.name;
    ui("locked-state-label").textContent = training ? "Course locked" : "Chapter locked";
    ui("locked-requirement").textContent = `Clear ${chapterLabel(trialLevels[next - 1])} to unlock this ${training ? "course" : "chapter"}.`;
    ui("locked-description").textContent = course.brief;
    ui("locked-checkpoints").textContent = course.gates.length;
    ui("locked-time").textContent = `${course.time} s`;
    ui("locked-rate-stat").hidden = course.clearRate === undefined;
    ui("locked-rate").textContent = course.clearRate === undefined ? "" : `~${Math.round(course.clearRate)}%`;
    ui("locked-field").setAttribute("aria-label", `Still preview of the ${course.name} arena with ${course.gates.length} checkpoints`);
    lockedDialog.showModal();
    onDraw();
    drawLockedField();
  }

  ui("trial-sessions").innerHTML = campaignSessions.map((item) => `<button class="session-button" type="button" data-session-id="${item.id}" aria-pressed="false">
    ${icon(item.icon)}<span><small>${item.code}</small><strong>${item.name}</strong></span><i class="session-padlock" hidden>${icon("lock")}</i></button>`).join("");
  ui("trial-sessions").addEventListener("click", (event) => {
    const button = event.target.closest("[data-session-id]");
    if (!button || inspecting()) return;
    selectedSession = button.dataset.sessionId;
    syncCampaign();
  });
  ui("trial-reset").addEventListener("click", () => reset());
  ui("trial-pause").addEventListener("click", togglePause);
  ui("trial-flip").addEventListener("click", flip);
  ui("trial-guide").addEventListener("change", () => {
    if (attempt.phase === "ready") aim(attempt.aim);
    else onDraw();
  });
  ui("trial-launch").addEventListener("click", launch);
  ui("fine-aim-open").addEventListener("click", (event) => {
    if (inspecting() || attempt.phase !== "ready") event.preventDefault();
  });
  ui("aim-x").addEventListener("input", (event) => setFineAim(0, Number(event.target.value)));
  ui("aim-y").addEventListener("input", (event) => setFineAim(1, Number(event.target.value)));
  ui("aim-center").addEventListener("click", () => aim(level().start));
  ui("trial-levels").addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");
    if (!button || inspecting()) return;
    const next = Number(button.dataset.level);
    if (!unlocked(next)) return inspectLocked(next);
    reset(next);
    onEnterPlot();
  });
  ui("result-action").addEventListener("click", () => {
    if (inspecting()) return;
    reset(attempt.phase === "won" ? nextLevel() : index);
    onEnterPlot();
  });
  ui("locked-close").addEventListener("click", () => lockedDialog.close());
  ui("locked-back").addEventListener("click", () => lockedDialog.close());
  lockedDialog.addEventListener("close", () => {
    if (inspecting()) return;
    lockedIndex = null;
    onDraw();
  });
  new ResizeObserver(drawLockedField).observe(ui("locked-field"));

  return {
    reset, vector, update, draw, aim, nudge, launch, togglePause, flip,
    get level() { return level(); },
    get session() { return session(); },
    get sign() { return attempt.shot.sign; },
    get paused() { return attempt.paused; },
    get running() { return attempt.phase === "running"; },
    get inspecting() { return inspecting(); },
    get aimPoint() { return attempt.aim; },
  };
}
