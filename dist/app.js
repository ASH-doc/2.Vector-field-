"use strict";

const $ = (id) => document.getElementById(id);
const plot = $("plot");
const fieldCanvas = $("field");
const gridCanvas = $("grid");
const ink = fieldCanvas.getContext("2d");
const paper = gridCanvas.getContext("2d");
const inputs = [$("component-x"), $("component-y")];
const presetButtons = [...document.querySelectorAll("[data-preset]")];
const constructionButtons = [...document.querySelectorAll("[data-construction]")];
const layerButtons = [...document.querySelectorAll("[data-layer]")];
const scalarInput = $("scalar-field");

const presets = {
  vortex: ["-y", "x"],
  saddle: ["x", "-y"],
  source: ["x", "y"],
  sink: ["-x", "-y"],
  wave: ["1", "sin(x)"],
  uniform: ["1", "0"],
  shear: ["y", "0"],
  spiral: ["-y - 0.22x", "x - 0.22y"],
  dipole: ["(y^2 - x^2)/(x^2 + y^2)^2", "-2xy/(x^2 + y^2)^2"],
  well: ["-0.5*(x^2 + y^2)"],
  gyres: ["sin(x)*sin(y)"],
};
const scalarPresets = { well: "gradient", gyres: "stream" };
const customEquations = {
  components: ["sin(y)", "cos(x)"],
  gradient: ["0.5*(x^2 + y^2)"],
  stream: ["0.5*(x^2 + y^2)"],
};
const drafts = {
  components: { equation: presets.vortex, preset: "vortex" },
  gradient: { equation: customEquations.gradient, preset: "custom" },
  stream: { equation: customEquations.stream, preset: "custom" },
};

const state = {
  preset: "vortex",
  equation: presets.vortex,
  field: fieldMath.fromComponents(presets.vortex.map(fieldMath.compile)),
  construction: "components",
  layer: "vectors",
  normalize: false,
  zeroLines: false,
  density: Number($("density").value),
  scale: Number($("scale").value),
  coloring: $("coloring").checked,
  streamlines: $("streamlines").checked,
  playing: !matchMedia("(prefers-reduced-motion: reduce)").matches,
  zoom: 1,
};
const trialView = { scale: 0.84, coloring: true, streamlines: true, zoom: 1 };
let mode = "trials";
const inTrials = () => mode === "trials";
const displaySettings = () => inTrials() ? trialView : state;
const trials = createTrials({
  onField: syncTrialField,
  onDraw: () => { syncAnimation(); drawMotion(); },
  onEnterPlot: focusTrial,
});
let editorConstruction = "components";
let view;
let maxMagnitude = 1;
let seeds = [];
let particles = [];
let pointer = null;
let frame = 0;
let lastFrame = 0;
let toastTimeout;
let streamlinePaths = null;
let nullclinePaths = null;
const heatmaps = new Map();
const paletteStops = [0, 0.33, 0.65, 1];
const sandboxColors = campaignSessions[0].colors;

function format(value, digits = 2) {
  if (!Number.isFinite(value)) return "—";
  if (Math.abs(value) >= 1e4 || (value !== 0 && Math.abs(value) < 0.005)) return value.toExponential(1);
  return value.toFixed(digits).replace(/\.?0+$/, "").replace(/^−?0$|^-0$/, "0").replace("-", "−");
}

function vector(x, y) {
  return inTrials() ? trials.vector(x, y) : state.field(x, y);
}

function unitVector(x, y) {
  const [vx, vy] = vector(x, y);
  const magnitude = Math.hypot(vx, vy);
  return Number.isFinite(magnitude) && magnitude > 1e-10 ? [vx / magnitude, vy / magnitude] : [0, 0];
}

function pixel(x, y) {
  return [view.width / 2 + x * view.unit, view.height / 2 - y * view.unit];
}

function world(x, y) {
  return [(x - view.width / 2) / view.unit, (view.height / 2 - y) / view.unit];
}

function withinView(x, y, margin = 0) {
  return Math.abs(x) <= view.xMax + margin && Math.abs(y) <= view.yMax + margin;
}

