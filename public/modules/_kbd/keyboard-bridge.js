(function () {
  if (window.__KBD_BRIDGE_INSTALLED__) return;
  window.__KBD_BRIDGE_INSTALLED__ = true;

  // Determine current module slug from /modules/<slug>/...
  var pathMatch = (window.location.pathname || '').match(/\/modules\/([^/]+)/i);
  var slug = (pathMatch ? pathMatch[1] : '').toLowerCase();

  var MOUSE_ONLY_MODULES = new Set([
    'cookie-clicker',
    'google-solitaire',
    'papas-burgeria',
    'papas-freezeria',
    'papas-pizzeria',
    'push-your-luck',
    'tiny-fishing',
    '8ball-billiards',
  ]);

  var FPS_MODULES = new Set([
    'minecraft',
    'baldis-basics',
    'cluster-rush',
    'superhot',
  ]);

  var RETRO_MODULES = new Set(['retro-bowl']);

  var mode = MOUSE_ONLY_MODULES.has(slug)
    ? 'mouse-only'
    : FPS_MODULES.has(slug)
      ? 'fps'
      : RETRO_MODULES.has(slug)
        ? 'retro'
        : 'keyboard';

  // State
  var cx = Math.max(40, Math.round((window.innerWidth || 800) / 2));
  var cy = Math.max(40, Math.round((window.innerHeight || 600) / 2));
  var arrowCursorMode = mode === 'mouse-only';
  var fpsLookMode = false; // in 'fps' mode, starts in cursor mode for menus; switches automatically on pointer lock or via M / \
  var cursorVisible = mode === 'mouse-only' || mode === 'fps' || mode === 'retro';
  var leftHeld = false;
  var rightHeld = false;
  var dragLocked = false;
  var helpVisible = false;
  var hudMinimized = false;
  var virtualLockTarget = null;
  var pointerTargetEl = null;

  var keysDown = new Set();
  var speedScale = 0;

  // --- 1. Virtual Pointer Lock Shim (runs before Unity/Eaglercraft scripts) ---
  var protoEl = window.Element && Element.prototype;
  var protoDoc = window.Document && Document.prototype;
  var origReqLock =
    protoEl &&
    (protoEl.requestPointerLock ||
      protoEl.mozRequestPointerLock ||
      protoEl.webkitRequestPointerLock);
  var origExitLock =
    protoDoc &&
    (protoDoc.exitPointerLock ||
      protoDoc.mozExitPointerLock ||
      protoDoc.webkitExitPointerLock);

  function getRealDescriptor(name) {
    if (protoDoc) {
      var d = Object.getOwnPropertyDescriptor(protoDoc, name);
      if (d) return d;
    }
    return Object.getOwnPropertyDescriptor(document, name) || null;
  }

  var realPLEDesc = getRealDescriptor('pointerLockElement');
  var realMozPLEDesc = getRealDescriptor('mozPointerLockElement');
  var realWebkitPLEDesc = getRealDescriptor('webkitPointerLockElement');

  function getRealPointerLockEl() {
    try {
      if (realPLEDesc && realPLEDesc.get) return realPLEDesc.get.call(document);
      if (realWebkitPLEDesc && realWebkitPLEDesc.get) return realWebkitPLEDesc.get.call(document);
      if (realMozPLEDesc && realMozPLEDesc.get) return realMozPLEDesc.get.call(document);
    } catch (_) {}
    return null;
  }

  function dispatchPointerLockChange() {
    try {
      document.dispatchEvent(new Event('pointerlockchange', { bubbles: false }));
      document.dispatchEvent(new Event('webkitpointerlockchange', { bubbles: false }));
      document.dispatchEvent(new Event('mozpointerlockchange', { bubbles: false }));
    } catch (_) {}
  }

  function engageVirtualLock(el) {
    var target = el || findPrimaryCanvas() || document.body;
    if (!target) return;
    virtualLockTarget = target;
    if (mode === 'fps') {
      fpsLookMode = true;
      cursorVisible = false;
      updateHud();
    }
    dispatchPointerLockChange();
  }

  function releaseVirtualLock() {
    var had = Boolean(virtualLockTarget);
    virtualLockTarget = null;
    if (origExitLock) {
      try {
        origExitLock.call(document);
      } catch (_) {}
    }
    if (mode === 'fps') {
      fpsLookMode = false;
      cursorVisible = true;
      updateHud();
    }
    if (had) dispatchPointerLockChange();
  }

  function installPointerLockDescriptor(propName, realDesc) {
    try {
      Object.defineProperty(document, propName, {
        configurable: true,
        get: function () {
          var real = realDesc && realDesc.get ? realDesc.get.call(document) : null;
          if (real) return real;
          if (virtualLockTarget && document.contains(virtualLockTarget)) {
            return virtualLockTarget;
          }
          return null;
        },
      });
    } catch (_) {}
  }

  installPointerLockDescriptor('pointerLockElement', realPLEDesc);
  installPointerLockDescriptor('mozPointerLockElement', realMozPLEDesc);
  installPointerLockDescriptor('webkitPointerLockElement', realWebkitPLEDesc);

  if (protoEl) {
    var wrappedRequestLock = function () {
      var self = this;
      var result;
      var failed = false;
      if (origReqLock) {
        try {
          result = origReqLock.apply(self, arguments);
        } catch (_) {
          failed = true;
        }
      } else {
        failed = true;
      }

      if (mode === 'fps') {
        fpsLookMode = true;
        cursorVisible = false;
        updateHud();
      }

      if (result && typeof result.then === 'function') {
        return result.catch(function () {
          engageVirtualLock(self);
        });
      }
      if (failed || !getRealPointerLockEl()) {
        engageVirtualLock(self);
      }
      return result;
    };

    try {
      protoEl.requestPointerLock = wrappedRequestLock;
      if (protoEl.mozRequestPointerLock) protoEl.mozRequestPointerLock = wrappedRequestLock;
      if (protoEl.webkitRequestPointerLock) protoEl.webkitRequestPointerLock = wrappedRequestLock;
    } catch (_) {}
  }

  if (protoDoc) {
    try {
      protoDoc.exitPointerLock = function () {
        releaseVirtualLock();
      };
    } catch (_) {}
  }

  document.addEventListener('pointerlockchange', function () {
    if (mode !== 'fps') return;
    var active = Boolean(getRealPointerLockEl() || virtualLockTarget);
    fpsLookMode = active;
    cursorVisible = !active;
    updateHud();
  });

  // --- 2. Helpers ---
  function isTypingElement(el) {
    if (!el) return false;
    var tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function findPrimaryCanvas() {
    var canvases = document.querySelectorAll('canvas');
    var best = null;
    var bestArea = 0;
    for (var i = 0; i < canvases.length; i++) {
      var c = canvases[i];
      var rect = c.getBoundingClientRect();
      var area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = c;
      }
    }
    return best;
  }

  function focusGameSurface() {
    if (isTypingElement(document.activeElement)) return;
    var target = findPrimaryCanvas();
    if (target) {
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '0');
      try {
        target.focus({ preventScroll: true });
      } catch (_) {}
    } else if (document.body) {
      try {
        window.focus();
      } catch (_) {}
    }
  }

  function clampCursor() {
    var w = window.innerWidth || 800;
    var h = window.innerHeight || 600;
    if (cx < 2) cx = 2;
    if (cy < 2) cy = 2;
    if (cx > w - 2) cx = w - 2;
    if (cy > h - 2) cy = h - 2;
  }

  function resolveElementAtCursor() {
    var el = document.elementFromPoint(cx, cy);
    if (el && el.closest && el.closest('#__kbd_hud_root')) {
      return findPrimaryCanvas() || document.body;
    }
    return el || findPrimaryCanvas() || document.body;
  }

  function computeButtonsMask() {
    return (leftHeld ? 1 : 0) | (rightHeld ? 2 : 0);
  }

  function makeMouseLikeEvent(EventCtor, type, target, opts) {
    var init = {
      bubbles: type !== 'mouseenter' && type !== 'mouseleave',
      cancelable: true,
      composed: true,
      view: window,
      detail: opts.detail || (type === 'click' || type === 'dblclick' ? 1 : 0),
      screenX: cx,
      screenY: cy,
      clientX: cx,
      clientY: cy,
      button: typeof opts.button === 'number' ? opts.button : 0,
      buttons: computeButtonsMask(),
      ctrlKey: Boolean(opts.ctrlKey),
      shiftKey: Boolean(opts.shiftKey),
      altKey: Boolean(opts.altKey),
      metaKey: Boolean(opts.metaKey),
    };
    if (EventCtor === window.PointerEvent) {
      init.pointerId = 1;
      init.pointerType = 'mouse';
      init.isPrimary = true;
      init.width = 1;
      init.height = 1;
      init.pressure = computeButtonsMask() ? 0.5 : 0;
    }
    var ev;
    try {
      ev = new EventCtor(type, init);
    } catch (_) {
      ev = document.createEvent('MouseEvents');
      ev.initMouseEvent(
        type,
        init.bubbles,
        true,
        window,
        init.detail,
        cx,
        cy,
        cx,
        cy,
        false,
        false,
        false,
        false,
        init.button,
        null
      );
    }
    var dx = opts.dx || 0;
    var dy = opts.dy || 0;
    try {
      Object.defineProperty(ev, 'movementX', { value: dx });
      Object.defineProperty(ev, 'movementY', { value: dy });
      Object.defineProperty(ev, 'mozMovementX', { value: dx });
      Object.defineProperty(ev, 'mozMovementY', { value: dy });
      Object.defineProperty(ev, 'webkitMovementX', { value: dx });
      Object.defineProperty(ev, 'webkitMovementY', { value: dy });
    } catch (_) {}
    target.dispatchEvent(ev);
  }

  function dispatchPointerAndMouse(typeMouse, typePointer, target, opts) {
    if (!target) return;
    if (typePointer && window.PointerEvent) {
      makeMouseLikeEvent(window.PointerEvent, typePointer, target, opts || {});
    }
    if (typeMouse) {
      makeMouseLikeEvent(MouseEvent, typeMouse, target, opts || {});
    }
  }

  function emitMove(dx, dy) {
    if (mode === 'fps' && fpsLookMode) {
      var lockTarget =
        getRealPointerLockEl() || virtualLockTarget || findPrimaryCanvas() || document.body;
      if (!lockTarget) return;
      if (!getRealPointerLockEl() && !virtualLockTarget) {
        engageVirtualLock(lockTarget);
      }
      dispatchPointerAndMouse('mousemove', 'pointermove', lockTarget, {
        dx: dx,
        dy: dy,
        button: 0,
      });
      return;
    }

    var el = resolveElementAtCursor();
    if (!el) return;
    if (pointerTargetEl && pointerTargetEl !== el) {
      dispatchPointerAndMouse('mouseout', 'pointerout', pointerTargetEl, { dx: 0, dy: 0 });
    }
    pointerTargetEl = el;
    dispatchPointerAndMouse('mousemove', 'pointermove', el, { dx: dx, dy: dy, button: 0 });
  }

  function triggerLeftDown() {
    if (leftHeld) return;
    leftHeld = true;
    var target =
      mode === 'fps' && fpsLookMode
        ? getRealPointerLockEl() || virtualLockTarget || findPrimaryCanvas() || document.body
        : resolveElementAtCursor();
    pointerTargetEl = target;
    if (target && !isTypingElement(target) && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch (_) {}
    }
    dispatchPointerAndMouse('mousedown', 'pointerdown', target, { button: 0, detail: 1 });
    updateCursorGraphic();
  }

  function triggerLeftUp(sendClick) {
    if (!leftHeld) return;
    leftHeld = false;
    var target =
      mode === 'fps' && fpsLookMode
        ? getRealPointerLockEl() || virtualLockTarget || findPrimaryCanvas() || document.body
        : pointerTargetEl || resolveElementAtCursor();
    dispatchPointerAndMouse('mouseup', 'pointerup', target, { button: 0, detail: 1 });
    if (sendClick && target && !(mode === 'fps' && fpsLookMode)) {
      if (target.tagName === 'A' || target.tagName === 'BUTTON') {
        try {
          target.click();
        } catch (_) {
          makeMouseLikeEvent(MouseEvent, 'click', target, { button: 0, detail: 1 });
        }
      } else {
        makeMouseLikeEvent(MouseEvent, 'click', target, { button: 0, detail: 1 });
      }
    }
    updateCursorGraphic();
  }

  function triggerDoubleClick() {
    var target = resolveElementAtCursor();
    if (!target) return;
    triggerLeftDown();
    triggerLeftUp(true);
    makeMouseLikeEvent(MouseEvent, 'mousedown', target, { button: 0, detail: 2 });
    makeMouseLikeEvent(MouseEvent, 'mouseup', target, { button: 0, detail: 2 });
    makeMouseLikeEvent(MouseEvent, 'click', target, { button: 0, detail: 2 });
    makeMouseLikeEvent(MouseEvent, 'dblclick', target, { button: 0, detail: 2 });
  }

  function triggerRightClickDown() {
    if (rightHeld) return;
    rightHeld = true;
    var target =
      mode === 'fps' && fpsLookMode
        ? getRealPointerLockEl() || virtualLockTarget || findPrimaryCanvas() || document.body
        : resolveElementAtCursor();
    dispatchPointerAndMouse('mousedown', 'pointerdown', target, { button: 2, detail: 1 });
    updateCursorGraphic();
  }

  function triggerRightClickUp() {
    if (!rightHeld) return;
    rightHeld = false;
    var target =
      mode === 'fps' && fpsLookMode
        ? getRealPointerLockEl() || virtualLockTarget || findPrimaryCanvas() || document.body
        : resolveElementAtCursor();
    dispatchPointerAndMouse('mouseup', 'pointerup', target, { button: 2, detail: 1 });
    makeMouseLikeEvent(MouseEvent, 'contextmenu', target, { button: 2, detail: 1 });
    updateCursorGraphic();
  }

  function triggerWheel(deltaY) {
    var target = resolveElementAtCursor();
    if (!target) return;
    try {
      var we = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: cx,
        clientY: cy,
        deltaY: deltaY,
        deltaMode: 0,
      });
      target.dispatchEvent(we);
    } catch (_) {}

    // Also scroll nearest scrollable DOM container (helpful for Cookie Clicker store)
    var node = target;
    while (node && node !== document.documentElement) {
      if (node.scrollHeight > node.clientHeight + 4) {
        var style = window.getComputedStyle(node);
        if (style.overflowY === 'auto' || style.overflowY === 'scroll') {
          node.scrollTop += deltaY;
          return;
        }
      }
      node = node.parentElement;
    }
    window.scrollBy(0, deltaY);
  }

  // --- 3. Visual Crosshair & Keyboard Legend UI ---
  var rootEl, cursorEl, badgeEl, helpEl;

  function ensureHud() {
    if (rootEl || !document.body) return;
    rootEl = document.createElement('div');
    rootEl.id = '__kbd_hud_root';
    rootEl.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:2147483640;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;';

    cursorEl = document.createElement('div');
    cursorEl.style.cssText =
      'position:fixed;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:9999px;' +
      'border:2px solid #ffffff;box-shadow:0 0 0 1.5px #0f172a,0 2px 6px rgba(0,0,0,.45);' +
      'background:rgba(15,23,42,0.22);pointer-events:none;transition:transform 60ms ease,background-color 60ms ease;';
    var dot = document.createElement('div');
    dot.style.cssText =
      'position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:9999px;background:#ffffff;';
    cursorEl.appendChild(dot);

    badgeEl = document.createElement('div');
    badgeEl.style.cssText =
      'position:fixed;right:10px;bottom:10px;background:rgba(15,23,42,0.84);color:#f8fafc;' +
      'border:1px solid rgba(255,255,255,0.22);border-radius:6px;padding:5px 9px;font-size:11px;' +
      'line-height:1.35;pointer-events:none;backdrop-filter:blur(4px);max-width:calc(100vw - 20px);';

    helpEl = document.createElement('div');
    helpEl.style.cssText =
      'position:fixed;right:10px;bottom:44px;width:300px;max-width:calc(100vw - 20px);' +
      'background:rgba(15,23,42,0.94);color:#f8fafc;border:1px solid rgba(255,255,255,0.25);' +
      'border-radius:8px;padding:12px 14px;font-size:12px;line-height:1.5;pointer-events:none;' +
      'box-shadow:0 12px 30px rgba(0,0,0,0.45);display:none;';

    rootEl.appendChild(cursorEl);
    rootEl.appendChild(helpEl);
    rootEl.appendChild(badgeEl);
    document.body.appendChild(rootEl);

    updateCursorGraphic();
    updateHud();
  }

  function updateCursorGraphic() {
    if (!cursorEl) return;
    cursorEl.style.display = cursorVisible ? 'block' : 'none';
    cursorEl.style.left = cx + 'px';
    cursorEl.style.top = cy + 'px';
    var active = leftHeld || rightHeld || dragLocked;
    cursorEl.style.transform = active ? 'scale(0.82)' : 'scale(1)';
    cursorEl.style.backgroundColor = dragLocked
      ? 'rgba(59,130,246,0.55)'
      : leftHeld
        ? 'rgba(16,185,129,0.55)'
        : rightHeld
          ? 'rgba(245,158,11,0.55)'
          : 'rgba(15,23,42,0.22)';
  }

  function updateHud() {
    if (!badgeEl || !helpEl) return;
    badgeEl.style.display = hudMinimized ? 'none' : 'block';

    var dragNote = dragLocked ? ' · DRAG LOCKED (Y)' : '';
    if (mode === 'mouse-only') {
      badgeEl.textContent =
        'KBD Cursor · Move: Arrows/IJKL · Click: Space/Enter/U · Drag: Y · Help: ?' + dragNote;
    } else if (mode === 'fps') {
      badgeEl.textContent = fpsLookMode
        ? 'FPS LOOK · Turn: IJKL · Hit: U · Use: O · Cursor Menu: M or \\ · Help: ?'
        : 'FPS CURSOR · Move: Arrows/IJKL · Click: U/Enter · Look Mode: M or \\ · Help: ?';
    } else if (mode === 'retro') {
      badgeEl.textContent =
        'KBD · Run: Arrows/WASD · Aim Cursor: IJKL · Throw/Click: U · Drag: Y · Help: ?' +
        dragNote;
    } else {
      badgeEl.textContent = arrowCursorMode
        ? 'CURSOR MODE · Arrows/IJKL Move · U Click · Back to Keys: \\ · Help: ?' + dragNote
        : 'KBD · Play: Arrows/WASD/Space · Menu Cursor: IJKL + U · Arrow-Cursor: \\ · Help: ?';
    }

    if (helpVisible) {
      helpEl.style.display = 'block';
      var lines = [];
      if (mode === 'mouse-only') {
        lines = [
          '<strong>Keyboard-Only Pointer Mode</strong>',
          '• <b>Arrows</b> or <b>I/J/K/L</b>: Move cursor (hold <b>Shift</b> = slow precision)',
          '• <b>Space</b> / <b>Enter</b> / <b>U</b>: Left click / hold to drag',
          '• <b>Y</b>: Toggle Drag-Lock (drag cards, cue, toppings cleanly)',
          '• <b>X</b>: Double-click · <b>O</b>: Right-click · <b>C/V</b>: Scroll',
          '• <b>H</b>: Hide HUD · <b>?</b> or <b>F1</b>: Close help',
        ];
      } else if (mode === 'fps') {
        lines = [
          '<strong>Keyboard-Only 3D Controls</strong>',
          '• <b>W/A/S/D</b>, <b>Space</b>, <b>Shift</b>: Move, jump, sprint/sneak',
          '• <b>M</b> or <b>\\</b>: Switch between <b>Look Mode</b> and <b>Menu Cursor</b>',
          '• <b>I/J/K/L</b>: Turn camera (Look Mode) or move cursor (Menu Mode)',
          '• <b>U</b>: Left Click (Mine/Attack/Select) · <b>O</b>: Right Click (Place/Use)',
          '• <b>H</b>: Hide HUD · <b>?</b> or <b>F1</b>: Close help',
        ];
      } else {
        lines = [
          '<strong>Keyboard-Only Controls</strong>',
          '• <b>Arrows / WASD / Space / Enter</b>: Native game controls',
          '• <b>I/J/K/L</b>: Move menu/aim cursor (hold <b>Shift</b> = precision)',
          '• <b>U</b>: Left click / hold · <b>Y</b>: Drag-Lock · <b>O</b>: Right-click',
          '• <b>\\</b>: Toggle Arrow Keys between Gameplay & Cursor',
          '• <b>H</b>: Hide HUD · <b>?</b> or <b>F1</b>: Close help',
        ];
      }
      helpEl.innerHTML = lines.join('<br>');
    } else {
      helpEl.style.display = 'none';
    }
    updateCursorGraphic();
  }

  // --- 4. Animation Loop for Smooth 60fps Cursor / Camera Motion ---
  var lastTs = 0;
  function tick(ts) {
    var dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
    lastTs = ts;

    var vx = 0;
    var vy = 0;

    if (keysDown.has('j') || keysDown.has('num4')) vx -= 1;
    if (keysDown.has('l') || keysDown.has('num6')) vx += 1;
    if (keysDown.has('i') || keysDown.has('num8')) vy -= 1;
    if (keysDown.has('k') || keysDown.has('num2')) vy += 1;

    var arrowsAsCursor =
      mode === 'mouse-only' ||
      (mode === 'fps' && !fpsLookMode) ||
      ((mode === 'keyboard' || mode === 'retro') && arrowCursorMode);

    if (arrowsAsCursor) {
      if (keysDown.has('arrowleft')) vx -= 1;
      if (keysDown.has('arrowright')) vx += 1;
      if (keysDown.has('arrowup')) vy -= 1;
      if (keysDown.has('arrowdown')) vy += 1;
    }

    if (vx !== 0 || vy !== 0) {
      speedScale = Math.min(1, speedScale + dt * 5);
      var fine = keysDown.has('shift');
      var baseSpeed = mode === 'fps' && fpsLookMode ? (fine ? 220 : 620) : fine ? 170 : 540;
      var mag = Math.hypot(vx, vy) || 1;
      var stepX = (vx / mag) * baseSpeed * (0.35 + 0.65 * speedScale) * dt;
      var stepY = (vy / mag) * baseSpeed * (0.35 + 0.65 * speedScale) * dt;

      if (mode === 'fps' && fpsLookMode) {
        emitMove(Math.round(stepX), Math.round(stepY));
      } else {
        if (!cursorVisible) {
          cursorVisible = true;
          updateHud();
        }
        var oldX = cx;
        var oldY = cy;
        cx += stepX;
        cy += stepY;
        clampCursor();
        updateCursorGraphic();
        emitMove(Math.round(cx - oldX), Math.round(cy - oldY));
      }
    } else {
      speedScale = 0;
    }

    window.requestAnimationFrame(tick);
  }
  window.requestAnimationFrame(tick);

  // --- 5. Key Handling (Capture Phase so it cleanly intercepts bridge hotkeys & prevents page scroll) ---
  function normalizeNavKey(e) {
    var k = (e.key || '').toLowerCase();
    if (e.code === 'Numpad4') return 'num4';
    if (e.code === 'Numpad6') return 'num6';
    if (e.code === 'Numpad8') return 'num8';
    if (e.code === 'Numpad2') return 'num2';
    return k;
  }

  function handleKeyDown(e) {
    if (!e.isTrusted) return;
    ensureHud();

    var active = document.activeElement;
    if (isTypingElement(active)) {
      if (e.key === 'Escape' && active && typeof active.blur === 'function') {
        active.blur();
        focusGameSurface();
      }
      return;
    }

    var k = normalizeNavKey(e);
    if (k === 'shift') keysDown.add('shift');

    // Alt+F fullscreen forward to outer SimulationViewport
    if (e.altKey && k === 'f') {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'kbd-toggle-fullscreen' }, window.location.origin);
        }
      } catch (_) {}
      return;
    }

    // Help overlay toggle (? or F1)
    if (e.key === '?' || e.key === 'F1') {
      e.preventDefault();
      e.stopPropagation();
      helpVisible = !helpVisible;
      hudMinimized = false;
      updateHud();
      return;
    }

    // Minimize HUD (H)
    if (k === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (mode !== 'fps' || !fpsLookMode) {
        e.preventDefault();
        hudMinimized = !hudMinimized;
        if (hudMinimized) helpVisible = false;
        updateHud();
        return;
      }
    }

    // Mode toggle (\ or M in FPS)
    if (e.key === '\\' || (mode === 'fps' && k === 'm')) {
      e.preventDefault();
      e.stopPropagation();
      if (mode === 'fps') {
        if (fpsLookMode) {
          releaseVirtualLock();
        } else {
          engageVirtualLock(findPrimaryCanvas());
        }
      } else if (mode !== 'mouse-only') {
        arrowCursorMode = !arrowCursorMode;
        if (arrowCursorMode) cursorVisible = true;
        updateHud();
      }
      return;
    }

    // Virtual cursor / look directions: I / J / K / L + Numpad 8/4/2/6
    if (k === 'i' || k === 'j' || k === 'k' || k === 'l' || k === 'num4' || k === 'num6' || k === 'num8' || k === 'num2') {
      e.preventDefault();
      e.stopPropagation();
      keysDown.add(k);
      if (mode === 'keyboard' && !cursorVisible) {
        cursorVisible = true;
        updateHud();
      }
      return;
    }

    // Arrow keys when acting as virtual cursor
    var arrowsAsCursor =
      mode === 'mouse-only' ||
      (mode === 'fps' && !fpsLookMode) ||
      ((mode === 'keyboard' || mode === 'retro') && arrowCursorMode);

    if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
      e.preventDefault();
      if (arrowsAsCursor) {
        e.stopPropagation();
        keysDown.add(k);
      }
      return;
    }

    // Prevent Space from scrolling page in every game
    if (e.key === ' ') {
      e.preventDefault();
    }

    // Primary Click / Hold (U in all modes; Space or Enter in mouse-only; Enter on menu cursor in FPS)
    if (
      k === 'u' ||
      (mode === 'mouse-only' && (e.key === ' ' || e.key === 'Enter')) ||
      (mode === 'fps' && !fpsLookMode && e.key === 'Enter')
    ) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        if (dragLocked) {
          dragLocked = false;
          triggerLeftUp(true);
          updateHud();
        } else {
          triggerLeftDown();
        }
      }
      return;
    }

    // Drag-Lock toggle (Y)
    if (k === 'y') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        dragLocked = !dragLocked;
        if (dragLocked) {
          triggerLeftDown();
        } else {
          triggerLeftUp(true);
        }
        updateHud();
      }
      return;
    }

    // Right Click (O)
    if (k === 'o') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) triggerRightClickDown();
      return;
    }

    // Double Click (X in mouse-only) & Wheel Scroll (C / V in mouse-only)
    if (mode === 'mouse-only') {
      if (k === 'x') {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) triggerDoubleClick();
        return;
      }
      if (k === 'c') {
        e.preventDefault();
        e.stopPropagation();
        triggerWheel(-180);
        return;
      }
      if (k === 'v') {
        e.preventDefault();
        e.stopPropagation();
        triggerWheel(180);
        return;
      }
    }

    // Special smart helper for paper.io 2 Start screen when pressing Enter
    if (slug === 'paperio2' && e.key === 'Enter') {
      var playBtn = document.getElementById('play');
      var uiWrap = document.getElementById('ui');
      if (playBtn && uiWrap && uiWrap.style.display !== 'none') {
        e.preventDefault();
        playBtn.click();
        setTimeout(focusGameSurface, 80);
      }
    }
  }

  function handleKeyUp(e) {
    if (!e.isTrusted) return;
    var k = normalizeNavKey(e);
    if (k === 'shift') keysDown.delete('shift');
    keysDown.delete(k);

    if (
      k === 'u' ||
      (mode === 'mouse-only' && (e.key === ' ' || e.key === 'Enter')) ||
      (mode === 'fps' && !fpsLookMode && e.key === 'Enter')
    ) {
      if (!dragLocked) {
        triggerLeftUp(true);
      }
    }
    if (k === 'o') {
      triggerRightClickUp();
    }
  }

  window.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('keyup', handleKeyUp, true);

  window.addEventListener('blur', function () {
    keysDown.clear();
    if (leftHeld && !dragLocked) triggerLeftUp(false);
    if (rightHeld) triggerRightClickUp();
  });

  // Auto-focus canvas and initialize HUD after DOM ready
  function onReady() {
    ensureHud();
    focusGameSurface();
    setTimeout(focusGameSurface, 350);
    setTimeout(focusGameSurface, 1200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onReady);
  } else {
    onReady();
  }
})();
