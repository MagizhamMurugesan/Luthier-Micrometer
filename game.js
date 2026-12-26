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
  let ambientStarted = false;

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    if (audioCtx && !ambientStarted) {
      ambientStarted = true;
      const ambOsc = audioCtx.createOscillator();
      const ambGain = audioCtx.createGain();
      ambOsc.type = "sine";
      ambOsc.frequency.value = 46;
      ambGain.gain.value = 0.018;
      ambOsc.connect(ambGain);
      ambGain.connect(audioCtx.destination);
      ambOsc.start();
    }
  }

  function playWoodCreak() {
    if (muted || !audioCtx) return;
    playTone(115 + Math.random() * 30, 0.45, "triangle", 0.025, 78);
  }

  function playWarningAlarm() {
    if (muted || !audioCtx) return;
    playTone(340, 0.18, "sawtooth", 0.035, 290);
    setTimeout(() => playTone(340, 0.18, "sawtooth", 0.035, 290), 210);
  }

  function playCompletionChord() {
    if (muted || !audioCtx) return;
    playPluck(220);
    setTimeout(() => playPluck(277.2), 90);
    setTimeout(() => playPluck(329.6), 180);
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
    LEVEL_COMPLETE: "level_complete",
    GAMEOVER: "gameover",
    VICTORY: "victory",
  };

  let gameState = STATE.TITLE;
  let currentLevel = 1; // Level 1: guided starter stage; Level 2: full workshop
  let score = 0;
  let levelTimer = 110; // Level 2 timing constraint (seconds)
  let hazardTimer = 15;
  let hazardWarning = 0; // > 0 counts down 3s warning before hazard activates
  let pendingHazard = ""; // "target_shift" | "tension_surge"
  let lastTime = 0;
  let elapsed = 0;

  // Player / cursor in logical coordinates
  const pointer = { x: W * 0.5, y: H * 0.5, down: false, speed: 0, lastX: W * 0.5, lastY: H * 0.5 };
  let lampOn = true;
  let lampIntensity = 1;
  let lampFlicker = 1;
  let sanity = 100;
  let pressure = 18; // 0..100 central mechanical pressure gauge
  let stringTension = 10; // 0..100 dissonant string tension hazard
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

  // Lightweight particle bursts for calibration & marble completion
  const particles = [];
  function spawnParticles(x, y, color = "#e8b468", count = 14) {
    for (let i = 0; i < count && particles.length < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 25 + Math.random() * 75;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 20,
        life: 0.5 + Math.random() * 0.4,
        maxLife: 0.9,
        color,
      });
    }
  }

  // Interactive calibration stations across the two-bench single-screen workshop
  const stations = [
    {
      id: "micrometer-1",
      name: "Left Mechanical Micrometer Rig",
      isMicrometer: true,
      x: 215,
      y: 430,
      r: 34,
      value: 0.12,
      target: 0.42,
      progress: 0,
      done: false,
      pitch: 220,
    },
    {
      id: "bridge-left",
      name: "Narrow Marble Bridge (West)",
      isBridge: true,
      micrometerId: "micrometer-1",
      x: 435,
      y: 470,
      r: 32,
      mx: -30,
      my: -15.5,
      vx: 0,
      vy: 0,
      fallen: false,
      progress: 0,
      done: false,
      pitch: 246.9,
    },
    {
      id: "soundboard",
      name: "Spruce Soundboard & Bracing",
      x: 640,
      y: 355,
      r: 42,
      progress: 0,
      done: false,
      pitch: 164.8,
    },
    {
      id: "micrometer-2",
      name: "Right Mechanical Micrometer Rig",
      isMicrometer: true,
      x: 845,
      y: 430,
      r: 34,
      value: 0.85,
      target: 0.68,
      progress: 0,
      done: false,
      pitch: 293.7,
    },
    {
      id: "bridge-right",
      name: "Narrow Marble Bridge (East)",
      isBridge: true,
      micrometerId: "micrometer-2",
      x: 1065,
      y: 470,
      r: 32,
      mx: -30,
      my: -15.5,
      vx: 0,
      vy: 0,
      fallen: false,
      progress: 0,
      done: false,
      pitch: 196,
    },
  ];

  let activeMicrometer = stations[0];
  let draggingMicrometer = null;
  let dragLastX = 0;
  const keysHeld = new Set();

  function startLevel(level) {
    currentLevel = level;
    sanity = 100;
    pressure = 18;
    stringTension = 10;
    levelTimer = 110;
    hazardTimer = 14;
    hazardWarning = 0;
    pendingHazard = "";
    threat = 0;
    threatPhase = "dormant";
    threatTimer = level === 1 ? 999 : 5 + Math.random() * 4;
    stalkerSide = Math.random() < 0.5 ? -1 : 1;
    lampOn = true;
    lampFlicker = 1;
    stations.forEach((s) => {
      const activeInLevel1 = s.id === "micrometer-1" || s.id === "bridge-left";
      s.active = level === 2 || activeInLevel1;
      s.progress = 0;
      s.done = !s.active;
      if (s.isMicrometer) {
        s.value = s.id === "micrometer-1" ? 0.12 : 0.85;
      }
      if (s.isBridge) {
        s.mx = -30;
        s.my = -15.5;
        s.vx = 0;
        s.vy = 0;
        s.fallen = false;
      }
    });
    activeMicrometer = stations[0];
    draggingMicrometer = null;
    message =
      level === 1
        ? "Level 1 (Starter): Follow the step-by-step guide below."
        : "Level 2 (Full Workshop): Calibrate all 5 stations. [SPACE] douses the lamp when it watches.";
    messageTimer = 6;
    gameState = STATE.PLAYING;
  }

  function resetGame() {
    score = 0;
    startLevel(1);
  }

  function adjustMicrometer(mic, delta) {
    if (!mic || mic.done || !lampOn) return;
    const prevDiff = Math.abs(mic.value - mic.target);
    mic.value = Math.max(0, Math.min(1, mic.value + delta));
    const newDiff = Math.abs(mic.value - mic.target);
    if (newDiff < prevDiff) {
      pressure = Math.max(0, pressure - Math.abs(delta) * 18);
      stringTension = Math.max(0, stringTension - Math.abs(delta) * 24);
    } else if (newDiff > prevDiff) {
      pressure = Math.min(100, pressure + Math.abs(delta) * 32);
      stringTension = Math.min(100, stringTension + Math.abs(delta) * 38);
    }
    mic.progress = Math.max(0, 100 - newDiff * 250);
    if (Math.random() < 0.35) playClick();
    if (Math.abs(mic.value - mic.target) <= 0.015) {
      mic.value = mic.target;
      mic.progress = 100;
      mic.done = true;
      playPluck(mic.pitch);
      spawnParticles(mic.x, mic.y - 16, "#8eb882", 16);
      message = `Calibrated: ${mic.name} (${mic.target.toFixed(2)} mm)`;
      messageTimer = 3;
    }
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
    if (gameState === STATE.PLAYING && draggingMicrometer) {
      const dx = p.x - dragLastX;
      dragLastX = p.x;
      adjustMicrometer(draggingMicrometer, dx * 0.0025);
    }
  });

  canvas.addEventListener("pointerdown", (e) => {
    ensureAudio();
    const p = toLogicalCoords(e.clientX, e.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.down = true;

    if (gameState === STATE.TITLE) {
      resetGame();
      playPluck(196);
      return;
    }

    if (gameState === STATE.GAMEOVER || gameState === STATE.VICTORY) {
      const rBtnX = W / 2 - 190;
      const mBtnX = W / 2 + 20;
      const btnY = H / 2 + 56;
      if (p.y >= btnY && p.y <= btnY + 44) {
        if (p.x >= rBtnX && p.x <= rBtnX + 170) {
          playPluck(196);
          startLevel(currentLevel);
          return;
        }
        if (p.x >= mBtnX && p.x <= mBtnX + 170) {
          playClick();
          gameState = STATE.TITLE;
          return;
        }
      }
      return;
    }

    if (gameState === STATE.PLAYING) {
      // In-game Restart & Main Menu buttons (bottom-right)
      if (p.y >= H - 44 && p.y <= H - 16) {
        if (p.x >= W - 220 && p.x <= W - 124) {
          playClick();
          startLevel(currentLevel);
          return;
        }
        if (p.x >= W - 114 && p.x <= W - 18) {
          playClick();
          gameState = STATE.TITLE;
          return;
        }
      }
    }

    if (gameState === STATE.LEVEL_COMPLETE) {
      const btnX = W / 2 - 120;
      const btnY = H / 2 + 56;
      if (p.x >= btnX && p.x <= btnX + 240 && p.y >= btnY && p.y <= btnY + 46) {
        playPluck(261.6);
        startLevel(2);
      }
      return;
    }

    for (const s of stations) {
      if (s.isMicrometer && Math.hypot(p.x - s.x, p.y - s.y) <= s.r + 16) {
        activeMicrometer = s;
        draggingMicrometer = s;
        dragLastX = p.x;
        break;
      }
    }
  });

  window.addEventListener("pointerup", () => {
    pointer.down = false;
    draggingMicrometer = null;
  });

  window.addEventListener("keydown", (e) => {
    keysHeld.add(e.code);
    if (e.code === "Space") {
      e.preventDefault();
      ensureAudio();
      if (gameState === STATE.PLAYING) {
        lampOn = !lampOn;
        playClick();
      } else if (gameState === STATE.LEVEL_COMPLETE) {
        playPluck(261.6);
        startLevel(2);
      } else {
        resetGame();
        playPluck(196);
      }
    } else if (e.code === "KeyM") {
      muted = !muted;
    } else if (e.code === "KeyR" && (gameState === STATE.PLAYING || gameState === STATE.GAMEOVER || gameState === STATE.VICTORY)) {
      playClick();
      startLevel(currentLevel);
    } else if (e.code === "Escape" && gameState !== STATE.TITLE) {
      playClick();
      gameState = STATE.TITLE;
    } else if (e.code === "Tab" && gameState === STATE.PLAYING) {
      e.preventDefault();
      const mics = stations.filter((s) => s.isMicrometer);
      const idx = mics.indexOf(activeMicrometer);
      activeMicrometer = mics[(idx + 1) % mics.length];
      playClick();
    }
  });

  window.addEventListener("keyup", (e) => {
    keysHeld.delete(e.code);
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

    // Smooth lighting transition & flicker
    const targetIntensity = lampOn ? 1 : 0.08;
    lampIntensity += (targetIntensity - lampIntensity) * Math.min(1, dt * 8);
    if (lampOn) {
      const baseFlicker = threatPhase === "manifest" ? 0.45 : threatPhase === "stalking" ? 0.78 : 0.94;
      lampFlicker = (baseFlicker + Math.sin(elapsed * 23) * 0.04 + (Math.random() - 0.5) * 0.08) * lampIntensity;
    } else {
      lampFlicker = lampIntensity;
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 120 * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }
    if (Math.random() < dt * 0.14) {
      playWoodCreak();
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

    // Keyboard screw-thimble adjustment for active micrometer
    if (activeMicrometer && !activeMicrometer.done && lampOn) {
      let dir = 0;
      if (keysHeld.has("ArrowRight") || keysHeld.has("ArrowUp") || keysHeld.has("KeyE")) dir += 1;
      if (keysHeld.has("ArrowLeft") || keysHeld.has("ArrowDown") || keysHeld.has("KeyQ")) dir -= 1;
      if (dir !== 0) {
        adjustMicrometer(activeMicrometer, dir * dt * 0.28);
      }
    }

    // Passive string tension decay when not actively erring
    stringTension = Math.max(0, stringTension - dt * 2.2);

    // Level 2: tighter timing constraint + warned dynamic hazards
    if (currentLevel === 2) {
      levelTimer = Math.max(0, levelTimer - dt);
      if (hazardWarning > 0) {
        hazardWarning -= dt;
        if (hazardWarning <= 0) {
          if (pendingHazard === "target_shift") {
            const uncalibrated = stations.filter((s) => s.isMicrometer && !s.done);
            if (uncalibrated.length > 0) {
              const pick = uncalibrated[Math.floor(Math.random() * uncalibrated.length)];
              const shift = (Math.random() < 0.5 ? -1 : 1) * 0.08;
              pick.target = Math.max(0.15, Math.min(0.85, Math.round((pick.target + shift) * 100) / 100));
              message = `Target shifted on ${pick.name}: ${pick.target.toFixed(2)} mm`;
              messageTimer = 3.5;
              playPluck(146.8);
            }
          } else if (pendingHazard === "tension_surge") {
            stringTension = Math.min(100, stringTension + 24);
            message = "Dissonant tension surge! Routes may block above 80%.";
            messageTimer = 3.5;
            playDreadDrone();
          }
          pendingHazard = "";
          hazardTimer = 16 + Math.random() * 6;
        }
      } else {
        hazardTimer -= dt;
        if (hazardTimer <= 0) {
          pendingHazard = Math.random() < 0.5 ? "target_shift" : "tension_surge";
          hazardWarning = 3.0;
          message =
            pendingHazard === "target_shift"
              ? "WARNING: Acoustic drift detected — target shifting in 3s!"
              : "WARNING: Dissonant surge building — string tension spiking in 3s!";
          messageTimer = 3.0;
          playWarningAlarm();
        }
      }
    }

    // 2D Marble Physics (gravity, friction, collision)
    for (const s of stations) {
      if (!s.isBridge || s.done) continue;
      const mic = stations.find((m) => m.id === s.micrometerId);
      const diff = mic ? Math.abs(mic.value - mic.target) : 1;
      const aligned = diff <= 0.015;
      const tilt = aligned ? 0 : (mic ? mic.value - mic.target : 0.2) * 0.35;

      // Gravity
      s.vy += 420 * dt;
      // Slope acceleration when misaligned
      if (!aligned && (Math.abs(s.vx) > 1 || s.mx > -28)) {
        s.vx += Math.sin(tilt) * 260 * dt;
      }

      s.mx += s.vx * dt;
      s.my += s.vy * dt;

      // Collision with narrow bridge top surface (-38..38, y = -9, marble r = 6.5)
      if (!s.fallen && s.mx >= -38 && s.mx <= 38 && s.my >= -15.5 && s.my <= -6 && s.vy >= 0) {
        s.my = -15.5;
        s.vy = 0;
        // Rolling friction
        s.vx *= Math.pow(0.25, dt);
      } else if (s.mx < -38 || s.mx > 38) {
        s.fallen = true;
      }

      // Reset marble if it falls off the bridge
      if (s.my > 90) {
        s.mx = -30;
        s.my = -15.5;
        s.vx = 0;
        s.vy = 0;
        s.fallen = false;
        s.progress = 0;
        playClick();
      }

      if (aligned && !s.fallen) {
        s.progress = Math.max(0, Math.min(100, ((s.mx + 30) / 60) * 100));
        if (s.mx >= 30) {
          s.done = true;
          s.vx = 0;
          s.progress = 100;
          playPluck(s.pitch);
          message = `Marble crossed: ${s.name}`;
          messageTimer = 3;
        }
      }
    }

    // Station calibration (bridges & soundboard)
    if (pointer.down && lampOn && !draggingMicrometer) {
      for (const s of stations) {
        if (s.done || s.isMicrometer) continue;
        const dist = Math.hypot(pointer.x - s.x, pointer.y - s.y);
        if (dist <= s.r + 14) {
          if (s.isBridge) {
            const mic = stations.find((m) => m.id === s.micrometerId);
            const diff = mic ? Math.abs(mic.value - mic.target) : 1;
            if (stringTension >= 80) {
              message = "Dissonant string tension is critical — marble route blocked!";
              messageTimer = 2;
              break;
            }
            if (diff > 0.015) {
              // Nudge marble slightly so it slips/falls on misaligned bridge
              s.vx = Math.max(s.vx, 28);
              pressure = Math.min(100, pressure + 22 * dt);
              stringTension = Math.min(100, stringTension + 26 * dt);
              message = `${s.name} is misaligned — pressure & tension rising!`;
              messageTimer = 2;
              break;
            }
            // Apply gentle rolling force across the calibrated bridge
            s.vx = Math.min(65, s.vx + 140 * dt);
            pressure = Math.max(0, pressure - 8 * dt);
            stringTension = Math.max(0, stringTension - 10 * dt);
            if (Math.random() < dt * 5) playClick();
            break;
          }

          s.progress = Math.min(100, s.progress + dt * 34);
          pressure = Math.max(0, pressure - 6 * dt);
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
    if (sanity <= 0 || pressure >= 100 || (currentLevel === 2 && levelTimer <= 0)) {
      sanity = Math.max(0, sanity);
      pressure = Math.min(100, pressure);
      gameState = STATE.GAMEOVER;
      playDreadDrone();
    } else if (
      (currentLevel === 1 && stations.every((s) => s.done)) ||
      (currentLevel === 2 && stations.filter((s) => s.isBridge).every((s) => s.done))
    ) {
      if (currentLevel === 1) {
        score += Math.round(sanity * 5 + (100 - pressure) * 3 + (100 - stringTension) * 2);
        playCompletionChord();
        gameState = STATE.LEVEL_COMPLETE;
      } else {
        score += Math.round(sanity * 8 + (100 - pressure) * 4 + (100 - stringTension) * 3 + levelTimer * 5);
        gameState = STATE.VICTORY;
        playCompletionChord();
      }
    }
  }

  // --- Drawing Helpers ---
  function drawWoodTexture(x, y, w, h, baseTop, baseBottom, grainCount) {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, baseTop);
    grad.addColorStop(1, baseBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = "rgba(12, 6, 3, 0.38)";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < grainCount; i++) {
      const gy = y + ((i + 0.5) * h) / grainCount;
      ctx.beginPath();
      ctx.moveTo(x, gy);
      ctx.bezierCurveTo(x + w * 0.33, gy + 5, x + w * 0.66, gy - 5, x + w, gy + 1);
      ctx.stroke();
    }
  }

  function drawWorkshopBackground() {
    // Dark timber wall
    const wallGrad = ctx.createLinearGradient(0, 0, 0, H);
    wallGrad.addColorStop(0, "#080606");
    wallGrad.addColorStop(0.6, "#16100d");
    wallGrad.addColorStop(1, "#0a0706");
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, W, H);

    // Vertical wall planks & subtle knots
    ctx.strokeStyle = "rgba(0, 0, 0, 0.5)";
    ctx.lineWidth = 2;
    for (let x = 64; x < W; x += 88) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 420);
      ctx.stroke();
    }

    // Moving shadows drifting across the back timber wall
    const shadowX = W * 0.5 + Math.sin(elapsed * 0.35) * 260;
    const shadowGrad = ctx.createRadialGradient(shadowX, 210, 20, shadowX, 210, 240);
    shadowGrad.addColorStop(0, "rgba(0, 0, 0, 0.38)");
    shadowGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(0, 0, W, 420);

    // Hanging tool rack (left & right pegboards)
    const racks = [
      { x: 110, y: 115, w: 230, h: 145 },
      { x: 940, y: 115, w: 230, h: 145 },
    ];
    for (const rack of racks) {
      ctx.fillStyle = "#120d0a";
      ctx.fillRect(rack.x, rack.y, rack.w, rack.h);
      ctx.strokeStyle = "#2b1f18";
      ctx.lineWidth = 2;
      ctx.strokeRect(rack.x, rack.y, rack.w, rack.h);

      // Hanging saws, chisels, calipers, tuning forks
      for (let i = 0; i < 5; i++) {
        const tx = rack.x + 30 + i * 42;
        ctx.strokeStyle = "#48423c";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tx, rack.y + 22);
        ctx.lineTo(tx, rack.y + 92 + (i % 2) * 20);
        ctx.stroke();

        // Wooden handles
        ctx.fillStyle = "#4e301d";
        ctx.fillRect(tx - 4, rack.y + 16, 8, 16);
      }
    }

    // Center acoustic soundboard mounting frame on back wall
    ctx.fillStyle = "#1b130e";
    ctx.fillRect(500, 260, 280, 180);
    ctx.strokeStyle = "#36251a";
    ctx.lineWidth = 2;
    ctx.strokeRect(500, 260, 280, 180);

    // Two wooden workbenches (West & East)
    const benches = [
      { x: 60, y: 405, w: 490, h: 255 },
      { x: 730, y: 405, w: 490, h: 255 },
    ];
    for (const b of benches) {
      drawWoodTexture(b.x, b.y, b.w, b.h, "#3d2718", "#160d08", 9);
      // Benchtop bevel
      ctx.fillStyle = "#563823";
      ctx.fillRect(b.x, b.y, b.w, 8);
      // Bench legs
      ctx.fillStyle = "#1b110b";
      ctx.fillRect(b.x + 22, b.y + b.h - 20, 28, 75);
      ctx.fillRect(b.x + b.w - 50, b.y + b.h - 20, 28, 75);
    }

    // Split-lane acoustic rails on West & East benches (leading to two marble destinations)
    const lanes = [
      { x1: 375, y1: 470, x2: 515, y2: 470, destX: 505, destY: 470 },
      { x1: 1005, y1: 470, x2: 1145, y2: 470, destX: 1135, destY: 470 },
    ];
    for (const lane of lanes) {
      ctx.strokeStyle = "#4d3a24";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(lane.x1, lane.y1 - 14);
      ctx.lineTo(lane.x2, lane.y2 - 14);
      ctx.moveTo(lane.x1, lane.y1 + 14);
      ctx.lineTo(lane.x2, lane.y2 + 14);
      ctx.stroke();

      // Brass marble destination receiver cup
      ctx.fillStyle = "#18130e";
      ctx.beginPath();
      ctx.arc(lane.destX, lane.destY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#8c6b32";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Bench vises
    ctx.fillStyle = "#2b2d30";
    ctx.fillRect(72, 460, 44, 62);
    ctx.fillStyle = "#46494e";
    ctx.fillRect(64, 452, 60, 14);
  }

  function drawMicrometerRig(station) {
    const { x, y, value, target, done } = station;
    const isSelected = activeMicrometer === station;
    ctx.save();
    ctx.translate(x, y);
    // Cast-iron base & vertical post
    ctx.fillStyle = "#232528";
    ctx.fillRect(-34, 18, 68, 12);
    ctx.fillStyle = "#383b40";
    ctx.fillRect(-5, -34, 10, 54);
    // C-frame micrometer head
    ctx.strokeStyle = isSelected ? "#c9cfd4" : "#9da3a8";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-8, -14, 20, Math.PI * 0.35, Math.PI * 1.65);
    ctx.stroke();
    // Moving spindle
    const spindleOffset = value * 10;
    ctx.fillStyle = "#aeb4ba";
    ctx.fillRect(-2 + spindleOffset * 0.3, -17, 12, 6);
    // Brass vernier thimble (rotates/shifts with value)
    ctx.fillStyle = done ? "#8eb882" : "#b58b42";
    ctx.fillRect(8 + spindleOffset * 0.4, -20, 30, 12);
    ctx.strokeStyle = "#3a2a12";
    ctx.lineWidth = 1;
    const phase = (value * 40) % 4;
    for (let i = 10 + phase; i < 36; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i + spindleOffset * 0.4, -20);
      ctx.lineTo(i + spindleOffset * 0.4, -8);
      ctx.stroke();
    }
    // Live calibration readout
    ctx.font = "13px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillStyle = done ? "#9fd492" : isSelected ? "#f0c87d" : "#c7b8a1";
    ctx.fillText(`${value.toFixed(2)} / ${target.toFixed(2)} mm`, 0, -44);
    ctx.restore();
  }

  function drawMarbleBridge(station) {
    const { x, y, micrometerId, mx, my, done } = station;
    const mic = stations.find((m) => m.id === micrometerId);
    const diff = mic ? Math.abs(mic.value - mic.target) : 1;

    let statusColor = "#d9534f"; // incorrectly calibrated
    let statusLabel = "MISALIGNED";
    let tilt = (mic ? mic.value - mic.target : 0.2) * 0.35;

    if (diff <= 0.015) {
      statusColor = "#8eb882"; // correctly aligned
      statusLabel = done ? "CROSSED" : "ALIGNED";
      tilt = 0;
    } else if (diff <= 0.12) {
      statusColor = "#e8b468"; // nearly calibrated
      statusLabel = "NEARLY ALIGNED";
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    // Narrow veined marble bridge block
    ctx.fillStyle = "#cfc9be";
    ctx.fillRect(-38, -9, 76, 18);
    ctx.strokeStyle = statusColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(-38, -9, 76, 18);

    ctx.strokeStyle = "#7b756c";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-30, -5);
    ctx.lineTo(-8, 6);
    ctx.moveTo(6, -7);
    ctx.lineTo(28, 4);
    ctx.stroke();

    // Vibrating tensioned strings across the narrow bridge
    const vibAmp = (stringTension / 100) * 3.8;
    ctx.strokeStyle = stringTension >= 80 ? "#e06c65" : "#d9cfbd";
    ctx.lineWidth = 1;
    for (let i = -24; i <= 24; i += 12) {
      const vib = Math.sin(elapsed * 45 + i) * vibAmp;
      ctx.beginPath();
      ctx.moveTo(i, -28);
      ctx.quadraticCurveTo(i + vib, 0, i, 28);
      ctx.stroke();
    }

    // Polished marble with 2D physics position
    ctx.fillStyle = diff <= 0.015 ? "#f2ede4" : "#8b857c";
    ctx.beginPath();
    ctx.arc(mx, my, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2b2620";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();

    // Status label
    ctx.save();
    ctx.font = "12px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillStyle = stringTension >= 80 ? "#e06c65" : statusColor;
    ctx.fillText(stringTension >= 80 ? "ROUTE BLOCKED" : statusLabel, x, y - 36);
    ctx.restore();
  }

  function drawEquipment() {
    // Center Acoustic Soundboard
    ctx.save();
    ctx.translate(640, 355);
    ctx.fillStyle = "#8a5a32";
    ctx.strokeStyle = "#2a170b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(-52, 0, 68, 48, 0, 0, Math.PI * 2);
    ctx.ellipse(46, 0, 80, 56, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Soundhole
    ctx.fillStyle = "#0b0705";
    ctx.beginPath();
    ctx.arc(-10, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#c99e67";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Two Mechanical Micrometer Rigs
    drawMicrometerRig(stations[0]);
    drawMicrometerRig(stations[3]);

    // Two Narrow Marble Bridges
    drawMarbleBridge(stations[1]);
    drawMarbleBridge(stations[4]);

    // Central Mechanical Pressure Gauge
    drawPressureGauge(W / 2, 145);
  }

  function drawPressureGauge(gx, gy) {
    const r = 52;
    const startA = Math.PI * 0.75;
    const endA = Math.PI * 2.25;
    const span = endA - startA;

    ctx.save();
    ctx.translate(gx, gy);

    // Brass bezel & dark dial face
    ctx.fillStyle = "#161210";
    ctx.beginPath();
    ctx.arc(0, 0, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#8c6b32";
    ctx.lineWidth = 4;
    ctx.stroke();

    // Green, Yellow, Red zones
    const zones = [
      { from: 0, to: 0.45, color: "#5c9e58" },
      { from: 0.45, to: 0.75, color: "#d9a441" },
      { from: 0.75, to: 1, color: "#c9423a" },
    ];
    for (const z of zones) {
      ctx.beginPath();
      ctx.arc(0, 0, r - 8, startA + span * z.from, startA + span * z.to);
      ctx.strokeStyle = z.color;
      ctx.lineWidth = 7;
      ctx.stroke();
    }

    // Needle with subtle jitter in redline
    const jitter = pressure > 75 ? (Math.random() - 0.5) * 0.06 : 0;
    const needleA = startA + span * (pressure / 100) + jitter;
    ctx.strokeStyle = "#e6d8c3";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(needleA) * (r - 12), Math.sin(needleA) * (r - 12));
    ctx.stroke();

    ctx.fillStyle = "#b58b42";
    ctx.beginPath();
    ctx.arc(0, 0, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = "11px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillStyle = pressure >= 75 ? "#e06c65" : "#c7b8a1";
    ctx.fillText(`PRESSURE ${Math.round(pressure)}%`, 0, r + 20);
    ctx.restore();
  }

  function drawStations() {
    if (gameState !== STATE.PLAYING) return;
    for (const s of stations) {
      if (s.active === false) continue;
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

    // Overhead lamp cone + dark vignette (darker & tighter in Level 2)
    const lx = W * 0.5;
    const ly = 45;
    const baseRadius = currentLevel === 2 ? 500 : 620;
    const radius = lampOn ? baseRadius * lampFlicker : 130;
    const darkness = ctx.createRadialGradient(lx, 320, 35, lx, 320, Math.max(160, radius));
    darkness.addColorStop(0, `rgba(255, 195, 120, ${0.11 * lampFlicker})`);
    darkness.addColorStop(0.45, `rgba(8, 6, 5, ${lampOn ? (currentLevel === 2 ? 0.52 : 0.38) : 0.92})`);
    darkness.addColorStop(1, "rgba(0, 0, 0, 0.97)");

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
    // Subtle dark HUD backing panels for readability
    ctx.fillStyle = "rgba(10, 8, 7, 0.62)";
    ctx.fillRect(16, 14, 320, currentLevel === 2 ? 144 : 104);
    ctx.fillRect(W - 266, 14, 250, 120);

    const m1 = stations[0];
    const m2 = stations[3];
    const b1 = stations[1];
    const b2 = stations[4];

    // Left HUD: Level, Objective, Micrometers & Marble Progress
    ctx.font = "bold 15px Georgia, serif";
    ctx.fillStyle = "#f0c87d";
    const objText =
      currentLevel === 1 ? "Level 1: Calibrate & Cross West Bridge" : "Level 2: Guide Both Marbles Safely";
    ctx.fillText(objText, 28, 36);

    ctx.font = "14px Georgia, serif";
    ctx.fillStyle = m1.done ? "#8eb882" : "#d8ccb8";
    ctx.fillText(`Left Mic: ${m1.value.toFixed(2)} / ${m1.target.toFixed(2)} mm`, 28, 60);

    ctx.fillStyle = b1.done ? "#8eb882" : "#c7b8a1";
    ctx.fillText(`West Marble: ${Math.round(b1.progress)}%`, 28, 82);

    if (currentLevel === 2) {
      ctx.fillStyle = m2.done ? "#8eb882" : "#d8ccb8";
      ctx.fillText(`Right Mic: ${m2.value.toFixed(2)} / ${m2.target.toFixed(2)} mm`, 28, 108);

      ctx.fillStyle = b2.done ? "#8eb882" : "#c7b8a1";
      ctx.fillText(`East Marble: ${Math.round(b2.progress)}%`, 28, 130);
    } else {
      ctx.fillStyle = "#b8a892";
      ctx.fillText(`Lamp: ${lampOn ? "ON" : "DOUSED"} [SPACE]`, 28, 104);
    }

    // Right HUD: Time, String Tension, Composure, Lamp & Audio
    ctx.font = "14px Georgia, serif";
    ctx.fillStyle = currentLevel === 2 && levelTimer <= 20 ? "#e06c65" : "#d8ccb8";
    ctx.fillText(currentLevel === 2 ? `Time Left: ${Math.ceil(levelTimer)}s` : "Mode: Guided Starter", W - 252, 36);

    const tensionLabel = stringTension >= 80 ? "CRITICAL" : stringTension >= 50 ? "ELEVATED" : "CALM";
    ctx.fillStyle = stringTension >= 80 ? "#e06c65" : stringTension >= 50 ? "#e8b468" : "#8eb882";
    ctx.fillText(`Tension: ${Math.round(stringTension)}% (${tensionLabel})`, W - 252, 58);

    ctx.fillStyle = sanity <= 30 ? "#e06c65" : "#d8ccb8";
    ctx.fillText(`Composure: ${Math.ceil(sanity)}%`, W - 252, 80);

    ctx.fillStyle = "#c7b8a1";
    ctx.fillText(`Lamp: ${lampOn ? "ON" : "DOUSED"} [SPACE]  |  [M] ${muted ? "Muted" : "Audio"}`, W - 252, 104);

    if (currentLevel === 1) {
      const stepText = !m1.done
        ? "Step 1/2: Drag the Left Micrometer (or press Arrow/Q/E keys) to dial 0.42 mm."
        : "Step 2/2: Bridge aligned! Hold Left Click on the West Marble Bridge to release the marble.";
      ctx.textAlign = "center";
      ctx.font = "17px Georgia, serif";
      ctx.fillStyle = "#f0c87d";
      ctx.fillText(stepText, W / 2, H - 58);
    }

    if (messageTimer > 0) {
      ctx.textAlign = "center";
      ctx.font = "18px Georgia, serif";
      ctx.fillStyle = threatPhase === "manifest" || hazardWarning > 0 ? "#e07a5f" : "#e6d8c3";
      ctx.fillText(message, W / 2, H - 28);
    }

    // In-game Restart & Main Menu buttons (bottom-right)
    const btns = [
      { x: W - 220, label: "[R] Restart" },
      { x: W - 114, label: "[Esc] Menu" },
    ];
    for (const b of btns) {
      ctx.fillStyle = "rgba(28, 22, 18, 0.85)";
      ctx.fillRect(b.x, H - 44, 96, 28);
      ctx.strokeStyle = "#8c6b32";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x, H - 44, 96, 28);
      ctx.font = "13px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#e6d5bc";
      ctx.fillText(b.label, b.x + 48, H - 25);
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
    ctx.save();
    // Subtle screen distortion when dissonant string tension is high
    if (gameState === STATE.PLAYING && stringTension > 50) {
      const shake = ((stringTension - 50) / 50) * 2.5;
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    drawWorkshopBackground();
    drawEquipment();
    drawStations();

    // Render particles
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    drawEntity();
    drawLighting();

    // Occasional subtle visual glitch when threat or tension is elevated
    if (gameState === STATE.PLAYING && (threatPhase !== "dormant" || stringTension > 60) && Math.random() < 0.06) {
      const gy = Math.random() * H;
      ctx.fillStyle = "rgba(215, 195, 165, 0.07)";
      ctx.fillRect(0, gy, W, 2 + Math.random() * 4);
    }

    if (gameState === STATE.PLAYING) {
      drawHUD();
    } else if (gameState === STATE.TITLE) {
      drawOverlay(
        "LUTHIER MICROMETER",
        "Calibrate the fret micrometers, soundboard, and narrow bridges before midnight.",
        "Click or press [SPACE] to enter the workshop"
      );
    } else if (gameState === STATE.LEVEL_COMPLETE) {
      drawOverlay(
        "LEVEL 1 COMPLETE",
        `The marble crossed the calibrated bridge safely.   Score: ${score}`,
        ""
      );
      // Continue button
      const btnX = W / 2 - 120;
      const btnY = H / 2 + 56;
      ctx.save();
      ctx.fillStyle = "#8c6b32";
      ctx.fillRect(btnX, btnY, 240, 46);
      ctx.strokeStyle = "#e6d5bc";
      ctx.lineWidth = 2;
      ctx.strokeRect(btnX, btnY, 240, 46);
      ctx.font = "bold 18px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#120d0a";
      ctx.fillText("Continue to Level 2", W / 2, btnY + 29);
      ctx.restore();
    } else if (gameState === STATE.GAMEOVER) {
      drawOverlay(
        pressure >= 100
          ? "CRITICAL REDLINE"
          : currentLevel === 2 && levelTimer <= 0
            ? "MIDNIGHT STRUCK"
            : "THE STRINGS SNAPPED",
        pressure >= 100
          ? "Workshop pressure ruptured the acoustic rig."
          : currentLevel === 2 && levelTimer <= 0
            ? "You ran out of time before completing the calibration."
            : "Something in the rafters claimed your composure.",
        ""
      );
      drawEndButtons();
    } else if (gameState === STATE.VICTORY) {
      drawOverlay(
        "CALIBRATION COMPLETE",
        `Every fret and bridge rings true.   Final Score: ${score}`,
        ""
      );
      drawEndButtons();
    }
    ctx.restore();
  }

  function drawEndButtons() {
    const btns = [
      { x: W / 2 - 190, label: "Restart Level" },
      { x: W / 2 + 20, label: "Main Menu" },
    ];
    for (const b of btns) {
      ctx.save();
      ctx.fillStyle = "#8c6b32";
      ctx.fillRect(b.x, H / 2 + 56, 170, 44);
      ctx.strokeStyle = "#e6d5bc";
      ctx.lineWidth = 2;
      ctx.strokeRect(b.x, H / 2 + 56, 170, 44);
      ctx.font = "bold 17px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#120d0a";
      ctx.fillText(b.label, b.x + 85, H / 2 + 84);
      ctx.restore();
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