function color(magnitude, alpha = 1) {
  if (!displaySettings().coloring) return `rgba(123, 194, 245, ${alpha})`;
  const fraction = Math.min(1, magnitude / (maxMagnitude || 1));
  const upper = Math.max(1, paletteStops.findIndex((stop) => fraction <= stop));
  const colors = inTrials() ? trials.session.colors : sandboxColors;
  const end = paletteStops[upper];
  const start = paletteStops[upper - 1];
  const to = colors[upper];
  const from = colors[upper - 1];
  const mix = (fraction - start) / (end - start);
  const rgb = from.map((value, i) => Math.round(value + (to[i] - value) * mix));
  return `rgba(${rgb.join(", ")}, ${alpha})`;
}

function sampleMagnitude() {
  let maximum = 0;
  for (let col = 0; col <= 32; col++) {
    for (let row = 0; row <= 24; row++) {
      const x = view.xMax * (col / 16 - 1);
      const y = view.yMax * (row / 12 - 1);
      const magnitude = Math.hypot(...vector(x, y));
      if (Number.isFinite(magnitude)) maximum = Math.max(maximum, magnitude);
    }
  }
  maxMagnitude = maximum;
}

function syncLegend(heat) {
  const definition = sandboxLayers.modes[inTrials() ? "vectors" : state.layer];
  const limit = heat?.limit ?? maxMagnitude;
  const colors = definition.palette ?? (inTrials() ? trials.session.colors : sandboxColors);
  const stops = definition.palette ? colors.map((_, i) => i / (colors.length - 1)) : paletteStops;
  $("legend").hidden = !heat && !displaySettings().coloring;
  $("legend-name").textContent = definition.name;
  $("legend-symbol").textContent = definition.symbol;
  $("legend-min").textContent = definition.signed ? format(-limit, 2) : "0";
  $("legend-zero").hidden = !definition.signed || limit === 0;
  $("legend-max").textContent = format(limit, 2);
  $("legend").querySelector(".gradient").style.background = `linear-gradient(90deg, ${colors.map((rgb, i) => `rgb(${rgb.join(", ")}) ${stops[i] * 100}%`).join(", ")})`;
}

function drawGrid(heat) {
  const { width, height, unit } = view;
  paper.lineWidth = 1;
  paper.lineCap = "butt";
  const [bright, middle, dark, grid] = inTrials() ? trials.session.palette : campaignSessions[0].palette;
  const background = paper.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) * 0.55);
  background.addColorStop(0, bright);
  background.addColorStop(0.54, middle);
  background.addColorStop(1, dark);
  paper.fillStyle = background;
  paper.fillRect(0, 0, width, height);
  if (heat) {
    paper.save();
    paper.globalAlpha = 0.76;
    paper.imageSmoothingEnabled = true;
    paper.drawImage(heat.canvas, 0, 0, width, height);
    paper.restore();
  }

  const { zoom } = displaySettings();
  const step = zoom > 2.2 ? 0.25 : zoom > 1.5 ? 0.5 : zoom < 0.74 ? 2 : 1;
  const labelStep = step * (unit * step < 65 ? 2 : 1);
  paper.font = '12px "SFMono-Regular", Consolas, monospace';
  paper.textBaseline = "middle";

  for (let i = Math.ceil(-view.xMax / step); i * step <= view.xMax; i++) {
    if (!i) continue;
    const x = i * step;
    const [px] = pixel(x, 0);
    drawLine(px, 0, px, height, grid + "31");
    if (x % labelStep === 0 && px > 15 && px < width - 18) {
      paper.fillStyle = "#8194b2";
      paper.textAlign = "center";
      paper.fillText(format(x), px, height / 2 + 15);
    }
  }

  for (let i = Math.ceil(-view.yMax / step); i * step <= view.yMax; i++) {
    if (!i) continue;
    const y = i * step;
    const [, py] = pixel(0, y);
    drawLine(0, py, width, py, grid + "31");
    if (y % labelStep === 0 && py > 17 && py < height - 12) {
      paper.fillStyle = "#8194b2";
      paper.textAlign = "right";
      paper.fillText(format(y), width / 2 - 9, py);
    }
  }

  drawLine(width / 2, 0, width / 2, height, grid + "88");
  drawLine(0, height / 2, width, height / 2, grid + "88");
  paper.fillStyle = "#a9bedb";
  paper.textAlign = "left";
  paper.fillText("y", width / 2 + 10, 14);
  paper.fillText("0", width / 2 + 8, height / 2 + 15);
  paper.textAlign = "right";
  paper.fillText("x", width - 11, height / 2 - 10);
}

