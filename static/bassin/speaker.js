// The pond lives here, on the thread of the sound: the sound card is its clock, so it goes on even when nobody looks.
const EVERY = 12; // blocks of sound between two pictures, about 30 a second

class Speaker extends AudioWorkletProcessor {
  /** simulation: the bytes of pond.wasm; orders: what happens before the first sample. */
  constructor({ processorOptions: { simulation, orders } }) {
    super();
    this.rust = new WebAssembly.Instance(new WebAssembly.Module(simulation)).exports;
    this.pond = this.rust.create(sampleRate);
    this.blocks = 0;
    for (const order of orders) this.obey(order);
    this.port.onmessage = ({ data }) => this.obey(data);
  }

  /** An order is the name of a function of pond/src/lib.rs, then its numbers. */
  obey([name, ...numbers]) {
    this.rust[name](this.pond, ...numbers);
  }

  numbers(start, count) {
    return new Float32Array(this.rust.memory.buffer, start, count);
  }

  process(_, [sides]) {
    const { rust, pond } = this,
      count = sides[0].length,
      sound = this.numbers(rust.render(pond), 2 * count);
    sides.forEach((side, k) => side.set(sound.subarray(k * count, (k + 1) * count)));
    if (this.blocks++ % EVERY === 0) {
      const cells = rust.cells() ** 2,
        floating = this.numbers(rust.floating(pond), 5 * rust.floating_count()).slice(),
        water = new Float32Array(2 * cells);
      water.set(this.numbers(rust.water_x(pond), cells));
      water.set(this.numbers(rust.water_y(pond), cells), cells);
      this.port.postMessage({ floating, bloom: rust.bloom(pond), water }, [floating.buffer, water.buffer]);
    }
    return true;
  }
}
registerProcessor('speaker', Speaker);
