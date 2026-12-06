/* darkpyxlz coins: one wallet shared by every app on darkpyxlz.github.io.

   Coins are earned only in Scibook (/physbook/), by learning, and spent in the games:
   Meridian (/tcwremake/), Cytos (/biohub/), ChemCorp (/chemcorp/) and Firmament (/SAO/).
   All of these pages share one origin, so they read and write the same localStorage record
   and the balance is the same in every app (and every tab) of this browser.

   Load it before an app's own scripts, naming the app:
     <script src="/wallet/coins.js" data-app="cytos"></script>

   window.Coins
     balance()                       whole-coin balance
     can(price)                      true when the balance covers price
     purchase(price, label, apply)   deducts price, then runs apply(); if apply returns false or throws,
                                     the coins are put back. Returns true when the purchase went through.
     spend(price, label)             deducts price with nothing to apply (true/false)
     mint(amount, why, key)          Scibook only. With a key, the mint happens at most once.
     minted(key)                     true once a mint with this key has happened
     history(n)                      newest first: {type: 'earn'|'spend'|'refund', amount, app, label, at}
     totals()                        {earned, spent, balance, byApp: {app: coins spent there}}
     on(fn)                          fn(balance, change) after any change here or in another tab; returns off()
     chip(options)                   a live balance badge linking to the wallet page
     icon(size)                      the coin as an inline SVG string
     snapshot() / restore(snapshot)  carry the wallet inside Scibook's progress export (restore: Scibook only)
     format(n)                       "1,234"
     app, version, persistent, links, apps
*/
(function () {
  'use strict';
  var VERSION = 1;
  if (window.Coins && window.Coins.version >= VERSION) return;

  var KEY = 'darkpyxlz.coins.v1';
  var LOG_MAX = 200;
  var MINTERS = { scibook: true };
  var APPS = [
    { id: 'meridian', name: 'Meridian', href: '/tcwremake/', blurb: 'square track tiles, ports and sea lanes between the world’s capitals' },
    { id: 'cytos', name: 'Cytos', href: '/biohub/', blurb: 'cell biology idle game' },
    { id: 'chemcorp', name: 'ChemCorp', href: '/chemcorp/', blurb: 'organic chemistry idle lab' },
    { id: 'firmament', name: 'Firmament', href: '/SAO/', blurb: 'space corporation on the real night sky' }
  ];
  var NAMES = { scibook: 'Scibook', meridian: 'Meridian', cytos: 'Cytos', chemcorp: 'ChemCorp', firmament: 'Firmament' };
  var LINKS = { earn: '/physbook/', wallet: '/wallet/' };

  var tag = document.currentScript;
  var app = (tag && tag.getAttribute('data-app')) || '';

  /* ---------- storage ---------- */
  var store = null;
  try {
    store = window.localStorage;
    store.setItem('__coins_probe__', '1');
    store.removeItem('__coins_probe__');
  } catch (e) { store = null; }
  var memory = null; // used only when localStorage is blocked: the balance then lasts for this page only

  function whole(x) {
    x = Math.floor(Number(x));
    return isFinite(x) && x > 0 ? x : 0;
  }
  function blank() { return { v: VERSION, earned: 0, spent: 0, keys: {}, byApp: {}, log: [] }; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clean(o) {
    var w = blank();
    if (!o || typeof o !== 'object') return w;
    w.earned = whole(o.earned);
    w.spent = Math.min(whole(o.spent), w.earned);
    if (o.keys && typeof o.keys === 'object') {
      for (var k in o.keys) if (own(o.keys, k)) w.keys[String(k).slice(0, 120)] = whole(o.keys[k]) || 1;
    }
    if (o.byApp && typeof o.byApp === 'object') {
      for (var a in o.byApp) if (own(o.byApp, a)) w.byApp[String(a).slice(0, 40)] = whole(o.byApp[a]);
    }
    if (Array.isArray(o.log)) {
      for (var i = 0; i < o.log.length && w.log.length < LOG_MAX; i++) {
        var e = o.log[i];
        if (!e || typeof e !== 'object' || !whole(e.amount)) continue;
        w.log.push({
          type: e.type === 'earn' || e.type === 'refund' ? e.type : 'spend',
          amount: whole(e.amount),
          app: String(e.app || '').slice(0, 40),
          label: String(e.label || '').slice(0, 140),
          at: whole(e.at)
        });
      }
    }
    return w;
  }
  function read() {
    if (!store) return memory || (memory = blank());
    try {
      var t = store.getItem(KEY);
      return t ? clean(JSON.parse(t)) : blank();
    } catch (e) { return blank(); }
  }
  function write(w) {
    if (!store) { memory = w; return true; }
    try { store.setItem(KEY, JSON.stringify(w)); return true; } catch (e) { return false; }
  }
  function bal(w) { return Math.max(0, w.earned - w.spent); }
  function log(w, entry) {
    w.log.unshift(entry);
    if (w.log.length > LOG_MAX) w.log.length = LOG_MAX;
  }
  function warn(msg) { try { console.warn('[coins] ' + msg); } catch (e) { /* no console */ } }

  /* ---------- change events (this page and other tabs/frames) ---------- */
  var listeners = [];
  function emit(change) {
    var b = bal(read());
    listeners.slice().forEach(function (fn) {
      try { fn(b, change); } catch (e) { warn('listener failed: ' + (e && e.message)); }
    });
  }
  window.addEventListener('storage', function (e) {
    if (e.key === KEY || e.key === null) emit({ type: 'sync' });
  });

  /* ---------- core operations ---------- */
  function canMint() {
    // Scibook lives at /physbook/; the games embedded in it live under /physbook/games/ and may not mint.
    return !!MINTERS[app] && !/\/games\//.test(location.pathname);
  }
  function mint(amount, why, key) {
    amount = whole(amount);
    if (!amount) return 0;
    if (!canMint()) {
      warn('only Scibook can create coins; ' + (app || 'this page') + ' tried to mint ' + amount + '.');
      return 0;
    }
    var w = read();
    if (key != null) {
      key = String(key).slice(0, 120);
      if (w.keys[key]) return 0;
      w.keys[key] = Date.now();
    }
    w.earned += amount;
    log(w, { type: 'earn', amount: amount, app: app, label: String(why || '').slice(0, 140), at: Date.now() });
    if (!write(w)) { warn('could not save the wallet (storage full?)'); return 0; }
    emit({ type: 'earn', amount: amount, label: why || '' });
    return amount;
  }
  function deduct(price, label) {
    var w = read();
    if (bal(w) < price) return null;
    w.spent += price;
    w.byApp[app || 'unknown'] = (w.byApp[app || 'unknown'] || 0) + price;
    var entry = { type: 'spend', amount: price, app: app, label: String(label || '').slice(0, 140), at: Date.now() };
    log(w, entry);
    return write(w) ? entry : null;
  }
  function undo(price, entry) {
    var w = read();
    w.spent = Math.max(0, w.spent - price);
    var a = app || 'unknown';
    w.byApp[a] = Math.max(0, (w.byApp[a] || 0) - price);
    var i = -1;
    for (var j = 0; j < w.log.length; j++) {
      var e = w.log[j];
      if (e.type === 'spend' && e.at === entry.at && e.amount === entry.amount && e.label === entry.label) { i = j; break; }
    }
    if (i >= 0) w.log.splice(i, 1);
    write(w);
  }
  function spend(price, label) {
    price = whole(price);
    if (!price) return false;
    var entry = deduct(price, label);
    if (!entry) return false;
    emit({ type: 'spend', amount: price, label: label || '' });
    return true;
  }
  function purchase(price, label, apply) {
    price = whole(price);
    if (!price) return false;
    var entry = deduct(price, label);
    if (!entry) return false;
    var ok = false;
    try { ok = typeof apply === 'function' ? apply() !== false : true; } catch (e) {
      warn('purchase "' + label + '" failed and was refunded: ' + (e && e.message));
      ok = false;
    }
    if (!ok) { undo(price, entry); emit({ type: 'refund', amount: price, label: label || '' }); return false; }
    emit({ type: 'spend', amount: price, label: label || '' });
    return true;
  }
  function history(n) {
    var l = read().log;
    return (n ? l.slice(0, n) : l.slice()).map(function (e) {
      return { type: e.type, amount: e.amount, app: e.app, appName: NAMES[e.app] || e.app, label: e.label, at: e.at };
    });
  }
  function totals() {
    var w = read(), by = {};
    for (var a in w.byApp) if (own(w.byApp, a)) by[a] = w.byApp[a];
    return { earned: w.earned, spent: w.spent, balance: bal(w), byApp: by };
  }
  function snapshot() { return JSON.parse(JSON.stringify(read())); }
  function restore(snap) {
    if (!canMint()) { warn('only Scibook can restore a wallet.'); return false; }
    if (!snap || typeof snap !== 'object') return false;
    var w = clean(snap);
    if (!write(w)) return false;
    emit({ type: 'restore' });
    return true;
  }
  function format(n) {
    n = Math.floor(Number(n) || 0);
    try { return n.toLocaleString('en-GB'); } catch (e) { return String(n); }
  }

  /* ---------- UI helpers ---------- */
  function icon(size) {
    size = size || 16;
    return '<svg class="coin-ico" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
      '<circle cx="12" cy="12" r="10.5" fill="#f2b632"/><circle cx="12" cy="12" r="10.5" fill="none" stroke="#b9801a" stroke-width="1.6"/>' +
      '<circle cx="12" cy="12" r="6.6" fill="none" stroke="#fff3c4" stroke-width="1.6" opacity=".9"/>' +
      '<circle cx="12" cy="12" r="2.6" fill="#b9801a"/></svg>';
  }
  var reduceMotion = false;
  try { reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* old browser */ }

  function chip(opts) {
    opts = opts || {};
    var a = document.createElement('a');
    a.className = 'coins-chip' + (opts.className ? ' ' + opts.className : '');
    a.href = opts.href || LINKS.wallet;
    a.target = opts.target || '_blank';
    a.rel = 'noopener';
    a.title = 'Coins: earned by learning in Scibook, spent in Meridian, Cytos, ChemCorp and Firmament. Open the wallet.';
    a.setAttribute('style', 'display:inline-flex;align-items:center;gap:.4em;padding:.3em .75em;border-radius:999px;' +
      'font:inherit;font-weight:700;line-height:1.2;text-decoration:none;color:inherit;white-space:nowrap;' +
      'font-variant-numeric:tabular-nums;background:rgba(242,182,50,.16);box-shadow:inset 0 0 0 1px rgba(242,182,50,.45);' +
      (opts.style || ''));
    var num = document.createElement('span');
    a.innerHTML = icon(opts.size || 16);
    a.appendChild(num);
    var last = null;
    function paint(b) {
      num.textContent = format(b) + (opts.label === false ? '' : ' coins');
      a.setAttribute('aria-label', format(b) + ' coins. Open the wallet');
      if (last !== null && b !== last && !reduceMotion && a.animate) {
        a.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
      }
      last = b;
    }
    paint(bal(read()));
    // Stop listening once a chip that was on the page has been removed (apps that re-render their header).
    var seen = false;
    var off = on(function (b) {
      if (a.isConnected) seen = true;
      else if (seen) { off(); return; }
      paint(b);
    });
    a.coinsOff = off;
    return a;
  }
  function on(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  window.Coins = Object.freeze({
    version: VERSION,
    app: app,
    persistent: !!store,
    links: LINKS,
    apps: APPS,
    names: NAMES,
    balance: function () { return bal(read()); },
    can: function (price) { return bal(read()) >= whole(price); },
    purchase: purchase,
    spend: spend,
    mint: mint,
    minted: function (key) { return !!read().keys[String(key).slice(0, 120)]; },
    canMint: canMint,
    history: history,
    totals: totals,
    on: on,
    chip: chip,
    icon: icon,
    snapshot: snapshot,
    restore: restore,
    format: format
  });
})();
