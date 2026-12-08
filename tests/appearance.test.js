const test = require('node:test');
const assert = require('node:assert/strict');
require('../extension/common.js');
require('../extension/appearance.js');

test('appearance preferences validate choices and preserve existing numeric settings', () => {
  const valid = CBFCommon.validPreference;
  for (const mode of ['light', 'dark', 'system']) assert.ok(valid('appearance', mode));
  assert.equal(valid('appearance', 1), false);
  assert.equal(valid('appearance', 'automatic'), false);
  for (const key of ['highContrast', 'reduceMotion', 'compactAssignments', 'focusHighlights']) {
    assert.ok(valid(key, false));
    assert.ok(!valid(key, 'true'));
  }
  assert.ok(valid('textScale', 100));
  assert.ok(valid('textScale', 130));
  assert.ok(!valid('textScale', 131));
  assert.ok(!valid('textScale', 114.5));
  assert.ok(valid('annotationWidth', 45));
  assert.ok(valid('fontSize', 12));
  assert.ok(!valid('fontSize', 21));
});

test('light and dark override system appearance while system motion remains respected', () => {
  const settings = CBFCommon.defaults;
  assert.equal(CBFAppearance.resolve(settings, true, true).dark, false);
  assert.equal(CBFAppearance.resolve(settings, true, true).reduced, true);
  assert.equal(CBFAppearance.resolve({ ...settings, appearance: 'dark' }, false, false).dark, true);
  assert.equal(CBFAppearance.resolve({ ...settings, appearance: 'system' }, false, false).dark, false);
  assert.equal(CBFAppearance.resolve({ ...settings, reduceMotion: true }, false, false).reduced, true);
  assert.equal(CBFAppearance.resolve({ ...settings, textScale: 900 }, false, false).scale, 100);
});

test('system changes update open pages and unsupported routes clear appearance state', () => {
  const attributes = new Map(), properties = new Map(), queries = new Map();
  const html = {
    toggleAttribute(name, enabled) { if (enabled) attributes.set(name, ''); else attributes.delete(name); },
    setAttribute: (name, value) => attributes.set(name, value),
    getAttribute: name => attributes.get(name),
    removeAttribute: name => attributes.delete(name),
    style: { setProperty: (name, value) => properties.set(name, value), removeProperty: name => properties.delete(name) }
  };
  const doc = { documentElement: html, defaultView: { matchMedia(query) {
    const entry = { matches: false, addEventListener(_, callback) { this.callback = callback; } };
    queries.set(query, entry);
    return entry;
  } } };
  const controller = CBFAppearance.create(doc);
  const settings = { ...CBFCommon.defaults, appearance: 'system', compactAssignments: true, textScale: 125 };
  controller.update(settings, 'course');
  assert.ok(attributes.has('data-cbf-compact'));
  assert.equal(properties.get('--cbf-text-factor'), '1.25');
  const palette = queries.get('(prefers-color-scheme: dark)');
  palette.matches = true;
  palette.callback();
  assert.ok(attributes.has('data-cbf-dark'));
  controller.update(settings, 'assessment');
  assert.ok(!attributes.has('data-cbf-compact'));
  controller.update(settings, 'account');
  assert.equal(attributes.get('data-cbf-page'), 'account');
  assert.ok(attributes.has('data-cbf-dark'));
  assert.ok(!attributes.has('data-cbf-compact'));
  palette.matches = false;
  palette.callback();
  assert.ok(!attributes.has('data-cbf-dark'));
  controller.update(settings, 'unknown');
  assert.equal(attributes.size, 0);
  assert.equal(properties.size, 0);
});
