// The pond lives here, on the thread of the sound: the sound card is its clock, so it goes on even when nobody looks.
const EVERY = 12; // blocks of sound between two pictures, about 30 a second

class Speaker extends AudioWorkletProcessor {
  constructor({ processorOptions: { simulation } }) {
    super();
    this.rust = new WebAssembly.Instance(new WebAssembly.Module(simulation)).exports;
    this.pond = this.rust.create(sampleRate);
    this.blocks = 0;
    // What the page may ask for: the name of a function of pond/src/lib.rs, and its numbers.
    this.port.onmessage = ({ data: [name, ...numbers] }) => this.rust[name](this.pond, ...numbers);
  }
  numbers(start, count) {
    return new Float32Array(this.rust.memory.buffer, start, count);
  }

  process(_, [[left, right]]) {
    const { rust, pond } = this;
    left.set(this.numbers(rust.render(pond), left.length));
    right?.set(this.numbers(rust.right(pond), left.length));
    if (this.blocks++ % EVERY === 0) {
      const cells = rust.cells() ** 2,
        floating = this.numbers(rust.floating(pond), 5 * rust.floating_count()).slice(),
        water = new Float32Array(2 * cells);
      water.set(this.numbers(rust.water_x(pond), cells));
      water.set(this.numbers(rust.water_y(pond), cells), cells);
      this.port.postMessage({ floating, water }, [floating.buffer, water.buffer]);
    }
    return true;
  }
}
registerProcessor('speaker', Speaker);
