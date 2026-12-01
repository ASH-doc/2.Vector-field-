"use strict";

const fieldMath = (() => {
  const functions = new Map([
    ["sin", Math.sin], ["cos", Math.cos], ["tan", Math.tan],
    ["asin", Math.asin], ["acos", Math.acos], ["atan", Math.atan],
    ["sinh", Math.sinh], ["cosh", Math.cosh], ["tanh", Math.tanh],
    ["sqrt", Math.sqrt], ["abs", Math.abs], ["exp", Math.exp],
    ["log", Math.log], ["ln", Math.log], ["log10", Math.log10],
    ["floor", Math.floor], ["ceil", Math.ceil], ["round", Math.round],
    ["sign", Math.sign], ["atan2", Math.atan2], ["pow", Math.pow],
    ["min", Math.min], ["max", Math.max], ["hypot", Math.hypot],
  ]);
  const binaryFunctions = new Set(["atan2", "pow", "min", "max", "hypot"]);
  const constants = new Map([["pi", Math.PI], ["e", Math.E]]);

  function tokenize(expression) {
    const source = expression.toLowerCase().replaceAll("−", "-")
      .replaceAll("×", "*").replaceAll("·", "*").replaceAll("÷", "/")
      .replaceAll("π", "pi").replaceAll("**", "^");
    const tokens = [];
    let index = 0;
    while (index < source.length) {
      const match = /\s+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|log10|atan2|[a-z]+|[+*/^(),-]/y;
      match.lastIndex = index;
      const result = match.exec(source);
      if (!result) throw new Error(`Unexpected character “${source[index]}”.`);
      const token = result[0];
      if (/^[xy]{2,}$/.test(token)) tokens.push(...token);
      else if (token.trim()) tokens.push(token);
      index = match.lastIndex;
    }
    return tokens;
  }

  function compile(expression) {
    if (!expression.trim()) throw new Error("Enter an expression.");
    if (expression.length > 160) throw new Error("Use at most 160 characters.");
    const tokens = tokenize(expression);
    let cursor = 0;
    const peek = () => tokens[cursor];

    function take(token) {
      if (peek() !== token) return false;
      cursor++;
      return true;
    }

    function expect(token) {
      if (!take(token)) throw new Error(`Expected “${token}”.`);
    }

    function primary() {
      if (take("(")) {
        const value = sum();
        expect(")");
        return value;
      }
      const token = tokens[cursor++];
      if (token === "x") return (x) => x;
      if (token === "y") return (x, y) => y;
      if (constants.has(token)) return () => constants.get(token);
      if (/^[\d.]/.test(token ?? "")) {
        const value = Number(token);
        if (!Number.isFinite(value)) throw new Error("The number is too large.");
        return () => value;
      }
      const fn = functions.get(token);
      if (fn) {
        expect("(");
        const first = sum();
        if (binaryFunctions.has(token)) {
          expect(",");
          const second = sum();
          expect(")");
          return (x, y) => fn(first(x, y), second(x, y));
        }
        expect(")");
        return (x, y) => fn(first(x, y));
      }
      if (/^[a-z]/.test(token ?? "")) throw new Error(`Unknown name “${token}”. Use x, y, or a math function.`);
      throw new Error("Expected a number, variable, or function.");
    }

    function unary() {
      if (take("-")) {
        const value = unary();
        return (x, y) => -value(x, y);
      }
      if (take("+")) return unary();
      const base = primary();
      if (!take("^")) return base;
      const exponent = unary();
      return (x, y) => Math.pow(base(x, y), exponent(x, y));
    }

    function product() {
      let value = unary();
      while (peek() !== undefined) {
        const left = value;
        if (take("/")) {
          const right = unary();
          value = (x, y) => left(x, y) / right(x, y);
        } else if (take("*") || /^[a-z(]/.test(peek() ?? "")) {
          const right = unary();
          value = (x, y) => left(x, y) * right(x, y);
        } else {
          break;
        }
      }
      return value;
    }

    function sum() {
      let value = product();
      while (peek() === "+" || peek() === "-") {
        const sign = take("+") ? 1 : -1;
        if (sign === -1) expect("-");
        const left = value;
        const right = product();
        value = (x, y) => left(x, y) + sign * right(x, y);
      }
      return value;
    }

    const evaluate = sum();
    if (cursor < tokens.length) throw new Error(`Unexpected “${peek()}”.`);
    return evaluate;
  }

  function step(x, y, dt, vector) {
    const a = vector(x, y);
    const b = vector(x + a[0] * dt / 2, y + a[1] * dt / 2);
    const c = vector(x + b[0] * dt / 2, y + b[1] * dt / 2);
    const d = vector(x + c[0] * dt, y + c[1] * dt);
    return [
      x + dt * (a[0] + 2 * b[0] + 2 * c[0] + d[0]) / 6,
      y + dt * (a[1] + 2 * b[1] + 2 * c[1] + d[1]) / 6,
    ];
  }

  return { compile, step };
})();
