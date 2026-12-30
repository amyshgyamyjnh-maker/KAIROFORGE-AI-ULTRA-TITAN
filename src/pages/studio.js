// AI Studio: real image generation with a private saved gallery, history,
// server-proxied download and delete.
import { tr, api, esc, load, empty, loading, date, run, toast, download } from "../lib/core.js";
import { icon } from "../lib/icons.js";

const SIZES = [
  ["1024x1024","1024×1024 ·","مربع"],
  ["1024x1536","1024×1536 ·","طولي"],
  ["1536x1024","1536×1024 ·","عريض"],
  ["1024x1792","1024×1792 ·","طولي كبير"],
  ["1792x1024","1792×1024 ·","عريض كبير"],
];

export function studioPage(view) {
  const urls = [];
  const release = () => { urls.forEach((url) => URL.revokeObjectURL(url)); urls.length = 0; };
  const blobUrl = (id) => {
    const url = URL.createObjectURL(id);
    urls.push(url);
    return url;
  };

  view.innerHTML = `
    <section class="studio-shell">
      <form class="card glass studio-form" id="studio-form">
        <h3>${icon("image")}${tr("Generate an image","توليد صورة")}</h3>
        <textarea name="prompt" rows="3" maxlength="20000" required
          placeholder="${tr("Describe the scene you want…","اوصف المشهد الذي تريده…")}"></textarea>
        <div class="actions">
          <label class="select"><span>${tr("Size","المقاس")}</span>
            <select name="size">${SIZES.map(([value,en,ar]) => `<option value="${value}">${tr(`${en} ${en === "1024×1024 ·" ? "Square" : ""}`.trim(),ar)}</option>`).join("")}</select>
          </label>
          <button class="button primary" type="submit">${icon("spark")}${tr("Generate","توليد")}</button>
        </div>
        <p class="note">${tr("Uses the real image provider. Every result is saved to your private gallery and can be downloaded again.","يستخدم مزوّد الصور الحقيقي. كل نتيجة تُحفظ في معرضك الخاص ويمكن تنزيلها لاحقاً.")}</p>
      </form>

      <article class="card glass" id="studio-latest" hidden></article>

      <article class="card glass">
        <div class="section-head">
          <h3>${icon("folder")}${tr("Gallery & history","المعرض والسجل")}</h3>
          <span class="chip" id="studio-count">0</span>
        </div>
        <div class="studio-grid" id="studio-gallery">${loading()}</div>
      </article>
    </section>`;

  const form = view.querySelector("#studio-form");
  const latest = view.querySelector("#studio-latest");
  const gallery = view.querySelector("#studio-gallery");
  const count = view.querySelector("#studio-count");

  const showLatest = (result) => {
    latest.hidden = false;
    latest.innerHTML = `
      <div class="section-head"><h3>${icon("spark")}${tr("Latest result","أحدث نتيجة")}</h3>
      <button class="button" id="latest-get">${icon("download")}${tr("Download","تنزيل")}</button></div>
      <div class="studio-latest-body">
        <img alt="${esc(result.prompt || tr("Generated image","صورة مولّدة"))}" />
        <div><p>${esc(result.prompt || "")}</p>
        <small class="note">${esc(result.model || "")} · ${esc(result.size || "")}</small></div>
      </div>`;
    const img = latest.querySelector("img");
    if (result.imageUrl?.startsWith("data:image/")) img.src = result.imageUrl;
    else api(`/api/images/${result.id}/download`,{raw:true}).then((blob) => { img.src = URL.createObjectURL(blob); }).catch(() => {
      img.replaceWith(Object.assign(document.createElement("p"),{className:"note",textContent:tr("Preview unavailable — download it to see the image.","المعاينة غير متاحة — نزّلها لمشاهدة الصورة.")}));
    });
    latest.querySelector("#latest-get").onclick = () => run(latest.querySelector("#latest-get"),() => download(`/api/images/${result.id}/download`,`kairoforge-${result.id}.png`));
  };

  const reload = () => load(gallery,() => api("/api/images"),(items) => {
    count.textContent = String(items.length);
    if (!items.length) {
      gallery.innerHTML = empty(tr("No images yet. Your generated images appear here.","لا توجد صور بعد. تظهر هنا كل الصور التي تولّدها."));
      return;
    }
    gallery.innerHTML = items.map((item) => `
      <figure class="shot" data-id="${item.id}">
        <div class="shot-frame"><img alt="${esc(item.prompt)}" loading="lazy" /></div>
        <figcaption>
          <p>${esc(item.prompt)}</p>
          <small class="note">${esc(item.model || "")} · ${esc(item.size || "")} · ${date(item.created_at)}</small>
          <div class="actions">
            <button class="button small" data-get>${icon("download")}${tr("Download","تنزيل")}</button>
            <button class="button small danger" data-del>${icon("trash")}${tr("Delete","حذف")}</button>
          </div>
        </figcaption>
      </figure>`).join("");
    // Loads each saved image through the server (the provider key never reaches the browser).
    items.forEach((item) => {
      const shot = gallery.querySelector(`.shot[data-id="${item.id}"]`);
      const img = shot.querySelector("img");
      api(`/api/images/${item.id}/download`,{raw:true})
        .then((blob) => { img.src = blobUrl(blob); })
        .catch(() => { shot.querySelector(".shot-frame").innerHTML = `<span class="note">${tr("Preview unavailable","المعاينة غير متاحة")}</span>`; });
      shot.querySelector("[data-get]").onclick = (event) => run(event.currentTarget,() => download(`/api/images/${item.id}/download`,`kairoforge-${item.id}.png`));
      shot.querySelector("[data-del]").onclick = (event) => run(event.currentTarget,async () => {
        await api(`/api/images/${item.id}`,{method:"DELETE"});
        release();
        toast(tr("Image deleted","تم حذف الصورة"));
        reload();
      });
    });
  });

  form.onsubmit = (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    run(button,async () => {
      const body = Object.fromEntries(new FormData(form));
      const result = await api("/api/image",{method:"POST",body});
      showLatest({...result,prompt:body.prompt,size:body.size});
      release();
      reload();
      toast(tr("Image generated and saved","تم توليد الصورة وحفظها"));
    });
  };

  reload();
}
