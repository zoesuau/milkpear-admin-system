function variantProfile(variety) {
  return getProductGroupConfig(variety)?.profile || getSeasonalShippingProfile(variety) || (variety === '蔗香梨' ? 'legacyPear' : '');
}
function variantKey(p) {
  return JSON.stringify([p.variety,String(p.grade).replace(/\s+/g,'').toUpperCase(),normalizeAdminProductCategory(p.category),p.count]);
}
function variantBase(rows) {
  const saved = rows.find(p => p.variantInfo?.basePrice)?.variantInfo;
  const first = rows.find(p => !p.productSeries || p.productSeries === '禮盒版') || rows[0];
  return {basePrice:saved?.basePrice ?? first?.price ?? null,cover:saved?.cover ?? first?.imageUrl ?? ''};
}
function renderVariantCards(rows) {
  const families = new Map();
  for (const row of rows) {
    const key = variantKey(row);
    if (!families.has(key)) families.set(key,[]);
    families.get(key).push(row);
  }
  return [...families.values()].map(renderVariantCard).join('');
}
function renderVariantCard(rows) {
  const p = rows[0], base = variantBase(rows);
  const labels = rows.map(v => (v.productSeries || '禮盒版')+'・'+v.status).join(' ／ ');
  return `<article class="product-admin-card" data-product-id="${escapeHtml(p.id)}" data-variants="${escapeHtml(JSON.stringify(rows.map(v=>v.id)))}"><button type="button" class="product-row-button product-edit-mini-btn" onclick="openVariantEditor(this.closest('article').dataset.productId)">
    ${renderProductThumbnail(base.cover)}<span class="product-row-identity"><strong>${escapeHtml((p.variety === '日本蜜柑' ? p.variety : '') + p.count)}・${escapeHtml(p.category)}</strong><small>${escapeHtml(labels)}</small></span><span class="product-admin-price">$${Number(base.basePrice).toLocaleString('zh-TW')}</span>${productUiIcon('angle-right')}</button></article>`;
}
async function changeVariantGroup(name,mode) {
  if (productUiHasDraft() || readPendingProductSave()) return;
  const affected = adminProductCatalog.filter(p => p.variety === name && (mode === 'pause' ? p.status !== '停售' : p.variantInfo?.pausedStatus));
  const version = adminProductCatalogVersion;
  const action = mode === 'pause' ? '停售' : '恢復先前販售狀態';
  if (affected.length && await confirmProductSetting('將「'+name+'」的 '+affected.length+' 個款式'+action+'？')) {
    await saveProductManagementPayload({catalogVersion:version,variantGroup:{name,mode}});
  }
}
function openVariantEditor(productId, initial = {}) {
  if (productUiHasDraft() || readPendingProductSave() || !adminProductCatalogVersion || adminProductCatalogReadFailed) {
    setProductManagementFeedback('請先完成目前操作，並確認已讀取最新商品。','error');return;
  }
  const existing = adminProductCatalog.find(p=>p.id === productId);
  const rows = existing ? adminProductCatalog.filter(p=>variantKey(p) === variantKey(existing)) : [];
  const openingVersion = adminProductCatalogVersion;
  const d = {...variantBase(rows),variety:existing?.variety || initial.variety || productManagementView.group || '日本蜜柑',
    category:existing?.category || '一般禮盒',grade:existing?.grade || initial.grade || '',count:existing?.count || '',variants:[]};
  const isPear = () => ['pear','legacyPear'].includes(variantProfile(d.variety));
  const isCitrus = () => variantProfile(d.variety) === 'mikan';
  const specs = () => isCitrus() ? ['5斤','10斤','30斤'] : getProductGroupConfig(d.variety)?.specs || [];
  const defaultRule = () => d.count === '30斤' && isCitrus() ? 'full_1' : (isCitrus() && d.count === '5斤') || d.category === '兩粒禮盒' ? 'half_6' : 'standard_3';
  function setSpec() {
    if (isPear()) { d.count=d.category==='兩粒禮盒'?'2顆':'6顆'; return; }
    d.category='一般禮盒';d.count=specs()[0] || '';d.grade=d.count;
  }
  if (!existing) setSpec();
  function newVariant(name='') {
    return {id:'',name,price:null,image:'',stock:null,reserve:0,status:'停售',rule:defaultRule(),individual:false};
  }
  d.variants=rows.map(p=>{
    const info=p.variantInfo?.basePrice ? p.variantInfo : null;
    return {id:p.id,name:p.productSeries || '禮盒版',price:(info ? info.inheritPrice : p.price===d.basePrice) ? null : p.price,
      image:(info ? info.inheritImage : p.imageUrl===d.cover) ? '' : p.imageUrl,
      stock:p.stock,reserve:p.adminReservedStock || 0,status:p.status,rule:p.shippingRule,individual:p.includesIndividualPackaging===true};
  });
  if (!rows.length) d.variants.push(newVariant('禮盒版'));
  const dialog=document.createElement('dialog');dialog.id='variantDialog';dialog.setAttribute('aria-labelledby','variantTitle');
  dialog.innerHTML='<form><header><h2 id="variantTitle"></h2><button type="button" data-act="close" aria-label="關閉">×</button></header><section data-fields></section><p role="alert" data-error></p><footer><button type="button" data-act="close">取消</button><button type="submit" class="primary">儲存商品</button></footer></form>';
  document.body.appendChild(dialog);
  const form=dialog.querySelector('form'), fields=form.querySelector('[data-fields]'), error=form.querySelector('[data-error]');
  const E=value=>escapeHtml(String(value??''));
  const options=(items,selected)=>items.map(v=>`<option value="${E(v)}" ${v===selected?'selected':''}>${E(v)}</option>`).join('');
  const input=(label,key,val,attr='')=>`<label>${label}<input data-key="${key}" value="${E(val)}" ${attr}></label>`;
  const select=(label,key,choices,val,lock=false)=>`<label>${label}<select data-key="${key}" required ${lock?'disabled':''}>${options(choices,val)}</select></label>`;
  const statuses=['停售','上架','僅後台販售','後台販售，允許超賣'];
  let dirty=false,busy=false;
  const pendingPhotos = new Map();
  const photoErrors = new Map();
  function discardPendingPhoto(target) {
    const pending = pendingPhotos.get(target);
    if (pending) URL.revokeObjectURL(pending.preview);
    pendingPhotos.delete(target);
    photoErrors.delete(target);
  }
  function photo(target) {
    const parent = target === d;
    const pending = pendingPhotos.get(target);
    const own = pending?.preview || (parent ? d.cover : target.image);
    const src = own || (!parent && (pendingPhotos.get(d)?.preview || d.cover));
    const label = parent ? '商品主照片' : own ? '款式照片' : '款式照片（沿用主照片）';
    return `<div class="vf-photo">${src ? `<img src="${E(src)}" alt="${parent?'主照片':'款式照片'}">` : ''}
      <label>${label}<span class="vf-picker">選擇照片<input aria-label="${label}" title="選擇照片" data-upload type="file" accept="image/jpeg,image/png,image/webp,image/gif"></span>
      ${photoErrors.has(target) ? `<small role="alert">${E(photoErrors.get(target))}</small><button type="button" data-act="discard-file">取消這次選檔</button>` : ''}
      ${pending ? `<small>已選擇 ${E(pending.file.name)}，待儲存</small>` : ''}</label>
      ${own ? `<button type="button" data-act="clear">${parent?'移除':'改用主照片'}</button>` : ''}</div>`;
  }
  async function uploadedPhoto(target, previous, token) {
    const pending = pendingPhotos.get(target);
    if (!pending) return previous;
    if (pending.url) return pending.url;
    const file = pending.file;
    error.textContent = '正在上傳「'+file.name+'」…';
    const body = {action:'adminUploadProductImage',adminSessionToken:token,fileName:file.name,
      mimeType:file.type,base64Data:await readFileAsBase64(file)};
    const res = await fetchWithTimeout(GAS_ORDERS_API_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)},60000,true);
    const result = await res.json();
    if (result?.error === 'ADMIN_SESSION_REQUIRED') throw Error('登入已過期，請重新登入後再儲存。');
    if (!res.ok || !result?.ok || result.action !== body.action || !/^https:\/\//.test(result.imageUrl)) throw Error('照片上傳失敗，已保留選取的檔案，請再按「儲存商品」。');
    pending.url = result.imageUrl;
    return pending.url;
  }
  function renderRow(v,i) {
    const original=rows.find(p=>p.id===v.id);
    const manual=!variantProfile(d.variety);
    const rules=manual?['group','independent','with_main']:isCitrus() && d.count==='30斤'?['full_1']:['standard_3','half_6'];
    const names={group:'依群組設定',independent:'獨立寄送（尚未開放）',with_main:'隨主商品寄送',full_1:'一箱免運',standard_3:'三盒免運',half_6:'六盒免運'};
    return `<fieldset data-row="${i}"><legend>${E(v.name || '新款式')}</legend>${photo(v)}<div class="vf-grid">
      ${d.variants.length>1?input('款式名稱','name',v.name,'required maxlength="40" '+(original?'disabled':'')):''}${original&&d.variants.length>1?'<small>顯示名稱請在群組的包裝與顯示中修改。</small>':''}
      ${input('款式售價（元）','price',v.price,'type="number" min="1" step="1" placeholder="沿用基本售價"')}
      ${select('販售狀態','status',manual && v.rule==='with_main' ? statuses.filter(s=>s!=='上架') : statuses,v.status)}
      <label>運費規則<select data-key="rule">${rules.map(k=>`<option value="${k}" ${k==='independent'?'disabled':''} ${v.rule===k?'selected':''}>${names[k]}</option>`).join('')}</select></label>
      ${manual && v.rule==='with_main'?'<small>僅供後台接單，須搭配主商品。不加運費、不增加寄件數。</small>':''}
      ${isPear()?'':input(original?'帳面庫存（盒）':'首批庫存（盒）','stock',v.stock,'type="number" step="1" placeholder="未控管" '+(original?'disabled':'min="0"'))+
        input('保留給後台（盒）','reserve',v.reserve,'required type="number" min="0" step="1"')}
      </div><label class="vf-check"><input data-key="individual" type="checkbox" ${v.individual?'checked':''}> 含個別包裝</label>
      ${original?`<button type="button" data-act="stats">查看訂單統計</button> <button type="button" data-act="stock">${isPear()?'按籃補貨':v.stock===null?'設定首批庫存':'補貨'}</button> ${v.stock===null?'':'<button type="button" data-act="reconcile">盤點修正</button>'}`:d.variants.length>1?'<button type="button" data-act="remove">移除此新款</button>':''}</fieldset>`;
  }
  function render() {
    form.querySelector('h2').textContent=existing?'編輯商品':'新增商品';
    fields.innerHTML=`${photo(d)}<div class="vf-grid">
      ${select('商品群組','variety',getAdminProductGroupNames(),d.variety,!!existing)}
      ${input('基本售價（元）','basePrice',d.basePrice,'required type="number" step="1" min="1"')}
      ${isPear()?input('級別','grade',d.grade,'required maxlength="40" '+(existing?'disabled':''))+
        select('包裝規格','category',['一般禮盒','兩粒禮盒'],d.category,!!existing)+
        input('每盒顆數','units',parseInt(d.count)||'','type="number" min="1" step="1" required '+(existing || d.category==='兩粒禮盒'?'disabled':'')):
        select('包裝規格','count',[...new Set([...specs(),d.count].filter(Boolean))],d.count,!!existing)}
      </div>${isPear()?`<p>${existing?'同級共用庫存 '+E(existing.stock)+' 顆，B 級預留 '+E(existing.adminReservedStock)+' 顆。':'同品種、同級別共用顆數庫存。'}</p>`:''}
      <h3>款式庫存與照片</h3>${d.variants.map(renderRow).join('')}<button type="button" data-act="add">＋ 新增款式</button>`;
  }
  const rowIndex=node=>node.closest('[data-row]')?.dataset.row;
  function close(){dialog.close();dialog.remove();}
  dialog.addEventListener('close',()=>{pendingPhotos.forEach((_,target)=>discardPendingPhoto(target));dialog.remove();},{once:true});
  dialog.addEventListener('cancel',e=>{if(busy || (dirty && !confirm('放棄尚未儲存的修改？')))e.preventDefault();});
  fields.addEventListener('input',e=>{
    const node=e.target,key=node.dataset.key;
    if (!key)return;
    dirty=true;error.textContent='';
    const target=d.variants[rowIndex(node)] || d;
    if(key==='units') d.count=node.value+'顆';
    else target[key]=node.type==='checkbox'?node.checked:node.type==='number'?(node.value===''?null:node.valueAsNumber):node.value;
    if(key==='rule' && !variantProfile(d.variety)) {
      if (target.rule==='with_main' && target.status==='上架') target.status='停售';
      render();
      return;
    }
    if(['variety','category','count'].includes(key)) {
      if(key==='count')d.grade=d.count;
      else {if(key==='variety')d.grade='';setSpec();}
      d.variants.forEach(v=>v.rule=defaultRule());render();
    }
  });
  fields.addEventListener('change',e=>{
    const node = e.target;
    const file = node.files?.[0];
    if (!file || !node.hasAttribute('data-upload')) return;
    const target = d.variants[rowIndex(node)] || d;
    if (!file.size || file.size > 5*1024*1024 || !['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)) {
      photoErrors.set(target,'「'+file.name+'」無法使用，請選擇 5 MB 以內的 JPG、PNG、WEBP 或 GIF。');
      dirty=true;render();
      return;
    }
    discardPendingPhoto(target);
    pendingPhotos.set(target,{file,preview:URL.createObjectURL(file)});
    dirty=true;error.textContent='';render();
  });
  form.addEventListener('click',e=>{
    const action=e.target.closest('button')?.dataset.act;
    if(!action || busy)return;
    const i=rowIndex(e.target),v=d.variants[i];
    if(action==='close'){if(!dirty || confirm('放棄尚未儲存的修改？'))close();return;}
    if(['stock','stats','reconcile'].includes(action)) {
      if(dirty){error.textContent='請先儲存商品，再開啟庫存或訂單統計。';return;}
      close();if(action==='stats')openProductOperationsModal(v.id);else openProductInventoryAdjustmentModal(v.id,action==='reconcile'?'reconcile':'');return;
    }
    if(action==='discard-file')photoErrors.delete(v || d);
    if(action==='add')d.variants.push(newVariant());
    if(action==='remove'){discardPendingPhoto(v);d.variants.splice(Number(i),1);}
    if(action==='clear'){discardPendingPhoto(v || d);if(v)v.image='';else d.cover='';}
    dirty=true;render();
    if(action==='add')fields.querySelectorAll('[data-key=name]')[d.variants.length-1].focus();
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();if(busy)return;
    if (photoErrors.size) {error.textContent='請重新選擇照片，或取消無法使用的檔案後再儲存。';return;}
    const names=d.variants.map(v=>v.name.trim().normalize('NFKC').toLowerCase());
    if (new Set(names).size!==names.length){error.textContent='同商品的款式名稱不可重複。';return;}
    if (!existing && adminProductCatalog.some(p=>variantKey(p)===variantKey(d))) {error.textContent='此規格已有商品，請從原商品新增款式。';return;}
    busy=true;form.inert=true;
    try {
      const token=(window.AdminSessionStorage || sessionStorage).getItem(ADMIN_LINE_SESSION_TOKEN_KEY);
      if (!token) throw Error('登入已過期，請重新登入後再儲存。');
      const family={...d,cover:await uploadedPhoto(d,d.cover,token),variants:[]};
      for (const v of d.variants) family.variants.push({...v,image:await uploadedPhoto(v,v.image,token)});
      error.textContent='正在儲存商品…';
      if(await saveProductManagementPayload({variantFamily:family,catalogVersion:openingVersion})){close();return;}
      error.textContent=document.querySelector('#productManagementFeedback')?.textContent || '尚未確認儲存。請重新讀取商品後核對。';
    } catch (err) {
      error.textContent=err?.message?.includes('請') ? err.message : '儲存未完成，照片與編輯內容已保留，請再試一次。';
    } finally {busy=false;form.inert=false;}
  });
  render();dialog.showModal();
}
