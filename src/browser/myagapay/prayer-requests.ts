// Member-facing response shapes exclude the administrative identity/moderation fields.
interface MemberPrayerRequest {
  id: string;
  body: string;
  visibility: string;
  status: string;
  requesterName: string;
  createdAt: number;
  anonymous: boolean;
  mine: boolean;
  prayedByMe: boolean;
  prayerCount: number;
  declineReason?: string;
}
interface MemberPrayerSettings {
  pastoralNotice?: string;
  allowAnonymous?: boolean;
}
interface MemberPrayerPayload {
  requests?: MemberPrayerRequest[];
  settings?: MemberPrayerSettings;
  approvalRequired?: boolean;
  privateOnly?: boolean;
  prayed?: boolean;
  prayerCount?: number;
  error?: string;
}
interface MemberPrayerState {
  requests: MemberPrayerRequest[];
  settings: MemberPrayerSettings | null;
  mineOnly: boolean;
  privateOnly: boolean;
  filter: string;
  reportRequestId: string;
}
type PrayerComposerForm = HTMLFormElement & {
  elements: HTMLFormControlsCollection & { prayerVisibility?: RadioNodeList | HTMLInputElement };
};
const prayerState: MemberPrayerState = {
  requests: [],
  settings: null,
  mineOnly: false,
  privateOnly: false,
  filter: 'all',
  reportRequestId: '',
};
const PRAYER_CANDLE_ICON =
  '<svg class="prayer-candle-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.5c1.75 1.9 2.7 3.45 2.7 5.05a2.7 2.7 0 0 1-5.4 0c0-1.6.95-3.15 2.7-5.05Z"/><path d="M8.5 10.5h7l-.85 10h-5.3l-.85-10Z"/><path d="M7.5 20.5h9"/><path d="M9.5 14.5h5"/></svg>';

function prayerEscape(value: unknown) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function prayerHeaders(extra: Record<string, string> = { 'Content-Type': 'application/json' }) {
  return window.MyAgapayShell?.authHeaders(extra) || extra;
}

async function prayerFetch(path: string, options: RequestInit = {}): Promise<MemberPrayerPayload | null> {
  const response = await fetch(path, { ...options, headers: prayerHeaders(), cache: 'no-store' });
  if (window.MyAgapayShell?.handleUnauthorized(response)) return null;
  const payload: MemberPrayerPayload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Unable to load Prayer Requests.');
  return payload;
}

function prayerStatus(message: string, state = '') {
  const target = document.getElementById('prayerStatus');
  if (!target) return;
  target.hidden = !message;
  target.textContent = message || '';
  if (state) target.dataset.state = state;
  else delete target.dataset.state;
}

