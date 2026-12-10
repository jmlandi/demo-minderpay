/**
 * What it is: the app's own click tracking. Reports clicks on elements marked with data-track.
 * Why it exists: no vendor SDK or autocapture runs in the browser. Only the element's id and the screen name
 *   are sent, to this app, which checks them and forwards to the providers. No text, URL or form value is read.
 *   Without JavaScript the app works the same; only click events are missing.
 * Used by: views/layouts/AppLayout.tsx.
 */
document.addEventListener('click', (event) => {
  const element = event.target instanceof Element ? event.target.closest('[data-track]') : null;
  if (!element) return;
  // sendBeacon still delivers when the click navigates away from the page.
  navigator.sendBeacon(
    '/events/click',
    new URLSearchParams({ elementId: element.dataset.track, screen: document.body.dataset.screen }),
  );
});
