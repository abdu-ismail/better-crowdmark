/* Theme and accessibility state for the extension popup and supported student pages. */
(function (root) {
  'use strict';
  function resolve(settings, systemDark, systemReduced) {
    return {
      dark: settings.appearance === 'dark' || (settings.appearance === 'system' && systemDark),
      contrast: settings.highContrast === true,
      reduced: settings.reduceMotion === true || systemReduced,
      compact: settings.compactAssignments === true,
      focus: settings.focusHighlights === true,
      scale: CBFCommon.validPreference('textScale', settings.textScale) ? settings.textScale : 100
    };
  }

  function create(doc, { popup = false } = {}) {
    const html = doc.documentElement;
    const media = doc.defaultView.matchMedia('(prefers-color-scheme: dark)');
    const motion = doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
    let settings = CBFCommon.defaults, page;
    function apply() {
      const enabled = popup || ['index', 'course', 'assessment', 'account'].includes(page);
      const mode = resolve(settings, media.matches, motion.matches);
      html.toggleAttribute('data-cbf-dark', enabled && mode.dark);
      html.toggleAttribute('data-cbf-contrast', enabled && mode.contrast);
      html.toggleAttribute('data-cbf-reduced-motion', enabled && mode.reduced);
      html.toggleAttribute('data-cbf-focus', enabled && mode.focus);
      html.toggleAttribute('data-cbf-compact', page === 'course' && mode.compact);
      if (!popup && enabled) {
        if (html.getAttribute('data-cbf-page') !== page) html.setAttribute('data-cbf-page', page);
      } else html.removeAttribute('data-cbf-page');
      if (enabled && mode.scale !== 100) {
        html.toggleAttribute('data-cbf-text-scale', true);
        html.style.setProperty('--cbf-text-factor', String(mode.scale / 100));
      } else {
        html.removeAttribute('data-cbf-text-scale');
        html.style.removeProperty('--cbf-text-factor');
      }
    }
    media.addEventListener('change', apply);
    motion.addEventListener('change', apply);
    return {
      update(next, route) { settings = next; page = route; apply(); },
      reduced() { return settings.reduceMotion === true || motion.matches; }
    };
  }

  function tooltip(host, trigger, content) {
    trigger.setAttribute('aria-describedby', content.id);
    const reset = () => host.removeAttribute('data-dismissed');
    host.addEventListener('pointerenter', reset);
    trigger.addEventListener('focus', reset);
    host.ownerDocument.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || host.hasAttribute('data-dismissed')
          || !host.matches(':hover, :focus-within') || !content.getClientRects().length) return;
      host.setAttribute('data-dismissed', '');
      event.preventDefault();
      event.stopImmediatePropagation();
    });
  }

  root.CBFAppearance = { create, resolve, tooltip };
})(globalThis);
