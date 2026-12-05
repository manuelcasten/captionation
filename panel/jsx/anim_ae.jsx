// Captionation - pestana "Animaciones" (After Effects, ExtendScript ES3). Codigo propio.
// Reglas:
//  - Todos los tiempos internos van en SEGUNDOS.
//  - Nunca se ponen fotogramas clave en las transformaciones del usuario: lo que se agrega a sus capas son
//    efectos, animadores de texto y mascaras con prefijo "CPT <anim>", o nulos/capas nuevas. Asi se puede quitar limpio.
//  - Cada capa tocada o creada guarda en su comentario: {cpt:anim,grupo,semilla,t0,padreOriginal}
var CPT_TAG = "✦ ";

// ---------------------------------------------------------------- utilidades
function cpt_comp() { var c = app.project ? app.project.activeItem : null; return (c && c instanceof CompItem) ? c : null; }
function cpt_rng(seed) {
    var s = Math.abs(Math.floor(seed)) % 2147483646 + 1;
    for (var i = 0; i < 3; i++) s = (s * 16807) % 2147483647;
    return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function cpt_hex(h) {
    var n = parseInt(String(h || "#ffffff").replace("#", ""), 16);
    if (isNaN(n)) n = 0xffffff;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function cpt_mix(a, b, f) { return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; }
// claves: [[t, v], ...]; modo "hold" o [influenciaEntrada, influenciaSalida]
function cpt_keys(p, list, mode) {
    var i, k;
    for (i = 0; i < list.length; i++) p.setValueAtTime(list[i][0], list[i][1]);
    for (i = 0; i < list.length; i++) {
        k = p.nearestKeyIndex(list[i][0]);
        if (mode == "hold") { p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD); continue; }
        if (!mode) continue;
        for (var n = 1; n <= 3; n++) {
            try {
                var a = [], b = [];
                for (var j = 0; j < n; j++) { a.push(new KeyframeEase(0, mode[0])); b.push(new KeyframeEase(0, mode[1])); }
                p.setTemporalEaseAtKey(k, a, b);
                break;
            } catch (e) {}
        }
    }
}
function cpt_tr(L, name) { return L.property("ADBE Transform Group").property("ADBE " + name); }

// ---- metadatos en el comentario
function cpt_metas(L) { // una capa puede llevar varias animaciones
    var out = [], re = /\{cpt:([a-z0-9]+),(\d+),(\d+),([\-\d.]+),(\d*)\}/g, m, txt = String(L.comment || "");
    while ((m = re.exec(txt)) !== null) out.push({ name: m[1], gid: m[2], seed: Number(m[3]), t0: Number(m[4]), parent: m[5] });
    return out;
}
function cpt_meta(L, gid) { // la de ese grupo, o la ultima
    var a = cpt_metas(L);
    if (gid === undefined) return a.length ? a[a.length - 1] : null;
    for (var i = 0; i < a.length; i++) if (a[i].gid == gid) return a[i];
    return null;
}
function cpt_unmark(L, gid) { L.comment = String(L.comment || "").replace(new RegExp("\\s*\\{cpo:" + gid + ":[^}]*\\}", "g"), "").replace(new RegExp("\\s*\\{cpt:[a-z0-9]+," + gid + ",[^}]*\\}", "g"), ""); }
function cpt_mark(X, L) {
    if (cpt_meta(L, X.gid)) return;
    L.comment = (L.comment ? L.comment + " " : "") + "{cpt:" + X.name + "," + X.gid + "," + X.seed + "," + X.t0.toFixed(5) + ",}";
}
function cpt_created(X, L) { L.comment = "{cpt:" + X.name + "," + X.gid + "," + X.seed + "," + X.t0.toFixed(5) + ",}"; X.made.push(L); return L; }
function cpt_isMade(L) { return L.name.indexOf(CPT_TAG) === 0; }

// ---- geometria (en la composicion; respeta padres, escala y rotacion)
function cpt_toComp(L, pt, t) {
    var x = pt[0], y = pt[1], cur = L, guard = 0;
    while (cur && guard++ < 20) {
        var a = cpt_tr(cur, "Anchor Point").valueAtTime(t, false), s = cpt_tr(cur, "Scale").valueAtTime(t, false), px, py;
        var pos = cpt_tr(cur, "Position");
        if (pos.dimensionsSeparated) { px = cpt_tr(cur, "Position_0").valueAtTime(t, false); py = cpt_tr(cur, "Position_1").valueAtTime(t, false); }
        else { var pv = pos.valueAtTime(t, false); px = pv[0]; py = pv[1]; }
        var r = cpt_tr(cur, "Rotate Z").valueAtTime(t, false) * Math.PI / 180;
        var dx = (x - a[0]) * s[0] / 100, dy = (y - a[1]) * s[1] / 100;
        x = px + dx * Math.cos(r) - dy * Math.sin(r);
        y = py + dx * Math.sin(r) + dy * Math.cos(r);
        cur = cur.parent;
    }
    return [x, y];
}
function cpt_rect(L, t) {
    var r = L.sourceRectAtTime(t, false);
    if (r.width < 1 || r.height < 1) r = { left: 0, top: 0, width: L.width || 100, height: L.height || 100 };
    return r;
}
function cpt_bounds(L, t) {
    var r = cpt_rect(L, t), p = [[r.left, r.top], [r.left + r.width, r.top], [r.left, r.top + r.height], [r.left + r.width, r.top + r.height]];
    var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (var i = 0; i < 4; i++) {
        var q = cpt_toComp(L, p[i], t);
        x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
function cpt_union(X) {
    if (!X.sel.length) { var W = X.c.width, H = X.c.height; return { x: W * 0.3, y: H * 0.4, w: W * 0.4, h: H * 0.2, cx: W / 2, cy: H / 2 }; }
    var u = null;
    for (var i = 0; i < X.sel.length; i++) {
        var b = cpt_bounds(X.sel[i], X.t0);
        if (!u) u = { x: b.x, y: b.y, x1: b.x + b.w, y1: b.y + b.h };
        else { u.x = Math.min(u.x, b.x); u.y = Math.min(u.y, b.y); u.x1 = Math.max(u.x1, b.x + b.w); u.y1 = Math.max(u.y1, b.y + b.h); }
    }
    return { x: u.x, y: u.y, w: u.x1 - u.x, h: u.y1 - u.y, cx: (u.x + u.x1) / 2, cy: (u.y + u.y1) / 2 };
}

// ---- efectos (siempre por indice: los nombres cambian con el idioma)
function cpt_fx(L, match, label, vals) {
    var par = L.property("ADBE Effect Parade"), f = par.addProperty(match);
    f.name = label;
    f = par.property(label);
    for (var k in vals) if (vals.hasOwnProperty(k)) f.property(Number(k)).setValue(vals[k]);
    return par.property(label);
}
// halo de color fiable en 8 bits y sobre fondos claros: sombra sin distancia, muy suave
function cpt_halo(X, L, label, soft, keys) {
    var f = cpt_fx(L, "ADBE Drop Shadow", "CPT " + X.name + " " + label, { 1: X.col, 2: 0, 4: 0, 5: soft });
    cpt_keys(f.property(2), keys, [40, 60]);
}
// animador de texto con un selector. props: {matchName: valor}; opt: {based, start:[claves], mode, random, smooth, shape}
function cpt_anim(X, L, label, props, opt) {
    var nm = "CPT " + X.name + " " + label, root = L.property("ADBE Text Properties").property("ADBE Text Animators");
    root.addProperty("ADBE Text Animator").name = nm;
    for (var k in props) if (props.hasOwnProperty(k)) {
        root.property(nm).property("ADBE Text Animator Properties").addProperty(k);
        root.property(nm).property("ADBE Text Animator Properties").property(k).setValue(props[k]);
    }
    root.property(nm).property("ADBE Text Selectors").addProperty("ADBE Text Selector");
    var s = root.property(nm).property("ADBE Text Selectors").property(1), adv = s.property("ADBE Text Range Advanced");
    if (opt.based) adv.property("ADBE Text Range Type2").setValue(opt.based); // 1 caracteres, 3 palabras, 4 lineas
    if (opt.shape) adv.property("ADBE Text Range Shape").setValue(opt.shape);
    if (opt.smooth !== undefined) { try { adv.property("ADBE Text Selector Smoothness").setValue(opt.smooth); } catch (e) {} }
    if (opt.random) adv.property("ADBE Text Randomize Order").setValue(1);
    if (opt.start) cpt_keys(s.property("ADBE Text Percent Start"), opt.start, opt.mode);
    if (opt.amount) cpt_keys(adv.property("ADBE Text Selector Max Amount"), opt.amount, opt.mode);
    return nm;
}
function cpt_isText(L) { return L instanceof TextLayer; }
// opacidad sin tocar la de la capa
function cpt_fade(X, L, keys, mode) {
    var f = cpt_fx(L, "ADBE Geometry2", "CPT " + X.name + " opacidad", {});
    cpt_keys(f.property(9), keys, mode);
}

// ---- mascara rectangular (en el espacio de la capa)
function cpt_box(x0, y0, x1, y1) { var s = new Shape(); s.vertices = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; s.closed = true; return s; }
function cpt_round(x0, y0, x1, y1, r) {
    var s = new Shape(), k = r * 0.5523;
    s.vertices = [[x0 + r, y0], [x1 - r, y0], [x1, y0 + r], [x1, y1 - r], [x1 - r, y1], [x0 + r, y1], [x0, y1 - r], [x0, y0 + r]];
    s.outTangents = [[0, 0], [k, 0], [0, 0], [0, k], [0, 0], [-k, 0], [0, 0], [0, -k]];
    s.inTangents = [[-k, 0], [0, 0], [0, -k], [0, 0], [k, 0], [0, 0], [0, k], [0, 0]];
    s.closed = true;
    return s;
}
function cpt_mask(X, L, shape) {
    var m = L.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
    m.name = "CPT " + X.name;
    m.property("ADBE Mask Shape").setValue(shape);
    return m;
}

// ---- capas nuevas
function cpt_shape(X, label, t0, t1) {
    var L = X.c.layers.addShape();
    L.name = CPT_TAG + label;
    cpt_tr(L, "Position").setValue([0, 0]);
    L.inPoint = Math.max(0, t0);
    L.outPoint = Math.max(L.inPoint + X.fd, Math.min(X.c.duration, t1));
    L.motionBlur = true;
    return cpt_created(X, L);
}
function cpt_null(X, label, pos) {
    var L = X.c.layers.addNull(X.c.duration);
    L.name = CPT_TAG + label;
    cpt_tr(L, "Anchor Point").setValue([50, 50]);
    cpt_tr(L, "Position").setValue(pos);
    L.source.name = "Captionation nulo";
    return cpt_created(X, L);
}
// nulo de control con color y grosor editables
function cpt_control(X, label, pos, cols, thick) {
    var L = cpt_null(X, label, pos), par = L.property("ADBE Effect Parade"), i;
    for (i = 0; i < cols.length; i++) { cpt_fx(L, "ADBE Color Control", cols[i][0], { 1: cols[i][1] }); }
    if (thick) cpt_fx(L, "ADBE Slider Control", "Grosor (%)", { 1: 100 });
    return L;
}
function cpt_lit(s) { return '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"'; }
function cpt_ctlRef(ctl, fx) { return "thisComp.layer(" + cpt_lit(ctl.name) + ").effect(" + cpt_lit(fx) + ")(1)"; }
function cpt_uniqueName(X, base) {
    var n = base, i = 2, has = true;
    while (has) { has = false; for (var k = 1; k <= X.c.numLayers; k++) if (X.c.layer(k).name == CPT_TAG + n) { has = true; n = base + " " + (i++); break; } }
    return n;
}

function cpt_path(pts, closed, smooth) {
    var s = new Shape(), n = pts.length, a = [], b = [], i;
    for (i = 0; i < n; i++) {
        if (!smooth || n < 3) { a.push([0, 0]); b.push([0, 0]); continue; }
        var p = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], q = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
        var tx = (q[0] - p[0]) / 6, ty = (q[1] - p[1]) / 6;
        a.push([-tx, -ty]); b.push([tx, ty]);
    }
    s.vertices = pts; s.inTangents = a; s.outTangents = b; s.closed = !!closed;
    return s;
}
// grupo de forma. o: {shapes, stroke, width, fill, trim, taper}
function cpt_group(L, gn, o) {
    var root = L.property("ADBE Root Vectors Group"), i;
    root.addProperty("ADBE Vector Group").name = gn;
    function G() { return root.property(gn).property("ADBE Vectors Group"); }
    for (i = 0; i < o.shapes.length; i++) G().addProperty("ADBE Vector Shape - Group").property("ADBE Vector Shape").setValue(o.shapes[i]);
    if (o.trim) G().addProperty("ADBE Vector Filter - Trim");
    if (o.stroke) {
        G().addProperty("ADBE Vector Graphic - Stroke");
        var st = G().property("ADBE Vector Graphic - Stroke");
        st.property("ADBE Vector Stroke Color").setValue(o.stroke);
        st.property("ADBE Vector Stroke Width").setValue(o.width || 6);
        st.property("ADBE Vector Stroke Line Cap").setValue(2);
        st.property("ADBE Vector Stroke Line Join").setValue(2);
        if (o.taper) {
            var tp = st.property("ADBE Vector Stroke Taper");
            tp.property("ADBE Vector Taper Start Length").setValue(o.taper[0]);
            tp.property("ADBE Vector Taper End Length").setValue(o.taper[1]);
        }
    }
    if (o.fill) { G().addProperty("ADBE Vector Graphic - Fill"); G().property("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(o.fill); }
    return root.property(gn);
}
function cpt_gi(g, m) { return g.property("ADBE Vectors Group").property("ADBE Vector " + m); }
function cpt_gt(g, m) { return g.property("ADBE Vector Transform Group").property("ADBE Vector " + m); }
function cpt_trimEnd(g) { return cpt_gi(g, "Filter - Trim").property("ADBE Vector Trim End"); }
function cpt_trimStart(g) { return cpt_gi(g, "Filter - Trim").property("ADBE Vector Trim Start"); }
function cpt_link(g, ctl, colName, width) {
    var st = cpt_gi(g, "Graphic - Stroke");
    if (st) {
        st.property("ADBE Vector Stroke Color").expression = cpt_ctlRef(ctl, colName);
        if (width) st.property("ADBE Vector Stroke Width").expression = "value*" + cpt_ctlRef(ctl, "Grosor (%)") + "/100";
    }
    var fl = cpt_gi(g, "Graphic - Fill");
    if (fl) fl.property("ADBE Vector Fill Color").expression = cpt_ctlRef(ctl, colName);
}
function cpt_glowShape(X, L, soft) {
    cpt_fx(L, "ADBE Drop Shadow", "CPT " + X.name + " halo", { 1: X.col, 2: 255, 4: 0, 5: soft });
    cpt_fx(L, "ADBE Drop Shadow", "CPT " + X.name + " halo 2", { 1: X.col, 2: 220, 4: 0, 5: soft * 2.4 });
}
function cpt_parentTo(X, L, P) {
    var id = L.parent ? L.parent.id : 0;
    L.parent = P;
    L.comment = String(L.comment || "").replace(new RegExp("(\\{cpt:[a-z0-9]+," + X.gid + ",[^}]*,)\\d*\\}"), "$1" + id + "}");
}

// ---------------------------------------------------------------- quitar
function cpt_clean(L, name) { // quita de una capa del usuario lo de una animacion
    var pre = "CPT " + name, i, g;
    try { g = L.property("ADBE Effect Parade"); for (i = g.numProperties; i >= 1; i--) if (g.property(i).name.indexOf(pre) === 0) g.property(i).remove(); } catch (e1) {}
    try { g = L.property("ADBE Mask Parade"); for (i = g.numProperties; i >= 1; i--) if (g.property(i).name.indexOf(pre) === 0) g.property(i).remove(); } catch (e2) {}
    if (cpt_isText(L)) try { g = L.property("ADBE Text Properties").property("ADBE Text Animators"); for (i = g.numProperties; i >= 1; i--) if (g.property(i).name.indexOf(pre) === 0) g.property(i).remove(); } catch (e3) {}
}
function cpt_removeGroup(c, gid) {
    var i, L, m, now = c.time, users = [];
    for (i = 1; i <= c.numLayers; i++) { L = c.layer(i); m = cpt_meta(L, gid); if (!m) continue;
        if (!cpt_isMade(L)) users.push(L);
        else if (L.nullLayer) {
            if (cpt_tr(L, "Position").expression !== "") cpt_tr(L, "Position").expression = ""; // nulo a su posicion de reposo, para que las capas vuelvan exactas
            var rz = cpt_tr(L, "Rotate Z"), sc = cpt_tr(L, "Scale");
            while (rz.numKeys) rz.removeKey(1); rz.setValue(0);
            while (sc.numKeys) sc.removeKey(1); sc.setValue([100, 100]);
        }
    }
    for (i = 0; i < users.length; i++) {
        L = users[i]; m = cpt_meta(L, gid);
        if (m.parent !== "") {
            // el nulo esta en reposo al final de la comp: ahi el cambio de padre devuelve la posicion exacta
            c.time = Math.max(0, c.duration - c.frameDuration);
            var P = null;
            if (m.parent != "0") try { P = app.project.layerByID(Number(m.parent)); } catch (eP) {}
            L.parent = P;
            c.time = now;
        }
        try { if (L.trackMatteLayer && cpt_meta(L.trackMatteLayer, gid)) L.removeTrackMatte(); } catch (eM) {}
        cpt_clean(L, m.name);
        cpt_unmark(L, gid);
    }
    for (i = c.numLayers; i >= 1; i--) { L = c.layer(i); if (cpt_meta(L, gid) && cpt_isMade(L)) { L.locked = false; L.remove(); } }
    return users;
}

// ================================================================ TEXTOS Y CAPAS
// Neon: aparece letra a letra dentro de un halo de color y se enfria hasta su color real

// Parpadeo: tiras finas que barren desde una esquina y el texto sube a destellos
function cpt_flick(X) {
    var dark = cpt_mix(X.col, [0, 0, 0], 0.75);
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, D = X.D, k = X.k, b = cpt_bounds(L, t), n = 6 + Math.floor(X.R() * 4), j;
        var left = X.dir.indexOf("r") < 0, top = X.dir.indexOf("b") < 0;
        var ctl = cpt_control(X, cpt_uniqueName(X, "Control parpadeo"), [b.cx, b.y - 40 * k], [["Color oscuro", dark], ["Color vivo", X.col], ["Color de tiras", X.col]], true);
        var S = cpt_shape(X, "Tiras", t, t + D + 2 * X.fd);
        for (j = 0; j < n; j++) {
            var f = j / (n - 1), y = top ? b.y - b.h * 0.25 + f * b.h * 1.3 : b.y + b.h * 1.25 - f * b.h * 1.3;
            var w = b.w * (0.25 + X.R() * 0.4), x = left ? b.x + f * (b.w - w) * (0.6 + X.R() * 0.4) : b.x + (1 - f * (0.6 + X.R() * 0.4)) * (b.w - w);
            var ts = t + D * 0.6 * f, g = cpt_group(S, "Tira " + (j + 1), { shapes: [cpt_path(left ? [[x, y], [x + w, y]] : [[x + w, y], [x, y]], false, false)], stroke: X.col, width: Math.max(1.5, 8 * k * X.w), trim: true });
            cpt_gi(g, "Graphic - Stroke").property("ADBE Vector Stroke Line Cap").setValue(1);
            cpt_keys(cpt_trimEnd(g), [[ts, 0], [ts + D * 0.22, 100]], [30, 60]);
            cpt_keys(cpt_trimStart(g), [[ts + D * 0.12, 0], [ts + D * 0.34, 100]], [30, 60]);
            cpt_link(g, ctl, "Color de tiras", true);
            if (X.R() > 0.4) cpt_keys(cpt_gt(g, "Group Opacity"), [[ts, 100], [ts + X.fd * 2, 25], [ts + X.fd * 4, 100]], "hold");
        }
        // destellos del texto + degradado oscuro -> vivo
        var keys = [[t, 0]], fr = Math.max(5, Math.round(D / X.fd * 0.7)), s0 = Math.round(fr * 0.35), last = 0;
        for (j = s0; j < fr; j++) { var v = X.R() < 0.4 ? 0 : (X.R() < 0.4 ? 40 : 100); if (v != last) { keys.push([t + j * X.fd, v]); last = v; } }
        keys.push([t + fr * X.fd, 100]);
        if (cpt_isText(L)) {
            var off = (top ? -1 : 1) * b.h * 0.35;
            cpt_anim(X, L, "desliza", { "ADBE Text Position 3D": [0, -off, 0] }, { based: 4, start: [[t + s0 * X.fd, 0], [t + D, 0]], amount: [[t + s0 * X.fd, 100], [t + D, 0]], mode: [80, 20] });
            var fl = cpt_fx(L, "ADBE Fill", "CPT flick color", { 7: 1 });
            fl.property(3).expression = "linear(time," + t.toFixed(4) + "," + (t + D).toFixed(4) + "," + cpt_ctlRef(ctl, "Color oscuro") + "," + cpt_ctlRef(ctl, "Color vivo") + ")";
        }
        cpt_fade(X, L, keys, "hold");
        cpt_mark(X, L);
    }
}
// Caida: cae estirado con desenfoque, se aplasta y rebota
function cpt_drop(X) {
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, D = X.D, r = cpt_rect(L, t), st = 1.5 + X.R() * 0.5, up = X.dir == "b" ? 1 : -1;
        if (cpt_isText(L)) {
            // cada clave del maximo del selector es "cuanto queda" de la caida; pasa a negativo en el rebote
            var am = [[t, 100], [t + D * 0.45, -9 - X.R() * 6], [t + D * 0.68, 4], [t + D, 0]];
            cpt_anim(X, L, "cae", { "ADBE Text Position 3D": [0, up * r.height * 2.2, 0], "ADBE Text Scale 3D": [86, st * 100 + 30, 100], "ADBE Text Blur": [0, 55 * X.k] }, { based: 1, amount: am, mode: [45, 45] });
            cpt_anim(X, L, "aparece", { "ADBE Text Opacity": 0 }, { based: 1, amount: [[t, 100], [t + D * 0.2, 0]], mode: [33, 33] });
        } else {
            var b = cpt_bounds(L, t), N = cpt_null(X, cpt_uniqueName(X, "Caida"), [b.cx, b.y + b.h]);
            cpt_mark(X, L);
            X.c.time = t + D * 3 < X.c.duration ? t + D * 3 : X.c.time;
            cpt_parentTo(X, L, N);
            X.c.time = X.now;
            cpt_keys(cpt_tr(N, "Position"), [[t, [b.cx, b.y + b.h + up * X.c.height * 0.5]], [t + D * 0.42, [b.cx, b.y + b.h]]], [70, 20]);
            cpt_keys(cpt_tr(N, "Scale"), [[t, [85, st * 100]], [t + D * 0.4, [94, 118]], [t + D * 0.55, [110, 84]], [t + D * 0.75, [97, 105]], [t + D, [100, 100]]], [45, 45]);
            L.motionBlur = true; X.c.motionBlur = true;
            cpt_fade(X, L, [[t, 0], [t + D * 0.2, 100]], [33, 33]);
        }
        cpt_mark(X, L);
    }
}
// Estirar: entra alargado en vertical y vuelve a su tamano


// Escritura: se descubre de izquierda a derecha, cortando la letra


// Selector: un cursor arrastra un recuadro de seleccion y el texto se revela dentro
function cpt_eachSel(X, fn) { for (var i = 0; i < X.sel.length; i++) { fn(X.sel[i], X.t0 + i * X.stag, i); cpt_mark(X, X.sel[i]); } }
function cpt_wipeMask(X, L, t, D) {
    var r = cpt_rect(L, t), p = cpt_isText(L) ? r.height * 0.35 : 2, rl = X.dir == "r", x0 = r.left - p, x1 = r.left + r.width + p, y0 = r.top - p, y1 = r.top + r.height + p;
    var m = cpt_mask(X, L, cpt_box(x0, y0, x1, y1));
    cpt_keys(m.property("ADBE Mask Shape"), [[t, rl ? cpt_box(x1 - 1, y0, x1, y1) : cpt_box(x0, y0, x0 + 1, y1)], [t + D, cpt_box(x0, y0, x1, y1)]], [50, 50]);
    cpt_fade(X, L, [[0, 0], [t, 100]], "hold");
}
function cpt_select(X) {
    cpt_eachSel(X, function (L, t) {
        var D = X.D * 1.5, k = X.k, r = cpt_rect(L, t), p = r.height * (cpt_isText(L) ? 0.12 : 0.02);
        cpt_wipeMask(X, L, t, D);
        var rl = X.dir == "r", x0 = r.left - p, x1 = r.left + r.width + p, y0 = r.top - p, y1 = r.top + r.height + p;
        var end = t + D + 0.35;
        var S = cpt_shape(X, "Seleccion", t - 2 * X.fd, end);
        S.parent = L; cpt_tr(S, "Position").setValue([0, 0]); cpt_tr(S, "Anchor Point").setValue([0, 0]); cpt_tr(S, "Scale").setValue([100, 100]); cpt_tr(S, "Rotate Z").setValue(0);
        var sc = Math.max(0.05, Math.abs(cpt_tr(L, "Scale").value[0]) / 100), u = k / sc;
        var A = rl ? cpt_box(x1, y0, x1, y1) : cpt_box(x0, y0, x0, y1), B = cpt_box(x0, y0, x1, y1);
        var gl, hs = 7 * u * X.w, pts = [[0, y0], [0, y1]], j;
        // tiradores en las 4 esquinas (encima), dos se mueven con el cursor
        cpt_group(S, "Tiradores moviles", { shapes: [cpt_box(-hs, y0 - hs, hs, y0 + hs), cpt_box(-hs, y1 - hs, hs, y1 + hs)], fill: [1, 1, 1], stroke: X.col, width: 2 * u });
        cpt_group(S, "Tiradores fijos", { shapes: [cpt_box(-hs, y0 - hs, hs, y0 + hs), cpt_box(-hs, y1 - hs, hs, y1 + hs)], fill: [1, 1, 1], stroke: X.col, width: 2 * u });
        cpt_group(S, "Recuadro", { shapes: [B], stroke: X.col, width: 2.5 * u * X.w, fill: X.col });
        var sr = S.property("ADBE Root Vectors Group"), mv = sr.property("Tiradores moviles"), fx = sr.property("Tiradores fijos");
        gl = sr.property("Recuadro");
        cpt_gt(fx, "Position").setValue([rl ? x1 : x0, 0]);
        cpt_keys(cpt_gt(mv, "Position"), [[t, [rl ? x1 : x0, 0]], [t + D, [rl ? x0 : x1, 0]]], [50, 50]);
        cpt_gi(gl, "Graphic - Fill").property("ADBE Vector Fill Opacity").setValue(22);
        cpt_keys(gl.property("ADBE Vectors Group").property("ADBE Vector Shape - Group").property("ADBE Vector Shape"), [[t, A], [t + D, B]], [50, 50]);
        cpt_keys(cpt_tr(S, "Opacity"), [[t - 2 * X.fd, 0], [t, 100], [end - 6 * X.fd, 100], [end, 0]], null);
        // cursor
        var C = cpt_shape(X, "Cursor de seleccion", t - 6 * X.fd, end);
        C.parent = L; cpt_tr(C, "Anchor Point").setValue([0, 0]); cpt_tr(C, "Rotate Z").setValue(0); cpt_tr(C, "Scale").setValue([100 * u, 100 * u]);
        cpt_cursorArt(C, "arrow", X.col);
        var c0 = [rl ? x1 : x0, y1], c1 = [rl ? x0 : x1, y1];
        cpt_keys(cpt_tr(C, "Position"), [[t - 6 * X.fd, [c0[0] + (rl ? 60 : -60) * u, c0[1] + 80 * u]], [t, c0], [t + D, c1], [end, [c1[0] + (rl ? -40 : 40) * u, c1[1] + 60 * u]]], [50, 50]);
        cpt_keys(cpt_tr(C, "Opacity"), [[end - 5 * X.fd, 100], [end, 0]], null);
        if (X.label) {
            var T = X.c.layers.addText(X.label);
            T.name = CPT_TAG + "Nombre"; cpt_created(X, T);
            var td = T.property("ADBE Text Properties").property("ADBE Text Document"), d = td.value;
            d.resetCharStyle(); d.fontSize = 22; d.fillColor = [1, 1, 1]; d.applyFill = true; d.applyStroke = false; d.justification = ParagraphJustification.LEFT_JUSTIFY; td.setValue(d);
            T.parent = C; cpt_tr(T, "Position").setValue([34, 62]); cpt_tr(T, "Anchor Point").setValue([0, 0]); cpt_tr(T, "Scale").setValue([100, 100]); cpt_tr(T, "Rotate Z").setValue(0);
            var tr = cpt_rect(T, t);
            cpt_group(C, "Etiqueta", { shapes: [cpt_round(34 + tr.left - 9, 62 + tr.top - 7, 34 + tr.left + tr.width + 9, 62 + tr.top + tr.height + 7, 5)], fill: X.col });
            T.inPoint = C.inPoint; T.outPoint = C.outPoint;
            cpt_keys(cpt_tr(T, "Opacity"), [[end - 5 * X.fd, 100], [end, 0]], null);
        }
    });
}
// Caja: un rectangulo tapa cada palabra, parpadea y la descubre

// rectangulo de cada palabra en el espacio de la capa (mide con una copia temporal)
function cpt_wordRects(X, L, t) {
    var out = [], tmp = L.duplicate(), p = tmp.property("ADBE Text Properties").property("ADBE Text Document"), i, j;
    tmp.enabled = true;
    while (p.numKeys) p.removeKey(1);
    try { if (p.expressionEnabled) p.expression = ""; } catch (e) {}
    var an = tmp.property("ADBE Text Properties").property("ADBE Text Animators");
    for (i = an.numProperties; i >= 1; i--) an.property(i).remove();
    var base = L.property("ADBE Text Properties").property("ADBE Text Document").valueAtTime(t, false), full = base.text;
    function measure(s) { var d = p.value; d.text = s; p.setValue(d); return tmp.sourceRectAtTime(t, false); }
    var d0 = p.value; d0.justification = ParagraphJustification.LEFT_JUSTIFY; p.setValue(d0);
    var left = measure(full), lines = full.split(/\r\n|\r|\n|\u0003/);
    var just = base.justification, whole = cpt_rect(L, t);
    // alto de renglon real (interlineado), no el de la tinta: las letras que bajan (g, p) lo falseaban
    var lh = 0, fs0 = base.fontSize, many = lines.length > 1, top0 = whole.top;
    if (many) {
        try { lh = base.autoLeading ? fs0 * 1.2 : base.leading; } catch (eL) { lh = fs0 * 1.2; }
        if (!(lh > 0)) lh = fs0 * 1.2;
        var box = false; try { box = base.boxText; } catch (eB) {}
        top0 = box ? whole.top : -fs0 * 0.76;
    }
    for (i = 0; i < lines.length; i++) {
        var lr = measure(lines[i] || " "), re = /\S+/g, m;
        var x0 = whole.left;
        if (just == ParagraphJustification.CENTER_JUSTIFY) x0 = whole.left + (whole.width - lr.width) / 2;
        else if (just == ParagraphJustification.RIGHT_JUSTIFY) x0 = whole.left + whole.width - lr.width;
        while ((m = re.exec(lines[i])) !== null) {
            var a = m.index ? measure(lines[i].substring(0, m.index) + m[0].charAt(0)) : null, c1 = measure(m[0].charAt(0)), b = measure(lines[i].substring(0, m.index + m[0].length));
            var sx = a ? a.left + a.width - c1.width : lr.left;
            var ex = b.left + b.width;
            out.push({ x: x0 + sx - lr.left, w: ex - sx, y: many ? top0 + i * lh : whole.top, h: many ? fs0 * 0.98 : whole.height });
        }
    }
    tmp.remove();
    return out;
}
// Recorte: dos textos encimados; el de abajo recorta al de arriba dejando un borde transparente

// Pixel: rejilla de cuadros como mate. Azar o en una direccion, con cuadros de color que se adelantan

// Capturas: abanico con esquinas redondeadas y una linea de luz que las revela
function cpt_shots(X) {
    var fanK = !X.kind || X.kind == "fan"; if (fanK) { X.sel = X.sel.slice(0); X.sel.sort(function (p, q) { return q.index - p.index; }); } // la de mas arriba es la grande
    var u = cpt_union(X), n = X.sel.length, i, sgn = X.dir == "r" ? -1 : 1, rest = Math.max(0, X.c.duration - X.fd);
    var C = cpt_null(X, cpt_uniqueName(X, "Control capturas"), [u.cx, u.cy]);
    // acomodo: donde termina cada una
    var lay = X.kind || "fan", mw = 0, mh = 0, B = [], T = [], z = 1, Z = [], big = Math.min(X.c.width, X.c.height) * 0.46 * X.sc;
    for (i = 0; i < n; i++) { B.push(cpt_bounds(X.sel[i], X.t0)); mw = Math.max(mw, B[i].w); mh = Math.max(mh, B[i].h); }
    for (i = 0; i < n; i++) {
        var f = n > 1 ? i / (n - 1) - 0.5 : 0, an = -Math.PI / 2 + i / n * Math.PI * 2;
        if (lay == "row") T.push([f * (n - 1) * mw * 1.06, 0, 0]);
        else if (lay == "col") T.push([0, f * (n - 1) * mh * 1.06, 0]);
        else if (lay == "stack") T.push([f * mw * 0.06, f * mh * 0.06, f * 10 + (X.R() - 0.5) * 8]);
        else if (lay == "stairs") T.push([f * (n - 1) * mw * 0.45, f * (n - 1) * mh * 0.4, 0]);
        else if (lay == "arch") T.push([f * (n - 1) * mw * 0.8, f * f * mh * 1.2 - mh * 0.15, f * 36]);
        else if (lay == "circle") { var rr = Math.max(mw, mh) * Math.max(0.75, n * 0.24); T.push([Math.cos(an) * rr, Math.sin(an) * rr, 0]); }
        else if (fanK) { var fc = n > 1 ? i / (n - 1) : 1, sz = big * (n > 1 ? 0.4 + 0.6 * Math.pow(fc, 1.15) : 1); Z.push(sz / Math.max(B[i].w, B[i].h)); T.push(n > 1 ? [sgn * big * (-0.62 + 1.05 * Math.pow(fc, 0.85)), big * (-0.95 + 1.55 * Math.pow(fc, 1.25)), sgn * (-13 + 30 * fc)] : [0, 0, sgn * 8]); }
        else T.push(null);
    }
    if (T[0]) { // que quepa en el cuadro
        var hx = 0, hy = 0, xs = [], ys = []; for (i = 0; i < n; i++) { var qw = Z[i] ? B[i].w * Z[i] : mw, qh = Z[i] ? B[i].h * Z[i] : mh, qc = Math.abs(Math.cos(T[i][2] * Math.PI / 180)), qs = Math.abs(Math.sin(T[i][2] * Math.PI / 180)); var ax = (qw * qc + qh * qs) / 2, ay = (qw * qs + qh * qc) / 2; xs.push(T[i][0] - ax, T[i][0] + ax); ys.push(T[i][1] - ay, T[i][1] + ay); }
        var x0 = Math.min.apply(null, xs), x9 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y9 = Math.max.apply(null, ys); hx = (x9 - x0) / 2; hy = (y9 - y0) / 2;
        if (fanK) for (i = 0; i < n; i++) { T[i][0] -= (x0 + x9) / 2; T[i][1] -= (y0 + y9) / 2; } else { hx = Math.max(-x0, x9); hy = Math.max(-y0, y9); }
        var cx0 = X.c.width / 2, cy0 = X.c.height / 2; z = Math.min(1, cx0 * 0.9 / hx, cy0 * 0.9 / hy); cpt_tr(C, "Position").setValue([cx0, cy0]);
    }
    var ways = { trazo: 1, recta: 1, curva: 1, arriba: 1, abajo: 1, zoom: 1 }, way = ways[X.path] ? X.path : (fanK ? "trazo" : "recta"), zBase = z;
    for (i = 0; i < n; i++) {
        var L = X.sel[i], t = X.t0 + (way == "trazo" ? X.D * 0.35 : 0) + i * Math.max(X.stag, X.fd * 3), D = X.D, b = cpt_bounds(L, t), r = cpt_rect(L, t), lc = [r.left + r.width / 2, r.top + r.height / 2];
        var N = cpt_null(X, cpt_uniqueName(X, "Captura"), [b.cx, b.cy]);
        N.parent = C;
        cpt_mark(X, L);
        cpt_parentTo(X, L, N);
        var fan = (n > 1 ? (i / (n - 1) - 0.5) * 2 : 0) * (7 + X.R() * 5) + (X.R() - 0.5) * 3, rad = Math.min(r.width, r.height) * 0.09;
        if (Z[i]) z = zBase * Z[i];
        // marco redondeado + barrido
        var m = cpt_mask(X, L, cpt_round(r.left, r.top, r.left + r.width, r.top + r.height, rad));
        if (way != "trazo") {
        var ms = cpt_mask(X, L, cpt_box(r.left, r.top, r.left + r.width, r.top + r.height));
        ms.maskMode = MaskMode.INTERSECT;
        var A = sgn > 0 ? cpt_box(r.left, r.top, r.left + 1, r.top + r.height) : cpt_box(r.left + r.width - 1, r.top, r.left + r.width, r.top + r.height);
        cpt_keys(ms.property("ADBE Mask Shape"), [[t, A], [t + D * 0.6, cpt_box(r.left, r.top, r.left + r.width, r.top + r.height)]], [60, 30]);
        } else cpt_halo(X, L, "luz", 60 * X.k, [[t, 255], [t + D * 0.5, 230], [t + D * 1.8, 0]]);
        cpt_fade(X, L, [[0, 0], [t, 100]], "hold"); // invisible antes de entrar
        // linea de luz que dibuja el contorno (justo encima de su imagen)
        var S = cpt_shape(X, "Luz captura", t, t + D * 1.6);
        S.parent = L; cpt_tr(S, "Position").setValue([0, 0]); cpt_tr(S, "Anchor Point").setValue([0, 0]); cpt_tr(S, "Scale").setValue([100, 100]); cpt_tr(S, "Rotate Z").setValue(0);
        var wd = Math.max(r.width, r.height) * 0.014 * X.w, g = cpt_group(S, "Contorno", { shapes: [cpt_round(r.left, r.top, r.left + r.width, r.top + r.height, rad)], stroke: X.col, width: wd, trim: true });
        cpt_keys(cpt_trimEnd(g), [[t, 0], [t + D * 0.9, 100]], [50, 40]);
        cpt_keys(cpt_trimStart(g), [[t + D * 0.45, 0], [t + D * 1.5, 100]], [50, 40]);
        if (fanK) { var bd = cpt_shape(X, "Borde captura", way == "trazo" ? t : t + D * 0.6, X.c.duration); bd.parent = L; cpt_tr(bd, "Position").setValue([0, 0]); cpt_tr(bd, "Scale").setValue([100, 100]); cpt_tr(bd, "Rotate Z").setValue(0); cpt_group(bd, "Borde", { shapes: [cpt_round(r.left, r.top, r.left + r.width, r.top + r.height, rad)], stroke: [1, 1, 1], width: Math.max(r.width, r.height) * 0.016 }); bd.moveBefore(L); }
        var xl = sgn > 0 ? r.left : r.left + r.width, xr = sgn > 0 ? r.left + r.width : r.left;
        if (way != "trazo") {
        var g2 = cpt_group(S, "Barra", { shapes: [cpt_path([[0, r.top], [0, r.top + r.height]], false, false)], stroke: X.col, width: wd * 1.4 });
        cpt_keys(cpt_gt(g2, "Position"), [[t, [xl, 0]], [t + D * 0.6, [xr, 0]]], [60, 30]);
        cpt_keys(cpt_gt(g2, "Group Opacity"), [[t, 100], [t + D * 0.55, 100], [t + D * 0.7, 0]], null);
        }
        S.moveBefore(L);
        cpt_fx(S, "ADBE Drop Shadow", "CPT shots halo", { 1: X.col, 2: 220, 4: 0, 5: 40 * X.k });
        S.motionBlur = false;
        // entrada (en el nulo: no se toca la transformacion de la captura)
        var pn = cpt_tr(N, "Position"), p0 = pn.value;
        var e1 = T[i] ? [T[i][0] * zBase + 50, T[i][1] * zBase + 50] : [p0[0], p0[1]], e0, zs = 100 * z; // 50 = ancla del nulo
        fan = T[i] ? T[i][2] : 0;
        if (way == "arriba") e0 = [e1[0], e1[1] - b.h * 0.8]; else if (way == "abajo") e0 = [e1[0], e1[1] + b.h * 0.8]; else if (way == "zoom" || way == "trazo") e0 = e1; else if (way == "curva") e0 = [e1[0] - sgn * b.w * 1.1, e1[1] + b.h * 0.7]; else e0 = [e1[0] - sgn * b.w * 0.45, e1[1] + b.h * 0.1];
        cpt_keys(pn, way == "zoom" || way == "trazo" ? [[t, e1], [t + D, e1]] : [[t, e0], [t + D, e1]], [80, 20]);
        if (way == "curva") { try { pn.setSpatialTangentsAtKey(1, [0, 0, 0], [0, -b.h * 0.9, 0]); pn.setSpatialTangentsAtKey(2, [-sgn * b.w * 0.6, -b.h * 0.25, 0], [0, 0, 0]); } catch (eT) {} }
        cpt_keys(cpt_tr(N, "Rotate Z"), [[t, way == "zoom" ? fan : fan - sgn * (way == "trazo" ? 24 : 14)], [t + D, fan]], [80, 20]);
        if (way == "trazo") cpt_keys(cpt_tr(N, "Scale"), [[t, [0, 0]], [t + D * 0.45, [zs * 1.07, zs * 1.07]], [t + D * 0.9, [zs, zs]]], [50, 50]);
        else cpt_keys(cpt_tr(N, "Scale"), [[t, [(way == "zoom" ? 40 : 80) * z, (way == "zoom" ? 40 : 80) * z]], [t + D, [zs, zs]]], [80, 20]);
    }
    if (way == "trazo") { // el trazo que las va encendiendo y las chispas del final, colgados del nulo
        var cp = cpt_tr(C, "Position").value, Q = [], ts = X.t0, td = X.D * 0.6 + n * Math.max(X.stag, X.fd * 3), bw = big;
        for (i = 0; i < n; i++) Q.push(T[i] ? [cp[0] + T[i][0] * zBase, cp[1] + T[i][1] * zBase] : [B[i].cx, B[i].cy]);
        var q0 = Q[0], q1 = Q[n - 1], sty = Math.floor(X.R() * 3), pts = sty == 0 ? [[q0[0] - sgn * bw * 0.75, q0[1] + bw * 0.15], [q0[0] - sgn * bw * 0.1, q0[1] - bw * 0.22]] : (sty == 1 ? [[q0[0] - sgn * bw * 0.5, q0[1] - bw * 0.9], [q0[0] - sgn * bw * 0.35, q0[1] - bw * 0.2], [q0[0], q0[1] - bw * 0.05]] : [[q0[0] + sgn * bw * 0.4, q0[1] - bw * 0.7], [q0[0] - sgn * bw * 0.3, q0[1] - bw * 0.45], [q0[0] - sgn * bw * 0.25, q0[1] - bw * 0.02]]);
        for (i = n > 2 ? 1 : 0; i < n - 1; i++) pts.push([Q[i][0] + sgn * bw * 0.16, Q[i][1] - bw * 0.08]);
        pts.push([q1[0] + sgn * bw * 0.12, q1[1] - bw * 0.1]); pts.push([q1[0] + sgn * bw * 0.1, q1[1] + bw * 0.5]);
        var tr = cpt_shape(X, "Trazo capturas", ts, ts + td * 1.9), tg = cpt_group(tr, "Trazo", { shapes: [cpt_path(pts, false, true)], stroke: cpt_mix(X.col, [1, 1, 1], 0.35), width: 17 * X.k * X.w, trim: true, taper: [92, 4] });
        cpt_keys(cpt_trimEnd(tg), [[ts, 0], [ts + td, 100]], [45, 55]); cpt_keys(cpt_trimStart(tg), [[ts + td * 0.3, 0], [ts + td * 1.3, 100]], [45, 55]);
        cpt_glowShape(X, tr, 34 * X.k); tr.parent = C;
        var sp2 = cpt_shape(X, "Chispas capturas", ts + td * 0.8, ts + td * 2.2), e = [q1[0] + sgn * bw * 0.1, q1[1] + bw * 0.46];
        for (i = 0; i < 5; i++) { var an2 = Math.PI / 2 - sgn * 0.25 + (i - 2) * 0.5 + (X.R() - 0.5) * 0.2, g1 = bw * (0.06 + X.R() * 0.05), l1 = bw * (0.13 + X.R() * 0.16), c2 = Math.cos(an2), s2 = Math.sin(an2), t5 = ts + td * 0.82 + X.R() * X.D * 0.15, gg = cpt_group(sp2, "Chispa " + (i + 1), { shapes: [cpt_path([[e[0] + c2 * g1, e[1] + s2 * g1], [e[0] + c2 * (g1 + l1), e[1] + s2 * (g1 + l1)]], false, false)], stroke: cpt_mix(X.col, [1, 1, 1], 0.35), width: 9 * X.k * X.w, trim: true, taper: [40, 10] });
            cpt_keys(cpt_trimEnd(gg), [[t5, 0], [t5 + X.D * 0.45, 100]], [25, 75]); cpt_keys(cpt_trimStart(gg), [[t5 + X.D * 0.25, 0], [t5 + X.D * 0.8, 100]], [25, 75]); }
        cpt_glowShape(X, sp2, 22 * X.k); sp2.parent = C;
        try { tr.moveToBeginning(); sp2.moveToBeginning(); C.moveToBeginning(); } catch (eM) {}
    }
    // al quitar, el abanico vuelve a 0: la clave final al cierre de la comp no hace falta, se restaura el giro
}

// ================================================================ TRAZOS
// recorrido de A a B; tipo -> puntos
var CPT_PATHS = ["barrido", "arco", "ola", "diagonal", "lazo", "ruta", "serpiente", "u", "espiral", "ese"];
function cpt_route(type, A, B, R) {
    var dx = B[0] - A[0], dy = B[1] - A[1], d = Math.sqrt(dx * dx + dy * dy) || 1, ux = dx / d, uy = dy / d, nx = -uy, ny = ux, s = R() > 0.5 ? 1 : -1, pts = [], i, n;
    function P(f, o) { return [A[0] + dx * f + nx * o * d * s, A[1] + dy * f + ny * o * d * s]; }
    if (type == "diagonal") return cpt_path([A, B], false, false);
    if (type == "barrido") return cpt_path([A, P(0.35, 0.10), P(0.75, 0.07), B], false, true);
    if (type == "arco") return cpt_path([A, P(0.2, 0.26), P(0.5, 0.36), P(0.8, 0.26), B], false, true);
    if (type == "ruta") return cpt_path([A, P(0.3, 0), P(0.3, 0.28), P(0.7, 0.28), P(0.7, 0), B], false, false);
    if (type == "u") return cpt_path([A, P(0.02, 0.35), P(0.2, 0.52), P(0.8, 0.52), P(0.98, 0.35), B], false, true);
    if (type == "lazo") {
        pts = [A, P(0.28, 0.03)];
        for (i = 0; i <= 8; i++) { var a = -Math.PI / 2 + i / 8 * Math.PI * 2; pts.push(P(0.5 + Math.cos(a) * 0.14, 0.16 + Math.sin(a) * 0.14)); }
        pts.push(P(0.75, 0.04), B);
        return cpt_path(pts, false, true);
    }
    if (type == "espiral") {
        for (i = 0, n = 26; i <= n; i++) { var f = i / n, q = f * Math.PI * 4, rr = (1 - f) * 0.42; pts.push([B[0] - (ux * Math.cos(q) + nx * s * Math.sin(q)) * rr * d, B[1] - (uy * Math.cos(q) + ny * s * Math.sin(q)) * rr * d]); }
        pts[0] = [B[0] - ux * 0.42 * d, B[1] - uy * 0.42 * d]; pts.unshift(A);
        return cpt_path(pts, false, true);
    }
    var waves = type == "serpiente" ? 3 : (type == "ese" ? 1 : 1.5), amp = type == "serpiente" ? 0.1 : 0.2;
    for (i = 0, n = 18; i <= n; i++) pts.push(P(i / n, Math.sin(i / n * Math.PI * 2 * waves) * amp * (i == 0 || i == n ? 0 : 1)));
    return cpt_path(pts, false, true);
}
// cometa: trazo afilado que recorre el camino

// Trazos: cometas que llegan a cada capa seleccionada justo cuando aparece

// Estela: un cometa que cruza la pantalla

// Lineas: haces rectos que cruzan detras de lo seleccionado

// Arcos: curvas de luz que pasan sobre las capturas


// ================================================================ ELEMENTOS
function cpt_at(X) { var u = cpt_union(X); return [u.cx, u.cy]; }
function cpt_el(X, label, len, at) { var L = cpt_shape(X, label, X.t0, X.t0 + len); cpt_tr(L, "Position").setValue(at || cpt_at(X)); return L; }
function cpt_circlePts(r, n, wob, R) { var p = []; for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2, q = r * (1 + (wob ? (R() - 0.5) * wob : 0)); p.push([Math.cos(a) * q, Math.sin(a) * q]); } return p; }
function cpt_pop(X, L, t, D) { cpt_keys(cpt_tr(L, "Scale"), [[t, [0, 0]], [t + D * 0.55, [112, 112]], [t + D * 0.8, [96, 96]], [t + D, [100, 100]]], [45, 60]); }

function cpt_load(X) {
    var k = X.k * 1.4, v = X.kind, D = X.D, L = cpt_el(X, "Carga", D * 4), t = X.t0, w = 190 * k, h = 34 * k;
    cpt_pop(X, L, t, D * 0.8);
    if (v == "bar" || v == "square") {
        var r = v == "bar" ? h : 0, seg = 8, j;
        if (v == "square") for (j = 0; j < seg; j++) {
            var x0 = -w + 8 * k + j * (2 * w - 16 * k) / seg, g0 = cpt_group(L, "Bloque " + j, { shapes: [cpt_box(x0 + 2 * k, -h + 8 * k, x0 + (2 * w - 16 * k) / seg - 2 * k, h - 8 * k)], fill: X.col });
            cpt_keys(cpt_gt(g0, "Group Opacity"), [[t, 0], [t + D * (0.6 + j / seg * 1.8), 100]], "hold");
        } else {
            var g1 = cpt_group(L, "Relleno", { shapes: [cpt_path([[-w + h, 0], [w - h, 0]], false, false)], stroke: X.col, width: h * 1.5, trim: true });
            cpt_keys(cpt_trimEnd(g1), [[t + D * 0.5, 0], [t + D * 1.2, 35 + X.R() * 25], [t + D * 1.5, 62], [t + D * 2.6, 100]], [50, 50]);
        }
        cpt_group(L, "Borde", { shapes: [r ? cpt_round(-w, -h, w, h, h * 0.98) : cpt_box(-w, -h, w, h)], stroke: X.col, width: 4 * k * X.w });
    } else if (v == "ring") {
        var g2 = cpt_group(L, "Anillo", { shapes: [cpt_path(cpt_circlePts(70 * k, 12), true, true)], stroke: X.col, width: 14 * k * X.w, trim: true });
        cpt_keys(cpt_trimEnd(g2), [[t, 0], [t + D * 1.5, 70 + X.R() * 15], [t + D * 3, 100]], [50, 50]);
        cpt_keys(cpt_gt(g2, "Rotation"), [[t, -90], [t + D * 3, 450]], [40, 40]);
        cpt_group(L, "Guia", { shapes: [cpt_path(cpt_circlePts(70 * k, 12), true, true)], stroke: cpt_mix(X.col, [0.5, 0.5, 0.5], 0.75), width: 14 * k * X.w });
    } else {
        var s = 34 * k, sh = v == "x" ? [cpt_path([[-s, -s], [s, s]], false, false), cpt_path([[s, -s], [-s, s]], false, false)]
            : (v == "ex" ? [cpt_path([[0, -s * 1.2], [0, s * 0.35]], false, false), cpt_path([[0, s * 1.1], [0, s * 1.12]], false, false)]
            : [cpt_path([[-s * 0.6, -s * 0.6], [-s * 0.3, -s * 1.15], [s * 0.35, -s * 1.15], [s * 0.6, -s * 0.5], [s * 0.1, 0], [0, s * 0.4]], false, true), cpt_path([[0, s * 1.1], [0, s * 1.12]], false, false)]);
        var g3 = cpt_group(L, "Signo", { shapes: sh, stroke: X.col, width: 16 * k * X.w, trim: true });
        cpt_keys(cpt_trimEnd(g3), [[t + D * 0.8, 0], [t + D * 1.6, 100]], [40, 70]);
        var g4 = cpt_group(L, "Circulo", { shapes: [cpt_path(cpt_circlePts(82 * k, 12), true, true)], stroke: X.col, width: 10 * k * X.w, trim: true });
        cpt_keys(cpt_trimEnd(g4), [[t, 0], [t + D * 1.2, 100]], [40, 70]);
    }
}
// Onda: anillo irregular que se expande y se afina
function cpt_wave(X) {
    var k = X.k, D = X.D * 1.6, L = cpt_el(X, "Onda", D + X.fd), R0 = 100 * k, n = 2, i, u = cpt_union(X), big = X.sel.length ? Math.max(u.w, u.h) * 0.8 : 320 * k;
    for (i = 0; i < n; i++) {
        var t = X.t0 + i * D * 0.16, g = cpt_group(L, "Anillo " + (i + 1), { shapes: [cpt_path(cpt_circlePts(R0, 14, 0.12, X.R), true, true)], stroke: X.col, width: (i ? 6 : 14) * k * X.w });
        cpt_keys(cpt_gt(g, "Scale"), [[t, [10, 10]], [t + D * 0.84, [big / R0 * 100, big / R0 * 100]]], [75, 20]);
        cpt_keys(cpt_gi(g, "Graphic - Stroke").property("ADBE Vector Stroke Width"), [[t, (i ? 9 : 22) * k * X.w], [t + D * 0.84, 0]], [60, 30]);
        cpt_keys(cpt_gt(g, "Rotation"), [[t, 0], [t + D * 0.84, (X.R() - 0.5) * 70]], null);
    }
    var w = cpt_fx(L, "ADBE Turbulent Displace", "CPT wave ondas", { 2: 22, 3: 45 * k });
    cpt_keys(w.property(6), [[X.t0, 0], [X.t0 + D, 260]], null);
    cpt_glowShape(X, L, 30 * k);
    if (X.sel.length) L.moveAfter(X.sel[X.sel.length - 1]);
}
// Bloques: cuadros que nacen en una esquina y parpadean
function cpt_blocks(X) {
    var bx = X.sel.length ? cpt_union(X) : { x: X.c.width * 0.06, y: X.c.height * 0.06, w: X.c.width * 0.88, h: X.c.height * 0.88 }, cell = (X.sel.length ? Math.max(Math.min(bx.w, bx.h) * 0.16, Math.max(bx.w, bx.h) * 0.06) : Math.min(X.c.width, X.c.height) * 0.04) * X.sc, D = X.D * 1.6, L = cpt_shape(X, "Bloques", X.t0, X.t0 + D + X.fd);
    L.motionBlur = false;
    var r = X.dir.indexOf("r") >= 0, b = X.dir.indexOf("b") >= 0, i, t = X.t0, n = 26;
    for (i = 0; i < n; i++) {
        var a = Math.floor(Math.pow(X.R(), 1.8) * 6), q = Math.floor(Math.pow(X.R(), 1.8) * 6), x = (r ? bx.x + bx.w - (a - 1) * cell : bx.x + (a - 2) * cell), y = (b ? bx.y + bx.h - (q - 1) * cell : bx.y + (q - 2) * cell);
        var g = cpt_group(L, "Cuadro " + i, { shapes: [cpt_box(x, y, x + cell, y + cell)], fill: X.R() < 0.3 ? cpt_mix(X.col, [1, 1, 1], 0.5) : X.col });
        var ts = t + (a + q) / 14 * D * 0.5 + X.R() * D * 0.1, o = Math.round(40 + X.R() * 60);
        cpt_keys(cpt_gt(g, "Group Opacity"), [[t - X.fd, 0], [ts, o], [ts + X.fd, 0], [ts + X.fd * 3, o], [ts + D * (0.25 + X.R() * 0.2), 0]], "hold");
    }
}
function cpt_cursorArt(L, kind, col) {
    if (kind == "hand") {
        cpt_group(L, "Mano", { shapes: [cpt_path([[-4, 2], [0, -4], [5, 2], [5, 22], [8, 19], [13, 22], [16, 20], [20, 24], [24, 23], [28, 28], [28, 42], [22, 56], [4, 56], [-10, 38], [-8, 33], [-3, 35]], true, true)], fill: [1, 1, 1], stroke: [0, 0, 0], width: 3 });
    } else if (kind == "pixel") {
        var rows = ["X", "XX", "X.X", "X..X", "X...X", "X....X", "X.....X", "X......X", "X...XXXXX", "X.X.X", "XX.X.X", "X..X.X", "....XX"], bl = [], wh = [], s = 4.5;
        for (var y = 0; y < rows.length; y++) for (var x = 0; x < rows[y].length; x++) {
            var ch = rows[y].charAt(x), bx = cpt_box(x * s, y * s, (x + 1) * s + 0.1, (y + 1) * s + 0.1);
            if (ch == "X") bl.push(bx); else if (y < 12) wh.push(bx);
        }
        cpt_group(L, "Borde", { shapes: bl, fill: [0, 0, 0] });
        cpt_group(L, "Relleno", { shapes: wh, fill: [1, 1, 1] });
    } else cpt_group(L, "Flecha", { shapes: [cpt_path([[0, 0], [0, 46], [11, 36], [18, 52], [25, 49], [18, 33], [33, 33]], true, false)], fill: col, stroke: [1, 1, 1], width: 3 });
}
function cpt_cursor(X) {
    var at = cpt_at(X), k = X.k, D = X.D * 1.8, L = cpt_el(X, "Cursor", D * 2, at), t = X.t0, z = 260 * k * X.w, th = t + D * 0.6, a = X.R() * Math.PI * 2;
    cpt_cursorArt(L, X.kind, X.kind == "arrow" ? X.col : [1, 1, 1]);
    cpt_keys(cpt_tr(L, "Position"), [[t, [at[0] + Math.cos(a) * 380 * k, at[1] + Math.abs(Math.sin(a)) * 380 * k + 120 * k]], [th, at]], [85, 30]);
    cpt_keys(cpt_tr(L, "Scale"), [[t, [z, z]], [th, [z, z]], [th + D * 0.1, [z * 0.78, z * 0.78]], [th + D * 0.25, [z, z]]], [50, 50]);
    var C = cpt_shape(X, "Clic", th, th + D * 0.8); cpt_tr(C, "Position").setValue(at);
    var g = cpt_group(C, "Anillo", { shapes: [cpt_path(cpt_circlePts(60 * k, 12), true, true)], stroke: X.col, width: 8 * k * X.w }), td = th + D * 0.1;
    cpt_keys(cpt_gt(g, "Scale"), [[td, [10, 10]], [td + D * 0.5, [170, 170]]], [75, 20]);
    cpt_keys(cpt_gi(g, "Graphic - Stroke").property("ADBE Vector Stroke Width"), [[td, 12 * k * X.w], [td + D * 0.5, 0]], null);
    C.moveAfter(L);
}
// Explosion: piezas que salen disparadas
function cpt_burst(X) {
    var k = X.k, D = X.D * 1.8, L = cpt_el(X, "Explosion", D + X.fd), n = 14 + Math.floor(X.R() * 8), i, t = X.t0;
    for (i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2 + X.R() * 0.4, s = (14 + X.R() * 26) * k * X.w, d = (220 + X.R() * 340) * k, sh;
        sh = X.kind == "circle" ? cpt_path(cpt_circlePts(s, 8), true, true) : (X.kind == "tri" ? cpt_path([[0, -s], [s, s * 0.8], [-s, s * 0.8]], true, false) : cpt_path([[0, -s * 1.3], [s * 0.8, 0], [0, s * 1.3], [-s * 0.8, 0]], true, false));
        var g = cpt_group(L, "Pieza " + i, { shapes: [sh], fill: X.R() < 0.3 ? cpt_mix(X.col, [1, 1, 1], 0.6) : X.col });
        cpt_keys(cpt_gt(g, "Position"), [[t, [0, 0]], [t + D, [Math.cos(a) * d, Math.sin(a) * d]]], [90, 5]);
        cpt_keys(cpt_gt(g, "Rotation"), [[t, 0], [t + D, (X.R() - 0.5) * 500]], [80, 10]);
        cpt_keys(cpt_gt(g, "Scale"), [[t, [0, 0]], [t + D * 0.12, [110, 110]], [t + D * 0.55, [90, 90]], [t + D, [0, 0]]], [50, 50]);
    }
}
// Chispas: trazos cortos y curvos que saltan alrededor de lo seleccionado (o del centro)
function cpt_spark(X) {
    var u = cpt_union(X), k = X.k, D = X.D * 1.3, L = cpt_shape(X, "Chispas", X.t0, X.t0 + D * 1.5 + X.fd), n = 9 + Math.floor(X.R() * 5), i, t = X.t0, rx = X.sel.length ? u.w * 0.5 : 90 * k, ry = X.sel.length ? u.h * 0.5 : 90 * k, off = X.R() * 6.28;
    cpt_tr(L, "Position").setValue([u.cx, u.cy]);
    for (i = 0; i < n; i++) {
        var a = off + (i + (X.R() - 0.5) * 0.5) / n * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), g0 = (26 + X.R() * 20) * k, len = (110 + X.R() * 170) * k, bend = (X.R() - 0.5) * len * 0.7;
        // sale del borde (rectangulo redondeado) y se curva al alejarse
        var m = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(q), 4), 0.25), p0 = [c / m * rx + c * g0, q / m * ry + q * g0], p2 = [p0[0] + c * len, p0[1] + q * len], p1 = [(p0[0] + p2[0]) / 2 - q * bend, (p0[1] + p2[1]) / 2 + c * bend];
        var ts = t + X.R() * D * 0.25, d = D * (0.5 + X.R() * 0.35), g = cpt_group(L, "Chispa " + (i + 1), { shapes: [cpt_path([p0, p1, p2], false, true)], stroke: X.R() < 0.35 ? cpt_mix(X.col, [1, 1, 1], 0.6) : X.col, width: (5 + X.R() * 6) * k * X.w, trim: true, taper: [60, 10] });
        cpt_keys(cpt_trimEnd(g), [[ts, 0], [ts + d, 100]], [30, 70]);
        cpt_keys(cpt_trimStart(g), [[ts + d * 0.5, 0], [ts + d * 1.5, 100]], [30, 70]);
    }
    cpt_glowShape(X, L, 22 * k);
}
// Corte: tajo de luz en diagonal
function cpt_slash(X) {
    var W = X.c.width, H = X.c.height, at = cpt_at(X), D = X.D, lr = X.dir != "r", tilt = (0.18 + X.R() * 0.3) * (lr ? -1 : 1), len = W * 0.75, t = X.t0;
    var L = cpt_el(X, "Corte", D * 1.6, at), A = [lr ? -len : len, -len * tilt * (lr ? 1 : -1)], B = [-A[0], -A[1]], w = 16 * X.k * X.w;
    var g = cpt_group(L, "Filo", { shapes: [cpt_path([A, B], false, false)], stroke: [1, 1, 1], width: w, trim: true, taper: [50, 50] });
    cpt_keys(cpt_trimEnd(g), [[t, 0], [t + D * 0.3, 100]], [80, 10]);
    cpt_keys(cpt_trimStart(g), [[t + D * 0.15, 0], [t + D * 0.9, 100]], [70, 30]);
    cpt_keys(cpt_gi(g, "Graphic - Stroke").property("ADBE Vector Stroke Width"), [[t, w * 1.8], [t + D * 0.9, 0]], [60, 30]);
    cpt_glowShape(X, L, 40 * X.k);
    for (var i = 0; i < 8; i++) {
        var f = X.R(), p = [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f], q = (50 + X.R() * 110) * X.k * (X.R() > 0.5 ? 1 : -1), g2 = cpt_group(L, "Chispa " + i, { shapes: [cpt_path([p, [p[0] + (lr ? 1 : -1) * Math.abs(q) * 0.6, p[1] + q]], false, false)], stroke: X.col, width: 4 * X.k * X.w, trim: true, taper: [0, 80] }), ts = t + D * 0.3 * (lr ? f : f);
        cpt_keys(cpt_trimEnd(g2), [[ts, 0], [ts + D * 0.35, 100]], [80, 20]);
        cpt_keys(cpt_trimStart(g2), [[ts + D * 0.15, 0], [ts + D * 0.6, 100]], [60, 30]);
    }
}
function cpt_arrow(X) {
    var u = cpt_union(X), k = X.k, D = X.D * 1.2, t = X.t0, d = { l: [-1, 0.5], r: [1, 0.5], t: [0.35, -1], b: [0.35, 1] }[X.dir] || [-1, 0.5];
    if ((X.dir == "l" && u.x < 190 * k) || (X.dir == "r" && X.c.width - u.x - u.w < 190 * k)) { X.dir = u.cy > X.c.height / 2 ? "t" : "b"; d = [0.35, X.dir == "t" ? -1 : 1]; }
    var E = X.dir == "t" || X.dir == "b" ? [u.cx, u.cy + d[1] * (u.h / 2 + 22 * k)] : [u.cx + d[0] * (u.w / 2 + 22 * k), u.cy + u.h * 0.1];
    var A = [E[0] + d[0] * 260 * k, E[1] + d[1] * 230 * k], vx, vy, s = X.R() > 0.5 ? 1 : -1, m = 0.05 * X.c.width;
    A[0] = Math.max(m, Math.min(X.c.width - m, A[0])); A[1] = Math.max(m, Math.min(X.c.height - m, A[1]));
    vx = E[0] - A[0]; vy = E[1] - A[1];
    var bend = (0.22 + X.R() * 0.2) * s;
    var M = [A[0] + vx * 0.5 - vy * bend, A[1] + vy * 0.5 + vx * bend], S = cpt_shape(X, "Flecha", t, t + D + 2), w = Math.max(3, 14 * k * X.w), sh = new Shape();
    sh.vertices = [A, E]; sh.outTangents = [[(M[0] - A[0]) * 0.8, (M[1] - A[1]) * 0.8], [0, 0]]; sh.inTangents = [[0, 0], [(M[0] - E[0]) * 0.8, (M[1] - E[1]) * 0.8]]; sh.closed = false;
    var g = cpt_group(S, "Cuerpo", { shapes: [sh], stroke: X.col, width: w, trim: true });
    cpt_keys(cpt_trimEnd(g), [[t, 0], [t + D * 0.75, 100]], [40, 70]);
    var a = Math.atan2(E[1] - M[1], E[0] - M[0]), h = 46 * k, P = [E[0] - Math.cos(a - 0.55) * h, E[1] - Math.sin(a - 0.55) * h], Q = [E[0] - Math.cos(a + 0.55) * h, E[1] - Math.sin(a + 0.55) * h];
    var g2 = cpt_group(S, "Punta", { shapes: [cpt_path([E, P], false, false), cpt_path([E, Q], false, false)], stroke: X.col, width: w, trim: true });
    cpt_keys(cpt_trimEnd(g2), [[t + D * 0.7, 0], [t + D, 100]], [40, 70]);
}
function cpt_mark1(X) { // marca a mano: circulo / subrayado / tachado / visto
    var u = cpt_union(X), k = X.k, D = X.D * 1.2, t = X.t0, S = cpt_shape(X, "Marca", t, t + D + 2), pts = [], i, n, v = X.kind, w = Math.max(3, 10 * k * X.w);
    if (v == "circle") {
        var a0 = -Math.PI * (0.55 + X.R() * 0.3), turns = 1.07 + X.R() * 0.12;
        for (i = 0, n = 22; i <= n; i++) { var a = a0 + i / n * Math.PI * 2 * turns, q = 1 + (X.R() - 0.5) * 0.05 + 0.06 * i / n; pts.push([u.cx + Math.cos(a) * (u.w * 0.5 + 45 * k) * q, u.cy + Math.sin(a) * (u.h * 0.5 + 35 * k) * q]); }
    } else if (v == "check") { var s = 70 * k; pts = [[u.cx - s, u.cy], [u.cx - s * 0.3, u.cy + s * 0.7], [u.cx + s * 1.1, u.cy - s * 0.9]]; w *= 1.7; }
    else { var y = v == "under" ? u.y + u.h + 20 * k : u.cy, am = (3 + X.R() * 6) * k; for (i = 0; i <= 8; i++) pts.push([u.x - 12 * k + (u.w + 24 * k) * i / 8, y + Math.sin(i * 1.4 + am) * am]); }
    var g = cpt_group(S, "Marca", { shapes: [cpt_path(pts, false, v != "check")], stroke: X.col, width: w, trim: true, taper: v == "check" ? null : [8, 15] });
    cpt_keys(cpt_trimEnd(g), [[t, 0], [t + D, 100]], [40, 60]);
}
function cpt_wipe(X) {
    var W = X.c.width, H = X.c.height, v = X.dir == "t" || X.dir == "b", s = (X.dir == "r" || X.dir == "b") ? -1 : 1, far = (v ? H : W) * 1.15, D = X.D * 1.4, n = 2 + Math.floor(X.R() * 2), i;
    var L = cpt_el(X, "Barrido", D * 1.4, [W / 2, H / 2]);
    for (i = 0; i < n; i++) {
        var g = cpt_group(L, "Barra " + (i + 1), { shapes: [cpt_box(-W * 0.56, -H * 0.56, W * 0.56, H * 0.56)], fill: cpt_mix(X.col, [0, 0, 0], i * 0.28) }), t = X.t0 + i * D * 0.1;
        var p0 = v ? [0, -s * far] : [-s * far, 0], p1 = v ? [0, s * far] : [s * far, 0];
        cpt_keys(cpt_gt(g, "Position"), [[t, p0], [t + D * 0.5, [0, 0]], [t + D, p1]], [70, 70]);
    }
}

