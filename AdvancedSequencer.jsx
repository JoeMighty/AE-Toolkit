/*
AE Dockable Advanced Sequencer
Sequences or staggers selected layers with frame-accurate offsets.
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works:
- Uses each layer's first visible frame (in point), so trimmed layers sequence
  back to back with no gaps, and stagger keeps trimmed layers in step.
- Negative offsets overlap layers. Every run is one undo step.
*/
(function advancedSequencer(thisObj) {
    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "Advanced Sequencer", undefined, {resizeable: true});
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["fill", "top"];

        // Order
        var orderPanel = mainGroup.add("panel", undefined, "Layer Order");
        orderPanel.orientation = "column";
        orderPanel.alignChildren = "left";
        var topRadio = orderPanel.add("radiobutton", undefined, "Top to Bottom");
        var bottomRadio = orderPanel.add("radiobutton", undefined, "Bottom to Top");
        topRadio.value = true;

        // Mode
        var modePanel = mainGroup.add("panel", undefined, "Sequence Mode");
        modePanel.orientation = "column";
        modePanel.alignChildren = "left";
        var staggerRadio = modePanel.add("radiobutton", undefined, "Stagger Start Times");
        var sequenceRadio = modePanel.add("radiobutton", undefined, "Sequence Back-to-Back");
        staggerRadio.value = true;

        // Offset
        var offsetGroup = mainGroup.add("group");
        offsetGroup.orientation = "row";
        offsetGroup.add("statictext", undefined, "Offset/Overlap (Frames):");
        var offsetInput = offsetGroup.add("edittext", undefined, "5");
        offsetInput.characters = 4;

        var runButton = mainGroup.add("button", undefined, "Sequence Layers");

        // Move a layer so its first visible frame (inPoint) lands on time t. Works for trimmed layers.
        function placeAt(layer, t) {
            layer.startTime += t - layer.inPoint;
        }

        runButton.onClick = function () {
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) { alert("Select a composition."); return; }
            var layers = comp.selectedLayers;
            if (layers.length < 2) { alert("Select at least 2 layers to sequence."); return; }

            var offsetFrames = parseInt(offsetInput.text, 10);
            if (isNaN(offsetFrames)) offsetFrames = 0;
            var timeOffset = offsetFrames * comp.frameDuration;

            app.beginUndoGroup("Advanced Sequencer");
            try {
                // Sort Layers
                layers.sort(topRadio.value
                    ? function (a, b) { return a.index - b.index; }
                    : function (a, b) { return b.index - a.index; });

                if (staggerRadio.value) {
                    // Stagger: each layer starts offset frames after the one before it
                    var baseTime = layers[0].inPoint;
                    for (var i = 1; i < layers.length; i++) {
                        placeAt(layers[i], baseTime + (i * timeOffset));
                    }
                } else {
                    // Sequence: each layer starts where the previous one ends (negative offset = overlap)
                    for (var j = 1; j < layers.length; j++) {
                        placeAt(layers[j], layers[j - 1].outPoint + timeOffset);
                    }
                }
            } catch (err) {
                alert("Advanced Sequencer: " + err.toString());
            } finally {
                app.endUndoGroup();
            }
        };

        // Footer
        var footerGroup = mainGroup.add("group");
        footerGroup.margins.top = 10;
        footerGroup.alignment = ["center", "bottom"];
        var creditText = footerGroup.add("statictext", undefined, "Created by JoeMighty");
        try { creditText.graphics.foregroundColor = creditText.graphics.newPen(creditText.graphics.PenType.SOLID_COLOR, [0.3, 0.6, 1], 1); } catch (e) {}
        creditText.addEventListener("mousedown", function(event) {
            if (event.button === 0) {
                var url = "https://github.com/JoeMighty/AE-Toolkit/";
                if ($.os.indexOf("Windows") !== -1) { system.callSystem('cmd.exe /c "explorer ' + url + '"'); } else { system.callSystem('open "' + url + '"'); }
            }
        });

        win.layout.layout(true);
        return win;
    }
    var myUI = buildUI(thisObj);
    if (myUI instanceof Window) { myUI.center(); myUI.show(); }
})(this);
