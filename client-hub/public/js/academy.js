// Leti Silva Academy — small progressive enhancements. Everything works without it;
// with it: video progress is remembered, to-dos save instantly, the FAQ filters as you
// type, and large videos upload in parts with a progress bar.
(() => {
  const csrf = document.body.dataset.csrf || '';
  const learner = window.location.pathname.startsWith('/learn');

  // Resource thumbnails: colours chosen by Leti (set through the CSSOM, CSP-safe).
  for (const el of document.querySelectorAll('[data-color]')) {
    if (/^#[0-9a-f]{6}$/i.test(el.dataset.color)) el.style.background = el.dataset.color;
  }

  // ── Analytics beacons (students only) ──────────────────────────────────────
  const beacon = (fields) => {
    if (!learner) return;
    const fd = new FormData();
    fd.set('_csrf', csrf);
    for (const [k, v] of Object.entries(fields)) fd.set(k, String(v));
    if (!(navigator.sendBeacon && navigator.sendBeacon('/learn/events', fd)))
      fetch('/learn/events', { method: 'POST', body: fd, credentials: 'same-origin', keepalive: true }).catch(
        () => {},
      );
  };
  document.addEventListener('click', (event) => {
    const a = event.target instanceof Element ? event.target.closest('[data-track]') : null;
    if (a?.dataset.item) beacon({ kind: a.dataset.track, item: a.dataset.item });
  });

  for (const video of document.querySelectorAll('video[data-track-video]')) {
    const item = video.dataset.item;
    const resume = Number(video.dataset.resume || 0);
    let started = false;
    let last = 0;
    const progress = () => {
      if (!video.duration || !Number.isFinite(video.duration)) return;
      beacon({ kind: 'progress', item, pos: Math.floor(video.currentTime), dur: Math.floor(video.duration) });
      last = Date.now();
    };
    video.addEventListener('loadedmetadata', () => {
      if (resume > 0 && resume < video.duration - 5) video.currentTime = resume;
    });
    video.addEventListener('play', () => {
      if (!started) beacon({ kind: 'play', item });
      started = true;
    });
    video.addEventListener('timeupdate', () => {
      if (Date.now() - last > 15000) progress();
    });
    video.addEventListener('pause', progress);
    video.addEventListener('ended', () => {
      progress();
      beacon({ kind: 'ended', item });
    });
    window.addEventListener('pagehide', () => {
      if (started) progress();
    });
  }

  // ── To-do: tick saves instantly ────────────────────────────────────────────
  const recount = (section) => {
    if (!section) return;
    const boxes = [...section.querySelectorAll('[data-todo] input[type=checkbox]')];
    const done = boxes.filter((b) => b.checked).length;
    const label = section.querySelector('.ac-todo-head .muted');
    if (label) label.textContent = `${done} of ${boxes.length} done`;
    const bar = section.querySelector('.ac-bar>i');
    if (bar) bar.className = `ac-w-${boxes.length ? Math.round((done / boxes.length) * 20) * 5 : 0}`;
  };
  for (const form of document.querySelectorAll('[data-todo]')) {
    const box = form.querySelector('input[type=checkbox]');
    box.addEventListener('change', async () => {
      const fd = new FormData(form);
      if (!box.checked) fd.delete('done');
      form.classList.add('ac-saving');
      try {
        const res = await fetch(form.action, {
          method: 'POST',
          body: fd,
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        });
        if (!res.ok) throw new Error('save failed');
      } catch {
        box.checked = !box.checked;
        alert('That did not save — please check your connection and try again.');
      } finally {
        form.classList.remove('ac-saving');
        recount(form.closest('.ac-todo-sec'));
      }
    });
  }

  // ── FAQ: search and category chips ─────────────────────────────────────────
  const faq = document.querySelector('[data-faq]');
  if (faq) {
    const search = faq.querySelector('[data-faq-search]');
    const filter = () => {
      const q = (search?.value || '').trim().toLowerCase();
      const cat = faq.querySelector('[data-faq-cat]:checked')?.value || '';
      for (const li of faq.querySelectorAll('[data-faq-item]'))
        li.hidden = Boolean((cat && li.dataset.cat !== cat) || (q && !li.dataset.key.includes(q)));
      for (const g of faq.querySelectorAll('[data-faq-group]'))
        g.hidden = ![...g.querySelectorAll('[data-faq-item]')].some((li) => !li.hidden);
    };
    search?.addEventListener('input', filter);
    for (const r of faq.querySelectorAll('[data-faq-cat]')) r.addEventListener('change', filter);
  }

  // ── Video upload in parts (Leti's studio) ──────────────────────────────────
  const post = async (url, body, type) => {
    const headers = { 'x-csrf-token': csrf };
    if (type) headers['content-type'] = type;
    const res = await fetch(url, { method: 'POST', body, headers, credentials: 'same-origin' });
    let data = {};
    try {
      data = await res.json();
    } catch {}
    if (!res.ok || !data.ok) throw new Error(data.reason || `HTTP ${res.status}`);
    return data;
  };
  const putWithProgress = (url, blob, onProgress) =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('content-type', blob.type || 'application/octet-stream');
      xhr.setRequestHeader('x-csrf-token', csrf);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded);
      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status < 300 && data.ok) resolve(data);
        else reject(new Error(data.reason || `HTTP ${xhr.status}`));
      };
      xhr.onerror = () => reject(new Error('network'));
      xhr.send(blob);
    });
  const MESSAGES = {
    type: 'Please choose an MP4, MOV or WebM video.',
    'too-large': 'That video is too large for the preview storage — it will work once R2 is connected.',
    'no-storage': 'File storage is not switched on yet.',
  };

  for (const form of document.querySelectorAll('[data-video-upload]')) {
    const input = form.querySelector('input[type=file]');
    const barWrap = form.querySelector('.upload-bar');
    const bar = barWrap?.querySelector('i');
    const status = form.querySelector('.upload-status');
    const base = form.dataset.videoUpload;
    const paint = (sent, total) => {
      const pct = total ? Math.min(100, Math.round((sent / total) * 100)) : 0;
      if (bar) bar.style.width = `${pct}%`;
      status.textContent = `Uploading… ${pct}%`;
    };
    form.addEventListener('submit', (e) => e.preventDefault());
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      const type = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4');
      input.disabled = true;
      if (barWrap) barWrap.hidden = false;
      status.textContent = 'Starting…';
      let started;
      const leave = (e) => {
        e.preventDefault();
        e.returnValue = '';
      };
      window.addEventListener('beforeunload', leave);
      try {
        started = await post(`${base}/start?type=${encodeURIComponent(type)}`);
        const key = encodeURIComponent(started.key);
        if (started.mode === 'single') {
          if (started.max && file.size > started.max) throw new Error('too-large');
          await putWithProgress(`${base}/single?key=${key}`, new Blob([file], { type }), (n) =>
            paint(n, file.size),
          );
        } else {
          const size = started.partSize;
          const upload = encodeURIComponent(started.uploadId);
          const parts = [];
          let sent = 0;
          for (let n = 1, at = 0; at < file.size; n++, at += size) {
            const chunk = file.slice(at, Math.min(file.size, at + size), 'application/octet-stream');
            let tries = 0;
            for (;;) {
              try {
                const r = await putWithProgress(
                  `${base}/part?key=${key}&upload=${upload}&n=${n}`,
                  chunk,
                  (x) => paint(sent + x, file.size),
                );
                parts.push({ partNumber: r.partNumber, etag: r.etag });
                break;
              } catch (err) {
                if (++tries >= 3) throw err;
                await new Promise((r) => setTimeout(r, 1500 * tries));
              }
            }
            sent += chunk.size;
            paint(sent, file.size);
          }
          status.textContent = 'Finishing…';
          await post(
            `${base}/complete?key=${key}&upload=${upload}&type=${encodeURIComponent(type)}`,
            JSON.stringify(parts),
            'application/json',
          );
        }
        status.textContent = 'Done — the video is live for students.';
        window.removeEventListener('beforeunload', leave);
        setTimeout(() => window.location.reload(), 900);
      } catch (err) {
        window.removeEventListener('beforeunload', leave);
        if (started?.mode === 'multipart')
          post(
            `${base}/abort?key=${encodeURIComponent(started.key)}&upload=${encodeURIComponent(started.uploadId)}`,
          ).catch(() => {});
        status.textContent = MESSAGES[err.message] || 'The upload stopped. Please try again.';
        input.disabled = false;
        input.value = '';
      }
    });
  }
})();