// ================================================================ ENCENDIDO (lo usan Neon y los Trazos)
function cpt_flash(X, L, t, hold, end) {
    var pre = "CPT " + X.name, k = X.k, f = cpt_fx(L, "ADBE Tint", pre + " color", { 1: X.col, 2: X.col, 3: 100 });
    cpt_keys(f.property(3), [[t, 100], [hold, 100], [end, 0]], [60, 40]);
    var up = Math.min(hold, t + (hold - t) * 0.4);
    cpt_halo(X, L, "halo 1", 55 * k, [[t, 0], [up, 255], [hold, 255], [end, 0]]);
    cpt_halo(X, L, "halo 2", 130 * k, [[t, 0], [up, 255], [hold, 255], [end, 0]]);
    cpt_halo(X, L, "halo 3", 190 * k, [[t, 0], [up, 255], [hold, 255], [end, 0]]);
}
function cpt_neon(X) {
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, D = X.D, k = X.k, hold = t + D * (0.55 + X.R() * 0.15), end = hold + D * 0.75;
        if (cpt_isText(L)) {
            cpt_anim(X, L, "letras", { "ADBE Text Opacity": 0, "ADBE Text Blur": [30 * k, 30 * k], "ADBE Text Scale 3D": [125, 125, 100] },
                { start: [[t, 0], [t + D * 0.45, 100]], mode: [40, 30], shape: 1, random: X.R() > 0.6 });
        } else {
            var b = cpt_fx(L, "ADBE Gaussian Blur 2", "CPT neon desenfoque", { 1: 60 * k });
            cpt_keys(b.property(1), [[t, 60 * k], [t + D * 0.5, 0]], [60, 30]);
            cpt_fade(X, L, [[t, 0], [t + D * 0.3, 100]], [30, 30]);
        }
        cpt_flash(X, L, t, hold, end);
        cpt_mark(X, L);
    }
}
// nulo en el centro de una capa que no es texto (para escalarla sin tocar su transformacion)
function cpt_holder(X, L, t, label) {
    var b = cpt_bounds(L, t), N = cpt_null(X, cpt_uniqueName(X, label), [b.cx, b.cy]), rest = Math.max(0, X.c.duration - X.fd);
    cpt_mark(X, L);
    cpt_parentTo(X, L, N);
    return N;
}
function cpt_stretch(X) { // solo se estira en vertical y vuelve: sin rebote y sin moverse de su sitio
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, D = X.D, h = (160 + X.R() * 120) * X.sc + 100 * (1 - X.sc);
        if (cpt_isText(L)) {
            cpt_anim(X, L, "estira", { "ADBE Text Scale 3D": [100, h, 100] }, { based: 4, amount: [[t, 100], [t + D, 0]], mode: [88, 12] });
        } else {
            var N = cpt_holder(X, L, t, "Estirar");
            cpt_keys(cpt_tr(N, "Scale"), [[t, [100, h]], [t + D, [100, 100]]], [88, 12]);
        }
        cpt_fade(X, L, [[t, 0], [t + X.fd * 3, 100]], [33, 33]);
        cpt_mark(X, L);
    }
}
// lineas de un texto (o la capa entera) como rectangulos
function cpt_lineRects(X, L, t) {
    var r = cpt_rect(L, t), out = [], i, w;
    if (cpt_isText(L)) {
        w = cpt_wordRects(X, L, t);
        for (i = 0; i < w.length; i++) {
            var q = out.length ? out[out.length - 1] : null;
            if (q && Math.abs(q.y - w[i].y) < 1) q.x1 = Math.max(q.x1, w[i].x + w[i].w);
            else out.push({ x0: w[i].x, x1: w[i].x + w[i].w, y: w[i].y, h: w[i].h });
        }
    }
    return out.length ? out : [{ x0: r.left, x1: r.left + r.width, y: r.top, h: r.height }];
}
function cpt_child(X, label, L, t0, t1) { // forma pegada a la capa, en su mismo espacio
    var S = cpt_shape(X, label, t0, t1);
    S.parent = L; cpt_tr(S, "Position").setValue([0, 0]); cpt_tr(S, "Anchor Point").setValue([0, 0]); cpt_tr(S, "Scale").setValue([100, 100]); cpt_tr(S, "Rotate Z").setValue(0);
    S.moveBefore(L);
    return S;
}
// salto de renglon: la clave final de cada linea se mantiene (sin cuadro intermedio)
function cpt_jump(p) { for (var k = 2; k < p.numKeys; k += 2) p.setInterpolationTypeAtKey(k, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.HOLD); }
function cpt_write(X) { // se descubre renglon por renglon, con el cursor de escribir
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, r = cpt_rect(L, t), ln = cpt_lineRects(X, L, t), rl = X.dir == "r", p = ln[0].h * 0.3, tot = 0, j;
        var A = r.left - p, B = r.left + r.width + p, T0 = r.top - p, B0 = r.top + r.height + p, keys = [], car = [], D = X.D * 1.6;
        for (j = 0; j < ln.length; j++) tot += ln[j].x1 - ln[j].x0;
        var at = t, capt = [];
        for (j = 0; j < ln.length; j++) {
            var q = ln[j], d = D * (q.x1 - q.x0) / Math.max(1, tot), y0 = j == 0 ? T0 : q.y, y1 = j == ln.length - 1 ? B0 : ln[j + 1].y, xa = q.x0 - p * 0.15, xb = q.x1 + p * 0.3;
            var mk = function (x) {
                var s = new Shape();
                s.vertices = rl ? [[B, T0], [A, T0], [A, y0], [x, y0], [x, y1], [B, y1]] : [[A, T0], [B, T0], [B, y0], [x, y0], [x, y1], [A, y1]];
                s.closed = true;
                return s;
            };
            var f = rl ? xb : xa, g = rl ? xa : xb;
            keys.push([at + (j ? X.fd : 0), mk(f)]); keys.push([at + d, mk(g)]);
            car.push([at + (j ? X.fd : 0), [f, q.y]]); car.push([at + d, [g, q.y]]);
            at += d + (j < ln.length - 1 ? X.fd : 0);
        }
        var m = cpt_mask(X, L, keys[0][1]);
        cpt_keys(m.property("ADBE Mask Shape"), keys, null);
        cpt_jump(m.property("ADBE Mask Shape"));
        if (X.kind != "none") {
            var S = cpt_child(X, "Cursor de escritura", L, t - X.fd * 6, at + 0.9), hh = ln[0].h, wd = Math.max(2, Math.min(hh * 0.055, 9 * X.k) * X.w);
            var gr = cpt_group(S, "Cursor", { shapes: [cpt_box(-wd / 2, -hh * 0.08, wd / 2, hh * 1.08)], fill: X.kind == "color" ? X.col : [1, 1, 1] });
            cpt_keys(cpt_gt(gr, "Position"), car, null);
            cpt_jump(cpt_gt(gr, "Position"));
            S.motionBlur = false;
            cpt_keys(cpt_tr(S, "Opacity"), [[t - X.fd * 6, 100], [at, 100], [at + 0.15, 0], [at + 0.3, 100], [at + 0.45, 0], [at + 0.6, 100], [at + 0.75, 0]], "hold");
        }
        cpt_fade(X, L, [[0, 0], [t, 100]], "hold");
        cpt_mark(X, L);
    }
}
function cpt_boxes(X) { // la caja tapa la palabra y se retira; lo que parpadea es el texto
    for (var q = 0; q < X.sel.length; q++) {
        var L = X.sel[q], t = X.t0 + q * X.stag, f = X.fd, tx = cpt_isText(L), r = cpt_rect(L, t), words = tx ? cpt_wordRects(X, L, t) : [{ x: r.left, y: r.top, w: r.width, h: r.height }], n = words.length, i;
        var step = Math.max(f * 8, X.D * 0.5), gr = step * 0.35, st = [[t, 0]], op = [[0, 0]];
        var S = cpt_child(X, "Cajas", L, t, t + n * step + X.D * 2);
        S.motionBlur = false;
        for (i = 0; i < n; i++) {
            var w = words[i], ts = t + i * step, p = w.h * 0.08 * X.sc, x0 = w.x - p, x1 = w.x + w.w + p, y0 = w.y - p, y1 = w.y + w.h + p, on = ts + gr;
            var g = cpt_group(S, "Caja " + (i + 1), { shapes: [cpt_box(x0, y0, x0 + 0.1, y1)], fill: X.col });
            cpt_keys(g.property("ADBE Vectors Group").property("ADBE Vector Shape - Group").property("ADBE Vector Shape"),
                [[ts, cpt_box(x0, y0, x0 + 0.1, y1)], [on, cpt_box(x0, y0, x1, y1)], [on + f, cpt_box(x0, y0, x1, y1)], [on + f + gr, cpt_box(x1 - 0.1, y0, x1, y1)]], [70, 30]);
            cpt_keys(cpt_gt(g, "Group Opacity"), [[0, 0], [ts, 100], [on + f + gr, 0]], "hold");
            // aparece, se apaga y vuelve dos veces mientras la caja se va
            var seq = [1, 0, 1, 0, 1], tm = [0, 2, 3, 4, 5 + (X.R() > 0.5 ? 1 : 0)];
            for (var k = 0; k < 5; k++) { st.push([on + tm[k] * f, (i + seq[k]) * 100 / n]); op.push([on + tm[k] * f, seq[k] * 100]); }
        }
        if (tx) cpt_anim(X, L, "palabras", { "ADBE Text Opacity": 0 }, { based: 3, start: st, mode: "hold", smooth: 0 });
        else cpt_fade(X, L, op, "hold");
        cpt_mark(X, L);
    }
}
function cpt_cutout(X) { // dos frases encimadas: la de abajo recorta a la de arriba
    var tx = [], i;
    for (i = 0; i < X.sel.length; i++) if (cpt_isText(X.sel[i])) tx.push(X.sel[i]);
    if (tx.length != 2) throw new Error("Recorte: escribe dos frases en dos capas de texto, una arriba y otra abajo, y selecciona las dos.");
    var a = cpt_bounds(tx[0], X.t0), b = cpt_bounds(tx[1], X.t0), up = a.cy <= b.cy ? tx[0] : tx[1], lo = up === tx[0] ? tx[1] : tx[0], bu = cpt_bounds(up, X.t0), bl = cpt_bounds(lo, X.t0);
    if (up.hasTrackMatte) throw new Error("La capa de arriba ya usa un mate de seguimiento.");
    // control con deslizadores: juntar y mover de lado
    var N = cpt_null(X, cpt_uniqueName(X, "Control recorte"), [bl.cx, bl.cy]);
    var over = bu.y + bu.h + Math.min(bu.h, bl.h) * -0.32 - bl.y; // cuanto subir la de abajo para que se pisen un tercio
    cpt_fx(N, "ADBE Slider Control", "Juntar (px)", { 1: Math.round(-over * X.join / 100) });
    cpt_fx(N, "ADBE Slider Control", "De lado (px)", { 1: 0 });
    cpt_tr(N, "Position").expression = 'value + [effect("De lado (px)")(1), -effect("Juntar (px)")(1)]';
    cpt_mark(X, lo); cpt_mark(X, up);
    var ex = cpt_tr(N, "Position"); ex.expressionEnabled = false; // emparentar en reposo y despues activar
    cpt_parentTo(X, lo, N);
    ex.expressionEnabled = true;
    var M = lo.duplicate();
    M.comment = "";
    M.name = CPT_TAG + "Recorte " + lo.name;
    cpt_created(X, M);
    var p = M.property("ADBE Text Properties").property("ADBE Text Document"), d = p.value;
    d.applyFill = true; d.applyStroke = true; d.strokeOverFill = false; d.strokeWidth = Math.max(2, d.fontSize * 0.12 * X.w); d.fillColor = [1, 1, 1]; d.strokeColor = [1, 1, 1];
    p.setValue(d);
    lo.moveBefore(up);
    up.setTrackMatte(M, TrackMatteType.ALPHA_INVERTED);
    M.parent = lo;
}
// rejilla de cuadros dentro de box; devuelve pasos {paso: [formas]} y los que brillan
function cpt_gridSteps(X, b, B) {
    var cell = Math.max(b.w, b.h) / Math.max(4, X.grid), nx = Math.ceil(b.w / cell), ny = Math.ceil(b.h / cell), bk = [], hot = [], q;
    while (nx * ny > 260) { cell *= 1.1; nx = Math.ceil(b.w / cell); ny = Math.ceil(b.h / cell); }
    for (q = 0; q < B; q++) { bk.push([]); hot.push([]); }
    for (var y = 0; y < ny; y++) for (var x = 0; x < nx; x++) {
        var fx = x / nx, fy = y / ny, f;
        if (X.dir == "azar") f = X.R();
        else if (X.dir.length == 2) f = ((X.dir.charAt(0) == "r" ? 1 - fx : fx) + (X.dir.charAt(1) == "b" ? 1 - fy : fy)) / 2 * 0.75 + X.R() * 0.25;
        else f = (X.dir == "t" ? fy : (X.dir == "b" ? 1 - fy : (X.dir == "l" ? fx : 1 - fx))) * 0.75 + X.R() * 0.25;
        q = Math.min(B - 1, Math.floor(f * B));
        var bx = b.x + x * cell, by = b.y + y * cell, e = cell * 0.012, sh = cpt_box(bx - e, by - e, bx + cell + e, by + cell + e);
        bk[q].push(sh);
        if (X.R() < 0.16) hot[q].push(sh);
    }
    return { bk: bk, hot: hot };
}
function cpt_matte(X, L, M) {
    if (L.hasTrackMatte) throw new Error("La capa " + L.name + " ya usa un mate de seguimiento. Quitaselo o precomponla.");
    M.moveBefore(L);
    L.setTrackMatte(M, TrackMatteType.ALPHA);
}
function cpt_gridReveal(X, L, t, D, box) {
    var B = 9, G = cpt_gridSteps(X, box, B), q, M = cpt_shape(X, "Rejilla", 0, X.c.duration), H = cpt_shape(X, "Cuadros", t, t + D + X.fd * 3);
    M.motionBlur = false; H.motionBlur = false;
    for (q = 0; q < B; q++) {
        var ts = t + D * q / B;
        if (G.bk[q].length) cpt_keys(cpt_gt(cpt_group(M, "Paso " + q, { shapes: G.bk[q], fill: [1, 1, 1] }), "Group Opacity"), [[0, 0], [ts, 100]], "hold");
        if (G.hot[q].length) cpt_keys(cpt_gt(cpt_group(H, "Paso " + q, { shapes: G.hot[q], fill: X.col }), "Group Opacity"), [[t, 0], [Math.max(t + X.fd, ts - X.fd * 2), 100], [ts, 0], [ts + X.fd, 70], [ts + X.fd * 2, 0]], "hold");
    }
    cpt_matte(X, L, M);
    H.moveBefore(L);
    if (X.glow) cpt_glowShape(X, H, 26 * X.k);
}
function cpt_pixel(X) {
    for (var i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], t = X.t0 + i * X.stag, b = cpt_bounds(L, t);
        if (cpt_isText(L)) { b.x -= b.h * 0.1; b.w += b.h * 0.2; b.y -= b.h * 0.1; b.h *= 1.2; }
        cpt_gridReveal(X, L, t, X.D * 1.3, b);
        cpt_mark(X, L);
    }
}

