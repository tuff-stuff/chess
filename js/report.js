// "Report a bug or share an idea" dialog. Saves the report (with an optional screenshot) to the
// database for the admin page, then emails it through Web3Forms if an access key is set.
import { toast } from './ui.js';
import { WEB3FORMS_KEY } from './report-config.js';

const MAX_SHOT = 450000; // characters of data URL; the database rules allow up to 500k

export function openReport({ online }) {
  const page = location.hash || '#/';
  const dlg = document.getElementById('dialog');
  let type = 'bug', shot = null;
  const canCapture = !!navigator.mediaDevices?.getDisplayMedia;
  dlg.innerHTML = `
    <form method="dialog" class="dlg rp-dlg" novalidate>
      <h2>Send feedback</h2>
      <p class="muted">Found something broken, or have an idea? The site admins read every one.</p>
      <div class="seg rp-type" role="radiogroup">
        <button type="button" data-type="bug" class="on">🐞 Report a bug</button>
        <button type="button" data-type="idea">💡 Share an idea</button>
      </div>
      <label class="field-label" for="rp-text">What happened?</label>
      <textarea id="rp-text" maxlength="2000" rows="4" placeholder="What did you do, what did you expect, and what happened instead?"></textarea>
      <span class="rp-count muted small">0/2000</span>
      <label class="field-label">Screenshot <span class="opt">optional</span></label>
      <div class="rp-shot">
        <div class="rp-shot-btns">
          ${canCapture ? '<button type="button" class="btn" data-capture>📸 Screenshot this page</button>' : ''}
          <label class="btn">Upload image<input type="file" accept="image/*" hidden></label>
        </div>
        <p class="muted small">You can also paste an image here (Ctrl+V).</p>
        <div class="rp-preview" hidden><img alt="Screenshot preview"><button type="button" class="btn btn-sm btn-ghost" data-clear>Remove</button></div>
      </div>
      <p class="form-error" role="alert"></p>
      <div class="dlg-actions"><button class="btn" value="cancel">Cancel</button><button class="btn btn-primary" data-send>Send</button></div>
    </form>`;
  const $ = s => dlg.querySelector(s);
  const text = $('#rp-text'), err = $('.form-error');

  const paintType = () => {
    dlg.querySelectorAll('[data-type]').forEach(b => b.classList.toggle('on', b.dataset.type === type));
    $('label[for=rp-text]').textContent = type === 'bug' ? 'What happened?' : 'What’s your idea?';
    text.placeholder = type === 'bug' ? 'What did you do, what did you expect, and what happened instead?' : 'Describe your idea. What would it do, and why would it be fun or useful?';
  };
  const setShot = url => {
    shot = url;
    $('.rp-preview').hidden = !url;
    if (url) $('.rp-preview img').src = url;
  };
  const useFile = async file => {
    if (!file?.type.startsWith('image/')) { err.textContent = 'That file isn’t an image.'; return; }
    try { setShot(await shrink(await createImageBitmap(file))); err.textContent = ''; } catch { err.textContent = 'Couldn’t read that image. Try a PNG or JPG.'; }
  };

  dlg.querySelector('.rp-type').onclick = e => { const b = e.target.closest('[data-type]'); if (b) { type = b.dataset.type; paintType(); } };
  text.oninput = () => { $('.rp-count').textContent = `${text.value.length}/2000`; };
  $('input[type=file]').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) useFile(f); };
  $('[data-clear]').onclick = () => setShot(null);
  dlg.onpaste = e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); useFile(f); } };
  $('[data-capture]')?.addEventListener('click', async () => {
    // The browser asks which tab/screen to share; we grab one frame and stop straight away.
    dlg.close();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
      const video = document.createElement('video');
      video.srcObject = stream; video.muted = true;
      await video.play();
      await new Promise(r => setTimeout(r, 250));
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      stream.getTracks().forEach(t => t.stop());
      setShot(await shrink(c));
      err.textContent = '';
    } catch (e) {
      if (e?.name !== 'NotAllowedError') err.textContent = 'Couldn’t take a screenshot. Try uploading one instead.';
    }
    dlg.showModal();
  });

  $('[data-send]').onclick = async e => {
    e.preventDefault();
    const body = text.value.trim();
    if (body.length < 5) { err.textContent = 'Tell us a little more (at least a few words).'; text.focus(); return; }
    const btn = e.target;
    btn.disabled = true; btn.classList.add('loading'); err.textContent = '';
    try {
      const id = await online.sendReport({ type, text: body, page, shot });
      emailReport({ id, type, text: body, page, name: online.me.name, hasShot: !!shot }).catch(ex => console.warn('Email not sent', ex));
      dlg.close();
      toast(type === 'bug' ? 'Thanks! Your bug report was sent.' : 'Thanks! Your idea was sent.');
    } catch (ex) {
      console.error(ex);
      err.textContent = /permission/i.test(String(ex?.code || ex?.message)) ? 'The database refused the report. The site owner needs to publish the latest database rules.' : 'Couldn’t send it. Check your connection and try again.';
      btn.disabled = false; btn.classList.remove('loading');
    }
  };
  paintType();
  dlg.showModal();
  text.focus();
}

// Scales an image down and re-encodes it until it fits in the database.
async function shrink(src) {
  const w0 = src.width, h0 = src.height;
  for (const maxW of [1400, 1100, 800, 600]) {
    const k = Math.min(1, maxW / w0);
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    for (const q of [0.8, 0.65, 0.5]) {
      let url = c.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', q);
      if (url.length < MAX_SHOT) return url;
    }
  }
  throw new Error('image too big');
}

// Web3Forms emails the report to the address on the access key's account.
// Screenshots stay in the database (free plans can't attach files); the email links to them.
async function emailReport({ id, type, text, page, name, hasShot }) {
  if (!WEB3FORMS_KEY) return;
  const site = location.href.split('#')[0];
  const res = await fetch('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      access_key: WEB3FORMS_KEY,
      subject: `TGS Chess ${type === 'bug' ? 'bug report' : 'idea'} from ${name}`,
      from_name: 'TGS Chess',
      Type: type === 'bug' ? 'Bug' : 'Idea',
      Player: name,
      Page: page,
      Message: text,
      Screenshot: hasShot ? 'Yes, see the admin page' : 'No',
      'Open in admin': `${site}#/admin?report=${id}`,
    }),
  });
  if (!res.ok) throw new Error(`Web3Forms ${res.status}`);
}

