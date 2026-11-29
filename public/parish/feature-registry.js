// Generated from src/browser/parish/feature-registry.ts by npm run build:browser. Do not edit.
'use strict';
(function createParishFeatureRegistry(global) {
  const definitions = /* @__PURE__ */ new Map();
  const assetLoads = /* @__PURE__ */ new WeakMap();
  const tabStyleLoads = /* @__PURE__ */ new Map();
  const styledTabs = /* @__PURE__ */ new Set();
  let tabSelection = 0;
  function loadAsset(template, source) {
    const existing = assetLoads.get(source);
    if (existing) return existing;
    const asset =
      source instanceof HTMLScriptElement ? document.createElement('script') : document.createElement('link');
    for (const { name, value } of source.attributes) asset.setAttribute(name, value);
    if (asset instanceof HTMLScriptElement) asset.async = false;
    const pending = new Promise((resolve, reject) => {
      asset.addEventListener('load', () => resolve(), { once: true });
      asset.addEventListener(
        'error',
        () => {
          asset.remove();
          assetLoads.delete(source);
          reject(new Error('A dashboard asset could not be loaded.'));
        },
        { once: true }
      );
      template.before(asset);
    });
    assetLoads.set(source, pending);
    return pending;
  }
  async function loadTemplateAssets(template) {
    const sources = template.content.querySelectorAll('link[rel="stylesheet"][href], script[src]');
    const results = await Promise.allSettled(Array.from(sources, (source) => loadAsset(template, source)));
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Dashboard assets could not be loaded.');
  }
  async function loadAssets(id) {
    const template = document.getElementById(id);
    if (!(template instanceof HTMLTemplateElement)) throw new Error('Dashboard assets are unavailable.');
    await loadTemplateAssets(template);
  }
  function prepareTab(tab) {
    const selection = ++tabSelection;
    if (styledTabs.has(tab)) return null;
    let pending = tabStyleLoads.get(tab);
    if (!pending) {
      const templates = Array.from(document.querySelectorAll('template[data-parish-tab-styles]')).filter((template) =>
        template.dataset.parishTabStyles?.split(' ').includes(tab)
      );
      if (!templates.length) return null;
      pending = Promise.all(templates.map(loadTemplateAssets))
        .then(() => {
          styledTabs.add(tab);
        })
        .finally(() => tabStyleLoads.delete(tab));
      tabStyleLoads.set(tab, pending);
    }
    return pending.then(
      () => selection === tabSelection,
      (error) => {
        if (selection === tabSelection) throw error;
        return false;
      }
    );
  }
  function register(id, definition) {
    const featureId = String(id || '').trim();
    if (!/^[a-z][a-z0-9-]*$/.test(featureId)) {
      throw new TypeError('Parish feature IDs must use lowercase kebab-case.');
    }
    if (!definition || typeof definition !== 'object' || typeof definition.load !== 'function') {
      throw new TypeError(`Parish feature "${featureId}" must provide a load() function.`);
    }
    if (definitions.has(featureId)) {
      throw new Error(`Parish feature "${featureId}" is already registered.`);
    }
    const frozenDefinition = Object.freeze({ ...definition, id: featureId });
    definitions.set(featureId, frozenDefinition);
    return frozenDefinition;
  }
  function get(id) {
    return definitions.get(String(id || '').trim()) || null;
  }
  function list() {
    return Array.from(definitions.values());
  }
  global.ParishFeatureRegistry = Object.freeze({ register, get, list, loadAssets, prepareTab });
})(window);