function drawLine(x1, y1, x2, y2, stroke) {
  paper.strokeStyle = stroke;
  paper.beginPath();
  paper.moveTo(x1, y1);
  paper.lineTo(x2, y2);
  paper.stroke();
}

function traceDirection(origin, direction) {
  const points = [];
  let [x, y] = origin;
  const distance = 4.5 / view.unit;
  const steps = Math.ceil(Math.hypot(view.width, view.height) * 2 / 4.5);
  for (let i = 0; i < steps; i++) {
    const next = fieldMath.step(x, y, direction * distance, unitVector);
    const change = Math.hypot(next[0] - x, next[1] - y);
    if (change < distance * 0.08 || !withinView(...next, distance * 2)) break;
    [x, y] = next;
    if (i >= 7 && Math.hypot(x - origin[0], y - origin[1]) < distance * 0.83) {
      points.push(origin);
      return { points, closed: true };
    }
    points.push(next);
  }
  return { points, closed: false };
}

function trace(origin) {
  const forward = traceDirection(origin, 1);
  if (forward.closed) return [origin, ...forward.points];
  const backward = traceDirection(origin, -1);
  return [...backward.points.reverse(), origin, ...forward.points];
}

function makeStreamlinePaths() {
  const { width, height } = view;
  const spacing = Math.max(19, Math.min(36, width / 26));
  const cellSize = spacing / 2;
  const marks = new Map();
  const candidates = [];
  const paths = new Map();
  for (let x = spacing; x < width / 2; x += spacing) {
    candidates.push([width / 2 + x, height / 2], [width / 2 - x, height / 2]);
  }
  for (let y = spacing; y < height; y += spacing) {
    for (let x = spacing; x < width; x += spacing) candidates.push([x, y]);
  }
  const key = (x, y) => `${x},${y}`;
  function marked(px, py) {
    const col = Math.floor(px / cellSize);
    const row = Math.floor(py / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const points = marks.get(key(col + dx, row + dy)) ?? [];
        if (points.some(([x, y]) => Math.hypot(px - x, py - y) < spacing * 0.70)) return true;
      }
    }
    return false;
  }
  for (const [px, py] of candidates) {
    if (marked(px, py)) continue;
    const points = trace(world(px, py));
    if (points.length < 5) continue;
    for (let i = 0; i < points.length; i++) {
      const [x, y] = pixel(...points[i]);
      const cell = key(Math.floor(x / cellSize), Math.floor(y / cellSize));
      if (!marks.has(cell)) marks.set(cell, []);
      marks.get(cell).push([x, y]);
      if (i > 0) {
        const [prevX, prevY] = pixel(...points[i - 1]);
        const magnitude = Math.hypot(...vector(...points[i]));
        if (!Number.isFinite(magnitude)) continue;
        const band = Math.round(Math.min(1, magnitude / (maxMagnitude || 1)) * 28);
        if (!paths.has(band)) paths.set(band, new Path2D());
        const path = paths.get(band);
        path.moveTo(prevX, prevY);
        path.lineTo(x, y);
      }
    }
  }
  return paths;
}

function drawStreamlines() {
  streamlinePaths ??= makeStreamlinePaths();
  paper.lineWidth = 0.95;
  paper.lineCap = "round";
  for (const [band, path] of streamlinePaths) {
    paper.strokeStyle = color(band / 28 * maxMagnitude, inTrials() ? 0.17 : 0.25);
    paper.stroke(path);
  }
}

