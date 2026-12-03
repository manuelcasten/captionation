// Captionation - pestana "Clips" (After Effects). La composicion original nunca se modifica:
// el audio sale de un duplicado temporal y cada clip es otro duplicado, recortado a su tramo.
function clp_comp() { var c = app.project ? app.project.activeItem : null; return (c && c instanceof CompItem) ? c : null; }
function clp_byId(id) { try { return app.project.itemByID(id); } catch (e) { return null; } }

// que se va a analizar: capas con audio seleccionadas > area de trabajo > composicion entera > video elegido en Proyecto
function clp_source() {
    try {
        var c = clp_comp(), i;
        if (!c) {
            var s = app.project.selection, it = null;
            for (i = 0; i < s.length; i++) if (s[i] instanceof FootageItem && s[i].hasAudio && s[i].duration > 1) { it = s[i]; break; }
            if (!it) return sb_toJSON({ ok: false, err: "Abre una composicion (o selecciona un video en el panel Proyecto)." });
            return sb_toJSON({ ok: true, kind: "item", id: it.id, name: it.name, from: 0, to: it.duration, layers: [], fps: it.frameRate || 30 });
        }
        var sel = c.selectedLayers, ids = [], a = 1e9, b = -1;
        for (i = 0; i < sel.length; i++) {
            if (!(sel[i] instanceof AVLayer) || !sel[i].hasAudio) continue;
            ids.push(sel[i].index);
            a = Math.min(a, Math.max(0, sel[i].inPoint)); b = Math.max(b, Math.min(c.duration, sel[i].outPoint));
        }
        if (ids.length && b - a > 0.5) return sb_toJSON({ ok: true, kind: "layer", id: c.id, name: c.layer(ids[0]).name + (ids.length > 1 ? " (+" + (ids.length - 1) + ")" : ""), from: a, to: b, layers: ids, fps: c.frameRate });
        var wa = (c.workAreaStart > 0.05 || c.workAreaDuration < c.duration - 0.05) && c.workAreaDuration > 1;
        return sb_toJSON({ ok: true, kind: wa ? "area" : "comp", id: c.id, name: c.name, from: wa ? c.workAreaStart : 0, to: wa ? c.workAreaStart + c.workAreaDuration : c.duration, layers: [], fps: c.frameRate });
    } catch (e) { return sb_toJSON({ ok: false, err: e.toString() }); }
}
// huella para reutilizar la transcripcion
function clp_print(a) {
    try {
        var it = clp_byId(a.id), s = it.name + "|" + a.from.toFixed(2) + "|" + a.to.toFixed(2) + "|" + a.layers.join();
        if (it instanceof CompItem) for (var i = 1; i <= it.numLayers; i++) {
            var L = it.layer(i);
            if (L instanceof AVLayer && L.hasAudio) s += "|" + L.name + "," + L.startTime.toFixed(2) + "," + L.inPoint.toFixed(2) + "," + L.outPoint.toFixed(2) + "," + L.audioEnabled + "," + (L.source && L.source.file ? L.source.file.fsName + L.source.file.length : "");
        } else if (it.file) s += "|" + it.file.fsName + it.file.length;
        return s;
    } catch (e) { return "x" + Math.random(); }
}
function clp_wrap(it) { // composicion nueva a partir de un video suelto
    var c = app.project.items.addComp(it.name.replace(/\.[^.]+$/, ""), it.width || 1920, it.height || 1080, it.pixelAspect || 1, it.duration, it.frameRate > 1 ? it.frameRate : 30);
    c.layers.add(it);
    return c;
}
function clp_audio(a, outPath) {
    var d = null, prev = app.project.activeItem;
    app.beginUndoGroup("Captionation: audio de clips");
    try {
        var it = clp_byId(a.id), i;
        if (!it) throw new Error("Ya no encuentro el video o la composicion.");
        d = it instanceof CompItem ? it.duplicate() : clp_wrap(it);
        d.name = "Captionation audio temporal";
        for (i = 1; i <= d.numLayers; i++) {
            var L = d.layer(i);
            if (!(L instanceof AVLayer)) continue;
            if (a.layers.length && L.hasAudio) {
                var keep = false;
                for (var k = 0; k < a.layers.length; k++) if (a.layers[k] == i) keep = true;
                var lk = L.locked; L.locked = false;
                L.audioEnabled = keep; if (keep) try { L.solo = false; } catch (eS) {}
                L.locked = lk;
            }
        }
        d.workAreaStart = Math.min(a.from, d.duration - d.frameDuration);
        d.workAreaDuration = Math.min(d.duration - d.workAreaStart, a.to - a.from);
        var r = sb_exportAudio(outPath, true, d);
        d.remove(); d = null;
        app.endUndoGroup();
        try { if (prev && prev instanceof CompItem) prev.openInViewer(); } catch (eV) {}
        return r;
    } catch (e) {
        try { if (d) d.remove(); } catch (e2) {}
        app.endUndoGroup();
        return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : "");
    }
}
function clp_goto(id, t) {
    try { var it = clp_byId(id); if (it instanceof CompItem) { it.openInViewer(); it.time = Math.max(0, Math.min(it.duration - it.frameDuration, t)); } return "ok:1"; } catch (e) { return "err:" + e.toString(); }
}
function clp_clean(s) { return String(s).replace(/[\\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").substr(0, 60); }

// duplica la composicion y la deja solo en [from, to]: todas las capas y claves siguen editables
function clp_cut(src, from, to) {
    var d = src.duplicate(), fd = d.frameDuration, i, L, lk = [], par = [];
    from = Math.round(from / fd) * fd; to = Math.min(src.duration, Math.round(to / fd) * fd);
    for (i = 1; i <= d.numLayers; i++) { lk.push(d.layer(i).locked); d.layer(i).locked = false; }
    for (i = 1; i <= d.numLayers; i++) d.layer(i).startTime -= from;
    // marcadores de la composicion
    var mk = d.markerProperty, keep = [];
    for (i = mk.numKeys; i >= 1; i--) { keep.push([mk.keyTime(i) - from, mk.keyValue(i)]); mk.removeKey(i); }
    for (i = 0; i < keep.length; i++) if (keep[i][0] >= 0 && keep[i][0] < to - from) mk.setValueAtTime(keep[i][0], keep[i][1]);
    d.workAreaStart = 0;
    d.duration = Math.max(fd, to - from);
    d.workAreaDuration = d.duration;
    // capas que no aparecen en este tramo: se quitan si nada depende de ellas
    var used = {};
    for (i = 1; i <= d.numLayers; i++) { L = d.layer(i); if (L.parent) used[L.parent.index] = 1; try { if (L.hasTrackMatte && L.trackMatteLayer) used[L.trackMatteLayer.index] = 1; } catch (eT) {} }
    var ex = clp_hasExpr(d);
    for (i = d.numLayers; i >= 1; i--) {
        L = d.layer(i);
        if (!used[i] && !ex && !L.nullLayer && !(L instanceof CameraLayer) && !(L instanceof LightLayer) && (L.outPoint <= 0 || L.inPoint >= d.duration)) L.remove();
        else L.locked = lk[i - 1];
    }
    d.time = 0;
    return d;
}
// si hay expresiones podrian apuntar a cualquier capa: entonces no se quita ninguna
function clp_hasExpr(c) {
    function walk(g) {
        for (var i = 1; i <= g.numProperties; i++) {
            var p = g.property(i);
            if (!p) continue;
            if (p.propertyType === PropertyType.PROPERTY) { try { if (p.expressionEnabled && p.expression !== "") return true; } catch (e) {} }
            else if (walk(p)) return true;
        }
        return false;
    }
    for (var l = 1; l <= c.numLayers; l++) if (walk(c.layer(l))) return true;
    return false;
}
// capas del tramo que se pueden cortar directamente (sin anidar); null = hace falta anidar
function clp_simple(c, from, to) {
    var out = [];
    for (var i = c.numLayers; i >= 1; i--) {
        var L = c.layer(i);
        if (L.outPoint <= from || L.inPoint >= to) continue;
        if (L instanceof CameraLayer || L instanceof LightLayer) return null;
        if (!L.enabled && !(L.hasAudio && L.audioEnabled)) continue;
        if (L.parent || L.threeDLayer || L.adjustmentLayer || L.guideLayer) return null;
        try { if (L.hasTrackMatte || L.isTrackMatte) return null; } catch (e) {}
        out.push(L);
    }
    return out.length && out.length <= 12 ? out : null;
}
// arma el clip con las capas originales cortadas, como con la cuchilla: se reproduce sin comps anidadas
function clp_flat(src, k, nm, W, H) {
    var fd = src.frameDuration, segs = [], total = 0, n = 0, i, j, p, sl, big = false;
    for (p = 0; p < k.parts.length; p++) {
        var q = k.parts[p], a0 = Math.round(q.from / fd), a1 = Math.min(Math.round(src.duration / fd), Math.round(q.to / fd)), ps = [];
        for (j = 0; q.pieces && j < q.pieces.length; j++) {
            var f0 = Math.max(a0, Math.floor(q.pieces[j][0] / fd + 0.01)), f1 = Math.min(a1, Math.ceil(q.pieces[j][1] / fd - 0.01));
            if (f1 - f0 > 1) ps.push([f0, f1]);
        }
        if (!ps.length) ps.push([a0, a1]);
        for (j = 0; j < ps.length; j++) {
            sl = clp_simple(src, ps[j][0] * fd, ps[j][1] * fd);
            if (!sl) return null;
            n += sl.length;
            segs.push({ f0: ps[j][0], f1: ps[j][1], ls: sl, label: j == 0 ? q.label : "", part: q.label });
            total += ps[j][1] - ps[j][0];
        }
    }
    if (n > 150) return null;
    var fin = app.project.items.addComp(nm, W, H, src.pixelAspect, total * fd, src.frameRate), at = 0, nul = null, seen = {}, LAB = { gancho: 13, contexto: 2, cierre: 10 };
    for (i = 0; i < segs.length; i++) {
        var sg = segs[i], len = sg.f1 - sg.f0;
        for (j = 0; j < sg.ls.length; j++) {
            var L = sg.ls[j], inn = L.inPoint, outt = L.outPoint, lk = L.locked;
            if (L.source && L.source.width > 1920) big = true;
            L.locked = false; L.copyToComp(fin); L.locked = lk;
            var C = null, z;
            for (z = 1; z <= fin.numLayers && !C; z++) if (!seen[fin.layer(z).id]) C = fin.layer(z);
            seen[C.id] = 1;
            C.moveToBeginning();
            C.locked = false;
            C.startTime = L.startTime + (at - sg.f0) * fd;
            C.inPoint = Math.max(at * fd, inn + (at - sg.f0) * fd);
            C.outPoint = Math.min((at + len) * fd, outt + (at - sg.f0) * fd);
            C.label = LAB[sg.part] || (i % 2 ? 9 : 11);
        }
        if (sg.label) fin.markerProperty.setValueAtTime(at * fd, new MarkerValue(sg.label.toUpperCase()));
        at += len;
    }
    if (W != src.width || H != src.height) { // al final: con un nulo puesto, After Effects inserta las copias en otro sitio
        nul = fin.layers.addNull(total * fd); nul.name = "Reencuadre"; nul.enabled = false;
        var g = nul.property("ADBE Transform Group"), s = Math.max(W / src.width, H / src.height) * 100;
        g.property("ADBE Anchor Point").setValue([src.width / 2, src.height / 2]);
        g.property("ADBE Position").setValue([src.width / 2, src.height / 2]);
        nul.moveToBeginning();
        for (i = 2; i <= fin.numLayers; i++) fin.layer(i).parent = nul; // enlazado en neutro: los valores no cambian
        g.property("ADBE Position").setValue([W / 2, H / 2]);
        g.property("ADBE Scale").setValue([s, s]);
    }
    fin.frameBlending = src.frameBlending; fin.motionBlur = src.motionBlur; fin.bgColor = src.bgColor;
    if (big) fin.resolutionFactor = [2, 2]; // solo la vista previa; el render sale completo
    fin.time = 0;
    return fin;
}
// a: {src, clips: [{from, to, title, reason, pieces: [[from, to]]}], format: "same" | "v" | "q"}
function clp_build(a) {
    app.beginUndoGroup("Captionation: clips");
    try {
        var it = clp_byId(a.src.id), i, j, L;
        if (!it) throw new Error("Ya no encuentro el video o la composicion.");
        var root = null; try { root = sb_folder("Captionation", null); } catch (eF) {}
        var fol = app.project.items.addFolder("Clips - " + clp_clean(a.src.name)); if (root) fol.parentFolder = root;
        var src = it instanceof CompItem ? it : clp_wrap(it);
        if (src !== it) src.parentFolder = fol;
        var W = src.width, H = src.height;
        if (a.format == "v") { W = 1080; H = 1920; } else if (a.format == "q") { W = 1080; H = 1080; }
        var done = [], base = null, ex = clp_hasExpr(src), flatN = 0;
        for (i = 0; i < a.clips.length; i++) {
            var k = a.clips[i], nm = "Clip " + (i + 1) + " - " + clp_clean(k.title), fin = null, cuts = [], fd = src.frameDuration, total = 0;
            if (!ex) fin = clp_flat(src, k, nm, W, H);
            if (fin) { fin.parentFolder = fol; flatN++; }
            else {
            for (var p = 0; p < k.parts.length; p++) { // gancho, contexto, desarrollo: cada parte es un duplicado editable
                var q = k.parts[p], d = clp_cut(src, q.from, q.to), ps = [], n0 = Math.round(d.duration / fd);
                d.parentFolder = fol;
                d.name = nm + (q.label ? " (" + q.label + ")" : "");
                if (q.pieces && q.pieces.length) for (j = 0; j < q.pieces.length; j++) {
                    var f0 = Math.max(0, Math.floor((q.pieces[j][0] - q.from) / fd + 0.01)), f1 = Math.min(n0, Math.ceil((q.pieces[j][1] - q.from) / fd - 0.01));
                    if (f1 - f0 > 1) ps.push([f0, f1 - f0]);
                }
                if (!ps.length) ps.push([0, n0]);
                for (j = 0; j < ps.length; j++) total += ps[j][1];
                cuts.push({ comp: d, ps: ps, label: q.label });
            }
            if (cuts.length == 1 && cuts[0].ps.length == 1 && cuts[0].ps[0][0] == 0 && !cuts[0].label) { fin = cuts[0].comp; fin.name = nm; }
            else {
                if (cuts.length == 1 && !cuts[0].label) cuts[0].comp.name = nm + " (base)";
                fin = app.project.items.addComp(nm, src.width, src.height, src.pixelAspect, total * fd, src.frameRate);
                fin.parentFolder = fol;
                var at = 0, LAB = { gancho: 13, contexto: 2, cierre: 10 };
                for (p = 0; p < cuts.length; p++) for (j = 0; j < cuts[p].ps.length; j++) {
                    L = fin.layers.add(cuts[p].comp);
                    L.startTime = (at - cuts[p].ps[j][0]) * fd; L.inPoint = at * fd; L.outPoint = (at + cuts[p].ps[j][1]) * fd;
                    L.label = LAB[cuts[p].label] || (j % 2 ? 9 : 11);
                    if (j == 0 && cuts[p].label) fin.markerProperty.setValueAtTime(at * fd, new MarkerValue(cuts[p].label.toUpperCase()));
                    at += cuts[p].ps[j][1];
                }
            }
            if (W != fin.width || H != fin.height) { // reencuadre centrado: se puede mover la capa
                var inner = fin; inner.name = nm + " (original)";
                fin = app.project.items.addComp(nm, W, H, 1, inner.duration, inner.frameRate);
                fin.parentFolder = fol;
                L = fin.layers.add(inner);
                var s = Math.max(W / inner.width, H / inner.height) * 100;
                L.property("ADBE Transform Group").property("ADBE Scale").setValue([s, s]);
            }
            }
            var mv = new MarkerValue(k.title); mv.duration = 0; if (k.reason) mv.chapter = "";
            mv.comment = k.title + (k.reason ? " - " + k.reason : "");
            if (fin.markerProperty.numKeys && Math.abs(fin.markerProperty.keyTime(1)) < 0.001) mv.comment = fin.markerProperty.keyValue(1).comment + " | " + mv.comment;
            fin.markerProperty.setValueAtTime(0, mv);
            done.push(fin);
        }
        // todos los clips seguidos, para verlos de corrido
        var T = 0;
        for (i = 0; i < done.length; i++) T += done[i].duration;
        if (!a.all) { done[0].openInViewer(); app.endUndoGroup(); return "ok:" + done.length + "|" + T.toFixed(2) + "|" + fol.name + "|" + flatN; }
        T = 0;
        for (i = 0; i < done.length; i++) T += done[i].duration;
        var all = app.project.items.addComp("Mejores momentos - " + clp_clean(a.src.name), W, H, 1, Math.min(10800, T), src.frameRate);
        all.parentFolder = fol;
        T = 0;
        for (i = 0; i < done.length; i++) {
            if (T >= 10800) break;
            L = all.layers.add(done[i]);
            L.startTime = T;
            L.label = i % 2 ? 9 : 11;
            all.markerProperty.setValueAtTime(T, new MarkerValue((i + 1) + ". " + a.clips[i].title));
            T += done[i].duration;
        }
        all.openInViewer();
        app.endUndoGroup();
        return "ok:" + done.length + "|" + T.toFixed(2) + "|" + fol.name + "|" + flatN;
    } catch (e) { app.endUndoGroup(); return "err:" + e.toString() + (e.line ? " (linea " + e.line + ")" : ""); }
}
