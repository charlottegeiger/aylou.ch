// The sliders, and the settings the scene starts with.
const SLIDERS = { // name: [start, min, max, step]
  wind: [0.9, 0, 12, 0.1], mouse: [1, 0, 3, 0.05], stiffness: [0.25, 0.05, 3, 0.05], tether: [16.5, 1, 40, 0.5], beam: [1.6, 0, 3, 0.05], ambient: [0.4, 0, 3, 0.05],
  haze: [0.65, 0, 3, 0.05], dust: [0.5, 0, 3, 0.05], focus: [6.35, 1.5, 9, 0.05], aperture: [19.5, 0, 50, 0.5], film: [1, 0, 3, 0.05],
};
export const DEFAULTS = Object.fromEntries(Object.entries(SLIDERS).map(([name, [start]]) => [name, start]));

/** Fills the form with the sliders. Returns the settings, which follow them. */
export function controls(form) {
  const settings = { ...DEFAULTS };
  for (const [name, [value, min, max, step]] of Object.entries(SLIDERS)) {
    const input = Object.assign(document.createElement('input'), { type: 'range', name, min, max, step }), label = document.createElement('label');
    input.value = value; input.oninput = () => { settings[name] = +input.value; }; label.append(name[0].toUpperCase() + name.slice(1), input); form.append(label);
  }
  return settings;
}
