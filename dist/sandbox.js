"use strict";

const sandboxLayers = (() => {
  const magnitudePalette = [[14, 33, 37], [25, 117, 129], [111, 201, 168], [255, 208, 127]];
  const signedPalette = [[229, 115, 124], [34, 42, 59], [111, 218, 204]];
  const contourColors = ["#80f8db", "#ffa4d9"];
  const modes = {
    vectors: { name: "Magnitude", symbol: "|F|" },
    magnitude: { name: "Magnitude", symbol: "|F|", palette: magnitudePalette },
    divergence: { name: "Divergence", symbol: "∇·F", palette: signedPalette, signed: true },
    curl: { name: "Curl", symbol: "(∇×F)z", palette: signedPalette, signed: true },
  };

  function mixColor(colors, fraction) {
    const position = Math.max(0, Math.min(1, fraction)) * (colors.length - 1);
    const start = Math.min(colors.length - 2, Math.floor(position));
    return colors[start].map((component, i) => Math.round(component + (colors[start + 1][i] - component) * (position - start)));
  }

  function heatmap(kind, field, view) {
    const settings = modes[kind];
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = Math.min(140, Math.max(38, Math.round(96 * view.height / view.width)));
    const { width, height } = canvas;
    const values = new Float64Array(width * height);
    const magnitudes = [];
    for (let row = 0; row < height; row++) {
      const y = view.yMax * (1 - 2 * (row + 0.5) / height);
      for (let column = 0; column < width; column++) {
        const x = view.xMax * (2 * (column + 0.5) / width - 1);
        const value = kind === "magnitude" ? Math.hypot(...field(x, y)) : fieldMath.variation(field, x, y)[kind];
        values[row * width + column] = value;
        if (Number.isFinite(value)) magnitudes.push(Math.abs(value));
      }
    }
    magnitudes.sort((a, b) => a - b);
    // Keep an isolated singularity from assigning almost the entire view one color.
    const sampled = magnitudes[Math.floor((magnitudes.length - 1) * 0.98)] ?? 0;
    const limit = sampled < 1e-7 ? 0 : sampled;
    const context = canvas.getContext("2d");
    const image = context.createImageData(width, height);
    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (!Number.isFinite(value)) continue;
      const scaled = limit ? value / limit : 0;
      const fraction = settings.signed ? (1 + scaled) / 2 : scaled;
      image.data.set([...mixColor(settings.palette, fraction), 255], i * 4);
    }
    context.putImageData(image, 0, 0);
    return { canvas, limit };
  }

  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];

  function interpolate(a, b, weight) {
    return [a[0] + (b[0] - a[0]) * weight, a[1] + (b[1] - a[1]) * weight];
  }

  function cellSegments(values) {
    if (values.some((value) => !Number.isFinite(value))) return [];
    const scale = Math.max(...values.map(Math.abs));
    if (scale === 0) return [];
    const scalar = values.map((value) => {
      const normalized = value / scale;
      return Math.abs(normalized) < 1e-14 ? 0 : normalized;
    });
    const segments = [];
    const zeroEdges = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (scalar[i] === 0 && scalar[j] === 0) {
        zeroEdges.push(i);
        segments.push([corners[i], corners[j]]);
      }
    }
    if (zeroEdges.length === 1) {
      // A zero edge and its opposite sign change form a second branch.
      const edge = zeroEdges[0];
      const first = (edge + 3) % 4;
      const second = (edge + 2) % 4;
      if (scalar[first] * scalar[second] < 0) {
        const weight = scalar[first] / (scalar[first] - scalar[second]);
        segments.push([
          interpolate(corners[first], corners[second], weight),
          interpolate(corners[edge], corners[(edge + 1) % 4], weight),
        ]);
      }
    }
    if (zeroEdges.length) return segments;

    const crossings = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if ((scalar[i] < 0) !== (scalar[j] < 0)) {
        const weight = scalar[i] / (scalar[i] - scalar[j]);
        crossings.push(interpolate(corners[i], corners[j], weight));
      }
    }
    if (crossings.length === 4) {
      // The bilinear saddle determines whether strands cross or bend apart.
      const [a, topRight, bottomRight, bottomLeft] = scalar;
      const b = topRight - a;
      const c = bottomLeft - a;
      const twist = bottomRight - topRight - bottomLeft + a;
      const saddle = a - b * c / twist;
      if (Math.abs(saddle) < 1e-8) {
        const center = [-c / twist, -b / twist];
        return crossings.map((point) => [point, center]);
      }
      if ((saddle < 0) !== (a < 0)) crossings.push(crossings.shift());
    }
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      segments.push([crossings[i], crossings[i + 1]]);
    }
    return segments;
  }

  function contours(field, view) {
    const columns = 56;
    const rows = 2 * Math.max(14, Math.min(44, Math.round(28 * view.height / view.width)));
    const paths = [new Path2D(), new Path2D()];
    const samples = Array.from({ length: rows + 1 }, (_, row) => Array.from({ length: columns + 1 }, (_, column) => {
      const x = (2 * column / columns - 1) * view.xMax;
      const y = (1 - 2 * row / rows) * view.yMax;
      return field(x, y);
    }));
    const cellWidth = view.width / columns;
    const cellHeight = view.height / rows;
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const values = corners.map(([x, y]) => samples[row + y][column + x]);
        for (let axis = 0; axis < 2; axis++) {
          const segments = cellSegments(values.map((vector) => vector[axis]));
          for (const [[x1, y1], [x2, y2]] of segments) {
            paths[axis].moveTo((column + x1) * cellWidth, (row + y1) * cellHeight);
            paths[axis].lineTo((column + x2) * cellWidth, (row + y2) * cellHeight);
          }
        }
      }
    }
    return paths;
  }

  return { modes, contourColors, heatmap, contours };
})();
