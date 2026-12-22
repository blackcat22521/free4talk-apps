// Free4Talk External App protocol, written from the official docs:
// https://github.com/daoquangphuong/app-store/blob/main/Integration-Protocol.md
//
// Free4Talk -> app : ME, PARTICIPANT_LIST, DISPLAY_MODE, READY, MESSAGE
// app -> Free4Talk : READY, MESSAGE { protocol: TCP | UDP, to: 'id1|id2', data }
//
// Events are re-dispatched on window as f4t:me, f4t:participants, f4t:display,
// f4t:ready and f4t:message, with the payload in event.detail.
(function () {
  // Local dev (node dev/server.js) serves the app on :3456 and a fake host on :6969.
  const DEV = location.origin === 'http://localhost:3456';
  const PARENT = DEV ? 'http://localhost:6969' : 'https://www.free4talk.com';

  const post = msg => window.parent.postMessage(msg, PARENT);
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  window.addEventListener('message', e => {
    if (e.source !== window.parent || e.origin !== PARENT) return;
    const m = e.data;
    if (!m || typeof m !== 'object') return;
    switch (m.cmd) {
      case 'ME':
        return emit('f4t:me', m.data);
      case 'PARTICIPANT_LIST':
        return emit('f4t:participants', Array.isArray(m.data) ? m.data : []);
      case 'DISPLAY_MODE':
        return emit('f4t:display', m.data);
      case 'READY':
        return emit('f4t:ready', null);
      case 'MESSAGE':
        // Trust `from` (set by Free4Talk), never an id inside data.
        if (m.from) emit('f4t:message', { from: String(m.from), data: m.data });
        return;
      default:
    }
  });

  // Names and avatars are only shown through Free4Talk's own profile iframe.
  const STYLE_KEYS = [
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight', 'letterSpacing', 'color', 'textAlign',
    'textDecoration', 'textTransform', 'textShadow', 'whiteSpace', 'wordBreak', 'overflowWrap', 'textOverflow',
    'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight', 'overflow',
  ];
  function profile(type, id, style = {}) {
    const q = new URLSearchParams({ type, id });
    STYLE_KEYS.forEach(k => style[k] && q.set(k, style[k]));
    const f = document.createElement('iframe');
    f.src = `${PARENT}/external-app-client.html?${q}`;
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    f.setAttribute('tabindex', '-1');
    f.setAttribute('aria-hidden', 'true');
    f.style.border = 'none';
    f.style.background = 'transparent';
    return f;
  }

  window.F4T = {
    ready: () => post({ cmd: 'READY' }),
    send(to, data, protocol = 'TCP') {
      const ids = [].concat(to).filter(Boolean);
      if (ids.length) post({ cmd: 'MESSAGE', protocol, to: ids.join('|'), data });
    },
    name: (id, style) => profile('name', id, style),
    avatar: (id, style) => profile('avatar', id, style),
  };
})();
