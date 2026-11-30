(() => {
  "use strict";
  const companyId=document.currentScript?.dataset.company||new URLSearchParams(location.search).get("id");if(!companyId)return;
  const node = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  let entries = [],
    index = 0,
    timer = null,
    playing = !matchMedia("(prefers-reduced-motion: reduce)").matches,
    stage,
    caption,
    toggle,
    viewportVisible = true;
  const safe = (src) => {
    try {
      const url = new URL(src, location.href);
      return ["https:", "http:"].includes(url.protocol) &&
        !url.pathname.includes("..")
        ? url.href
        : null;
    } catch {
      return null;
    }
  };
  function clear() {
    if (timer) clearTimeout(timer);
    timer = null;
  }
  function schedule() {
    clear();
    if (playing && !document.hidden && viewportVisible && entries.length > 1)
      timer = setTimeout(() => display(index + 1), 20000);
  }
  function display(next) {
    if (!entries.length || !stage) return;
    clear();
    const previous = stage.querySelector("video");
    previous?.pause();
    index = (next + entries.length) % entries.length;
    const item = entries[index],
      url = safe(item.src);
    if (!url) {
      schedule();
      return;
    }
    const el = document.createElement(item.type === "video" ? "video" : "img");
    if (item.type === "video") {
      el.controls = true;
      el.muted = true;
      el.defaultMuted = true;
      el.playsInline = true;
      el.preload = "none";
      el.setAttribute("aria-label", item.caption || "Company showcase video");
      el.src = url;
      el.addEventListener(
        "error",
        () => {
          caption.textContent =
            "This clip is unavailable. Use Next to keep exploring.";
        },
        { once: true },
      );
    } else {
      el.src = url;
      el.alt = item.caption || "Company showcase image";
    }
    stage.replaceChildren(el);
    caption.textContent = item.caption || "";
    toggle.textContent = playing ? "Pause rotation" : "Start rotation";
    if (
      item.type === "video" &&
      playing &&
      !document.hidden &&
      viewportVisible &&
      !navigator.connection?.saveData
    )
      el.play().catch(() => {});
    schedule();
  }
  function mount(settings) {
    const welcome = document.querySelector(".welcome-card"),
      description = document.getElementById("compDesc");
    if (!welcome || !description) return;
    if (!document.getElementById("pitstopWelcomeShowcase")) {
      const wrap = node("div", "", "pit-welcome-showcase");
      wrap.id = "pitstopWelcomeShowcase";
      wrap.setAttribute("aria-label", "Restaurant food showcase");
      stage = node("div", "", "pit-showcase-stage");
      caption = node("p", "", "pit-showcase-caption");
      caption.setAttribute("aria-live", "off");
      const controls = node("div", "", "pit-showcase-controls");
      for (const [label, action] of [
        ["Previous", () => display(index - 1)],
        [
          "Pause rotation",
          () => {
            playing = !playing;
            if (!playing) stage.querySelector("video")?.pause();
            else
              stage
                .querySelector("video")
                ?.play()
                .catch(() => {});
            toggle.textContent = playing ? "Pause rotation" : "Start rotation";
            schedule();
          },
        ],
        ["Next", () => display(index + 1)],
      ]) {
        const b = node("button", label);
        b.type = "button";
        b.onclick = action;
        controls.append(b);
        if (label === "Pause rotation") toggle = b;
      }
      wrap.append(stage, caption, controls);
      welcome.append(wrap);
      if ("IntersectionObserver" in window)
        new IntersectionObserver(
          ([event]) => {
            viewportVisible = event.isIntersecting;
            if (!viewportVisible) stage.querySelector("video")?.pause();
            else if (playing && !navigator.connection?.saveData)
              stage
                .querySelector("video")
                ?.play()
                .catch(() => {});
            schedule();
          },
          { threshold: 0.1 },
        ).observe(wrap);
    }
    entries = settings.welcomeMedia || [];
    stage.hidden = !entries.length;
    toggle.parentElement.hidden = !entries.length;
    if (entries.length) display(0);
    else caption.textContent = "";
    description.textContent = settings.offerIntro || "";
    let grid = document.getElementById("pitstopOfferDetails");
    if (!grid) {
      grid = node("div", "", "pit-offer-details");
      grid.id = "pitstopOfferDetails";
      description.after(grid);
    }
    grid.replaceChildren(
      ...(settings.offerSections || []).map((item) => {
        const card = node("article");
        card.append(node("h4", item.title), node("p", item.text));
        return card;
      }),
    );
    if (companyId === "2" && !document.getElementById("pitstopOfferLinks")) {
      const links = node("p");
      links.id = "pitstopOfferLinks";
      for (const [label, href] of [
        ["Explore the live menu", "pitstop-store.html#menu"],
        ["Plan a stay", "pitstop-store.html#stay"],
      ]) {
        const a = node("a", label);
        a.href = href;
        links.append(a, document.createTextNode("   "));
      }
      grid.after(links);
    }
  }
  // The shared company renderer loads configuration asynchronously. Observe only
  // its two text nodes so this enrichment survives either response order.
  let state = null,
    queued = false;
  const refresh = () => {
    if (!state || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const d = document.getElementById("compDesc");
      if (d?.textContent !== state.offerIntro) mount(state);
    });
  };
  let folderSlides=[];
  function mergeSlides(managed,folder){const seen=new Set();return [...(managed||[]),...folder].filter(item=>{let url=safe(item.src);if(!url)return false;const key=new URL(url);if(key.origin===location.origin){key.pathname=key.pathname.replace('/public-gallery/gpg-slides/','/assets/GPG-Slides/');if(["/assets/pitstop-dining.jpg","/assets/pitstop-drinks.jpg","/assets/pitstop-breakfast.jpg","/assets/pitstop-grill.mp4","/assets/pitstop-salad.mp4"].includes(key.pathname))key.pathname='/assets/GPG-Slides/'+key.pathname.split('/').pop();}url=key.origin+key.pathname;if(seen.has(url))return false;seen.add(url);return true;});}
  if(companyId==='2')fetch('/api/public/media-galleries/gpg-slides',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(v=>{if(!v?.ok)return;folderSlides=v.items.map(item=>({type:item.type,src:item.url,caption:item.name.replace(/\.[^.]+$/,'').replace(/^[0-9]+[-_ ]*/, '').replace(/[-_]+/g,' ')}));if(state){state={...state,welcomeMedia:mergeSlides(state.welcomeMedia,folderSlides)};mount(state);}}).catch(()=>{});
  fetch(companyId === "2" ? "/api/pitstop/public" : "/api/public/company-sites/"+encodeURIComponent(companyId), { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => {
      if (!v?.ok || (companyId!=="2" && !v.configured)) return;
      if(companyId!=="2"&&!v.settings.welcomeMedia.length&&v.settings.featureImage)v.settings.welcomeMedia=[{type:"image",src:v.settings.featureImage,caption:""}];
      state = {...v.settings,welcomeMedia:mergeSlides(v.settings.welcomeMedia,folderSlides)};
      mount(state);
      const d = document.getElementById("compDesc");
      if (d)
        new MutationObserver(refresh).observe(d, {
          childList: true,
          characterData: true,
          subtree: true,
        });
    })
    .catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clear();
      stage?.querySelector("video")?.pause();
    } else {
      if (playing && viewportVisible && !navigator.connection?.saveData)
        stage
          ?.querySelector("video")
          ?.play()
          .catch(() => {});
      schedule();
    }
  });
  window.addEventListener("pagehide", () => {
    clear();
    stage?.querySelector("video")?.pause();
  });
})();