function drawArrows() {
  const { density, scale, normalize } = displaySettings();
  const gap = inTrials() ? view.unit * 0.84 : view.width / density;
  const step = gap / view.unit;
  const cols = Math.floor((view.width / 2 - 9) / gap);
  const rows = Math.floor((view.height / 2 - 9) / gap);
  paper.lineWidth = Math.max(0.9, Math.min(1.48, gap / 23));
  paper.lineCap = "round";
  paper.lineJoin = "round";
  for (let col = -cols; col <= cols; col++) {
    for (let row = -rows; row <= rows; row++) {
      const x = col * step;
      const y = row * step;
      const [vx, vy] = vector(x, y);
      const magnitude = Math.hypot(vx, vy);
      if (!Number.isFinite(magnitude)) continue;
      const [px, py] = pixel(x, y);
      if (magnitude < 1e-10) {
        paper.fillStyle = color(0, 0.78);
        paper.beginPath();
        paper.arc(px, py, 1.6, 0, Math.PI * 2);
        paper.fill();
        continue;
      }
      const dx = vx / magnitude;
      const dy = -vy / magnitude;
      const fraction = Math.min(1, magnitude / (maxMagnitude || 1));
      const relativeLength = normalize ? 0.62 : 0.25 + 0.58 * Math.sqrt(fraction);
      const length = Math.min(1.12, relativeLength * scale) * gap;
      const head = Math.min(6, length * 0.34);
      const tipX = px + dx * length * 0.55;
      const tipY = py + dy * length * 0.55;
      paper.strokeStyle = color(magnitude, inTrials() ? 0.68 : state.layer === "vectors" ? 0.93 : 0.6);
      paper.beginPath();
      paper.moveTo(px - dx * length * 0.45, py - dy * length * 0.45);
      paper.lineTo(tipX, tipY);
      paper.moveTo(tipX - dx * head - dy * head * 0.59, tipY - dy * head + dx * head * 0.59);
      paper.lineTo(tipX, tipY);
      paper.lineTo(tipX - dx * head + dy * head * 0.59, tipY - dy * head - dx * head * 0.59);
      paper.stroke();
    }
  }
}

function redrawPlot({ resample = false, retrace = false } = {}) {
  if (!view) return;
  if (resample) {
    sampleMagnitude();
    heatmaps.clear();
    nullclinePaths = null;
  }
  if (retrace) streamlinePaths = null;
  const layer = inTrials() ? "vectors" : state.layer;
  if (layer !== "vectors" && !heatmaps.has(layer)) {
    heatmaps.set(layer, sandboxLayers.heatmap(layer, state.field, view));
  }
  const heat = heatmaps.get(layer);
  drawGrid(heat);
  if (displaySettings().streamlines) drawStreamlines();
  drawArrows();

  const showZeros = !inTrials() && state.zeroLines;
  $("zero-key").hidden = !showZeros;
  if (showZeros) {
    nullclinePaths ??= sandboxLayers.contours(state.field, view);
    paper.save();
    paper.lineWidth = 1.65;
    paper.setLineDash([6, 4]);
    nullclinePaths.forEach((path, i) => {
      paper.strokeStyle = sandboxLayers.contourColors[i];
      paper.stroke(path);
    });
    paper.restore();
  }
  if (!inTrials() && retrace && state.streamlines) {
    for (const seed of seeds) seed.line = seedPath(seed.origin);
  }
  syncLegend(heat);
  updateReadout();
  drawMotion();
}

function setView() {
  const width = plot.clientWidth;
  const height = plot.clientHeight;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  if (!width || !height) return;
  const unit = inTrials() ? Math.min(width, height) / 11.1 : Math.min(width / 16, height / 9.5) * state.zoom;
  view = { width, height, unit, xMax: width / unit / 2, yMax: height / unit / 2 };
  for (const [canvas, context] of [[gridCanvas, paper], [fieldCanvas, ink]]) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  if (pointer && !withinView(...pointer)) pointer = null;
  if (!inTrials() && !particles.length) resetAmbient();
  redrawPlot({ resample: true, retrace: true });
}

function makeParticle() {
  return {
    point: [(Math.random() * 2 - 1) * view.xMax, (Math.random() * 2 - 1) * view.yMax],
    trail: [],
    life: 3 + Math.random() * 5,
  };
}

function resetAmbient() {
  if (view) particles = Array.from({ length: 46 }, makeParticle);
}

function nextParticlePoint([x, y], elapsed) {
  const magnitude = Math.hypot(...vector(x, y));
  if (!Number.isFinite(magnitude)) return [NaN, NaN];
  const speed = elapsed * 2.8 / (maxMagnitude || 1);
  const safeTime = Math.min(speed, 0.18 / Math.max(magnitude, 1e-10));
  return fieldMath.step(x, y, safeTime, vector);
}

function advance(particle, elapsed, length) {
  const next = nextParticlePoint(particle.point, elapsed);
  if (!withinView(...next, 0.12)) return false;
  if (Math.hypot(next[0] - particle.point[0], next[1] - particle.point[1]) > 0.0001) {
    particle.trail.push(particle.point);
    if (particle.trail.length > length) particle.trail.shift();
  }
  particle.point = next;
  return true;
}