// ================================================================ REVELADOS (entrada de una capa o transicion de pantalla)
function cpt_roleBox(X, L, t) {
    if (X.role == "trans") return { x: 0, y: 0, w: X.c.width, h: X.c.height, cx: X.c.width / 2, cy: X.c.height / 2 };
    var b = cpt_bounds(L, t), m = Math.max(b.w, b.h) * 0.04;
    return { x: b.x - m, y: b.y - m, w: b.w + 2 * m, h: b.h + 2 * m, cx: b.cx, cy: b.cy };
}
// dibuja la figura que destapa. Se usa dos veces: de color (va adelante) y como mate (va atras)
function cpt_drawReveal(X, S, kind, b, t, D, col, R) {
    var diag = Math.sqrt(b.w * b.w + b.h * b.h), g, i, n, at = cpt_tr(S, "Position");
    if (kind == "circle" || kind == "dia" || kind == "tri") {
        at.setValue([b.cx, b.cy]);
        var s = 100, sh = kind == "circle" ? cpt_path(cpt_circlePts(s, 16, 0.03, R), true, true) : (kind == "dia" ? cpt_path([[0, -s], [s, 0], [0, s], [-s, 0]], true, false) : cpt_path([[0, -s], [s * 0.9, s * 0.6], [-s * 0.9, s * 0.6]], true, false));
        var big = diag / 2 / s * 100 * (kind == "circle" ? 1.1 : (kind == "dia" ? 1.5 : 2.4));
        g = cpt_group(S, "Figura", { shapes: [sh], fill: col });
        cpt_keys(cpt_gt(g, "Scale"), [[t, [0, 0]], [t + D, [big, big]]], [75, 35]);
        if (kind != "circle") cpt_keys(cpt_gt(g, "Rotation"), [[t, 0], [t + D, 30]], [70, 30]);
    } else if (kind == "slash") {
        at.setValue([b.cx, b.cy]);
        g = cpt_group(S, "Tajo", { shapes: [cpt_box(-diag * 0.75, -diag * 0.75, diag * 0.75, diag * 0.75)], fill: col });
        cpt_gt(g, "Rotation").setValue(X.dir == "r" ? 18 : -18);
        cpt_keys(cpt_gt(g, "Scale"), [[t, [100, 0]], [t + D * 0.3, [100, 1.5]], [t + D, [100, 100]]], [60, 40]);
    } else if (kind == "bars") {
        n = 5 + Math.floor(R() * 3);
        var v = X.dir == "t" || X.dir == "b", rev = X.dir == "r" || X.dir == "b", W = v ? b.w : b.h, H = v ? b.h : b.w;
        at.setValue([0, 0]);
        for (i = 0; i < n; i++) {
            var o0 = W * i / n - 1, o1 = W * (i + 1) / n + 1, d = (0.35 * R()) * D, a0 = rev ? H : 0, a1 = rev ? 0 : H;
            var bx = function (z) { return v ? cpt_box(b.x + o0, b.y + Math.min(a0, z), b.x + o1, b.y + Math.max(a0, z) + 0.1) : cpt_box(b.x + Math.min(a0, z), b.y + o0, b.x + Math.max(a0, z) + 0.1, b.y + o1); };
            g = cpt_group(S, "Barra " + (i + 1), { shapes: [bx(a0)], fill: col });
            cpt_keys(g.property("ADBE Vectors Group").property("ADBE Vector Shape - Group").property("ADBE Vector Shape"), [[t + d, bx(a0)], [t + d + D * 0.65, bx(a1)]], [60, 60]);
        }
    } else { // pincel: un solo trazo grueso que recorre el cuadro
        n = 4; var pts = [], th = b.h / n;
        at.setValue([0, 0]);
        for (i = 0; i <= n; i++) pts.push([(i % 2 ? b.x + b.w + th * 0.2 : b.x - th * 0.2), b.y + th * i]);
        pts.unshift([b.x - th * 1.2, b.y - th * 0.8]); pts.push([pts[pts.length - 1][0] + (n % 2 ? th : -th), b.y + b.h + th]);
        if (X.dir == "r") for (i = 0; i < pts.length; i++) pts[i][0] = 2 * b.cx - pts[i][0];
        g = cpt_group(S, "Pincel", { shapes: [cpt_path(pts, false, false)], stroke: col, width: th * 1.9, trim: true });
        cpt_keys(cpt_trimEnd(g), [[t, 0], [t + D, 100]], [45, 45]);
    }
}
function cpt_reveal(X, L, t, kind) {
    var D = X.D * (X.role == "trans" ? 1.3 : 1.1), box = cpt_roleBox(X, L, t), lead = Math.max(X.fd * 2, D * 0.16), s = X.seed + L.index;
    if (kind == "grid") { var gd = X.grid; if (X.role == "trans") X.grid = 12; cpt_gridReveal(X, L, t, D, box); X.grid = gd; return; }
    if (L.hasTrackMatte) throw new Error("La capa " + L.name + " ya usa un mate de seguimiento. Quitaselo o precomponla.");
    var M = cpt_shape(X, "Mate", 0, X.c.duration), C = cpt_shape(X, "Color", t, t + D + lead + X.fd);
    cpt_drawReveal(X, C, kind, box, t, D, X.col, cpt_rng(s));
    cpt_drawReveal(X, M, kind, box, t + lead, D, [1, 1, 1], cpt_rng(s));
    cpt_matte(X, L, M);
    if (X.role == "trans") C.moveAfter(L); // tapa la toma anterior; la nueva se destapa encima
    else { // dentro de la silueta de la capa: se ve en color y luego su imagen
        C.moveAfter(L);
        if (cpt_isText(L)) { C.remove(); X.made.pop(); }
        else { // el color no se sale de la capa
            var tb = cpt_bounds(L, t), cp = cpt_tr(C, "Position").value;
            C.property("ADBE Mask Parade").addProperty("ADBE Mask Atom").property("ADBE Mask Shape").setValue(cpt_box(tb.x - cp[0], tb.y - cp[1], tb.x + tb.w - cp[0], tb.y + tb.h - cp[1]));
        }
    }
}
// entrada por trazo: la capa esta oculta y se enciende cuando el trazo llega
function cpt_land(X, L, hit) {
    cpt_fade(X, L, [[0, 0], [hit, 100]], "hold");
    cpt_flash(X, L, hit, hit + X.D * 0.3, hit + X.D * 1.05);
}
function cpt_hit(X, L, i, fly) { // si ya tiene otra entrada nuestra (Neon...), el trazo llega a ella
    var a = cpt_metas(L), q;
    for (q = a.length - 1; q >= 0; q--) if (a[q].name != X.name && /^(neon|flick|drop|stretch|write|select|boxes|pixel|shots)$/.test(a[q].name)) return { hit: a[q].t0, own: false };
    return { hit: X.t0 + i * X.stag + fly, own: true };
}

