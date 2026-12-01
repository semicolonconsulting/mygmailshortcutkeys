/*
 * Listens for shortcut keys on Gmail and runs the mapped action.
 * Keys are ignored while the user is typing (compose, reply, search, any text field).
 */
(function () {
  'use strict';

  const ext = globalThis.browser || globalThis.chrome;
  const { keys, actions, selection } = globalThis.GSK;
  const isMac = keys.isMacPlatform();

  const SETTINGS = ['enabled', 'bindings', 'rangeSelect'];
  let enabled = true;
  let rangeSelect = true;
  let bindings = keys.bindingMap(keys.normalizeBindings(undefined));

  function applySettings(data) {
    enabled = data.enabled !== false;
    rangeSelect = data.rangeSelect !== false;
    bindings = keys.bindingMap(keys.normalizeBindings(data.bindings));
    if (!enabled || !rangeSelect) selection.reset();
  }

  ext.storage.sync.get(SETTINGS).then(applySettings, () => {});
  ext.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    ext.storage.sync.get(SETTINGS).then(applySettings, () => {});
  });

  // A "Shift tap" is Shift pressed and released on its own, with no other key or
  // mouse click in between (Shift+click is Gmail's own range select).
  let shiftDownAt = 0;
  const SHIFT_TAP_MS = 800;

  function block(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** Range-selection keys. Returns true when the event was handled. */
  function handleSelectionKey(e) {
    if (!rangeSelect) return false;
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key;
    const down = k === 'ArrowDown' || (k === 'j' && !e.shiftKey);
    const up = k === 'ArrowUp' || (k === 'k' && !e.shiftKey);
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      // Plain arrows only move the selection once selecting has started; Shift+arrow starts it.
      if (!e.shiftKey && !selection.isActive()) return false;
    } else if (down || up) {
      if (!selection.isActive()) return false; // j/k stay Gmail's own otherwise
    } else if (k === 'Escape' && !e.shiftKey) {
      if (!selection.isActive()) return false;
      selection.stop(true);
      block(e);
      return true;
    } else {
      return false;
    }
    if (keys.isTypingContext(e, document)) return false;
    if (!selection.move(down ? 1 : -1)) return false;
    block(e);
    return true;
  }

  function onKeyDown(e) {
    // Only react to the user's real key presses, never to keys we synthesise for Gmail.
    if (!enabled || !e.isTrusted || e.defaultPrevented) return;

    if (e.key === 'Shift') {
      shiftDownAt = e.repeat ? shiftDownAt : performance.now();
      return;
    }
    shiftDownAt = 0;

    if (handleSelectionKey(e)) return;

    const combo = keys.comboFromEvent(e, isMac);
    if (!combo) return;
    const action = bindings.get(combo);
    if (!action) return;
    if (keys.isTypingContext(e, document)) return;

    block(e);
    if (e.repeat) return; // holding Delete must not delete a whole inbox
    try {
      actions.perform(action);
    } catch (err) {
      console.warn('[My Shortcut Keys for Gmail] action failed:', action, err);
    }
    // The action ran on the ticked rows; start fresh next time.
    selection.reset();
  }

  function onKeyUp(e) {
    if (e.key !== 'Shift' || !shiftDownAt) return;
    const tapped = performance.now() - shiftDownAt < SHIFT_TAP_MS;
    shiftDownAt = 0;
    if (!tapped || !enabled || !rangeSelect || !e.isTrusted) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (keys.isTypingContext(e, document)) return;
    selection.toggle();
  }

  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('mousedown', () => { shiftDownAt = 0; }, true);
  window.addEventListener('blur', () => { shiftDownAt = 0; });
  window.addEventListener('hashchange', () => selection.reset());

  // Capture phase on window so we run before Gmail and before the browser's own
  // ⌘/Ctrl+← (history back) handling.
  window.addEventListener('keydown', onKeyDown, true);
})();
