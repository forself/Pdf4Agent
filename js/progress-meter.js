import {mountComponent, destroyWithin} from './bricks-ui.js';

// Bricks4Agent uses separate determinate and indeterminate instances.
export function createMeter(host, labelId, barId) {
  let component, track, determinate;
  function clear() {
    if (!component) return;
    destroyWithin(host); host.replaceChildren();
    component = track = undefined;
  }
  function show(percent, valueText = '') {
    const known = Number.isFinite(percent);
    if (!component || determinate !== known) {
      clear();
      component = mountComponent('Progress', host, {max:100, value:0, indeterminate:!known, showText:false});
      track = component.element.querySelector('[role="progressbar"]');
      track.setAttribute('aria-labelledby', labelId);
      if (barId) track.id = barId;
      determinate = known;
    }
    if (known) component.setValue(percent);
    if (valueText) track.setAttribute('aria-valuetext', valueText);
    else track.removeAttribute('aria-valuetext');
  }
  return {show, clear};
}
