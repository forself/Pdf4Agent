import assert from 'node:assert/strict';

// Match the *actual* connected DOM nodes to the app's instance registry.
// A data-bricks-mounted attribute alone is not evidence of a component.
function inspectControls() {
  const roots = new Map(), types = {}, issues = [];
  const describe = el => el.localName + (el.id ? '#' + el.id : el.name ? '[name=' + el.name + ']' : '');
  for (const el of document.querySelectorAll('b4a-slot,b4a-summary')) issues.push('pending ' + describe(el));
  for (const el of document.querySelectorAll('html,#workspace,.upload-panel,.settings-panel,#previewPanel')) {
    if (el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      issues.push('horizontal overflow on ' + describe(el) + ' by ' + (el.scrollWidth - el.clientWidth));
  }
  for (const {type, element, isRegistered, ownsRoot, canDestroy} of window.pdfToolboxComponentRoots()) {
    if (!element?.isConnected || !isRegistered || !ownsRoot || roots.has(element) ||
        (!canDestroy && type !== 'Notification')) issues.push('invalid instance ' + type);
    roots.set(element, type);
    types[type] = (types[type] || 0) + 1;
  }
  // Only native controls supplied as part of a component may inherit
  // its ownership. App controls inserted into a dialog still need their
  // own instance, even if given the dialog's marker.
  const parts = {
    Checkbox:'input[type=checkbox]', ColorPicker:'input', Disclosure:'summary:first-of-type',
    Dropdown:'input,[role=combobox],[role=listbox],[role=option]',
    Notification:'button', NumberInput:'input,button', Progress:'[role=progressbar]',
    Slider:'input[type=range]', TextArea:'textarea,button', TextInput:'input'
  };
  function owner(el) {
    // The upload drop zone is a label for the registered file picker.
    if (el instanceof HTMLLabelElement && el.control) el = el.control;
    let root = el;
    while (root && !roots.has(root)) root = root.parentElement;
    const type = roots.get(root);
    if (root === el) return type;
    if (type === 'Disclosure' && el.parentElement !== root) return null;
    return parts[type] && el.matches(parts[type]) ? type : null;
  }
  const controls = document.querySelectorAll([
    'button', 'input', 'select', 'textarea', 'dialog', 'details', 'summary', 'progress',
    '[role=button]', '[role=combobox]', '[role=slider]', '[role=progressbar]', '[role=checkbox]',
    '[role=switch]', '[role=radio]', '[role=textbox]', '[role=listbox]', '[role=option]', '[data-tool]'
  ].join(','));
  for (const el of new Set([...controls, ...document.querySelectorAll('[data-bricks-mounted]')])) {
    const type = owner(el);
    if (!type) issues.push('unmounted ' + describe(el));
    else if (el.hasAttribute('data-bricks-mounted') && el.dataset.bricksMounted !== type)
      issues.push('mismatched marker on ' + describe(el));
    else if (el.hasAttribute('data-tool') && type !== 'FeatureCard')
      issues.push('wrong card ' + describe(el));
  }
  return {controls:controls.length, instances:roots.size, types, issues};
}

export async function auditBricks(page, phase) {
  const {issues, ...counts} = await page.evaluate(inspectControls);
  assert.ok(counts.controls && counts.instances, phase + ' has no mounted controls');
  assert.equal(issues.length, 0, phase + ' · ' + issues.slice(0,12).join(', '));
  return counts;
}

// A forged marker inside an authentic dialog must never pass the audit.
export async function verifyBricksGuard(page) {
  const probe = await page.locator('#privacyDialog').evaluateHandle(dialog => {
    const el = document.createElement('button');
    el.hidden = true;
    el.id = 'bricksProbe';
    el.dataset.bricksMounted = 'BasicButton';
    dialog.append(el);
    return el;
  });
  try {
    await assert.rejects(auditBricks(page, 'probe'), /unmounted button#bricksProbe/);
  } finally {
    await probe.evaluate(el => el.remove());
    await probe.dispose();
  }
}
