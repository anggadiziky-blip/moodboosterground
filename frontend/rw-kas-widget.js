// Finance panel. Uses the application's existing apiFetch helper.
(() => {
  function start() {
    if (document.getElementById('rw-kas-panel')) return;
    const target = document.querySelector('.content');
    if (!target || typeof apiFetch !== 'function') return;
    const panel = document.createElement('section');
    panel.id = 'rw-kas-panel';
    panel.style.cssText = 'margin:0 0 24px;padding:20px;border:1px solid #b7b0a5;border-radius:14px;background:var(--card-bg,#fff);color:var(--text,#28231f)';
    target.prepend(panel);
    const el = (tag, text) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; };
    const rupiah = n => 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
    const date = s => s ? s.split('-').reverse().join('/') : '—';
    const title = el('h2','Kas Kecil Berjalan');
    const summary = el('div','Memuat laporan kas kecil…');
    const status = el('p','');
    const refresh = el('button','Ambil ulang dari sheet');
    const select = el('select');
    select.setAttribute('aria-label','Pilih laporan kas kecil');
    const details = el('div');
    const setup = el('details');
    setup.append(el('summary','Catat laporan awal kas kecil'));
    const form = el('form');
    const field = (label, type) => {
      const wrap = el('label', label + ' '), input = el('input');
      input.type = type; input.required = true;
      if (type === 'number') input.step = '0.01';
      wrap.append(input); form.append(wrap, el('br')); return input;
    };
    const initialDate = field('Tanggal laporan/topup yang sudah terjadi','date');
    const opening = field('Sisa awal (Rp)','number');
    const topup = field('Topup yang sudah tercatat (Rp)','number');
    topup.min = '0';
    const save = el('button','Simpan laporan awal'); save.type = 'submit'; form.append(save); setup.append(form);
    setup.hidden = true;
    refresh.type = 'button';
    refresh.className = 'btn btn-primary';
    select.style.cssText = 'margin:10px 0;max-width:100%;padding:6px';
    status.setAttribute('role','status');
    panel.append(title,summary,select,details,refresh,status,setup);
    const detail = async id => {
      details.replaceChildren();
      if (!id) return;
      const report = await apiFetch('/rw-kas/' + encodeURIComponent(id));
      const rows = report.rows || [];
      const list = el('ul');
      for (const r of rows) list.append(el('li', `${r.invoice_no || 'Nota'} · ${r.keterangan || ''} · ${rupiah(r.amount)}`));
      details.append(rows.length ? list : el('p','Belum ada nota kas terhitung.'));
    };
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const [running, list, sync] = await Promise.all([
          apiFetch('/rw-kas/running'),apiFetch('/rw-kas'),apiFetch('/rw-kas/sync-status')]);
        summary.textContent = running ? `Saldo ${rupiah(running.total)} · ${running.nota_count} nota · Terpakai ${rupiah(running.terpakai)} · Periode ${date(running.nota_from)}–${date(running.nota_to)} · Sisa awal ${rupiah(running.sisa)} · Topup ${rupiah(running.topup)}` : 'Belum ada laporan kas kecil.';
        setup.hidden = Boolean(running);
        const selected = select.value;
        select.replaceChildren();
        for (const r of list.rows || []) { const option = el('option',`${r.tab || date(r.start_date)} · ${rupiah(r.total)}`); option.value = String(r.id); select.append(option); }
        if ([...select.options].some(o => o.value === selected)) select.value = selected;
        await detail(select.value);
        status.textContent = sync.last_error ? 'Sinkron gagal. Data terakhir tetap ditampilkan.' : sync.last_success ? 'Sinkron terakhir: ' + sync.last_success + ' UTC' : 'Sinkronisasi sheet belum tersedia.';
      } catch (e) { status.textContent = 'Gagal memuat kas kecil: ' + e.message; }
      finally { busy = false; }
    };
    select.addEventListener('change', () => detail(select.value).catch(e => { status.textContent = e.message; }));
    form.addEventListener('submit', async e => {
      e.preventDefault(); save.disabled = true;
      try {
        await apiFetch('/rw-kas',{method:'POST',body:JSON.stringify({start_date:initialDate.value,opening:Number(opening.value),topup:Number(topup.value)})});
        await load();
      } catch (err) { status.textContent = 'Gagal mencatat laporan: ' + err.message; }
      finally { save.disabled = false; }
    });
    refresh.addEventListener('click', async () => {
      refresh.disabled = true; status.textContent = 'Mengambil data sheet…';
      try { await apiFetch('/rw-kas/sync',{method:'POST'}); await load(); }
      catch (e) { status.textContent = 'Sinkron gagal: ' + e.message; }
      finally { refresh.disabled = false; }
    });
    load();
    setInterval(() => { if (!document.hidden) load(); }, 60000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once:true}); else start();
})();
