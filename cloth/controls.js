// The sliders of the light and of the camera, and the settings of the film.
import { SETTINGS } from '../static/lin/settings.js';

export const DEFAULTS = { ...SETTINGS, beam: 1.6, ambient: 0.4, haze: 0.65, dust: 0.5, zoom: 1, focus: 6.35, aperture: 19.5, film: 1 };
const SLIDERS = { // name: [min, max, step]
  beam: [0, 3, 0.05], ambient: [0, 3, 0.05], haze: [0, 3, 0.05], dust: [0, 3, 0.05],
  zoom: [0.7, 4, 0.05], focus: [1.5, 9, 0.05], aperture: [0, 50, 0.5], film: [0, 3, 0.05],
};

/** Fills the form with the sliders. Returns the settings, which follow them. */
export function controls(form, start) {
  const settings = { ...start };
  for (const [name, [min, max, step]] of Object.entries(SLIDERS)) {
    const input = Object.assign(document.createElement('input'), { type: 'range', name, min, max, step }), label = document.createElement('label');
    input.value = settings[name]; input.oninput = () => { settings[name] = +input.value; }; label.append(name[0].toUpperCase() + name.slice(1), input); form.append(label);
  }
  return settings;
}
