// Focus X-Ray landing page interactions: copy the CLI command.
import { UI } from '../content.mjs';

const lang: 'en' | 'ko' = document.documentElement.lang === 'ko' ? 'ko' : 'en';
const t: any = (UI as any)[lang].landing;

function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

function boot(): void {
  const btn = document.getElementById('copyCliBtn') as HTMLButtonElement | null;
  const cmd = document.getElementById('cliCmd');
  const status = document.getElementById('copyStatus');
  if (!btn || !cmd) return;
  const text = (cmd.textContent || '').trim();
  btn.addEventListener('click', async () => {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = fallbackCopy(text);
    const original = btn.dataset.label || btn.textContent || '';
    btn.dataset.label = original;
    btn.textContent = ok ? t.copied : original;
    btn.dataset.copied = ok ? '1' : '0';
    if (status) status.textContent = ok ? t.copied : '';
    window.setTimeout(() => {
      btn.textContent = original;
      if (status) status.textContent = '';
    }, 2200);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
