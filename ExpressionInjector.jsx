/*
AE Dockable Expression Injector
Injects common expressions into selected properties.
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works: carries the AE Toolkit expression library, sorted into
categories, with a hint for what each one is for. Skips selected groups, tells
you when nothing could take an expression, and can remove expressions.
Every apply is one undo step.
*/
(function expressionInjector(thisObj) {
    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "Expression Injector", undefined, {resizeable: true});
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["fill", "top"];

        // <expression-library> generated from lab/ae-toolkit/expressions.json by scripts/sync-expressions.mjs
        var LIBRARY = [
            { category: "Motion", title: "Continuous Spin", use: "Rotation", desc: "Turns 45 degrees every second, forever.", code: "time * 45" },
            { category: "Motion", title: "Random Jitter", use: "Position, Rotation, Scale", desc: "Wiggles 2 times a second by up to 30 pixels or degrees.", code: "wiggle(2, 30)" },
            { category: "Motion", title: "Unique Wiggle", use: "Position", desc: "Each layer gets its own wiggle, seeded by its layer number.", code: "seedRandom(index, true); wiggle(1, 20)" },
            { category: "Motion", title: "Floating", use: "Position", desc: "Gentle 10 pixel drift up and down on top of the current position.", code: "y = Math.sin(time * 2) * 10; value + [0, y]" },
            { category: "Motion", title: "Breathing", use: "Scale", desc: "Pulses between 80% and 120%.", code: "s = Math.sin(time * 3) * 20 + 100; [s, s]" },
            { category: "Motion", title: "Pulse to a Beat", use: "Scale", desc: "Kicks to 115% on every beat and eases back. Change bpm to match your track.", code: "bpm = 120; beat = (time * bpm / 60) % 1; s = ease(beat, 0, 0.3, 115, 100); [s, s]" },
            { category: "Loops", title: "Loop (Cycle)", use: "Any property with 2 or more keyframes", desc: "Repeats the keyframes forever.", code: "loopOut(\"cycle\")" },
            { category: "Loops", title: "Loop (Ping Pong)", use: "Any property with 2 or more keyframes", desc: "Plays the keyframes forwards, then backwards, forever.", code: "loopOut(\"pingpong\")" },
            { category: "Loops", title: "Loop (Offset)", use: "Position, Rotation", desc: "Repeats the keyframes, each time starting from where the last one ended. Good for walk cycles.", code: "loopOut(\"offset\")" },
            { category: "Loops", title: "Inertia Bounce", use: "Position, Scale, Rotation", desc: "Overshoots and settles after each keyframe. Raise amp for more bounce, decay to settle faster.", code: "amp = 0.06; freq = 3; decay = 5; n = 0; if (numKeys > 0) { n = nearestKey(time).index; if (key(n).time > time) n--; } if (n > 0) { t = time - key(n).time; v = velocityAtTime(key(n).time - thisComp.frameDuration / 10); value + v * amp * Math.sin(freq * t * 2 * Math.PI) / Math.exp(decay * t); } else { value; }" },
            { category: "Opacity and colour", title: "Smooth Fade", use: "Opacity", desc: "Fades in and out between 0% and 100%.", code: "Math.sin(time * 2) * 50 + 50" },
            { category: "Opacity and colour", title: "Blink", use: "Opacity", desc: "On for one second, off for one second.", code: "Math.floor(time) % 2 == 0 ? 100 : 0" },
            { category: "Opacity and colour", title: "Strobe", use: "Opacity", desc: "Fast on and off, 5 flashes a second.", code: "Math.round(time * 10) % 2 == 0 ? 100 : 0" },
            { category: "Opacity and colour", title: "Colour Flash", use: "Any colour property", desc: "Switches between red and blue every second.", code: "time % 2 < 1 ? [1, 0, 0, 1] : [0, 0, 1, 1]" },
            { category: "Opacity and colour", title: "Fade by Distance", use: "Opacity", desc: "Fully visible at the centre of the comp, gone 500 pixels away.", code: "dist = length(position, [thisComp.width, thisComp.height] / 2); linear(dist, 0, 500, 100, 0)" },
            { category: "Text", title: "Typewriter", use: "Source Text", desc: "Types the layer's text out at 10 characters a second.", code: "value.substring(0, Math.floor(time * 10))" },
            { category: "Linking", title: "Sequence Delay", use: "Any animated property, on several layers", desc: "Each layer plays the same animation 0.2 seconds after the layer above it.", code: "valueAtTime(time - index * 0.2)" },
            { category: "Linking", title: "Follow a Layer", use: "Position", desc: "Sticks to a layer called \"Null 1\". Rename it to match yours.", code: "thisComp.layer(\"Null 1\").transform.position" },
            { category: "Linking", title: "React to Audio", use: "Opacity", desc: "Follows the music. First run Animation > Keyframe Assistant > Convert Audio to Keyframes on your audio layer.", code: "a = thisComp.layer(\"Audio Amplitude\").effect(\"Both Channels\")(\"Slider\"); linear(a, 0, 20, 0, 100)" },
            { category: "Linking", title: "Loop a Precomp", use: "Time Remap, on a precomp layer", desc: "Plays the precomp over and over for as long as the layer lasts.", code: "(time - startTime) % source.duration" }
        ];
        // </expression-library>

        var categories = [];
        for (var c = 0; c < LIBRARY.length; c++) {
            var seen = false;
            for (var k = 0; k < categories.length; k++) { if (categories[k] === LIBRARY[c].category) seen = true; }
            if (!seen) categories.push(LIBRARY[c].category);
        }
        categories.push("Remove");

        var catList = mainGroup.add("dropdownlist", undefined, categories);
        var exprList = mainGroup.add("dropdownlist", undefined, []);
        var hint = mainGroup.add("statictext", undefined, "", {multiline: true});
        hint.preferredSize = [220, 44];
        var current = [];

        function fillExpressions() {
            exprList.removeAll();
            current = [];
            var cat = catList.selection ? catList.selection.text : categories[0];
            if (cat === "Remove") {
                current.push({ title: "Remove Expression", use: "Any property", desc: "Clears the expression.", code: "" });
            } else {
                for (var i = 0; i < LIBRARY.length; i++) { if (LIBRARY[i].category === cat) current.push(LIBRARY[i]); }
            }
            for (var j = 0; j < current.length; j++) exprList.add("item", current[j].title);
            exprList.selection = 0;
        }
        function showHint() {
            var e = exprList.selection ? current[exprList.selection.index] : null;
            hint.text = e ? "Use on: " + e.use + "\r" + e.desc : "";
        }
        catList.onChange = function () { fillExpressions(); showHint(); };
        exprList.onChange = showHint;
        catList.selection = 0;
        fillExpressions();
        showHint();

        var applyButton = mainGroup.add("button", undefined, "Apply Expression");

        applyButton.onClick = function () {
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) { alert("Select a composition."); return; }
            var props = comp.selectedProperties;
            if (props.length === 0) { alert("Select a property to apply the expression."); return; }

            if (!exprList.selection) { alert("Pick an expression first."); return; }
            var expr = current[exprList.selection.index].code;
            var applied = 0;
            app.beginUndoGroup("Inject Expression");
            try {
                for (var i = 0; i < props.length; i++) {
                    // selected groups (like Transform) can not hold expressions, only their properties can
                    if (props[i].propertyType === PropertyType.PROPERTY && props[i].canSetExpression) {
                        props[i].expression = expr;
                        applied++;
                    }
                }
            } catch (err) {
                alert("Expression Injector: " + err.toString());
            } finally {
                app.endUndoGroup();
            }
            if (applied === 0) alert("None of the selected items can take an expression. Select a property such as Position or Opacity.");
        };

        // Footer
        var footerGroup = mainGroup.add("group");
        footerGroup.alignment = ["center", "bottom"];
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
