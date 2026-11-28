// Generated from src/browser/learn/dashboard-shell-community.ts by npm run build:browser. Do not edit.
function wireCommunity(root, { apiPost, showLearnDialog }) {
  const search = root.querySelector('[data-community-search]');
  const category = root.querySelector('[data-community-category]');
  const resourceType = root.querySelector('[data-community-resource-type]');
  const mediaType = root.querySelector('[data-community-media-type]');
  const cards = [...root.querySelectorAll('[data-community-card]')];
  const count = root.querySelector('[data-community-count]');
  const empty = root.querySelector('[data-community-empty]');
  const applyFilters = () => {
    const query = (search?.value || '').trim().toLowerCase();
    let shown = 0;
    cards.forEach((card) => {
      const matches =
        (!query || (card.dataset.search || '').includes(query)) &&
        (!category || category.value === 'All' || card.dataset.category === category.value) &&
        (!resourceType || resourceType.value === 'All' || card.dataset.resourceType === resourceType.value) &&
        (!mediaType || mediaType.value === 'All' || card.dataset.mediaType === mediaType.value);
      card.hidden = !matches;
      if (matches) shown += 1;
    });
    if (count) count.textContent = `Showing ${shown} curated ${shown === 1 ? 'resource' : 'resources'}`;
    if (empty) empty.hidden = shown !== 0;
  };
  search?.addEventListener('input', applyFilters);
  [category, resourceType, mediaType].forEach((control) => control?.addEventListener('change', applyFilters));
  root.querySelectorAll('[data-community-flag]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await apiPost(
          `/api/learn/community/resources/${encodeURIComponent(button.dataset.communityFlag || '')}/flag`,
          {}
        );
        button.textContent = 'Flagged';
        showLearnDialog('Sent for Review', 'An AGAPAY administrator will review this resource.', []);
      } catch (error) {
        button.disabled = false;
        showLearnDialog('Could Not Flag Resource', error.message || 'Please try again.', []);
      }
    });
  });
  const dialog = root.querySelector('[data-community-suggest-dialog]');
  const form = root.querySelector('[data-community-suggest-form]');
  const closeDialog = () => {
    if (!dialog) return;
    dialog.hidden = true;
    dialog.style.display = 'none';
  };
  root.querySelectorAll('[data-community-suggest]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!dialog) return;
      dialog.hidden = false;
      dialog.style.display = 'flex';
    });
  });
  root
    .querySelectorAll('[data-community-suggest-close]')
    .forEach((button) => button.addEventListener('click', closeDialog));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = form.querySelector('[data-community-suggest-status]');
    const submit = form.querySelector('button[type="submit"]');
    const values = new FormData(form);
    if (submit) submit.disabled = true;
    if (status) status.textContent = 'Sending your suggestion for review...';
    try {
      await apiPost('/api/learn/community/resources', {
        title: values.get('resourceTitle'),
        url: values.get('url'),
        category: values.get('category'),
        resourceType: values.get('resourceType'),
        mediaType: values.get('mediaType'),
        ageRange: values.get('ageRange'),
        tags: values.get('tags'),
        description: values.get('description'),
      });
      form.reset();
      closeDialog();
      showLearnDialog(
        'Resource Submitted',
        'Thank you. The resource is now in the AGAPAY moderation queue and will not appear publicly until it is approved.',
        []
      );
    } catch (error) {
      if (status) status.textContent = error.message || 'The resource could not be submitted.';
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}
export { wireCommunity };
