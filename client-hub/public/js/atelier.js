// Progressive enhancement only — every page works without this file except file upload.
(() => {
  document.documentElement.classList.add('js');
  const csrf = document.body.dataset.csrf || '';

  // "Open a bride" dropdown: choosing a name opens her profile.
  for (const select of document.querySelectorAll('[data-open-bride]')) {
    select.addEventListener('change', () => {
      if (select.value) window.location.assign(select.value);
    });
  }

  // Decline reason presets copy into the editable message box.
  for (const select of document.querySelectorAll('[data-fill-target]')) {
    select.addEventListener('change', () => {
      const target = document.getElementById(select.dataset.fillTarget);
      if (target && select.value) target.value = select.value;
    });
  }

  // Profile photo: crop to a centred square, shrink to 400px and upload as JPEG.
  for (const input of document.querySelectorAll('[data-avatar-upload]')) {
    const status = document.querySelector('[data-avatar-status]');
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (status) status.textContent = 'Saving your photo…';
      try {
        const url = URL.createObjectURL(file);
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = () => reject(new Error('unreadable'));
          i.src = url;
        });
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const size = Math.min(400, side);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        canvas
          .getContext('2d')
          .drawImage(
            img,
            (img.naturalWidth - side) / 2,
            (img.naturalHeight - side) / 2,
            side,
            side,
            0,
            0,
            size,
            size,
          );
        URL.revokeObjectURL(url);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
        const res = await fetch('/account/avatar', {
          method: 'POST',
          headers: { 'content-type': 'image/jpeg', 'x-csrf-token': csrf },
          body: blob,
          credentials: 'same-origin',
        });
        if (!res.ok) throw new Error(String(res.status));
        window.location.reload();
      } catch {
        if (status) status.textContent = 'That photo could not be used. Please try another one.';
      }
    });
  }

  // Liquid-glass tab bar. A glass "lens" sits under the current tab. Press and slide
  // along the bar: the lens follows the finger, grows and magnifies the tab beneath it;
  // let go and it springs onto the nearest tab and opens it. A plain tap still works.
  const bar = document.querySelector('[data-glass-tabs]');
  const lens = bar?.querySelector('.lens');
  if (bar && lens) {
    const tabs = [...bar.querySelectorAll('a')];
    const current = Math.max(
      0,
      tabs.findIndex((t) => t.classList.contains('on')),
    );
    const place = (x, w) => {
      lens.style.width = `${w}px`;
      lens.style.transform = `translate3d(${x}px,0,0)`;
    };
    const tabRect = (i) => {
      const b = bar.getBoundingClientRect();
      const r = tabs[i].getBoundingClientRect();
      return { x: r.left - b.left, w: r.width };
    };
    const rest = () => {
      const { x, w } = tabRect(current);
      place(x, w);
    };
    const nearest = (clientX) => {
      let best = 0;
      let dist = Infinity;
      tabs.forEach((t, i) => {
        const r = t.getBoundingClientRect();
        const d = Math.abs(clientX - (r.left + r.width / 2));
        if (d < dist) {
          dist = d;
          best = i;
        }
      });
      return best;
    };
    lens.classList.add('no-anim');
    rest();
    requestAnimationFrame(() => lens.classList.remove('no-anim'));
    window.addEventListener('resize', rest);

    let start = null;
    let dragging = false;
    let over = current;
    const highlight = (i) => {
      for (const [j, t] of tabs.entries()) t.classList.toggle('under-lens', j === i);
    };
    bar.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY };
      dragging = false;
    });
    bar.addEventListener('pointermove', (e) => {
      if (!start) return;
      if (!dragging && Math.abs(e.clientX - start.x) < 8) return;
      if (!dragging) {
        dragging = true;
        bar.setPointerCapture?.(e.pointerId);
        bar.classList.add('dragging');
      }
      const b = bar.getBoundingClientRect();
      const w = tabRect(current).w;
      const x = Math.min(Math.max(e.clientX - b.left - w / 2, 4), b.width - w - 4);
      lens.classList.add('no-anim');
      place(x, w);
      over = nearest(e.clientX);
      highlight(over);
      e.preventDefault();
    });
    const finish = (go) => {
      if (!start) return;
      start = null;
      if (!dragging) return;
      bar.classList.remove('dragging');
      lens.classList.remove('no-anim');
      const { x, w } = tabRect(over);
      place(x, w);
      highlight(-1);
      for (const [j, t] of tabs.entries()) t.classList.toggle('on', j === over);
      if (go && over !== current) setTimeout(() => window.location.assign(tabs[over].href), 220);
      else if (!go) setTimeout(rest, 0);
    };
    bar.addEventListener('pointerup', () => finish(true));
    bar.addEventListener('pointercancel', () => finish(false));
    // After a slide, swallow the click so it doesn't also open the tab it started on.
    bar.addEventListener(
      'click',
      (e) => {
        if (dragging) {
          e.preventDefault();
          dragging = false;
        }
      },
      true,
    );
    bar.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // A "Paste" button beside every link field: one tap pastes the copied link, for the
  // times iPhone's own Paste bubble is slow to appear.
  if (navigator.clipboard?.readText) {
    for (const input of document.querySelectorAll('input[inputmode="url"], input[type="url"]')) {
      const row = document.createElement('span');
      row.className = 'paste-row';
      input.replaceWith(row);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'paste-btn';
      btn.textContent = 'Paste';
      row.append(input, btn);
      btn.addEventListener('click', async () => {
        try {
          const text = (await navigator.clipboard.readText()).trim();
          if (text) {
            input.value = text;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            btn.textContent = 'Pasted';
            setTimeout(() => {
              btn.textContent = 'Paste';
            }, 1500);
          }
        } catch {
          input.focus();
        }
      });
    }
  }

  // Never let a link or image be picked up and dragged (the iOS long-press "lift").
  document.addEventListener('dragstart', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t && !t.closest('input, textarea')) e.preventDefault();
  });
  for (const el of document.querySelectorAll('a, img')) el.setAttribute('draggable', 'false');

  // iOS only shows :active (press) styles when the page listens for touches.
  document.addEventListener('touchstart', () => {}, { passive: true });

  // Photos: stop the shimmer once each image has arrived.
  for (const img of document.querySelectorAll('img')) {
    const done = () => {
      img.classList.add('img-done');
      img.parentElement?.classList.add('img-done');
    };
    if (img.complete && img.naturalWidth) done();
    else img.addEventListener('load', done, { once: true });
  }

  // Skeleton screen while moving to another page. Shown only if the next page takes
  // longer than a blink, so fast loads never flash. Cleared when coming back via Back.
  let skelTimer = 0;
  const showSkeleton = () => {
    window.clearTimeout(skelTimer);
    skelTimer = window.setTimeout(() => {
      document.body.classList.add('is-loading');
      window.scrollTo(0, 0);
    }, 140);
  };
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const url = new URL(a.href, window.location.href);
    if (a.target === '_blank' || a.hasAttribute('download') || url.origin !== window.location.origin) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    if (/\/(files|avatar)\/|\/document$|\/preview$|\/export$/.test(url.pathname)) return;
    showSkeleton();
  });
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement) || e.defaultPrevented) return;
    if (f.hasAttribute('data-upload') || f.hasAttribute('data-live-search') || f.target === '_blank') return;
    showSkeleton();
  });
  window.addEventListener('pageshow', () => {
    window.clearTimeout(skelTimer);
    document.body.classList.remove('is-loading');
  });

  // Back-to-top button: shows once the page has scrolled a screen's worth.
  const toTop = document.querySelector('[data-to-top]');
  if (toTop) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const sync = () => toTop.classList.toggle('show', window.scrollY > window.innerHeight * 0.6);
    window.addEventListener('scroll', sync, { passive: true });
    sync();
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }));
  }

  // Confirm before anything that removes or locks a record.
  document.addEventListener('click', (event) => {
    const el = event.target instanceof Element ? event.target.closest('[data-confirm]') : null;
    if (el && !window.confirm(el.getAttribute('data-confirm') || 'Are you sure?')) event.preventDefault();
  });

  // Live search within the current section (Local or Destination). The server applies
  // the category rule; this only swaps in the results it returns.
  for (const form of document.querySelectorAll('[data-live-search]')) {
    const input = form.querySelector('input[type=search]');
    const loading = document.querySelector('[data-loading]');
    let timer = 0;
    let latest = 0;
    const run = async () => {
      const mine = ++latest;
      const url = new URL(form.action);
      for (const [k, v] of new FormData(form))
        if (typeof v === 'string' && v.trim()) url.searchParams.set(k, v.trim());
      const shown = new URL(url);
      url.searchParams.set('partial', '1');
      if (loading) loading.hidden = false;
      try {
        const res = await fetch(url, { headers: { accept: 'text/html' }, credentials: 'same-origin' });
        if (!res.ok || mine !== latest) return;
        const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
        const next = doc.getElementById('results');
        const current = document.getElementById('results');
        if (next && current) current.replaceWith(next);
        window.history.replaceState(null, '', shown);
      } catch {
        form.submit();
      } finally {
        if (loading && mine === latest) loading.hidden = true;
      }
    };
    for (const sel of form.querySelectorAll('[data-filter]'))
      sel.addEventListener('change', () => {
        const pill = sel.closest('.pill-select');
        if (pill) pill.classList.toggle('is-set', sel.selectedIndex > 0);
        run();
      });
    input.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 220);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      window.clearTimeout(timer);
      run();
    });
  }

  // Uploads: one request per file, sent as the raw file with the session's CSRF token.
  const REASONS = {
    type: 'is not a supported file type',
    'too-large': 'is larger than the allowed size',
    'no-storage': 'could not be saved because file storage is not switched on',
    storage_full: 'could not be saved because storage is full',
  };
  // Uploads: several files at once, a live progress bar, and big photos shrunk on the
  // phone first (a 6 MB iPhone photo becomes ~1 MB at full screen quality) — so adding
  // files is quick even on mobile data. PDFs and videos are sent untouched.
  const shrinkPhoto = async (file) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1024 * 1024) return file;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg', { type: 'image/jpeg' });
    } catch {
      return file;
    }
  };
  const send = (url, file, onProgress) =>
    new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-csrf-token', csrf);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {}
        resolve(xhr.status < 300 && data.ok ? { ok: true } : { ok: false, reason: data.reason });
      };
      xhr.onerror = () => resolve({ ok: false });
      xhr.send(file);
    });

  for (const form of document.querySelectorAll('[data-upload]')) {
    const input = form.querySelector('input[type=file]');
    const status = form.querySelector('.upload-status');
    const button = form.querySelector('button');
    // Choosing files starts the upload — no extra "Upload" tap needed.
    input.addEventListener('change', () => {
      if (input.files.length) form.requestSubmit();
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const visible = form.querySelector('input[name=visible]');
      const max = Number(form.dataset.max || 0);
      const picked = [...input.files];
      if (!picked.length) {
        input.click();
        return;
      }
      button.disabled = true;
      input.disabled = true;
      let bar = form.querySelector('.upload-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'upload-bar';
        bar.innerHTML = '<i></i>';
        status.before(bar);
      }
      bar.hidden = false;
      status.textContent = picked.length > 1 ? `Preparing ${picked.length} files…` : 'Preparing…';
      const problems = [];
      const files = [];
      for (const original of picked) {
        const file = await shrinkPhoto(original);
        if (max && file.size > max) problems.push(`“${original.name}” ${REASONS['too-large']}`);
        else files.push(file);
      }
      const total = files.reduce((n, f) => n + f.size, 0) || 1;
      const sent = new Map();
      const paint = () => {
        const pct = Math.min(100, Math.round(([...sent.values()].reduce((a, b) => a + b, 0) / total) * 100));
        bar.firstChild.style.width = `${pct}%`;
        status.textContent = `Uploading${files.length > 1 ? ` ${files.length} files` : ''}… ${pct}%`;
      };
      let done = 0;
      const queue = [...files];
      const worker = async () => {
        while (queue.length) {
          const file = queue.shift();
          const url = new URL(form.dataset.upload, window.location.origin);
          url.searchParams.set('name', file.name);
          if (visible?.checked) url.searchParams.set('visible', '1');
          const r = await send(url, file, (n) => {
            sent.set(file, n);
            paint();
          });
          sent.set(file, file.size);
          paint();
          if (r.ok) done++;
          else problems.push(`“${file.name}” ${REASONS[r.reason] || 'could not be uploaded'}`);
        }
      };
      paint();
      await Promise.all([worker(), worker(), worker()]);
      button.disabled = false;
      input.disabled = false;
      if (problems.length) {
        status.textContent = `${done} uploaded. ${problems.join('; ')}.`;
        if (done) window.setTimeout(() => window.location.reload(), 2600);
      } else {
        status.textContent = 'Uploaded ✓';
        const back = new URL(window.location.href);
        back.searchParams.set('m', 'uploaded');
        window.location.assign(back);
      }
    });
  }

  // ═════════ Bell: tap to drop down the latest notifications ═════════
  const bell = document.querySelector('a.top-icon[href="/notifications"]');
  if (bell) {
    let drop = null;
    bell.addEventListener('click', async (e) => {
      if (window.innerWidth < 360) return; // tiny screens: open the full page
      e.preventDefault();
      if (drop && !drop.hidden) {
        drop.hidden = true;
        return;
      }
      if (!drop) {
        drop = document.createElement('div');
        drop.className = 'n-drop';
        document.body.append(drop);
        document.addEventListener('click', (ev) => {
          if (drop && !drop.hidden && !drop.contains(ev.target) && !bell.contains(ev.target))
            drop.hidden = true;
        });
      }
      drop.hidden = false;
      drop.textContent = 'Loading…';
      try {
        const res = await fetch('/notifications?partial=1', { credentials: 'same-origin' });
        drop.innerHTML = await res.text();
        const form = drop.querySelector('form');
        if (form)
          form.querySelector('[name=_csrf]') ||
            form.insertAdjacentHTML('afterbegin', `<input type="hidden" name="_csrf" value="${csrf}">`);
      } catch {
        window.location.assign('/notifications');
      }
    });
  }

  // ═════════ Messages: inbox search + New Message sheet ═════════
  const filterList = (input, list, showAllWhenEmpty) => {
    const q = input.value.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    let shown = 0;
    for (const li of list.querySelectorAll('li[data-key]')) {
      const key = li.dataset.key;
      const match = !q || key.includes(q) || (digits.length > 2 && key.includes(digits));
      const searchOnly = li.classList.contains('m-only-search');
      li.hidden = q ? !match : searchOnly || !showAllWhenEmpty;
      if (!li.hidden) shown++;
    }
    return shown;
  };
  const inbox = document.querySelector('[data-inbox]');
  if (inbox) {
    const input = inbox.querySelector('[data-m-search]');
    const list = inbox.querySelector('[data-m-list]');
    const top = inbox.querySelector('[data-top-people]');
    input.addEventListener('focus', () => {
      if (top) top.hidden = false;
    });
    input.addEventListener('blur', () =>
      window.setTimeout(() => {
        if (top && !input.value) top.hidden = true;
      }, 200),
    );
    input.addEventListener('input', () => {
      filterList(input, list, true);
      if (top) top.hidden = Boolean(input.value);
    });
  }
  const sheet = document.querySelector('[data-compose-sheet]');
  if (sheet) {
    const to = sheet.querySelector('[data-m-to]');
    const pick = sheet.querySelector('[data-pick]');
    const contacts = sheet.querySelector('[data-contacts]');
    to.addEventListener('input', () => {
      pick.hidden = !to.value.trim();
      contacts.hidden = true;
      filterList(to, pick, false);
    });
    to.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const first = pick.querySelector('li:not([hidden]) a');
      if (first) {
        e.preventDefault();
        window.location.assign(first.href);
      }
    });
    sheet.querySelector('[data-all-brides]').addEventListener('click', () => {
      contacts.hidden = !contacts.hidden;
      pick.hidden = true;
    });
  }

  // ═════════ Messages: the conversation ═════════
  const screen = document.querySelector('[data-thread-screen]');
  if (screen) {
    const form = screen.querySelector('[data-compose]');
    const box = form.querySelector('textarea');
    const sending = form.querySelector('[data-sending]');
    const plus = form.querySelector('[data-plus]');
    const menu = form.querySelector('[data-plus-menu]');
    const tapback = screen.querySelector('[data-tapback]');
    const toBottom = (smooth) =>
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    toBottom(false);

    let version = screen.querySelector('#thread').dataset.version;
    let busy = false;
    const refresh = async (force) => {
      if (busy) return;
      busy = true;
      try {
        const nearBottom = window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 160;
        const url = new URL(screen.dataset.poll, window.location.origin);
        url.searchParams.set('v', force ? '' : version);
        const res = await fetch(url, { credentials: 'same-origin' });
        if (res.status === 200) {
          const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
          const next = doc.getElementById('thread');
          const cur = document.getElementById('thread');
          if (next && cur) {
            cur.replaceWith(next);
            version = next.dataset.version;
            if (nearBottom || force) toBottom(true);
          }
        }
      } catch {}
      busy = false;
    };
    // Live: check every 3 seconds while the conversation is on screen.
    window.setInterval(() => document.visibilityState === 'visible' && refresh(false), 3000);
    document.addEventListener(
      'visibilitychange',
      () => document.visibilityState === 'visible' && refresh(false),
    );

    const sync = () => {
      form.classList.toggle('has-text', box.value.trim().length > 0);
      box.style.height = 'auto';
      box.style.height = `${Math.min(box.scrollHeight, 140)}px`;
    };
    box.addEventListener('input', sync);
    box.addEventListener('keydown', (e) => {
      // Enter sends on a computer; on a phone the return key adds a line, like Messages.
      if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const text = box.value.trim();
      if (!text) return;
      box.value = '';
      sync();
      const body = new URLSearchParams({ _csrf: csrf, body: text });
      try {
        const res = await fetch(form.action, {
          method: 'POST',
          body,
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        });
        if (!res.ok) throw new Error();
      } catch {
        box.value = text;
        sync();
        sending.hidden = false;
        sending.textContent = 'Not delivered — tap send to try again.';
        return;
      }
      sending.hidden = true;
      refresh(true);
      box.focus();
    });

    plus.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
    });
    document.addEventListener('click', (e) => {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== plus) menu.hidden = true;
    });
    for (const input of form.querySelectorAll('[data-attach-input]')) {
      input.addEventListener('change', async () => {
        menu.hidden = true;
        const files = [...input.files];
        input.value = '';
        for (const [n, original] of files.entries()) {
          sending.hidden = false;
          sending.textContent = files.length > 1 ? `Sending ${n + 1} of ${files.length}…` : 'Sending…';
          const file = await shrinkPhoto(original);
          const url = new URL(form.dataset.attach, window.location.origin);
          url.searchParams.set('name', file.name);
          const r = await send(url, file, (loaded) => {
            sending.textContent = `Sending… ${Math.round((loaded / file.size) * 100)}%`;
          });
          if (!r.ok) {
            sending.textContent = `“${original.name}” ${REASONS[r.reason] || 'could not be sent'}.`;
            return;
          }
        }
        sending.hidden = true;
        refresh(true);
      });
    }

    // Long-press (or right-click / double-click) a bubble for tapbacks and Copy.
    let target = null;
    let timer = 0;
    const openTapback = (bubble) => {
      target = bubble;
      bubble.classList.add('pressed');
      if (navigator.vibrate) navigator.vibrate(8);
      tapback.hidden = false;
      const r = bubble.getBoundingClientRect();
      const w = tapback.offsetWidth;
      const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
      tapback.style.left = `${left}px`;
      tapback.style.top = `${Math.max(70, r.top - 58)}px`;
    };
    const closeTapback = () => {
      tapback.hidden = true;
      target?.classList.remove('pressed');
      target = null;
    };
    screen.addEventListener('pointerdown', (e) => {
      const bubble = e.target.closest('.m-bubble');
      if (!bubble || e.target.closest('a,video')) return;
      timer = window.setTimeout(() => openTapback(bubble), 420);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave'])
      screen.addEventListener(ev, () => clearTimeout(timer));
    screen.addEventListener('scroll', () => clearTimeout(timer), { passive: true });
    window.addEventListener('scroll', () => clearTimeout(timer), { passive: true });
    screen.addEventListener('contextmenu', (e) => {
      const bubble = e.target.closest('.m-bubble');
      if (!bubble) return;
      e.preventDefault();
      openTapback(bubble);
    });
    screen.addEventListener('dblclick', (e) => {
      const bubble = e.target.closest('.m-bubble');
      if (bubble) openTapback(bubble);
    });
    document.addEventListener('pointerdown', (e) => {
      if (!tapback.hidden && !tapback.contains(e.target) && !e.target.closest('.m-bubble')) closeTapback();
    });
    tapback.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b || !target) return;
      if (b.hasAttribute('data-copy')) {
        try {
          const copy = target.cloneNode(true);
          copy.querySelector('.m-react')?.remove();
          await navigator.clipboard.writeText(copy.textContent.trim());
        } catch {}
        closeTapback();
        return;
      }
      const id = target.dataset.msg;
      closeTapback();
      await fetch(`${screen.dataset.reactBase}/${id}`, {
        method: 'POST',
        body: new URLSearchParams({ _csrf: csrf, reaction: b.dataset.react }),
        credentials: 'same-origin',
      }).catch(() => {});
      refresh(true);
    });
  }

  // ═════════ Instant press feedback + a "working" state on every action ═════════
  // iPhone shows :active late (or not at all on fast taps); mark the control the moment
  // a finger touches it, and keep the button busy until the next page arrives.
  const PRESSABLE =
    'button, .btn, a.row-link, .row > a, .bride-card, .kpi-link, .tile-media, .m-list a, .n-list a, .top-icon, .avatar-link, .side-nav a, .tabbar a, .fchip, .pill-select, .text-link, .m-new, .m-plus, .m-back, .m-who, .picks-list a, summary';
  let pressed = null;
  const release = () => {
    pressed?.classList.remove('is-pressed');
    pressed = null;
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
      if (!el || el.disabled) return;
      pressed = el;
      el.classList.add('is-pressed');
    },
    { passive: true },
  );
  for (const ev of ['pointerup', 'pointercancel', 'dragstart'])
    document.addEventListener(ev, () => setTimeout(release, 90), { passive: true });
  window.addEventListener('scroll', release, { passive: true });

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || e.defaultPrevented) return;
    if (
      form.hasAttribute('data-upload') ||
      form.hasAttribute('data-live-search') ||
      form.hasAttribute('data-compose') ||
      form.target === '_blank'
    )
      return;
    const btn =
      e.submitter instanceof HTMLElement ? e.submitter : form.querySelector('button:not([type=button])');
    if (
      !btn ||
      btn.getAttribute('formtarget') === '_blank' ||
      (btn.getAttribute('formmethod') || '').toLowerCase() === 'get'
    )
      return;
    // Let the form submit first, then show it is working and stop double taps.
    requestAnimationFrame(() => {
      btn.classList.add('is-busy');
      btn.setAttribute('aria-busy', 'true');
      for (const b of form.querySelectorAll('button')) b.disabled = true;
    });
  });
  window.addEventListener('pageshow', () => {
    for (const b of document.querySelectorAll('.is-busy')) {
      b.classList.remove('is-busy');
      b.removeAttribute('aria-busy');
    }
    for (const b of document.querySelectorAll('form button[disabled]'))
      if (!b.hasAttribute('data-keep-disabled')) b.disabled = false;
  });

  // ═════════ Guided tour (first visit, and any time from the ? button) ═════════
  const NAV = (href) => [`.side-nav a[href="${href}"]`, `.tabbar a[href="${href}"]`];
  const TOURS = {
    admin: [
      {
        title: 'Welcome to The Bridal Atelier',
        text: 'A one-minute tour of your private studio. You can close it any time and replay it from the ? button at the top.',
      },
      {
        at: NAV('/admin/inquiries'),
        title: 'Inquiries',
        text: 'Every bridal inquiry from your website lands here. Your welcome email — pricing guide attached, consultation link included — goes out automatically. Accept to create her profile, or decline with a reason.',
      },
      {
        at: [...NAV('/admin/brides/local'), ...NAV('/admin/brides/destination')],
        title: 'Your brides',
        text: 'Local and destination brides. Open a bride to see her Wedding, Photos & Files, Agreement and Payments tabs.',
      },
      {
        at: ['a.top-icon[href="/admin/messages"]'],
        title: 'Messages',
        text: 'Text any bride, just like on your iPhone — photos, PDFs and reactions included. She gets an email whenever you write.',
      },
      {
        at: ['a.top-icon[href="/notifications"]'],
        title: 'Notifications',
        text: 'Anything that needs you: new inquiries, messages, contracts signed or declined. Tap one to go straight to it.',
      },
      {
        at: ['.kpis', '.content h1'],
        title: 'Your day at a glance',
        text: 'Tap any tile to jump to exactly what it counts.',
      },
      {
        title: 'Contracts in three taps',
        text: 'Open a bride → Agreement → “Prepare her agreement” (filled in from her profile) → “Sign & send to bride”. She signs or declines with comments, and you are notified either way. After signing, changes go in an Amendment.',
      },
      {
        at: ['.avatar-link'],
        title: 'Settings',
        text: 'Your photo, pricing guides, booking link, calendar for your iPhone, which notifications email you, and archived brides.',
      },
    ],
    client: [
      {
        title: 'Welcome to your bridal portal',
        text: 'A private space for your wedding with Leticia. Here is a quick look around — close it any time, and replay it from the ? button.',
      },
      {
        at: NAV('/my'),
        title: 'Your wedding',
        text: 'Your date, venue, getting-ready location and next steps — always up to date.',
      },
      {
        at: NAV('/my/agreement'),
        title: 'Contracts & documents',
        text: 'When Leticia sends your contract, read it here and sign — or decline and tell her what you’d like changed. Your signed copy is always here to download.',
      },
      {
        at: ['a.top-icon[href="/my/messages"]', ...NAV('/my/messages')],
        title: 'Messages',
        text: 'Message Leticia any time, like texting. Send photos of your dress, inspiration or questions.',
      },
      {
        at: ['a.top-icon[href="/notifications"]'],
        title: 'Notifications',
        text: 'New messages and anything waiting for you appear here, and in your email.',
      },
      {
        at: NAV('/my/payments'),
        title: 'Payments',
        text: 'Your deposit, balance and what has been received.',
      },
      {
        at: NAV('/my/inspiration'),
        title: 'Photos & videos',
        text: 'Photos and files Leticia shares with you.',
      },
    ],
  };
  const role = document.body.dataset.role;
  const steps = TOURS[role];
  const tourKey = `atelier-tour-${document.body.dataset.uid}-v1`;
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  };
  const findTarget = (sels) => {
    for (const sel of sels || []) {
      const el = [...document.querySelectorAll(sel)].find(visible);
      if (el) return el;
    }
    return null;
  };
  let tour = null;
  const endTour = () => {
    try {
      localStorage.setItem(tourKey, 'done');
    } catch {}
    tour?.root.remove();
    tour = null;
  };
  const showStep = (n) => {
    if (!tour) return;
    tour.n = Math.max(0, Math.min(steps.length - 1, n));
    const s = steps[tour.n];
    const target = findTarget(s.at);
    const { spot, card } = tour;
    card.querySelector('[data-t]').textContent = s.title;
    card.querySelector('[data-x]').textContent = s.text;
    card.querySelector('[data-count]').textContent = `${tour.n + 1} of ${steps.length}`;
    card.querySelector('[data-back]').hidden = tour.n === 0;
    card.querySelector('[data-next]').textContent = tour.n === steps.length - 1 ? 'Done' : 'Next';
    if (target) {
      target.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      const r = target.getBoundingClientRect();
      const pad = 6;
      spot.hidden = false;
      spot.style.left = `${r.left - pad}px`;
      spot.style.top = `${r.top - pad}px`;
      spot.style.width = `${r.width + pad * 2}px`;
      spot.style.height = `${r.height + pad * 2}px`;
      card.classList.remove('centered');
      const cw = Math.min(340, window.innerWidth - 24);
      card.style.width = `${cw}px`;
      const below = r.bottom + 14 + card.offsetHeight < window.innerHeight;
      card.style.top = `${below ? r.bottom + 14 : Math.max(12, r.top - card.offsetHeight - 14)}px`;
      card.style.left = `${Math.max(12, Math.min(window.innerWidth - cw - 12, r.left + r.width / 2 - cw / 2))}px`;
    } else {
      spot.hidden = true;
      card.classList.add('centered');
      card.style.top = card.style.left = card.style.width = '';
    }
    card.querySelector('[data-next]').focus({ preventScroll: true });
  };
  const startTour = () => {
    if (!steps || tour) return;
    const root = document.createElement('div');
    root.className = 'tour';
    root.innerHTML =
      '<div class="tour-dim" data-dim></div><div class="tour-spot" data-spot hidden></div>' +
      '<section class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-t">' +
      '<button type="button" class="tour-x" data-close aria-label="Close the tour">×</button>' +
      '<p class="tour-count" data-count></p><h2 id="tour-t" data-t></h2><p data-x></p>' +
      '<div class="tour-nav"><button type="button" class="btn btn-line btn-sm" data-back>Back</button>' +
      '<button type="button" class="btn btn-ink btn-sm" data-next>Next</button></div></section>';
    document.body.append(root);
    tour = { root, n: 0, spot: root.querySelector('[data-spot]'), card: root.querySelector('.tour-card') };
    root.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-close]')) endTour();
      else if (t.closest('[data-next]')) tour.n === steps.length - 1 ? endTour() : showStep(tour.n + 1);
      else if (t.closest('[data-back]')) showStep(tour.n - 1);
    });
    document.addEventListener('keydown', function onKey(e) {
      if (!tour) return document.removeEventListener('keydown', onKey);
      if (e.key === 'Escape') endTour();
      if (e.key === 'ArrowRight') showStep(tour.n + 1);
      if (e.key === 'ArrowLeft') showStep(tour.n - 1);
    });
    window.addEventListener('resize', () => tour && showStep(tour.n));
    showStep(0);
  };
  for (const b of document.querySelectorAll('[data-tour-start]')) b.addEventListener('click', startTour);
  let seen = 'done';
  try {
    seen = localStorage.getItem(tourKey) || '';
  } catch {}
  // First visit: start on the home screen (not mid-task, and never during automated checks).
  const home = location.pathname === '/admin' || location.pathname === '/my';
  if (!seen && home && steps && !navigator.webdriver) window.setTimeout(startTour, 600);

  // ═════════ Step-by-step guides: they walk you through the real pages ═════════
  // Each step names the page it happens on and the control to use. The guide points at it;
  // "Do it for me" presses it. Progress survives page changes (sessionStorage).
  const BRIDES = [...NAV('/admin/brides/local'), ...NAV('/admin/brides/destination')];
  const TAB = (t) => [`nav[aria-label="Bride profile"] a[href$="/${t}"]`];
  const pickBride = {
    at: ['.bride-card', '.bride-grid a'],
    text: 'Tap the bride you want.',
    path: /^\/admin\/brides\//,
  };
  const openBrides = {
    at: BRIDES,
    text: 'Open your brides — Local or Destination.',
    path: /^\/admin(\/.*)?$/,
    skipIf: /^\/admin\/(brides|weddings)\//,
  };
  const GUIDES = {
    admin: [
      {
        id: 'contract',
        title: 'Send a contract',
        steps: [
          openBrides,
          pickBride,
          {
            at: TAB('agreement'),
            text: 'Open her Agreement tab.',
            path: /^\/admin\/weddings\/[^/]+\/(?!agreement)/,
          },
          {
            at: ['form[data-template-form]'],
            text: 'Her details are already filled in from her profile. Check them and complete anything blank (travel, artists, times).',
            path: /\/agreement$/,
            info: true,
          },
          {
            at: ['form[data-template-form] button:not([formmethod])'],
            text: 'Save it as a draft — nothing is sent yet.',
            path: /\/agreement$/,
          },
          {
            at: ['form.sign-inline[action$="/send"]'],
            text: 'Type your name and tick the box — that is your signature. Then tap “Sign & send to bride”.',
            path: /\/agreement$/,
            doIt: 'sign',
          },
          {
            text: 'Done! She has an email and a notification with a link to read and sign. You will be notified when she signs or declines.',
            path: /\/agreement$/,
            last: true,
          },
        ],
      },
      {
        id: 'invite',
        title: 'Invite a bride to her portal',
        steps: [
          openBrides,
          pickBride,
          { at: ['a[href$="/invite"]'], text: 'Tap “Review & send invitation”.', path: /\/wedding$/ },
          {
            at: ['form[action$="/invite"] button'],
            text: 'This is the exact email she will get. Tap “Send invitation”.',
            path: /\/invite$/,
          },
          { text: 'Sent! Her link opens her private portal straight away.', path: /\/wedding$/, last: true },
        ],
      },
      {
        id: 'amend',
        title: 'Change a signed contract (amendment)',
        steps: [
          openBrides,
          pickBride,
          {
            at: TAB('agreement'),
            text: 'Open her Agreement tab.',
            path: /^\/admin\/weddings\/[^/]+\/(?!agreement)/,
          },
          {
            at: ['#amend textarea'],
            text: 'Write what is being added or changed — prices, services, times.',
            path: /\/agreement$/,
            info: true,
          },
          {
            at: ['#amend button:not([formmethod])'],
            text: 'Save the amendment as a draft.',
            path: /\/agreement$/,
          },
          {
            at: ['form.sign-inline[action$="/send"]'],
            text: 'Sign it and send it — she signs or declines it in her portal.',
            path: /\/agreement$/,
            doIt: 'sign',
          },
          {
            text: 'Done! The amendment is with her. Her original contract stays untouched.',
            path: /\/agreement$/,
            last: true,
          },
        ],
      },
      {
        id: 'payment',
        title: 'Record a payment',
        steps: [
          openBrides,
          pickBride,
          {
            at: TAB('payments'),
            text: 'Open her Payments tab.',
            path: /^\/admin\/weddings\/[^/]+\/(?!payments)/,
          },
          {
            at: ['form[action$="/charges"]'],
            text: 'First time? Add what she owes: the retainer and the balance, with due dates.',
            path: /\/payments$/,
            info: true,
          },
          {
            at: ['form[action$="/receipts"]'],
            text: 'When money arrives, enter the amount and how she paid. It counts toward her balance, earliest amount due first.',
            path: /\/payments$/,
            info: true,
            last: true,
          },
        ],
      },
      {
        id: 'share',
        title: 'Share photos or files with a bride',
        steps: [
          openBrides,
          pickBride,
          {
            at: TAB('inspiration'),
            text: 'Open her Photos & Files tab.',
            path: /^\/admin\/weddings\/[^/]+\/(?!inspiration)/,
          },
          {
            at: ['form[data-upload] input[name=visible]'],
            text: 'Tick “Visible to the bride” if she should see them.',
            path: /\/inspiration$/,
            info: true,
          },
          {
            at: ['form[data-upload] input[type=file]'],
            text: 'Choose the photos or PDFs — they upload right away.',
            path: /\/inspiration$/,
            last: true,
          },
        ],
      },
      {
        id: 'message',
        title: 'Message a bride',
        steps: [
          {
            at: ['a.top-icon[href="/admin/messages"]'],
            text: 'Tap Messages.',
            path: /^\/admin(?!\/messages)/,
          },
          { at: ['a.m-new'], text: 'Tap ✎ to start a new message.', path: /^\/admin\/messages$/ },
          {
            at: ['[data-m-to]'],
            text: 'Type her name, then tap her.',
            path: /^\/admin\/messages\/new$/,
            info: true,
          },
          {
            at: ['.m-field textarea'],
            text: 'Write your message and tap the blue arrow. She gets an email too.',
            path: /^\/admin\/messages\/[^/]+$/,
            last: true,
          },
        ],
      },
      {
        id: 'setup',
        title: 'Set up automatic inquiry replies',
        steps: [
          { at: ['.avatar-link'], text: 'Open Settings.', path: /^\/admin(?!\/settings)/ },
          {
            at: ['#guides'],
            text: 'Upload your local and destination pricing PDFs here.',
            path: /^\/admin\/settings/,
            info: true,
          },
          {
            at: ['#inquiries'],
            text: 'Paste your consultation booking link, then save. New inquiries get your welcome email automatically.',
            path: /^\/admin\/settings/,
            info: true,
            last: true,
          },
        ],
      },
    ],
    client: [
      {
        id: 'sign',
        title: 'Sign your contract',
        steps: [
          { at: NAV('/my/agreement'), text: 'Open Contracts & documents.', path: /^\/my(?!\/agreement)/ },
          { at: ['a[href$="/sign"]'], text: 'Tap “Review & sign or decline”.', path: /^\/my\/agreement$/ },
          {
            at: ['iframe.pdf', '.pdf'],
            text: 'Read your contract. You can open it full screen too.',
            path: /\/sign$/,
            info: true,
          },
          {
            at: ['form[action$="/sign"]'],
            text: 'Tick the box and type your full name — then tap Sign. (If something isn’t right, use “Decline and tell Leticia” below instead.)',
            path: /\/sign$/,
            last: true,
          },
        ],
      },
      {
        id: 'message',
        title: 'Message Leticia',
        steps: [
          {
            at: ['a.top-icon[href="/my/messages"]'],
            text: 'Tap Messages.',
            path: /^\/(my|notifications)(?!\/messages)/,
          },
          {
            at: ['.m-field textarea'],
            text: 'Write your message and tap the blue arrow. Tap + to send a photo.',
            path: /^\/my\/messages$/,
            last: true,
          },
        ],
      },
      {
        id: 'photo',
        title: 'Add your profile photo',
        steps: [
          {
            at: ['.avatar-link'],
            text: 'Tap your initials at the top.',
            path: /^\/(my|notifications)(?!\/profile)/,
          },
          {
            at: ['#profile-photo .avatar-pick', '#profile-photo'],
            text: 'Tap the circle and choose a photo.',
            path: /^\/my\/profile$/,
            last: true,
          },
        ],
      },
    ],
  };
  const guides = GUIDES[role] || [];
  const GKEY = 'atelier-guide';
  const readGuide = () => {
    try {
      return JSON.parse(sessionStorage.getItem(GKEY) || 'null');
    } catch {
      return null;
    }
  };
  const writeGuide = (g) => {
    try {
      if (g) sessionStorage.setItem(GKEY, JSON.stringify(g));
      else sessionStorage.removeItem(GKEY);
    } catch {}
  };
  let guideUi = null;
  const clearGuideUi = () => {
    guideUi?.ring.remove();
    guideUi?.card.remove();
    guideUi?.target?.classList.remove('guide-target');
    guideUi = null;
  };
  const stopGuide = () => {
    writeGuide(null);
    clearGuideUi();
  };
  const runGuide = () => {
    clearGuideUi();
    const g = readGuide();
    const def = guides.find((x) => x.id === g?.id);
    if (!def) return;
    const here = location.pathname;
    // Find the step for this page: the saved one, or the next one that fits this page.
    let n = g.n;
    while (n < def.steps.length) {
      const st = def.steps[n];
      if (st.skipIf?.test(here) || !st.path.test(here)) {
        n++;
        continue;
      }
      if (st.at && !findTarget(st.at) && !st.last) {
        n++;
        continue;
      }
      break;
    }
    if (n >= def.steps.length) return stopGuide();
    writeGuide({ id: def.id, n });
    const st = def.steps[n];
    const target = st.at ? findTarget(st.at) : null;
    const ring = document.createElement('div');
    ring.className = 'guide-ring';
    const card = document.createElement('section');
    card.className = 'guide-card';
    card.setAttribute('role', 'dialog');
    card.innerHTML =
      `<p class="tour-count">${def.title} · step ${n + 1} of ${def.steps.length}</p><p class="guide-text"></p>` +
      '<div class="tour-nav"><button type="button" class="btn btn-line btn-sm" data-g-stop>End guide</button></div>';
    card.querySelector('.guide-text').textContent = st.text;
    const nav = card.querySelector('.tour-nav');
    if (st.last) {
      nav.insertAdjacentHTML(
        'beforeend',
        '<button type="button" class="btn btn-ink btn-sm" data-g-stop>Got it</button>',
      );
    } else if (st.info) {
      nav.insertAdjacentHTML(
        'beforeend',
        '<button type="button" class="btn btn-ink btn-sm" data-g-next>Next</button>',
      );
    } else if (target) {
      nav.insertAdjacentHTML(
        'beforeend',
        '<button type="button" class="btn btn-ink btn-sm" data-g-do>Do it for me</button>',
      );
    }
    document.body.append(ring, card);
    guideUi = { ring, card, target };
    const place = () => {
      if (!target) {
        ring.hidden = true;
        card.classList.add('centered');
        return;
      }
      const r = target.getBoundingClientRect();
      ring.style.left = `${r.left - 6}px`;
      ring.style.top = `${r.top - 6}px`;
      ring.style.width = `${r.width + 12}px`;
      ring.style.height = `${r.height + 12}px`;
      const cw = Math.min(320, window.innerWidth - 24);
      card.style.width = `${cw}px`;
      const below = r.bottom + 16 + card.offsetHeight < window.innerHeight;
      card.style.top = `${below ? r.bottom + 16 : Math.max(12, r.top - card.offsetHeight - 16)}px`;
      card.style.left = `${Math.max(12, Math.min(window.innerWidth - cw - 12, r.left + r.width / 2 - cw / 2))}px`;
    };
    if (target) {
      target.classList.add('guide-target');
      target.scrollIntoView({ block: 'center', behavior: 'instant' });
      // Using the control yourself moves the guide on, exactly like "Do it for me".
      if (!st.info && !st.last)
        target.addEventListener('click', () => writeGuide({ id: def.id, n: n + 1 }), {
          once: true,
          capture: true,
        });
    }
    place();
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    card.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-g-stop]')) stopGuide();
      else if (t.closest('[data-g-next]')) {
        writeGuide({ id: def.id, n: n + 1 });
        runGuide();
      } else if (t.closest('[data-g-do]') && target) {
        writeGuide({ id: def.id, n: n + 1 });
        if (st.doIt === 'sign') {
          const consent = target.querySelector('input[name=consent]');
          if (consent) consent.checked = true;
          const name = target.querySelector('input[name=signer_name]');
          if (name && !name.value) name.focus();
          else target.querySelector('button')?.click();
        } else if (target.matches('input[type=file]')) target.click();
        else if (target.matches('input, textarea')) target.focus();
        else target.click();
      }
    });
  };
  const startGuide = (id) => {
    endTour();
    writeGuide({ id, n: 0 });
    runGuide();
  };
  // The ? button: the tour, or one of the step-by-step guides.
  for (const b of document.querySelectorAll('[data-tour-start]')) {
    b.removeEventListener('click', startTour);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      let menu = document.querySelector('.guide-menu');
      if (menu) return menu.remove();
      menu = document.createElement('div');
      menu.className = 'guide-menu n-drop';
      menu.innerHTML = '<div class="n-drop-head"><b>Help</b></div><ul class="n-list"></ul>';
      const ul = menu.querySelector('ul');
      const add = (label, sub, fn) => {
        const li = document.createElement('li');
        li.innerHTML =
          '<a href="#"><span class="n-ic" aria-hidden="true"></span><span class="n-main"><b></b><span></span></span><time></time></a>';
        li.querySelector('b').textContent = label;
        li.querySelector('.n-main span').textContent = sub;
        li.querySelector('.n-ic').textContent = sub === 'Tour' ? '✨' : '👉';
        li.querySelector('a').addEventListener('click', (ev) => {
          ev.preventDefault();
          menu.remove();
          fn();
        });
        ul.append(li);
      };
      add('Show me around', 'Tour', () => {
        stopGuide();
        startTour();
      });
      for (const gd of guides)
        add(gd.title, 'Step by step — I’ll point at each button', () => startGuide(gd.id));
      document.body.append(menu);
      document.addEventListener('click', function off(ev) {
        if (!menu.contains(ev.target)) {
          menu.remove();
          document.removeEventListener('click', off);
        }
      });
    });
  }
  if (readGuide()) window.setTimeout(runGuide, 150);

  // Portal-wide rule: any single item — a row, list entry, tile, document, card — opens when
  // tapped anywhere on it, as long as it leads to exactly one place. Buttons, fields and
  // links inside keep their own job.
  const ITEM =
    '.row, li.doc, .tile, .kpi, .card, .notes li, .picks-list li, .docs li, .rows li, .bride-card, .m-list li, .n-list li';
  document.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (
      !t ||
      t.closest(
        'a, button, input, select, textarea, label, form, summary, details, iframe, video, [data-msg]',
      )
    )
      return;
    const item = t.closest(ITEM);
    if (!item) return;
    const links = [...item.querySelectorAll('a[href]')].filter((a) => !a.closest('form'));
    const actions = item.querySelectorAll('button, input, select, textarea, form');
    if (links.length === 1 && actions.length === 0) links[0].click();
  });
})();
