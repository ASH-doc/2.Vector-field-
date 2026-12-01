"use strict";

const trialBoundary = 5;
const launchBudget = 3;
const progressKey = "field-lab-trials-v1";
const polar = (radius, degrees) => [radius * Math.cos(degrees * Math.PI / 180), radius * Math.sin(degrees * Math.PI / 180)];

const trialLevels = [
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

function createTrials({ onField, onDraw, onEnterPlot }) {
  const ui = (id) => document.getElementById(id);
  const markerRadius = 0.53;
  const launchRadius = 0.78;
  const svg = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  let scores = Array(trialLevels.length).fill(0);
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    if (Array.isArray(saved)) scores = scores.map((_, i) => Number.isInteger(saved[i]) && saved[i] >= 0 && saved[i] <= 3 ? saved[i] : 0);
  } catch {
    // The campaign remains playable when browser storage is unavailable.
  }

  let index = Math.min(scores.indexOf(0) === -1 ? 0 : scores.indexOf(0), trialLevels.length - 1);
  let field = trialLevels[index].equation.map(fieldMath.compile);
  let sign = 1;
  let attempt;
  let previewOrigin;
  let preview;
  let previewBlocked;
  let previewGates;
  let lastTime = "";

  const level = () => trialLevels[index];
  const unlocked = (i) => i === 0 || scores[i - 1] > 0;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const inPad = (point) => point && distance(point, level().start) <= launchRadius;
  const vector = (x, y) => [sign * field[0](x, y), sign * field[1](x, y)];
  const outOfBounds = ([x, y]) => Math.max(Math.abs(x), Math.abs(y)) > trialBoundary;
  const hitsHazard = (point) => level().hazards.some(([x, y, radius]) => distance(point, [x, y]) <= radius);

  function starsMarkup(count) {
    return Array.from({ length: 3 }, (_, i) => `<span class="${i < count ? "earned" : ""}">${svg("star")}</span>`).join("");
  }

  function syncCampaign() {
    ui("campaign-count").textContent = `${scores.filter(Boolean).length} / ${scores.length} cleared`;
    ui("star-count").textContent = `${scores.reduce((total, score) => total + score, 0)} / ${scores.length * 3}`;
    ui("campaign-track").innerHTML = scores.map((score) => `<span class="${score ? "filled" : ""}"></span>`).join("");
    ui("trial-levels").innerHTML = trialLevels.map((item, i) => {
      const locked = !unlocked(i);
      const award = locked ? svg("lock") : scores[i] ? starsMarkup(scores[i]) : "";
      const subtitle = item.field;
      const description = locked ? "locked" : scores[i] ? `${scores[i]} of 3 stars` : "available";
      return `<li><button class="level-button" type="button" data-level="${i}" aria-label="${item.name}, ${subtitle}, ${description}" ${i === index ? 'aria-current="step"' : ""} ${locked ? "disabled" : ""}>
        <span class="level-number">${String(i + 1).padStart(2, "0")}</span>
        <span class="level-title"><strong>${item.name}</strong><small>${subtitle}</small></span>
        <span class="level-award" aria-hidden="true">${award}</span>
      </button></li>`;
    }).join("");
  }

  function syncTime() {
    const time = Math.max(0, attempt.time);
    const text = time.toFixed(1) + " s";
    if (text !== lastTime) {
      ui("trial-time").textContent = text;
      lastTime = text;
    }
    ui("trial-time-bar").style.transform = `scaleX(${time / level().time})`;
    ui("trial-clock").classList.toggle("urgent", time < 3);
  }

  function syncControls() {
    const running = attempt.phase === "running";
    const ready = attempt.phase === "ready";
    ui("trial-gates").textContent = `${attempt.gate} / ${level().gates.length}`;
    ui("gate-track").innerHTML = level().gates.map((_, i) => `<span class="${i < attempt.gate ? "charged" : ""}"></span>`).join("");
    const lives = ui("trial-lives");
    lives.setAttribute("aria-label", `${attempt.launches} of ${launchBudget} launches left`);
    ui("launch-count").textContent = `${attempt.launches} left`;
    lives.innerHTML = Array.from({ length: launchBudget }, (_, i) => `<span class="${i < attempt.launches ? "charged" : ""}" aria-hidden="true"></span>`).join("");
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
    syncTime();
  }

  function reset(next = index) {
    if (!unlocked(next) || !trialLevels[next]) return;
    index = next;
    field = level().equation.map(fieldMath.compile);
    sign = 1;
    attempt = {
      phase: "ready",
      paused: false,
      awaitingReverse: false,
      launches: launchBudget,
      gate: 0,
      time: level().time,
      point: null,
      aim: level().start,
      trail: [],
      message: "Set your aim inside the launch ring, then launch.",
    };
    previewOrigin = null;
    ui("trial-result").hidden = true;
    ui("trial-brief").textContent = level().brief;
    ui("trial-course").innerHTML = `Course ${String(index + 1).padStart(2, "0")} <span></span> ${level().field}`;
    syncCampaign();
    syncControls();
    onField(true);
  }

  function aim(point) {
    if (attempt.phase !== "ready") return;
    if (!inPad(point)) {
      attempt.message = "Choose a point inside the launch ring.";
      syncControls();
      return;
    }
    attempt.aim = point;
    buildPreview(point);
    attempt.message = !ui("trial-guide").checked ? "Aim set. Ready to launch."
      : level().reverseAt && previewGates === level().reverseAt ? "Aim guide reaches the reversal point."
      : `Aim guide reaches ${previewGates} of ${level().gates.length} checkpoints.`;
    syncControls();
    onDraw();
  }

  function launch() {
    if (attempt.phase !== "ready") return;
    sign = 1;
    attempt.launches--;
    attempt.phase = "running";
    attempt.gate = 0;
    attempt.time = level().time;
    attempt.point = attempt.aim;
    attempt.trail = [attempt.aim];
    attempt.message = "Checkpoint 1 is active.";
    syncControls();
    onDraw();
  }

  function showResult(won, score, detail) {
    const stars = ui("result-stars");
    stars.innerHTML = won ? starsMarkup(score) : svg("reset");
    stars.setAttribute("aria-label", won ? `${score} of 3 stars` : "");
    ui("result-heading").textContent = won ? (index === trialLevels.length - 1 ? "Campaign cleared!" : "Level cleared!") : "Out of launches";
    ui("result-detail").textContent = detail;
    ui("result-action").textContent = won ? (index === trialLevels.length - 1 ? "Play again" : "Next level") : "Try again";
    ui("trial-result").hidden = false;
    ui("result-action").focus();
  }

  function endRun(won, reason = "") {
    attempt.paused = false;
    attempt.awaitingReverse = false;
    if (won) {
      attempt.phase = "won";
      const score = attempt.launches + 1;
      scores[index] = Math.max(scores[index], score);
      try {
        localStorage.setItem(progressKey, JSON.stringify(scores));
      } catch {
        // Keep this session's unlocks if the browser blocks storage.
      }
      syncCampaign();
      attempt.message = "All checkpoints cleared.";
      showResult(true, score, `All ${attempt.gate} checkpoints in ${(level().time - attempt.time).toFixed(1)} seconds.`);
    } else {
      attempt.phase = attempt.launches ? "ready" : "lost";
      attempt.message = attempt.launches ? `${reason} Adjust your aim and relaunch.` : reason;
      if (attempt.launches) {
        attempt.gate = 0;
        attempt.time = level().time;
        attempt.point = null;
        attempt.trail = [];
      } else {
        showResult(false, 0, reason);
      }
    }
    if (sign < 0) {
      sign = 1;
      onField();
    }
    syncControls();
  }

  function update(elapsed) {
    if (attempt.phase !== "running" || attempt.paused) return;
    const { gates, speed } = level();
    attempt.time -= elapsed;
    const next = fieldMath.step(...attempt.point, elapsed * speed, vector);
    attempt.trail.push(next);
    if (attempt.trail.length > 78) attempt.trail.shift();
    attempt.point = next;
    if (hitsHazard(next)) return endRun(false, "Particle hit a red zone.");
    if (outOfBounds(next)) return endRun(false, "Particle left the field.");
    if (attempt.time <= 0) return endRun(false, "Time ran out.");
    if (distance(next, gates[attempt.gate]) <= markerRadius) {
      attempt.gate++;
      if (attempt.gate === gates.length) return endRun(true);
      if (attempt.gate === level().reverseAt) {
        attempt.awaitingReverse = true;
        attempt.paused = true;
        attempt.message = "Checkpoint 2 reached. Reverse to fly back to checkpoint 3.";
      } else {
        attempt.message = `Checkpoint ${attempt.gate + 1} is active.`;
      }
      syncControls();
      if (attempt.awaitingReverse) ui("trial-flip").focus({ preventScroll: true });
    }
    syncTime();
  }

  function togglePause() {
    if (attempt.phase !== "running" || attempt.awaitingReverse) return;
    attempt.paused = !attempt.paused;
    syncControls();
    onDraw();
  }

  function flip() {
    if (!attempt.awaitingReverse) return;
    sign = -1;
    attempt.awaitingReverse = false;
    attempt.paused = false;
    attempt.message = "Current reversed. Head back to checkpoint 3.";
    syncControls();
    onField();
  }

  function buildPreview(point) {
    if (point === previewOrigin) return;
    const { gates, speed, reverseAt } = level();
    const dt = 0.035;
    previewOrigin = point;
    preview = [point];
    previewBlocked = false;
    previewGates = 0;
    for (let t = 0; t < (level().guideTime ?? 7); t += dt) {
      point = fieldMath.step(...point, speed * dt, vector);
      if (outOfBounds(point) || hitsHazard(point)) {
        previewBlocked = true;
        break;
      }
      preview.push(point);
      if (distance(point, gates[previewGates]) <= markerRadius) previewGates++;
      if (previewGates === gates.length || previewGates === reverseAt) break;
    }
  }

  function drawPreview(context, pixel) {
    if (!ui("trial-guide").checked) return;
    buildPreview(attempt.aim);
    context.setLineDash([3, 5]);
    context.strokeStyle = "#c5e0babd";
    context.lineWidth = 1.65;
    strokePath(context, preview, pixel);
    context.setLineDash([]);
    if (previewBlocked) {
      const [x, y] = pixel(...preview[preview.length - 1]);
      ring(context, x, y, 3, "#ff8ba4", "#ff8ba4");
    }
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

  function draw(context, pixel, unit, aimPoint) {
    const [left, top] = pixel(-trialBoundary, trialBoundary);
    const size = trialBoundary * 2 * unit;
    context.save();
    context.fillStyle = "#0b1115a6";
    context.beginPath();
    context.rect(0, 0, left * 2 + size, top * 2 + size);
    context.rect(left, top, size, size);
    context.fill("evenodd");
    context.strokeStyle = "#7aac9c49";
    context.lineWidth = 1;
    context.strokeRect(left, top, size, size);
    context.strokeStyle = "#80b9a98c";
    context.lineWidth = 1.5;
    for (const [x, y, dx, dy] of [[left, top, 1, 1], [left + size, top, -1, 1], [left, top + size, 1, -1], [left + size, top + size, -1, -1]]) {
      context.beginPath();
      context.moveTo(x + dx * 11, y);
      context.lineTo(x, y);
      context.lineTo(x, y + dy * 11);
      context.stroke();
    }

    for (const [x, y, radius] of level().hazards) {
      const [px, py] = pixel(x, y);
      ring(context, px, py, radius * unit, "#7f3e3a73", "#ff8d81");
      const size = Math.max(3, radius * unit * 0.27);
      context.beginPath();
      context.moveTo(px - size, py - size);
      context.lineTo(px + size, py + size);
      context.moveTo(px + size, py - size);
      context.lineTo(px - size, py + size);
      context.stroke();
    }

    const ready = attempt.phase === "ready";
    if (ready) drawPreview(context, pixel);
    level().gates.forEach((point, i) => {
      const [px, py] = pixel(...point);
      const radius = markerRadius * unit;
      const done = i < attempt.gate;
      const active = i === attempt.gate;
      const stroke = done ? "#79e9c9" : active ? "#e5f99b" : "#9cbbb8";
      if (active) {
        ring(context, px, py, radius + 6, "#e0f78516", "#daff7d69", 1);
      }
      ring(context, px, py, radius, done ? "#153d3bf0" : active ? "#3a4325ed" : "#16282de9", stroke, active ? 2 : 1.3);
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `700 ${Math.max(11, Math.min(18, radius))}px system-ui, sans-serif`;
      context.fillStyle = stroke;
      context.fillText(done ? "✓" : String(i + 1), px, py);
    });

    if (ready) {
      const [px, py] = pixel(...level().start);
      const radius = launchRadius * unit;
      ring(context, px, py, radius + 4, "#61f5d411", "#77f6d54d");
      ring(context, px, py, radius, "#123232b5", "#80e9c8", 1.8);
      const [ax, ay] = pixel(...attempt.aim);
      ring(context, ax, ay, 7, "#7bf9cd22", "#9affd877");
      ring(context, ax, ay, 3.2, "#c8ffe7", "#82f8cf");
      context.font = '650 10px ui-monospace, monospace';
      context.textAlign = "center";
      context.textBaseline = "top";
      context.fillStyle = "#b6f0dc";
      context.fillText("LAUNCH ZONE", px, py + radius + 8);
      if (inPad(aimPoint)) {
        const [hx, hy] = pixel(...aimPoint);
        ring(context, hx, hy, 5, "#78f7d22a", "#7af7d1aa");
      }
    }

    if (attempt.point) {
      const [px, py] = pixel(...attempt.point);
      const [tx, ty] = pixel(...attempt.trail[0]);
      const tail = context.createLinearGradient(tx, ty, px, py);
      tail.addColorStop(0, "#72ffd506");
      tail.addColorStop(1, "#a2ffe4");
      context.strokeStyle = tail;
      context.lineWidth = 3;
      strokePath(context, attempt.trail, pixel);
      ring(context, px, py, 12, "#81ffdc32", "#9bffe22f");
      ring(context, px, py, 4.5, "#effff8", "#aeffe6");
    }
    context.restore();
  }

  ui("trial-reset").addEventListener("click", () => reset());
  ui("trial-pause").addEventListener("click", togglePause);
  ui("trial-flip").addEventListener("click", flip);
  ui("trial-guide").addEventListener("change", () => {
    if (attempt.phase === "ready") aim(attempt.aim);
    else onDraw();
  });
  ui("trial-launch").addEventListener("click", launch);
  ui("trial-levels").addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");
    if (button && !button.disabled) {
      reset(Number(button.dataset.level));
      onEnterPlot();
    }
  });
  ui("result-action").addEventListener("click", () => {
    reset(attempt.phase === "won" ? (index + 1) % trialLevels.length : index);
    onEnterPlot();
  });

  return {
    reset, vector, update, draw, aim, launch, togglePause, flip,
    get level() { return level(); },
    get sign() { return sign; },
    get paused() { return attempt.paused; },
    get running() { return attempt.phase === "running"; },
    get aimPoint() { return attempt.aim; },
  };
}
