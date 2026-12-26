// Comix ne crée les images qu’à proximité de la page visible.
(() => {
  const { registerSite, helpers } = SorryIDHMoney.sharexExporter;
  const { clean, imageAddress, pageLanguage, sleep } = helpers;
  const chapterPath = /^\/title\/([a-z0-9]+)(?:-[^/]+)?\/(\d+)-chapter-(\d+(?:[.-]\d+)?)(?:-[^/]+)?\/?$/i;

  function readMetadata(doc, url) {
    const [, hid, , number] = chapterPath.exec(url.pathname);
    let manga;
    try {
      const data = JSON.parse(doc.querySelector("#initial-data")?.textContent);
      manga = data.queries[JSON.stringify(["manga", "detail", hid])];
    } catch {
      // Le pied du lecteur donne aussi le titre de la série.
    }
    const title = doc.querySelector(".rpage-chap-ending__title");
    const series = clean(title?.textContent) ?? clean(manga?.title);
    if (!series) throw new Error("Le titre de la série Comix est introuvable.");
    const cover = manga?.poster?.large ?? manga?.poster?.medium;
    return {
      series,
      chapterNumber: number.replace("-", "."),
      language: pageLanguage(doc, "en"),
      credit: clean(doc.querySelector(".rpage-chap-ending__meta strong")?.textContent),
      coverUrl: cover ? new URL(cover, url).href : undefined,
      noReferrer: true,
    };
  }

  registerSite({
    id: "comix",
    name: "Comix",
    isChapter: (url) => chapterPath.test(url.pathname),
    async extract({ document: doc, url, signal, onProgress }) {
      const reader = doc.querySelector(".rpage-main");
      const slots = [...doc.querySelectorAll(".rpage-main .rpage-page[data-page]")];
      const total = doc.querySelectorAll(".rpage-progress__seg").length || slots.length;
      slots.sort((a, b) => Number(a.dataset.page) - Number(b.dataset.page));
      if (!reader || !total || slots.length !== total || slots.some((slot, i) => Number(slot.dataset.page) !== i + 1)) {
        throw new Error("Comix n’affiche pas toutes les pages. Passez en défilement continu et attendez la fin du chargement.");
      }

      const metadata = readMetadata(doc, url);
      const position = { top: reader.scrollTop, left: reader.scrollLeft, behavior: "instant" };
      const pages = new Set();
      try {
        for (const slot of slots) {
          const index = slot.dataset.page;
          const deadline = Date.now() + 10000;
          let requested = false;
          while (true) {
            signal?.throwIfAborted();
            if (!slot.isConnected || doc.location.pathname !== url.pathname) {
              throw new Error("Le chapitre Comix a changé pendant la lecture.");
            }
            const img = slot.querySelector("img.rpage-page__img");
            const src = img && imageAddress(img, url);
            if (src) {
              if (pages.has(src)) throw new Error("Image en double à la page " + index + ".");
              pages.add(src);
              break;
            }
            if (!requested) {
              onProgress?.("Lecture de la page " + index + " sur " + total + "…");
              slot.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
              requested = true;
            }
            if (Date.now() >= deadline) throw new Error("Comix n’a pas chargé la page " + index + ".");
            await sleep(100);
          }
        }
        return { ...metadata, pages: [...pages] };
      } finally {
        if (doc.location.pathname === url.pathname) reader.scrollTo(position);
      }
    },
  });
})();
