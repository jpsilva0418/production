/* Bruder demo — shared behaviour for the three concepts.
   Nothing here talks to a server. Requests are kept in this browser only
   (localStorage) so the owner view can show them. */
(function () {
  var D = window.BRUDER;
  var KEY = "bruder-demo-requests", CK = "bruder-demo-clicks";
  var B = (window.B = {});
  B.$ = function (s, r) { return (r || document).querySelector(s); };
  B.$$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  B.money = function (n) { return "$" + (n % 1 ? n.toFixed(2) : n); };
  B.beer = function (id) { return D.beers.filter(function (b) { return b.id === id; })[0]; };
  B.items = function () { var o = []; D.menu.forEach(function (c) { c.items.forEach(function (i) { o.push(Object.assign({ cat: c.cat }, i)); }); }); return o; };
  B.item = function (n) { return B.items().filter(function (i) { return i.n === n; })[0]; };
  B.dishesFor = function (id) { return B.items().filter(function (i) { return i.pair.indexOf(id) > -1; }); };
  B.esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  B.ph = function (t) { return '<span class="ph" title="To confirm with Bruder before launch">confirm: ' + t + "</span>"; };

  /* ---------- time ---------- */
  function etNow() {
    var p = {}; new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), min: (parseInt(p.hour, 10) % 24) * 60 + parseInt(p.minute, 10) };
  }
  function mins(t) { var a = t.split(":"); return +a[0] * 60 + +a[1]; }
  B.t12 = function (t) { var m = typeof t === "number" ? t : mins(t), h = Math.floor(m / 60), mm = m % 60, ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return h + (mm ? ":" + (mm < 10 ? "0" : "") + mm : "") + " " + ap; };
  B.status = function () {
    var n = etNow(), h = D.hours[n.dow];
    if (!h.closed && n.min >= mins(h.open) && n.min < mins(h.close)) return { open: true, text: "Open now · until " + B.t12(h.close) };
    if (!h.closed && n.min < mins(h.open)) return { open: false, text: "Opens today at " + B.t12(h.open) };
    for (var i = 1; i < 8; i++) { var x = D.hours[(n.dow + i) % 7]; if (!x.closed) return { open: false, text: "Closed · opens " + (i === 1 ? "tomorrow" : x.d) + " at " + B.t12(x.open) }; }
  };
  B.hoursRows = function () {
    var today = etNow().dow, order = [1, 2, 3, 4, 5, 6, 0];
    return order.map(function (i) { var h = D.hours[i]; return '<tr' + (i === today ? ' class="today"' : "") + "><th scope=\"row\">" + h.d + "</th><td>" + (h.closed ? "Closed" : B.t12(h.open) + " – " + B.t12(h.close)) + (h.confirm ? " " + B.ph("Sun close") : "") + "</td></tr>"; }).join("");
  };
  /* next calendar date for a weekday, as a Date (local) */
  B.nextDate = function (dow) { var d = new Date(); d.setHours(12, 0, 0, 0); var add = (dow - d.getDay() + 7) % 7; d.setDate(d.getDate() + add); return d; };
  B.fmtDate = function (d, o) { return d.toLocaleDateString(document.documentElement.lang === "es" ? "es-US" : "en-US", o || { weekday: "short", month: "short", day: "numeric" }); };
  B.iso = function (d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
  B.upcoming = function () {
    return D.events.map(function (e) { return Object.assign({ date: B.nextDate(e.dow) }, e); }).sort(function (a, b) { return a.date - b.date; });
  };

  /* ---------- storage ---------- */
  B.requests = function () { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } };
  function store(r) { try { var a = B.requests(); a.unshift(r); localStorage.setItem(KEY, JSON.stringify(a.slice(0, 50))); } catch (e) {} }
  B.clicks = function () { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch (e) { return {}; } };
  function track(k) { try { var c = B.clicks(); c[k] = (c[k] || 0) + 1; localStorage.setItem(CK, JSON.stringify(c)); } catch (e) {} }
  B.track = track;
  B.store = store;

  /* ---------- booking modal ---------- */
  var concept = document.documentElement.getAttribute("data-concept") || "";
  var base = document.documentElement.getAttribute("data-base") || "../", isSite = document.documentElement.hasAttribute("data-site");
  function slots(dateStr) {
    var d = new Date(dateStr + "T12:00:00"), h = D.hours[d.getDay()];
    if (!h || h.closed) return [];
    var out = [], end = mins(h.close) - 60;
    for (var m = mins(h.open); m <= end; m += 30) out.push(m);
    return out;
  }
  function field(label, html, cls) { return '<label class="f ' + (cls || "") + '"><span>' + label + "</span>" + html + "</label>"; }
  var forms = {
    table: function (o) {
      return { title: "Reserve a table", sub: "Pick a day and time. For parties of 10 or more, use the private events form.",
        body: field("Date", '<input type="date" name="date" required min="' + B.iso(new Date()) + '" value="' + (o.date || B.iso(nextOpen())) + '">') +
          field("Party size", '<select name="size">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(function (n) { return "<option" + (n === 2 ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select>") +
          '<fieldset class="f wide"><legend>Time</legend><div class="slots" data-slots></div></fieldset>' +
          field("Name", '<input name="name" required autocomplete="name">') + field("Phone", '<input name="phone" type="tel" required autocomplete="tel" inputmode="tel">') +
          field("Email", '<input name="email" type="email" required autocomplete="email" inputmode="email">', "wide") +
          field("Anything we should know? (optional)", '<input name="note" placeholder="High chair, birthday, patio…">', "wide"),
        cta: "Request this table" };
    },
    event: function (o) {
      return { title: o.name || "Save your spot", sub: (o.when || "") + (o.blurb ? " · " + o.blurb : ""),
        body: '<input type="hidden" name="event" value="' + B.esc(o.name || "") + '"><input type="hidden" name="date" value="' + B.esc(o.date || "") + '">' +
          field("How many of you?", '<select name="size">' + [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return "<option" + (n === 2 ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select>") +
          field("Name", '<input name="name" required autocomplete="name">') + field("Phone", '<input name="phone" type="tel" required autocomplete="tel" inputmode="tel">') + field("Email", '<input name="email" type="email" required autocomplete="email" inputmode="email">', "wide"),
        cta: "Save my spot" };
    },
    private: function () {
      return { title: "Plan a private event", sub: "Birthdays, team dinners, celebrations. Tell us the basics and we'll come back with options.",
        body: field("Occasion", '<select name="occasion"><option>Birthday</option><option>Company or team event</option><option>Rehearsal dinner</option><option>Holiday party</option><option>Something else</option></select>') +
          field("Guests", '<input name="size" type="number" min="10" max="300" value="20" required inputmode="numeric">') +
          field("Preferred date", '<input type="date" name="date" required min="' + B.iso(new Date()) + '">') +
          field("Start time", '<select name="time"><option>Lunch (12–3 PM)</option><option>Afternoon (3–6 PM)</option><option selected>Evening (6–10 PM)</option></select>') +
          field("Name", '<input name="name" required autocomplete="name">') + field("Phone", '<input name="phone" type="tel" required autocomplete="tel" inputmode="tel">') +
          field("Email", '<input name="email" type="email" required autocomplete="email" inputmode="email">', "wide") +
          field("Tell us about the event", '<textarea name="note" rows="2" required placeholder="Budget, food and drink ideas, anything special"></textarea>', "wide"),
        cta: "Send my inquiry" };
    }
  };
  function nextOpen() { var d = new Date(); for (var i = 0; i < 7; i++) { if (!D.hours[d.getDay()].closed) return d; d.setDate(d.getDate() + 1); } return d; }

  /* ordering: Bruder already sells through Toast (pickup, no fees) and DoorDash / Uber Eats (delivery) */
  function openOrder(o) {
    var O = D.order, item = o.toast ? O.toast + o.toast : O.toast;
    var go = function (href, label, sub, cls, plat) { return '<a class="og ' + (cls || "") + '" href="' + href + '" target="_blank" rel="noopener" data-plat="' + plat + '"><b>' + label + "</b><span>" + sub + "</span><i>→</i></a>"; };
    return '<div class="bk-card ord"><span class="bk-grab" aria-hidden="true"></span><button class="bk-x" data-close aria-label="Close">×</button>' +
      (o.img ? '<img class="oi" src="' + o.img + '" alt="">' : "") +
      '<p class="bk-eyebrow">' + (o.kind === "beer" ? "Bruder beer" : "Bruder kitchen") + '</p><h2>' + B.esc(o.name || "") + '</h2><p class="bk-sub">' + B.esc(o.price || "") + (o.kind === "beer" ? " · 12 oz" : "") + (o.sim ? " · photo shows the full-size dish" : "") + '</p>' +
      '<div class="otab" role="tablist"><button role="tab" aria-selected="true" data-ot="pick">Pickup</button><button role="tab" aria-selected="false" data-ot="del">Delivery</button></div>' +
      '<div data-op="pick">' + go(item, o.toast ? "Order this on Toast" : "Order on Toast", "Bruder’s own online ordering · no fees · ready in about 15 min", "main", "toast") + "</div>" +
      '<div data-op="del" hidden>' + go(O.doordash, "DoorDash", "Delivered from Bruder", "", "doordash") + go(O.ubereats, "Uber Eats", "Delivered from Bruder", "", "ubereats") + "</div>" +
      '<p class="bk-fine">' + (o.toast ? "Opens Bruder’s Toast page on this item." : "Opens Bruder’s menu on that app. Find " + B.esc(o.name || "it") + " there.") + ' Rather call? <a href="tel:' + D.tel + '">' + D.phone + "</a></p></div>";
  }
  var modal, lastFocus;
  function ensureModal() {
    if (modal) return; modal = document.createElement("div"); modal.className = "bk"; modal.setAttribute("role", "dialog"); modal.setAttribute("aria-modal", "true"); document.body.appendChild(modal);
    modal.addEventListener("click", function (e) { if (e.target === modal || e.target.closest("[data-close]")) B.close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && modal.classList.contains("on")) B.close(); });
    var sy = null, dy = 0, card;
    modal.addEventListener("touchstart", function (e) { card = B.$(".bk-card", modal); var t = e.target; sy = (card.scrollTop <= 0 && !(t.closest && t.closest("input,select,textarea,.slot"))) || (t.closest && t.closest(".bk-grab")) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    modal.addEventListener("touchmove", function (e) { if (sy === null) return; dy = e.touches[0].clientY - sy; if (dy > 0) { card.style.transition = "none"; card.style.transform = "translateY(" + dy + "px)"; } }, { passive: true });
    modal.addEventListener("touchend", function () { if (sy === null) return; card.style.transition = "transform .2s"; card.style.transform = ""; if (dy > 90) B.close(); sy = null; });
  }
  B.open = function (type, opts) {
    opts = opts || {}; track("open:" + type);
    lastFocus = document.activeElement;
    if (type === "order") { ensureModal(); modal.setAttribute("aria-label", "Order " + (opts.name || "")); modal.innerHTML = openOrder(opts);
      B.$$("[data-ot]", modal).forEach(function (t) { t.onclick = function () { B.$$("[data-ot]", modal).forEach(function (x) { x.setAttribute("aria-selected", x === t); }); B.$$("[data-op]", modal).forEach(function (pn) { pn.hidden = pn.getAttribute("data-op") !== t.getAttribute("data-ot"); }); }; });
      B.$$("[data-plat]", modal).forEach(function (l) { l.addEventListener("click", function () { track("order:" + l.getAttribute("data-plat")); store({ type: "order", concept: concept, at: Date.now(), item: opts.name, platform: l.querySelector("b").textContent }); }); });
      modal.classList.add("on"); document.documentElement.classList.add("bk-lock"); setTimeout(function () { var x = B.$("[data-ot]", modal); if (x) x.focus(); }, 30); return; }
    var f = forms[type](opts);
    ensureModal();
    if (false) { modal.className = "bk"; modal.setAttribute("role", "dialog"); modal.setAttribute("aria-modal", "true"); document.body.appendChild(modal);
      modal.addEventListener("click", function (e) { if (e.target === modal || e.target.closest("[data-close]")) B.close(); });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && modal.classList.contains("on")) B.close(); });
      var sy = null, dy = 0, card;
      modal.addEventListener("touchstart", function (e) { card = B.$(".bk-card", modal); var t = e.target; sy = (card.scrollTop <= 0 && !(t.closest && t.closest("input,select,textarea,.slot"))) || (t.closest && t.closest(".bk-grab")) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
      modal.addEventListener("touchmove", function (e) { if (sy === null) return; dy = e.touches[0].clientY - sy; if (dy > 0) { card.style.transition = "none"; card.style.transform = "translateY(" + dy + "px)"; } }, { passive: true });
      modal.addEventListener("touchend", function () { if (sy === null) return; card.style.transition = "transform .2s"; card.style.transform = ""; if (dy > 90) B.close(); sy = null; });
    }
    modal.setAttribute("aria-label", f.title);
    modal.innerHTML = '<div class="bk-card"><span class="bk-grab" aria-hidden="true"></span><button class="bk-x" data-close aria-label="Close">×</button><p class="bk-eyebrow">Bruder Brewery &amp; Kitchen</p><h2>' + B.esc(f.title) + '</h2><p class="bk-sub">' + B.esc(f.sub) + '</p><form novalidate><div class="bk-grid">' + f.body + '</div><p class="bk-err" role="alert" hidden></p><button class="bk-go" type="submit">' + f.cta + '</button><p class="bk-fine">' + (type === "order" ? "Demo flow: nothing is ordered or charged. In the live site this button opens Bruder’s own ordering system with this item ready to add. " + B.ph("ordering link") : "Demo flow: nothing is sent. In the live site this goes straight to the host stand by text and email, or into the booking system Bruder already uses.") + '</p></form></div>';
    var form = B.$("form", modal), sl = B.$("[data-slots]", modal), dateIn = B.$('input[type=date][name=date]', modal);
    function paint() {
      if (!sl) return; var s = slots(dateIn.value);
      sl.innerHTML = s.length ? s.map(function (m, i) { var pick = opts.time ? B.t12(m) === opts.time : m === 19 * 60 || (i === 0 && s.indexOf(19 * 60) < 0); return '<label class="slot"><input type="radio" name="time" value="' + B.t12(m) + '"' + (pick ? " checked" : "") + "><span>" + B.t12(m) + "</span></label>"; }).join("") : '<p class="bk-closed">We’re closed that day. Pick another date.</p>';
    }
    if (sl) { paint(); dateIn.addEventListener("change", paint); }
    form.addEventListener("submit", function (e) {
      e.preventDefault(); var err = B.$(".bk-err", modal), bad = B.$$("[required]", form).filter(function (i) { return !i.value.trim(); })[0];
      if (!bad && sl && !B.$("input[name=time]:checked", form)) { err.textContent = "Pick a time to continue."; err.hidden = false; return; }
      var em = B.$("input[name=email]", form);
      if (!bad && em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em.value.trim())) { err.textContent = "Please enter a valid email."; err.hidden = false; em.focus(); return; }
      if (bad) { err.textContent = "Please fill in " + bad.closest("label").querySelector("span").textContent.toLowerCase() + "."; err.hidden = false; bad.focus(); return; }
      var data = { type: type, concept: concept, at: Date.now() }; new FormData(form).forEach(function (v, k) { data[k] = v; });
      store(data); track("submit:" + type);
      var when = data.date ? B.fmtDate(new Date(data.date + "T12:00:00"), { weekday: "long", month: "long", day: "numeric" }) : "";
      var line = type === "order" ? data.size + " × " + data.item + " · " + data.time.toLowerCase() : type === "table" ? "Table for " + data.size + " · " + when + " at " + data.time : type === "event" ? data.size + (data.size === "1" ? " spot" : " spots") + " · " + (data.event || "") + (opts.when ? " · " + opts.when : "") : data.occasion + " for " + data.size + " · " + when;
      B.$(".bk-card", modal).innerHTML = '<button class="bk-x" data-close aria-label="Close">×</button><div class="bk-done"><div class="bk-tick" aria-hidden="true">✓</div><h2>' + (type === "private" ? "Inquiry received" : type === "order" ? "Order received" : "You’re on the list") + "</h2><p class=\"bk-line\">" + B.esc(line) + "</p><p>Thanks, " + B.esc(data.name.split(" ")[0]) + ". " + (type === "private" ? "An events lead would reply within one business day." : "A confirmation text would go to " + B.esc(data.phone) + ".") + '</p><p class="bk-fine">Demo flow: nothing was sent. This request now shows in the <a href="' + base + 'dashboard/">owner view</a>.</p><button class="bk-go" data-close>Done</button></div>';
      B.$(".bk-go", modal).focus();
    });
    modal.classList.add("on"); document.documentElement.classList.add("bk-lock");
    setTimeout(function () { var i = B.$("input:not([type=hidden]),select", modal); if (i) i.focus(); }, 30);
  };
  /* a bottom sheet with any content (quiz, calendar, gift cards) */
  B.sheet = function (html, label) {
    ensureModal(); lastFocus = document.activeElement; modal.setAttribute("aria-label", label || "");
    modal.innerHTML = '<div class="bk-card sheet"><span class="bk-grab" aria-hidden="true"></span><button class="bk-x" data-close aria-label="Close">×</button>' + html + "</div>";
    modal.classList.add("on"); document.documentElement.classList.add("bk-lock");
    setTimeout(function () { var x = B.$("button:not(.bk-x),a", modal); if (x) x.focus(); }, 30);
    return B.$(".bk-card", modal);
  };
  B.close = function () { if (!modal) return; modal.classList.remove("on"); document.documentElement.classList.remove("bk-lock"); if (lastFocus) lastFocus.focus(); };

  /* ---------- wiring by attribute ---------- */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-book]"), inner = e.target.closest("a"); if (b && inner && inner !== b && b.contains(inner)) b = null; if (b) { e.preventDefault(); var o = {}; try { o = JSON.parse(b.getAttribute("data-opts") || "{}"); } catch (x) {} B.open(b.getAttribute("data-book"), o); return; }
    var t = e.target.closest("[data-track]"); if (t) track(t.getAttribute("data-track"));
  });
  document.addEventListener("DOMContentLoaded", function () {
    var s = B.status();
    B.$$("[data-status]").forEach(function (el) { el.textContent = s.text; el.classList.toggle("is-open", s.open); });
    B.$$("[data-hours]").forEach(function (el) { el.innerHTML = B.hoursRows(); });
    B.$$("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
    track("view:" + concept);
    /* demo ribbon */
    var r = document.createElement("div"); r.className = "demo-ribbon";
    if (isSite) r.innerHTML = '<span><b>Concept demo</b> by JP Silva Digital · not Bruder’s live site · bookings are simulated</span><nav aria-label="Demo navigation"><a href="' + base + 'dashboard/">Owner view</a></nav>'; else
    r.innerHTML = '<span><b>Concept demo</b> by JP Silva Digital · not Bruder’s live site · bookings are simulated</span><nav aria-label="Demo navigation"><a href="../">All concepts</a><a href="../a/"' + (concept === "a" ? ' aria-current="page"' : "") + '>A</a><a href="../b/"' + (concept === "b" ? ' aria-current="page"' : "") + '>B</a><a href="../c/"' + (concept === "c" ? ' aria-current="page"' : "") + '>C</a><a href="../dashboard/">Owner view</a></nav>';
    document.body.insertBefore(r, document.body.firstChild);
    /* reveal on scroll */
    if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add("in"); io.unobserve(x.target); } }); }, { rootMargin: "0px 0px -8% 0px" });
      B.$$(".rv").forEach(function (el) { io.observe(el); });
    } else B.$$(".rv").forEach(function (el) { el.classList.add("in"); });
  });
})();
