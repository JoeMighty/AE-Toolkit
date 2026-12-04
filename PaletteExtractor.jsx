/*
AE Dockable Palette Extractor
Samples colors from an image layer and generates a 5-color shape palette.
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works:
- Samples a 12 x 12 grid of small patches and groups them into up to 5 colours
  with k-means, so it finds the real palette. Near identical colours are merged
  and specks under 3% are ignored.
- Samples through a temporary null, so the expression never reads its own layer.
- Swatches are sorted dark to light, named with their hex code, and sized to the comp.
- Ignores transparent areas. Every run is one undo step.
*/
(function paletteExtractor(thisObj) {
    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "Palette Extractor", undefined, {resizeable: true});
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["fill", "top"];

        var runButton = mainGroup.add("button", undefined, "Extract 5-Color Palette");

        var GRID = 12;     // samples per side: 12 x 12 = 144 small patches
        var COLOURS = 5;

        // k-means on [r, g, b] samples. Deterministic: starts from the most different colours.
        function kmeans(samples, k) {
            var centres = [samples[0].slice(0)];
            while (centres.length < k && centres.length < samples.length) {
                var best = -1, bestD = -1;
                for (var i = 0; i < samples.length; i++) {
                    var dMin = Infinity;
                    for (var c = 0; c < centres.length; c++) dMin = Math.min(dMin, dist(samples[i], centres[c]));
                    if (dMin > bestD) { bestD = dMin; best = i; }
                }
                if (bestD <= 1e-6) break; // fewer distinct colours than k
                centres.push(samples[best].slice(0));
            }
            var assign = [];
            for (var iter = 0; iter < 20; iter++) {
                var moved = false;
                for (var s = 0; s < samples.length; s++) {
                    var nearest = 0, nd = Infinity;
                    for (var c2 = 0; c2 < centres.length; c2++) {
                        var d = dist(samples[s], centres[c2]);
                        if (d < nd) { nd = d; nearest = c2; }
                    }
                    if (assign[s] !== nearest) { assign[s] = nearest; moved = true; }
                }
                var sums = [], counts = [];
                for (var z = 0; z < centres.length; z++) { sums[z] = [0, 0, 0]; counts[z] = 0; }
                for (var s2 = 0; s2 < samples.length; s2++) {
                    var a = assign[s2];
                    sums[a][0] += samples[s2][0]; sums[a][1] += samples[s2][1]; sums[a][2] += samples[s2][2];
                    counts[a]++;
                }
                for (var z2 = 0; z2 < centres.length; z2++) {
                    if (counts[z2] > 0) centres[z2] = [sums[z2][0] / counts[z2], sums[z2][1] / counts[z2], sums[z2][2] / counts[z2]];
                }
                if (!moved) break;
            }
            // report each cluster by its median colour, which edge blends can not drag around
            var result = [];
            for (var r = 0; r < centres.length; r++) {
                var chans = [[], [], []];
                for (var q = 0; q < assign.length; q++) {
                    if (assign[q] === r) { chans[0].push(samples[q][0]); chans[1].push(samples[q][1]); chans[2].push(samples[q][2]); }
                }
                if (chans[0].length === 0) continue;
                result.push({ colour: [median(chans[0]), median(chans[1]), median(chans[2])], weight: chans[0].length / samples.length });
            }
            // tidy up: merge near identical swatches, drop specks under 3% of the image
            var merged = [];
            result.sort(function (x, y) { return y.weight - x.weight; });
            for (var m = 0; m < result.length; m++) {
                var into = -1;
                for (var e = 0; e < merged.length; e++) if (dist(result[m].colour, merged[e].colour) < 0.0025) { into = e; break; }
                if (into === -1) {
                    if (result[m].weight >= 0.03 || merged.length === 0) merged.push(result[m]);
                } else {
                    var tw = merged[into].weight + result[m].weight;
                    for (var ch = 0; ch < 3; ch++) merged[into].colour[ch] = (merged[into].colour[ch] * merged[into].weight + result[m].colour[ch] * result[m].weight) / tw;
                    merged[into].weight = tw;
                }
            }
            result = merged;
            // darkest to lightest reads well as a swatch row
            result.sort(function (x, y) { return luma(x.colour) - luma(y.colour); });
            return result;
        }
        function dist(p, q) {
            var dr = p[0] - q[0], dg = p[1] - q[1], db = p[2] - q[2];
            return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
        }
        function median(values) {
            values.sort(function (a, b) { return a - b; });
            var mid = Math.floor(values.length / 2);
            return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
        }
        function luma(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
        function hex(c) {
            var out = "#";
            for (var i = 0; i < 3; i++) {
                var v = Math.max(0, Math.min(255, Math.round(c[i] * 255))).toString(16);
                out += v.length < 2 ? "0" + v : v;
            }
            return out.toUpperCase();
        }

        function extract(comp, target) {
            var w = target.width, h = target.height;
            var t = comp.time;
            var samples = [];

            // A temporary null samples the image, so the expression never reads the layer it lives on.
            var probe = comp.layers.addNull();
            probe.name = "Palette Probe";
            var colour = probe.property("ADBE Effect Parade").addProperty("ADBE Color Control").property(1);
            try {
                var idx = target.index;
                // small patches, so a sample rarely straddles an edge between two colours
                var rx = w / (GRID * 8), ry = h / (GRID * 8);
                for (var gy = 0; gy < GRID; gy++) {
                    for (var gx = 0; gx < GRID; gx++) {
                        var px = (gx + 0.5) * w / GRID, py = (gy + 0.5) * h / GRID;
                        colour.expression = "thisComp.layer(" + idx + ").sampleImage([" + px + "," + py + "], [" + rx + "," + ry + "], false, time)";
                        var v = colour.valueAtTime(t, false);
                        if (v.length < 4 || v[3] > 0.05) samples.push([v[0], v[1], v[2]]);
                    }
                }
            } finally {
                probe.remove();
            }
            if (samples.length === 0) throw new Error("The layer looks fully transparent at the current time.");

            var palette = kmeans(samples, COLOURS);
            var boxSize = Math.round(Math.min(comp.width, comp.height) / 10);
            var spacing = Math.round(boxSize / 5);
            var totalWidth = (boxSize * palette.length) + (spacing * (palette.length - 1));
            var startX = (comp.width - totalWidth) / 2 + (boxSize / 2);

            for (var c = 0; c < palette.length; c++) {
                var col = palette[c].colour;
                var shapeLayer = comp.layers.addShape();
                shapeLayer.name = "Palette " + (c + 1) + " " + hex(col);
                var contents = shapeLayer.property("ADBE Root Vectors Group");
                contents.addProperty("ADBE Vector Shape - Rect").property("ADBE Vector Rect Size").setValue([boxSize, boxSize]);
                contents.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue([col[0], col[1], col[2], 1]);
                shapeLayer.property("ADBE Transform Group").property("ADBE Position").setValue([startX + (c * (boxSize + spacing)), comp.height - boxSize]);
            }
            return palette;
        }

        runButton.onClick = function () {
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) { alert("Select a comp."); return; }
            var layers = comp.selectedLayers;
            if (layers.length === 0 || !(layers[0] instanceof AVLayer) || !layers[0].source) { alert("Select an image, video or precomp layer."); return; }

            var palette = null;
            app.beginUndoGroup("Extract Palette");
            try {
                palette = extract(comp, layers[0]);
            } catch (err) {
                alert("Palette Extractor: " + err.message);
            } finally {
                app.endUndoGroup();
            }
            if (palette) {
                var names = [];
                for (var i = 0; i < palette.length; i++) names.push(hex(palette[i].colour));
                alert("Palette: " + names.join("  "));
            }
        };

        // Footer
        var footerGroup = mainGroup.add("group");
        footerGroup.margins.top = 10;
        var creditText = footerGroup.add("statictext", undefined, "Created by JoeMighty");
        try { creditText.graphics.foregroundColor = creditText.graphics.newPen(creditText.graphics.PenType.SOLID_COLOR, [0.3, 0.6, 1], 1); } catch (e) {}
        creditText.addEventListener("mousedown", function(event) {
            if (event.button === 0) {
                var url = "https://github.com/JoeMighty/";
                if ($.os.indexOf("Windows") !== -1) { system.callSystem('cmd.exe /c "explorer ' + url + '"'); } else { system.callSystem('open "' + url + '"'); }
            }
        });

        win.layout.layout(true);
        return win;
    }
    var myUI = buildUI(thisObj);
    if (myUI instanceof Window) { myUI.center(); myUI.show(); }
})(this);
