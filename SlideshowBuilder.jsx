/*
AE Dockable Slideshow Builder Panel

Features:
- Dockable ScriptUI panel
- Image only / Video only / Mixed modes
- Start from top or bottom layer
- Adjustable image duration
- Adjustable video duration
- Adjustable last slide hold duration
- Adjustable fade duration
- Multiple transition types
- Sequential arrangement
- Optional video trimming
- Crossfade support
- Trim composition to exact end
- Created by JoeMighty
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works:
- "Last Layer Hold" sets how long the last image stays on screen.
- Trimmed layers and videos line up by their first visible frame, so there are no gaps.
- Videos only run for what is left of the clip after its in point.
- Scale transitions work on 3D layers; fades longer than a slide are shortened to fit.
- Inputs are checked. Every run is one undo step.
*/

(function slideshowBuilder(thisObj) {

    function buildUI(thisObj) {

        var win = (thisObj instanceof Panel)
            ? thisObj
            : new Window("palette", "Slideshow Builder", undefined, {
                resizeable: true
            });

        // MAIN GROUP
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["fill", "top"];

        // CONTENT TYPE
        var typePanel = mainGroup.add("panel", undefined, "Content Type");
        typePanel.orientation = "column";
        typePanel.alignChildren = "left";

        var mixedRadio = typePanel.add("radiobutton", undefined, "Images + Videos");
        var imageRadio = typePanel.add("radiobutton", undefined, "Images Only");
        var videoRadio = typePanel.add("radiobutton", undefined, "Videos Only");

        mixedRadio.value = true;

        // ORDER
        var orderPanel = mainGroup.add("panel", undefined, "Layer Order");
        orderPanel.orientation = "column";
        orderPanel.alignChildren = "left";

        var bottomRadio = orderPanel.add("radiobutton", undefined, "Bottom to Top");
        var topRadio = orderPanel.add("radiobutton", undefined, "Top to Bottom");

        bottomRadio.value = true;

        // DURATIONS
        var durationPanel = mainGroup.add("panel", undefined, "Durations (Seconds)");
        durationPanel.orientation = "column";
        durationPanel.alignChildren = ["fill", "top"];

        function addInput(panel, label, defaultValue) {
            var group = panel.add("group");
            group.orientation = "row";
            group.add("statictext", undefined, label);
            var input = group.add("edittext", undefined, defaultValue);
            input.characters = 8;
            return input;
        }

        var imageDurationInput = addInput(durationPanel, "Image Duration:", "6");
        var videoDurationInput = addInput(durationPanel, "Max Video Duration:", "15");
        var fadeDurationInput = addInput(durationPanel, "Fade Duration:", "1");
        var lastHoldInput = addInput(durationPanel, "Last Layer Hold:", "7");

        // TRANSITIONS
        var transitionPanel = mainGroup.add("panel", undefined, "Transition Type");
        transitionPanel.orientation = "column";
        transitionPanel.alignChildren = ["fill", "top"];

        var transitionDropdown = transitionPanel.add("dropdownlist", undefined, [
            "Fade",
            "Fade + Scale",
            "Fade + Slide Left",
            "Fade + Slide Right",
            "Fade + Zoom In",
            "Fade + Zoom Out"
        ]);

        transitionDropdown.selection = 0;

        // OPTIONS
        var optionsPanel = mainGroup.add("panel", undefined, "Options");
        optionsPanel.orientation = "column";
        optionsPanel.alignChildren = "left";

        var trimVideosCheckbox = optionsPanel.add(
            "checkbox",
            undefined,
            "Trim videos to max duration"
        );
        trimVideosCheckbox.value = true;

        var clearKeysCheckbox = optionsPanel.add(
            "checkbox",
            undefined,
            "Clear existing opacity/transform keys"
        );
        clearKeysCheckbox.value = true;

        var trimCompCheckbox = optionsPanel.add(
            "checkbox",
            undefined,
            "Trim comp to exact end of last layer"
        );
        trimCompCheckbox.value = true;

        // BUTTON
        var runButton = mainGroup.add("button", undefined, "Build Slideshow");

        // LOGIC
        var VIDEO_EXTENSIONS = [".mp4", ".mov", ".avi", ".mxf", ".mkv", ".webm", ".m4v", ".mpg", ".mpeg"];

        function isVideoLayer(layer) {
            if (!layer.source) return false;
            var name = layer.source.name.toLowerCase();
            for (var v = 0; v < VIDEO_EXTENSIONS.length; v++) {
                var ext = VIDEO_EXTENSIONS[v];
                if (name.length >= ext.length && name.substr(name.length - ext.length) === ext) return true;
            }
            // footage without a known extension: trust AE when it says it is moving video
            try {
                if (layer.source instanceof FootageItem && layer.source.mainSource && layer.source.mainSource.isStill === false && layer.source.hasVideo && layer.source.duration > 0) return true;
            } catch (e) {}
            return false;
        }

        function readNumber(input, label, min) {
            var n = parseFloat(input.text);
            if (isNaN(n) || n < min) throw new Error(label + " must be a number of at least " + min + ".");
            return n;
        }

        function clearKeys(prop) {
            while (prop.numKeys > 0) { prop.removeKey(1); }
        }

        // 2D layers take [x, y], 3D layers need [x, y, z]
        function scaleValue(layer, s) {
            return layer.threeDLayer ? [s, s, s] : [s, s];
        }

        function buildSlideshow(comp, layers) {
            var IMAGE_DURATION = readNumber(imageDurationInput, "Image Duration", 0.1);
            var VIDEO_DURATION = readNumber(videoDurationInput, "Max Video Duration", 0.1);
            var FADE_DURATION = readNumber(fadeDurationInput, "Fade Duration", 0);
            var LAST_HOLD = readNumber(lastHoldInput, "Last Layer Hold", 0.1);
            var transitionType = transitionDropdown.selection.text;

            // SORTING
            layers.sort(bottomRadio.value
                ? function (a, b) { return b.index - a.index; }
                : function (a, b) { return a.index - b.index; });

            // FILTER TYPES first, so we know which slide is really the last one
            var slides = [];
            for (var s = 0; s < layers.length; s++) {
                var video = isVideoLayer(layers[s]);
                if (imageRadio.value && video) continue;
                if (videoRadio.value && !video) continue;
                slides.push({ layer: layers[s], isVideo: video });
            }
            if (slides.length === 0) throw new Error("None of the selected layers match the chosen content type.");

            var currentTime = 0;
            var end = 0;

            for (var i = 0; i < slides.length; i++) {
                var layer = slides[i].layer;
                var isLast = (i === slides.length - 1);

                // POSITION LAYER: line its first visible frame up with currentTime, even if it is trimmed
                layer.startTime += currentTime - layer.inPoint;

                var layerDuration;
                if (slides[i].isVideo) {
                    // what is left of the clip after its in point
                    var available = layer.source.duration - (layer.inPoint - layer.startTime);
                    layerDuration = trimVideosCheckbox.value ? Math.min(available, VIDEO_DURATION) : available;
                } else {
                    layerDuration = isLast ? LAST_HOLD : IMAGE_DURATION;
                }
                layer.outPoint = layer.inPoint + layerDuration;
                layerDuration = layer.outPoint - layer.inPoint; // AE may clamp video
                var fade = Math.min(FADE_DURATION, layerDuration / 2);

                var tr = layer.property("ADBE Transform Group");
                var opacity = tr.property("ADBE Opacity");
                var position = tr.property("ADBE Position");
                var scale = tr.property("ADBE Scale");

                if (clearKeysCheckbox.value) {
                    clearKeys(opacity);
                    clearKeys(position);
                    clearKeys(scale);
                }

                // FADE
                if (fade > 0) {
                    opacity.setValueAtTime(currentTime, 0);
                    opacity.setValueAtTime(currentTime + fade, 100);
                    opacity.setValueAtTime(currentTime + layerDuration - fade, 100);
                    opacity.setValueAtTime(currentTime + layerDuration, 0);
                }

                // TRANSITIONS
                if (transitionType === "Fade + Scale") {
                    scale.setValueAtTime(currentTime, scaleValue(layer, 110));
                    scale.setValueAtTime(currentTime + Math.max(fade, comp.frameDuration), scaleValue(layer, 100));
                }
                if (transitionType === "Fade + Zoom In") {
                    scale.setValueAtTime(currentTime, scaleValue(layer, 100));
                    scale.setValueAtTime(currentTime + layerDuration, scaleValue(layer, 115));
                }
                if (transitionType === "Fade + Zoom Out") {
                    scale.setValueAtTime(currentTime, scaleValue(layer, 115));
                    scale.setValueAtTime(currentTime + layerDuration, scaleValue(layer, 100));
                }
                if (transitionType === "Fade + Slide Left" || transitionType === "Fade + Slide Right") {
                    var pos = position.valueAtTime(currentTime, true);
                    var dx = transitionType === "Fade + Slide Left" ? 150 : -150;
                    var from = pos.slice(0);
                    from[0] = pos[0] + dx;
                    position.setValueAtTime(currentTime, from);
                    position.setValueAtTime(currentTime + Math.max(fade, comp.frameDuration), pos);
                }

                end = currentTime + layerDuration;
                // NEXT LAYER starts as this one begins to fade out (crossfade)
                currentTime += (layerDuration - fade);
            }

            // COMP DURATION
            if (trimCompCheckbox.value) {
                comp.duration = end;
            } else if (comp.duration < end) {
                comp.duration = end;
            }
            return slides.length;
        }

        runButton.onClick = function () {
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) { alert("Please select a composition."); return; }
            var layers = comp.selectedLayers;
            if (layers.length === 0) { alert("Please select layers."); return; }

            var count = 0;
            app.beginUndoGroup("Build Slideshow");
            try {
                count = buildSlideshow(comp, layers);
            } catch (err) {
                alert("Slideshow Builder: " + err.message);
            } finally {
                app.endUndoGroup();
            }
            if (count > 0) alert("Slideshow complete: " + count + " slides.");
        };

        // FOOTER (LINK)
        var footerGroup = mainGroup.add("group");
        footerGroup.orientation = "row";
        footerGroup.alignment = ["center", "bottom"];
        footerGroup.margins.top = 10;

        var creditText = footerGroup.add("statictext", undefined, "Created by JoeMighty");
        creditText.helpTip = "Click to visit GitHub profile";
        
        // Attempt to style text to look clickable (Works in newer AE versions)
        try {
            creditText.graphics.foregroundColor = creditText.graphics.newPen(creditText.graphics.PenType.SOLID_COLOR, [0.3, 0.6, 1], 1);
        } catch (e) {}

        creditText.addEventListener("mousedown", function(event) {
            if (event.button === 0) { // Left click
                var url = "https://github.com/JoeMighty/";
                if ($.os.indexOf("Windows") !== -1) {
                    system.callSystem('cmd.exe /c "explorer ' + url + '"');
                } else {
                    system.callSystem('open "' + url + '"');
                }
            }
        });

        // RESIZE
        win.layout.layout(true);
        win.layout.resize();
        win.onResizing = win.onResize = function() {
            this.layout.resize();
        };

        return win;
    }

    var myUI = buildUI(thisObj);

    if (myUI instanceof Window) {
        myUI.center();
        myUI.show();
    }

})(this);
