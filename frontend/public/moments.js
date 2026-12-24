/** 前台发布说说：登录用户可直接发布短动态，支持图片、位置、心情、点赞与删除。 */
(function () {
  'use strict';

  var token = null;
  var csrf = '';
  var me = null;

  try {
    token = localStorage.getItem('lill_token');
    csrf = localStorage.getItem('lill_csrf_token') || '';
  } catch (e) {}

  function authHeaders(extra) {
    var headers = extra || {};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (csrf) headers['X-CSRF-Token'] = csrf;
    return headers;
  }

  async function request(path, options) {
    options = options || {};
    var headers = authHeaders(options.headers || {});
    if (options.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    var res = await fetch(path, { method: options.method || 'GET', headers: headers, body: options.body });
    var data = null;
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401) { try { localStorage.removeItem('lill_token'); localStorage.removeItem('lill_csrf_token'); } catch (e) {} }
    if (!res.ok || !data || data.code !== 0) throw new Error((data && data.message) || ('请求失败（HTTP ' + res.status + '）'));
    return data.data;
  }

  function injectStyles() {
    if (document.getElementById('lill-moments-style')) return;
    var style = document.createElement('style');
    style.id = 'lill-moments-style';
    style.textContent = [
      '.lill-moment-fab{position:fixed;right:24px;bottom:24px;z-index:900;border:0;border-radius:999px;padding:12px 18px;background:var(--primary,#23282b);color:#fff;font-size:14px;font-weight:600;cursor:pointer}',
      '.lill-moment-fab:hover{transform:translateY(-1px);text-decoration:none}',
      'a.lill-moment-fab{display:inline-block;text-decoration:none;background:transparent;color:#334155;border:1px solid #cbd5e1}',
      '.lill-dark a.lill-moment-fab{color:#e5e7eb;border-color:#475569}',
      '.lill-moment-modal{position:fixed;inset:0;z-index:1000;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;padding:20px}',
      '.lill-moment-modal-panel{width:min(560px,100%);max-height:90vh;overflow:auto;background:#fff;color:#0f172a;border-radius:18px;padding:22px;border:1px solid #e2e8f0;font-family:system-ui,-apple-system,"Segoe UI","Noto Sans SC",sans-serif}',
      '.lill-dark .lill-moment-modal-panel{background:#1f2937;color:#e5e7eb}',
      '.lill-moment-modal-panel h3{margin:0 0 14px;font-size:18px}',
      '.lill-moment-modal-panel textarea,.lill-moment-modal-panel input[type=text]{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;font:inherit;background:transparent;color:inherit;margin-bottom:10px}',
      '.lill-moment-modal-panel textarea{min-height:120px;resize:vertical}',
      '.lill-moment-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}',
      '.lill-moment-modal-panel select{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;font:inherit;background:transparent;color:inherit;grid-column:1/-1}',
      '.lill-moment-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}',
      '.lill-moment-actions button{border-radius:9px;padding:9px 16px;font-size:14px;cursor:pointer;border:1px solid #cbd5e1;background:transparent;color:inherit}',
      '.lill-moment-actions .primary{background:#23282b;color:#fff;border-color:#23282b}',
      '.lill-moment-msg{min-height:20px;font-size:13px;color:#dc2626;margin-top:8px}',
      '.moment-card{background:var(--card, #fff);border:1px solid var(--border, #e2e8f0);border-radius:16px;padding:20px 22px;margin-bottom:16px}',
      '.moment-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:10px;font-size:13px;color:var(--text-light,#64748b)}',
      '.moment-head strong{font-size:15px;color:var(--text,#0f172a)}',
      '.moment-location,.moment-mood{background:var(--soft,#f1f5f9);border-radius:999px;padding:2px 9px}',
      '.moment-body{font-size:15px;line-height:1.8;color:var(--text,#0f172a)}',
      '.moment-images{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin-top:12px}',
      '.moment-images img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;display:block}',
      '.moment-foot{display:flex;align-items:center;gap:14px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border,#e2e8f0);font-size:13px;color:var(--text-light,#64748b)}',
      '.moment-like,.moment-delete{border:1px solid var(--border,#e2e8f0);background:transparent;color:inherit;border-radius:999px;padding:5px 12px;cursor:pointer;font-size:13px}',
      '.moment-like.liked{color:#e11d48;border-color:#fecdd3}',
      '.moment-delete{color:#dc2626;margin-left:auto}'
    ].join('\n');
    document.head.appendChild(style);
  }

  async function loadMe() {
    if (!token) return null;
    try { return await request('/api/v1/auth/me'); } catch (e) { token = null; return null; }
  }

  function openComposer() {
    injectStyles();
    if (document.getElementById('lill-moment-modal')) return;
    var scope = (window.__LILL_SSR__ && window.__LILL_SSR__.scope) || {};
    var momentCats = Array.isArray(scope.momentCategories) ? scope.momentCategories : [];
    var momentCatsCustom = !!scope.momentCategoriesCustom;
    var catSelectHtml = '';
    if (momentCatsCustom) {
      catSelectHtml = '<select id="lill-moment-cat" aria-label="说说分类"><option value="">未分类</option>' +
        momentCats.map(function (c) {
          var slug = String((c && c.slug) || '');
          var name = String((c && c.name) || slug);
          return '<option value="' + slug.replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }) + '">' + name.replace(/[&<>"']/g, function (ch) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]; }) + '</option>';
        }).join('') + '</select>';
    }
    var modal = document.createElement('div');
    modal.id = 'lill-moment-modal';
    modal.className = 'lill-moment-modal';
    modal.innerHTML = '<div class="lill-moment-modal-panel" role="dialog" aria-modal="true" aria-labelledby="lill-moment-title">' +
      '<h3 id="lill-moment-title">发布说说</h3>' +
      '<textarea id="lill-moment-content" maxlength="2000" placeholder="这一刻的想法…"></textarea>' +
      '<div class="lill-moment-fields">' +
        catSelectHtml +
        '<input id="lill-moment-location" type="text" maxlength="80" placeholder="位置（可选）">' +
        '<input id="lill-moment-mood" type="text" maxlength="40" placeholder="心情（可选）">' +
      '</div>' +
      '<input id="lill-moment-image" type="file" accept="image/*">' +
      '<div id="lill-moment-msg" class="lill-moment-msg"></div>' +
      '<div class="lill-moment-actions"><button type="button" id="lill-moment-cancel">取消</button><button type="button" class="primary" id="lill-moment-submit">发布</button></div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', function (event) { if (event.target === modal) close(); });
    document.getElementById('lill-moment-cancel').addEventListener('click', close);
    document.getElementById('lill-moment-submit').addEventListener('click', submit);
    document.getElementById('lill-moment-content').focus();

    function close() { modal.remove(); }

    function fileToBase64(file) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(String(reader.result || '')); };
        reader.onerror = function () { reject(new Error('读取图片失败')); };
        reader.readAsDataURL(file);
      });
    }

    async function submit() {
      var msg = document.getElementById('lill-moment-msg');
      var content = document.getElementById('lill-moment-content').value.trim();
      if (!content) { msg.textContent = '请填写内容'; return; }
      var btn = document.getElementById('lill-moment-submit');
      btn.disabled = true;
      msg.textContent = '';
      try {
        var images = [];
        var fileInput = document.getElementById('lill-moment-image');
        if (fileInput.files && fileInput.files[0]) {
          var file = fileInput.files[0];
          var data = await fileToBase64(file);
          var media = await request('/api/v1/admin/media/upload', {
            method: 'POST',
            body: JSON.stringify({ name: file.name, mime: file.type || 'application/octet-stream', data: data })
          });
          if (media && media.url) images.push(media.url);
        }
        var catEl = document.getElementById('lill-moment-cat');
        await request('/api/v1/moments', {
          method: 'POST',
          body: JSON.stringify({
            content: content,
            images: images,
            cat: catEl ? catEl.value : '',
            location: document.getElementById('lill-moment-location').value.trim(),
            mood: document.getElementById('lill-moment-mood').value.trim()
          })
        });
        close();
        if (/^\/moments\/?$/.test(location.pathname)) location.reload();
        else location.href = '/moments/';
      } catch (error) {
        msg.textContent = error.message || '发布失败';
      } finally {
        btn.disabled = false;
      }
    }
  }

  function setupPublishButton() {
    if (!me || !['admin', 'editor', 'author'].includes(me.role)) return;
    injectStyles();
    if (document.getElementById('lill-moment-fab')) return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'lill-moment-fab';
    btn.className = 'lill-moment-fab';
    btn.textContent = '+ 发布说说';
    btn.addEventListener('click', openComposer);
    document.body.appendChild(btn);
  }

  function syncDeleteButtons() {
    if (!me) return;
    var canModerate = ['admin', 'editor'].includes(me.role);
    Array.prototype.forEach.call(document.querySelectorAll('[data-moment-delete]'), function (btn) {
      var card = btn.closest('[data-author-id]');
      var isOwner = card && card.getAttribute('data-author-id') === me.id;
      btn.hidden = !(canModerate || isOwner);
    });
  }

  function isNewMomentsPage() {
    return !!document.querySelector('[data-bh-moments-page]');
  }

  function isMomentsRoute() {
    return /^\/moments\/?$/.test(location.pathname);
  }

  function syncPage() {
    if (isNewMomentsPage() || !isMomentsRoute()) return;
    if (!me) {
      var login = document.getElementById('lill-moment-login');
      if (login) login.href = '/admin/login/?next=' + encodeURIComponent(location.pathname + location.search);
      return;
    }
    if (['admin', 'editor', 'author'].includes(me.role)) {
      setupPublishButton();
      syncDeleteButtons();
    }
  }
  window.lillMomentsSync = syncPage;

  document.addEventListener('click', async function (event) {
    var likeBtn = event.target.closest('[data-moment-like]');
    if (likeBtn) {
      var id = likeBtn.getAttribute('data-moment-like');
      if (!id || likeBtn.dataset.busy) return;
      likeBtn.dataset.busy = '1';
      var liked = likeBtn.classList.toggle('liked');
      try {
        var result = await request('/api/v1/moments/' + encodeURIComponent(id) + '/like', {
          method: 'POST', body: JSON.stringify({ action: liked ? 'like' : 'unlike' })
        });
        var span = likeBtn.querySelector('span');
        if (span) span.textContent = result.likes;
      } catch (e) {
        likeBtn.classList.toggle('liked');
      } finally {
        delete likeBtn.dataset.busy;
      }
      return;
    }
    var delBtn = event.target.closest('[data-moment-delete]');
    if (delBtn) {
      var mid = delBtn.getAttribute('data-moment-delete');
      if (!mid || !window.confirm('确定删除这条说说吗？')) return;
      try {
        await request('/api/v1/moments/' + encodeURIComponent(mid), { method: 'DELETE' });
        var card = delBtn.closest('.moment-card');
        if (card) card.remove();
      } catch (e) {
        window.alert(e.message || '删除失败');
      }
    }
  });

  (async function init() {
    if (isNewMomentsPage() || !isMomentsRoute()) return;
    me = await loadMe();
    if (!me) {
      injectStyles();
      if (!document.getElementById('lill-moment-login')) {
        var login = document.createElement('a');
        login.id = 'lill-moment-login';
        login.className = 'lill-moment-fab';
        login.href = '/admin/login/?next=' + encodeURIComponent(location.pathname + location.search);
        login.textContent = '登录后发布说说';
        document.body.appendChild(login);
      }
      return;
    }
    syncPage();
  })();
})();
