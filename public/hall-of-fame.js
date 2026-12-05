/* After Hours Arcade: Hall of Fame overlay for afterhoursarcade.totgu.com.
 * The game fires these events on window (see TableScene.ts):
 *   afterhours:gamestart, afterhours:menu,
 *   afterhours:gameover { players, rounds, standings: [{ initials, points, tokens, high, winner }] }
 * After a game it offers to post the result to /api/games. Only switches on at totgu.com. */
(function () {
  if (!/(^|\.)totgu\.com$/.test(location.hostname)) return;

  const css = `
  .ah-ui[hidden]{display:none!important}
  .ah-ui{position:fixed;z-index:5;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#fff3d6}
  .ah-home{top:max(10px,env(safe-area-inset-top));left:max(12px,env(safe-area-inset-left));padding:8px 14px;border-radius:999px;
    background:rgba(17,16,28,.88);border:2px solid #5b3f8c;color:#fff3d6;text-decoration:none;font-weight:700;letter-spacing:.04em}
  .ah-home:hover{border-color:#5ff0dc}
  .ah-panel{top:max(10px,env(safe-area-inset-top));left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;
    flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 24px);padding:10px 14px;border-radius:16px;
    background:rgba(17,16,28,.96);border:3px solid #ffd96a;box-shadow:0 0 0 3px rgba(255,61,166,.35),0 8px 30px rgba(0,0,0,.6)}
  .ah-panel b{color:#ffd96a}
  .ah-panel button{padding:8px 14px;border-radius:12px;border:3px solid #ffd96a;background:#ff3da6;color:#fff;font:800 15px system-ui,sans-serif;cursor:pointer}
  .ah-panel button[disabled]{opacity:.6;cursor:default}
  .ah-panel .ah-x{border:0;background:none;padding:4px 6px;font-size:20px;color:#b7a9d6}
  .ah-panel a{color:#5ff0dc}
  .ah-msg{color:#d9cdf2}`;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  const home = document.createElement("a");
  home.className = "ah-ui ah-home";
  home.href = "../";
  home.textContent = "◀ Home";
  document.body.appendChild(home);

  const panel = document.createElement("div");
  panel.className = "ah-ui ah-panel";
  panel.hidden = true;
  document.body.appendChild(panel);
  for (const ev of ["pointerdown", "pointerup", "touchstart", "mousedown", "keydown"]) panel.addEventListener(ev, (e) => e.stopPropagation());

  let result = null;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const close = () => { panel.hidden = true; };

  function show(html, withPost) {
    panel.innerHTML = `<span>${html}</span>${withPost ? '<button type="button" class="ah-post">Add to Hall of Fame</button>' : ""}
      <button type="button" class="ah-x" aria-label="Close">✕</button>`;
    panel.hidden = false;
    panel.querySelector(".ah-x").onclick = close;
    const post = panel.querySelector(".ah-post");
    if (post) post.onclick = submit;
  }

  async function submit() {
    const btn = panel.querySelector(".ah-post");
    if (!result || !btn) return;
    btn.disabled = true;
    btn.textContent = "Posting…";
    try {
      const r = await fetch("/api/games", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(result),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || "Couldn't post this game");
      result = null;
      show(`Posted! That's the <b>#${data.rank}</b> winning score in the Hall of Fame. <a href="../#hall-of-fame">See the Hall of Fame</a>`, false);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = "Try again";
      let note = panel.querySelector(".ah-err");
      if (!note) { note = document.createElement("span"); note.className = "ah-msg ah-err"; panel.appendChild(note); }
      note.textContent = err.message;
    }
  }

  window.addEventListener("afterhours:gamestart", () => { result = null; close(); home.hidden = true; });
  window.addEventListener("afterhours:menu", () => { close(); home.hidden = false; });
  window.addEventListener("afterhours:gameover", (e) => {
    const d = e.detail || {};
    const standings = Array.isArray(d.standings) ? d.standings : [];
    const winners = standings.filter((s) => s.winner);
    if (!winners.length) return;
    result = { players: d.players, rounds: d.rounds, standings };
    const names = winners.map((w) => `<b>${esc(w.initials)}</b>`).join(" &amp; ");
    const pts = winners[0].points;
    show(`${names} ${winners.length > 1 ? "tie" : "wins"} with ${pts} point${pts === 1 ? "" : "s"}!`, true);
  });
})();