function drawPath(context, points) {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(...pixel(...points[0]));
  for (let i = 1; i < points.length; i++) context.lineTo(...pixel(...points[i]));
  context.stroke();
}

function seedPath(origin) {
  const points = trace(origin);
  const path = new Path2D();
  path.moveTo(...pixel(...points[0]));
  for (let i = 1; i < points.length; i++) path.lineTo(...pixel(...points[i]));
  return path;
}

function drawParticle(particle, userPlaced) {
  const [px, py] = pixel(...particle.point);
  const magnitude = Math.hypot(...vector(...particle.point));
  if (!Number.isFinite(magnitude)) return;
  const trail = particle.trail;
  if (trail.length) {
    const [startX, startY] = pixel(...trail[0]);
    if (Math.hypot(startX - px, startY - py) > 0.2) {
      const fade = ink.createLinearGradient(startX, startY, px, py);
      fade.addColorStop(0, "transparent");
      fade.addColorStop(1, color(magnitude, userPlaced ? 0.95 : 0.64));
      ink.strokeStyle = fade;
      ink.lineWidth = userPlaced ? 2.5 : 1.4;
      drawPath(ink, [...trail, particle.point]);
    }
  }
  ink.fillStyle = userPlaced ? "#eaffff" : color(magnitude, 0.88);
  ink.beginPath();
  ink.arc(px, py, userPlaced ? 3.2 : 1.8, 0, Math.PI * 2);
  ink.fill();
}

function drawMotion() {
  if (!view) return;
  ink.clearRect(0, 0, view.width, view.height);
  ink.lineCap = "round";
  ink.lineJoin = "round";

  if (inTrials()) {
    trials.draw(ink, pixel, view.unit, pointer);
    return;
  }

  for (const particle of particles) drawParticle(particle, false);
  for (const seed of seeds) {
    if (state.streamlines && seed.line) {
      ink.strokeStyle = "#a0eaff90";
      ink.lineWidth = 1.4;
      ink.stroke(seed.line);
    }
    const [px, py] = pixel(...seed.origin);
    ink.beginPath();
    ink.arc(px, py, 5, 0, Math.PI * 2);
    ink.strokeStyle = "#a5ebff";
    ink.lineWidth = 1.3;
    ink.stroke();
    if (seed.active) drawParticle(seed, true);
  }
  if (pointer) {
    const [px, py] = pixel(...pointer);
    ink.beginPath();
    ink.moveTo(px - 6, py);
    ink.lineTo(px + 6, py);
    ink.moveTo(px, py - 6);
    ink.lineTo(px, py + 6);
    ink.strokeStyle = "#f0f9ff";
    ink.lineWidth = 1.15;
    ink.stroke();
  }
}

function animate(time) {
  const elapsed = lastFrame ? Math.min((time - lastFrame) / 1000, 0.04) : 0;
  lastFrame = time;
  if (elapsed && view) {
    if (inTrials()) trials.update(elapsed);
    else {
      for (let i = 0; i < particles.length; i++) {
        const particle = particles[i];
        particle.life -= elapsed;
        if (particle.life <= 0 || !advance(particle, elapsed, 20)) particles[i] = makeParticle();
      }
      for (const seed of seeds) {
        if (seed.active) seed.active = advance(seed, elapsed, 36);
      }
    }
    drawMotion();
  }
  frame = 0;
  syncAnimation();
}

function syncAnimation() {
  const shouldAnimate = inTrials() ? trials.running && !trials.paused && !trials.inspecting : state.playing;
  if (shouldAnimate && !frame) frame = requestAnimationFrame(animate);
  if (!shouldAnimate) {
    cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = 0;
  }
}

function syncPlay() {
  const label = state.playing ? "Pause" : "Play";
  $("play").querySelector("span").textContent = label;
  $("play").querySelector("use").setAttribute("href", state.playing ? "#i-pause" : "#i-play");
  syncAnimation();
}

