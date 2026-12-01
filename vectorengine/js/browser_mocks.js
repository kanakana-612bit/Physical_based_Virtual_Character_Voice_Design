// Minimum browser stand-ins that let app.js load in Node.
// Frozen copy of the stubs in tests/tube_synthesis_smoke.test.js, so that later
// changes to the tests do not change the experiments.

global.window = global;
const elements = new Map();

function makeContext() {
  return {
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    arc() {},
    ellipse() {},
    setLineDash() {},
    fillText() {},
    measureText(text) {
      return { width: String(text).length * 7 };
    },
    save() {},
    restore() {},
    quadraticCurveTo() {},
  };
}

function element(id) {
  if (!elements.has(id)) {
    elements.set(id, {
      id,
      value: "",
      checked: false,
      width: 720,
      height: 560,
      options: [],
      childNodes: [],
      dataset: {},
      style: { setProperty() {} },
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute() {},
      removeAttribute() {},
      load() {},
      append(...nodes) {
        this.childNodes.push(...nodes);
      },
      appendChild(node) {
        this.childNodes.push(node);
        return node;
      },
      replaceChildren(...nodes) {
        this.childNodes = [...nodes];
      },
      querySelector() {
        return { style: {}, title: "" };
      },
      addEventListener() {},
      getContext() {
        const context = makeContext();
        context.canvas = this;
        return context;
      },
    });
  }
  return elements.get(id);
}

global.document = {
  getElementById: element,
  querySelectorAll() {
    return [];
  },
  querySelector() {
    return null;
  },
  createElement(tag) {
    return element(`created_${tag}_${Math.random()}`);
  },
  createTextNode(text) {
    return { textContent: String(text) };
  },
};
