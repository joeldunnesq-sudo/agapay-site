'use strict';

// Compatibility boundary for incrementally extracting parish dashboard features.
// Feature scripts remain classic scripts while app.js still exposes shared globals,
// but every extracted feature must register a stable lifecycle contract here.
(function createParishFeatureRegistry(global: Window) {
  const definitions = new Map<string, Readonly<ParishRegisteredFeature>>();
  const assetLoads = new WeakMap<HTMLElement, Promise<void>>();
  const tabStyleLoads = new Map<string, Promise<void>>();
  const styledTabs = new Set<string>();
  let tabSelection = 0;

  function loadAsset(template: HTMLTemplateElement, source: HTMLLinkElement | HTMLScriptElement) {
    const existing = assetLoads.get(source);
    if (existing) return existing;

    // A fresh script element executes after insertion. Keep styles at the template's cascade position.
    const asset =
      source instanceof HTMLScriptElement ? document.createElement('script') : document.createElement('link');
    for (const { name, value } of source.attributes) asset.setAttribute(name, value);
    if (asset instanceof HTMLScriptElement) asset.async = false;
    const pending = new Promise<void>((resolve, reject) => {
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

  async function loadTemplateAssets(template: HTMLTemplateElement): Promise<void> {
    const sources = template.content.querySelectorAll<HTMLLinkElement | HTMLScriptElement>(
      'link[rel="stylesheet"][href], script[src]'
    );
    // Fetch in parallel. Classic scripts with async=false still execute in insertion order.
    const results = await Promise.allSettled(Array.from(sources, (source) => loadAsset(template, source)));
    if (results.some((result) => result.status === 'rejected'))
      throw new Error('Dashboard assets could not be loaded.');
  }

  async function loadAssets(id: string): Promise<void> {
    const template = document.getElementById(id);
    if (!(template instanceof HTMLTemplateElement)) throw new Error('Dashboard assets are unavailable.');
    await loadTemplateAssets(template);
  }

  function prepareTab(tab: string): Promise<boolean> | null {
    const selection = ++tabSelection;
    if (styledTabs.has(tab)) return null;
    let pending = tabStyleLoads.get(tab);
    if (!pending) {
      const templates = Array.from(
        document.querySelectorAll<HTMLTemplateElement>('template[data-parish-tab-styles]')
      ).filter((template) => template.dataset.parishTabStyles?.split(' ').includes(tab));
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
      (error: unknown) => {
        if (selection === tabSelection) throw error;
        return false;
      }
    );
  }

  function register(id: string, definition: ParishFeatureDefinition) {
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

  function get(id: 'commerce'): Readonly<ParishCommerceFeature> | null;
  function get(id: unknown): Readonly<ParishRegisteredFeature> | null;
  function get(id: unknown) {
    return definitions.get(String(id || '').trim()) || null;
  }

  function list() {
    return Array.from(definitions.values());
  }

  global.ParishFeatureRegistry = Object.freeze({ register, get, list, loadAssets, prepareTab });
})(window);
