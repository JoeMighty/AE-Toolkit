/*
AE Dockable Anchor Point Manager
Snaps layer anchor points to 9 different sectors without moving the layer.
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works:
- Works out the new position with a temporary expression, so rotation, scale
  and parenting are all respected and the layer never moves.
- Works on layers with keyframed anchor point or position (sets a key at the current time).
- Skips cameras and lights. Every click is one undo step.
*/
(function anchorManager(thisObj) {
    function transformOf(layer) {
        return layer.property("ADBE Transform Group");
    }

    // Comp space point for a layer space point, evaluated by AE itself through a temporary expression.
    function layerToParentSpace(layer, pt, t) {
        var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Point3D Control");
        var p = fx.property(1);
        var expr = "var p = toComp([" + pt[0] + "," + pt[1] + "," + pt[2] + "]);\r" +
                   (layer.parent ? "var q = parent.fromComp(p);\r" : "var q = p;\r") +
                   "[q[0], q[1], q.length > 2 ? q[2] : 0];";
        p.expression = expr;
        var v = p.valueAtTime(t, false);
        fx.remove();
        return [v[0], v[1], v[2]];
    }

    function setProp(prop, value, t) {
        if (prop.numKeys > 0) {
            prop.setValueAtTime(t, value);
        } else {
            prop.setValue(value);
        }
    }

    function setAnchor(xMult, yMult) {
        var comp = app.project.activeItem;
        if (!comp || !(comp instanceof CompItem)) { alert("Select a composition first."); return; }
        var layers = comp.selectedLayers;
        if (layers.length === 0) { alert("Select one or more layers."); return; }

        app.beginUndoGroup("Move Anchor Point");
        var skipped = 0;
        try {
            for (var i = 0; i < layers.length; i++) {
                var layer = layers[i];
                if (!(layer instanceof AVLayer) || !layer.property("ADBE Effect Parade")) { skipped++; continue; }

                var t = comp.time;
                var tr = transformOf(layer);
                var anchorProp = tr.property("ADBE Anchor Point");
                var posProp = tr.property("ADBE Position");
                var rect = layer.sourceRectAtTime(t, false);
                var oldAnchor = anchorProp.valueAtTime(t, false);

                var newAnchor = [
                    rect.left + (rect.width * xMult),
                    rect.top + (rect.height * yMult),
                    oldAnchor.length > 2 ? oldAnchor[2] : 0
                ];

                // Where the new anchor currently sits, in the space the position lives in
                var newPos = layerToParentSpace(layer, newAnchor, t);
                var oldPos = posProp.valueAtTime(t, false);
                if (oldPos.length < 3 || !layer.threeDLayer) newPos[2] = oldPos.length > 2 ? oldPos[2] : 0;

                setProp(anchorProp, newAnchor, t);
                setProp(posProp, newPos, t);
            }
        } catch (err) {
            alert("Anchor Manager: " + err.toString());
        } finally {
            app.endUndoGroup();
        }
        if (skipped > 0) alert(skipped + " layer(s) skipped (cameras and lights have no anchor box).");
    }

    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "Anchor Manager", undefined, {resizeable: true});
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["center", "top"];

        var gridGroup = mainGroup.add("group");
        gridGroup.orientation = "column";
        gridGroup.spacing = 2;

        function addRow(parent) {
            var row = parent.add("group");
            row.orientation = "row";
            row.spacing = 2;
            return row;
        }

        var rows = [addRow(gridGroup), addRow(gridGroup), addRow(gridGroup)];
        var labels = [["TL", "TC", "TR"], ["ML", "MC", "MR"], ["BL", "BC", "BR"]];
        var btnSize = [0, 0, 35, 35];

        function bind(btn, x, y) {
            btn.onClick = function () { setAnchor(x, y); };
        }
        for (var r = 0; r < 3; r++) {
            for (var c = 0; c < 3; c++) {
                bind(rows[r].add("button", btnSize, labels[r][c]), c / 2, r / 2);
            }
        }

        // Footer
        var footerGroup = mainGroup.add("group");
        footerGroup.margins.top = 10;
        var creditText = footerGroup.add("statictext", undefined, "Created by JoeMighty");
        try { creditText.graphics.foregroundColor = creditText.graphics.newPen(creditText.graphics.PenType.SOLID_COLOR, [0.3, 0.6, 1], 1); } catch (e) {}
        creditText.addEventListener("mousedown", function (event) {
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
