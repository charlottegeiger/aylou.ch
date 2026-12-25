// The settings of the scene, and the sliders of its light and of its camera.
export const DEFAULTS = { wind: 0.9, mouse: 1, stiffness: 0.25, tether: 16.5, beam: 1.6, ambient: 0.4, haze: 0.65, dust: 0.5, zoom: 1, focus: 6.35, aperture: 19.5, film: 1 };
const SLIDERS = { // name: [min, max, step]
  beam: [0, 3, 0.05], ambient: [0, 3, 0.05], haze: [0, 3, 0.05], dust: [0, 3, 0.05],
  zoom: [0.7, 4, 0.05], focus: [1.5, 9, 0.05], aperture: [0, 50, 0.5], film: [0, 3, 0.05],
};

/** Fills the form with the sliders. Returns the settings, which follow them. start: those that differ from the defaults. */
export function controls(form, start) {
  const settings = { ...DEFAULTS, ...start };
  for (const [name, [min, max, step]] of Object.entries(SLIDERS)) {
    const input = Object.assign(document.createElement('input'), { type: 'range', name, min, max, step }), label = document.createElement('label');
    input.value = settings[name]; input.oninput = () => { settings[name] = +input.value; }; label.append(name[0].toUpperCase() + name.slice(1), input); form.append(label);
  }
  return settings;
}
