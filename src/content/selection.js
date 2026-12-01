/*
 * Keyboard range selection in Gmail's message list.
 *
 *   1. Tap Shift on its own: the current row becomes the start point (anchor)
 *      and its checkbox is ticked.
 *   2. ↑ / ↓ (or k / j, with or without Shift) move a cursor; every row from
 *      the anchor to the cursor is ticked, rows that fall out of the range are
 *      unticked again.
 *   3. Any mapped action (Delete, ⌘←, ...) then runs on the ticked rows through
 *      Gmail's own toolbar, and selection mode ends.
 *
 * Shift+↑ / Shift+↓ also start selecting straight away. Esc unticks the rows
 * this mode ticked and ends it; tapping Shift again ends it and keeps the ticks.
 * Rows the user ticked by hand before starting are never unticked.
 */
(function (root) {
  'use strict';

  const ROW = 'tr.zA';
  const CURSOR_CLASS = 'gsk-cursor';
  const ANCHOR_CLASS = 'gsk-anchor';

  let active = false;
  let anchor = null; // row element
  let cursor = null; // row element
  const ticked = new Set(); // rows this mode ticked

  function isVisible(el) {
    return !!el && el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  }

  function insideCompose(el) {
    return !!el.closest('[role="dialog"]');
  }

  /** Visible message rows of the list on screen, top to bottom. */
  function rows() {
    const main = document.querySelector('[role="main"]') || document;
    return Array.from(main.querySelectorAll(ROW)).filter((r) => isVisible(r) && !insideCompose(r));
  }

  function checkboxOf(row) {
    return row.querySelector('[role="checkbox"]');
  }

  function isChecked(row) {
    const cb = checkboxOf(row);
    if (cb) return cb.getAttribute('aria-checked') === 'true';
    return row.classList.contains('x7');
  }

  function realClick(el) {
    const r = el.getBoundingClientRect();
    const opts = {
      bubbles: true, cancelable: true, view: window, button: 0,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
    };
    el.dispatchEvent(new MouseEvent('mouseover', opts));
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    el.dispatchEvent(new MouseEvent('click', opts));
  }

  function setChecked(row, want) {
    if (isChecked(row) === want) return;
    const cb = checkboxOf(row);
    if (cb) realClick(cb);
  }

  /** The row the user is on: Gmail's keyboard cursor, the focused row, or the first ticked row. */
  function currentRow(list) {
    if (!list.length) return null;
    const pick = (fn) => list.find(fn) || null;
    const active = document.activeElement;
    return (
      pick((r) => r.classList.contains('btb')) || // Gmail's keyboard cursor (blue bar)
      pick((r) => active && r.contains(active)) ||
      pick((r) => r.getAttribute('aria-selected') === 'true') ||
      pick((r) => r.getAttribute('tabindex') === '0') ||
      pick(isChecked) ||
      list[0]
    );
  }

  let styleAdded = false;
  function addStyle() {
    if (styleAdded) return;
    styleAdded = true;
    const style = document.createElement('style');
    style.textContent =
      `tr.${CURSOR_CLASS} > td { box-shadow: inset 0 2px 0 #1a73e8, inset 0 -2px 0 #1a73e8 !important; }` +
      `tr.${CURSOR_CLASS} > td:first-child { box-shadow: inset 2px 2px 0 #1a73e8, inset 0 -2px 0 #1a73e8 !important; }` +
      `tr.${CURSOR_CLASS} > td:last-child { box-shadow: inset -2px 2px 0 #1a73e8, inset 0 -2px 0 #1a73e8 !important; }`;
    (document.head || document.documentElement).appendChild(style);
  }

  function moveCursorTo(row) {
    if (cursor) cursor.classList.remove(CURSOR_CLASS);
    cursor = row;
    if (!row) return;
    addStyle();
    row.classList.add(CURSOR_CLASS);
    row.scrollIntoView({ block: 'nearest' });
  }

  /** Tick anchor..cursor, untick rows this mode ticked that are now outside the range. */
  function applyRange(list) {
    let a = list.indexOf(anchor);
    let c = list.indexOf(cursor);
    if (a < 0 || c < 0) return;
    if (a > c) [a, c] = [c, a];
    const inRange = new Set(list.slice(a, c + 1));
    for (const row of Array.from(ticked)) {
      if (!inRange.has(row)) {
        if (row.isConnected) setChecked(row, false);
        ticked.delete(row);
      }
    }
    for (const row of inRange) {
      if (!isChecked(row)) {
        setChecked(row, true);
        ticked.add(row);
      }
    }
  }

  function reset() {
    if (cursor) cursor.classList.remove(CURSOR_CLASS);
    if (anchor) anchor.classList.remove(ANCHOR_CLASS);
    active = false;
    anchor = null;
    cursor = null;
    ticked.clear();
  }

  /** Start selecting at the current row. Returns false when no message list is on screen. */
  function start() {
    const list = rows();
    const row = currentRow(list);
    if (!row) return false;
    reset();
    active = true;
    anchor = row;
    anchor.classList.add(ANCHOR_CLASS);
    moveCursorTo(row);
    applyRange(list);
    return true;
  }

  /** End selection mode. With untick, clear the rows this mode ticked. */
  function stop(untick) {
    if (untick) for (const row of ticked) if (row.isConnected) setChecked(row, false);
    reset();
  }

  /** Shift tapped on its own. */
  function toggle() {
    if (active) {
      stop(false);
      return true;
    }
    return start();
  }

  /** Move the cursor one row (dir = 1 down, -1 up) and extend the range. */
  function move(dir) {
    let list = rows();
    if (!active || !anchor || !anchor.isConnected || !cursor || !cursor.isConnected) {
      if (!start()) return false;
      list = rows();
    }
    const i = list.indexOf(cursor);
    const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
    if (next && next !== cursor) moveCursorTo(next);
    applyRange(list);
    return true;
  }

  function isActive() {
    // Gmail re-renders the list after actions and navigation; drop stale state.
    if (active && (!anchor || !anchor.isConnected)) reset();
    return active;
  }

  root.GSK = Object.assign(root.GSK || {}, {
    selection: { start, stop, toggle, move, isActive, reset, rows },
  });
})(globalThis);
