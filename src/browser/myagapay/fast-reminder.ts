(() => {
  const id = new URLSearchParams(location.search).get('fastReminder');
  const card = document.getElementById('parishFastReminder');
  if (!card || !id) return;
  const message = card.querySelector<HTMLElement>('[data-fast-message]')!;
  const headers = window.MyAgapayShell?.authHeaders({ 'Content-Type': 'application/json' });
  const interact = (action: 'open' | 'give' | 'serve') =>
    fetch('/api/donor/fast-reminder', {
      method: 'POST',
      headers,
      body: JSON.stringify({ id, action }),
      keepalive: action !== 'open',
    });
  type Reminder = { name: string; note: string; fund: string; give: string; serve: string };
  card.hidden = false;
  message.textContent = 'Loading your parish reminder…';
  void interact('open')
    .then(async (response) => {
      if (window.MyAgapayShell?.handleUnauthorized(response)) return;
      if (!response.ok) {
        message.textContent = response.status === 404 ? 'This reminder has ended.' : 'The reminder could not load.';
        return;
      }
      const data: Reminder = await response.json();
      card.querySelector('h2')!.textContent = data.name;
      card.querySelector('[data-fast-note]')!.textContent =
        data.note || 'As we begin the fast, make time for prayer and help someone in need.';
      message.textContent = '';
      for (const [action, href, title] of [
        ['give', data.give, 'Give to ' + data.fund],
        ['serve', data.serve, 'Ways to serve'],
      ] as const) {
        if (!href) continue;
        const link = card.querySelector<HTMLAnchorElement>('[data-fast-' + action + ']')!;
        link.textContent = title;
        link.href = href;
        link.hidden = false;
        link.addEventListener('click', () => void interact(action).catch(() => {}));
      }
      card.focus();
    })
    .catch(() => {
      message.textContent = 'The reminder could not load.';
    });
})();
