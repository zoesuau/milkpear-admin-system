// 所有選單共用一個列表。保留原生 select、表單欄位與事件處理。
(() => {
  const desktop = matchMedia("(min-width: 821px) and (hover: hover) and (pointer: fine)");
  if (!getComputedStyle(document.documentElement).getPropertyValue("--farm-select-ready").trim()) return;
  const controls = new Map();
  let nextId = 0;

  const list = document.createElement("div");
  list.id = "farmDateList";
  list.className = "farm-date-list farm-select-list";
  list.hidden = true;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "出貨日期");
  document.body.append(list);
  let current = null;
  let rows = [];
  let active = -1;
  let prefix = "", lastKeyTime = 0;

  function close() {
    if (!current) return;
    current.button.setAttribute("aria-expanded", "false");
    current.button.removeAttribute("aria-activedescendant");
    current = null;
    prefix = "";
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
    const sender = current.select.matches("#shippingManifestPrioritySender,#shippingManifestSenderFilter");
    const minWidth = sender ? 340 : current.date ? 274 : 242;
    const width = Math.min(Math.max(minWidth, rect.width), document.documentElement.clientWidth - 20);
    list.style.width = width + "px";
    list.style.left = Math.max(10, Math.min(rect.left, document.documentElement.clientWidth - width - 10)) + "px";
    const flip = below < Math.min(list.scrollHeight + 2, 490) && above > below;
    list.style.maxHeight = Math.max(60, Math.min(flip ? above : below, 490)) + "px";
    list.style.top = (flip ? rect.top - list.offsetHeight - 6 : rect.bottom + 6) + "px";
  }

  function highlight(index, keyboard, reveal = true) {
    if (!rows[index] || rows[index].hasAttribute("aria-disabled")) return;
    rows[active]?.classList.remove("is-active");
    active = index;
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

  function makeRow(option, index, date) {
    const row = document.createElement("div");
    row.id = "farmDateItem" + index;
    row.dataset.value = option.value;
    row.dataset.index = option.index;
    if (option.matches(":disabled")) row.setAttribute("aria-disabled", "true");
    row.setAttribute("role", "option");
    row.setAttribute("aria-label", option.label);
    row.setAttribute("aria-selected", String(option.selected));
    // 僅排版張數，保留完整文字給輔助技術。日後更換格式也能顯示原文。
    const parts = date && option.text.match(/^(.+)（(\d+)）( 已過)?$/);
    row.textContent = parts ? parts[1] : option.label;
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
    const { select, button, date } = field;
    sync(field);
    if (!desktop.matches || select.matches(":disabled") || button.hidden) return;
    // 原生 dialog 會讓外部元素無法點擊。清單跟著目前對話框移動。
    const host = select.closest("dialog[open]") || document.body;
    if (list.parentElement !== host) host.append(list);
    list.classList.toggle("plain", !date);
    list.setAttribute("aria-label", field.name);
    for (const entry of select.children) {
      if (entry.tagName === "HR") {
        const line = document.createElement("div");
        line.setAttribute("role", "separator");
        list.append(line);
      } else if (entry.tagName === "OPTION" && !entry.hidden) {
        const row = makeRow(entry, rows.length, date);
        rows.push(row);
        list.append(row);
      }
    }
    const first = rows.findIndex(r => !r.hasAttribute("aria-disabled"));
    if (first < 0) { rows = []; list.replaceChildren(); return; }
    current = field;
    button.focus({ preventScroll: true });
    button.setAttribute("aria-expanded", "true");
    list.hidden = false;
    list.scrollTop = 0;
    position();
    const selected = rows.findIndex(r => r.getAttribute("aria-selected")==="true" && !r.hasAttribute("aria-disabled"));
    if (current) highlight(selected < 0 ? first : selected, keyboard);
  }

  function choose(row) {
    if (!current || !row || !rows.includes(row) || row.hasAttribute("aria-disabled")) return;
    const { select } = current;
    const option = select.options[Number(row.dataset.index)];
    close();
    if (!select.isConnected || select.matches(":disabled") || !option || option.selected ||
        option.matches(":disabled") || option.hidden || option.value !== row.dataset.value) return;
    // 款式編輯器在 input 就會重建欄位，其餘表單也有只監聽 change 的情況。
    const dialog = select.closest("dialog[open]");
    const slot = dialog ? [...dialog.querySelectorAll("select")].indexOf(select) : -1;
    select.selectedIndex = option.index;
    select.dispatchEvent(new Event("input", { bubbles:true }));
    if (select.isConnected) select.dispatchEvent(new Event("change", { bubbles:true }));
    syncAll();
    if (dialog?.open && !select.isConnected && [document.body, dialog].includes(document.activeElement)) {
      controls.get(dialog.querySelectorAll("select")[slot])?.button.focus({preventScroll:true});
    }
  }

  function onKey(event, field) {
    const key = event.key;
    if (key === "Tab") return close();
    if (key === "Escape") {
      if (current) { event.preventDefault(); event.stopPropagation(); close(); }
      return;
    }
    if (event.isComposing || event.ctrlKey || event.metaKey) return;
    if (!field.date && !event.altKey && key.length === 1 && key !== " ") {
      event.preventDefault();
      if (!current) open(field, true);
      if (!current) return;
      prefix = (event.timeStamp - lastKeyTime < 850 ? prefix : "") + key.toLowerCase();
      lastKeyTime = event.timeStamp;
      highlight(rows.findIndex(r => r.textContent.toLowerCase().startsWith(prefix) && !r.hasAttribute("aria-disabled")), true);
      return;
    }
    if (!["ArrowDown","ArrowUp","Home","End","Enter"," "].includes(key)) return;
    event.preventDefault();
    if (key === "Enter" || key === " ") {
      if (!event.repeat) current ? choose(rows[active]) : open(field, true);
      return;
    }
    const wasOpen = !!current;
    if (!current) open(field, true);
    if (!current) return;
    const step = key === "Home" || key === "ArrowDown" ? 1 : -1;
    if (!wasOpen && key.startsWith("Arrow")) return;
    let index = key === "Home" ? 0 : key === "End" ? rows.length - 1 : active + step;
    while (rows[index]?.hasAttribute("aria-disabled")) index += step;
    highlight(index, true);
  }

  function fieldName(select) {
    const label = select.labels?.[0] || select.previousElementSibling?.closest("label");
    const caption = label && [...label.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
    if (caption) return caption.textContent.trim();
    if (select.matches(".group-product-code,.modal-spec-select,.admin-content-product-code")) return "商品規格";
    return select.getAttribute("aria-label") || "選擇項目";
  }

  function attach(select) {
    const date = !!select.closest(".farm-date-field");
    const label = date && select.parentElement.querySelector("label");
    const name = date ? "出貨日期" : fieldName(select);
    // 其他欄位可能位於 label 裡。不新增表單按鈕，避免影響送出與按鈕事件。
    const button = document.createElement(date ? "button" : "span");
    if (date) button.type = "button";
    button.id = select.id ? select.id + "Trigger" : "farmSelectTrigger" + (++nextId);
    button.className = date ? "farm-date-trigger" : "farm-select-trigger";
    if (!date) button.setAttribute("aria-label", name);
    button.setAttribute("role", "combobox");
    button.setAttribute("aria-controls", list.id);
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-haspopup", "listbox");
    if (date) button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7.5 3v4m9-4v4M3 10h18M8 14h1m3 0h1m3 0h.5M8 17.5h1m3 0h1"/></svg>';
    const value = document.createElement("span");
    button.append(value);
    select.after(button);
    let mobile;
    if (select.matches(".group-product-code")) {
      // 同一格上層是真正可觸控的原生 select，下層的名稱可自然換行。
      mobile = document.createElement("span");
      mobile.className = "farm-group-value";
      mobile.setAttribute("aria-hidden", "true");
      button.after(mobile);
    }
    const control = { select, button, date, label, name, value, mobile };
    controls.set(select, control);
    button.addEventListener("click", event => {
      event.preventDefault();
      if (current === control) close(); else open(control, false);
    });
    button.addEventListener("keydown", event => onKey(event, control));
    button.addEventListener("blur", () => { if (current === control) close(); });
    return control;
  }

  function sync(control) {
    const { select, button, date, label, value, mobile } = control;
    const enabled = desktop.matches;
    const disabled = select.matches(":disabled");
    const text = select.selectedOptions[0]?.label || (date ? "選擇出貨日期" : "請選擇");
    if (current === control && (disabled || text !== value.textContent || !enabled)) close();
    if (date) {
      if (select.hidden !== enabled) select.hidden = enabled;
      const target = enabled ? button.id : select.id;
      if (label.htmlFor !== target) label.htmlFor = target;
      if (button.disabled !== disabled) button.disabled = disabled;
    } else {
      select.classList.toggle("farm-native-replaced", enabled);
      if (button.getAttribute("aria-disabled") !== String(disabled)) {
        button.setAttribute("aria-disabled", String(disabled));
        button.tabIndex = disabled ? -1 : 0;
      }
      if (button.hasAttribute("aria-invalid") && select.validity.valid) button.removeAttribute("aria-invalid");
    }
    const hide = !enabled || (!date && select.hidden);
    if (button.hidden !== hide) button.hidden = hide;
    if (value.textContent !== text) value.textContent = text;
    if (mobile && mobile.textContent !== text) mobile.textContent = text;
  }

  // 編輯、變更群組和同步資料時，頁面會整段替換表單或直接重設 value。
  function syncAll(scan = true) {
    for (const [select, control] of controls) {
      if (!select.isConnected || select.nextElementSibling !== control.button) {
        if (current === control) close();
        control.button.remove();
        control.mobile?.remove();
        controls.delete(select);
      } else {
        sync(control);
      }
    }
    if (!scan) return;
    for (const select of document.querySelectorAll("select:not([multiple])")) {
      if (select.size <= 1 && !controls.has(select)) sync(attach(select));
    }
  }
  syncAll();
  new MutationObserver(records => {
    let update = false, scan = false;
    for (const change of records) {
      if (list.contains(change.target) || change.target.closest?.(".farm-select-trigger,.farm-date-trigger,.farm-group-value")) continue;
      if (current && current.select.contains(change.target)) close();
      if (!scan && change.type === "childList" && change.addedNodes.length &&
          !change.target.matches?.("select,option")) {
        scan = [...change.addedNodes].some(n => n.nodeType === 1 && (n.matches("select") || n.querySelector("select")));
      }
      update = true;
    }
    if (update) syncAll(scan);
  }).observe(document.body, {subtree:true, childList:true, attributes:true,
    attributeFilter:["disabled","hidden","selected","label","open"]});
  document.addEventListener("farm-date-sync", event => {
    const control = controls.get(event.target);
    if (control) sync(control);
  }, true);
  document.addEventListener("change", event => {
    if (event.target.matches("select")) syncAll(false);
  });
  document.addEventListener("reset", () => queueMicrotask(syncAll));
  document.addEventListener("invalid", event => {
    const field = controls.get(event.target);
    if (!field || field.button.hidden) return;
    event.preventDefault();
    field.button.setAttribute("aria-invalid", "true");
    field.button.focus();
  }, true);
  document.addEventListener("click", event => {
    if (!desktop.matches || event.defaultPrevented || event.target.closest("[role=combobox]")) return;
    const field = controls.get(event.target.closest("label")?.control);
    if (field && !field.date && !field.button.hidden) {
      event.preventDefault();
      field.button.focus();
    }
  });
  desktop.addEventListener("change", () => {
    const active = document.activeElement;
    const control = controls.get(active) || [...controls.values()].find(item => item.button === active);
    close();
    syncAll();
    if (control) (desktop.matches ? control.button : control.select).focus({preventScroll:true});
  });
  document.addEventListener("close", event => {
    if (current && event.target.contains(current.button)) close();
  }, true);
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