function prayerDate(value: unknown) {
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const currentDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const requestDay = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const daysAgo = Math.round((currentDay.getTime() - requestDay.getTime()) / 86400000);
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  if (daysAgo > 1 && daysAgo < 7) return `${daysAgo} days ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

function prayerStatusLabel(request: MemberPrayerRequest) {
  if (request.visibility === 'clergy_only' && request.status === 'active') return 'Clergy only';
  return (
    (
      {
        pending: 'Awaiting review',
        active: 'Parish only',
        answered: 'Answered',
        flagged: 'Under review',
        declined: 'Declined',
        archived: 'Archived',
      } as Readonly<Partial<Record<string, string>>>
    )[request.status] || request.status
  );
}

function visiblePrayerRequests() {
  if (prayerState.filter === 'all') return prayerState.requests;
  return prayerState.requests.filter((request) => request.status === prayerState.filter);
}

function renderPrayerRequests() {
  const target = document.getElementById('prayerRequestList');
  if (!target) return;
  const requests = visiblePrayerRequests();
  if (!requests.length) {
    target.innerHTML = `<div class="koinonia-empty-state prayer-empty-state"><span aria-hidden="true">${PRAYER_CANDLE_ICON}</span><strong>${prayerState.mineOnly ? 'You have no requests in this view' : 'No prayer requests in this view'}</strong><p>${prayerState.mineOnly ? 'Share a request whenever you would like your parish to pray with you.' : 'Choose another filter or return later.'}</p>${prayerState.mineOnly ? '<button class="btn btn-gold" type="button" onclick="openPrayerComposer()">Share a request</button>' : ''}</div>`;
    return;
  }
  target.innerHTML = requests
    .map((request) => {
      const statusClass = `is-${prayerEscape(request.status)}`;
      const name = request.mine
        ? request.anonymous
          ? 'You · anonymous to parishioners'
          : 'You'
        : request.requesterName;
      const canPray = request.visibility === 'parish_members' && ['active', 'answered'].includes(request.status);
      const canAnswer = request.mine && request.status === 'active';
      const canArchive = request.mine && ['pending', 'active', 'flagged'].includes(request.status);
      const canReport =
        !request.mine && request.visibility === 'parish_members' && ['active', 'answered'].includes(request.status);
      return `<article class="prayer-request-card ${statusClass}">
      <header><span class="prayer-request-avatar" aria-hidden="true">${
        request.anonymous && !request.mine
          ? 'A'
          : prayerEscape(
              String(name || 'P')
                .slice(0, 1)
                .toUpperCase()
            )
      }</span><div><strong>${prayerEscape(name)}</strong><small>${prayerEscape(prayerDate(request.createdAt))}</small></div><em>${prayerEscape(prayerStatusLabel(request))}</em></header>
      <p>${prayerEscape(request.body)}</p>
      ${request.status === 'declined' && request.declineReason ? `<aside><strong>Parish response</strong><span>${prayerEscape(request.declineReason)}</span></aside>` : ''}
      <footer><span>${canPray ? `${request.prayerCount} parishioner${request.prayerCount === 1 ? '' : 's'} prayed` : 'Shared with your parish'}</span><div>${canReport ? `<button class="prayer-report-link" type="button" onclick="openPrayerReport('${prayerEscape(request.id)}')">Report</button>` : ''}${canArchive ? `<button class="prayer-secondary-action" type="button" onclick="archivePrayerRequest('${prayerEscape(request.id)}')">Withdraw</button>` : ''}${canAnswer ? `<button class="prayer-secondary-action" type="button" onclick="markPrayerAnswered('${prayerEscape(request.id)}')">Mark answered</button>` : ''}${canPray ? `<button class="prayer-prayed-button${request.prayedByMe ? ' is-prayed' : ''}" type="button" aria-pressed="${request.prayedByMe ? 'true' : 'false'}" onclick="togglePrayer('${prayerEscape(request.id)}')"><span aria-hidden="true">${PRAYER_CANDLE_ICON}</span>${request.prayedByMe ? 'Prayed' : 'I prayed'}</button>` : ''}</div></footer>
    </article>`;
    })
    .join('');
}

async function loadPrayerRequests() {
  try {
    const query = prayerState.mineOnly ? '?mine=1' : '';
    const payload = await prayerFetch(`/api/donor/koinonia/prayer-requests${query}`);
    if (!payload) return;
    prayerState.requests = payload.requests || [];
    prayerState.settings = payload.settings || prayerState.settings;
    prayerState.privateOnly = payload.privateOnly === true;
    if (prayerState.privateOnly) prayerState.mineOnly = true;
    const privateNotice = document.getElementById('prayerPrivateNotice');
    if (privateNotice) privateNotice.hidden = !prayerState.privateOnly;
    const filters = document.querySelector<HTMLElement>('.prayer-filter-bar');
    if (filters) filters.hidden = prayerState.privateOnly;
    const communityOption = document.getElementById('prayerCommunityOption');
    if (communityOption) communityOption.hidden = prayerState.privateOnly;
    const notice = document.getElementById('prayerPastoralNotice');
    if (notice && prayerState.settings?.pastoralNotice) notice.textContent = prayerState.settings.pastoralNotice;
    const anonymous = document.getElementById('prayerAnonymousOption');
    if (anonymous) anonymous.hidden = prayerState.privateOnly || prayerState.settings?.allowAnonymous === false;
    renderPrayerRequests();
    prayerStatus('');
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to load prayer requests.', 'error');
  }
}

function setPrayerFilter(filter: string, button?: HTMLElement) {
  prayerState.filter = ['all', 'active', 'answered'].includes(filter) ? filter : 'all';
  document
    .querySelectorAll('[data-prayer-filter]')
    .forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
  renderPrayerRequests();
}

function toggleMyPrayerRequests(button?: HTMLElement) {
  prayerState.mineOnly = !prayerState.mineOnly;
  button?.setAttribute('aria-pressed', String(prayerState.mineOnly));
  void loadPrayerRequests();
}

function openPrayerComposer() {
  const dialog = document.getElementById('prayerComposerDialog') as HTMLDialogElement | null;
  if (!dialog) return;
  if (prayerState.privateOnly) dialog.querySelector<HTMLInputElement>('input[value="clergy_only"]')!.checked = true;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  window.setTimeout(() => (document.getElementById('prayerRequestBody') as HTMLTextAreaElement | null)?.focus(), 50);
}

function closePrayerComposer() {
  const dialog = document.getElementById('prayerComposerDialog') as HTMLDialogElement | null;
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  (document.getElementById('prayerComposerForm') as HTMLFormElement | null)?.reset();
}

async function submitPrayerRequest(event: SubmitEvent) {
  event.preventDefault();
  const form = event.currentTarget as PrayerComposerForm;
  if (!form.reportValidity()) return;
  const button = document.getElementById('prayerSubmitButton') as HTMLButtonElement | null;
  const body = (document.getElementById('prayerRequestBody') as HTMLTextAreaElement | null)?.value.trim() || '';
  const visibility = prayerState.privateOnly
    ? 'clergy_only'
    : form.elements.prayerVisibility?.value || 'parish_members';
  const anonymous = Boolean((document.getElementById('prayerAnonymous') as HTMLInputElement | null)?.checked);
  if (button) {
    button.disabled = true;
    button.textContent = 'Sharing…';
  }
  try {
    const payload = await prayerFetch('/api/donor/koinonia/prayer-requests', {
      method: 'POST',
      body: JSON.stringify({ body, visibility, anonymous }),
    });
    closePrayerComposer();
    prayerState.mineOnly = true;
    const mineButton = document.getElementById('prayerMineFilter');
    if (mineButton) mineButton.setAttribute('aria-pressed', 'true');
    await loadPrayerRequests();
    prayerStatus(
      payload?.approvalRequired
        ? 'Your request was sent to the parish for review.'
        : visibility === 'clergy_only'
          ? 'Your request was shared privately with the parish dashboard team.'
          : 'Your request is now on the parish prayer list.',
      'success'
    );
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to share this prayer request.', 'error');
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = 'Share request';
    }
  }
}

async function togglePrayer(requestId: string) {
  try {
    const payload = await prayerFetch(`/api/donor/koinonia/prayer-requests/${encodeURIComponent(requestId)}/pray`, {
      method: 'POST',
      body: '{}',
    });
    const request = prayerState.requests.find((item) => item.id === requestId);
    if (request && payload) {
      request.prayedByMe = Boolean(payload.prayed);
      request.prayerCount = Number(payload.prayerCount || 0);
      renderPrayerRequests();
    }
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to record your prayer.', 'error');
  }
}

async function updateOwnPrayer(requestId: string, status: 'answered' | 'archived') {
  await prayerFetch(`/api/donor/koinonia/prayer-requests/${encodeURIComponent(requestId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  await loadPrayerRequests();
}

async function markPrayerAnswered(requestId: string) {
  try {
    await updateOwnPrayer(requestId, 'answered');
    prayerStatus('Your request is now marked answered. Thanks be to God.', 'success');
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to mark this request answered.', 'error');
  }
}

async function archivePrayerRequest(requestId: string) {
  if (!window.confirm('Withdraw this prayer request from the active list?')) return;
  try {
    await updateOwnPrayer(requestId, 'archived');
    prayerStatus('Your prayer request was withdrawn.', 'success');
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to withdraw this request.', 'error');
  }
}

function openPrayerReport(requestId: string) {
  prayerState.reportRequestId = requestId;
  const dialog = document.getElementById('prayerReportDialog') as HTMLDialogElement | null;
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function closePrayerReport() {
  prayerState.reportRequestId = '';
  const dialog = document.getElementById('prayerReportDialog') as HTMLDialogElement | null;
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  (document.getElementById('prayerReportForm') as HTMLFormElement | null)?.reset();
}

async function submitPrayerReport(event: SubmitEvent) {
  event.preventDefault();
  const requestId = prayerState.reportRequestId;
  if (!requestId) return;
  const button = document.getElementById('prayerReportButton') as HTMLButtonElement | null;
  const reason =
    (document.getElementById('prayerReportReason') as HTMLSelectElement | null)?.value || 'Needs parish review';
  if (button) button.disabled = true;
  try {
    await prayerFetch(`/api/donor/koinonia/prayer-requests/${encodeURIComponent(requestId)}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    closePrayerReport();
    prayerStatus('Your report was sent privately to the parish dashboard team.', 'success');
    await loadPrayerRequests();
  } catch (error) {
    prayerStatus((error as Error).message || 'Unable to send this report.', 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void prayerFetch('/api/donor/koinonia/community-tools/prayers/opened', { method: 'POST', body: '{}' }).catch(
    () => null
  );
  void loadPrayerRequests();
});
