/*
 * What it is: the waiting state of the agent screens (chat and summary) in the browser: a pending bubble or a
 *   skeleton, buttons that cannot be pressed twice, and links that wait.
 * Why it exists: an answer can take up to 20 seconds, and without a sign the person presses again, which is a new
 *   paid model call. The server already refuses a second run for the same account, so every page still works
 *   without this file.
 * Used by: AppLayout.tsx (loaded with defer). Plain script with no dependencies and no HTML strings: text goes in
 *   with textContent only. The page marks what it needs with data-agent-* attributes:
 *   data-agent-form (a form that asks the agent), data-agent-lock (a link or button that waits),
 *   data-agent-list / data-agent-user / data-agent-question / data-agent-pending / data-agent-status
 *   (the chat bubbles), data-agent-intro and data-agent-answer (what the pending state replaces).
 */
(function () {
  'use strict';

  var SLOW_MS = 8000;
  var LOCKED_CLASS = 'is-locked';

  var busy = false;
  var slowTimer = null;
  /** What to undo when the browser brings this page back from memory with the waiting state still on. */
  var undo = [];

  function all(root, selector) {
    return Array.prototype.slice.call(root.querySelectorAll(selector));
  }

  /** Shows or hides an element and remembers how it was. */
  function setHidden(element, hidden) {
    var before = element.hidden;
    element.hidden = hidden;
    undo.push(function () {
      element.hidden = before;
    });
  }

  function setText(element, text) {
    var before = element.textContent;
    element.textContent = text;
    undo.push(function () {
      element.textContent = before;
    });
  }

  function disableButton(button) {
    var before = button.disabled;
    button.disabled = true;
    undo.push(function () {
      button.disabled = before;
    });
  }

  /** The pressed button says what is going on and tells screen readers it is busy. */
  function markPressed(button) {
    var label = button.getAttribute('data-busy-label');
    if (label) setText(button, label);
    button.setAttribute('aria-busy', 'true');
    undo.push(function () {
      button.removeAttribute('aria-busy');
    });
  }

  function lock(element) {
    element.setAttribute('aria-disabled', 'true');
    element.classList.add(LOCKED_CLASS);
    undo.push(function () {
      element.removeAttribute('aria-disabled');
      element.classList.remove(LOCKED_CLASS);
    });
  }

  /** A locked link or button does nothing while the agent works, and is not counted as a click by track.js. */
  function blockWhileBusy(event) {
    if (!busy) return;
    event.preventDefault();
    event.stopPropagation();
  }

  all(document, '[data-agent-lock]').forEach(function (element) {
    element.addEventListener('click', blockWhileBusy, true);
  });

  /** Puts the question the person just sent into the hidden bubble. */
  function showQuestion(form) {
    var field = form.querySelector('[name="question"]');
    var text = field && typeof field.value === 'string' ? field.value.trim() : '';
    all(document, '[data-agent-question]').forEach(function (target) {
      setText(target, text);
    });
  }

  /** Shows the pending bubble or skeleton, and hides what it replaces. */
  function showPending() {
    all(document, '[data-agent-intro], [data-agent-answer]').forEach(function (element) {
      setHidden(element, true);
    });
    all(document, '[data-agent-list], [data-agent-user], [data-agent-pending]').forEach(function (element) {
      setHidden(element, false);
    });
    var pending = document.querySelector('[data-agent-pending]');
    if (pending && typeof pending.scrollIntoView === 'function') pending.scrollIntoView({ block: 'end' });
  }

  /** After a while the status line says the work is still going, so the person does not think it froze. */
  function watchSlow() {
    all(document, '[data-agent-pending]').forEach(function (pending) {
      var status = pending.querySelector('[data-agent-status]');
      var slowText = pending.getAttribute('data-slow-text');
      if (!status || !slowText) return;
      var original = status.textContent;
      slowTimer = window.setTimeout(function () {
        status.textContent = slowText;
      }, SLOW_MS);
      undo.push(function () {
        status.textContent = original;
      });
    });
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form || form.getAttribute('data-agent-form') === null) return;
    if (busy) {
      event.preventDefault();
      return;
    }
    busy = true;
    var pressed = event.submitter || form.querySelector('button');
    showQuestion(form);
    all(document, '[data-agent-form]').forEach(function (agentForm) {
      all(agentForm, 'button').forEach(disableButton);
    });
    all(document, '[data-agent-lock]').forEach(lock);
    if (pressed) markPressed(pressed);
    showPending();
    watchSlow();
  });

  // The browser can bring this page back from memory in its waiting state.
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted || !busy) return;
    busy = false;
    if (slowTimer !== null) window.clearTimeout(slowTimer);
    slowTimer = null;
    undo.splice(0).reverse().forEach(function (restore) {
      restore();
    });
  });
})();
