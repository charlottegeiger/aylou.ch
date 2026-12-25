// The sliders of the light and of the camera.
import { SETTINGS } from '../static/lin/settings.js';

const SLIDERS = { // name: [min, max, step]
  beam: [0, 3, 0.05], ambient: [0, 3, 0.05], haze: [0, 3, 0.05], dust: [0, 3, 0.05],
  zoom: [0.7, 4, 0.05], focus: [1.5, 9, 0.05], aperture: [0, 50, 0.5], film: [0, 3, 0.05],
};

/** Fills the form with the sliders. Returns the settings of the site, which follow them. */
export function controls(form) {
  const settings = { ...SETTINGS };
  for (const [name, [min, max, step]] of Object.entries(SLIDERS)) {
    const input = Object.assign(document.createElement('input'), { type: 'range', name, min, max, step }), label = document.createElement('label');
    input.value = settings[name]; input.oninput = () => { settings[name] = +input.value; }; label.append(name[0].toUpperCase() + name.slice(1), input); form.append(label);
  }
  return settings;
}
