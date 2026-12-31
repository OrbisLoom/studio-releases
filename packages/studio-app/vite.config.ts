import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const STUDIO_SHELL_HMR_SHIELD = `<script data-orbis-shell-hmr-shield="1">
(function () {
  var heldCount = 0;
  var NativeWS = window.WebSocket;
  if (typeof NativeWS !== 'function') return;

  function shouldHoldShellHmr() {
    return Boolean(window.__ORBIS_PLAY_ACTIVE__) && !Boolean(window.__ORBIS_AUTO_HMR__);
  }

  function WrappedStudioWebSocket(url, protocols) {
    var ws = arguments.length > 1 ? new NativeWS(url, protocols) : new NativeWS(url);
    var isViteHmr =
      protocols === 'vite-hmr' ||
      (Array.isArray(protocols) && protocols.indexOf('vite-hmr') !== -1);
    if (isViteHmr) {
      ws.addEventListener('message', function (ev) {
        if (!shouldHoldShellHmr()) return;
        try {
          var msg = JSON.parse(String(ev.data || ''));
          if (msg && (msg.type === 'update' || msg.type === 'full-reload' || msg.type === 'prune')) {
            ev.stopImmediatePropagation();
            heldCount += 1;
            window.__ORBIS_SHELL_HELD_HMR__ = heldCount;
            window.dispatchEvent(new CustomEvent('orbis:shell-hmr-held', { detail: { count: heldCount } }));
          }
        } catch (_) {}
      });
    }
    return ws;
  }
  WrappedStudioWebSocket.prototype = NativeWS.prototype;
  WrappedStudioWebSocket.CONNECTING = NativeWS.CONNECTING;
  WrappedStudioWebSocket.OPEN = NativeWS.OPEN;
  WrappedStudioWebSocket.CLOSING = NativeWS.CLOSING;
  WrappedStudioWebSocket.CLOSED = NativeWS.CLOSED;
  window.WebSocket = WrappedStudioWebSocket;
})();
</script>`;

function studioPlayModeHmrShield(): Plugin {
  let isServe = false;
  return {
    name: 'orbis-studio-play-hmr-shield',
    configResolved(cfg) {
      isServe = cfg.command === 'serve';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (!isServe || html.includes('data-orbis-shell-hmr-shield="1"')) return html;
        return html.replace(/<head[^>]*>/i, (m) => `${m}\n${STUDIO_SHELL_HMR_SHIELD}`);
      },
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [studioPlayModeHmrShield(), react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: 5195,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
