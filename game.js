(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // Logical 16:9 workshop resolution; scaled responsively to fit any viewport.
  const W = 1280;
  const H = 720;

  // --- Audio (Procedural Web Audio API) ---
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, slideTo = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playClick() {
    playTone(920, 0.045, "triangle", 0.06, 420);
  }

  function playPluck(pitch = 196) {
    playTone(pitch, 0.65, "sawtooth", 0.045, pitch * 0.985);
    playTone(pitch * 2, 0.4, "sine", 0.03);
  }

  function playDreadDrone() {
    playTone(55, 1.4, "sawtooth", 0.06, 48);
    playTone(58.5, 1.4, "sine", 0.07, 51);
  }

  // --- Responsive Canvas Sizing ---
  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scale = Math.min(vw / W, vh / H);

    canvas.style.width = `${Math.floor(W * scale)}px`;
    canvas.style.height = `${Math.floor(H * scale)}px`;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  window.addEventListener("resize", resizeCanvas);
  resizeCanvas();

  // --- Game State ---
  const STATE = {
    TITLE: "title",
    PLAYING: "playing",
    GAMEOVER: "gameover",
    VICTORY: "victory",
  };

  let gameState = STATE.TITLE;
  let lastTime = 0;
  let elapsed = 0;

  // Player / cursor in logical coordinates
  const pointer = { x: W * 0.5, y: H * 0.5, down: false, speed: 0, lastX: W * 0.5, lastY: H * 0.5 };
  let lampOn = true;
  let lampFlicker = 1;
  let sanity = 100;
  let threat = 0; // 0..100
  let threatPhase = "dormant"; // dormant | stalking | manifest
  let threatTimer = 6;
  let stalkerSide = -1; // -1 left, 1 right
  let message = "Calibrate all 5 fret & bridge stations. Hold still and douse the lamp [SPACE] when it watches.";
  let messageTimer = 6;

  // Dust motes
  const motes = Array.from({ length: 42 }, () => ({
    x: Math.random() * W,
    y: Math.random() * H,
    r: 0.8 + Math.random() * 1.8,
    vx: (Math.random() - 0.5) * 10,
    vy: -4 - Math.random() * 8,
    a: 0.15 + Math.random() * 0.35,
  }));

  // Interactive calibration stations across the single-screen workshop
  const stations = [
    {
      id: "micrometer-1",
      name: "Fret Micrometer (0.04mm)",
      x: 245,
      y: 430,
      r: 34,
      progress: 0,
      done: false,
      pitch: 220,
    },
    {
      id: "soundboard",
      name: "Spruce Soundboard Bracing",
      x: 610,
      y: 435,
      r: 44,
      progress: 0,
      done: false,
      pitch: 164.8,
    },
    {
      id: "bridge-left",
      name: "Narrow Ebony Bridge",
      x: 475,
      y: 490,
      r: 30,
      progress: 0,
      done: false,
      pitch: 246.9,
    },
    {
      id: "micrometer-2",
      name: "Nut & Fretwire Gauge",
      x: 840,
      y: 420,
      r: 32,
      progress: 0,
      done: false,
      pitch: 293.7,
    },
    {
      id: "bridge-right",
      name: "Tailpiece & Saddle Slot",
      x: 1035,
      y: 470,
      r: 34,
      progress: 0,
      done: false,
      pitch: 196,
    },
  ];

  function resetGame() {
    sanity = 100;
    threat = 0;
    threatPhase = "dormant";
    threatTimer = 5 + Math.random() * 4;
    stalkerSide = Math.random() < 0.5 ? -1 : 1;
    lampOn = true;
    lampFlicker = 1;
    stations.forEach((s) => {
      s.progress = 0;
      s.done = false;
    });
    message = "Hold Click on a glowing station to calibrate. Press [SPACE] to douse the lamp if the dark stirs.";
    messageTimer = 7;
    gameState = STATE.PLAYING;
  }

  // --- Input ---
  function toLogicalCoords(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * W,
      y: ((clientY - rect.top) / rect.height) * H,
    };
  }

  canvas.addEventListener("pointermove", (e) => {
    const p = toLogicalCoords(e.clientX, e.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
  });

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    const p = toLogicalCoords(e.clientX, e.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.down = true;

    if (gameState === STATE.TITLE || gameState === STATE.GAMEOVER || gameState === STATE.VICTORY) {
      resetGame();
      playPluck(196);
    }
  });

  window.addEventListener("pointerup", () => {
    pointer.down = false;
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      ensureAudio();
      if (gameState === STATE.PLAYING) {
        lampOn = !lampOn;
        playClick();
      } else {
        resetGame();
        playPluck(196);
      }
    } else if (e.code === "KeyM") {
      muted = !muted;
    }
  });

  // --- Update ---
  function update(dt) {
    elapsed += dt;

    // Pointer speed
    const dx = pointer.x - pointer.lastX;
    const dy = pointer.y - pointer.lastY;
    pointer.speed = Math.hypot(dx, dy) / Math.max(dt, 0.001);
    pointer.lastX = pointer.x;
    pointer.lastY = pointer.y;

    // Dust motes
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.y < -10) {
        m.y = H + 10;
        m.x = Math.random() * W;
      }
      if (m.x < -10) m.x = W + 10;
      if (m.x > W + 10) m.x = -10;
    }

    if (gameState !== STATE.PLAYING) return;

    if (messageTimer > 0) messageTimer -= dt;

    // Lamp flicker
    if (lampOn) {
      const baseFlicker = threatPhase === "manifest" ? 0.45 : threatPhase === "stalking" ? 0.78 : 0.94;
      lampFlicker = baseFlicker + Math.sin(elapsed * 23) * 0.04 + (Math.random() - 0.5) * 0.08;
    } else {
      lampFlicker = 0.08;
    }

    // Threat state machine
    threatTimer -= dt;
    if (threatPhase === "dormant") {
      threat = Math.max(0, threat - dt * 10);
      if (threatTimer <= 0) {
        threatPhase = "stalking";
        threatTimer = 4.5 + Math.random() * 2.5;
        stalkerSide = Math.random() < 0.5 ? -1 : 1;
        message = "Something is breathing near the rafters... Douse the lamp [SPACE] and stay still.";
        messageTimer = 4;
        playDreadDrone();
      }
    } else if (threatPhase === "stalking") {
      threat = Math.min(100, threat + dt * (lampOn ? 18 : 7));
      if (threatTimer <= 0) {
        threatPhase = "manifest";
        threatTimer = 3.2 + Math.random() * 1.5;
        playPluck(110);
      }
    } else if (threatPhase === "manifest") {
      const moving = pointer.speed > 95 || pointer.down;
      if (lampOn || moving) {
        sanity -= dt * (lampOn ? 24 : 15);
        threat = 100;
      } else {
        sanity = Math.min(100, sanity + dt * 2);
      }
      if (threatTimer <= 0) {
        threatPhase = "dormant";
        threatTimer = 6 + Math.random() * 4;
        threat = 15;
        message = "It retreated into the sawdust. Continue calibrating.";
        messageTimer = 3.5;
      }
    }

    // Passive sanity drain in total darkness
    if (!lampOn && threatPhase === "dormant") {
      sanity -= dt * 3.5;
    }

    // Station calibration
    if (pointer.down && lampOn) {
      for (const s of stations) {
        if (s.done) continue;
        const dist = Math.hypot(pointer.x - s.x, pointer.y - s.y);
        if (dist <= s.r + 14) {
          s.progress = Math.min(100, s.progress + dt * 34);
          if (Math.random() < dt * 7) playClick();
          if (s.progress >= 100) {
            s.done = true;
            playPluck(s.pitch);
            message = `Calibrated: ${s.name}`;
            messageTimer = 3;
          }
          break;
        }
      }
    }

    // Win / Lose checks
    if (sanity <= 0) {
      sanity = 0;
      gameState = STATE.GAMEOVER;
      playDreadDrone();
    } else if (stations.every((s) => s.done)) {
      gameState = STATE.VICTORY;
      playPluck(329.6);
    }
  }

  // --- Drawing Helpers ---
  function drawWorkshopBackground() {
    // Dark timber wall
    const wallGrad = ctx.createLinearGradient(0, 0, 0, H);
    wallGrad.addColorStop(0, "#090707");
    wallGrad.addColorStop(0.55, "#15100d");
    wallGrad.addColorStop(1, "#0b0807");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, W, H);

    // Vertical wall planks
    ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
    ctx.lineWidth = 2;
    for (let x = 80; x < W; x += 96) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 420);
      ctx.stroke();
    }

    // Hanging acoustic silhouettes / pegboard tools on back wall
    ctx.fillStyle = "#100c0a";
    ctx.fillRect(140, 120, 220, 150);
    ctx.strokeStyle = "#241b16";
    ctx.strokeRect(140, 120, 220, 150);

    // Hanging saws & chisels
    ctx.strokeStyle = "#3a322c";
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const tx = 170 + i * 40;
      ctx.beginPath();
      ctx.moveTo(tx, 145);
      ctx.lineTo(tx, 215 + (i % 2) * 18);
      ctx.stroke();
    }

    // Wooden workbench (foreground)
    const benchGrad = ctx.createLinearGradient(0, 390, 0, H);
    benchGrad.addColorStop(0, "#3a2618");
    benchGrad.addColorStop(0.18, "#2c1c11");
    benchGrad.addColorStop(1, "#120b07");
    ctx.fillStyle = benchGrad;
    ctx.fillRect(0, 390, W, H - 390);

    // Benchtop edge highlight
    ctx.fillStyle = "#4d3320";
    ctx.fillRect(0, 390, W, 8);

    // Wood grain lines
    ctx.strokeStyle = "rgba(15, 8, 4, 0.45)";
    ctx.lineWidth = 1.5;
    for (let y = 415; y < H; y += 26) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(W * 0.3, y + 6, W * 0.7, y - 5, W, y + 2);
      ctx.stroke();
    }

    // Bench vise on left
    ctx.fillStyle = "#2a2b2e";
    ctx.fillRect(75, 455, 58, 70);
    ctx.fillStyle = "#45484d";
    ctx.fillRect(65, 445, 78, 16);
  }

  function drawEquipment() {
    // 1. Acoustic Soundboard (center)
    ctx.save();
    ctx.translate(610, 445);
    ctx.fillStyle = "#8a5a32";
    ctx.strokeStyle = "#2a170b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(-65, 0, 82, 58, 0, 0, Math.PI * 2);
    ctx.ellipse(55, 0, 96, 68, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soundhole
    ctx.fillStyle = "#0b0705";
    ctx.beginPath();
    ctx.arc(-15, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#c99e67";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Narrow bridge on soundboard
    ctx.fillStyle = "#1b120e";
    ctx.fillRect(58, -28, 14, 56);
    ctx.restore();

    // 2. Fret Micrometer (left)
    ctx.save();
    ctx.translate(245, 430);
    ctx.strokeStyle = "#9da3a8";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(-10, 0, 24, Math.PI * 0.35, Math.PI * 1.65);
    ctx.stroke();
    // Brass thimble
    ctx.fillStyle = "#b58b42";
    ctx.fillRect(10, -7, 34, 14);
    ctx.strokeStyle = "#3a2a12";
    ctx.lineWidth = 1;
    for (let i = 14; i < 42; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, -7);
      ctx.lineTo(i, 7);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Narrow Ebony Bridge & Strings (left-center)
    ctx.save();
    ctx.translate(475, 490);
    ctx.fillStyle = "#16110e";
    ctx.fillRect(-32, -8, 64, 16);
    ctx.strokeStyle = "#c5b9a5";
    ctx.lineWidth = 1;
    for (let i = -22; i <= 22; i += 9) {
      ctx.beginPath();
      ctx.moveTo(i, -26);
      ctx.lineTo(i, 26);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Nut & Fretwire Gauge (right-center)
    ctx.save();
    ctx.translate(840, 420);
    ctx.fillStyle = "#7a8086";
    ctx.fillRect(-28, -6, 56, 12);
    ctx.fillStyle = "#d1c5b2";
    ctx.fillRect(-24, -14, 48, 5);
    ctx.restore();

    // 5. Tailpiece & Saddle Slot (right)
    ctx.save();
    ctx.translate(1035, 470);
    ctx.fillStyle = "#1d1511";
    ctx.beginPath();
    ctx.moveTo(-26, -12);
    ctx.lineTo(26, -6);
    ctx.lineTo(26, 6);
    ctx.lineTo(-26, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawStations() {
    if (gameState !== STATE.PLAYING) return;
    for (const s of stations) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      if (s.done) {
        ctx.strokeStyle = "rgba(130, 190, 130, 0.7)";
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        const pulse = 0.45 + 0.35 * Math.sin(elapsed * 4);
        ctx.strokeStyle = `rgba(225, 165, 85, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.stroke();

        if (s.progress > 0) {
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.r + 5, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * s.progress) / 100);
          ctx.strokeStyle = "#e8b468";
          ctx.lineWidth = 3;
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  function drawEntity() {
    if (threatPhase === "dormant") return;
    const ex = stalkerSide < 0 ? 110 : W - 110;
    const ey = 250;
    const alpha = threatPhase === "manifest" ? 0.85 : 0.32;

    ctx.save();
    // Tall hunched silhouette
    ctx.fillStyle = `rgba(5, 4, 4, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(ex, ey + 70, 52, 130, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pale eyes watching from the dark
    ctx.fillStyle = threatPhase === "manifest" ? "rgba(235, 220, 190, 0.9)" : "rgba(200, 180, 140, 0.45)";
    ctx.beginPath();
    ctx.arc(ex - 12, ey - 10, 3.2, 0, Math.PI * 2);
    ctx.arc(ex + 12, ey - 10, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawLighting() {
    // Dust motes
    for (const m of motes) {
      ctx.fillStyle = `rgba(230, 205, 165, ${m.a * lampFlicker})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Overhead lamp cone + dark vignette
    const lx = W * 0.5;
    const ly = 45;
    const radius = lampOn ? 620 * lampFlicker : 150;
    const darkness = ctx.createRadialGradient(lx, 320, 40, lx, 320, Math.max(180, radius));
    darkness.addColorStop(0, `rgba(255, 195, 120, ${0.12 * lampFlicker})`);
    darkness.addColorStop(0.45, `rgba(10, 7, 5, ${lampOn ? 0.38 : 0.88})`);
    darkness.addColorStop(1, "rgba(0, 0, 0, 0.95)");

    ctx.fillStyle = darkness;
    ctx.fillRect(0, 0, W, H);

    // Lamp shade
    ctx.fillStyle = "#1c1815";
    ctx.beginPath();
    ctx.moveTo(lx - 48, ly + 28);
    ctx.lineTo(lx + 48, ly + 28);
    ctx.lineTo(lx + 24, ly);
    ctx.lineTo(lx - 24, ly);
    ctx.closePath();
    ctx.fill();

    if (lampOn) {
      ctx.fillStyle = `rgba(255, 210, 140, ${0.9 * lampFlicker})`;
      ctx.beginPath();
      ctx.arc(lx, ly + 30, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawHUD() {
    ctx.save();
    ctx.font = "16px Georgia, serif";
    ctx.fillStyle = "#d8ccb8";
    const doneCount = stations.filter((s) => s.done).length;
    ctx.fillText(`Calibrations: ${doneCount} / ${stations.length}`, 28, 36);
    ctx.fillText(`Composure: ${Math.ceil(sanity)}%`, 28, 60);
    ctx.fillText(`Lamp: ${lampOn ? "ON" : "DOUSED"} [SPACE]`, 28, 84);
    ctx.fillText(`Audio: ${muted ? "MUTED" : "ON"} [M]`, W - 150, 36);

    if (messageTimer > 0) {
      ctx.textAlign = "center";
      ctx.font = "18px Georgia, serif";
      ctx.fillStyle = threatPhase === "manifest" ? "#e07a5f" : "#e6d8c3";
      ctx.fillText(message, W / 2, H - 30);
    }
    ctx.restore();
  }

  function drawOverlay(title, subtitle, prompt) {
    ctx.save();
    ctx.fillStyle = "rgba(4, 3, 3, 0.78)";
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = "center";
    ctx.fillStyle = "#e6d5bc";
    ctx.font = "bold 52px Georgia, serif";
    ctx.fillText(title, W / 2, H / 2 - 48);

    ctx.fillStyle = "#b8a892";
    ctx.font = "20px Georgia, serif";
    ctx.fillText(subtitle, W / 2, H / 2 + 4);

    ctx.fillStyle = "#d99b52";
    ctx.font = "18px Georgia, serif";
    ctx.fillText(prompt, W / 2, H / 2 + 64);
    ctx.restore();
  }

  function render() {
    drawWorkshopBackground();
    drawEquipment();
    drawStations();
    drawEntity();
    drawLighting();

    if (gameState === STATE.PLAYING) {
      drawHUD();
    } else if (gameState === STATE.TITLE) {
      drawOverlay(
        "LUTHIER MICROMETER",
        "Calibrate the fret micrometers, soundboard, and narrow bridges before midnight.",
        "Click or press [SPACE] to enter the workshop"
      );
    } else if (gameState === STATE.GAMEOVER) {
      drawOverlay(
        "THE STRINGS SNAPPED",
        "Something in the rafters claimed your composure.",
        "Click or press [SPACE] to try again"
      );
    } else if (gameState === STATE.VICTORY) {
      drawOverlay(
        "CALIBRATION COMPLETE",
        "Every fret and bridge rings true. The workshop falls silent.",
        "Click or press [SPACE] to play again"
      );
    }
  }

  function loop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
