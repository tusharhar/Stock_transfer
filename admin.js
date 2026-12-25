(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let INPUT = null, RESULT = null, PINS = null;

  const today = new Date(); $('#dateLabel').value = String(today.getDate()).padStart(2, '0') + '-' + MON[today.getMonth()] + '-' + today.getFullYear();

  function wireDrop(drop, input, handler) {
    drop.onclick = () => input.click();
    input.onchange = () => input.files[0] && handler(input.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && handler(e.dataTransfer.files[0]); };
  }
  const msg = (el, cls, html) => { $(el).innerHTML = `<div class="${cls}">${html}</div>`; };

  // ---------- step 1
  wireDrop($('#dropReport'), $('#fileReport'), async (file) => {
    msg('#repMsg', 'warn', 'Reading ' + esc(file.name) + ' … (large files take a few seconds)');
    try {
      const buf = await file.arrayBuffer();
      await new Promise((r) => setTimeout(r, 30));
      const wb = XLSX.read(buf, { type: 'array', sheets: STM.SHEETS_NEEDED });
      INPUT = STM.readInput(XLSX, wb, STM_DEFAULTS);
      RESULT = STM.compute(INPUT);
      const m = file.name.match(/(\d{1,2})[ _-]?([A-Za-z]{3})/);
      if (m) { const mi = MON.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()); if (mi >= 0) $('#dateLabel').value = String(m[1]).padStart(2, '0') + '-' + MON[mi] + '-' + today.getFullYear(); }
      const un = RESULT.unmapped.length ? `<div class="warn">Dealer codes not in the dealer list (ignored): <b>${esc(RESULT.unmapped.join(', '))}</b>. Add them to the "Dealer Master" sheet of the Matrix Tool and upload that file instead.</div>` : '';
      msg('#repMsg', 'ok', `✔ ${esc(file.name)} — ${INPUT.stock.length} stock rows, ${INPUT.book.length} pending bookings (dealer list: ${esc(INPUT.masterSource)}).<br>
        <b>${RESULT.transfers.length}</b> cars can be transferred · ${RESULT.noSource.length} bookings with no source · ${RESULT.idle.length} free cars with no taker.`);
      if (un) $('#repMsg').insertAdjacentHTML('beforeend', un);
      ready();
    } catch (e) { INPUT = RESULT = null; msg('#repMsg', 'err', esc(e.message || e)); ready(); }
  });

  // ---------- step 2
  function loginList() {
    const master = INPUT ? INPUT.master : STM_DEFAULTS.master, parents = INPUT ? INPUT.parents : STM_DEFAULTS.parents;
    const list = [['RM', 'RM', 'RM Desk – whole region']];
    parents.forEach(([p]) => list.push([p, 'PARENT', p]));
    master.forEach(([c, loc, , par]) => list.push([c, 'OUTLET', loc + ' (' + par + ')']));
    return list;
  }
  function savePins(rows, name) {
    const ws = XLSX.utils.aoa_to_sheet([['Login ID', 'Type', 'Name', 'PIN'], ...rows]);
    ws['!cols'] = [{ wch: 12 }, { wch: 9 }, { wch: 40 }, { wch: 12 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'PINs');
    XLSX.writeFile(wb, name);
  }
  $('#newPins').onclick = () => {
    if (PINS && !confirm('A PIN list is already loaded. Creating a new one changes EVERY dealer\'s PIN. Continue?')) return;
    const rows = loginList().map(([id, t, n]) => [id, t, n, STM.newPin()]);
    PINS = {}; rows.forEach((r) => (PINS[STM.normId(r[0])] = r[3]));
    savePins(rows, 'PIN list - Stock Transfer Portal - KEEP PRIVATE.xlsx');
    msg('#pinMsg', 'ok', `✔ New PIN list created for ${rows.length} logins and downloaded. Keep this file private and share each PIN only with that dealer.`);
    ready();
  };
  wireDrop($('#dropPins'), $('#filePins'), async (file) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
      const h = rows[0].map((x) => String(x).trim().toUpperCase());
      const ci = h.indexOf('LOGIN ID'), pi = h.indexOf('PIN');
      if (ci < 0 || pi < 0) throw new Error('The PIN list needs columns "Login ID" and "PIN".');
      PINS = {}; let weak = 0;
      rows.slice(1).forEach((r) => { const id = String(r[ci]).trim(), pin = String(r[pi]).trim().toUpperCase(); if (id && pin) { PINS[STM.normId(id)] = pin; if (pin.length < 8) weak++; } });
      msg('#pinMsg', 'ok', `✔ ${Object.keys(PINS).length} PINs loaded from ${esc(file.name)}.` + (weak ? ` <b>${weak}</b> PIN(s) are shorter than 8 characters – short PINs can be guessed; use 8+.` : ''));
      ready();
    } catch (e) { PINS = null; msg('#pinMsg', 'err', esc(e.message || e)); ready(); }
  });

  // ---------- step 3
  function ready() { $('#buildBtn').disabled = !(RESULT && PINS); }
  $('#buildBtn').onclick = async () => {
    const btn = $('#buildBtn'); btn.disabled = true; btn.textContent = 'Encrypting…';
    const prog = $('#prog'); prog.classList.remove('hidden'); const bar = prog.firstElementChild; bar.style.width = '0';
    try {
      const date = $('#dateLabel').value.trim() || 'today';
      const payloads = STM.payloads(RESULT, date);
      const { data, missing } = await STM.buildData(payloads, PINS, date, (n, t) => (bar.style.width = Math.round((n / t) * 100) + '%'));
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'data.json'; document.body.appendChild(a); a.click(); a.remove();
      let html = `✔ <b>data.json</b> downloaded (${Object.keys(data.entries).length} logins, ${(blob.size / 1024).toFixed(0)} KB, data date ${esc(date)}). Now do step 4.`;
      msg('#buildMsg', 'ok', html);
      if (missing.length) {
        $('#buildMsg').insertAdjacentHTML('beforeend', `<div class="warn">No PIN for: <b>${esc(missing.join(', '))}</b> – they cannot log in. <button class="btn sm" id="addMissing">Add PINs for these &amp; download updated PIN list</button></div>`);
        $('#addMissing').onclick = () => {
          const all = loginList(); const rows = all.map(([id, t, n]) => [id, t, n, PINS[STM.normId(id)] || (PINS[STM.normId(id)] = STM.newPin())]);
          savePins(rows, 'PIN list - Stock Transfer Portal - KEEP PRIVATE.xlsx');
          toast('Updated PIN list downloaded – click Build again');
        };
      }
    } catch (e) { msg('#buildMsg', 'err', esc(e.message || e)); }
    finally { btn.disabled = false; btn.textContent = 'Build data.json'; }
  };
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2600); }
})();