// ================================================================ TRAZOS
function cpt_comet(X, L, gn, shape, t0, t1, width) { // gota: gruesa adelante, afilada atras
    var g = cpt_group(L, gn, { shapes: [shape], stroke: X.col, width: width, trim: true, taper: [100, 4] }), d = t1 - t0, len = 0.2 + X.R() * 0.14;
    cpt_keys(cpt_trimEnd(g), [[t0, 0], [t1, 100]], [55, 25]);
    cpt_keys(cpt_trimStart(g), [[t0 + d * len, 0], [t1 + d * 0.1, 100]], [55, 25]);
    return g;
}
function cpt_pathKind(X) { return X.path == "azar" ? CPT_PATHS[Math.floor(X.R() * CPT_PATHS.length)] : X.path; }
function cpt_trails(X) {
    if (X.role == "trans") return cpt_transAll(X, "brush");
    var fly = X.D * 1.35, W = X.c.width, H = X.c.height, i;
    for (i = 0; i < X.sel.length; i++) {
        var L = X.sel[i], z = cpt_hit(X, L, i, fly), t0 = z.own ? z.hit - fly : Math.max(0, z.hit - fly), b = cpt_bounds(L, z.hit), T = [b.cx, b.cy];
        // sale del borde mas lejano, con una curva amplia
        var left = X.R() > 0.5, A = [left ? -W * 0.06 : W * 1.06, H * (b.cy > H / 2 ? 0.02 + X.R() * 0.3 : 0.68 + X.R() * 0.3)];
        var S = cpt_shape(X, "Trazo", t0, z.hit + X.D * 0.3);
        cpt_comet(X, S, "Trazo", cpt_route(cpt_pathKind(X), A, T, X.R), t0, z.hit, Math.max(5, 40 * X.k * X.w));
        cpt_glowShape(X, S, 30 * X.k);
        S.moveBefore(L);
        if (X.role == "in" && z.own) cpt_land(X, L, z.hit);
        cpt_mark(X, L);
    }
}
function cpt_streak(X) {
    if (X.role == "trans") return cpt_transAll(X, "brush");
    var W = X.c.width, H = X.c.height, D = X.D * 1.7, n = X.role == "in" ? X.sel.length : 1, i;
    for (i = 0; i < n; i++) {
        var L = X.role == "in" ? X.sel[i] : null, t = X.t0 + i * X.stag, lr = X.R() > 0.5, type = cpt_pathKind(X), b = L ? cpt_bounds(L, t) : null;
        var y0 = b ? b.cy + (X.R() - 0.5) * b.h : H * (0.2 + X.R() * 0.6), y1 = b ? b.cy + (X.R() - 0.5) * b.h : H * (0.2 + X.R() * 0.6);
        var A = [lr ? -W * 0.08 : W * 1.08, y0], Z = [lr ? W * 1.08 : -W * 0.08, y1];
        if (!b && (type == "espiral" || type == "u")) Z = [W / 2, H / 2];
        var S = cpt_shape(X, "Estela", t, t + D * 1.15 + X.fd);
        cpt_comet(X, S, "Estela", cpt_route(b && (type == "espiral" || type == "u") ? "ola" : type, A, Z, X.R), t, t + D, Math.max(5, 42 * X.k * X.w));
        cpt_glowShape(X, S, 40 * X.k);
        if (L) { S.moveBefore(L); cpt_land(X, L, t + D * 0.5); cpt_mark(X, L); }
    }
}
function cpt_lines(X) {
    if (X.role == "trans") return cpt_transAll(X, "bars");
    var W = X.c.width, H = X.c.height, D = X.D, v = X.dir == "t" || X.dir == "b", q, i, list = X.role == "in" ? X.sel : [null];
    for (q = 0; q < list.length; q++) {
        var L = list[q], t0 = X.t0 + q * X.stag, u = L ? cpt_bounds(L, t0) : cpt_union(X), n = 4 + Math.floor(X.R() * 4), S = cpt_shape(X, "Lineas", t0, t0 + D * 2);
        for (i = 0; i < n; i++) {
            var f = n > 1 ? i / (n - 1) : 0.5, a, b, o = v ? u.x + u.w * f : u.y + u.h * f, j = (X.R() - 0.5) * 24 * X.k;
            if (v) { a = [o + j, X.dir == "t" ? -10 : H + 10]; b = [o + j, X.dir == "t" ? H + 10 : -10]; }
            else { a = [X.dir == "l" ? -10 : W + 10, o + j]; b = [X.dir == "l" ? W + 10 : -10, o + j]; }
            var t = t0 + X.R() * D * 0.4, d = D * (0.75 + X.R() * 0.35), g = cpt_group(S, "Linea " + (i + 1), { shapes: [cpt_path([a, b], false, false)], stroke: X.col, width: Math.max(1.5, (6 + X.R() * 12) * X.k * X.w), trim: true, taper: [85, 5] });
            cpt_keys(cpt_trimEnd(g), [[t, 0], [t + d, 100]], [40, 60]);
            cpt_keys(cpt_trimStart(g), [[t + d * 0.25, 0], [t + d * 1.25, 100]], [40, 60]);
        }
        cpt_glowShape(X, S, 30 * X.k);
        if (L) { S.moveBefore(L); cpt_land(X, L, t0 + D * 0.75); cpt_mark(X, L); }
        else if (X.sel.length) { var low = X.sel[0]; for (i = 1; i < X.sel.length; i++) if (X.sel[i].index > low.index) low = X.sel[i]; S.moveAfter(low); }
    }
}
function cpt_arcs(X) {
    if (X.role == "trans") return cpt_transAll(X, "circle");
    var u = cpt_union(X), n = 2 + Math.floor(X.R() * 2), i, D = X.D * 1.4;
    var C = cpt_control(X, cpt_uniqueName(X, "Control arcos"), [u.cx, u.cy], [["Color", X.col]], true);
    for (i = 0; i < n; i++) {
        var s = i % 2 ? -1 : 1, hh = u.h * (0.75 + X.R() * 0.35), ww = u.w * (0.6 + X.R() * 0.3), o = (X.R() - 0.5) * u.w * 0.3, S = cpt_shape(X, "Arco", X.t0, X.t0 + D * 1.7);
        S.parent = C;
        cpt_tr(S, "Position").setValue([50, 50]);
        var pts = [[-s * ww + o, hh * 0.6], [-s * ww * 0.55 + o, -hh * 0.2], [o, -hh * 0.72], [s * ww * 0.55 + o, -hh * 0.55], [s * ww + o, hh * 0.25]], t = X.t0 + i * D * 0.18;
        var g = cpt_comet(X, S, "Arco", cpt_path(pts, false, true), t, t + D, Math.max(3, 20 * X.k * X.w));
        cpt_link(g, C, "Color", true);
        cpt_glowShape(X, S, 32 * X.k);
        for (var q = 1; q <= 2; q++) S.property("ADBE Effect Parade").property(q).property(1).expression = cpt_ctlRef(C, "Color");
    }
    for (i = 0; i < X.sel.length; i++) {
        if (X.role == "in") cpt_land(X, X.sel[i], X.t0 + D * 0.5 + i * X.stag);
        cpt_mark(X, X.sel[i]);
    }
}
function cpt_transAll(X, kind) {
    for (var i = 0; i < X.sel.length; i++) { cpt_reveal(X, X.sel[i], X.t0 + i * X.stag, kind); cpt_mark(X, X.sel[i]); }
}

