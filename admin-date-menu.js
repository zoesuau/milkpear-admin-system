// 原生 select 是唯一的篩選值來源。觸控、小螢幕或樣式未載入時沿用它。
(() => {
  const desktop = matchMedia("(min-width: 821px) and (hover: hover) and (pointer: fine)");
  const fields = [...document.querySelectorAll(".farm-date-field")];
  if (!fields.length || !getComputedStyle(fields[0]).getPropertyValue("--farm-date-ready").trim()) return;

  const list = document.createElement("div");
  list.id = "farmDateList";
  list.className = "farm-date-list";
  list.hidden = true;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "出貨日期");
  document.body.append(list);
  let current = null;
  let rows = [];
  let active = -1;

  function close() {
    if (!current) return;
    current.button.setAttribute("aria-expanded", "false");
    current.button.removeAttribute("aria-activedescendant");
    current = null;
    active = -1;
    list.hidden = true;
    list.replaceChildren();
    rows = [];
  }

  function position() {
    if (!current) return;
    const rect = current.button.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 16;
    const above = rect.top - 16;
    if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) return close();
    const width = Math.min(Math.max(274, rect.width), document.documentElement.clientWidth - 20);
    list.style.width = width + "px";
    list.style.left = Math.max(10, Math.min(rect.left, document.documentElement.clientWidth - width - 10)) + "px";
    const flip = below < Math.min(list.scrollHeight + 2, 490) && above > below;
    list.style.maxHeight = Math.max(60, Math.min(flip ? above : below, 490)) + "px";
    list.style.top = (flip ? rect.top - list.offsetHeight - 6 : rect.bottom + 6) + "px";
  }

  function highlight(index, keyboard, reveal = true) {
    rows[active]?.classList.remove("is-active");
    active = Math.max(0, Math.min(rows.length - 1, index));
    const row = rows[active];
    row.classList.add("is-active");
    list.classList.toggle("keyboard", keyboard);
    current.button.setAttribute("aria-activedescendant", row.id);
    if (reveal) {
      const top = row.offsetTop - 6;
      const bottom = top + row.offsetHeight + 12;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
  }

  function makeRow(option, index) {
    const row = document.createElement("div");
    row.id = "farmDateItem" + index;
    row.dataset.value = option.value;
    row.setAttribute("role", "option");
    row.setAttribute("aria-label", option.text);
    row.setAttribute("aria-selected", String(option.selected));
    // 僅排版張數，保留完整文字給輔助技術。日後更換格式也能顯示原文。
    const parts = option.text.match(/^(.+)（(\d+)）( 已過)?$/);
    row.textContent = parts ? parts[1] : option.text;
    if (parts) {
      if (parts[3]) {
        row.classList.add("farm-date-past");
        const past = document.createElement("small");
        past.textContent = "已過";
        row.append(past);
      }
      const count = document.createElement("span");
      count.className = "farm-date-count";
      count.textContent = parts[2] + " 張";
      row.append(count);
    }
    return row;
  }

  function open(field, keyboard) {
    close();
    const { select, button } = field;
    if (!desktop.matches || select.disabled || button.hidden) return;
    for (const entry of select.children) {
      if (entry.tagName === "HR") {
        const line = document.createElement("div");
        line.setAttribute("role", "separator");
        list.append(line);
      } else if (entry.tagName === "OPTION" && !entry.disabled && !entry.hidden) {
        const row = makeRow(entry, rows.length);
        rows.push(row);
        list.append(row);
      }
    }
    if (!rows.length) return;
    current = field;
    button.focus({ preventScroll: true });
    button.setAttribute("aria-expanded", "true");
    list.hidden = false;
    list.scrollTop = 0;
    position();
    if (current) highlight(rows.findIndex(row => row.dataset.value === select.value), keyboard);
  }

  function choose(row) {
    if (!current || !row || !rows.includes(row)) return;
    const { select } = current;
    const value = row.dataset.value;
    close();
    if (select.disabled || select.value === value ||
        !Array.from(select.options).some(o => !o.disabled && !o.hidden && o.value === value)) return;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles:true }));
  }

  function onKey(event, field) {
    const key = event.key;
    if (key === "Tab") return close();
    if (key === "Escape") {
      if (current) { event.preventDefault(); event.stopPropagation(); close(); }
      return;
    }
    if (event.isComposing || event.ctrlKey || event.metaKey) return;
    if (!["ArrowDown","ArrowUp","Home","End","Enter"," "].includes(key)) return;
    event.preventDefault();
    if (key === "Enter" || key === " ") {
      if (!event.repeat) current ? choose(rows[active]) : open(field, true);
      return;
    }
    const wasOpen = !!current;
    if (!current) open(field, true);
    if (!current) return;
    if (key === "Home" || key === "End") highlight(key === "Home" ? 0 : rows.length - 1, true);
    else if (wasOpen) highlight(active + (key === "ArrowDown" ? 1 : -1), true);
  }

  for (const field of fields) {
    const select = field.querySelector("select");
    const label = field.querySelector("label");
    const button = document.createElement("button");
    button.type = "button";
    button.id = select.id + "Trigger";
    button.className = "farm-date-trigger";
    button.setAttribute("role", "combobox");
    button.setAttribute("aria-controls", list.id);
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-haspopup", "listbox");
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18M8 14h1m3 0h1m3 0h.5M8 17.5h1m3 0h1"/></svg><span></span>';
    const value = button.querySelector("span");
    const control = { select, button };
    field.append(button);
    function sync() {
      if (button.hidden) return;
      const text = select.selectedOptions[0]?.text || "選擇出貨日期";
      if (current === control && (select.disabled || text !== value.textContent)) close();
      button.disabled = select.disabled;
      value.textContent = text;
    }
    function switchMode() {
      close();
      const focused = field.contains(document.activeElement);
      button.hidden = !desktop.matches;
      select.hidden = desktop.matches;
      label.htmlFor = desktop.matches ? button.id : select.id;
      sync();
      if (focused) (desktop.matches ? button : select).focus({ preventScroll:true });
    }
    button.addEventListener("click", () => current === control ? close() : open(control, false));
    button.addEventListener("keydown", event => onKey(event, control));
    button.addEventListener("blur", () => { if (current === control) close(); });
    select.addEventListener("farm-date-sync", sync);
    select.addEventListener("change", sync);
    new MutationObserver(records => {
      if (current === control && records.some(r => r.type === "childList")) close();
      sync();
    }).observe(select, { attributes:true, attributeFilter:["disabled"], childList:true });
    desktop.addEventListener("change", switchMode);
    switchMode();
  }
  list.addEventListener("mousedown", event => event.preventDefault());
  list.addEventListener("pointermove", event => {
    const row = event.target.closest('[role="option"]');
    if (row && current) highlight(rows.indexOf(row), false, false);
  });
  list.addEventListener("click", event => choose(event.target.closest('[role="option"]')));
  document.addEventListener("pointerdown", event => {
    if (current && !current.button.contains(event.target) && !list.contains(event.target)) close();
  }, true);
  window.addEventListener("resize", position);
  window.addEventListener("scroll", event => { if (event.target !== list) position(); }, true);
  window.addEventListener("blur", close);
  window.addEventListener("beforeprint", close);
})();
