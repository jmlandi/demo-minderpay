/*
 * What it is: the browser side of the "Live" admin screen. It opens the event stream and shows each event as a row,
 *   newest first, with filters and a pause button.
 * Why it exists: the analyst sees each event within a second of it happening, without reloading the page.
 * Used by: admin/AdminPages.tsx (LivePage). Plain script with no dependencies; every value goes in with textContent,
 *   never as HTML, so an event property can never run as code.
 */
(function () {
  'use strict';

  var MAX_ROWS = 200;
  var KIND_LABEL = { event: 'Event', ai_turn: 'AI reply', rejected: 'Rejected' };
  var MODE_LABEL = { simulacao: 'Dry run', enviado: 'Sent' };
  var TIME_FORMAT = new Intl.DateTimeFormat('en-US', { timeStyle: 'medium', timeZone: 'America/Sao_Paulo' });
  var DEST_LABEL = { amplitude: 'Amplitude', braze: 'Braze', airbridge: 'AirBridge', amplitude_ai: 'Amplitude AI' };

  var list = document.getElementById('live-list');
  var statusLine = document.getElementById('live-status');
  var nameFilter = document.getElementById('live-filter-name');
  var kindFilter = document.getElementById('live-filter-kind');
  var pauseButton = document.getElementById('live-pause');
  if (!list || !statusLine || !nameFilter || !kindFilter || !pauseButton) return;
  if (!window.EventSource) {
    statusLine.textContent = 'This browser cannot show live events.';
    return;
  }

  var paused = false;
  var queue = [];
  var lastShownId = 0;

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function timeOf(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '';
    return TIME_FORMAT.format(date);
  }

  function buildRow(entry) {
    var row = element('li', 'm-admin__live-row');
    row.dataset.kind = entry.kind;
    row.dataset.search = String(entry.name).toLowerCase();

    var head = element('div', 'm-admin__live-head');
    head.appendChild(element('span', 'm-admin__live-time', timeOf(entry.at)));
    head.appendChild(element('strong', 'm-admin__live-name', entry.name));
    head.appendChild(element('span', 'm-admin__live-kind', KIND_LABEL[entry.kind] || entry.kind));
    row.appendChild(head);

    var destinations = element('ul', 'm-admin__live-dests');
    entry.destinations.forEach(function (destination) {
      var sent = destination.mode === 'enviado';
      var label = (DEST_LABEL[destination.name] || destination.name) + ': ' + (MODE_LABEL[destination.mode] || destination.mode);
      destinations.appendChild(element('li', 'm-admin__live-mode m-admin__live-mode--' + (sent ? 'enviado' : 'simulacao'), label));
    });
    row.appendChild(destinations);

    var props = element('dl', 'm-admin__live-props');
    Object.keys(entry.properties).forEach(function (key) {
      props.appendChild(element('dt', '', key));
      props.appendChild(element('dd', '', String(entry.properties[key])));
    });
    row.appendChild(props);
    return row;
  }

  function visible(row) {
    var name = nameFilter.value.trim().toLowerCase();
    var kind = kindFilter.value;
    var kindOk = kind === 'todos' || row.dataset.kind === kind;
    var nameOk = name === '' || row.dataset.search.indexOf(name) !== -1;
    return kindOk && nameOk;
  }

  function applyFilters() {
    Array.prototype.forEach.call(list.children, function (row) {
      row.classList.toggle('m-admin__live-row--hidden', !visible(row));
    });
  }

  function show(entry) {
    var row = buildRow(entry);
    row.classList.toggle('m-admin__live-row--hidden', !visible(row));
    list.insertBefore(row, list.firstChild);
    while (list.children.length > MAX_ROWS) list.removeChild(list.lastChild);
  }

  function receive(entry) {
    if (entry.id <= lastShownId) return;
    lastShownId = entry.id;
    if (paused) {
      queue.push(entry);
      pauseButton.textContent = 'Resume (' + queue.length + ' new)';
      return;
    }
    show(entry);
  }

  pauseButton.addEventListener('click', function () {
    paused = !paused;
    pauseButton.setAttribute('aria-pressed', String(paused));
    if (paused) {
      pauseButton.textContent = 'Resume';
      return;
    }
    queue.splice(0).forEach(show);
    pauseButton.textContent = 'Pause';
  });
  nameFilter.addEventListener('input', applyFilters);
  kindFilter.addEventListener('change', applyFilters);

  var source = new EventSource('/admin/ao-vivo/stream');
  source.addEventListener('entry', function (event) {
    var entry;
    try {
      entry = JSON.parse(event.data);
    } catch (error) {
      return;
    }
    receive(entry);
  });
  source.onopen = function () {
    statusLine.textContent = 'Connected. Events show up here.';
  };
  source.onerror = function () {
    statusLine.textContent =
      source.readyState === EventSource.CLOSED
        ? 'The connection was refused or ended. Close other admin tabs and reload the page.'
        : 'Reconnecting…';
  };
})();