// ================================================================ ELEMENTOS: solos, como entrada o como transicion
// name -> [figura que destapa, en que momento (fraccion de la duracion) aparece la capa]
var CPT_ROLE = { load: ["circle", 2.2], wave: ["circle", 0], blocks: ["grid", 0], cursor: ["circle", 1.15], burst: ["kind", 0], slash: ["slash", 0.12], arrow: ["circle", 1.0], mark: ["brush", 0.6], wipe: ["bars", 0], spark: ["circle", 0.1] };
function cpt_element(X, fn) {
    if (X.role != "in" && X.role != "trans") { fn(X); return; }
    var Z = CPT_ROLE[X.name], all = X.sel, i;
    for (i = 0; i < all.length; i++) {
        var L = all[i], t = X.t0 + i * X.stag, kind = Z[0] == "kind" ? (X.kind == "tri" ? "tri" : (X.kind == "circle" ? "circle" : "dia")) : Z[0], m0 = X.made.length, base = X.t0;
        X.sel = [L]; X.t0 = t;
        if (X.name != "wipe" && X.name != "blocks") {
            fn(X); // el elemento en si, encima de la capa
            for (var q = m0; q < X.made.length; q++) if (X.made[q].index > L.index) X.made[q].moveBefore(L);
        }
        if (X.dir == "lt" || X.dir == "rt" || X.dir == "lb" || X.dir == "rb") X.dir = X.dir; // Bloques usa esquinas
        cpt_reveal(X, L, t + X.D * Z[1], kind);
        cpt_mark(X, L);
        X.t0 = base;
    }
    X.sel = all;
}

