// TITAN Code Lab: pick a project file, ask for a change, review the real diff,
// apply it only after approval, and check project syntax safely on the server.
import { tr, api, esc, load, empty, toast, run } from "../lib/core.js";
import { icon } from "../lib/icons.js";

const kindLabel = {add:tr("added","مضاف"),del:tr("removed","محذوف"),same:""};

export function codeLab(view) {
  let projects = [], files = [], suggestion = null;

  view.innerHTML = `
    <section class="codelab-shell">
      <article class="card glass">
        <h3>${icon("code")}${tr("Edit a project file with AI","تعديل ملف مشروع بالذكاء الاصطناعي")}</h3>
        <form id="lab-form" class="stack">
          <div class="option-grid">
            <label class="select"><span>${tr("Project","المشروع")}</span><select name="projectId" id="lab-project" required></select></label>
            <label class="select"><span>${tr("File","الملف")}</span><select name="fileId" id="lab-file" required></select></label>
          </div>
          <label><span class="note">${tr("What should change?","ما الذي تريد تغييره؟")}</span>
            <textarea name="instruction" rows="3" maxlength="4000" required
              placeholder="${tr("Example: add input validation and explain the edge cases in comments…","مثال: أضف تحققاً من المدخلات واشرح الحالات الحدّية في التعليقات…")}"></textarea></label>
          <div class="actions">
            <button class="button primary" type="submit">${icon("spark")}${tr("Suggest an edit","اقترح تعديلاً")}</button>
            <span class="note">${tr("Nothing is saved until you approve the diff.","لا يُحفظ أي شيء قبل موافقتك على الفرق.")}</span>
          </div>
        </form>
      </article>

      <article class="card glass" id="lab-result" hidden>
        <div class="section-head">
          <h3>${icon("review")}<span id="lab-file-name"></span></h3>
          <span class="pill" id="lab-meta"></span>
        </div>
        <div class="diff-stats" id="lab-stats"></div>
        <div class="diff-wrap" id="lab-diff"></div>
        <div class="actions">
          <button class="button primary" id="lab-apply">${icon("check")}${tr("Apply edit","تطبيق التعديل")}</button>
          <button class="button" id="lab-cancel">${icon("close")}${tr("Discard","إلغاء")}</button>
        </div>
      </article>

      <article class="card glass">
        <div class="section-head">
          <h3>${icon("shield")}${tr("Project syntax check","فحص صياغة المشروع")}</h3>
          <button class="button" id="lab-check">${icon("play")}${tr("Run check","تشغيل الفحص")}</button>
        </div>
        <p class="note">${tr("Checks JavaScript, JSON, CSS and HTML files without executing project code.","يفحص ملفات JavaScript وJSON وCSS وHTML دون تنفيذ كود المشروع.")}</p>
        <div id="lab-check-result"></div>
      </article>
    </section>`;

  const $ = (selector) => view.querySelector(selector);
  const projectSelect = $("#lab-project"), fileSelect = $("#lab-file");
  const form = $("#lab-form"), result = $("#lab-result");
  const applyButton = $("#lab-apply");

  const showSuggest = (data) => {
    suggestion = data;
    result.hidden = false;
    $("#lab-file-name").textContent = data.name;
    $("#lab-meta").textContent = `${data.provider} · ${data.model}`;
    const {lines = [],added = 0,removed = 0,truncated = false} = data.diff || {};
    $("#lab-stats").innerHTML = `<span class="pill added">+${added}</span><span class="pill removed">−${removed}</span>${truncated ? `<span class="pill">${tr("diff shortened","الفرق مختصر")}</span>` : ""}${data.changed ? "" : `<span class="pill">${tr("no change suggested","لا يوجد تغيير مقترح")}</span>`}`;
    $("#lab-diff").innerHTML = `<div class="diff-list">${lines.map((line) => {
      const kind = line.kind || line.type;
      const text = line.text ?? line.content ?? line.line ?? "";
      return `<pre class="diff-line ${esc(kind)}"><b>${kind === "add" ? "+" : kind === "del" ? "−" : " "}</b><span>${esc(text)}</span></pre>`;
    }).join("")}</div>`;
    applyButton.disabled = !data.changed;
    result.scrollIntoView({behavior:"smooth",block:"start"});
  };

  const loadFiles = async () => {
    suggestion = null;
    result.hidden = true;
    const projectId = projectSelect.value;
    if (!projectId) { fileSelect.innerHTML = `<option value="">${tr("No project","لا يوجد مشروع")}</option>`; return; }
    fileSelect.innerHTML = `<option value="">${tr("Loading…","جارٍ التحميل…")}</option>`;
    try {
      const data = await api(`/api/projects/${projectId}`);
      files = (data.files || []).filter((file) => file.mime === "text/plain");
      fileSelect.innerHTML = files.length
        ? files.map((file) => `<option value="${file.id}">${esc(file.name)}</option>`).join("")
        : `<option value="">${tr("This project has no text files","لا ملفات نصية في هذا المشروع")}</option>`;
    } catch (error) {
      fileSelect.innerHTML = `<option value="">${esc(error.message)}</option>`;
    }
  };

  form.onsubmit = (event) => {
    event.preventDefault();
    const button = form.querySelector("button[type=submit]");
    run(button,async () => {
      const body = Object.fromEntries(new FormData(form));
      const data = await api("/api/code-lab/suggest",{method:"POST",body:{fileId:Number(body.fileId),instruction:body.instruction}});
      showSuggest(data);
    });
  };

  applyButton.onclick = () => run(applyButton,async () => {
    if (!suggestion || !suggestion.changed) return;
    const body = new FormData();
    body.append("name",suggestion.name);
    body.append("content",suggestion.after);
    await api(`/api/files/${suggestion.fileId}`,{method:"PUT",body});
    toast(tr("Edit applied to the project file","تم تطبيق التعديل على ملف المشروع"));
    $("#lab-meta").textContent = `${suggestion.provider} · ${suggestion.model} · ${tr("applied","مُطبَّق")}`;
    applyButton.disabled = true;
  });

  $("#lab-cancel").onclick = () => { suggestion = null; result.hidden = true; };

  $("#lab-check").onclick = (event) => run(event.currentTarget,async () => {
    const projectId = projectSelect.value;
    if (!projectId) return toast(tr("Choose a project first.","اختر مشروعاً أولاً."),"error");
    const data = await api("/api/code-lab/check",{method:"POST",body:{projectId:Number(projectId)}});
    const failed = data.results.filter((item) => !item.ok);
    $("#lab-check-result").innerHTML = `
      <div class="diff-stats">
        <span class="pill">${tr("Checked","مفحوص")}: ${data.checked}</span>
        <span class="pill added">${tr("Passed","ناجح")}: ${data.passed}</span>
        <span class="pill ${data.failed ? "removed" : ""}">${tr("Issues","مشاكل")}: ${data.failed}</span>
      </div>
      ${failed.length ? `<ul class="rows">${failed.map((item) => `<li><div><b>${esc(item.name)}</b><small>${esc(item.error || "")}</small></div></li>`).join("")}</ul>`
        : `<p class="note">${data.checked ? tr("All checked files are valid.","جميع الملفات المفحوصة صحيحة.") : tr("No checkable files in this project.","لا ملفات قابلة للفحص في هذا المشروع.")}</p>`}`;
  });

  projectSelect.onchange = loadFiles;

  load(projectSelect,() => api("/api/projects"),(items) => {
    projects = items;
    projectSelect.innerHTML = items.length
      ? items.map((project) => `<option value="${project.id}">${esc(project.name)}</option>`).join("")
      : `<option value="">${tr("Create a project first","أنشئ مشروعاً أولاً")}</option>`;
    loadFiles();
  });
}
