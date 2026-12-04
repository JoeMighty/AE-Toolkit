/*
AE Dockable Subtitle Importer
Parses an SRT file and creates a text layer with source text keyframes.
Part of AE Toolkit by JoeMighty: https://github.com/JoeMighty/AE-Toolkit

How it works:
- Reads Windows (CRLF), Mac and Linux line endings, a UTF-8 byte order mark,
  and both "00:00:01,000" and "00:00:01.000" timestamps.
- Text is blank before the first subtitle and between subtitles.
- Strips <i>, <b> and <font> tags that AE would print literally.
- Centres the text near the bottom of the frame. Every import is one undo step.
*/
(function subtitleImporter(thisObj) {
    // "00:00:01,500" or "00:00:01.500" -> 1.5 seconds
    function parseTime(timeStr) {
        var m = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/.exec(timeStr);
        if (!m) return NaN;
        var ms = m[4];
        while (ms.length < 3) ms += "0";
        return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10) + parseInt(ms, 10) / 1000;
    }

    function trim(s) {
        return s.replace(/^\s+|\s+$/g, "");
    }

    // Returns [{start, end, text}] in file order. Exposed for testing as $.global.__parseSrt when present.
    function parseSrt(content) {
        var text = content.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
        var blocks = text.split(/\n[ \t]*\n+/);
        var cues = [];
        for (var b = 0; b < blocks.length; b++) {
            var lines = trim(blocks[b]).split("\n");
            if (lines.length < 2) continue;
            // the timing line is the first line containing -->
            var tIndex = -1;
            for (var l = 0; l < lines.length && l < 3; l++) {
                if (lines[l].indexOf("-->") !== -1) { tIndex = l; break; }
            }
            if (tIndex === -1) continue;
            var parts = lines[tIndex].split("-->");
            var start = parseTime(parts[0]);
            var end = parseTime(parts[1]);
            if (isNaN(start) || isNaN(end) || end <= start) continue;
            var body = lines.slice(tIndex + 1).join("\r");
            body = body.replace(/<\/?(i|b|u|font)[^>]*>/gi, "");
            body = trim(body);
            if (body === "") continue;
            cues.push({ start: start, end: end, text: body });
        }
        cues.sort(function (a, b) { return a.start - b.start; });
        return cues;
    }

    function importSubtitles(comp, content) {
        var cues = parseSrt(content);
        if (cues.length === 0) { alert("No subtitles found in that file."); return 0; }

        var textLayer = comp.layers.addText("Subtitles");
        textLayer.name = "Subtitles";
        var sourceText = textLayer.property("ADBE Text Properties").property("ADBE Text Document");

        // Style: centred, near the bottom
        var doc = sourceText.value;
        try {
            doc.justification = ParagraphJustification.CENTER_JUSTIFY;
            doc.fontSize = Math.round(comp.height / 18);
        } catch (e) {}

        // reuse the one styled document for every key, only the words change
        function keyAt(t, str) {
            doc.text = str;
            sourceText.setValueAtTime(t, doc);
        }

        // blank before the first cue
        if (cues[0].start > 0) keyAt(0, "");
        for (var i = 0; i < cues.length; i++) {
            keyAt(cues[i].start, cues[i].text);
            var next = cues[i + 1];
            // clear the text at the end, unless the next cue starts right away
            if (!next || next.start > cues[i].end + 0.0005) keyAt(cues[i].end, "");
        }
        for (var k = 1; k <= sourceText.numKeys; k++) {
            sourceText.setInterpolationTypeAtKey(k, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD);
        }

        var tr = textLayer.property("ADBE Transform Group");
        tr.property("ADBE Position").setValue([comp.width / 2, comp.height * 0.88]);
        textLayer.inPoint = 0;
        textLayer.outPoint = Math.max(comp.duration, cues[cues.length - 1].end);
        return cues.length;
    }

    function buildUI(thisObj) {
        var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "Subtitle Importer", undefined, {resizeable: true});
        var mainGroup = win.add("group");
        mainGroup.orientation = "column";
        mainGroup.alignChildren = ["fill", "top"];

        var runButton = mainGroup.add("button", undefined, "Select .SRT File & Import");

        runButton.onClick = function () {
            var comp = app.project.activeItem;
            if (!comp || !(comp instanceof CompItem)) { alert("Please select a composition first."); return; }

            var srtFile = File.openDialog("Select an SRT file", "*.srt", false);
            if (!srtFile) return;

            srtFile.encoding = "UTF-8";
            if (!srtFile.open("r")) { alert("Could not open that file."); return; }
            var content = srtFile.read();
            srtFile.close();

            var count = 0;
            app.beginUndoGroup("Import Subtitles");
            try {
                count = importSubtitles(comp, content);
            } catch (err) {
                alert("Subtitle Importer: " + err.toString());
            } finally {
                app.endUndoGroup();
            }
            if (count > 0) alert(count + " subtitles imported.");
        };

        // Footer
        var footerGroup = mainGroup.add("group");
        footerGroup.alignment = ["center", "bottom"];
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
