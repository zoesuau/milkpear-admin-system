// One form, shared between the catalog, Settings and the editor's read-only preview.
window.CatalogFreight = (() => {
  const byId = id => document.getElementById(id);
  const panel = byId('shipping-settings-pane');
  const form = byId('shipping-settings-form');
  const viewer = byId('product-rate-view');
  const choice = byId('shipping-profile');
  const reload = byId('shipping-reload');
  const extra = byId('rate-special');
  const workspace = form.querySelector('.rate-workspace');
  const settingsBack = byId('shipping-return-settings');
  const changes = () => form.hasAttribute('data-unsaved');
  const keyFor = name => variantProfile(name) || 'group:' + name;
  const seasonal = value => value === 'mikan' || value === 'pear';
  const active = () => !['failed','loading','saving'].includes(form.dataset.phase);
  let preview = null;
  // The settings tab owns this selection. A preview only borrows the form.
  let selected = 'mikan';

  function profiles() {
    const target = preview ? keyFor(preview.group) : selected;
    const options = [new Option('日本蜜柑','mikan'),new Option('牛奶梨','pear'),new Option('蔗香梨','legacyPear')];
    for (const name of getAdminProductGroupNames(preview?.group)) {
      if (!variantProfile(name)) options.push(new Option(name, keyFor(name)));
    }
    choice.replaceChildren(...options);
    choice.value = options.some(o=>o.value===target) ? target : 'mikan';
  }
  function select(value) {
    choice.value = value;
    if (!choice.value) choice.value = 'mikan';
    choice.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function refreshChoice() {
    const current = choice.value;
    if (!preview) selected = current;
    const normal = seasonal(current);
    const names = getAdminProductGroupNames(preview?.group).filter(name=>keyFor(name)===current);
    byId('shipping-groups').textContent = names.join('、');
    workspace.hidden = !normal;
    form.toggleAttribute('data-special',!normal);
    extra.hidden = normal;
    extra.replaceChildren();
    if (!normal) renderSpecial(names[0]);
    const notice = byId('rate-context');
    notice.hidden = !preview;
    if (preview) {
      const text = preview.rule === 'with_main' ? '需搭配主商品，不另計運費或寄件數。'
        : preview.rule === 'independent' ? '獨立寄送尚未開放。'
        : '下方依群組方案試算，不套用個別款式的運費選項。';
      notice.textContent = '款式規則 · ' + preview.label + '　' + text;
    }
  }
  choice.addEventListener('input', refreshChoice);
  form.addEventListener('shipping-rates-loaded', refreshChoice);
  function phase(value) {
    const waiting = value === 'loading' || value === 'saving';
    choice.disabled = waiting || !!preview || value === 'failed';
    reload.disabled = waiting;
    if (preview && active()) {
      // Unlike a read, a save does not render a profile. A different product
      // may have been opened while the request was pending.
      if (value === 'saved' || value === 'error') {
        profiles();
        select(choice.value);
      }
      lockRates();
    }
    if (value==='failed') byId('shipping-save').disabled=true;
  }
  function enter(fromSettings) {
    settingsBack.hidden = !fromSettings;
    if (shippingSettingsRequestPending) return;
    if (changes()) {
      profiles();
      select(choice.value);
    } else {
      void loadAdminShippingSettings();
    }
  }
  reload.onclick = async () => {
    if (shippingSettingsRequestPending) return;
    if (changes() && !await confirmProductSetting('重新讀取會清除尚未儲存的費率修改。要繼續嗎？','重新讀取運費規則')) return;
    await loadAdminShippingSettings();
  };
  function groupSaved(name) {
    if (panel.hidden || preview || !active()) return;
    selected = keyFor(name);
    profiles();
    select(choice.value);
    if (!seasonal(selected)) byId('rate-group-status').textContent='群組設定已儲存。';
  }
  // A custom group retains its own revision, settings dialog and save operation.
  // Legacy pear amounts come from the original address tariff, including each full case.
  function renderSpecial(name) {
    const legacy = choice.value === 'legacyPear';
    const config = legacy ? null : getProductGroupConfig(name);
    const policy = config?.shipping;
    const attached = preview?.rule==='with_main' || preview?.rule==='independent';
    const quantity = legacy ? 3 : policy?.boxes;
    const money = n => Number.isSafeInteger(n) ? '$' + n.toLocaleString('zh-TW') : '未設定';
    const cell = (n,island) => {
      if (legacy) return calculateShippingFeeByAddress(n, island ? '澎湖' : '');
      if (island) return n===quantity ? policy.offshore?.full : policy.offshore?.fees[n-1];
      return n===quantity ? 0 : policy.fees[n-1];
    };
    let html = '';
    if (quantity) {
      const fees = Array.from({length:quantity},(_,index)=>{
        const n=index+1;
        const title = n===quantity ? (legacy?'每滿一箱':'每滿一組') : n+(legacy?' 單位':' 盒');
        return `<tr><th scope="row">${title}</th><td>${money(cell(n,false))}</td><td>${money(cell(n,true))}</td></tr>`;
      }).join('');
      html = `<table class="rate-grid" aria-label="各區運費（元）"><thead><tr><th scope="col">計費級距</th><th scope="col">本島（元）</th><th scope="col">離島（元）</th></tr></thead><tbody>${fees}</tbody></table>`;
    }
    const description = legacy ? '一般禮盒 1 盒或兩粒禮盒 2 盒，折算 1 個運費單位。每 3 單位為一箱。'
      : policy ? '每滿 '+quantity+' 盒為一組，餘數依級距計費。' : '這個群組尚未設定自訂費率。';
    extra.innerHTML = `<div class="rate-other-grid">
      <section class="rate-main"><h3>${legacy?'區域費率':'自訂群組費率'}</h3>
        <p class="rate-special-desc">${escapeHtml(description)}</p>${html}
        ${legacy || preview ? '' : '<button type="button" id="edit-group-rates">編輯群組設定</button>'}
        <p id="rate-group-status" role="status"></p>
        <p class="rate-note">貨到付款每筆另加 $30。</p>
      </section>
      <section class="rate-test"><h3>運費試算</h3>
        ${attached ? '<p>此款式無法單獨試算。</p>' : !legacy && !isGroupShippingReady(policy)
          ? '<p>群組費率尚未設定完整，無法試算。隨主商品寄送的款式不加運費。</p>'
          : `<div class="shipping-rates">
            <label>${legacy?'一般禮盒盒數':'寄送盒數'}<input id="extra-rate-qty" class="form-control" type="number" step="1" min="0" max="999" value="1" required></label>
            ${legacy?'<label>兩粒禮盒盒數<input id="extra-rate-half" class="form-control" type="number" step="2" min="0" max="998" value="0" required></label>':''}
            <label>寄送區域<select id="extra-rate-region" class="form-control"><option value="main">本島</option><option value="island">離島</option></select></label>
          </div>
          <div class="rate-result"><output id="extra-estimate" aria-live="polite"></output><p>未含貨到付款加價</p></div>`}
      </section></div>`;
    const edit = byId('edit-group-rates');
    if (edit) edit.onclick = () => {
      openProductGroupModal(name);
      const target = byId('groupShippingEnabled');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center'});
    };
    const qty = byId('extra-rate-qty'), half = byId('extra-rate-half');
    if (!qty) { extra.oninput=null;return; }
    const total = byId('extra-estimate');
    function estimate() {
      if (!qty.validity.valid || (half && !half.validity.valid)) {
        total.textContent = legacy ? '請輸入有效盒數，兩粒禮盒須為偶數。' : '請輸入 0 至 999 的整數。';
        return;
      }
      const island = byId('extra-rate-region').value==='island';
      try {
        const n=qty.valueAsNumber;
        const value = legacy ? cell(n + half.valueAsNumber * shippingRuleUnits('half_6'),island)
          : n===0 ? 0 : calculateGroupShipping([{qty:n,shippingRule:encodeGroupShippingRule(config)}],island);
        const amount=document.createElement('strong');
        amount.textContent='運費 '+money(value);
        total.replaceChildren(amount);
      } catch (e) {
        total.textContent=groupShippingMessage(e.message);
      }
    }
    extra.oninput=estimate;
    estimate();
  }
  // Use a native top-layer dialog without closing or recreating the variant editor.
  function lockRates() {
    workspace.querySelectorAll('[data-shipping-rate]').forEach(el=>{el.readOnly=true});
  }
  function view(group,name,rule,label) {
    if (viewer.open) return;
    preview = {group,rule,label};
    byId('rate-view-name').textContent=[group,name].filter(Boolean).join(' · ');
    byId('rate-view-body').append(panel);
    panel.hidden=false;
    settingsBack.hidden=true;
    viewer.showModal();
    byId('rate-view-body').scrollTop=0;
    choice.disabled=true;
    if (shippingSettingsRequestPending) return;
    if (changes()) { profiles(); select(choice.value); lockRates(); }
    else void loadAdminShippingSettings();
  }
  function leavePreview() {
    if (!preview) return;
    preview=null;
    panel.hidden=true;
    byId('catalog-rates-home').append(panel);
    if (active()) { profiles(); select(choice.value); }
    choice.disabled=!active();
    byId('rate-context').hidden=true;
  }
  byId('rate-view-return').onclick = ()=>viewer.close();
  viewer.addEventListener('close',()=>{ if (!viewer.open) leavePreview(); });
  function reset() {
    if (viewer.open) viewer.close();
    leavePreview();
    selected='mikan';
    form.removeAttribute('data-unsaved');
    byId('rate-changes').textContent='';
    shippingSavedRates=null;
    displayShippingPhase('loading','正在讀取運費設定…');
    byId('shipping-save').disabled=true;
    for(const tab of document.querySelectorAll('.catalog-nav button[aria-controls]')) {
      const current=tab.getAttribute('aria-controls')==='catalogPanel';
      tab.setAttribute('aria-pressed',String(current));
      byId(tab.getAttribute('aria-controls')).hidden=!current;
    }
  }
  return { enter, profiles, phase, groupSaved, view, reset, canSave:()=>!preview && seasonal(choice.value) && active() && !panel.hidden };
})();