// ================================================================ entrada desde el panel
// need: 1 = exige seleccion. Los que aceptan papel (role) exigen seleccion cuando es entrada o transicion.
function cpt_roleOk(fn) { return function (X) { cpt_element(X, fn); }; }
var CPT_DO = {
    neon: [cpt_neon, 1], flick: [cpt_flick, 1], drop: [cpt_drop, 1], stretch: [cpt_stretch, 1], write: [cpt_write, 1], select: [cpt_select, 1],
    boxes: [cpt_boxes, 1], cutout: [cpt_cutout, 1], pixel: [cpt_pixel, 1], shots: [cpt_shots, 1], trails: [cpt_trails, 1],
    streak: [cpt_streak, 0], lines: [cpt_lines, 0], arcs: [cpt_arcs, 0], spark: [cpt_roleOk(cpt_spark), 0], load: [cpt_roleOk(cpt_load), 0], wave: [cpt_roleOk(cpt_wave), 0], blocks: [cpt_roleOk(cpt_blocks), 0], cursor: [cpt_roleOk(cpt_cursor), 0],
    burst: [cpt_roleOk(cpt_burst), 0], slash: [cpt_roleOk(cpt_slash), 0], arrow: [cpt_roleOk(cpt_arrow), 0], mark: [cpt_roleOk(cpt_mark1), 0], wipe: [cpt_roleOk(cpt_wipe), 0]
};
function cpt_need(name, o) { return CPT_DO[name][1] || (o && (o.role == "in" || o.role == "trans")); }
var CPT_KEYS = ["dur", "stagger", "color", "width", "dir", "kind", "path", "grid", "label", "role", "glow", "join", "speed", "scale"];
// opciones con las que se hizo, guardadas en el comentario (para Ajustar)
function cpt_packO(o) { var s = []; for (var i = 0; i < CPT_KEYS.length; i++) { var k = CPT_KEYS[i]; if (o[k] !== undefined && o[k] !== "") s.push(k + "=" + encodeURIComponent(String(o[k]))); } return s.join("&"); }
function cpt_saveO(X, o, L) {
    if (!L) return;
    var c = String(L.comment || "").replace(new RegExp("\\s*\\{cpo:" + X.gid + ":[^}]*\\}", "g"), "");
    L.comment = c + " {cpo:" + X.gid + ":" + cpt_packO(o) + "}";
}
function cpt_loadO(c, gid) {
    for (var i = 1; i <= c.numLayers; i++) {
        var m = new RegExp("\\{cpo:" + gid + ":([^}]*)\\}").exec(String(c.layer(i).comment || ""));
        if (!m) continue;
        var o = {}, p = m[1].split("&");
        for (var j = 0; j < p.length; j++) { var q = p[j].indexOf("="); if (q > 0) o[p[j].substr(0, q)] = decodeURIComponent(p[j].substr(q + 1)); }
        return o;
    }
    return null;
}
function cpt_exec(c, name, o, sel, seed, t0) {
    var sp = Math.max(0.1, (Number(o.speed) || 100) / 100), sc = Math.max(0.1, (Number(o.scale) || 100) / 100);
    var X = { c: c, name: name, seed: seed, gid: String(new Date().getTime() % 1000000000) + Math.floor(Math.random() * 90 + 10), R: cpt_rng(seed), sel: sel, t0: t0, now: c.time, fd: c.frameDuration,
        D: Math.max(3, (Number(o.dur) || 15) / sp) * c.frameDuration, stag: (Number(o.stagger) || 0) * c.frameDuration / sp, col: cpt_hex(o.color), w: Number(o.width) || 1,
        dir: String(o.dir || "l"), kind: String(o.kind || ""), path: String(o.path || "azar"), grid: Number(o.grid) || 16, label: String(o.label || ""), role: String(o.role || ""),
        glow: String(o.glow) != "0", join: o.join === undefined || o.join === "" ? 100 : Number(o.join), made: [], sc: sc, k: Math.min(c.width, c.height) / 1080 * sc };
    CPT_DO[name][0](X);
    for (var i = 0; i < X.made.length; i++) X.made[i].selected = false;
    for (i = 0; i < sel.length; i++) try { sel[i].selected = true; } catch (e) {}
    for (i = 0; i < sel.length; i++) if (cpt_meta(sel[i], X.gid)) cpt_saveO(X, o, sel[i]);
    if (X.made.length) try { cpt_saveO(X, o, X.made[0]); } catch (e2) {}
    $.global.CPT_last = { comp: c.id, gid: X.gid, name: name, opts: o, seed: seed, users: cpt_ids(sel), t0: t0 };
    return X;
}
function cpt_ids(a) { var r = []; for (var i = 0; i < a.length; i++) r.push(a[i].id); return r; }
function cpt_sel(c) {
    var out = [], s = c.selectedLayers;
    for (var i = 0; i < s.length; i++) if (!cpt_isMade(s[i]) && !(s[i] instanceof CameraLayer) && !(s[i] instanceof LightLayer) && !s[i].nullLayer) out.push(s[i]);
    out.sort(function (a, b) { return a.index - b.index; });
    return out;
}
function cpt_err(e) { return "err:" + e.message + (e.line ? " (linea " + e.line + ")" : ""); }
function cpt_run(name, o) {
    var c = cpt_comp();
    if (!c) return "err:Abre una composicion (haz clic en su linea de tiempo).";
    if (!CPT_DO[name]) return "err:Animacion desconocida: " + name;
    var sel = cpt_sel(c);
    if (cpt_need(name, o) && !sel.length) return "err:Selecciona una o mas capas en la linea de tiempo.";
    app.beginUndoGroup("Captionation: " + name);
    try {
        // repetir la misma animacion sobre la misma capa la reemplaza
        // lo que entra en la capa reemplaza lo que ya tenia (la ultima gana); los adornos sueltos se suman
        var takes = cpt_need(name, o || {});
        for (var i = 0; i < sel.length; i++) { var a = cpt_metas(sel[i]); for (var q = 0; q < a.length; q++) if (a[q].name == name || (takes && CPT_DO[a[q].name] && cpt_need(a[q].name, cpt_loadO(c, a[q].gid) || {}))) cpt_removeGroup(c, a[q].gid); }
        var now = c.time;
        cpt_exec(c, name, o || {}, sel, Number(o.seed) || 1, now);
        c.time = now;
        app.endUndoGroup();
        return "ok:" + (sel.length || 1);
    } catch (e) { app.endUndoGroup(); return cpt_err(e); }
}
// lo seleccionado hecho aqui, o lo ultimo que se hizo
function cpt_target2(c) {
    var Z = $.global.CPT_last, s = c.selectedLayers, i, m = null, users = null;
    for (i = 0; i < s.length && !m; i++) m = cpt_meta(s[i]);
    if (Z && Z.comp == c.id && (!m || m.gid == Z.gid)) {
        users = [];
        for (i = 0; i < Z.users.length; i++) { var L = null; try { L = app.project.layerByID(Z.users[i]); } catch (e) {} if (L) users.push(L); }
        return { name: Z.name, t0: Z.t0, gid: Z.gid, seed: Z.seed, opts: Z.opts, users: users };
    }
    return m ? { name: m.name, t0: m.t0, gid: m.gid, seed: m.seed, opts: cpt_loadO(c, m.gid) || {}, users: null } : null;
}
function cpt_redo(change, keepSeed) {
    var c = cpt_comp();
    if (!c) return "err:Abre una composicion (haz clic en su linea de tiempo).";
    var T = cpt_target2(c), k, o = {};
    if (!T) return "err:Selecciona algo hecho con esta pestana para darle otra version.";
    for (k in T.opts) if (T.opts.hasOwnProperty(k)) o[k] = T.opts[k];
    for (k in change) if (change.hasOwnProperty(k) && k != "seed") o[k] = change[k];
    app.beginUndoGroup("Captionation: " + (keepSeed ? "ajustar" : "variante"));
    try {
        var now = c.time, back = cpt_removeGroup(c, T.gid), users = T.users || back;
        if (cpt_need(T.name, o) && !users.length) throw new Error("No encuentro las capas originales.");
        cpt_exec(c, T.name, o, users, keepSeed ? T.seed : (Number(change.seed) || 1), T.t0);
        c.time = now;
        app.endUndoGroup();
        return "ok:" + T.name;
    } catch (e) { app.endUndoGroup(); return cpt_err(e); }
}
function cpt_selInfo() {
    try {
        var c = app.project.activeItem; if (!(c && c instanceof CompItem)) return "none";
        var s = c.selectedLayers, out = [], seen = {}; if (!s.length) return "none";
        for (var i = 0; i < s.length; i++) { var a = cpt_metas(s[i]); for (var q = 0; q < a.length; q++) if (!seen[a[q].name]) { seen[a[q].name] = 1; out.push(a[q].name); } }
        return "ok:" + out.join(",");
    } catch (e) { return "none"; }
}
function cpt_variant(o) { return cpt_redo(o, false); }
function cpt_adjust(o) { return cpt_redo(o, true); }
// que animacion se afectaria y con que valores
function cpt_whatIs() {
    var c = cpt_comp();
    if (!c) return "err:Abre una composicion (haz clic en su linea de tiempo).";
    var T = cpt_target2(c);
    return T ? "ok:" + T.name : "err:Selecciona algo hecho con esta pestana para darle otra version.";
}
function cpt_info() {
    var c = cpt_comp();
    if (!c) return "err:Abre una composicion (haz clic en su linea de tiempo).";
    var T = cpt_target2(c);
    if (!T) return "err:Selecciona algo hecho con esta pestana.";
    var o = T.opts || {};
    return "ok:" + [T.name, o.speed || 100, o.scale || 100, o.width || 1, o.color || "#ffffff", o.stagger || 0].join("|");
}
// quita lo hecho en las capas seleccionadas
function cpt_remove() {
    var c = cpt_comp(), n = 0, i, g = {}, s, m;
    if (!c) return "err:Abre una composicion (haz clic en su linea de tiempo).";
    s = c.selectedLayers;
    for (i = 0; i < s.length; i++) { m = cpt_metas(s[i]); for (var q = 0; q < m.length; q++) g[m[q].gid] = 1; }
    app.beginUndoGroup("Captionation: quitar");
    try { for (var k in g) if (g.hasOwnProperty(k)) { cpt_removeGroup(c, k); n++; } } catch (e) { app.endUndoGroup(); return "err:" + e.message; }
    app.endUndoGroup();
    return n ? "ok:" + n : "err:Selecciona algo hecho con esta pestana.";
}
