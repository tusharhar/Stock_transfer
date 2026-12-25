(function () {
  'use strict';
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const title = (s) => String(s || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bRns\b/, 'RNS').replace(/\bKpf\b/, 'KPF');
  const fmtDate = (iso) => { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d + '-' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m - 1] + '-' + y.slice(2); };
  const inr = (n) => (n ? Number(n).toLocaleString('en-IN') : '0');
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  let DATA = null, ME = null, VIEW = null, TAB = 'in', MXMODE = 'IN', MXFILTER = null;

  // ---------- load data file
  fetch('data.json?t=' + Date.now(), { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then((d) => { DATA = d; $('#dataNote').textContent = 'Data as on ' + d.date; })
    .catch(() => { $('#dataNote').textContent = 'Data file not found – ask the RM office to publish today\'s data.'; });

  const last = store.get('stm_last_id'); if (last) { $('#loginId').value = last; }
  $('#eye').onclick = () => { const p = $('#pin'); const show = p.type === 'password'; p.type = show ? 'text' : 'password'; $('#eye').textContent = show ? 'Hide' : 'Show'; };

  let fails = 0;
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const err = $('#loginErr'); err.classList.add('hidden');
    if (!DATA) { err.textContent = 'Data not loaded yet. Check your connection and try again.'; err.classList.remove('hidden'); return; }
    const id = $('#loginId').value, pin = $('#pin').value.trim().toUpperCase();
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const entry = DATA.entries[await STM.idHash(id)];
      if (!entry) throw new Error('nf');
      ME = await STM.decrypt(entry, pin);
      store.set('stm_last_id', STM.normId(id)); fails = 0; $('#pin').value = '';
      startApp();
    } catch (x) {
      fails++;
      err.textContent = 'Dealer code or PIN is not correct.' + (fails >= 3 ? ' Contact the RM office if you have forgotten your PIN.' : '');
      err.classList.remove('hidden');
      await new Promise((r) => setTimeout(r, Math.min(4000, fails * 700)));
    } finally { btn.disabled = false; btn.textContent = 'Log in'; }
  };

  // ---------- idle logout
  let idleT; const IDLE = 20 * 60 * 1000;
  const bump = () => { clearTimeout(idleT); if (ME) idleT = setTimeout(() => logout('Logged out after 20 minutes of no activity.'), IDLE); };
  ['click', 'keydown', 'scroll', 'touchstart'].forEach((ev) => document.addEventListener(ev, bump, { passive: true }));
  function logout(msg) {
    ME = null; VIEW = null; $('#panel').innerHTML = '';
    $('#appView').classList.add('hidden'); $('#loginView').classList.remove('hidden');
    if (msg) { $('#loginErr').textContent = msg; $('#loginErr').classList.remove('hidden'); }
  }
  $('#logoutBtn').onclick = () => logout();

  // ---------- views
  function startApp() {
    $('#loginView').classList.add('hidden'); $('#appView').classList.remove('hidden');
    $('#whoDate').textContent = 'Data: ' + ME.date;
    const va = $('#viewAs');
    if (ME.type === 'RM') {
      $('#tabMatrix').classList.remove('hidden');
      va.classList.remove('hidden');
      va.innerHTML = '<option value="">Whole region</option>' + ME.parents.map(([p]) => `<option value="${esc(p)}">View as ${esc(title(p))}</option>`).join('');
      va.onchange = () => { setView(va.value); };
      TAB = 'matrix';
    } else { $('#tabMatrix').classList.add('hidden'); va.classList.add('hidden'); TAB = 'in'; }
    setView('');
    bump();
  }
  // VIEW = { label, kind: 'REGION'|'PARENT'|'OUTLET', key, tr, ns, idle }
  function setView(parent) {
    if (ME.type === 'RM' && !parent) {
      VIEW = { kind: 'REGION', key: null, label: 'Whole region', tr: ME.transfers, ns: ME.noSource, idle: ME.idle };
    } else if (ME.type === 'RM') {
      VIEW = { kind: 'PARENT', key: parent, label: title(parent), tr: ME.transfers.filter((t) => t.fromParent === parent || t.toParent === parent), ns: ME.noSource.filter((t) => t.parent === parent), idle: ME.idle.filter((t) => t.parent === parent) };
    } else {
      VIEW = { kind: ME.type, key: ME.id, label: ME.type === 'OUTLET' ? ME.name + ' (' + ME.id + ')' : title(ME.name), tr: ME.transfers, ns: ME.noSource, idle: ME.idle };
    }
    $('#whoName').textContent = ME.type === 'RM' ? 'RM Desk' + (parent ? ' · ' + title(parent) : '') : VIEW.label;
    $('#whoType').textContent = { RM: 'RM', PARENT: 'Parent group', OUTLET: 'Outlet' }[ME.type];
    const models = [...new Set([...VIEW.tr, ...VIEW.ns, ...VIEW.idle].map(modelOf))].filter(Boolean).sort();
    $('#fModel').innerHTML = '<option value="">All models</option>' + models.map((m) => `<option>${esc(m)}</option>`).join('');
    MXFILTER = null; render();
  }
  const isIn = (t) => VIEW.kind === 'REGION' ? true : VIEW.kind === 'OUTLET' ? t.toCode === VIEW.key : t.toParent === VIEW.key;
  const isOut = (t) => VIEW.kind === 'REGION' ? true : VIEW.kind === 'OUTLET' ? t.fromCode === VIEW.key : t.fromParent === VIEW.key;
  function modelOf(t) { const d = (t.desc || '').trim(); if (!d) return t.model || ''; const w = d.split(' '); return (w[0].length <= 2 && w[1] ? w[0] + ' ' + w[1] : w[0]).toUpperCase(); }

  $$('[data-tab]').forEach((el) => (el.onclick = () => { TAB = el.dataset.tab; MXFILTER = null; render(); }));
  ['#q', '#fModel', '#fPartner'].forEach((s) => $(s).addEventListener('input', () => renderPanel()));

  function render() {
    const tin = VIEW.tr.filter(isIn), tout = VIEW.tr.filter(isOut);
    $('#kIn').textContent = VIEW.kind === 'REGION' ? VIEW.tr.length : tin.length;
    $('#kOut').textContent = VIEW.kind === 'REGION' ? VIEW.tr.length : tout.length;
    $('#hIn').textContent = VIEW.kind === 'REGION' ? 'transfers across the region' : 'for your bookings with no stock';
    $('#hOut').textContent = VIEW.kind === 'REGION' ? 'same cars, seen from the sender' : 'your free stock other dealers need';
    $('#kNs').textContent = VIEW.ns.length; $('#kIdle').textContent = VIEW.idle.length;
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === TAB));
    $$('.kpi').forEach((b) => b.classList.toggle('active', b.dataset.tab === TAB));
    // partner filter options
    let partners = [];
    if (TAB === 'in') partners = tin.map((t) => t.fromLoc); else if (TAB === 'out') partners = tout.map((t) => t.toLoc);
    else if (TAB === 'ns' || TAB === 'idle') partners = (TAB === 'ns' ? VIEW.ns : VIEW.idle).map((t) => t.loc);
    partners = [...new Set(partners)].sort();
    const fp = $('#fPartner'); const keep = fp.value;
    fp.innerHTML = '<option value="">' + (TAB === 'ns' || TAB === 'idle' ? 'All outlets' : 'All partner dealers') + '</option>' + partners.map((p) => `<option ${p === keep ? 'selected' : ''}>${esc(p)}</option>`).join('');
    fp.classList.toggle('hidden', TAB === 'partners' || TAB === 'matrix');
    $('#fModel').classList.toggle('hidden', TAB === 'partners');
    $('#q').classList.toggle('hidden', TAB === 'partners');
    renderPanel();
  }

  function filtered(list, partnerField) {
    const q = $('#q').value.trim().toLowerCase(), m = $('#fModel').value, p = $('#fPartner').value;
    return list.filter((t) => (!m || modelOf(t) === m) && (!p || !partnerField || t[partnerField] === p) &&
      (!q || Object.values(t).join(' ').toLowerCase().includes(q)));
  }

  function renderPanel() {
    const P = $('#panel');
    if (TAB === 'matrix') return renderMatrix(P);
    if (TAB === 'partners') return renderPartners(P);
    if (TAB === 'in' || TAB === 'out') {
      const inDir = TAB === 'in';
      let list = VIEW.tr.filter(inDir ? isIn : isOut);
      list = filtered(list, inDir ? 'fromLoc' : 'toLoc');
      const desc = VIEW.kind === 'REGION'
        ? (inDir ? 'Every transfer in the region, grouped by the RECEIVING outlet.' : 'Every transfer in the region, grouped by the SENDING outlet.')
        : (inDir ? 'Cars you can get from other dealers for your pending bookings that have no stock. Call the sending dealer and quote the chassis no.'
                 : 'Your free (unallotted) cars that another dealer needs for a waiting customer. Same variant and colour.');
      const groupKey = VIEW.kind === 'REGION' ? (inDir ? 'toLoc' : 'fromLoc') : (inDir ? 'fromLoc' : 'toLoc');
      return renderGroups(P, list, groupKey, inDir, desc);
    }
    const isNs = TAB === 'ns';
    const list = filtered(isNs ? VIEW.ns : VIEW.idle, 'loc');
    const desc = isNs ? 'Pending bookings with no stock at your group and no free matching car anywhere in the region – these need fresh allocation from MSIL.'
                      : 'Your free cars beyond your own bookings that no dealer in the region has a booking for right now.';
    if (!list.length) { P.innerHTML = `<p class="panel-desc">${esc(desc)}</p><div class="empty">Nothing to show.</div>`; return; }
    const rows = list.slice().sort(isNs ? (a, b) => b.bdays - a.bdays : (a, b) => b.stockDays - a.stockDays).map((t) => isNs
      ? `<tr><td>${esc(t.loc)}<span class="s">${esc(t.code)}</span></td><td>${esc(t.desc || t.model)}<span class="s mono">${esc(t.key)}</span></td><td>${esc(t.colName)}</td><td class="mono">${esc(t.order)}</td><td>${fmtDate(t.bdate)}</td><td class="${t.bdays > 60 ? 'age-hi' : ''}">${t.bdays} d</td><td>${t.amt > 0 ? '<span class="pill paid">₹' + inr(t.amt) + '</span>' : '<span class="pill unpaid">Not paid</span>'}</td></tr>`
      : `<tr><td>${esc(t.loc)}<span class="s">${esc(t.code)}</span></td><td>${esc(t.desc || t.model)}<span class="s mono">${esc(t.key)}</span></td><td>${esc(t.colName)}</td><td class="mono">${esc(t.chassis)}<span class="s">${esc(t.vin)}</span></td><td class="${t.stockDays > 90 ? 'age-hi' : ''}">${t.stockDays} d</td><td>${t.yard ? '<span class="pill yard">In yard</span>' : '<span class="pill transit">In transit</span>'}</td></tr>`).join('');
    P.innerHTML = `<p class="panel-desc">${esc(desc)}</p><div class="group"><div class="ghead"><span class="gt">${isNs ? 'Bookings waiting' : 'Free stock'}</span><span class="count">${list.length}</span></div><div class="tw"><table><thead><tr>${isNs
      ? '<th>Outlet</th><th>Variant</th><th>Colour</th><th>Booking no.</th><th>Booked</th><th>Age</th><th>Amount</th>'
      : '<th>Outlet</th><th>Variant</th><th>Colour</th><th>Chassis / VIN</th><th>Stock age</th><th>Status</th>'}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }

  function renderGroups(P, list, gk, inDir, desc) {
    if (!list.length) { P.innerHTML = `<p class="panel-desc">${esc(desc)}</p><div class="empty">No transfers ${MXFILTER ? 'for this cell' : 'match'} today.</div>`; return; }
    const groups = {}; list.forEach((t) => (groups[t[gk]] = groups[t[gk]] || []).push(t));
    const order = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length || a.localeCompare(b));
    let html = `<p class="panel-desc">${esc(desc)}</p>`;
    order.forEach((g, gi) => {
      const items = groups[g].slice().sort((a, b) => a.key.localeCompare(b.key) || a.bdate.localeCompare(b.bdate));
      const f = items[0];
      const partnerCode = gk === 'fromLoc' ? f.fromCode : f.toCode;
      const partnerParent = gk === 'fromLoc' ? f.fromParent : f.toParent;
      const lead = VIEW.kind === 'REGION' ? (gk === 'toLoc' ? 'Receiving: ' : 'Sending: ') : (inDir ? 'Get from ' : 'Send to ');
      html += `<div class="group"><div class="ghead"><span class="gt">${esc(lead + g)}</span><span class="gs">${esc(partnerCode)} · ${esc(title(partnerParent))}</span><span class="count">${items.length} car${items.length > 1 ? 's' : ''}</span>
        <span class="acts"><button class="btn wa sm" data-wa="${gi}">WhatsApp</button><button class="btn ghost sm" data-cp="${gi}">Copy</button></span></div>
        <div class="tw"><table><thead><tr>
        <th>Variant</th><th>Colour</th><th>Chassis / VIN</th><th>Stock age</th><th>Status</th>
        <th>${VIEW.kind === 'REGION' ? 'From' : inDir ? 'Your outlet' : 'From your outlet'}</th>
        <th>${VIEW.kind === 'REGION' ? 'To' : inDir ? '' : 'For their booking'}</th><th>Booking no.</th><th>Booked</th><th>Amount</th><th>Match</th></tr></thead><tbody>`;
      for (const t of items) {
        const mine = inDir ? t.toLoc : t.fromLoc;
        html += `<tr><td>${esc(t.desc || t.model)}<span class="s mono">${esc(t.key)}</span></td><td>${esc(t.colName)}</td>
          <td class="mono">${esc(t.chassis)}<span class="s">${esc(t.vin)}</span></td>
          <td class="${t.stockDays > 90 ? 'age-hi' : ''}">${t.stockDays} d</td>
          <td>${t.yard ? '<span class="pill yard">In yard</span>' : '<span class="pill transit">In transit</span>'}</td>
          <td>${VIEW.kind === 'REGION' ? esc(t.fromLoc) : esc(mine)}</td><td>${VIEW.kind === 'REGION' ? esc(t.toLoc) : inDir ? '' : esc(t.toLoc)}</td>
          <td class="mono">${esc(t.order)}</td><td>${fmtDate(t.bdate)}<span class="s">${t.bdays} d old</span></td>
          <td>${t.amt > 0 ? '<span class="pill paid">₹' + inr(t.amt) + '</span>' : '<span class="pill unpaid">Not paid</span>'}</td>
          <td>${t.stage === 'Same area' ? '<span class="pill same">Same area</span>' : '<span class="pill cross">Other area</span>'}</td></tr>`;
      }
      html += '</tbody></table></div></div>';
    });
    P.innerHTML = html;
    const msgFor = (gi) => {
      const g = order[gi], items = groups[g];
      const me = VIEW.kind === 'REGION' ? '' : VIEW.label;
      const head = VIEW.kind === 'REGION' ? `*Stock transfer – ${g}* (${ME.date})`
        : inDir ? `Dear ${g} team,\n\nRequest for *stock transfer to ${me}* against our pending bookings (data ${ME.date}):`
                : `Dear ${g} team,\n\nWe can *transfer the following cars from ${me}* against your pending bookings (data ${ME.date}):`;
      const lines = items.map((t, i) => `${i + 1}. ${t.desc || t.model} – ${t.colName} (${t.key})\n   Chassis ${t.chassis} | Booking ${t.order} (${inDir || VIEW.kind === 'REGION' ? t.toLoc : t.toLoc})`);
      return head + '\n\n' + lines.join('\n') + `\n\nTotal: ${items.length} car${items.length > 1 ? 's' : ''}. Please confirm.\nThank you.`;
    };
    $$('[data-wa]').forEach((b) => (b.onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(msgFor(+b.dataset.wa)), '_blank', 'noopener')));
    $$('[data-cp]').forEach((b) => (b.onclick = () => copy(msgFor(+b.dataset.cp))));
  }

  function renderPartners(P) {
    const rows = {};
    const add = (k, f) => { rows[k] = rows[k] || { in: 0, out: 0 }; rows[k][f]++; };
    if (VIEW.kind === 'REGION') {
      VIEW.tr.forEach((t) => { add(t.toParent, 'in'); add(t.fromParent, 'out'); });
    } else {
      VIEW.tr.filter(isIn).forEach((t) => add(t.fromLoc + '|' + t.fromParent, 'in'));
      VIEW.tr.filter(isOut).forEach((t) => add(t.toLoc + '|' + t.toParent, 'out'));
    }
    const keys = Object.keys(rows).sort((a, b) => (rows[b].in + rows[b].out) - (rows[a].in + rows[a].out));
    if (!keys.length) { P.innerHTML = '<div class="empty">No transfers today.</div>'; return; }
    const body = keys.map((k) => { const [n, par] = k.split('|'); return `<tr><td>${esc(VIEW.kind === 'REGION' ? title(n) : n)}${par ? '<span class="s">' + esc(title(par)) + '</span>' : ''}</td><td style="text-align:center;color:var(--green);font-weight:700">${rows[k].in || ''}</td><td style="text-align:center;color:var(--blue);font-weight:700">${rows[k].out || ''}</td></tr>`; }).join('');
    P.innerHTML = `<p class="panel-desc">${VIEW.kind === 'REGION' ? 'Cars received and sent by each parent group.' : 'How many cars you receive from / send to each partner outlet.'}</p>
      <div class="group"><div class="tw"><table><thead><tr><th>${VIEW.kind === 'REGION' ? 'Parent group' : 'Partner outlet'}</th><th style="text-align:center">${VIEW.kind === 'REGION' ? 'Receives' : 'You receive'}</th><th style="text-align:center">${VIEW.kind === 'REGION' ? 'Sends' : 'You send'}</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  }

  function renderMatrix(P) {
    const ps = ME.parents.map((p) => p[0]);
    const m = $('#fModel').value, q = $('#q').value.trim().toLowerCase();
    const tr = ME.transfers.filter((t) => (!m || modelOf(t) === m) && (!q || Object.values(t).join(' ').toLowerCase().includes(q)));
    const cell = {}; tr.forEach((t) => { const k = t.toParent + '|' + t.fromParent; (cell[k] = cell[k] || []).push(t); });
    const txt = (arr) => { const c = {}; arr.forEach((t) => (c[t.key] = (c[t.key] || 0) + 1)); return Object.keys(c).sort().map((k) => c[k] > 1 ? k + ' x' + c[k] : k).join('<br>'); };
    const mode = MXMODE;
    let h = `<div class="row" style="margin-bottom:10px"><div class="tabs" style="margin:0">
      ${['IN', 'OUT', 'COUNT'].map((x) => `<button class="tab ${mode === x ? 'active' : ''}" data-mx="${x}">${x === 'COUNT' ? 'Car count' : 'Direction - ' + x}</button>`).join('')}</div>
      <span class="spacer" style="flex:1"></span><button class="btn ghost sm" id="mxDl">Download matrix (Excel)</button></div>
      <div class="legend">${mode === 'OUT' ? 'Row dealer SENDS to column dealer.' : 'Row dealer RECEIVES from column dealer.'} Code = Variant-Colour, xN = no. of cars. Click a cell to see the cars. Grey = same parent (always 0).</div>
      <div class="mx-wrap"><table class="mx"><thead><tr><th class="corner">Direction - ${mode === 'OUT' ? 'OUT' : 'IN'}</th>${ps.map((p) => `<th>${esc(title(p))}</th>`).join('')}<th class="tot">Total</th></tr></thead><tbody>`;
    const colTot = ps.map(() => 0); let grand = 0;
    ps.forEach((r) => {
      let rowTot = 0; h += `<tr><th>${esc(title(r))}</th>`;
      ps.forEach((c, ci) => {
        if (r === c) { h += '<td class="diag"></td>'; return; }
        const arr = mode === 'OUT' ? cell[c + '|' + r] : cell[r + '|' + c];
        const n = arr ? arr.length : 0; rowTot += n; colTot[ci] += n;
        const rcv = mode === 'OUT' ? c : r, snd = mode === 'OUT' ? r : c;
        h += n ? (mode === 'COUNT' ? `<td class="cellv cnt" data-r="${esc(rcv)}" data-s="${esc(snd)}">${n}</td>` : `<td class="cellv" data-r="${esc(rcv)}" data-s="${esc(snd)}">${txt(arr)}</td>`) : '<td></td>';
      });
      grand += rowTot; h += `<td class="tot">${rowTot || ''}</td></tr>`;
    });
    h += `<tr><th class="tot">Total</th>${colTot.map((n) => `<td class="tot">${n || ''}</td>`).join('')}<td class="tot">${grand}</td></tr></tbody></table></div><div id="mxDetail" style="margin-top:16px"></div>`;
    P.innerHTML = h;
    $$('[data-mx]').forEach((b) => (b.onclick = () => { MXMODE = b.dataset.mx; renderMatrix(P); }));
    $$('td.cellv').forEach((td) => (td.onclick = () => {
      const r = td.dataset.r, s = td.dataset.s; MXFILTER = { r, s };
      const list = tr.filter((t) => t.toParent === r && t.fromParent === s);
      const D = $('#mxDetail');
      const save = VIEW; VIEW = { kind: 'REGION', tr: list, ns: [], idle: [] };
      renderGroups(D, list, 'fromLoc', true, `${title(s)} → ${title(r)}: ${list.length} car(s)`);
      VIEW = save; D.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
    $('#mxDl').onclick = () => {
      const rows = [['Direction - ' + (mode === 'OUT' ? 'OUT' : 'IN'), ...ps.map(title), 'Total']];
      ps.forEach((r) => {
        const row = [title(r)]; let tot = 0;
        ps.forEach((c) => { if (r === c) { row.push(''); return; } const arr = (mode === 'OUT' ? cell[c + '|' + r] : cell[r + '|' + c]) || []; tot += arr.length; row.push(mode === 'COUNT' ? (arr.length || '') : txt(arr).replace(/<br>/g, ', ')); });
        row.push(tot); rows.push(row);
      });
      downloadCSV(rows, `Region matrix ${mode} ${ME.date}.csv`);
    };
  }

  // ---------- downloads / copy
  $('#dlBtn').onclick = () => {
    const H = ['From outlet', 'From code', 'From parent', 'To outlet', 'To code', 'To parent', 'Model', 'Variant', 'Variant desc', 'Colour code', 'Colour', 'Chassis', 'VIN', 'MSIL invoice date', 'Stock days', 'Status', 'Booking no.', 'Booking date', 'Booking age (days)', 'Amount received', 'Match'];
    let rows, name;
    if (TAB === 'ns') {
      rows = [['Outlet', 'Code', 'Parent', 'Variant', 'Variant desc', 'Colour code', 'Colour', 'Booking no.', 'Booking date', 'Age (days)', 'Amount received'],
        ...filtered(VIEW.ns, 'loc').map((t) => [t.loc, t.code, t.parent, t.variant, t.desc, t.colour, t.colName, t.order, t.bdate, t.bdays, t.amt])]; name = 'Bookings no source';
    } else if (TAB === 'idle') {
      rows = [['Outlet', 'Code', 'Parent', 'Variant', 'Variant desc', 'Colour code', 'Colour', 'Chassis', 'VIN', 'MSIL invoice date', 'Stock days', 'Status'],
        ...filtered(VIEW.idle, 'loc').map((t) => [t.loc, t.code, t.parent, t.variant, t.desc, t.colour, t.colName, t.chassis, t.vin, t.inv, t.stockDays, t.yard ? 'In yard' : 'In transit'])]; name = 'Free stock no taker';
    } else {
      const inDir = TAB !== 'out';
      const list = TAB === 'in' || TAB === 'out' ? filtered(VIEW.tr.filter(inDir ? isIn : isOut), inDir ? 'fromLoc' : 'toLoc') : VIEW.tr;
      rows = [H, ...list.map((t) => [t.fromLoc, t.fromCode, t.fromParent, t.toLoc, t.toCode, t.toParent, t.model, t.variant, t.desc, t.colour, t.colName, t.chassis, t.vin, t.inv, t.stockDays, t.yard ? 'In yard' : 'In transit', t.order, t.bdate, t.bdays, t.amt, t.stage])];
      name = TAB === 'out' ? 'Cars to send' : TAB === 'in' ? 'Cars to receive' : 'All transfers';
    }
    downloadCSV(rows, `${name} - ${VIEW.label} - ${ME.date}.csv`);
  };
  function downloadCSV(rows, name) {
    const csv = '\ufeff' + rows.map((r) => r.map((v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) || /^\d{6,}$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name.replace(/[^\w .-]+/g, ' '); document.body.appendChild(a); a.click(); a.remove();
    toast('Downloaded – opens in Excel');
  }
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Copied – paste in WhatsApp'))
      .catch(() => { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('Copied'); });
  }
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2200); }
})();