function updateReadout() {
  const inspect = $("inspect");
  inspect.hidden = inTrials() || !pointer;
  if (inspect.hidden) return;
  const [vx, vy] = vector(...pointer);
  const magnitude = Math.hypot(vx, vy);
  $("inspect-point").textContent = `(${pointer.map((n) => format(n)).join(", ")})`;
  $("inspect-vector").textContent = Number.isFinite(magnitude) ? `F = ⟨${format(vx)}, ${format(vy)}⟩` : "F is undefined";
  $("inspect-mag").textContent = `|F| = ${format(magnitude)}`;
  const value = Number.isFinite(magnitude) ? fieldMath.variation(state.field, ...pointer) : {};
  const derivative = (n) => Number.isFinite(n) ? format(Math.abs(n) < 1e-7 ? 0 : n) : "—";
  $("inspect-div").textContent = `∇·F ≈ ${derivative(value.divergence)}`;
  $("inspect-curl").textContent = `(∇×F)z ≈ ${derivative(value.curl)}`;
  const [px, py] = pixel(...pointer);
  const width = inspect.offsetWidth;
  const height = inspect.offsetHeight;
  inspect.style.left = `${Math.max(4, Math.min(view.width - width - 4, px + (px + width + 15 > view.width ? -width - 13 : 13)))}px`;
  inspect.style.top = `${Math.max(4, py > height + 12 ? py - height - 11 : py + 12)}px`;
}

function setPointer(point) {
  pointer = point;
  updateReadout();
  if (inTrials() || !state.playing) drawMotion();
}

function seedCount() {
  $("seed-count").textContent = `${seeds.length} ${seeds.length === 1 ? "seed" : "seeds"}`;
  $("clear").disabled = seeds.length === 0;
}

function dropSeed(point) {
  if (!withinView(...point)) return;
  const seed = { origin: point, point, active: true, trail: [] };
  if (state.streamlines) seed.line = seedPath(point);
  seeds.push(seed);
  if (seeds.length > 60) seeds.shift();
  seedCount();
  drawMotion();
}

function activatePreset(preset) {
  state.preset = preset;
  for (const button of presetButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.preset === preset));
  }
}

function sandboxFormula() {
  const equation = state.equation.join(", ").replaceAll("-", "−");
  if (state.construction === "gradient") return `F = ∇φ · φ = ${equation}`;
  if (state.construction === "stream") return `F = J∇ψ · ψ = ${equation}`;
  return `F(x, y) = ⟨${equation}⟩`;
}

function editorInputs() {
  return editorConstruction === "components" ? inputs : [scalarInput];
}

function applyEquation(preset) {
  const activeInputs = editorInputs();
  const expressions = activeInputs.map((input) => input.value.trim());
  const problems = [];
  const compiled = expressions.map((expression, i) => {
    try {
      const component = fieldMath.compile(expression);
      activeInputs[i].removeAttribute("aria-invalid");
      return component;
    } catch (error) {
      activeInputs[i].setAttribute("aria-invalid", "true");
      const label = editorConstruction === "components" ? (i === 0 ? "Fₓ" : "Fᵧ") : editorConstruction === "gradient" ? "φ" : "ψ";
      problems.push(`${label} · ${error.message}`);
      return null;
    }
  });
  const error = $("error");
  error.hidden = problems.length === 0;
  $("export").disabled = problems.length > 0;
  if (problems.length) {
    error.textContent = `${problems.join(" ")} Showing the last valid field.`;
    for (const button of presetButtons) button.setAttribute("aria-pressed", "false");
    return;
  }
  activatePreset(preset);
  if (preset === "custom") customEquations[editorConstruction] = expressions;
  drafts[editorConstruction] = { equation: expressions, preset };
  state.equation = expressions;
  state.construction = editorConstruction;
  state.field = editorConstruction === "components" ? fieldMath.fromComponents(compiled)
    : fieldMath.fromScalar(compiled[0], editorConstruction === "stream");
  setEquationPill(sandboxFormula());
  resetAmbient();
  for (const seed of seeds) Object.assign(seed, { point: seed.origin, trail: [], active: true });
  redrawPlot({ resample: true, retrace: true });
}

function selectConstruction(construction, { equation, preset } = drafts[construction]) {
  editorConstruction = construction;
  $("component-editor").hidden = construction !== "components";
  $("scalar-editor").hidden = construction === "components";
  $("scalar-label").textContent = construction === "gradient" ? "φ(x, y)" : "ψ(x, y)";
  for (const button of constructionButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.construction === construction));
  }
  editorInputs().forEach((input, i) => { input.value = equation[i]; });
  applyEquation(preset);
}

