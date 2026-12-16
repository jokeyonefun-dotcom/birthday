(function () {
  "use strict";

  var DEFAULTS = {
    name: "亲爱的老婆",
    fromName: "你的老公",
    wish: "愿你永远被爱，被温柔以待",
    music: "assets/music.mp3",
    candles: 5,
    title: "生日快乐",
  };

  var cfg = Object.assign({}, DEFAULTS, window.BIRTHDAY_CONFIG || {});
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var story = document.getElementById("story");
  var openBtn = document.getElementById("open-btn");
  var musicBtn = document.getElementById("music-toggle");
  var finale = document.getElementById("finale");
  var hitsWrap = document.getElementById("candle-hits");
  var opened = false;
  var finished = false;
  var cakeReady = false;

  document.title = cfg.name + "，生日快乐";
  document.getElementById("gate-name").textContent = cfg.name;
  document.getElementById("hero-name").textContent = cfg.name;
  document.getElementById("finale-name").textContent = cfg.name;
  document.getElementById("finale-title").textContent = cfg.title;
  fillTitle(document.getElementById("hero-title"), cfg.title);

  var audio = null;
  var audioCtx = null;
  var mode = "none";
  var musicOn = false;
  var synthOn = false;
  var synthTimer = 0;
  var nextTime = 0;
  var step = 0;
  var MELODY = [
    [523.25, 0.32], [659.25, 0.32], [783.99, 0.32], [880.0, 0.48],
    [783.99, 0.32], [659.25, 0.32], [698.46, 0.64], [0, 0.22],
    [587.33, 0.32], [698.46, 0.32], [880.0, 0.32], [1046.5, 0.48],
    [880.0, 0.32], [783.99, 0.32], [659.25, 0.72], [0, 0.42],
  ];

  var candleCount = Math.max(1, Math.min(9, parseInt(cfg.candles, 10) || 5));
  var candleOut = [];
  var hits = [];
  var lit = candleCount;
  var listening = false;
  var micStream = null;
  var micCtx = null;
  var micFrame = 0;
  var hotFrames = 0;
  var lastBlow = 0;

  var ambient = document.getElementById("ambient");
  var actx = ambient.getContext("2d");
  var field = [];
  var cake = [];
  var cakePhoto = new Image();
  var dimCake = document.createElement("canvas");
  cakePhoto.onload = function () {
    dimCake.width = cakePhoto.width;
    dimCake.height = cakePhoto.height;
    var ctx = dimCake.getContext("2d");
    ctx.drawImage(cakePhoto, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "#100b19";
    ctx.fillRect(0, 0, dimCake.width, dimCake.height);
  };
  dimCake.height = 0;
  cakePhoto.src = "assets/cake.webp";
  var light = 1;
  var smoke = [];
  var skyOn = true;
  var skyMode = "drift";
  var warpT = 0;
  var formT = 0;
  var viewW = 1;
  var viewH = 1;
  var lastTs = 0;
  var STAR_COLORS = ["#ffffff", "#fff6ea", "#d5e4ff", "#f6d58a", "#ffe0ea"];
  var ROLE_COLORS = {
    plate: ["#fff6ea", "#f6d58a", "#ffffff"],
    bot: ["#ffb7cb", "#f094b0", "#fff0f4"],
    mid: ["#ffd5e4", "#f6d58a", "#fffaf2"],
    top: ["#ffffff", "#ffe4ee", "#f6d58a"],
    stick: ["#fff6ea", "#f0d2a4"],
    flame: ["#fff6c8", "#ffb347", "#ff7a3c"],
  };

  openBtn.addEventListener("click", openSurprise);
  musicBtn.addEventListener("click", toggleMusic);

  function fillTitle(el, text) {
    el.textContent = "";
    String(text).split("").forEach(function (ch, i) {
      var span = document.createElement("span");
      span.className = "char";
      span.textContent = ch;
      span.style.animationDelay = 0.15 + i * 0.12 + "s";
      el.appendChild(span);
    });
  }

  function openSurprise() {
    if (opened) return;
    opened = true;
    openBtn.disabled = true;
    unlockAudio();
    startMusic();
    document.body.classList.add("is-opening");
    window.setTimeout(function () {
      document.body.classList.add("is-open");
      musicBtn.hidden = false;
      if (reduceMotion) revealCopy();
    }, 420);
    if (reduceMotion) {
      skyMode = "form";
      formT = 2;
      cake.forEach(function (star) {
        placeCake(star);
        star.sx = star.tx;
        star.sy = star.ty;
        star.seeking = true;
      });
      cakeReady = true;
      layoutHits();
      hitsWrap.hidden = false;
    } else {
      skyMode = "warp";
      warpT = 0;
    }
  }

  function revealCopy() {
    document.body.classList.add("show-copy");
    story.removeAttribute("inert");
    cakeReady = true;
    layoutHits();
    hitsWrap.hidden = false;
  }

  function unlockAudio() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
  }

  function startMusic() {
    audio = new Audio();
    audio.preload = "auto";
    audio.loop = true;
    audio.volume = 0.85;
    audio.src = cfg.music;
    var failed = false;
    audio.addEventListener("error", function () {
      failed = true;
      if (mode !== "file") ensureSynth();
    });
    try {
      var pending = audio.play();
      if (pending && pending.then) {
        pending.then(function () {
          if (failed) return;
          mode = "file";
          musicOn = true;
          if (audioCtx && audioCtx.state === "running") audioCtx.suspend();
          paintMusic();
        }).catch(function () {
          ensureSynth();
        });
      } else {
        ensureSynth();
      }
    } catch (err) {
      ensureSynth();
    }
    musicOn = true;
    paintMusic();
  }

  function ensureSynth() {
    if (mode === "file" || mode === "synth") return;
    if (!audioCtx) return;
    mode = "synth";
    musicOn = true;
    synthOn = true;
    nextTime = audioCtx.currentTime + 0.08;
    step = 0;
    scheduleSynth();
    paintMusic();
  }

  function scheduleSynth() {
    if (!synthOn || !audioCtx) return;
    if (nextTime < audioCtx.currentTime) nextTime = audioCtx.currentTime + 0.05;
    var horizon = audioCtx.currentTime + 0.28;
    while (nextTime < horizon) {
      var note = MELODY[step % MELODY.length];
      if (note[0]) playNote(note[0], nextTime, note[1]);
      nextTime += note[1];
      step += 1;
    }
    synthTimer = window.setTimeout(scheduleSynth, 70);
  }

  function playNote(freq, when, dur) {
    var osc = audioCtx.createOscillator();
    var low = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    var lowGain = audioCtx.createGain();
    osc.type = "sine";
    low.type = "triangle";
    osc.frequency.value = freq;
    low.frequency.value = freq / 2;
    lowGain.gain.value = 0.22;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(0.2, when + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(0.12, dur * 0.95));
    osc.connect(gain);
    low.connect(lowGain);
    lowGain.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(when);
    low.start(when);
    osc.stop(when + dur + 0.02);
    low.stop(when + dur + 0.02);
  }

  function toggleMusic() {
    if (mode === "file" && audio) {
      if (audio.paused) {
        audio.play();
        musicOn = true;
      } else {
        audio.pause();
        musicOn = false;
      }
    } else if (mode === "synth" && audioCtx) {
      if (musicOn) {
        musicOn = false;
        synthOn = false;
        window.clearTimeout(synthTimer);
        audioCtx.suspend();
      } else {
        musicOn = true;
        synthOn = true;
        audioCtx.resume();
        scheduleSynth();
      }
    } else {
      unlockAudio();
      ensureSynth();
      return;
    }
    paintMusic();
  }

  function paintMusic() {
    musicBtn.classList.toggle("is-on", musicOn);
    musicBtn.setAttribute("aria-pressed", musicOn ? "true" : "false");
    musicBtn.setAttribute("aria-label", musicOn ? "暂停音乐" : "播放音乐");
  }

  function resizeAmbient() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    ambient.width = Math.floor(viewW * dpr);
    ambient.height = Math.floor(viewH * dpr);
    ambient.style.width = viewW + "px";
    ambient.style.height = viewH + "px";
    actx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutHits();
  }

  function makeFieldStar(spread) {
    return {
      x: (Math.random() * 2 - 1) * (spread || 1.5),
      y: (Math.random() * 2 - 1) * 1.15,
      z: 0.25 + Math.random() * 2.6,
      mag: 0.35 + Math.random() * 1.5,
      drift: 0.25 + Math.random() * 1,
      phase: Math.random() * Math.PI * 2,
      color: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
      sparkle: Math.random() < 0.018,
    };
  }

  function pushPoint(list, x, y, role, candle) {
    var colors = ROLE_COLORS[role];
    list.push({
      nx: x,
      ny: y,
      role: role,
      candle: candle == null ? -1 : candle,
      color: colors[Math.floor(Math.random() * colors.length)],
      mag: role === "flame" ? 1.5 + Math.random() * 0.8 : 0.7 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2,
      delay: Math.max(0, (y + 1.15) * 0.42 + Math.random() * 0.18),
      fade: 1,
      seeking: false,
      x: (Math.random() * 2 - 1) * 1.8,
      y: (Math.random() * 2 - 1) * 1.3,
      z: 0.35 + Math.random() * 2.2,
      sx: 0,
      sy: 0,
      tx: 0,
      ty: 0,
    });
  }

  function fillTier(list, rx, bottom, height, n, role) {
    var top = bottom + height;
    var i;
    for (i = 0; i < n * 0.42; i += 1) {
      var a = Math.random() * Math.PI * 2;
      var r = Math.sqrt(Math.random());
      pushPoint(list, Math.cos(a) * rx * r, top + Math.sin(a) * height * 0.2 * r, role);
    }
    for (i = 0; i < n * 0.58; i += 1) {
      var x = (Math.random() * 2 - 1) * rx;
      var y = bottom + Math.random() * height;
      pushPoint(list, x, y, role);
    }
    var outline = Math.round(n * 0.28);
    for (i = 0; i < outline; i += 1) {
      var t = i / outline;
      var side = t < 0.5 ? -1 : 1;
      pushPoint(list, Math.cos(t * Math.PI * 2) * rx, top + Math.sin(t * Math.PI * 2) * height * 0.16, role);
      pushPoint(list, side * rx * (0.94 + Math.random() * 0.06), bottom + Math.random() * height, role);
    }
  }

  function buildCakeStars() {
    var density = Math.min(window.innerWidth, window.innerHeight) < 760 ? 0.62 : 1;
    var pts = [];
    fillTier(pts, 1.22, -1.22, 0.16, Math.round(70 * density), "plate");
    fillTier(pts, 1.0, -0.98, 0.4, Math.round(120 * density), "bot");
    fillTier(pts, 0.74, -0.5, 0.34, Math.round(96 * density), "mid");
    fillTier(pts, 0.48, -0.08, 0.28, Math.round(72 * density), "top");
    var span = candleCount === 1 ? 0 : 0.7 / (candleCount - 1);
    var c, k;
    for (c = 0; c < candleCount; c += 1) {
      var cx = (c - (candleCount - 1) / 2) * span;
      for (k = 0; k < Math.round(9 * density); k += 1) {
        pushPoint(pts, cx + (Math.random() - 0.5) * 0.035, 0.24 + k * 0.055, "stick", c);
      }
      for (k = 0; k < Math.round(12 * density); k += 1) {
        pushPoint(
          pts,
          cx + (Math.random() - 0.5) * 0.07,
          0.78 + Math.random() * 0.2,
          "flame",
          c
        );
      }
    }
    cake = pts;
  }

  function cakeOrigin() {
    var s = Math.min(viewW * 0.34, viewH * 0.21, 220);
    return { cx: viewW / 2, cy: viewH * 0.51, s: s };
  }

  function placeCake(star) {
    var o = cakeOrigin();
    star.tx = o.cx + star.nx * o.s;
    star.ty = o.cy - star.ny * o.s;
  }

  var lookX = 0;
  var lookY = 0;

  function project(star) {
    var f = Math.min(viewW, viewH) * 0.78;
    return {
      x: viewW / 2 + lookX + (star.x / star.z) * f,
      y: viewH / 2 + lookY + (star.y / star.z) * f,
      r: Math.min(3.4, (0.85 / star.z) * star.mag),
    };
  }

  function beginSeek() {
    cake.forEach(function (star) {
      var p = project(star);
      var off = !isFinite(p.x) || !isFinite(p.y) || p.x < -80 || p.x > viewW + 80 || p.y < -80 || p.y > viewH + 80;
      if (off) {
        var ang = Math.random() * Math.PI * 2;
        var dist = Math.max(viewW, viewH) * 0.55;
        star.sx = viewW / 2 + Math.cos(ang) * dist;
        star.sy = viewH / 2 + Math.sin(ang) * dist;
      } else {
        star.sx = p.x;
        star.sy = p.y;
      }
      star.seeking = true;
      placeCake(star);
    });
  }

  function candlePosition(i) {
    return {
      x: (i - (candleCount - 1) / 2) * (0.7 / Math.max(1, candleCount - 1)),
      y: -0.19 + (i % 2 ? -0.055 : 0.045)
    };
  }

  function layoutHits() {
    var o = cakeOrigin();
    hits.forEach(function (btn, i) {
      var pos = candlePosition(i);
      btn.style.left = o.cx + pos.x * o.s + "px";
      btn.style.top = o.cy + (pos.y - 0.68) * o.s + "px";
      btn.style.width = Math.min(52, o.s * 0.7 / Math.max(1, candleCount - 1)) + "px";
    });
  }

  function drawCandle(i, t) {
    var c = actx;
    var pos = candlePosition(i);
    c.save();
    c.translate(pos.x, pos.y);
    var shadow = c.createRadialGradient(0, 0, 0, 0, 0, 0.09);
    shadow.addColorStop(0, "#491a08b0");
    shadow.addColorStop(1, "#491a0800");
    c.save();
    c.scale(1, 0.34);
    c.fillStyle = shadow;
    c.fillRect(-0.09, -0.09, 0.18, 0.18);
    c.restore();

    var wax = c.createLinearGradient(-0.021, 0, 0.021, 0);
    wax.addColorStop(0, "#995c32");
    wax.addColorStop(0.32, "#fff1c9");
    wax.addColorStop(0.72, "#d9a76e");
    wax.addColorStop(1, "#7d401f");
    c.fillStyle = wax;
    c.fillRect(-0.021, -0.55, 0.042, 0.55);
    c.fillStyle = "#351e14";
    c.fillRect(-0.004, -0.599, 0.008, 0.05);
    c.translate(0, -0.59);
    if (candleOut[i]) {
      var age = (performance.now() - smoke[i]) / 1000;
      if (!reduceMotion && age < 1) {
        c.globalAlpha *= 0.32 * (1 - age);
        c.strokeStyle = "#e8e2da";
        c.lineWidth = 0.009 + age * 0.018;
        c.beginPath();
        c.moveTo(0, -age * 0.2);
        c.bezierCurveTo(-0.09, -age * 0.36, 0.14, -age * 0.46, -0.04, -age * 0.72);
        c.stroke();
      }
    } else {
      var phase = t * 9 + i * 4;
      var sway = reduceMotion ? 0 : Math.sin(phase) * 0.012 + Math.sin(phase * 2.3) * 0.006;
      var glow = c.createRadialGradient(0, -0.065, 0, 0, -0.065, 0.38);
      glow.addColorStop(0, "#fff5c8");
      glow.addColorStop(0.14, "#ffa72799");
      glow.addColorStop(0.42, "#ff72102b");
      glow.addColorStop(1, "#ff620000");
      c.fillStyle = glow;
      c.fillRect(-0.4, -0.46, 0.8, 0.8);
      var flame = c.createLinearGradient(0, 0.02, 0, -0.18);
      flame.addColorStop(0, "#7391ff");
      flame.addColorStop(0.18, "#fffdea");
      flame.addColorStop(0.63, "#fff5b0");
      flame.addColorStop(1, "#ff901c");
      c.fillStyle = flame;
      c.beginPath();
      c.moveTo(0, 0.012);
      c.bezierCurveTo(-0.067, 0, -0.023, -0.115, sway, -0.17 + sway);
      c.bezierCurveTo(0.035 + sway, -0.09, 0.055, 0, 0, 0.012);
      c.fill();
    }
    c.restore();
  }

  function drawCake(t, opacity, dt) {
    var o = cakeOrigin();
    actx.save();
    actx.translate(o.cx, o.cy);
    actx.scale(o.s, o.s);
    actx.globalAlpha = opacity;
    actx.drawImage(cakePhoto, -1.26, -0.55, 2.52, 1.68);
    light += (lit / candleCount - light) * Math.min(1, dt * 7);
    actx.globalAlpha = opacity * (1 - light) * 0.72;
    actx.drawImage(dimCake, -1.26, -0.55, 2.52, 1.68);
    actx.globalAlpha = opacity;
    for (var i = 0; i < candleCount; i++) drawCandle(i, t);
    actx.restore();
  }

  function buildHits() {
    for (var i = 0; i < candleCount; i += 1) {
      candleOut.push(false);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "candle-hit";
      btn.setAttribute("aria-label", "吹灭这根蜡烛");
      btn.dataset.index = String(i);
      btn.addEventListener("click", function (event) {
        extinguish(Number(event.currentTarget.dataset.index));
      });
      hitsWrap.appendChild(btn);
      hits.push(btn);
    }
  }

  function extinguish(index) {
    if (!cakeReady || finished || candleOut[index]) return;
    candleOut[index] = true;
    smoke[index] = performance.now();
    if (hits[index]) hits[index].disabled = true;
    lit -= 1;
    if (lit <= 0) onAllOut();
  }

  function extinguishNext() {
    for (var i = 0; i < candleOut.length; i += 1) {
      if (!candleOut[i]) {
        extinguish(i);
        return;
      }
    }
  }

  function setupMicButton() {
    var blowBtn = document.getElementById("blow-btn");
    var micOk = location.protocol !== "file:" && window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    if (!micOk) return;
    blowBtn.hidden = false;
    document.getElementById("cake-hint").textContent = "点一下烛火，或对着麦克风吹一口气";
    blowBtn.addEventListener("click", function () {
      if (listening) stopMic();
      else startMic();
    });
  }

  function startMic() {
    var blowBtn = document.getElementById("blow-btn");
    var msg = document.getElementById("blow-msg");
    msg.hidden = false;
    msg.textContent = "请允许使用麦克风";
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      listening = true;
      micStream = stream;
      blowBtn.classList.add("listening");
      blowBtn.textContent = "正在听你吹气";
      blowBtn.setAttribute("aria-pressed", "true");
      msg.textContent = "用力吹一口气";
      document.getElementById("blow-meter").hidden = false;
      var AC = window.AudioContext || window.webkitAudioContext;
      micCtx = new AC();
      var source = micCtx.createMediaStreamSource(stream);
      var analyser = micCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.35;
      source.connect(analyser);
      var buf = new Uint8Array(analyser.fftSize);
      hotFrames = 0;
      function watch() {
        if (!listening) return;
        analyser.getByteTimeDomainData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i += 1) {
          var v = (buf[i] - 128) / 128;
          sum += v * v;
        }
        var rms = Math.sqrt(sum / buf.length);
        document.getElementById("meter").style.width = Math.min(100, Math.round(rms * 420)) + "%";
        if (rms > 0.1) hotFrames += 1;
        else hotFrames = 0;
        var now = performance.now();
        if (hotFrames >= 5 && now - lastBlow > 420) {
          hotFrames = 0;
          lastBlow = now;
          extinguishNext();
        }
        micFrame = requestAnimationFrame(watch);
      }
      watch();
    }).catch(function () {
      msg.textContent = "麦克风没有打开，点烛火也可以吹灭";
    });
  }

  function stopMic() {
    listening = false;
    cancelAnimationFrame(micFrame);
    if (micStream) {
      micStream.getTracks().forEach(function (track) { track.stop(); });
      micStream = null;
    }
    if (micCtx) {
      micCtx.close();
      micCtx = null;
    }
    var blowBtn = document.getElementById("blow-btn");
    blowBtn.classList.remove("listening");
    blowBtn.textContent = "对着麦克风吹气";
    blowBtn.setAttribute("aria-pressed", "false");
    document.getElementById("blow-meter").hidden = true;
    if (!finished) document.getElementById("blow-msg").hidden = true;
  }

  function onAllOut() {
    if (finished) return;
    finished = true;
    stopMic();
    document.getElementById("blow-btn").hidden = true;
    document.getElementById("blow-meter").hidden = true;
    var msg = document.getElementById("blow-msg");
    msg.hidden = false;
    msg.textContent = "愿望已许下";
    document.getElementById("cake-hint").textContent = "愿望已许下";
    window.setTimeout(showFinale, 700);
  }

  function showFinale() {
    finale.hidden = false;
    finale.setAttribute("aria-hidden", "false");
    document.body.classList.add("finale-on");
    startFireworks();
    var wish = document.getElementById("wish");
    var sign = document.getElementById("sign");
    var text = String(cfg.wish || DEFAULTS.wish);
    sign.textContent = "— " + cfg.fromName;
    if (reduceMotion) {
      wish.textContent = text;
      sign.classList.add("show");
      return;
    }
    var i = 0;
    wish.textContent = "";
    var typer = window.setInterval(function () {
      wish.textContent += text.charAt(i);
      i += 1;
      if (i >= text.length) {
        window.clearInterval(typer);
        window.setTimeout(function () { sign.classList.add("show"); }, 360);
      }
    }, 90);
  }

  function drawSpark(x, y, r, color, alpha) {
    actx.globalAlpha = alpha;
    actx.fillStyle = color;
    actx.beginPath();
    actx.arc(x, y, r, 0, Math.PI * 2);
    actx.fill();
    if (r > 1.35) {
      actx.globalAlpha = alpha * 0.85;
      actx.strokeStyle = color;
      actx.lineWidth = Math.max(0.6, r * 0.28);
      actx.beginPath();
      actx.moveTo(x - r * 2.4, y);
      actx.lineTo(x + r * 2.4, y);
      actx.moveTo(x, y - r * 2.4);
      actx.lineTo(x, y + r * 2.4);
      actx.stroke();
    }
  }

  function recycleStar(star) {
    star.z = 2.1 + Math.random() * 1.1;
    var angle = Math.random() * Math.PI * 2;
    var radius = 1.05 + Math.random() * 0.55;
    star.x = Math.cos(angle) * radius;
    star.y = Math.sin(angle) * radius * 0.72;
  }

  function stepField(star, speed, dt) {
    star.z -= speed * star.drift * dt;
    if (star.z < 0.08) recycleStar(star);
  }

  function stepFlight(star, speed, yaw, dt) {
    var prev = { x: star.x, y: star.y, z: star.z, mag: star.mag };
    var angle = yaw * dt;
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    var slip = Math.sin(star.phase) * 0.22 * dt;
    var x = star.x * cos - star.y * sin + slip;
    var y = star.x * sin + star.y * cos + slip * 0.4;
    star.x = x;
    star.y = y;
    star.z -= speed * star.drift * dt;
    if (star.z < 0.08) recycleStar(star);
    return prev;
  }

  function drawSky(dt, now) {
    if (!skyOn) return;
    actx.clearRect(0, 0, viewW, viewH);
    var speed = 0.045;
    if (skyMode === "warp") {
      warpT += dt;
      var p = Math.min(1, warpT / 2.6);
      var env = Math.sin(Math.min(1, p) * Math.PI);
      speed = 0.2 + env * 5.2;
      var yaw = env * 1.55;
      lookX = env * Math.sin(warpT * 0.85) * viewW * 0.16;
      lookY = env * Math.sin(warpT * 0.55) * viewH * 0.07;
      if (warpT >= 2.65) {
        lookX = 0;
        lookY = 0;
        skyMode = "form";
        formT = 0;
        beginSeek();
      }
    } else if (skyMode === "form" || skyMode === "hold") {
      formT += dt;
      speed = 0.05;
      if (!cakeReady && formT > 1.15) revealCopy();
    }

    var t = now / 1000;
    var i;
    for (i = 0; i < field.length; i += 1) {
      var star = field[i];
      if (skyMode === "warp") {
        var prev = stepFlight(star, speed, yaw, dt);
        if (star.z > prev.z) continue;
        var a = project(prev);
        var b = project(star);
        actx.globalAlpha = Math.min(0.9, 0.25 + (1 / star.z) * 0.25);
        actx.strokeStyle = star.color;
        actx.lineWidth = b.r;
        actx.beginPath();
        actx.moveTo(a.x, a.y);
        actx.lineTo(b.x, b.y);
        actx.stroke();
      } else {
        stepField(star, speed, dt);
        var pt = project(star);
        if (pt.x < -20 || pt.x > viewW + 20 || pt.y < -20 || pt.y > viewH + 20) continue;
        var tw = 0.45 + Math.sin(t * 1.6 + star.phase) * 0.35;
        if (star.sparkle) drawSpark(pt.x, pt.y, pt.r, star.color, tw);
        else {
          actx.globalAlpha = tw;
          actx.fillStyle = star.color;
          actx.beginPath();
          actx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
          actx.fill();
        }
      }
    }

    var reveal = dimCake.height && cakePhoto.naturalWidth ? Math.min(1, Math.max(0, (formT - 0.55) / 0.65)) : 0;
    if (reveal && (!reduceMotion || document.body.classList.contains("is-open"))) drawCake(t, reveal, dt);
    for (i = 0; reveal < 1 && i < cake.length; i += 1) {
      var bit = cake[i];
      if (!bit.seeking) continue;
      placeCake(bit);
      var u = reduceMotion ? 1 : Math.max(0, Math.min(1, (formT - bit.delay) / 1.55));
      u = 1 - Math.pow(1 - u, 3);
      if (u > 0) {
        var follow = 0.05 + u * 0.2;
        bit.sx += (bit.tx - bit.sx) * follow;
        bit.sy += (bit.ty - bit.sy) * follow;
      }
      var alpha = bit.fade * (u <= 0 ? 0.55 : 0.4 + u * 0.6);
      var gone = bit.candle >= 0 && bit.role === "flame" && candleOut[bit.candle];
      if (gone) {
        bit.sy -= 28 * dt;
        bit.fade -= dt * 0.85;
        alpha = Math.max(0, bit.fade) * 0.7;
      }
      if (alpha <= 0.02) continue;
      var wob = bit.role === "flame" && !gone ? 1.8 : 0.45;
      var ox = Math.sin(t * (bit.role === "flame" ? 7 : 1.3) + bit.phase) * wob;
      var oy = Math.cos(t * 1.1 + bit.phase) * wob * 0.45;
      var radius = (bit.role === "flame" ? 2.4 : 1.55) * (0.8 + bit.mag * 0.45) * (0.7 + u * 0.5);
      if (gone) radius *= 0.7;
      var flick = bit.role === "flame" && !gone ? 0.55 + Math.sin(t * 11 + bit.phase) * 0.45 : 0.85 + Math.sin(t * 1.8 + bit.phase) * 0.15;
      drawSpark(bit.sx + ox, bit.sy + oy, radius, bit.color, alpha * flick * (1 - reveal));
    }
    actx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  function frame(ts) {
    var dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
    lastTs = ts;
    drawSky(dt, ts);
  }

  function startSky() {
    resizeAmbient();
    var count = Math.min(viewW, viewH) < 760 ? 220 : 380;
    if (reduceMotion) count = 80;
    for (var i = 0; i < count; i += 1) field.push(makeFieldStar());
    buildCakeStars();
    window.addEventListener("resize", resizeAmbient);
    requestAnimationFrame(frame);
  }

  var fireworks = document.getElementById("fireworks");
  var fctx = fireworks.getContext("2d");
  var rockets = [];
  var sparks = [];
  var fwOn = false;
  var fwW = 0;
  var fwH = 0;
  var launches = 0;
  var launchTimer = 0;
  var FW = ["#fff6ea", "#f6d58a", "#ffb3c7", "#d5e4ff", "#ffb347"];

  function resizeFireworks() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    fwW = window.innerWidth;
    fwH = window.innerHeight;
    fireworks.width = Math.floor(fwW * dpr);
    fireworks.height = Math.floor(fwH * dpr);
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function startFireworks() {
    if (reduceMotion) return;
    resizeFireworks();
    fwOn = true;
    launchRocket();
    drawFireworks();
  }

  function launchRocket() {
    if (!fwOn) return;
    rockets.push({
      x: fwW * (0.18 + Math.random() * 0.64),
      y: fwH * 0.92,
      vy: -(6.5 + Math.random() * 2.4),
      target: fwH * (0.12 + Math.random() * 0.38),
      color: FW[Math.floor(Math.random() * FW.length)],
    });
    launches += 1;
    launchTimer = window.setTimeout(launchRocket, launches < 10 ? 700 : 1500);
  }

  function burst(x, y, color) {
    var n = 46;
    for (var i = 0; i < n; i += 1) {
      var angle = (Math.PI * 2 * i) / n + Math.random() * 0.2;
      var spd = 1.4 + Math.random() * 3.2;
      sparks.push({
        x: x, y: y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 1,
        decay: 0.008 + Math.random() * 0.012,
        color: color,
      });
    }
  }

  function drawFireworks() {
    if (!fwOn) return;
    fctx.clearRect(0, 0, fwW, fwH);
    var r, s;
    for (r = rockets.length - 1; r >= 0; r -= 1) {
      var rocket = rockets[r];
      rocket.y += rocket.vy;
      fctx.globalAlpha = 0.9;
      fctx.fillStyle = rocket.color;
      fctx.fillRect(rocket.x, rocket.y, 2, 10);
      if (rocket.y <= rocket.target) {
        burst(rocket.x, rocket.y, rocket.color);
        rockets.splice(r, 1);
      }
    }
    for (s = sparks.length - 1; s >= 0; s -= 1) {
      var spark = sparks[s];
      spark.x += spark.vx;
      spark.y += spark.vy;
      spark.vy += 0.035;
      spark.vx *= 0.992;
      spark.life -= spark.decay;
      if (spark.life <= 0) {
        sparks.splice(s, 1);
        continue;
      }
      fctx.globalAlpha = Math.max(0, spark.life);
      fctx.fillStyle = spark.color;
      fctx.beginPath();
      fctx.arc(spark.x, spark.y, 2.4, 0, Math.PI * 2);
      fctx.fill();
    }
    fctx.globalAlpha = 1;
    if (sparks.length > 240) sparks.splice(0, sparks.length - 240);
    requestAnimationFrame(drawFireworks);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) {
      skyOn = false;
      fwOn = false;
      window.clearTimeout(launchTimer);
    } else if (!skyOn) {
      skyOn = true;
      lastTs = 0;
      requestAnimationFrame(frame);
      if (finished && !reduceMotion) {
        fwOn = true;
        drawFireworks();
        launchRocket();
      }
    }
  });

  window.addEventListener("resize", function () {
    if (fwOn || finished) resizeFireworks();
  });

  buildHits();
  setupMicButton();
  startSky();
})();
