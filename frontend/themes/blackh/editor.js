/* blackH 主题后台编辑器扩展：相册图集助手 */
function extractImageUrls(content) {
  const urls = [];
  const push = url => {
    const cleaned = String(url || '').trim();
    if (cleaned && !urls.includes(cleaned)) urls.push(cleaned);
  };
  const markdown = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/gi;
  const html = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = markdown.exec(content))) push(match[1]);
  while ((match = html.exec(content))) push(match[1]);
  return urls;
}

export function activate({ editor, slots }) {
  let boxEl = null;
  const handle = slots.main.mount((container) => {
    container.innerHTML = `
      <div class="bh-editor-gallery" hidden>
        <div class="bh-editor-gallery__head">
          <strong>相册图集助手</strong>
          <span class="hint">从正文中提取 Markdown / HTML 图片，生成「相册图集（JSON）」；也可以直接在侧栏中编辑。</span>
        </div>
        <div class="bh-editor-gallery__actions">
          <button type="button" class="btn btn-sm btn-outline" data-act="extract">从正文提取图片</button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="clear">清空图集</button>
        </div>
      </div>`;
    boxEl = container.querySelector('.bh-editor-gallery');
    container.addEventListener('click', event => {
      const button = event.target.closest('button[data-act]');
      if (!button) return;
      if (button.dataset.act === 'extract') {
        const urls = extractImageUrls(editor.getContent());
        if (!urls.length) {
          editor.toast('正文中没有找到图片', 'error');
          return;
        }
        editor.setField('xGalleryPhotos', JSON.stringify(urls.map(url => ({ url }))));
        editor.toast('已生成 ' + urls.length + ' 张图片的图集 JSON');
      } else if (button.dataset.act === 'clear') {
        editor.setField('xGalleryPhotos', '');
        editor.toast('已清空相册图集');
      }
    });
  });

  const sync = () => {
    if (!boxEl) return;
    const fields = editor.getFields();
    boxEl.hidden = String(fields.contentType || '') !== 'gallery';
  };
  const offField = editor.on('field:change', sync);
  sync();

  return () => {
    try { offField(); } catch {}
    try { handle?.unmount?.(); } catch {}
  };
}
