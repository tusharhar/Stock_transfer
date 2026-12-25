/* Stock Transfer Matrix – calculation + encryption engine.
   Used by admin.html (build) and index.html (decrypt). Same logic as the Matrix Tool Excel:
   parent-level netting, exact variant+colour, nearest area first, then across areas. */
(function (root) {
  'use strict';
  const E = {};
  const T = (v) => (v === null || v === undefined ? '' : String(v).trim());
  const NUM = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
  const COLOUR_KEY = (v) => { let s = T(v); if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, ''); return s; };
  E.serialToISO = function (v) {
    const n = Number(v); if (!isFinite(n) || n <= 0) return '';
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
    return d.toISOString().slice(0, 10);
  };

  // ---------- read a workbook (SheetJS object) into plain rows
  function sheetRows(XLSX, wb, names) {
    for (const n of names) {
      const hit = wb.SheetNames.find((s) => s.trim().toLowerCase() === n.toLowerCase());
      if (hit) return { name: hit, rows: XLSX.utils.sheet_to_json(wb.Sheets[hit], { header: 1, raw: true, defval: null }) };
    }
    return null;
  }
  function idx(header, name) { return header.findIndex((h) => T(h).toUpperCase() === name.toUpperCase()); }

  E.SHEETS_NEEDED = ['Stock', 'PB', 'Paste Data - Stock', 'Paste Data - PB', 'Dealer Master', 'Parent List', 'Map'];

  E.readInput = function (XLSX, wb, defaults) {
    const st = sheetRows(XLSX, wb, ['Paste Data - Stock', 'Stock']);
    const pb = sheetRows(XLSX, wb, ['Paste Data - PB', 'PB']);
    if (!st || !pb) throw new Error('Could not find the Stock and PB sheets. Upload the daily PB_VS_STOCK report or the Matrix Tool Excel.');
    const sh = st.rows[0] || [], ph = pb.rows[0] || [];
    const sc = {}; ['DLR_CD', 'CHASSIS', 'MODEL', 'VARIANT', 'COLOR', 'MSIL_INVC_DATE', 'STOC_DAYS', 'TRAN_RECVD', 'ALOT_STK', 'VIN'].forEach((k) => (sc[k] = idx(sh, k)));
    const pc = {}; ['DLRCD', 'VARIANT', 'CLRCD', 'ORDER_NUMB', 'BOOKING_DT', 'DAYS', 'RECD_AMT', 'VARIANT4', 'COLOUR'].forEach((k) => (pc[k] = idx(ph, k)));
    { let mi = -1; ph.forEach((h, i) => { if (T(h) === 'MODEL') mi = i; }); pc.DESC = mi >= 0 ? mi + 1 : -1; }
    // optional Map sheet (raw report): variant descriptions + colour names
    const vmap = {}, cmap = {};
    const mp = sheetRows(XLSX, wb, ['Map']);
    if (mp) for (const r of mp.rows) {
      if (T(r[0]) && T(r[4]) && T(r[0]) !== 'Var-2') vmap[T(r[0])] = T(r[4]);
      if (T(r[49]) && T(r[50]) && T(r[49]) !== 'Color Code') cmap[COLOUR_KEY(r[49])] = T(r[50]).replace(/\s+/g, ' ');
    }
    const missS = ['DLR_CD', 'VARIANT', 'COLOR', 'ALOT_STK'].filter((k) => sc[k] < 0);
    const missP = ['DLRCD', 'VARIANT', 'CLRCD'].filter((k) => pc[k] < 0);
    if (missS.length || missP.length) throw new Error('Header row not found. Missing columns – Stock: ' + missS.join(', ') + ' | PB: ' + missP.join(', '));

    // dealer master + parent list (from file if present, else defaults)
    let master = defaults.master, parents = defaults.parents, masterSource = 'built-in list';
    const dm = sheetRows(XLSX, wb, ['Dealer Master']);
    if (dm && dm.rows.length > 1) {
      master = dm.rows.slice(1).filter((r) => T(r[0])).map((r) => [T(r[0]), T(r[1]), T(r[2]), T(r[3])]);
      masterSource = 'Dealer Master sheet in uploaded file';
    }
    const pl = sheetRows(XLSX, wb, ['Parent List']);
    if (pl && pl.rows.length > 1) {
      const p = pl.rows.slice(1).filter((r) => T(r[1])).map((r) => [T(r[1]), T(r[2]) || 'OTHER']);
      if (p.length) parents = p;
    }
    const stock = st.rows.slice(1).filter((r) => T(r[sc.DLR_CD])).map((r) => ({
      code: T(r[sc.DLR_CD]), chassis: T(r[sc.CHASSIS]), model: T(r[sc.MODEL]), variant: T(r[sc.VARIANT]),
      colour: COLOUR_KEY(r[sc.COLOR]), inv: E.serialToISO(r[sc.MSIL_INVC_DATE]), days: NUM(r[sc.STOC_DAYS]),
      yard: T(r[sc.TRAN_RECVD]).toUpperCase() === 'R', allot: T(r[sc.ALOT_STK]).toUpperCase(), vin: T(r[sc.VIN]),
    }));
    const book = pb.rows.slice(1).filter((r) => T(r[pc.DLRCD])).map((r) => ({
      code: T(r[pc.DLRCD]), variant: T(r[pc.VARIANT]), colour: COLOUR_KEY(r[pc.CLRCD]), order: T(r[pc.ORDER_NUMB]),
      bdate: E.serialToISO(r[pc.BOOKING_DT]), bdays: NUM(r[pc.DAYS]), amt: NUM(r[pc.RECD_AMT]),
      desc: T(pc.VARIANT4 >= 0 ? r[pc.VARIANT4] : '') || vmap[T(r[pc.VARIANT])] || T(pc.DESC >= 0 ? r[pc.DESC] : ''),
      colName: (T(pc.COLOUR >= 0 ? r[pc.COLOUR] : '') || cmap[COLOUR_KEY(r[pc.CLRCD])] || '').replace(/\s+/g, ' '),
    }));
    return { stock, book, master, parents, masterSource };
  };

  // ---------- the matching (identical to the Excel tool)
  E.compute = function (inp) {
    const outlet = {}; inp.master.forEach(([c, loc, sub, par]) => (outlet[c] = { code: c, loc: loc || c, sub, parent: par }));
    const plist = inp.parents.map((p) => p[0]); const area = {}; inp.parents.forEach(([p, a]) => (area[p] = a));
    const inList = new Set(plist);
    const unmapped = new Set();
    const keyOf = (r) => r.variant + '-' + r.colour;
    const G = {}; // key -> parent -> {S, U:[cars], D:[bookings]}
    const cell = (k, p) => ((G[k] = G[k] || {})[p] = G[k][p] || { S: 0, U: [], D: [] });
    const names = {}; // key -> {desc, colName, model}
    for (const s of inp.stock) {
      const o = outlet[s.code]; if (!o || !inList.has(o.parent)) { unmapped.add(s.code); continue; }
      const c = cell(keyOf(s), o.parent); c.S++; if (s.allot === 'N') c.U.push(s);
      const n = (names[keyOf(s)] = names[keyOf(s)] || {}); n.model = n.model || s.model;
    }
    for (const b of inp.book) {
      const o = outlet[b.code]; if (!o || !inList.has(o.parent)) { unmapped.add(b.code); continue; }
      cell(keyOf(b), o.parent).D.push(b);
      const n = (names[keyOf(b)] = names[keyOf(b)] || {}); if (b.desc && !n.desc) n.desc = b.desc; if (b.colName && !n.colName) n.colName = b.colName;
    }
    const transfers = [], noSource = [], idle = [];
    for (const k of Object.keys(G)) {
      const g = G[k];
      const F = {}, N = {}, freeCars = {}, needBk = {};
      for (const p of plist) {
        const c = g[p] || { S: 0, U: [], D: [] };
        const f = Math.min(Math.max(c.S - c.D.length, 0), c.U.length), n = Math.max(c.D.length - c.S, 0);
        F[p] = f; N[p] = n;
        freeCars[p] = c.U.slice().sort((a, b) => (b.yard - a.yard) || (b.days - a.days)).slice(0, f);
        const bk = c.D.slice().sort((a, b) => ((b.amt > 0) - (a.amt > 0)) || (a.bdate < b.bdate ? -1 : a.bdate > b.bdate ? 1 : 0));
        needBk[p] = bk.slice(bk.length - n); // own stock covers paid + oldest first
      }
      const T2 = []; // [rcv, snd, qty, stage]
      const nw = (list, fl, nl, stage) => {
        let i = 0, j = 0; const f = list.map((p) => fl[p]), n = list.map((p) => nl[p]);
        while (i < list.length && j < list.length) {
          const q = Math.min(f[i], n[j]);
          if (q > 0) { T2.push([list[j], list[i], q, stage]); fl[list[i]] -= q; nl[list[j]] -= q; f[i] -= q; n[j] -= q; }
          if (f[i] === 0) i++; if (n[j] === 0) j++;
        }
      };
      const fl = Object.assign({}, F), nl = Object.assign({}, N);
      const areas = [...new Set(plist.map((p) => area[p]))];
      for (const a of areas) nw(plist.filter((p) => area[p] === a), fl, nl, 'Same area');
      nw(plist, fl, nl, 'Other area');
      const fi = {}, ni = {}; plist.forEach((p) => { fi[p] = 0; ni[p] = 0; });
      const nm = names[k] || {};
      for (const [r, s, q, stage] of T2) {
        for (let x = 0; x < q; x++) {
          const car = freeCars[s][fi[s]++], bk = needBk[r][ni[r]++];
          const fo = outlet[car.code], to = outlet[bk.code];
          transfers.push({
            key: k, variant: car.variant, colour: car.colour, desc: nm.desc || '', colName: nm.colName || car.colour, model: car.model || nm.model || '',
            fromParent: s, fromCode: car.code, fromLoc: fo.loc, chassis: car.chassis, vin: car.vin, inv: car.inv, stockDays: car.days, yard: car.yard,
            toParent: r, toCode: bk.code, toLoc: to.loc, order: bk.order, bdate: bk.bdate, bdays: bk.bdays, amt: bk.amt, stage,
          });
        }
      }
      for (const p of plist) {
        for (const bk of needBk[p].slice(ni[p])) noSource.push({ key: k, variant: bk.variant, colour: bk.colour, desc: nm.desc || '', colName: nm.colName || bk.colour, model: nm.model || '', parent: p, code: bk.code, loc: outlet[bk.code].loc, order: bk.order, bdate: bk.bdate, bdays: bk.bdays, amt: bk.amt });
        for (const car of freeCars[p].slice(fi[p])) idle.push({ key: k, variant: car.variant, colour: car.colour, desc: nm.desc || '', colName: nm.colName || car.colour, model: car.model || nm.model || '', parent: p, code: car.code, loc: outlet[car.code].loc, chassis: car.chassis, vin: car.vin, inv: car.inv, stockDays: car.days, yard: car.yard });
      }
    }
    return { transfers, noSource, idle, parents: inp.parents, outlets: outlet, unmapped: [...unmapped] };
  };

  // ---------- payload per login
  E.payloads = function (res, dateLabel) {
    const out = {}; const all = Object.values(res.outlets);
    const base = (type, id, name, extra) => Object.assign({ type, id, name, date: dateLabel }, extra);
    out.RM = base('RM', 'RM', 'RM Desk – Region', { transfers: res.transfers, noSource: res.noSource, idle: res.idle, parents: res.parents });
    for (const [p] of res.parents) {
      out[p] = base('PARENT', p, p, {
        outlets: all.filter((o) => o.parent === p).map((o) => [o.code, o.loc]),
        transfers: res.transfers.filter((t) => t.fromParent === p || t.toParent === p),
        noSource: res.noSource.filter((t) => t.parent === p), idle: res.idle.filter((t) => t.parent === p),
      });
    }
    for (const o of all) {
      out[o.code] = base('OUTLET', o.code, o.loc, {
        parent: o.parent,
        transfers: res.transfers.filter((t) => t.fromCode === o.code || t.toCode === o.code),
        noSource: res.noSource.filter((t) => t.code === o.code), idle: res.idle.filter((t) => t.code === o.code),
      });
    }
    return out;
  };

  // ---------- crypto (AES-GCM, key from PBKDF2-SHA256)
  const enc = new TextEncoder(), dec = new TextDecoder();
  const subtle = () => root.crypto.subtle;
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return root.btoa ? root.btoa(s) : Buffer.from(u8).toString('base64'); };
  const unb64 = (s) => { const bin = root.atob ? root.atob(s) : Buffer.from(s, 'base64').toString('binary'); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); };
  E.ITER = 310000;
  E.normId = (id) => T(id).toUpperCase().replace(/\s+/g, ' ');
  E.idHash = async (id) => b64(new Uint8Array(await subtle().digest('SHA-256', enc.encode('stm-v1|' + E.normId(id))))).slice(0, 22);
  async function deriveKey(pin, salt) {
    const base = await subtle().importKey('raw', enc.encode(T(pin)), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', salt, iterations: E.ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function pipe(u8, stream) {
    const rs = new Blob([u8]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(rs).arrayBuffer());
  }
  E.encrypt = async function (obj, pin) {
    const salt = root.crypto.getRandomValues(new Uint8Array(16)), iv = root.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pin, salt);
    const plain = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'));
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, plain));
    return { s: b64(salt), i: b64(iv), c: b64(ct), z: 1 };
  };
  E.decrypt = async function (entry, pin) {
    const key = await deriveKey(pin, unb64(entry.s));
    let pt = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: unb64(entry.i) }, key, unb64(entry.c)));
    if (entry.z) pt = await pipe(pt, new DecompressionStream('gzip'));
    return JSON.parse(dec.decode(pt));
  };
  E.PIN_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  E.newPin = function () {
    const r = root.crypto.getRandomValues(new Uint32Array(8)); let s = '';
    for (const x of r) s += E.PIN_CHARS[x % E.PIN_CHARS.length];
    return s;
  };
  E.buildData = async function (payloads, pinMap, dateLabel, onProgress) {
    const entries = {}; const ids = Object.keys(payloads); let n = 0; const missing = [];
    for (const id of ids) {
      const pin = pinMap[E.normId(id)];
      if (!pin) { missing.push(id); continue; }
      entries[await E.idHash(id)] = await E.encrypt(payloads[id], pin);
      n++; if (onProgress) onProgress(n, ids.length);
    }
    return { data: { v: 1, date: dateLabel, built: new Date().toISOString(), iter: E.ITER, entries }, missing };
  };

  root.STM = E;
  if (typeof module !== 'undefined') module.exports = E;
})(typeof globalThis !== 'undefined' ? globalThis : this);
