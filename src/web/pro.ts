// /pro — Pro overview + license activation (http-only cookie via /api/verify-license).
import { SITE, UI } from '../content.mjs';
import { createPro } from '../../../_shared/redesign-v2/client-v2.js';

const lang: 'en' | 'ko' = document.documentElement.lang === 'ko' ? 'ko' : 'en';
const ui: any = (UI as any)[lang];
const p = ui.pro;

function boot(): void {
  const pro = createPro({ ui, site: SITE as any });
  const badge = document.getElementById('proBadge');
  const panel = document.getElementById('proPanel');
  const msg = document.getElementById('proMsg') as HTMLElement | null;
  const btn = document.getElementById('proGo') as HTMLButtonElement | null;
  const input = document.getElementById('proKey') as HTMLInputElement | null;
  if (!panel || !msg || !btn || !input) return;

  function paintActive(): void {
    if (badge) badge.dataset.on = '1';
    panel.innerHTML = `
      <h2 id="proPanelTitle">${p.activeHead}</h2>
      <p id="proPanelLead">${p.activeBody}</p>
      <p class="key-msg is-ok" id="proActiveEmail"></p>
      <button type="button" class="btn btn-secondary" id="proOff">${p.deactivate}</button>`;
    const email = document.getElementById('proActiveEmail');
    if (email) email.textContent = pro.state.email || '';
    const off = document.getElementById('proOff');
    if (off) {
      off.addEventListener('click', async () => {
        (off as HTMLButtonElement).disabled = true;
        await pro.deactivate();
        location.reload();
      });
    }
  }

  async function go(): Promise<void> {
    msg!.textContent = ui.studio.proChecking;
    msg!.className = 'key-msg is-info';
    btn!.disabled = true;
    const res = await pro.activate(input!.value);
    btn!.disabled = false;
    if (res.ok) {
      paintActive();
      return;
    }
    const map: Record<string, string> = { empty: ui.studio.proEmpty, offline: ui.studio.proOffline };
    msg!.textContent = res.message || map[res.error] || ui.studio.proBad;
    msg!.className = 'key-msg is-bad';
    input!.focus();
  }

  btn.addEventListener('click', () => void go());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') void go();
  });

  (window as any).__motionxrayPro = { pro, go };
  pro.refresh().then(() => {
    if (pro.state.active) paintActive();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
