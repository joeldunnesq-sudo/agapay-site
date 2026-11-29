// These DTOs describe the existing authenticated Library API, not runtime validation.
interface DonorLibraryResource {
  id: string;
  title: string;
  description?: string | null;
  category: string;
  resourceType: string;
  url?: string | null;
  pinned?: boolean;
  source?: 'placeholder' | 'parish-website' | 'agapay';
}
interface DonorLibraryPayload {
  available?: boolean;
  resources?: DonorLibraryResource[];
  starterResources?: DonorLibraryResource[];
  guideResources?: DonorLibraryResource[];
  websiteResources?: DonorLibraryResource[];
  parish?: { name?: string } | null;
  error?: string;
}
interface DonorLibraryState {
  resources: DonorLibraryResource[];
  query: string;
  category: string;
}
const libraryCategoryLabels: Readonly<Partial<Record<string, string>>> = Object.freeze({
  prayer_worship: 'Prayer & Worship',
  faith_formation: 'Faith Formation',
  newcomers: 'Newcomers',
  ministries: 'Ministries',
  forms_policies: 'Forms & Policies',
  pastoral_letters: 'Pastoral Letters',
  parish_life: 'Parish Life',
});
const libraryState: DonorLibraryState = { resources: [], query: '', category: '' };

function libraryEscape(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function libraryStatus(message: string, tone = '') {
  const element = document.getElementById('libraryStatus');
  if (!element) return;
  element.hidden = !message;
  element.textContent = message || '';
  if (tone) element.dataset.state = tone;
  else delete element.dataset.state;
}

function libraryIcon(type: string) {
  return type === 'pdf'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5"/><path d="M9 15h6M9 18h4"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7.1l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7"/><path d="M14 10a4 4 0 0 0-5.7-.1l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7"/></svg>';
}

function visibleLibraryResources() {
  const query = libraryState.query.toLowerCase();
  return libraryState.resources.filter((resource) => {
    if (libraryState.category && resource.category !== libraryState.category) return false;
    if (!query) return true;
    return `${resource.title} ${resource.description} ${libraryCategoryLabels[resource.category] || ''}`
      .toLowerCase()
      .includes(query);
  });
}

function renderLibrary() {
  const grid = document.getElementById('libraryGrid');
  if (!grid) return;
  const resources = visibleLibraryResources();
  if (!resources.length) {
    grid.innerHTML = `<div class="library-empty"><strong>${libraryState.resources.length ? 'No resources match your search' : 'Your parish library is ready'}</strong><p>${libraryState.resources.length ? 'Try another word or category.' : 'Parish staff have not published any resources yet.'}</p></div>`;
    return;
  }
  grid.innerHTML = resources
    .map((resource) => {
      const isPdf = resource.resourceType === 'pdf';
      const isDocument = isPdf || resource.resourceType === 'public_pdf';
      const href = isPdf ? '#' : resource.url;
      const pdfAction = isPdf ? ` data-library-pdf="${libraryEscape(resource.id)}"` : '';
      const source =
        resource.source === 'placeholder'
          ? '<span class="library-pin library-placeholder">Placeholder</span>'
          : resource.source === 'parish-website'
            ? '<span class="library-pin library-placeholder">Parish website</span>'
            : resource.source === 'agapay'
              ? '<span class="library-pin library-placeholder">AGAPAY guide</span>'
              : resource.pinned
                ? '<span class="library-pin">Featured</span>'
                : '';
      return `<article class="library-card${resource.pinned ? ' is-pinned' : ''}">
      <div class="library-card-head"><span class="library-card-type">${libraryIcon(isDocument ? 'pdf' : 'link')}${isDocument ? 'PDF document' : 'Article link'}</span>${source}</div>
      <h2>${libraryEscape(resource.title)}</h2><p>${libraryEscape(resource.description || (isPdf ? 'A document from your parish.' : 'A recommended resource from your parish.'))}</p>
      <footer class="library-card-footer"><span class="library-category">${libraryEscape(libraryCategoryLabels[resource.category] || 'Parish Life')}</span><a class="library-open" href="${libraryEscape(href)}"${pdfAction} target="_blank" rel="noopener noreferrer">${isDocument ? 'Open PDF' : 'Read article'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg></a></footer>
    </article>`;
    })
    .join('');
}

async function openLibraryPdf(resourceId: string) {
  const preview = window.open('', '_blank');
  if (preview) preview.opener = null;
  try {
    const headers = window.MyAgapayShell?.authHeaders() || {};
    const response = await fetch(`/api/donor/library/${encodeURIComponent(resourceId)}/file`, {
      headers,
      cache: 'no-store',
    });
    if (window.MyAgapayShell?.handleUnauthorized(response)) {
      preview?.close();
      return;
    }
    if (!response.ok) {
      const payload: DonorLibraryPayload = await response.json().catch(() => ({}));
      throw new Error(payload.error || 'Unable to open this PDF.');
    }
    const objectUrl = URL.createObjectURL(await response.blob());
    if (preview) preview.location.replace(objectUrl);
    else window.location.href = objectUrl;
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  } catch (caught) {
    const error = caught as Error;
    preview?.close();
    libraryStatus(error.message || 'Unable to open this PDF.', 'error');
  }
}

async function loadLibrary() {
  try {
    const headers = window.MyAgapayShell?.authHeaders() || {};
    const response = await fetch('/api/donor/library', { headers, cache: 'no-store' });
    if (window.MyAgapayShell?.handleUnauthorized(response)) return;
    const payload: DonorLibraryPayload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Unable to load the Parish Library.');
    const resources = payload.available ? payload.resources || [] : [];
    const starters = resources.length ? [] : payload.starterResources || [];
    const website = payload.websiteResources || [];
    const seen = new Set<string>();
    libraryState.resources = [
      ...resources,
      ...website.map((resource): DonorLibraryResource => ({ ...resource, source: 'parish-website' })),
      ...(payload.guideResources || []).map((resource): DonorLibraryResource => ({ ...resource, source: 'agapay' })),
      ...starters.map((resource): DonorLibraryResource => ({ ...resource, source: 'placeholder' })),
    ].filter((resource) => {
      const key = resource.url || resource.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const starterNote = document.getElementById('libraryStarterNote');
    if (starterNote) starterNote.hidden = !starters.length;
    const title = document.getElementById('libraryCollectionTitle');
    if (title) title.textContent = resources.length || website.length ? 'From your parish' : 'Starter collection';
    const parishName = document.getElementById('libraryParishName');
    if (parishName && payload.parish?.name) parishName.textContent = payload.parish.name;
    libraryStatus('');
    renderLibrary();
  } catch (caught) {
    const error = caught as Error;
    libraryStatus(error.message || 'Unable to load the Parish Library.', 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('librarySearch')?.addEventListener('input', (event) => {
    libraryState.query = (event.target as HTMLInputElement).value.trim();
    renderLibrary();
  });
  document.getElementById('libraryCategory')?.addEventListener('change', (event) => {
    libraryState.category = (event.target as HTMLSelectElement).value;
    renderLibrary();
  });
  document.getElementById('libraryGrid')?.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLElement>('[data-library-pdf]');
    if (!link) return;
    event.preventDefault();
    void openLibraryPdf(link.dataset.libraryPdf!);
  });
  void loadLibrary();
});
