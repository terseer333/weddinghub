// The photo slideshow shared by the couple, guest and committee dashboards.
// Every photo is shown whole, whatever its shape; see photo-slideshow.css.
(() => {
  const INTERVAL = 6000;
  const ICONS = {
    previous: '<path d="m15 5-7 7 7 7"/>', next: '<path d="m9 5 7 7-7 7"/>',
    pause: '<path d="M9 6v12M15 6v12"/>', play: '<path d="M8 5.5v13l10-6.5z"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  const mounted = new WeakMap();

  function element(tag, className, attributes = {}) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
    return node;
  }

  function button(className, label, iconName) {
    const node = element("button", className, { type: "button", "aria-label": label });
    if (iconName) node.innerHTML = icon(iconName);
    return node;
  }

  // frame puts one whole photo inside host, over a blurred copy of itself.
  function frame(host, url, alt = "", onError) {
    host.querySelectorAll(":scope > .photo-frame-backdrop, :scope > .photo-frame-photo").forEach(node => node.remove());
    host.classList.toggle("photo-frame", Boolean(url));
    if (!url) return;
    const backdrop = element("img", "photo-frame-backdrop", { alt: "", "aria-hidden": "true" });
    const photo = element("img", "photo-frame-photo", { alt });
    photo.onload = () => { if (photo.naturalHeight) photo.style.setProperty("--ratio", photo.naturalWidth / photo.naturalHeight); };
    photo.onerror = () => { backdrop.remove(); photo.remove(); onError?.(); };
    backdrop.src = photo.src = url;
    host.prepend(backdrop, photo);
  }

  function onSwipe(node, move) {
    let start = null;
    node.addEventListener("touchstart", event => { start = event.touches.length === 1 ? event.touches[0] : null; }, { passive: true });
    node.addEventListener("touchend", event => {
      if (!start) return;
      const end = event.changedTouches[0], across = end.clientX - start.clientX, down = end.clientY - start.clientY;
      start = null;
      if (Math.abs(across) > 45 && Math.abs(across) > Math.abs(down)) move(across < 0 ? 1 : -1);
    });
  }

  const captionOf = photo => photo.caption || "Wedding photo";
  const position = (index, photos) => `${index + 1} of ${photos.length}`;

  // view opens the full-screen viewer and reports the photo it was closed on.
  function view(photos, index, onClose) {
    const dialog = element("dialog", "photo-viewer", { "aria-label": "Wedding photos" });
    const stage = element("div", "photo-viewer-stage"), image = element("img"), text = element("p", "", { "aria-live": "polite" });
    const close = button("viewer-close", "Close full-screen photo", "close");
    stage.append(image);
    dialog.append(close, stage, text);
    const show = step => {
      index = (index + step + photos.length) % photos.length;
      image.src = photos[index].url;
      image.alt = captionOf(photos[index]);
      const count = element("span");
      count.textContent = position(index, photos);
      text.replaceChildren(captionOf(photos[index]), count);
    };
    if (photos.length > 1) {
      const previous = button("viewer-previous", "Previous photo", "previous"), next = button("viewer-next", "Next photo", "next");
      previous.onclick = () => show(-1);
      next.onclick = () => show(1);
      dialog.append(previous, next);
      onSwipe(stage, show);
      dialog.addEventListener("keydown", event => {
        if (event.key === "ArrowLeft") show(-1);
        if (event.key === "ArrowRight") show(1);
      });
    }
    close.onclick = () => dialog.close();
    stage.onclick = event => { if (event.target === stage) dialog.close(); };
    dialog.addEventListener("close", () => { dialog.remove(); onClose(index); }, { once: true });
    document.body.append(dialog);
    show(0);
    dialog.showModal();
  }

  // mount draws the slideshow in host. Calling it again with the same photos changes nothing, so a
  // page can redraw itself without sending the viewer back to the first photo.
  function mount(host, photos, { onDark = false, onEmpty } = {}) {
    photos = photos.filter(photo => photo?.url);
    const key = JSON.stringify(photos.map(photo => [photo.id, photo.url, photo.caption]));
    const current = mounted.get(host);
    if (current?.key === key) return;
    current?.stop();
    mounted.delete(host);
    host.replaceChildren();
    host.classList.remove("photo-slideshow", "on-dark");
    if (!photos.length) { onEmpty?.(); return; }

    host.classList.add("photo-slideshow");
    host.classList.toggle("on-dark", onDark);
    host.setAttribute("role", "region");
    host.setAttribute("aria-roledescription", "carousel");
    host.setAttribute("aria-label", "Wedding photos");

    const many = photos.length > 1;
    let index = 0, timer = 0, hovering = false, visible = !("IntersectionObserver" in window), viewing = false;
    let playing = many && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const stage = element("div", "photo-slideshow-stage");
    const slides = photos.map(() => element("figure", "photo-slideshow-slide"));
    const open = button("photo-slideshow-open", "");
    stage.append(...slides, open);
    const bar = element("div", "photo-slideshow-bar"), text = element("p", "photo-slideshow-text"), caption = element("strong"), count = element("span");
    text.append(caption);
    bar.append(text);
    host.append(stage, bar);

    // A photo that cannot be loaded is left out rather than shown as a broken picture.
    const drop = photo => { if (mounted.get(host)?.key === key) mount(host, photos.filter(item => item !== photo), { onDark, onEmpty }); };
    const load = at => {
      if (slides[at].firstChild) return;
      frame(slides[at], photos[at].url, captionOf(photos[at]), () => drop(photos[at]));
    };

    let play, thumbs = [], strip;
    function show(next) {
      index = (next + photos.length) % photos.length;
      load(index);
      if (many) { load((index + 1) % photos.length); load((index - 1 + photos.length) % photos.length); }
      slides.forEach((slide, at) => { slide.classList.toggle("is-active", at === index); slide.setAttribute("aria-hidden", String(at !== index)); });
      caption.textContent = captionOf(photos[index]);
      count.textContent = position(index, photos);
      open.setAttribute("aria-label", `View full screen: ${captionOf(photos[index])}`);
      thumbs.forEach((thumb, at) => at === index ? thumb.setAttribute("aria-current", "true") : thumb.removeAttribute("aria-current"));
      const thumb = thumbs[index];
      // Scrolls the strip only; scrollIntoView would also move the page.
      if (thumb) strip.scrollTo({ left: thumb.offsetLeft - strip.offsetLeft - (strip.clientWidth - thumb.clientWidth) / 2, behavior: "smooth" });
      schedule();
    }
    function schedule() {
      clearTimeout(timer);
      if (playing && visible && !hovering && !viewing && !document.hidden) timer = setTimeout(() => show(index + 1), INTERVAL);
    }
    function setPlaying(value) {
      playing = value;
      text.setAttribute("aria-live", playing ? "off" : "polite");
      if (play) { play.innerHTML = icon(playing ? "pause" : "play"); play.setAttribute("aria-label", playing ? "Pause slideshow" : "Play slideshow"); }
      schedule();
    }
    // Choosing a photo by hand stops the automatic change, so it stays until the person moves on.
    const choose = at => { setPlaying(false); show(at); };

    open.onclick = () => { viewing = true; schedule(); view(photos, index, at => { viewing = false; if (at === index) schedule(); else choose(at); }); };

    if (many) {
      text.append(count);
      const controls = element("div", "photo-slideshow-controls");
      const previous = button("", "Previous photo", "previous"), next = button("", "Next photo", "next");
      play = button("", "Pause slideshow", "pause");
      previous.onclick = () => choose(index - 1);
      next.onclick = () => choose(index + 1);
      play.onclick = () => setPlaying(!playing);
      controls.append(play, previous, next);
      bar.append(controls);

      strip = element("div", "photo-slideshow-thumbs", { role: "group", "aria-label": "Choose a photo" });
      thumbs = photos.map((photo, at) => {
        const thumb = button("", `Photo ${position(at, photos)}: ${captionOf(photo)}`), image = element("img", "", { alt: "", loading: "lazy" });
        image.src = photo.url;
        image.onerror = () => drop(photo);
        thumb.append(image);
        thumb.onclick = () => choose(at);
        return thumb;
      });
      strip.append(...thumbs);
      host.append(strip);
      onSwipe(stage, step => choose(index + step));
    }

    const life = new AbortController(), on = { signal: life.signal };
    host.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") { hovering = true; schedule(); } }, on);
    host.addEventListener("pointerleave", () => { hovering = false; schedule(); }, on);
    host.addEventListener("focusin", event => { if (playing && event.target !== play && event.target.matches(":focus-visible")) setPlaying(false); }, on);
    document.addEventListener("visibilitychange", schedule, on);
    let observer;
    if (!visible) {
      observer = new IntersectionObserver(entries => { visible = entries[entries.length - 1].isIntersecting; schedule(); }, { threshold: 0.25 });
      observer.observe(stage);
    }
    mounted.set(host, { key, stop() { clearTimeout(timer); life.abort(); observer?.disconnect(); } });
    setPlaying(playing);
    show(0);
  }

  window.WeddingHubPhotos = { mount, frame };
})();
