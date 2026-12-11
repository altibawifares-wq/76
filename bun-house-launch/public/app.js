const state = {
  products: [], category: 'الكل', cart: JSON.parse(localStorage.getItem('bun_cart_v3') || '[]'),
  user: null, csrf: null, coupon: '', couponRate: 0, currentProduct: null,
  editingProduct: null, adminTab: 'orders', trackingToken: null, trackingTimer: null,
  map: null, marker: null, lastTrack: null, watches: {}
};
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const statuses = {received:'تم استلام الطلب',confirmed:'تم تأكيد الطلب',preparing:'جاري التحضير',on_the_way:'الطلب في الطريق',delivered:'تم التوصيل',cancelled:'تم إلغاء الطلب'};
const statusOptions = Object.entries(statuses);
const extras = {cheese:{label:'جبنة إضافية',price:.250},patty:{label:'قطعة لحم إضافية',price:.500},sauce:{label:'صوص إضافي',price:.150}};
function esc(v=''){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function money(v){return `${Number(v||0).toFixed(3)} د.ك`;}
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2600);}
function persistCart(){localStorage.setItem('bun_cart_v3',JSON.stringify(state.cart));updateCartCount();}
async function getCsrf(){if(!state.csrf){const r=await fetch('/api/csrf',{credentials:'same-origin'});const j=await r.json();state.csrf=j.token;}return state.csrf;}
async function api(url,{method='GET',body=null,form=false}={}){
  const headers={};
  if(method!=='GET') headers['x-csrf-token']=await getCsrf();
  if(body&&!form) headers['Content-Type']='application/json';
  const response=await fetch(url,{method,headers,credentials:'same-origin',body:body?(form?body:JSON.stringify(body)):undefined});
  let data={};try{data=await response.json();}catch{}
  if(!response.ok) throw new Error(data.error||`تعذر إكمال الطلب (${response.status})`);
  return data;
}
function openModal(html,wide=false){clearInterval(state.trackingTimer);$('#modalCard').classList.toggle('wide',wide);$('#modalContent').innerHTML=html;$('#modal').classList.add('open');}
function closeModal(){ $('#modal').classList.remove('open');clearInterval(state.trackingTimer);state.trackingTimer=null; }
function openCart(){renderCart();$('#backdrop').classList.add('visible');$('#cartDrawer').classList.add('open');}
function closeCart(){$('#backdrop').classList.remove('visible');$('#cartDrawer').classList.remove('open');}
function updateCartCount(){$('#cartCount').textContent=state.cart.reduce((sum,x)=>sum+x.qty,0);}
function cartSubtotal(){return state.cart.reduce((sum,x)=>sum+(Number(x.price)+x.extras.reduce((n,k)=>n+(extras[k]?.price||0),0))*x.qty,0);}
function cartTotal(){return Math.max(0,cartSubtotal()*(1-state.couponRate));}
function renderCart(){
  const list=$('#cartList');
  if(!state.cart.length){list.innerHTML='<div class="cart-empty"><div style="font-size:55px;margin-bottom:12px">🍔</div>السلة فاضية… خل نغير هالشي!</div>';}
  else list.innerHTML=state.cart.map(item=>{
    const product=state.products.find(p=>p.id===item.id);const image=product?.image_url;
    const extraText=item.extras.map(k=>extras[k]?.label).filter(Boolean).join('، ');
    const price=(Number(item.price)+item.extras.reduce((n,k)=>n+(extras[k]?.price||0),0))*item.qty;
    return `<div class="cart-item"><div class="cart-item-image">${image?`<img src="${esc(image)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:13px">`:esc(item.emoji||'🍔')}</div><div><h4>${esc(item.name)}</h4><small>${esc(extraText||'بدون إضافات')}</small><div class="quantity-control"><button data-action="cart-dec" data-key="${esc(item.key)}">−</button><b>${item.qty}</b><button data-action="cart-inc" data-key="${esc(item.key)}">+</button><button data-action="cart-remove" data-key="${esc(item.key)}" aria-label="حذف">×</button></div></div><div class="cart-item-price">${money(price)}</div></div>`;
  }).join('');
  $('#cartTotal').textContent=money(cartTotal());
}
function addToCart(product,selectedExtras=[]){const key=`${product.id}:${selectedExtras.slice().sort().join(',')}`;const found=state.cart.find(x=>x.key===key);if(found)found.qty=Math.min(10,found.qty+1);else state.cart.push({key,id:product.id,name:product.name,price:Number(product.price),emoji:product.emoji||'🍔',qty:1,extras:selectedExtras});persistCart();toast('انضاف للسلة، بالعافية!');}
function renderCategories(){const categories=['الكل',...new Set(state.products.map(p=>p.category))];$('#categoryRow').innerHTML=categories.map(c=>`<button class="category-pill ${state.category===c?'active':''}" data-action="category" data-category="${esc(c)}">${esc(c)}</button>`).join('');}
function renderProducts(){
  renderCategories();const data=state.products.filter(p=>state.category==='الكل'||p.category===state.category);
  $('#productGrid').innerHTML=data.length?data.map((p,i)=>`<article class="product-card" style="animation-delay:${Math.min(i*70,350)}ms"><div class="product-image">${p.image_url?`<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">`:`<span class="product-emoji">${esc(p.emoji||'🍔')}</span>`}${p.featured?'<span class="product-badge">اختيارنا</span>':''}</div><div class="product-info"><div class="product-title-row"><h3>${esc(p.name)}</h3></div><p>${esc(p.description)}</p><div class="product-bottom"><span class="product-price">${money(p.price)}</span><button class="add-product" aria-label="أضف للسلة" data-action="customize" data-id="${p.id}">+</button></div></div></article>`).join(''):'<div class="loading-card">ما فيه منتجات بهذا التصنيف حالياً.</div>';
  $$('#productGrid img').forEach(img=>img.addEventListener('error',()=>{img.replaceWith(Object.assign(document.createElement('span'),{className:'product-emoji',textContent:'🍔'}));},{once:true}));
}
async function loadProducts(){try{const r=await api('/api/products');state.products=r.products;renderProducts();}catch(e){$('#productGrid').innerHTML=`<div class="loading-card">${esc(e.message)}<br><button class="btn btn-plain" data-action="reload-products">إعادة المحاولة</button></div>`;}}
function customizeProduct(id){const p=state.products.find(x=>x.id===id);if(!p)return;state.currentProduct=p;openModal(`<div class="product-modal-grid"><div class="product-modal-image">${p.image_url?`<img src="${esc(p.image_url)}" alt="${esc(p.name)}">`:`<span style="font-size:75px">${esc(p.emoji||'🍔')}</span>`}</div><div><div class="eyebrow">MAKE IT YOURS</div><h2>${esc(p.name)}</h2><p class="modal-subtitle">${esc(p.description)}</p><div class="modal-price">${money(p.price)}</div><b style="font-size:10px">ضيف لمستك</b><div class="extras-list">${Object.entries(extras).map(([k,x])=>`<div class="extra-option"><label><input type="checkbox" value="${k}" class="extra-check"> ${x.label}</label><b>+${money(x.price)}</b></div>`).join('')}</div><button class="btn btn-red btn-block" data-action="confirm-add" data-id="${p.id}">أضف للسلة ←</button></div></div>`);}
function showAuth(mode='login'){
  const title=mode==='login'?'هلا فيك من جديد':'خلنا نتعرف عليك';
  openModal(`<div class="eyebrow">BUN HOUSE CLUB</div><h2>${title}</h2><p class="modal-subtitle">سجّل دخولك لمتابعة طلباتك وحفظ حسابك. تقدر تتصفح وتطلب كزائر أيضاً.</p><div class="auth-switch"><button class="${mode==='login'?'active':''}" data-action="auth-mode" data-mode="login">تسجيل الدخول</button><button class="${mode==='register'?'active':''}" data-action="auth-mode" data-mode="register">حساب جديد</button></div><form id="authForm">${mode==='register'?'<label class="form-field">الاسم<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>':''}<label class="form-field">البريد الإلكتروني<input name="email" type="email" required autocomplete="email"></label><label class="form-field">كلمة المرور<input name="password" type="password" required minlength="10" maxlength="100" autocomplete="${mode==='login'?'current-password':'new-password'}"></label><div class="form-actions"><button class="btn btn-red btn-block" type="submit">${mode==='login'?'دخول إلى حسابي':'إنشاء الحساب'} ←</button></div></form><div class="helper-text">حساب الإدارة لا يتم إنشاؤه من هنا؛ ينشئه صاحب الموقع من إعدادات الخادم بشكل منفصل.</div>`);
  $('#authForm').addEventListener('submit',submitAuth);
}
async function submitAuth(e){e.preventDefault();const fd=new FormData(e.currentTarget);const isRegister=!!fd.get('name');try{const result=await api(`/api/auth/${isRegister?'register':'login'}`,{method:'POST',body:Object.fromEntries(fd)});state.user=result.user;state.csrf=null;await getCsrf();closeModal();updateAccount();toast(isRegister?'تم إنشاء حسابك':'تم تسجيل الدخول');}catch(err){toast(err.message);}}
function updateAccount(){const btn=$('#accountBtn');if(!state.user){btn.textContent='دخول / حسابي';$('#adminBtn').classList.add('hidden');return;}btn.textContent=state.user.name.split(' ')[0]||'حسابي';if(state.user.role==='admin')$('#adminBtn').classList.remove('hidden');else $('#adminBtn').classList.add('hidden');}
async function loadMe(){try{const r=await api('/api/me');state.user=r.user;updateAccount();}catch{state.user=null;updateAccount();}}
function showAccount(){if(!state.user){showAuth('login');return;}if(state.user.role==='admin'){openAdmin();return;}openModal(`<div class="eyebrow">MY BUN HOUSE</div><h2>هلا ${esc(state.user.name)} 👋</h2><p class="modal-subtitle">طلباتك الأخيرة وحسابك.</p><div id="myOrders">جاري تحميل طلباتك...</div><button class="btn btn-plain" style="margin-top:14px" data-action="logout">تسجيل الخروج</button>`);loadMyOrders();}
async function loadMyOrders(){try{const r=await api('/api/orders/mine');$('#myOrders').innerHTML=r.orders.length?r.orders.map(o=>`<div class="admin-order"><div class="admin-order-head"><span>${esc(statuses[o.status]||o.status)}</span><b>${money(o.total)}</b></div><p>رقم التتبع: <span dir="ltr">${esc(o.tracking_token)}</span></p><button class="btn btn-plain" data-action="track" data-token="${esc(o.tracking_token)}">تتبع الطلب ←</button></div>`).join(''):'<p class="helper-text">ما عندك طلبات مرتبطة بحسابك حتى الآن.</p>';}catch(e){$('#myOrders').textContent=e.message;}}
function checkout(){if(!state.cart.length)return toast('سلتك فاضية');closeCart();openModal(`<div class="eyebrow">ALMOST THERE</div><h2>وين نوصّل الطعم؟</h2><p class="modal-subtitle">اكتب بيانات التوصيل عشان نجهز طلبك.</p><form id="checkoutForm"><div class="form-two"><label class="form-field">الاسم<input name="customerName" required maxlength="100" value="${esc(state.user?.name||'')}"></label><label class="form-field">رقم الهاتف<input name="phone" required minlength="6" maxlength="30" inputmode="tel" placeholder="رقم التواصل"></label></div><label class="form-field">العنوان بالتفصيل<textarea name="address" required minlength="8" maxlength="500" placeholder="المنطقة، القطعة، الشارع، المنزل"></textarea></label><label class="form-field">ملاحظات للتوصيل <span style="color:#999;font-weight:400">(اختياري)</span><input name="note" maxlength="300" placeholder="الدور، علامة مميزة..."></label><div class="cart-total"><span>الإجمالي</span><b>${money(cartTotal())}</b></div><button class="btn btn-red btn-block" type="submit">تأكيد الطلب — الدفع عند الاستلام</button></form><p class="helper-text">لن يتم طلب دفع إلكتروني. سيتم إرسال الطلب للمطعم بعد التأكيد.</p>`);$('#checkoutForm').addEventListener('submit',submitOrder);}
async function submitOrder(e){e.preventDefault();const form=Object.fromEntries(new FormData(e.currentTarget));const items=state.cart.map(x=>({id:x.id,qty:x.qty,extras:x.extras}));try{const r=await api('/api/orders',{method:'POST',body:{...form,items,coupon:state.coupon}});state.cart=[];state.coupon='';state.couponRate=0;persistCart();openModal(`<div style="text-align:center;padding:12px 0"><div style="font-size:63px">🎉</div><div class="eyebrow" style="justify-content:center">ORDER CONFIRMED</div><h2>وصلنا طلبك!</h2><p class="modal-subtitle">تم تسجيل طلبك بنجاح. احتفظ برقم التتبع لمتابعة حالته وموقع التوصيل.</p><div class="tracking-code" id="newTrackingCode">${esc(r.trackingToken)}</div><h3 style="color:var(--red)">${money(r.total)}</h3><button class="btn btn-plain" data-action="copy-track" data-token="${esc(r.trackingToken)}">نسخ رقم التتبع</button><button class="btn btn-red btn-block" style="margin-top:12px" data-action="track" data-token="${esc(r.trackingToken)}">تابع طلبك على الخريطة ←</button></div>`);toast('تم تأكيد الطلب');}catch(err){toast(err.message);}}
function showTrack(token){state.trackingToken=token;openModal(`<div class="tracking-top"><div><div class="eyebrow">ORDER TRACKING</div><h2>طلبك بالطريق؟</h2></div><span class="tracking-status" id="trackStatus">جاري التحقق...</span></div><div class="tracking-code">${esc(token)}</div><div id="trackSummary" class="modal-subtitle" style="margin-top:14px">جاري تحميل تفاصيل الطلب...</div><div class="tracking-timeline" id="trackingTimeline"></div><div class="map-box" id="trackingMap"><div class="map-placeholder">📍 سيظهر موقع التوصيل هنا عندما يحدّثه فريق التوصيل.</div></div><p class="map-note">الخريطة تعرض آخر موقع تم تحديثه من فريق التوصيل، وقد لا يكون الموقع مباشراً كل ثانية.</p>`);refreshTracking();state.trackingTimer=setInterval(refreshTracking,15000);}
async function refreshTracking(){if(!state.trackingToken)return;try{const r=await api(`/api/track/${encodeURIComponent(state.trackingToken)}`);const o=r.order;state.lastTrack=o;$('#trackStatus').textContent=o.statusLabel;$('#trackSummary').innerHTML=`<div>إجمالي الطلب: <b>${money(o.total)}</b></div><div>الأصناف: ${o.items.map(i=>`${esc(i.name)} × ${i.qty}`).join('، ')}</div>${o.courierNote?`<div>ملاحظة التوصيل: ${esc(o.courierNote)}</div>`:''}`;$('#trackingTimeline').innerHTML=o.events.map(ev=>`<div class="timeline-event"><span class="timeline-dot"></span><div><b>${esc(ev.message)}</b><small>${new Date(ev.created_at).toLocaleString('ar-KW')}</small></div></div>`).join('');renderTrackMap(o.location);}catch(e){$('#trackSummary').textContent=e.message;}}
function renderTrackMap(location){const el=$('#trackingMap');if(!location){if(state.map){state.map.remove();state.map=null;state.marker=null;}el.innerHTML='<div class="map-placeholder">📍 لم يتم تحديث موقع التوصيل حتى الآن.<br>ستظهر الخريطة هنا بعد أن يشارك فريق التوصيل موقعه.</div>';return;}if(!window.L){el.innerHTML='<div class="map-placeholder">تعذر تحميل الخريطة حالياً. الموقع: '+Number(location.lat).toFixed(5)+', '+Number(location.lng).toFixed(5)+'</div>';return;}if(!state.map){el.innerHTML='';state.map=L.map(el,{scrollWheelZoom:false}).setView([location.lat,location.lng],15);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(state.map);state.marker=L.marker([location.lat,location.lng]).addTo(state.map).bindPopup('آخر موقع للتوصيل');}else{state.map.setView([location.lat,location.lng],15);state.marker.setLatLng([location.lat,location.lng]);}setTimeout(()=>state.map?.invalidateSize(),150);}
function applyCoupon(){const code=$('#couponInput').value.trim().toUpperCase();if(code==='FRIEND10'){state.coupon=code;state.couponRate=.1;toast('تم تفعيل خصم 10%');}else{state.coupon='';state.couponRate=0;toast('كود الخصم غير صحيح');}renderCart();}

async function openAdmin(tab='orders'){
  if(state.user?.role!=='admin')return toast('تسجيل دخول الإدارة مطلوب');
  state.adminTab=tab;openModal(`<div class="eyebrow">BUN HOUSE CONTROL ROOM</div><h2>لوحة الإدارة</h2><p class="modal-subtitle">أهلاً ${esc(state.user.name)} — تحكم بالطلبات والمنتجات والصور.</p><div class="admin-tabs"><button class="${tab==='orders'?'active':''}" data-action="admin-tab" data-tab="orders">الطلبات والتوصيل</button><button class="${tab==='products'?'active':''}" data-action="admin-tab" data-tab="products">المنتجات والصور</button><button data-action="logout">خروج</button></div><div id="adminPanel">جاري التحميل...</div>`,true);
  if(tab==='orders')await renderAdminOrders();else await renderAdminProducts();
}
async function renderAdminOrders(){try{const r=await api('/api/admin/orders');$('#adminPanel').innerHTML=r.orders.length?r.orders.map(o=>`<article class="admin-order"><div class="admin-order-head"><span>${esc(o.customer_name)} · ${esc(o.customer_phone)}</span><b>${money(o.total)}</b></div><p>رقم الطلب: ${esc(o.tracking_token)}<br>العنوان: ${esc(o.delivery_address)}<br>الأصناف: ${o.items.map(i=>`${esc(i.name)} × ${i.qty}`).join('، ')}<br>${o.delivery_note?`ملاحظة: ${esc(o.delivery_note)}<br>`:''}${o.location_lat!==null?`آخر موقع: ${Number(o.location_lat).toFixed(5)}, ${Number(o.location_lng).toFixed(5)}`:'لم يتم تحديد الموقع بعد'}</p><div class="admin-order-actions"><select data-status-select="${o.id}">${statusOptions.map(([v,l])=>`<option value="${v}" ${v===o.status?'selected':''}>${l}</option>`).join('')}</select><button class="btn btn-dark" data-action="save-status" data-id="${o.id}">حفظ الحالة</button><button class="btn btn-red" data-action="share-location" data-id="${o.id}">${state.watches[o.id]?'إيقاف مشاركة موقعي':'مشاركة موقعي مباشرة 📍'}</button><button class="btn btn-plain" data-action="track" data-token="${esc(o.tracking_token)}">معاينة التتبع</button></div></article>`).join(''):'<div class="loading-card">ما وصلتنا طلبات بعد.</div>';}catch(e){$('#adminPanel').textContent=e.message;}}
async function renderAdminProducts(){try{const r=await api('/api/products');state.products=r.products;$('#adminPanel').innerHTML=`<div class="admin-products-list">${r.products.map(p=>`<div class="admin-product-row"><img src="${esc(p.image_url||'')}" alt=""> <div><b>${esc(p.name)}</b><small>${money(p.price)} · ${esc(p.category)}</small></div><div><button data-action="edit-product" data-id="${p.id}">تعديل</button> <button data-action="delete-product" data-id="${p.id}">حذف</button></div></div>`).join('')}</div><form id="productForm" class="admin-form"><h3 id="productFormTitle">إضافة منتج جديد</h3><div class="form-two"><label class="form-field">اسم المنتج<input name="name" required maxlength="100"></label><label class="form-field">التصنيف<input name="category" required maxlength="40" placeholder="برجر، دجاج، إضافات..."></label></div><div class="form-two"><label class="form-field">السعر بالدينار<input name="price" type="number" step="0.001" min="0" required></label><label class="form-field">رمز تعبيري اختياري<input name="emoji" maxlength="12" value="🍔"></label></div><label class="form-field">الوصف<textarea name="description" required maxlength="500"></textarea></label><label class="form-field">صورة المنتج (JPG / PNG / WEBP — حتى 5MB)<input name="image" type="file" accept="image/jpeg,image/png,image/webp" id="productImage"></label><img class="image-preview" id="imagePreview" alt="معاينة الصورة"><label class="form-field" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="featured" style="width:auto"> منتج مميز</label><div class="form-two"><button class="btn btn-red" type="submit" id="saveProductBtn">حفظ المنتج</button><button class="btn btn-plain" type="button" data-action="reset-product">إفراغ الحقول</button></div></form>`;$('#productForm').addEventListener('submit',saveProduct);$('#productImage').addEventListener('change',previewUpload);}catch(e){$('#adminPanel').textContent=e.message;}}
function previewUpload(e){const file=e.target.files?.[0];if(!file)return;const url=URL.createObjectURL(file);const img=$('#imagePreview');img.src=url;img.style.display='block';}
function resetProductForm(){state.editingProduct=null;$('#productForm')?.reset();$('#productFormTitle').textContent='إضافة منتج جديد';$('#saveProductBtn').textContent='حفظ المنتج';$('#imagePreview').style.display='none';}
function editProduct(id){const p=state.products.find(x=>x.id===id);if(!p)return;state.editingProduct=id;const f=$('#productForm');for(const k of ['name','category','price','emoji','description'])f.elements[k].value=p[k]??'';f.elements.featured.checked=!!p.featured;$('#productFormTitle').textContent='تعديل: '+p.name;$('#saveProductBtn').textContent='حفظ التعديلات';if(p.image_url){$('#imagePreview').src=p.image_url;$('#imagePreview').style.display='block';}f.scrollIntoView({behavior:'smooth',block:'center'});}
async function saveProduct(e){e.preventDefault();const fd=new FormData(e.currentTarget);fd.set('featured',String(fd.get('featured')==='on'));try{await api(state.editingProduct?`/api/admin/products/${state.editingProduct}`:'/api/admin/products',{method:state.editingProduct?'PUT':'POST',body:fd,form:true});toast(state.editingProduct?'تم تحديث المنتج':'تمت إضافة المنتج');await renderAdminProducts();await loadProducts();}catch(err){toast(err.message);}}
async function deleteProduct(id){if(!confirm('متأكد من حذف المنتج من القائمة؟'))return;try{await api(`/api/admin/products/${id}`,{method:'DELETE'});toast('تم حذف المنتج');await renderAdminProducts();await loadProducts();}catch(e){toast(e.message);}}
async function updateStatus(id){const status=$(`[data-status-select="${id}"]`).value;try{await api(`/api/admin/orders/${id}/status`,{method:'PUT',body:{status}});toast('تم تحديث حالة الطلب');await renderAdminOrders();}catch(e){toast(e.message);}}
function shareLocation(id){
  if(state.watches[id]){navigator.geolocation?.clearWatch(state.watches[id].watchId);delete state.watches[id];renderAdminOrders();toast('تم إيقاف مشاركة الموقع');return;}
  if(!navigator.geolocation){const lat=prompt('أدخل خط العرض (Latitude)');const lng=prompt('أدخل خط الطول (Longitude)');if(lat&&lng)sendLocation(id,Number(lat),Number(lng));return;}
  toast('وافق على إذن الموقع لبدء المشاركة المباشرة');
  const watcher={watchId:null,lastSent:0,busy:false};
  watcher.watchId=navigator.geolocation.watchPosition(async pos=>{
    if(watcher.busy||Date.now()-watcher.lastSent<10000)return;
    watcher.busy=true;watcher.lastSent=Date.now();
    try{await api(`/api/admin/orders/${id}/location`,{method:'PUT',body:{lat:pos.coords.latitude,lng:pos.coords.longitude,live:true}});}
    catch(e){toast(e.message);navigator.geolocation.clearWatch(watcher.watchId);delete state.watches[id];renderAdminOrders();}
    finally{watcher.busy=false;}
  },err=>{navigator.geolocation.clearWatch(watcher.watchId);delete state.watches[id];renderAdminOrders();toast(err.code===1?'لم تسمح بمشاركة الموقع.':'تعذر قراءة الموقع من الجهاز.');},{enableHighAccuracy:true,timeout:15000,maximumAge:5000});
  state.watches[id]=watcher;renderAdminOrders();
}
async function sendLocation(id,lat,lng){const note=prompt('ملاحظة للعميل (اختياري):','موقع التوصيل الحالي');if(note===null)return;try{await api(`/api/admin/orders/${id}/location`,{method:'PUT',body:{lat,lng,note}});toast('تم تحديث موقع التوصيل');await renderAdminOrders();}catch(e){toast(e.message);}}
async function logout(){for(const w of Object.values(state.watches))navigator.geolocation?.clearWatch(w.watchId);state.watches={};try{await api('/api/auth/logout',{method:'POST',body:{}});}catch{}state.user=null;state.csrf=null;updateAccount();closeModal();toast('تم تسجيل الخروج');}

// Central click handling keeps the markup free from inline JavaScript.
document.addEventListener('click',async e=>{
  const action=e.target.closest('[data-action]');
  if(action){const a=action.dataset.action;
    if(a==='category'){state.category=action.dataset.category;renderProducts();}
    if(a==='customize')customizeProduct(action.dataset.id);
    if(a==='confirm-add'){const selected=$$('.extra-check:checked').map(x=>x.value);addToCart(state.currentProduct,selected);closeModal();}
    if(a==='auth-mode')showAuth(action.dataset.mode);
    if(a==='cart-inc'||a==='cart-dec'){const item=state.cart.find(x=>x.key===action.dataset.key);if(item){item.qty+=a==='cart-inc'?1:-1;if(item.qty<1)state.cart=state.cart.filter(x=>x!==item);persistCart();renderCart();}}
    if(a==='cart-remove'){state.cart=state.cart.filter(x=>x.key!==action.dataset.key);persistCart();renderCart();}
    if(a==='track')showTrack(action.dataset.token);
    if(a==='copy-track'){try{await navigator.clipboard.writeText(action.dataset.token);toast('تم نسخ رقم التتبع');}catch{toast('انسخ الرقم يدوياً من المربع');}}
    if(a==='admin-tab')openAdmin(action.dataset.tab);
    if(a==='save-status')updateStatus(action.dataset.id);
    if(a==='share-location')shareLocation(action.dataset.id);
    if(a==='edit-product')editProduct(action.dataset.id);
    if(a==='delete-product')deleteProduct(action.dataset.id);
    if(a==='reset-product')resetProductForm();
    if(a==='logout')logout();
    if(a==='reload-products')loadProducts();
  }
  if(e.target.closest('.cart-open'))openCart();
  if(e.target.closest('[data-close="cart"]'))closeCart();
  if(e.target.closest('[data-close="modal"]'))closeModal();
  if(e.target.id==='backdrop')closeCart();
});
$('#accountBtn').addEventListener('click',showAccount);
$('#adminBtn').addEventListener('click',()=>openAdmin());
$('#couponBtn').addEventListener('click',applyCoupon);
$('#checkoutBtn').addEventListener('click',checkout);
$('#trackForm').addEventListener('submit',e=>{e.preventDefault();const token=$('#trackToken').value.trim();if(token.length<30)return toast('رقم التتبع غير مكتمل');showTrack(token);});
$('#mobileMenuBtn').addEventListener('click',()=>$('#mobileNav').classList.toggle('hidden'));
$$('#mobileNav a').forEach(a=>a.addEventListener('click',()=>$('#mobileNav').classList.add('hidden')));
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModal();closeCart();}});
$('#year').textContent=new Date().getFullYear();

(async function init(){await getCsrf();await Promise.all([loadProducts(),loadMe()]);updateCartCount();})();
