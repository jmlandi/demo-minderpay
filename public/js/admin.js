/*
 * What it is: the feedback of the admin panel in the browser: messages that can be closed, a busy state on every
 *   form, and a question before the actions that delete things.
 * Why it exists: the analyst sees that a click was received, and cannot send the same form twice. Every form still
 *   works without this file.
 * Used by: admin/AdminLayout.tsx. Plain script with no dependencies and no HTML strings: text goes in with
 *   textContent only.
 */
(function () {
  'use strict';

  var OK_MESSAGE_MS = 6000;
  /** The forms sent from this page, with their buttons, so the Back button can restore them. */
  var sent = [];

  Array.prototype.forEach.call(document.querySelectorAll('[data-banner]'), function (banner) {
    var close = banner.querySelector('[data-banner-close]');
    function hide() {
      banner.hidden = true;
    }
    if (close) {
      close.hidden = false;
      close.addEventListener('click', hide);
    }
    if (banner.getAttribute('data-banner') === 'ok') window.setTimeout(hide, OK_MESSAGE_MS);
  });

  function setBusy(form, button) {
    form.dataset.busy = 'true';
    var label = button && button.getAttribute('data-busy-label');
    if (!label) return;
    sent.push({ form: form, button: button, text: button.textContent });
    button.textContent = label;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (form.dataset.busy) {
      event.preventDefault();
      return;
    }
    var question = form.getAttribute('data-confirm');
    if (question && !window.confirm(question)) {
      event.preventDefault();
      return;
    }
    setBusy(form, event.submitter);
  });

  // The browser can bring this page back from memory with its buttons still busy.
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    sent.splice(0).forEach(function (item) {
      delete item.form.dataset.busy;
      item.button.textContent = item.text;
      item.button.disabled = false;
      item.button.removeAttribute('aria-busy');
    });
  });
})();