function setZoom(zoom) {
  state.zoom = Math.max(0.5, Math.min(4, zoom));
  $("zoom-in").disabled = state.zoom >= 4;
  $("zoom-out").disabled = state.zoom <= 0.5;
  particles = [];
  setView();
}

function bindRange(id, label) {
  const input = $(id);
  function update() {
    const value = Number(input.value);
    state[id] = value;
    $(`${id}-value`).textContent = label(value);
    const fill = (value - Number(input.min)) / (Number(input.max) - Number(input.min));
    input.style.setProperty("--fill", `${fill * 100}%`);
  }
  update();
  input.addEventListener("input", () => {
    update();
    redrawPlot();
  });
}

function exportSettings() {
  const data = {
    version: 1,
    equation: state.construction === "components" ? { x: state.equation[0], y: state.equation[1] }
      : { type: state.construction, scalar: state.equation[0] },
    preset: state.preset,
    view: {
      arrowDensity: state.density,
      vectorScale: state.scale,
      magnitudeColoring: state.coloring,
      streamlines: state.streamlines,
      overlay: state.layer,
      normalizedArrows: state.normalize,
      nullclines: state.zeroLines,
      zoom: state.zoom,
      playing: state.playing,
      bounds: { x: [-view.xMax, view.xMax], y: [-view.yMax, view.yMax] },
    },
    seeds: seeds.map(({ origin: [x, y] }) => ({ x, y })),
  };
  const settings = JSON.stringify(data, null, 2) + "\n";
  if (navigator.userAgent.includes(" FieldLabAndroid/")) {
    window.location.href = `fieldlab://export?settings=${encodeURIComponent(settings)}`;
    return;
  }
  const url = URL.createObjectURL(new Blob([settings], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "field-lab-settings.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $("toast").hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $("toast").hidden = true; }, 2500);
}

function pointerWorld(event) {
  const rect = fieldCanvas.getBoundingClientRect();
  return world(event.clientX - rect.left, event.clientY - rect.top);
}

function setEquationPill(equation) {
  $("equation").textContent = equation;
  $("equation").title = equation;
}

function focusTrial() {
  const header = $("plot-heading");
  const { top, bottom } = header.getBoundingClientRect();
  if (top < 0 || bottom > innerHeight) header.scrollIntoView({ block: "start" });
  fieldCanvas.focus({ preventScroll: true });
}

function syncTrialField(resetAim = false) {
  if (!inTrials()) return;
  if (resetAim) pointer = null;
  $("plot-name").textContent = trials.level.name;
  const formula = trials.level.equation.join(", ").replaceAll("-", "−");
  setEquationPill(`F(x, y) = ${trials.sign < 0 ? "−" : ""}⟨${formula}⟩`);
  if (resetAim) setView();
  else redrawPlot({ resample: true, retrace: true });
  syncAnimation();
}

function setMode(next) {
  if (trials.inspecting) return;
  mode = next;
  const game = inTrials();
  $("workspace").dataset.mode = mode;
  for (const id of ["trial-settings", "trial-footer", "trial-hud", "trial-course", "trial-brief", "star-total"]) $(id).hidden = !game;
  for (const id of ["sandbox-intro", "sandbox-settings", "sandbox-footer", "sandbox-layers"]) $(id).hidden = game;
  $("mode-trials").setAttribute("aria-pressed", String(game));
  $("mode-sandbox").setAttribute("aria-pressed", String(!game));
  $("export").hidden = game;
  plot.querySelector(".zoom").hidden = game;
  fieldCanvas.setAttribute("aria-label", game
    ? "Challenge field. Click inside the ring or use the arrow keys to set your aim. Press Enter to launch."
    : "Vector field plot. Use arrow keys to inspect a point and Enter to drop a particle.");
  fieldCanvas.setAttribute("aria-describedby", game ? "trial-brief trial-status" : "plot-help");
  document.title = game ? "Field Lab · Flow Trials" : "Field Lab · Vector Field Plotter";
  cancelAnimationFrame(frame);
  frame = 0;
  lastFrame = 0;
  pointer = null;
  if (game) syncTrialField();
  else {
    $("plot-name").textContent = "Field";
    setEquationPill(sandboxFormula());
  }
  setView();
  syncPlay();
}

[...inputs, scalarInput].forEach((input) => input.addEventListener("input", () => applyEquation("custom")));
for (const button of constructionButtons) {
  button.addEventListener("click", () => selectConstruction(button.dataset.construction));
}
for (const button of presetButtons) {
  button.addEventListener("click", () => {
    const preset = button.dataset.preset;
    const construction = preset === "custom" ? editorConstruction : scalarPresets[preset] ?? "components";
    const equation = preset === "custom" ? customEquations[construction] : presets[preset];
    selectConstruction(construction, { equation, preset });
    if (preset === "custom") editorInputs()[0].focus();
  });
}
for (const button of layerButtons) {
  button.addEventListener("click", () => {
    state.layer = button.dataset.layer;
    for (const choice of layerButtons) choice.setAttribute("aria-pressed", String(choice === button));
    redrawPlot();
  });
}
$("normalize").addEventListener("change", (event) => {
  state.normalize = event.target.checked;
  redrawPlot();
});
$("zero-lines").addEventListener("change", (event) => {
  state.zeroLines = event.target.checked;
  redrawPlot();
});

bindRange("density", String);
bindRange("scale", (value) => `${value.toFixed(1)}×`);
$("coloring").addEventListener("change", (event) => {
  state.coloring = event.target.checked;
  redrawPlot({ resample: true });
});
$("streamlines").addEventListener("change", (event) => {
  state.streamlines = event.target.checked;
  redrawPlot({ retrace: true });
});

$("play").addEventListener("click", () => {
  state.playing = !state.playing;
  syncPlay();
});
$("clear").addEventListener("click", () => {
  seeds = [];
  seedCount();
  drawMotion();
});
$("zoom-in").addEventListener("click", () => setZoom(state.zoom * 1.25));
$("zoom-out").addEventListener("click", () => setZoom(state.zoom / 1.25));
$("zoom-reset").addEventListener("click", () => setZoom(1));
$("export").addEventListener("click", exportSettings);
$("mode-trials").addEventListener("click", () => { if (!inTrials()) setMode("trials"); });
$("mode-sandbox").addEventListener("click", () => { if (inTrials()) setMode("sandbox"); });
fieldCanvas.addEventListener("pointermove", (event) => {
  if (inTrials() || event.pointerType !== "touch") setPointer(pointerWorld(event));
});
fieldCanvas.addEventListener("pointerdown", (event) => {
  if (inTrials() && event.pointerType === "touch") setPointer(pointerWorld(event));
});
fieldCanvas.addEventListener("pointerleave", () => setPointer(null));
fieldCanvas.addEventListener("pointercancel", () => setPointer(null));
fieldCanvas.addEventListener("click", (event) => {
  if (event.detail <= 0) return;
  const point = pointerWorld(event);
  if (inTrials()) trials.aim(point);
  else dropSeed(point);
});
fieldCanvas.addEventListener("focus", () => {
  if (fieldCanvas.matches(":focus-visible") && !pointer) setPointer(inTrials() ? trials.level.start : [0, 0]);
});
fieldCanvas.addEventListener("blur", () => setPointer(null));
fieldCanvas.addEventListener("keydown", (event) => {
  const origin = inTrials() ? trials.level.start : [0, 0];
  if (event.key === "Enter" || (!inTrials() && event.key === " ")) {
    event.preventDefault();
    if (inTrials()) trials.launch();
    else dropSeed(pointer ?? origin);
    return;
  }
  const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  const offset = offsets[event.key];
  if (!offset) return;
  event.preventDefault();
  if (inTrials()) {
    trials.nudge(offset, event.shiftKey);
    return;
  }
  const point = pointer ?? origin;
  const bounds = [view.xMax, view.yMax];
  const step = 0.25 / state.zoom;
  const next = point.map((value, i) => Math.max(-bounds[i], Math.min(bounds[i], value + offset[i] * step)));
  setPointer(next);
});

document.addEventListener("keydown", (event) => {
  if (!inTrials() || trials.inspecting || event.altKey || event.ctrlKey || event.metaKey || event.repeat || event.target.matches("input")) return;
  if (event.key.toLowerCase() === "f") trials.flip();
  if (event.key.toLowerCase() === "r") trials.reset();
  if (event.key === " " && event.target === fieldCanvas && trials.running) {
    event.preventDefault();
    trials.togglePause();
  }
});

seedCount();
trials.reset();
setMode("trials");
new ResizeObserver(setView).observe(plot);
