/* Movies, made for SumenSite.
   Browse, search and save movies. Film data and pictures come from TMDB. */
(() => {
  "use strict";

  const API_KEY = "22e40eda03c997570e3dbc0c3a30edbc";
  const API = "https://api.themoviedb.org/3";
  const IMG = "https://image.tmdb.org/t/p";
  const REGION = (navigator.language || "en-US").split("-")[1]?.toUpperCase() || "US";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const motionOk = () =>
    document.documentElement.dataset.motion !== "off" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- tiny DOM helpers (text always goes in as text, never as HTML) ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  const icon = (name, cls = "") => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", `ic ${cls}`.trim());
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
    use.setAttribute("href", `#i-${name}`);
    svg.append(use);
    return svg;
  };

  // ---------- storage ----------
  const store = {
    get(key, fallback) {
      try {
        const v = JSON.parse(localStorage.getItem(key));
        return v ?? fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        /* storage blocked: it lasts until the page closes */
      }
    },
  };
  let saved = store.get("smovies_list", []); // [{id,title,poster_path,release_date,vote_average}]
  let recent = store.get("smovies_recent", []); // same shape, newest first

  const slim = (m) => ({
    id: m.id,
    title: m.title,
    poster_path: m.poster_path || null,
    backdrop_path: m.backdrop_path || null,
    release_date: m.release_date || "",
    vote_average: m.vote_average || 0,
  });
  const isSaved = (id) => saved.some((m) => m.id === id);

  function toggleSaved(m) {
    if (isSaved(m.id)) {
      saved = saved.filter((x) => x.id !== m.id);
      toast("Removed from My list");
    } else {
      saved = [slim(m), ...saved];
      toast("Added to My list");
    }
    store.set("smovies_list", saved);
    syncSaved();
    if (state.view === "list") renderList();
  }
  function addRecent(m) {
    recent = [slim(m), ...recent.filter((x) => x.id !== m.id)].slice(0, 20);
    store.set("smovies_recent", recent);
  }

  function syncSaved() {
    $$("[data-save]").forEach((el) => {
      const on = isSaved(Number(el.dataset.save));
      el.classList.toggle("on", on);
      el.setAttribute("aria-pressed", String(on));
      if (el.matches(".btn")) {
        el.replaceChildren(icon(on ? "check" : "plus"), on ? "In My list" : "My list");
      } else {
        el.setAttribute("aria-label", on ? "Remove from My list" : "Add to My list");
        el.replaceChildren(icon(on ? "check" : "plus"));
      }
    });
    const n = $("#list-count");
    n.textContent = saved.length;
    n.hidden = saved.length === 0;
  }

  let toastTimer;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 1800);
  }

  // ---------- TMDB ----------
  const cache = new Map();
  function api(path, params = {}) {
    const url = new URL(API + path);
    url.searchParams.set("api_key", API_KEY);
    url.searchParams.set("include_adult", "false");
    for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
    const key = url.toString();
    if (!cache.has(key)) {
      const p = fetch(key).then((r) => {
        if (!r.ok) throw new Error(`TMDB ${r.status}`);
        return r.json();
      });
      p.catch(() => cache.delete(key));
      cache.set(key, p);
    }
    return cache.get(key);
  }
  const clean = (list) => (list || []).filter((m) => !m.adult && m.title);

  const year = (m) => (m.release_date || "").slice(0, 4);
  const rating = (m) => (m.vote_average ? m.vote_average.toFixed(1) : "");
  const watchUrl = (id) => `player.html?tmdbid=${id}`;
  const poster = (path, size = "w342") => (path ? `${IMG}/${size}${path}` : null);

  const state = {
    view: "browse", // browse | list | search
    genre: null,
    sort: "popularity.desc",
    genres: [],
    query: "",
  };
  let renderId = 0; // lets a slow response notice that the page has moved on

  const view = $("#view");

  // ---------- pieces ----------
  function Card(m) {
    const sub = [year(m), m.vote_average ? "★ " + rating(m) : ""].filter(Boolean).join("  ·  ");
    return h(
      "div",
      { class: "card" },
      h(
        "button",
        { type: "button", class: "open", onclick: () => openMovie(m) },
        h(
          "div",
          { class: "poster" },
          m.poster_path
            ? h("img", { src: poster(m.poster_path), alt: "", loading: "lazy", decoding: "async" })
            : h("div", { class: "none", text: m.title }),
          m.vote_average >= 0.1
            ? h("span", { class: "badge" }, icon("star"), rating(m))
            : null
        ),
        h("div", { class: "card-title", text: m.title }),
        h("div", { class: "card-sub", text: sub || " " })
      ),
      h(
        "button",
        {
          type: "button",
          class: "save",
          "data-save": m.id,
          "aria-pressed": "false",
          "aria-label": "Add to My list",
          onclick: () => toggleSaved(m),
        },
        icon("plus")
      )
    );
  }

  function SkeletonCards(n) {
    return Array.from({ length: n }, () =>
      h(
        "div",
        { class: "card skeleton" },
        h("div", { class: "poster" }),
        h("div", { class: "line" }),
        h("div", { class: "line s" })
      )
    );
  }

  function Row(title, movies, extra) {
    const scroller = h("div", { class: "row" }, movies.map(Card));
    const prev = h("button", { type: "button", class: "round", "aria-label": "Scroll left" }, icon("left"));
    const next = h("button", { type: "button", class: "round", "aria-label": "Scroll right" }, icon("right"));
    const by = (dir) => () =>
      scroller.scrollBy({ left: dir * scroller.clientWidth * 0.85, behavior: motionOk() ? "smooth" : "auto" });
    prev.onclick = by(-1);
    next.onclick = by(1);
    const edge = () => {
      prev.disabled = scroller.scrollLeft < 8;
      next.disabled = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 8;
    };
    scroller.addEventListener("scroll", edge, { passive: true });
    requestAnimationFrame(edge);
    return h(
      "section",
      { class: "section" },
      h("div", { class: "section-head" }, h("h2", { text: title }), extra || null, h("div", { class: "arrows" }, prev, next)),
      scroller
    );
  }

  function Hero(items) {
    let index = 0;
    let timer;
    const names = (m) =>
      (m.genre_ids || [])
        .map((id) => state.genres.find((g) => g.id === id)?.name)
        .filter(Boolean)
        .slice(0, 2);

    const slides = items.map((m, i) =>
      h(
        "article",
        { class: "hero-slide" + (i === 0 ? " on" : ""), "aria-hidden": i === 0 ? "false" : "true" },
        h("img", {
          class: "hero-img",
          src: poster(m.backdrop_path, "w1280"),
          alt: "",
          decoding: "async",
          loading: i === 0 ? "eager" : "lazy",
        }),
        h("div", { class: "hero-dim" }),
        h(
          "div",
          { class: "hero-copy glass" },
          h(
            "div",
            { class: "meta" },
            h("span", { text: "Trending today" }),
            year(m) ? h("span", { text: year(m) }) : null,
            m.vote_average ? h("span", { class: "rate" }, icon("star"), rating(m)) : null,
            names(m).length ? h("span", { text: names(m).join(", ") }) : null
          ),
          h("h1", { text: m.title }),
          h("p", { text: m.overview }),
          h(
            "div",
            { class: "actions" },
            h(
              "a",
              { class: "btn primary", href: watchUrl(m.id), onclick: () => addRecent(m) },
              icon("play"),
              "Watch"
            ),
            h("button", { type: "button", class: "btn", onclick: () => openMovie(m) }, icon("info"), "Details"),
            h(
              "button",
              { type: "button", class: "btn", "data-save": m.id, "aria-pressed": "false", onclick: () => toggleSaved(m) },
              icon("plus"),
              "My list"
            )
          )
        )
      )
    );

    const dots = items.map((m, i) =>
      h("button", {
        type: "button",
        class: "dot",
        "aria-label": `Show ${m.title}`,
        "aria-current": String(i === 0),
        onclick: () => {
          show(i);
          start();
        },
      })
    );

    function show(i) {
      index = (i + items.length) % items.length;
      slides.forEach((s, n) => {
        s.classList.toggle("on", n === index);
        s.setAttribute("aria-hidden", String(n !== index));
      });
      dots.forEach((d, n) => d.setAttribute("aria-current", String(n === index)));
    }
    function stop() {
      clearInterval(timer);
    }
    function start() {
      stop();
      if (!motionOk() || items.length < 2) return;
      timer = setInterval(() => {
        if (!root.isConnected) return stop();
        if (!document.hidden) show(index + 1);
      }, 8000);
    }

    const root = h("div", { class: "hero", "aria-roledescription": "carousel", "aria-label": "Trending movies" }, slides, h("div", { class: "dots" }, dots));
    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", start);
    start();
    return root;
  }

  function Chips() {
    const make = (label, id) =>
      h("button", {
        type: "button",
        class: "chip",
        "aria-pressed": String(state.genre === id),
        text: label,
        onclick: () => {
          state.genre = id;
          state.sort = "popularity.desc";
          setView("browse");
        },
      });
    return h("div", { class: "chips", role: "group", "aria-label": "Genres" }, make("All", null), state.genres.map((g) => make(g.name, g.id)));
  }

  function StateBox(title, text, action) {
    return h("div", { class: "state" }, h("h2", { text: title }), h("p", { text }), action || null);
  }
  const retryBtn = (fn) => h("button", { type: "button", class: "btn primary", onclick: fn, text: "Try again" });

  // ---------- views ----------
  function setView(v) {
    state.view = v;
    $$(".tab").forEach((t) => t.setAttribute("aria-current", t.dataset.view === v ? "page" : "false"));
    if (v !== "search") {
      state.query = "";
      $("#search").value = "";
      $("#search-clear").hidden = true;
    }
    window.scrollTo(0, 0);
    render();
  }

  function render() {
    if (state.view === "list") return renderList();
    if (state.view === "search") return renderSearch();
    return state.genre ? renderGenre() : renderBrowse();
  }

  async function loadGenres() {
    if (state.genres.length) return;
    try {
      state.genres = (await api("/genre/movie/list")).genres || [];
    } catch {
      /* chips just won't show */
    }
  }

  async function renderBrowse() {
    const id = ++renderId;
    view.replaceChildren(
      h("div", { class: "hero skeleton" }),
      h("section", { class: "section" }, h("div", { class: "row" }, SkeletonCards(9)))
    );
    try {
      const [trending, popular, top, playing, upcoming] = await Promise.all([
        api("/trending/movie/day"),
        api("/movie/popular"),
        api("/movie/top_rated"),
        api("/movie/now_playing", { region: REGION }),
        api("/movie/upcoming", { region: REGION }),
        loadGenres(),
      ]);
      if (id !== renderId) return;

      const out = [];
      const heroItems = clean(trending.results).filter((m) => m.backdrop_path && m.overview).slice(0, 6);
      if (heroItems.length) out.push(Hero(heroItems));
      out.push(Chips());

      if (recent.length) out.push(Row("Pick up again", recent, clearRecentBtn()));
      out.push(Row("Trending today", clean(trending.results)));

      // a row of movies like the last one opened
      if (recent[0]) {
        api(`/movie/${recent[0].id}/recommendations`)
          .then((r) => {
            const list = clean(r.results);
            if (id === renderId && list.length >= 4) {
              const row = Row(`Because you opened ${recent[0].title}`, list);
              const after = view.querySelectorAll("section.section")[1];
              after?.after(row);
              syncSaved();
            }
          })
          .catch(() => {});
      }

      out.push(Row("Popular", clean(popular.results)));
      out.push(Row("Top rated", clean(top.results)));
      out.push(Row("In cinemas", clean(playing.results)));
      out.push(Row("Coming soon", clean(upcoming.results)));
      view.replaceChildren(...out);
      syncSaved();
    } catch {
      if (id !== renderId) return;
      view.replaceChildren(StateBox("Couldn't load movies", "Check your connection and try again.", retryBtn(renderBrowse)));
    }
  }

  const clearRecentBtn = () =>
    h("button", {
      type: "button",
      class: "chip",
      text: "Clear",
      onclick: () => {
        recent = [];
        store.set("smovies_recent", recent);
        render();
      },
    });

  const SORTS = [
    ["popularity.desc", "Most popular"],
    ["vote_average.desc", "Top rated"],
    ["primary_release_date.desc", "Newest"],
  ];

  async function renderGenre() {
    const id = ++renderId;
    const genre = state.genres.find((g) => g.id === state.genre);
    let page = 1;
    const grid = h("div", { class: "grid" }, SkeletonCards(18));
    const more = h("div", { class: "more" });
    const note = h("span", { class: "note" });

    const sort = h(
      "select",
      { id: "sort", "aria-label": "Sort by", onchange: (e) => { state.sort = e.target.value; renderGenre(); } },
      SORTS.map(([v, l]) => h("option", { value: v, text: l, selected: v === state.sort }))
    );

    view.replaceChildren(
      Chips(),
      h("div", { class: "bar-tools" }, h("h2", { text: genre?.name || "Movies" }), note, h("label", { class: "sort" }, "Sort", sort)),
      grid,
      more
    );

    async function load() {
      const params = { with_genres: state.genre, sort_by: state.sort, page };
      if (state.sort === "vote_average.desc") params["vote_count.gte"] = 500;
      if (state.sort === "primary_release_date.desc") {
        params["primary_release_date.lte"] = new Date().toISOString().slice(0, 10);
        params["vote_count.gte"] = 30;
      }
      try {
        const data = await api("/discover/movie", params);
        if (id !== renderId) return;
        if (page === 1) grid.replaceChildren();
        const list = clean(data.results);
        grid.append(...list.map(Card));
        note.textContent = `${data.total_results.toLocaleString()} movies`;
        syncSaved();
        more.replaceChildren(
          page < Math.min(data.total_pages, 500)
            ? h("button", { type: "button", class: "btn", text: "Show more", onclick: () => { page++; load(); } })
            : null
        );
        if (!grid.children.length) grid.replaceWith(StateBox("Nothing here", "No movies matched this genre."));
      } catch {
        if (id !== renderId) return;
        if (page === 1) grid.replaceChildren();
        more.replaceChildren(retryBtn(load));
      }
    }
    load();
  }

  async function renderSearch() {
    const id = ++renderId;
    const q = state.query;
    let page = 1;
    const grid = h("div", { class: "grid" }, SkeletonCards(12));
    const more = h("div", { class: "more" });
    const note = h("span", { class: "note" });
    view.replaceChildren(h("div", { class: "bar-tools" }, h("h2", { text: `Results for “${q}”` }), note), grid, more);

    async function load() {
      try {
        const data = await api("/search/movie", { query: q, page });
        if (id !== renderId) return;
        if (page === 1) grid.replaceChildren();
        const list = clean(data.results);
        grid.append(...list.map(Card));
        syncSaved();
        note.textContent = `${data.total_results.toLocaleString()} found`;
        more.replaceChildren(
          page < Math.min(data.total_pages, 500)
            ? h("button", { type: "button", class: "btn", text: "Show more", onclick: () => { page++; load(); } })
            : null
        );
        if (!grid.children.length)
          view.replaceChildren(
            h("div", { class: "bar-tools" }, h("h2", { text: `Results for “${q}”` })),
            StateBox("No movies found", "Check the spelling, or try fewer words.")
          );
      } catch {
        if (id !== renderId) return;
        if (page === 1) grid.replaceChildren();
        more.replaceChildren(retryBtn(load));
      }
    }
    load();
  }

  function renderList() {
    const id = ++renderId;
    const out = [];
    if (recent.length) out.push(Row("Recently opened", recent, clearRecentBtn()));
    if (saved.length) {
      out.push(
        h(
          "section",
          { class: "section" },
          h("div", { class: "section-head" }, h("h2", { text: "Saved" }), h("span", { class: "note", text: `${saved.length} movie${saved.length === 1 ? "" : "s"}` })),
          h("div", { class: "grid" }, saved.map(Card))
        )
      );
    } else {
      out.push(
        StateBox(
          "Your list is empty",
          "Press + on any poster to keep it here. It stays on this device.",
          h("button", { type: "button", class: "btn primary", text: "Browse movies", onclick: () => setView("browse") })
        )
      );
    }
    if (id === renderId) {
      view.replaceChildren(...out);
      syncSaved();
    }
  }

  // ---------- details sheet ----------
  const modal = $("#modal");
  const sheet = $("#sheet");
  let opener = null;
  let openId = 0;

  function closeMovie() {
    if (modal.hidden) return;
    modal.hidden = true;
    sheet.replaceChildren();
    document.body.style.overflow = "";
    openId++;
    opener?.focus?.({ preventScroll: true });
    opener = null;
  }
  $$("[data-close]", modal).forEach((el) => el.addEventListener("click", closeMovie));

  function openMovie(m) {
    if (modal.hidden) opener = document.activeElement;
    const my = ++openId;
    modal.hidden = false;
    document.body.style.overflow = "hidden";
    sheet.scrollTop = 0;
    paintSheet(m, null);
    api(`/movie/${m.id}`, { append_to_response: "credits,videos,recommendations,release_dates,watch/providers" })
      .then((d) => {
        if (my === openId) paintSheet(d, d);
      })
      .catch(() => {
        if (my === openId)
          sheet.append(h("div", { class: "block", style: "padding:0 2rem 2rem" }, StateBox("Couldn't load the details", "You can still watch it.", retryBtn(() => openMovie(m)))));
      });
    sheet.querySelector(".sheet-close")?.focus({ preventScroll: true });
  }

  function trailerKey(d) {
    const vids = (d.videos?.results || []).filter((v) => v.site === "YouTube");
    const pick = (type) => vids.find((v) => v.type === type && v.official) || vids.find((v) => v.type === type);
    return (pick("Trailer") || pick("Teaser"))?.key || null;
  }
  function certification(d) {
    const all = d.release_dates?.results || [];
    const row = all.find((r) => r.iso_3166_1 === REGION) || all.find((r) => r.iso_3166_1 === "US");
    return row?.release_dates.find((x) => x.certification)?.certification || "";
  }
  const runtime = (min) => (min ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m` : "");

  function paintSheet(m, d) {
    const key = d ? trailerKey(d) : null;
    const stage = h("div", { class: "stage" });
    const showStill = () => {
      stage.className = "stage";
      stage.replaceChildren(
        m.backdrop_path ? h("img", { src: poster(m.backdrop_path, "w1280"), alt: "" }) : null,
        h("div", { class: "dim" })
      );
    };
    showStill();
    const hasStage = !!m.backdrop_path;

    const close = h("button", { type: "button", class: "round sheet-close", "aria-label": "Close", onclick: closeMovie }, icon("x"));

    const trailerBtn = key
      ? h(
          "button",
          {
            type: "button",
            class: "btn",
            onclick: () => {
              if (stage.classList.contains("trailer")) return showStill();
              stage.className = "stage trailer";
              stage.replaceChildren(
                h("iframe", {
                  src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0`,
                  title: `${m.title} trailer`,
                  allow: "autoplay; fullscreen; encrypted-media; picture-in-picture",
                  allowfullscreen: true,
                })
              );
              stage.scrollIntoView({ block: "nearest", behavior: motionOk() ? "smooth" : "auto" });
            },
          },
          icon("video"),
          "Trailer"
        )
      : null;

    const meta = h(
      "div",
      { class: "meta" },
      year(m) ? h("span", { text: year(m) }) : null,
      d && certification(d) ? h("span", { class: "tag", text: certification(d) }) : null,
      d && d.runtime ? h("span", { text: runtime(d.runtime) }) : null,
      m.vote_average ? h("span", { class: "rate" }, icon("star"), `${rating(m)} / 10`) : null
    );

    const tags = d?.genres?.length
      ? h(
          "div",
          { class: "tags" },
          d.genres.map((g) =>
            h("button", {
              type: "button",
              class: "tag",
              text: g.name,
              onclick: () => {
                closeMovie();
                state.genre = g.id;
                state.sort = "popularity.desc";
                setView("browse");
              },
            })
          )
        )
      : null;

    const body = h(
      "div",
      { class: "sheet-body" + (hasStage ? " with-stage" : "") },
      h("div", { class: "sheet-poster" }, m.poster_path ? h("img", { src: poster(m.poster_path, "w500"), alt: "" }) : null),
      h(
        "div",
        {},
        h("h2", { id: "sheet-title", text: m.title }),
        d?.tagline ? h("p", { class: "tagline", text: d.tagline }) : null,
        meta,
        tags,
        h("p", { class: "overview", text: m.overview || (d ? "No description yet." : "Loading…") }),
        h(
          "div",
          { class: "actions" },
          h("a", { class: "btn primary", href: watchUrl(m.id), onclick: () => addRecent(m) }, icon("play"), "Watch"),
          trailerBtn,
          h("button", { type: "button", class: "btn", "data-save": m.id, "aria-pressed": "false", onclick: () => toggleSaved(m) }, icon("plus"), "My list")
        )
      )
    );

    if (d) {
      const providers = d["watch/providers"]?.results?.[REGION];
      const groups = [
        ["flatrate", "Stream"],
        ["rent", "Rent"],
        ["buy", "Buy"],
      ].filter(([k]) => providers?.[k]?.length);
      body.append(
        h(
          "div",
          { class: "block" },
          h("h3", { text: `Where to watch in ${REGION}` }),
          groups.length
            ? h(
                "div",
                { class: "where" },
                groups.map(([k, label]) =>
                  h(
                    "div",
                    { class: "where-row" },
                    h("span", { text: label }),
                    providers[k].slice(0, 8).map((p) =>
                      h("span", { class: "logo", title: p.provider_name }, h("img", { src: poster(p.logo_path, "w92"), alt: p.provider_name, loading: "lazy" }))
                    )
                  )
                )
              )
            : h("p", { class: "where-note", text: "No listings for your region yet." }),
          h(
            "p",
            { class: "where-note" },
            "Listings by JustWatch via TMDB. ",
            providers?.link ? h("a", { href: providers.link, target: "_blank", rel: "noopener noreferrer", text: "All options" }) : null
          )
        )
      );

      const cast = (d.credits?.cast || []).slice(0, 14);
      if (cast.length)
        body.append(
          h(
            "div",
            { class: "block" },
            h("h3", { text: "Cast" }),
            h(
              "div",
              { class: "cast" },
              cast.map((p) =>
                h(
                  "div",
                  { class: "person" },
                  h("div", { class: "face" }, p.profile_path ? h("img", { src: poster(p.profile_path, "w185"), alt: "", loading: "lazy" }) : null),
                  h("b", { text: p.name }),
                  h("span", { text: p.character || "" })
                )
              )
            )
          )
        );

      const like = clean(d.recommendations?.results).slice(0, 14);
      if (like.length) {
        const row = h("div", { class: "row" }, like.map((x) => {
          const c = Card(x);
          $(".open", c).onclick = () => {
            sheet.scrollTop = 0;
            openMovie(x);
          };
          return c;
        }));
        body.append(h("div", { class: "block" }, h("h3", { text: "More like this" }), row));
      }
    }

    sheet.replaceChildren(close, hasStage ? stage : null, body);
    syncSaved();
  }

  // keep Tab inside the open sheet
  modal.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const items = $$("a[href], button:not([disabled]), iframe, select", sheet).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
  });

  // ---------- search box ----------
  const input = $("#search");
  const clearBtn = $("#search-clear");
  let debounce;

  function runSearch() {
    const q = input.value.trim();
    clearBtn.hidden = !input.value;
    if (q.length < 2) {
      if (state.view === "search") {
        state.view = "browse";
        $$(".tab").forEach((t) => t.setAttribute("aria-current", t.dataset.view === "browse" ? "page" : "false"));
        state.query = "";
        render();
      }
      return;
    }
    if (state.view === "search" && q === state.query) return;
    state.query = q;
    state.view = "search";
    $$(".tab").forEach((t) => t.setAttribute("aria-current", "false"));
    render();
  }
  input.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(runSearch, 320);
  });
  $("#search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    clearTimeout(debounce);
    runSearch();
    input.blur();
  });
  clearBtn.addEventListener("click", () => {
    input.value = "";
    runSearch();
    input.focus();
  });

  $$(".tab").forEach((t) => t.addEventListener("click", () => {
    state.genre = t.dataset.view === "browse" ? null : state.genre;
    setView(t.dataset.view);
  }));
  $("#brand").addEventListener("click", (e) => {
    e.preventDefault();
    state.genre = null;
    setView("browse");
  });

  window.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (e.key === "/" && !typing && modal.hidden) {
      e.preventDefault();
      input.focus();
    } else if (e.key === "Escape") {
      if (!modal.hidden) closeMovie();
      else if (document.activeElement === input && input.value) {
        input.value = "";
        runSearch();
      } else if (document.activeElement === input) input.blur();
    }
  });

  // ---------- go ----------
  syncSaved();
  loadGenres().finally(render);
})();
