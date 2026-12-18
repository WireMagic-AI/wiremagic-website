/**
 * @file home — Small behaviours of the home page between its two painted screens.
 * @module website/assets
 *
 * Sections fade in as they arrive, the line above each heading is drawn by the scroll, the sketches
 * draw themselves stroke by stroke and then turn real, the replay plays while it is on screen, and
 * the prompt can be copied. Without this file the page is whole: every one of these starts from the
 * finished state and is only held back by a class this script adds.
 */
(function initializeHomePage() {
  "use strict";

  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var watching = !reduced && "IntersectionObserver" in window;
  function each(selector, fn) { Array.prototype.forEach.call(document.querySelectorAll(selector), fn); }
  function belowFold(node) { return node.getBoundingClientRect().top >= window.innerHeight; }

  // The header lies over the painting until the page has moved.
  var rules = document.querySelectorAll("[data-home-rule]");
  function onScroll() {
    document.body.classList.toggle("hm-scrolled", window.scrollY > 24);
    if (!watching) return;
    Array.prototype.forEach.call(rules, function (rule) {
      var box = rule.getBoundingClientRect();
      var progress = Math.min(1, Math.max(0, (window.innerHeight * 0.94 - box.top) / (window.innerHeight * 0.45)));
      rule.style.strokeDashoffset = String(1.3 * (1 - progress));
    });
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  onScroll();

  if (watching) {
    // Sections below the fold fade in as they arrive. Nothing already on screen is ever hidden.
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.remove("hm-wait");
        seen.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    each(".home2 .hm-reveal", function (node) {
      if (!belowFold(node)) return;
      node.classList.add("hm-wait");
      seen.observe(node);
    });

    // A sketch draws itself when a good part of it is on screen: strokes in the order they were written.
    var drawn = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.remove("hm-wait");
        entry.target.classList.add("hm-go");
        drawn.unobserve(entry.target);
      });
    }, { threshold: 0.35 });
    each("[data-home-draw]", function (picture) {
      if (!belowFold(picture)) return;
      Array.prototype.forEach.call(picture.querySelectorAll(".dr, .fl, text"), function (part, index) { part.style.setProperty("--i", String(index)); });
      picture.classList.add("hm-wait");
      drawn.observe(picture);
    });
  }

  each("details.hm-watch", function (details) {
    var video = details.querySelector("video");
    if (!video) return;
    details.addEventListener("toggle", function () {
      if (!details.open) video.pause();
    });
  });

  // The replay shows the finished drawing until most of it is on screen, then plays from the first
  // stroke. A visitor who prefers no motion keeps the finished drawing, with controls.
  var replay = document.querySelector("[data-home-replay]");
  if (replay) {
    if (!watching) {
      replay.controls = true;
    } else {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) { replay.pause(); return; }
          var started = replay.play();
          if (started && typeof started.catch === "function") started.catch(function () { replay.controls = true; });
        });
      }, { threshold: 0.6 }).observe(replay);
    }
  }

  var button = document.querySelector("[data-home-copy]");
  var say = document.querySelector("[data-home-say]");
  if (button && say) {
    var label = button.textContent;
    button.addEventListener("click", function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(say.textContent).then(function () {
        button.textContent = button.getAttribute("data-copied") || label;
        window.setTimeout(function () { button.textContent = label; }, 1400);
      });
    });
  }
})();
