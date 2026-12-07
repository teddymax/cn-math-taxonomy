/* 账号：用户名密码登录 + 会话管理 + 页头入口（本站自建后端，不使用邮箱验证码）。
 * 登录完全可选；不登录时本站一切照旧，这个文件只往页头放一个「登录」按钮，再按页面里预留的位置
 * （.cnm-nudge-slot[data-nudge]）放可关闭的登录提示，别的什么都不做。
 * 会话令牌存在 localStorage 的 cnmAuth.v1；云同步见 assets/sync.js。window.CnmAccount。 */
(function () {
  'use strict';
  var SESSION_KEY = 'cnmAuth.v1';

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsRemove(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function readSession() {
    try {
      var s = JSON.parse(lsGet(SESSION_KEY));
      if (s && typeof s.token === 'string' && typeof s.username === 'string' && Number(s.exp) > Date.now()) return s;
    } catch (e) {}
    return null;
  }
  function isLoggedIn() { return !!readSession(); }
  function email() { var s = readSession(); return s ? s.username : ''; }

  function emitAuth() {
    try { window.dispatchEvent(new CustomEvent('cnm:auth', { detail: { loggedIn: isLoggedIn(), email: email() } })); } catch (e) {}
  }

  /* 同源 API。返回 { status, data }；网络不通时 reject。
   * sync.js 里写死的是 /sync 与 /sync/<name>，这里映射到本站自建后端的 /api/sync，
   * 这样原作者的同步合并算法（sync.js）一个字都不用改。 */
  function api(method, path, body) {
    if (path === '/sync' || path.indexOf('/sync/') === 0) path = '/api' + path;
    var headers = {};
    var s = readSession();
    if (s) headers.Authorization = 'Bearer ' + s.token;
    var init = { method: method, headers: headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(path, init).then(function (res) {
      var ext = Number(res.headers && res.headers.get && res.headers.get('X-Session-Expires'));
      var cur = readSession();
      if (ext && cur && cur.token === (s && s.token) && ext > cur.exp) {
        lsSet(SESSION_KEY, JSON.stringify({ token: cur.token, username: cur.username, email: cur.username, exp: ext }));
      }
      return res.json().catch(function () { return null; }).then(function (data) { return { status: res.status, data: data }; });
    });
  }

  function register(username, password) { return api('POST', '/api/auth/register', { username: username, password: password }); }
  function login(username, password) { return api('POST', '/api/auth/login', { username: username, password: password }); }

  function saveSession(res) {
    if (res.status === 200 && res.data && res.data.token) {
      lsSet(SESSION_KEY, JSON.stringify({
        token: res.data.token,
        username: res.data.username,
        email: res.data.username,
        exp: res.data.expires_at
      }));
      emitAuth();
      return true;
    }
    return false;
  }

  function logout() {
    var pending = isLoggedIn() ? api('POST', '/api/auth/logout').catch(function () {}) : Promise.resolve();
    lsRemove(SESSION_KEY);
    emitAuth();
    return pending;
  }
  function expire() { lsRemove(SESSION_KEY); emitAuth(); }

  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') el.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) el.appendChild(arguments[i]);
    return el;
  }

  var CSS = [
    '.cnm-acc-wrap{display:inline-flex;align-items:center;gap:8px;margin-left:6px;min-width:0}',
    '.nav-link.cnm-account-btn{border:1px solid var(--brand,#0f6e62);background:var(--brand,#0f6e62);color:var(--on-brand,#fff);font:inherit;font-size:1.05rem;font-weight:750;padding:0 18px;cursor:pointer;gap:7px;max-width:15em}',
    '.nav-link.cnm-account-btn:hover{background:var(--brand-strong,#0c574e);color:var(--on-brand,#fff)}',
    '.nav-link.cnm-account-btn.cnm-on{background:var(--brand-soft,#e6f4f1);color:var(--brand-strong,#0c574e);font-size:1rem;padding:0 14px}',
    '.nav-link.cnm-account-btn.cnm-on:hover{background:var(--brand-soft,#e6f4f1);color:var(--brand-strong,#0c574e)}',
    '.nav-link.cnm-account-btn:focus-visible{outline:2px solid var(--focus,#0f6e62);outline-offset:2px}',
    '.cnm-acc-email{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
    '.cnm-acc-hint{font-size:.76rem;line-height:1.3;color:var(--muted,#5c6370);white-space:nowrap}',
    '@media (max-width:560px){.cnm-acc-hint{display:none}.cnm-acc-wrap{margin-left:0}.nav-link.cnm-account-btn{font-size:1rem;padding:0 14px;min-height:36px}}',
    '.cnm-nudge{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:12px 0;padding:10px 8px 10px 14px;border:1px solid var(--line,#e3e6ed);border-radius:var(--radius-sm,10px);background:var(--brand-soft,#e6f4f1);color:var(--text,#17191f);font-size:.92rem;line-height:1.5}',
    '.cnm-nudge[data-kind="home"]{justify-content:center;margin:0;border-width:0 0 1px;border-radius:0;padding:8px 12px}',
    '.cnm-nudge-text{flex:0 1 auto;min-width:0}',
    '.cnm-nudge-go{min-height:36px;padding:0 16px;font:inherit;font-weight:700;border-radius:999px;border:1px solid var(--brand,#0f6e62);background:var(--brand,#0f6e62);color:var(--on-brand,#fff);cursor:pointer;white-space:nowrap}',
    '.cnm-nudge-go:hover{background:var(--brand-strong,#0c574e)}',
    '.cnm-nudge-x{width:36px;height:36px;padding:0;font-size:1.3rem;line-height:1;border:0;border-radius:50%;background:transparent;color:var(--muted,#5c6370);cursor:pointer}',
    '.cnm-nudge-x:hover{background:var(--bg-muted,#eef0f3)}',
    '.cnm-nudge-go:focus-visible,.cnm-nudge-x:focus-visible{outline:2px solid var(--focus,#0f6e62);outline-offset:2px}',
    '@media print{.cnm-acc-wrap,.cnm-nudge{display:none!important}}',
    '.cnm-dot{width:8px;height:8px;border-radius:50%;background:var(--ok,#157a3a);flex:none}',
    '.cnm-dot[data-s="syncing"]{background:var(--warn,#9a3412)}',
    '.cnm-dot[data-s="error"]{background:var(--bad,#b91c1c)}',
    '.cnm-acc-mask{position:fixed;inset:0;z-index:1000;background:rgba(15,23,32,.45);display:flex;align-items:center;justify-content:center;padding:16px}',
    '.cnm-acc-box{width:100%;max-width:380px;max-height:100%;overflow:auto;background:var(--bg-elev,#fff);color:var(--text,#17191f);border:1px solid var(--line,#e3e6ed);border-radius:var(--radius,14px);box-shadow:0 18px 50px rgba(0,0,0,.25);padding:20px 20px 18px;font-family:var(--font,sans-serif)}',
    '.cnm-acc-box h2{margin:0 0 6px;font-size:1.15rem}',
    '.cnm-acc-box p{margin:6px 0;font-size:.9rem;line-height:1.55;color:var(--muted,#5c6370)}',
    '.cnm-acc-box label.cnm-field{display:block;margin:12px 0 4px;font-size:.88rem;font-weight:650}',
    '.cnm-acc-box input[type=text],.cnm-acc-box input[type=password]{width:100%;box-sizing:border-box;padding:10px 12px;font:inherit;font-size:1rem;border:1px solid var(--line,#ccd);border-radius:var(--radius-sm,10px);background:var(--bg,#fff);color:inherit}',
    '.cnm-acc-box input:focus-visible,.cnm-acc-box button:focus-visible{outline:2px solid var(--focus,#0f6e62);outline-offset:2px}',
    '.cnm-acc-row{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}',
    '.cnm-acc-row button{flex:1 1 auto;min-height:42px;padding:0 14px;font:inherit;font-weight:650;border-radius:var(--radius-sm,10px);border:1px solid var(--line,#ccd);background:var(--bg-muted,#eef0f3);color:inherit;cursor:pointer}',
    '.cnm-acc-row button.cnm-primary{background:var(--brand,#0f6e62);border-color:var(--brand,#0f6e62);color:var(--on-brand,#fff)}',
    '.cnm-acc-row button:disabled{opacity:.55;cursor:default}',
    '.cnm-acc-msg{min-height:1.2em;margin:8px 0 0;font-size:.86rem;color:var(--bad,#b91c1c)}',
    '.cnm-acc-msg.ok{color:var(--ok,#157a3a)}',
    '.cnm-toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:1001;max-width:calc(100% - 32px);display:flex;gap:12px;align-items:center;padding:10px 14px;border-radius:999px;background:var(--text,#17191f);color:var(--bg-elev,#fff);font-size:.9rem;box-shadow:0 8px 24px rgba(0,0,0,.25)}',
    '.cnm-toast button{white-space:nowrap;font:inherit;font-weight:700;border:0;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;padding:4px}'
  ].join('\n');

  var wrap = null;
  var button = null;
  var hint = null;
  var dot = null;
  var mask = null;
  var returnFocus = null;
  var syncStatus = { state: 'idle', at: 0, message: '' };

  function syncText() {
    var st = syncStatus.state;
    if (st === 'syncing') return '同步中……';
    if (st === 'error') return '同步没成功：' + (syncStatus.message || '网络不通') + '。改动仍保存在本机，稍后会重试。';
    var eng = window.CnmSyncEngine;
    var at = (eng && eng.lastSyncAt()) || 0;
    if (!at) return '已登录，还没完成第一次同步。';
    var min = Math.floor((Date.now() - at) / 60000);
    return '已同步 · ' + (min < 1 ? '刚刚' : min + ' 分钟前');
  }
  function syncShort() {
    var st = syncStatus.state;
    if (st === 'syncing') return '同步中……';
    if (st === 'error') return '同步未成功';
    var eng = window.CnmSyncEngine;
    var at = (eng && eng.lastSyncAt()) || 0;
    if (!at) return '尚未同步';
    var min = Math.floor((Date.now() - at) / 60000);
    return '已同步 · ' + (min < 1 ? '刚刚' : min + ' 分钟前');
  }

  function refreshButton() {
    if (!button) return;
    var on = isLoggedIn();
    button.className = 'nav-link cnm-account-btn' + (on ? ' cnm-on' : '');
    button.textContent = '';
    if (on) {
      dot = h('span', { class: 'cnm-dot', 'data-s': syncStatus.state === 'syncing' ? 'syncing' : (syncStatus.state === 'error' ? 'error' : 'ok'), 'aria-hidden': 'true' });
      button.appendChild(dot);
      button.appendChild(h('span', { class: 'cnm-acc-email', text: email() }));
      button.setAttribute('aria-label', '账号：' + email());
    } else {
      button.textContent = '登录';
      button.removeAttribute('aria-label');
    }
    button.title = on ? email() + ' · ' + syncText() : '登录后可在多台设备间同步档案和错题（可选）';
    hint.textContent = on ? syncShort() : '登录后换设备不丢';
  }

  function closeDialog() {
    if (!mask) return;
    document.removeEventListener('keydown', onKey, true);
    mask.remove();
    mask = null;
    if (returnFocus && returnFocus.focus) returnFocus.focus();
  }
  function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeDialog(); } }

  function openDialog() {
    if (mask) return;
    returnFocus = document.activeElement;
    var box = h('div', { class: 'cnm-acc-box', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cnm-acc-title' });
    mask = h('div', { class: 'cnm-acc-mask', onclick: function (e) { if (e.target === mask) closeDialog(); } }, box);
    document.body.appendChild(mask);
    document.addEventListener('keydown', onKey, true);
    if (isLoggedIn()) renderAccount(box); else renderForm(box, false);
  }

  function errorText(res) {
    var d = res && res.data;
    if (d && d.message) return d.message;
    return '服务暂时不可用，请稍后再试。';
  }

  function renderForm(box, registering) {
    var nameInput = h('input', { type: 'text', id: 'cnm-acc-user', autocomplete: 'username', maxlength: '32', placeholder: '用户名' });
    var pwInput = h('input', { type: 'password', id: 'cnm-acc-pass', autocomplete: registering ? 'new-password' : 'current-password', maxlength: '128', placeholder: registering ? '设置密码（至少 8 位）' : '密码' });
    var msg = h('p', { class: 'cnm-acc-msg', role: 'alert' });
    var go = h('button', { type: 'button', class: 'cnm-primary', text: registering ? '注册并登录' : '登录' });
    function submit() {
      var username = nameInput.value.trim();
      var password = pwInput.value;
      if (!/^[\w\u4e00-\u9fa5]{2,32}$/.test(username)) { msg.textContent = '用户名需 2-32 位字母、数字、下划线或中文。'; return; }
      if (password.length < 8) { msg.textContent = '密码至少 8 位。'; return; }
      go.disabled = true;
      msg.className = 'cnm-acc-msg';
      msg.textContent = '请稍候……';
      var req = registering ? register(username, password) : login(username, password);
      req.then(function (res) {
        if (saveSession(res)) { closeDialog(); return; }
        msg.textContent = errorText(res);
        go.disabled = false;
      }, function () {
        msg.textContent = '网络不通，请检查网络后再试。';
        go.disabled = false;
      });
    }
    go.addEventListener('click', submit);
    pwInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
    var toggle = h('button', { type: 'button', text: registering ? '已有账号？登录' : '没有账号？注册', onclick: function () { renderForm(box, !registering); } });
    box.replaceChildren(
      h('h2', { id: 'cnm-acc-title', text: registering ? '注册' : '登录' }),
      h('p', { text: '登录可选。登录后孩子档案、诊断记录、错题本和期末计划会同步到本站服务器，换设备也能接着用。不登录也能完整使用全部功能。' }),
      h('label', { class: 'cnm-field', for: 'cnm-acc-user', text: '用户名' }), nameInput,
      h('label', { class: 'cnm-field', for: 'cnm-acc-pass', text: '密码' }), pwInput,
      msg,
      h('div', { class: 'cnm-acc-row' }, go, toggle, h('button', { type: 'button', text: '取消', onclick: closeDialog }))
    );
    nameInput.focus();
  }

  function renderAccount(box) {
    var status = h('p', { text: syncText() });
    var sync = h('button', { type: 'button', text: '立即同步', onclick: function () {
      if (window.CnmSyncEngine) window.CnmSyncEngine.syncAll();
    } });
    box.replaceChildren(
      h('h2', { id: 'cnm-acc-title', text: '我的账号' }),
      h('p', { text: email() }),
      status,
      h('p', { text: '退出登录不会删除这台设备上的数据；以后再登录会继续同步。' }),
      h('div', { class: 'cnm-acc-row' }, sync,
        h('button', { type: 'button', text: '退出登录', onclick: function () { logout().then(closeDialog, closeDialog); } }),
        h('button', { type: 'button', text: '关闭', onclick: closeDialog }))
    );
    box._status = status;
  }

  function showToast(text, label, action) {
    var old = document.querySelector('.cnm-toast');
    if (old) old.remove();
    var toast = h('div', { class: 'cnm-toast', role: 'status' },
      h('span', { text: text }),
      h('button', { type: 'button', text: label, onclick: function () { toast.remove(); action(); } }));
    document.body.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 15000);
  }

  var cssAdded = false;
  function ensureStyle() {
    if (cssAdded || !document.head) return;
    cssAdded = true;
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function mount() {
    if (button || !document.body) return;
    var host = document.querySelector('.site-nav .page-links') || document.querySelector('.site-nav');
    if (!host) return;
    ensureStyle();
    button = h('button', { type: 'button', class: 'nav-link cnm-account-btn', id: 'cnm-account-btn', onclick: openDialog });
    hint = h('span', { class: 'cnm-acc-hint' });
    wrap = h('span', { class: 'cnm-acc-wrap' }, button, hint);
    var search = host.querySelector('.resource-search-btn');
    if (search) host.insertBefore(wrap, search); else host.appendChild(wrap);
    refreshButton();
    setInterval(function () { if (isLoggedIn() && !document.hidden) refreshButton(); }, 60000);
  }

  var NUDGES = {
    home: { kind: 'home', text: '登录后，孩子档案、诊断记录和错题本会同步到本站服务器，换手机或电脑也不丢。登录可选，不登录一切照旧。' },
    diagnose: { kind: 'card', text: '登录后，诊断记录和错题本换设备也能看。' },
    wrongbook: { kind: 'card', text: '登录后，错题本和诊断记录换设备也能看。' }
  };
  function nudgeKey(name) { return 'cnmNudge.' + name; }

  function fillNudge(slot) {
    var name = slot.getAttribute('data-nudge');
    var def = NUDGES[name];
    slot.setAttribute('data-cnm-done', '1');
    if (!def) return;
    if (isLoggedIn()) { if (name === 'home') lsSet(nudgeKey(name), '1'); return; }
    if (lsGet(nudgeKey(name))) return;
    ensureStyle();
    function dismiss() { lsSet(nudgeKey(name), '1'); slot.replaceChildren(); }
    slot.appendChild(h('aside', { class: 'cnm-nudge', 'data-kind': def.kind, 'aria-label': '登录提示' },
      h('span', { class: 'cnm-nudge-text', text: def.text }),
      h('button', { class: 'cnm-nudge-go', text: '去登录', onclick: openDialog }),
      h('button', { class: 'cnm-nudge-x', 'aria-label': '关闭提示', title: '关闭，不再提示', text: '×', onclick: dismiss })));
  }
  function fillNudges() {
    var slots = document.querySelectorAll('.cnm-nudge-slot[data-nudge]:not([data-cnm-done])');
    for (var i = 0; i < slots.length; i++) fillNudge(slots[i]);
  }
  function clearNudges() {
    var slots = document.querySelectorAll('.cnm-nudge-slot[data-nudge]');
    for (var i = 0; i < slots.length; i++) {
      if (slots[i].getAttribute('data-nudge') === 'home') lsSet(nudgeKey('home'), '1');
      slots[i].replaceChildren();
    }
  }
  function watchSlots() {
    fillNudges();
    if (!window.MutationObserver || !document.body) return;
    var queued = false;
    new MutationObserver(function () {
      if (queued) return;
      queued = true;
      (window.requestAnimationFrame || setTimeout)(function () { queued = false; fillNudges(); });
    }).observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('cnm:auth', function () {
    syncStatus = { state: 'idle', at: 0, message: '' };
    refreshButton();
    if (mask && !isLoggedIn()) closeDialog();
    if (isLoggedIn()) clearNudges();
  });
  window.addEventListener('cnm:sync', function (e) {
    syncStatus = e.detail || syncStatus;
    refreshButton();
    if (mask) {
      var st = mask.querySelector('.cnm-acc-box');
      if (st && st._status) st._status.textContent = syncText();
    }
    if (syncStatus.state === 'applied') showToast('已从云端同步了新数据', '刷新页面', function () { location.reload(); });
    if (syncStatus.state === 'signedout') showToast('登录已过期，本机数据都还在。要继续同步请重新登录。', '登录', openDialog);
  });

  window.CnmAccount = {
    isLoggedIn: isLoggedIn, email: email, api: api, register: register, login: login,
    logout: logout, expire: expire, open: openDialog, fillNudges: fillNudges
  };

  function start() { mount(); watchSlots(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
