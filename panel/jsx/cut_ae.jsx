// Captionation - pestana "Corte" (After Effects). Junta los crudos, saca su audio y arma la composicion cortada.
// Nunca modifica los crudos ni las composiciones del usuario: crea una composicion nueva cada vez.
function cut_video(it) {
    return it instanceof FootageItem && it.mainSource instanceof FileSource && it.hasAudio && it.duration > 0.3 && !it.footageMissing;
}
function cut_byName(a, b) {
    var x = a.name.toLowerCase(), y = b.name.toLowerCase(), rx = /(\d+)|(\D+)/g, p = x.match(rx) || [], q = y.match(rx) || [];
    for (var i = 0; i < Math.min(p.length, q.length); i++) {
        if (p[i] == q[i]) continue;
        var n = Number(p[i]), m = Number(q[i]);
        if (!isNaN(n) && !isNaN(m) && n != m) return n - m;
        return p[i] < q[i] ? -1 : 1;
    }
    return p.length - q.length;
}
// crudos: lo seleccionado en el panel Proyecto (o carpetas); si no hay, los videos de la composicion abierta
function cut_sources() {
    var out = [], seen = {}, i;
    function add(it) {
        if (it instanceof FolderItem) { for (var k = 1; k <= it.numItems; k++) add(it.item(k)); return; }
        if (cut_video(it) && !seen[it.id]) { seen[it.id] = 1; out.push(it); }
    }
    var sel = app.project.selection;
    for (i = 0; i < sel.length; i++) add(sel[i]);
    if (out.length) { out.sort(cut_byName); return out; }
    var c = app.project.activeItem;
    if (c && c instanceof CompItem) {
        var ls = [];
        for (i = 1; i <= c.numLayers; i++) { var L = c.layer(i); if (L instanceof AVLayer && L.source && L.hasAudio && cut_video(L.source)) ls.push(L); }
        ls.sort(function (a, b) { return a.inPoint - b.inPoint; });
        for (i = 0; i < ls.length; i++) add(ls[i].source);
    }
    return out;
}
function cut_list() {
    try {
        var s = cut_sources(), out = [], tot = 0;
        for (var i = 0; i < s.length; i++) { out.push({ id: s[i].id, name: s[i].name, dur: s[i].duration, path: s[i].file ? s[i].file.fsName : "" }); tot += s[i].duration; }
        if (!out.length) return sb_toJSON({ ok: false, err: "Selecciona los videos crudos (o su carpeta) en el panel Proyecto de After Effects." });
        if (tot > 10700) return sb_toJSON({ ok: false, err: "Los crudos suman mas de 3 horas (el limite de una composicion). Selecciona menos videos." });
        return sb_toJSON({ ok: true, clips: out });
    } catch (e) { return sb_toJSON({ ok: false, err: e.toString() }); }
}
function cut_item(id) { var it = null; try { it = app.project.itemByID(id); } catch (e) {} return it; }

// une los crudos en una composicion temporal y renderiza solo el audio
function cut_audio(ids, outPath) {
    var c = null, i, t = 0, prev = app.project.activeItem;
    try {
        var items = [], tot = 0;
        for (i = 0; i < ids.length; i++) { var it = cut_item(ids[i]); if (!it) return "err:Ya no encuentro uno de los crudos en el proyecto."; items.push(it); tot += it.duration; }
        app.beginUndoGroup("Captionation: audio de crudos");
        // startTime admite cualquier valor: los crudos quedan pegados sin redondear a cuadros
        c = app.project.items.addComp("Captionation audio temporal", 16, 16, 1, Math.max(1, Math.ceil(tot * 50) / 50), 50);
        var starts = [];
        for (i = 0; i < items.length; i++) {
            var L = c.layers.add(items[i]);
            L.startTime = t;
            L.enabled = false;
            starts.push(t);
            t += items[i].duration;
        }
        var r = sb_exportAudio(outPath, false, c);
        c.remove(); c = null;
        app.endUndoGroup();
        try { if (prev && prev instanceof CompItem) prev.openInViewer(); } catch (eV) {}
        return r;
    } catch (e) {
        try { if (c) c.remove(); } catch (e2) {}
        try { app.endUndoGroup(); } catch (e3) {}
        return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : "");
    }
}

