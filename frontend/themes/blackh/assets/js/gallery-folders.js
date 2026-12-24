/* blackH · 相册选择页互动文件夹引擎 v2.2.0
   - 仅展示相册文件夹，鼠标悬停（或键盘聚焦）打开文件夹并扇开夹内照片
   - 点击文件夹直接进入单相册影展页；点击扇开照片直达该张 */
(function () {
  'use strict';

  function mount() {
    var root = document.querySelector('[data-bh-folders]');
    if (!root) return function () {};

    var ac = new AbortController();
    var grid = root.querySelector('.bh-folders-grid');
    var cards = Array.prototype.slice.call(root.querySelectorAll('[data-bh-folder]'));
    var openCard = null;
    var closeTimer = 0;
    var cleaned = false;

    function cancelClose() {
      if (closeTimer) {
        window.clearTimeout(closeTimer);
        closeTimer = 0;
      }
    }

    function sheetLinks(card) {
      return Array.prototype.slice.call(card.querySelectorAll('[data-folder-sheet]'));
    }

    function syncCard(card, open) {
      card.classList.toggle('is-open', open);
      card.setAttribute('data-open', open ? 'true' : 'false');
      var sheets = card.querySelector('.bh-folder__sheets');
      if (sheets) sheets.setAttribute('aria-hidden', open ? 'false' : 'true');
      sheetLinks(card).forEach(function (a) {
        a.tabIndex = open ? 0 : -1;
      });
    }

    function closeCard(card) {
      if (!card) return;
      syncCard(card, false);
      if (openCard === card) openCard = null;
      if (!openCard && grid) grid.classList.remove('has-open');
      if (!openCard && window.__BH_FOLDERS) window.__BH_FOLDERS.openIndex = -1;
    }

    function openFolder(card) {
      if (!card) return;
      cancelClose();
      if (openCard && openCard !== card) {
        syncCard(openCard, false);
      }
      openCard = card;
      syncCard(card, true);
      var idx = cards.indexOf(card);
      if (grid) grid.classList.add('has-open');
      if (window.__BH_FOLDERS) window.__BH_FOLDERS.openIndex = idx;
    }

    function scheduleClose(card) {
      cancelClose();
      closeTimer = window.setTimeout(function () {
        closeTimer = 0;
        if (openCard === card) closeCard(card);
      }, 95);
    }

    function closeAll() {
      cancelClose();
      if (!openCard) return;
      closeCard(openCard);
    }

    cards.forEach(function (card) {
      syncCard(card, false);

      card.addEventListener('pointerenter', function (e) {
        if (e.pointerType === 'touch') return;
        openFolder(card);
      }, { signal: ac.signal });

      card.addEventListener('pointerleave', function (e) {
        if (e.pointerType === 'touch') return;
        scheduleClose(card);
      }, { signal: ac.signal });

      card.addEventListener('focusin', function () {
        openFolder(card);
      }, { signal: ac.signal });

      card.addEventListener('focusout', function (e) {
        if (e.relatedTarget && card.contains(e.relatedTarget)) return;
        scheduleClose(card);
      }, { signal: ac.signal });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openCard) closeAll();
    }, { signal: ac.signal });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) closeAll();
    }, { signal: ac.signal });

    window.__BH_FOLDERS = {
      version: '2.2.0',
      openIndex: -1,
      count: function () { return cards.length; },
      open: function (i) { openFolder(cards[i]); },
      close: function () { closeAll(); },
      isOpen: function (i) { return !!(cards[i] && cards[i].classList.contains('is-open')); }
    };

    return function cleanup() {
      if (cleaned) return;
      cleaned = true;
      cancelClose();
      try { ac.abort(); } catch (_) {}
      if (window.__BH_FOLDERS) window.__BH_FOLDERS = null;
    };
  }

  window.BHGalleryFolders = { mount: mount };
})();
