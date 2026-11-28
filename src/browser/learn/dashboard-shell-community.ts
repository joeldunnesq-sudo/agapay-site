import type { LearnShellBindings } from './dashboard-shell.js';
import type { LearnShellError } from './dashboard-shell-contracts.js';

type CommunityActions = Pick<LearnShellBindings, 'apiPost' | 'showLearnDialog'>;

export function wireCommunity(root: HTMLElement, { apiPost, showLearnDialog }: CommunityActions) {
  const search = root.querySelector<HTMLInputElement>('[data-community-search]');
  const category = root.querySelector<HTMLSelectElement>('[data-community-category]');
  const resourceType = root.querySelector<HTMLSelectElement>('[data-community-resource-type]');
  const mediaType = root.querySelector<HTMLSelectElement>('[data-community-media-type]');
  const cards = [...root.querySelectorAll<HTMLElement>('[data-community-card]')];
  const count = root.querySelector<HTMLElement>('[data-community-count]');
  const empty = root.querySelector<HTMLElement>('[data-community-empty]');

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

  root.querySelectorAll<HTMLButtonElement>('[data-community-flag]').forEach((button) => {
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
        showLearnDialog('Could Not Flag Resource', (error as LearnShellError).message || 'Please try again.', []);
      }
    });
  });

  const dialog = root.querySelector<HTMLElement>('[data-community-suggest-dialog]');
  const form = root.querySelector<HTMLFormElement>('[data-community-suggest-form]');
  const closeDialog = () => {
    if (!dialog) return;
    dialog.hidden = true;
    dialog.style.display = 'none';
  };
  root.querySelectorAll<HTMLButtonElement>('[data-community-suggest]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!dialog) return;
      dialog.hidden = false;
      dialog.style.display = 'flex';
    });
  });
  root
    .querySelectorAll<HTMLButtonElement>('[data-community-suggest-close]')
    .forEach((button) => button.addEventListener('click', closeDialog));
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const status = form.querySelector<HTMLElement>('[data-community-suggest-status]');
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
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
      if (status) status.textContent = (error as LearnShellError).message || 'The resource could not be submitted.';
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}