// a: {name, pieces:[{id, from, to, phrase, text}], missing:[{after, text}], fps}
function cut_build(a) {
    app.beginUndoGroup("Captionation: corte por guion");
    try {
        var first = cut_item(a.pieces[0].id), i, T = 0, fps = first.frameRate > 1 ? first.frameRate : 30, w = first.width || 1920, h = first.height || 1080;
        // cada trozo en cuadros completos, para que no queden huecos negros ni cuadros repetidos
        var fd = 1 / fps, ps = [], tot = 0;
        for (i = 0; i < a.pieces.length; i++) {
            var p = a.pieces[i], it = cut_item(p.id);
            if (!it) throw new Error("Ya no encuentro uno de los crudos en el proyecto.");
            var f0 = Math.max(0, Math.floor(p.from * fps + 0.001)), f1 = Math.min(Math.floor(it.duration * fps + 0.001), Math.ceil(p.to * fps - 0.001));
            if (f1 - f0 < 2) continue;
            ps.push({ src: i, it: it, f0: f0, n: f1 - f0, phrase: p.phrase, text: p.text }); tot += f1 - f0;
        }
        if (!ps.length) throw new Error("No quedo nada para montar.");
        var fol = null;
        try { fol = sb_folder("Captionation"); } catch (eF) {}
        var c = app.project.items.addComp(a.name, w, h, first.pixelAspect || 1, tot * fd, fps), last = -2, cur = 0, at = 0, marks = c.markerProperty;
        if (fol) c.parentFolder = fol;
        for (i = 0; i < ps.length; i++) {
            var q = ps[i], L = c.layers.add(q.it), st = at * fd;
            if (q.it.width && (q.it.width != w || q.it.height != h)) {
                var s = Math.max(w / q.it.width, h / q.it.height) * 100;
                L.property("ADBE Transform Group").property("ADBE Scale").setValue([s, s]);
            }
            L.startTime = st - q.f0 * fd;
            L.inPoint = st;
            L.outPoint = st + q.n * fd;
            if (q.phrase != last) cur++;
            L.label = cur % 2 ? 9 : 11;
            if (q.phrase >= 0) L.name = (q.phrase + 1) + " · " + q.it.name;
            if (q.phrase >= 0 && q.phrase != last) marks.setValueAtTime(st, new MarkerValue(q.text ? q.text.substr(0, 60) : ""));
            last = q.phrase;
            at += q.n;
        }
        // lo que no se encontro queda avisado en un marcador rojo
        for (i = 0; i < a.missing.length; i++) {
            var m = new MarkerValue("FALTA: " + a.missing[i].text.substr(0, 60));
            try { m.label = 1; } catch (eL) {}
            var tm = 0, acc = 0;
            for (var k = 0; k < ps.length; k++) { acc += ps[k].n; if (ps[k].phrase < a.missing[i].after + 1) tm = acc; }
            var mt = Math.min((tot - 1) * fd, tm * fd), idx = marks.numKeys ? marks.nearestKeyIndex(mt) : 0;
            if (idx && Math.abs(marks.keyTime(idx) - mt) < fd / 2) m.comment = m.comment + " / " + marks.keyValue(idx).comment;
            marks.setValueAtTime(mt, m);
        }
        c.openInViewer();
        app.endUndoGroup();
        // lo que de verdad quedo, ya en cuadros (para que los subtitulos no se desfasen)
        var real = [];
        for (i = 0; i < ps.length; i++) real.push(ps[i].src + "," + (ps[i].f0 * fd).toFixed(5) + "," + (ps[i].n * fd).toFixed(5));
        return "ok:" + ps.length + "|" + (tot * fd).toFixed(3) + "|" + real.join(";") + "|" + c.name;
    } catch (e) { app.endUndoGroup(); return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}
