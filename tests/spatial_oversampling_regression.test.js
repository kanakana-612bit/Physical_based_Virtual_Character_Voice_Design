const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.resolve(__dirname, "..", "app.js"), "utf8").replace(/\r\n/g, "\n");
const start = source.indexOf("function spatiallyOversampleTubeValues(");
assert.ok(start >= 0, "spatiallyOversampleTubeValues is missing");
const body = source.slice(start, source.indexOf("\nfunction ", start + 1));
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const oversample = new Function("clamp", `${body}; return spatiallyOversampleTubeValues;`)(clamp);

// Cell-centred linear interpolation: positions outside the end centres hold the end value.
const expected = {
  1: [1, 2, 3],
  2: [1, 1.25, 1.75, 2.25, 2.75, 3],
  3: [1, 1, 4 / 3, 5 / 3, 2, 7 / 3, 8 / 3, 3, 3],
  4: [1, 1, 1.125, 1.375, 1.625, 1.875, 2.125, 2.375, 2.625, 2.875, 3, 3],
};
for (const [factor, values] of Object.entries(expected)) {
  for (const [input, target] of [[[1, 2, 3], values], [[3, 2, 1], [...values].reverse()]]) {
    const actual = oversample(input, Number(factor), 0.012);
    assert.equal(actual.length, target.length, `factor ${factor}: length`);
    actual.forEach((value, index) => assert.ok(
      Math.abs(value - target[index]) < 1e-12,
      `factor ${factor}, input ${input}, index ${index}: ${value} != ${target[index]}`
    ));
  }
}
console.log("spatial oversampling regression checks passed");
