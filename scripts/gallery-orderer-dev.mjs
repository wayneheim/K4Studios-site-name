// Dataset writes should update public previews without reloading the admin
// orderer that is still completing its save/move operation.
export function galleryOrdererDev() {
  const editors = new WeakSet();
  return {
    name: 'k4-gallery-orderer-dev',
    apply: 'serve',
    configureServer(server) {
      server.ws.on('k4:orderer-open', (_data, client) => editors.add(client));
      server.ws.on('k4:orderer-close', (_data, client) => editors.delete(client));
    },
    hotUpdate: {
      order: 'pre',
      handler({ file, modules, server, timestamp }) {
        const normalized = file.replaceAll('\\', '/');
        if (!/\/src\/(?:data\/(?:Galleries|Other)|pages\/Other)\/.+\.mjs$/.test(normalized)) return;
        if (![...server.ws.clients].some(client => editors.has(client))) return;

        // Invalidate both module graphs so the next read sees the saved data.
        // Returning [] prevents Astro's SSR reload broadcast for these changes.
        const invalidated = new Set();
        for (const module of modules) {
          this.environment.moduleGraph.invalidateModule(module, invalidated, timestamp, true);
        }
        if (this.environment.name === 'ssr') {
          for (const client of server.ws.clients) {
            if (!editors.has(client)) client.send({ type: 'full-reload' });
          }
        }
        return [];
      },
    },
  };
}
