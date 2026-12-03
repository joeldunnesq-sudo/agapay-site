function bindPodcastUpNextDrag(
  track: HTMLElement,
  queueSection: HTMLElement,
  trash: HTMLElement,
  isExpanded: () => boolean,
  dropTile: (tile: HTMLButtonElement, target: number | 'trash') => void
) {
  type Drag = {
    preview: HTMLElement;
    offsetX: number;
    offsetY: number;
    frame: number;
    marker?: HTMLElement;
  };
  let press:
    | {
        tile: HTMLButtonElement;
        id: number;
        startX: number;
        startY: number;
        x: number;
        y: number;
        timer: number;
        drag?: Drag;
      }
    | undefined;
  let suppressClick = false;

  const canDrag = (tile: HTMLElement) => tile.parentElement === track && isExpanded() && !queueSection.hidden;
  const containsPoint = (rect: DOMRect, x: number, y: number) =>
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;

  const cancel = () => {
    if (!press) return;
    const { tile, timer, drag, id } = press;
    press = undefined;
    window.clearTimeout(timer);
    if (!drag) return;
    window.cancelAnimationFrame(drag.frame);
    if (track.hasPointerCapture(id)) track.releasePointerCapture(id);
    drag.preview.remove();
    drag.marker?.classList.remove('is-drop-before', 'is-drop-after');
    tile.classList.remove('is-drag-source');
    track.classList.remove('is-dragging');
    trash.classList.remove('is-over');
    trash.hidden = true;
  };

  const updateDropTarget = (allowScroll: boolean) => {
    if (!press?.drag) return;
    const { tile, x, y, drag, startX, startY } = press;
    const overTrash = containsPoint(trash.getBoundingClientRect(), x, y);
    trash.classList.toggle('is-over', overTrash);
    drag.marker?.classList.remove('is-drop-before', 'is-drop-after');
    drag.marker = undefined;
    if (overTrash) return 'trash';

    const bounds = track.getBoundingClientRect();
    if (!containsPoint(bounds, x, y)) return;
    if (allowScroll && Math.hypot(x - startX, y - startY) > 8) {
      const edge = 38;
      const left = Math.max(0, edge - (x - bounds.left));
      const right = Math.max(0, edge - (bounds.right - x));
      if (left || right) track.scrollBy({ left: (right - left) * 0.3, behavior: 'instant' });
    }

    const tiles = Array.from(track.querySelectorAll<HTMLElement>('[data-up-next-index]')).filter(
      (item) => item !== tile
    );
    const before = tiles.findIndex((item) => {
      const rect = item.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    const index = before === -1 ? tiles.length : before;
    if (index === Number(tile.dataset.upNextIndex)) return;
    drag.marker = before === -1 ? tiles.at(-1) : tiles[before];
    drag.marker?.classList.add(before === -1 ? 'is-drop-after' : 'is-drop-before');
    return index;
  };

  const updatePreview = () => {
    if (!press?.drag) return;
    if (!canDrag(press.tile)) return cancel();
    const { x, y, drag } = press;
    drag.preview.style.transform = `translate3d(${x - drag.offsetX}px, ${y - drag.offsetY}px, 0)`;
    updateDropTarget(true);
    drag.frame = window.requestAnimationFrame(updatePreview);
  };

  track.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    cancel();
    suppressClick = false;
    const tile = (event.target as Element).closest<HTMLButtonElement>('[data-up-next-index]');
    if (!tile || !canDrag(tile)) return;
    const { pointerId, clientX: x, clientY: y } = event;
    const timer = window.setTimeout(() => {
      if (!press || !canDrag(tile)) return cancel();
      const rect = tile.getBoundingClientRect();
      const preview = document.createElement('div');
      preview.className = 'podcast-up-next-tile podcast-up-next-drag-preview';
      preview.setAttribute('aria-hidden', 'true');
      preview.style.width = `${rect.width}px`;
      preview.style.height = `${rect.height}px`;
      preview.append(...Array.from(tile.childNodes, (node) => node.cloneNode(true)));
      queueSection.append(preview);
      press.drag = { preview, offsetX: x - rect.left, offsetY: y - rect.top, frame: 0 };
      suppressClick = true;
      tile.classList.add('is-drag-source');
      track.classList.add('is-dragging');
      trash.hidden = false;
      track.setPointerCapture(pointerId);
      updatePreview();
    }, 500);
    press = { tile, id: pointerId, startX: x, startY: y, x, y, timer };
  });

  window.addEventListener('pointermove', (event) => {
    if (press?.id !== event.pointerId) return;
    press.x = event.clientX;
    press.y = event.clientY;
    if (!press.drag && Math.hypot(press.x - press.startX, press.y - press.startY) > 8) cancel();
  });
  // Let a swipe scroll the carousel until a long press has picked up a tile.
  track.addEventListener(
    'touchmove',
    (event) => {
      if (press?.drag && event.cancelable) event.preventDefault();
    },
    { passive: false }
  );
  window.addEventListener('pointerup', (event) => {
    if (press?.id !== event.pointerId) return;
    const { tile, drag } = press;
    press.x = event.clientX;
    press.y = event.clientY;
    const target = drag && canDrag(tile) ? updateDropTarget(false) : undefined;
    cancel();
    if (target !== undefined) dropTile(tile, target);
  });
  window.addEventListener('pointercancel', (event) => {
    if (press?.id === event.pointerId) cancel();
  });
  track.addEventListener('lostpointercapture', (event) => {
    if (event.target === track && press?.id === event.pointerId) cancel();
  });
  window.addEventListener('blur', cancel);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !press?.drag) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    },
    true
  );
  for (const type of ['contextmenu', 'dragstart'] as const) {
    track.addEventListener(type, (event) => {
      if ((event.target as Element).closest('[data-up-next-index]')) event.preventDefault();
    });
  }
  track.addEventListener(
    'click',
    (event) => {
      if (!suppressClick || event.detail === 0) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true
  );
}
