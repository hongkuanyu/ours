// Route legacy records and media to their original owner. Switch only at a page boundary.
window.OURS_DEVICE=(()=>{
  if (window.OURS_PREVIEW_STORAGE) return window.OURS_PREVIEW_STORAGE;
  const raw=window.localStorage;
  const sessionKey='ours-cloud-session-v1', mapKey='ours:device:spaces';
  const json=k=>{try{return JSON.parse(raw.getItem(k))}catch{return null}};
  const uid=()=>json(sessionKey)?.user?.id || '';
  let owner=uid();
  const spaces=json(mapKey)||{users:{},guest:''};
  function saveMap(){raw.setItem(mapKey,JSON.stringify(spaces))}
  function reserve(id){
    if(Object.hasOwn(spaces.users,id)) return spaces.users[id];
    spaces.users[id]=spaces.guest;
    spaces.guest='ours:local:'+crypto.randomUUID()+':';
    saveMap();
    return spaces.users[id];
  }
  if(!raw.getItem(mapKey)){
    const legacy=json('ours-cloud-settings-v1')?.scope?.split('/')[0] || json('ours-cloud-couple-v1')?.userId || owner;
    if(legacy) reserve(legacy);
  }
  const prefix=owner?reserve(owner):spaces.guest;
  const keyFor=k=>k===sessionKey?k:prefix+k;
  let switching=false;
  function reload(){
    switching=true;
    document.documentElement.style.visibility='hidden';
    location.reload();
  }
  function checkOwner(){if(!switching && uid()!==owner) reload()}
  window.addEventListener('storage',e=>{if(e.key===sessionKey || !e.key) checkOwner()});
  window.addEventListener('pageshow',checkOwner);
  document.addEventListener('visibilitychange',checkOwner);
  return {
    keyFor,
    dbName:prefix+'ours-local-media',
    getItem:k=>raw.getItem(keyFor(k)),
    setItem(k,v){
      if(switching || owner!==uid()) throw Error('登录状态已变化，请刷新页面。');
      raw.setItem(keyFor(k),v);
    },
    removeItem(k){if(!switching && owner===uid())raw.removeItem(keyFor(k))},
    changeSession(next){
      const id=next?.user?.id||'';
      if(switching || owner!==uid()){checkOwner(); return false}
      if(next && !id) throw Error('未找到账号，请重新登录。');
      const destination=id?reserve(id):spaces.guest;
      if(next)raw.setItem(sessionKey,JSON.stringify(next));
      else raw.removeItem(sessionKey);
      owner=id;
      if(destination!==prefix){reload();return false}
      return true;
    }
  };
})();

// Each installation advances only its own component. Replaying an upload is idempotent.
window.OURS_HEARTS=(()=>{
  const valid=n=>Number.isSafeInteger(n)&&n>=0;
  function parse(value){
    if(value==null || typeof value==='number'||typeof value==='string'){
      const legacy=Number(value);
      return valid(legacy)?{legacy,counts:{}}:null;
    }
    const {legacy,counts}=value;
    if(!valid(legacy)||!counts||typeof counts!=='object'||Array.isArray(counts)) return null;
    if(!Object.entries(counts).every(([id,n])=>/^[a-f0-9-]{36}$/.test(id)&&valid(n)))return null;
    return {legacy,counts:{...counts}};
  }
  function merge(a,b){
    const left=parse(a),right=parse(b);
    if(!left||!right) return null;
    const {counts}=left;
    for(const [id,n] of Object.entries(right.counts))counts[id]=Math.max(counts[id]||0,n);
    return {legacy:Math.max(left.legacy,right.legacy),counts};
  }
  function add(raw){
    const value=parse(raw);
    if(!value)throw Error('计数无法读取');
    const device=window.OURS_DEVICE;
    const key='ours-heart-installation';
    let id=device.getItem(key);
    if(!id){id=crypto.randomUUID();device.setItem(key,id)}
    value.counts[id]=(value.counts[id]||0)+1;
    return value;
  }
  function total(raw){
    const v=parse(raw);
    return v?Object.values(v.counts).reduce((n,a)=>n+a,v.legacy):0;
  }
  return {parse,merge,add,total};
})();

(() => {
  const DB_NAME = window.OURS_DEVICE.dbName;
  const DB_VERSION = 1;
  const PHOTO_STORE = 'photos';
  const SCHEMA_KEY = 'ours-schema-version';
  const SCHEMA_VERSION = 6;
  const MANAGED_KEYS = [
    'ours-supper-cart-v2', 'ours-supper-last-order-v2', 'ours-custom-dishes-v1',
    'ours-supper-wishes-v2', 'ours-supper-heart-v2', 'ours-memories-v1',
    'ours-cooking-v1', 'ours-shopping-v1', 'ours-next-meeting-v1',
    'ours-daily-notes-v1', 'ours-date-ideas-v1', 'ours-questions-v1',
    'ours-quiz-results-v1', 'ours-profile-v1', 'ours-events-v1',
    'ours-reminders-v1', 'ours-weekly-menu-v1', 'ours-backup-meta-v1',
    'ours-todos-v1', 'ours-gifts-v1', 'ours-preferences-v1', 'ours-diary-drafts-v1',
    'ours-relationship-log-v1', 'ours-form-drafts-v1', 'ours-order-draft-v1',
    'ours-time-drafts-v1', 'ours-private-note-copies'
  ];
  // Legacy game keys remain importable/exportable so older backups do not break.
  const ARRAY_KEYS = new Set([
    'ours-custom-dishes-v1', 'ours-supper-wishes-v2', 'ours-memories-v1',
    'ours-shopping-v1', 'ours-daily-notes-v1', 'ours-date-ideas-v1', 'ours-questions-v1', 'ours-events-v1',
    'ours-todos-v1', 'ours-gifts-v1', 'ours-preferences-v1', 'ours-diary-drafts-v1', 'ours-relationship-log-v1', 'ours-private-note-copies'
  ]);
  const EMPTY_ARRAY_ON_EXPORT = new Set(['ours-todos-v1', 'ours-gifts-v1', 'ours-preferences-v1', 'ours-diary-drafts-v1', 'ours-relationship-log-v1']);
  const OBJECT_KEYS = new Set([
    'ours-supper-cart-v2', 'ours-supper-last-order-v2', 'ours-cooking-v1', 'ours-profile-v1',
    'ours-reminders-v1', 'ours-weekly-menu-v1', 'ours-backup-meta-v1', 'ours-form-drafts-v1', 'ours-order-draft-v1', 'ours-time-drafts-v1'
  ]);
  const LIMITS = {
    backupBytes: 120 * 1024 * 1024,
    recordsBytes: 12 * 1024 * 1024,
    photosBytes: 100 * 1024 * 1024,
    photoBytes: 16 * 1024 * 1024,
    photoCount: 600,
  };

  let dbPromise = null;

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('当前浏览器不支持本地照片存储。'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        dbPromise = null;
        reject(request.error);
      };
    });
    return dbPromise;
  }

  async function transaction(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, mode);
      const store = tx.objectStore(PHOTO_STORE);
      let request;
      try {
        request = action(store);
      } catch (error) {
        try { tx.abort(); } catch {}
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error || new Error('本地照片存储失败。'));
      tx.onabort = () => reject(tx.error || new Error('本地照片操作已中止。'));
    });
  }

  function getJSON(key, fallback) {
    try {
      const value = window.OURS_DEVICE.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function setJSON(key, value) {
    try {
      window.OURS_DEVICE.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  let sizeRequest;
  function photoChanged(id) {
    sizeRequest = null;
    document.dispatchEvent(new CustomEvent('ours:photo-changed', { detail: { id } }));
  }

  function listPhotoIds() {
    return transaction('readonly', store => store.getAllKeys());
  }

  function photoBytes() {
    if (!sizeRequest) {
      sizeRequest = listPhotos().then(rows => rows.reduce((total,row) => total + row.blob.size, 0))
        .catch(error => { sizeRequest = null; throw error; });
    }
    return sizeRequest;
  }

  async function putPhoto(id, blob) {
    if (!id || !(blob instanceof Blob)) throw new Error('照片数据无效。');
    await transaction('readwrite', (store) => store.put(blob, String(id)));
    photoChanged(String(id));
  }

  async function getPhoto(id) {
    return transaction('readonly', (store) => store.get(String(id)));
  }

  async function deletePhoto(id) {
    await transaction('readwrite', (store) => store.delete(String(id)));
    photoChanged(String(id));
  }

  async function listPhotos() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const store = tx.objectStore(PHOTO_STORE);
      const keysRequest = store.getAllKeys();
      const valuesRequest = store.getAll();
      tx.oncomplete = () => {
        const values = valuesRequest.result || [];
        const keys = keysRequest.result || [];
        resolve(keys.map((key, index) => ({ id: key, blob: values[index] })).filter((item) => item.blob instanceof Blob));
      };
      tx.onerror = () => reject(tx.error || new Error('照片列表读取失败。'));
      tx.onabort = () => reject(tx.error || new Error('照片列表读取已中止。'));
    });
  }

  async function replacePhotos(items) {
    await transaction('readwrite', (store) => {
      store.clear();
      items.forEach((item) => store.put(item.blob, String(item.id)));
    });
    photoChanged(null);
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('照片读取失败。'));
      reader.readAsDataURL(blob);
    });
  }

  function dataUrlToBlob(dataUrl) {
    const match = String(dataUrl).match(/^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i);
    if (!match) throw new Error('备份中包含无法识别的图片。');
    const binary = atob(match[2].replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return new Blob([bytes], { type: match[1] });
  }

  function collectRecords() {
    const records = {};
    MANAGED_KEYS.forEach((key) => {
      const value = window.OURS_DEVICE.getItem(key) ?? (EMPTY_ARRAY_ON_EXPORT.has(key) ? '[]' : null);
      if (value !== null) records[key] = value;
    });
    return records;
  }

  async function exportData() {
    const records=collectRecords();
    const photos = {};
    for (const item of await listPhotos()) photos[item.id] = await blobToDataUrl(item.blob);
    return {
      app: 'OURS',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      records,
      photos,
    };
  }

  function validateRecord(key, value) {
    if (typeof value !== 'string') throw new Error('备份记录格式不正确。');
    let parsed;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error('备份中有损坏的记录。');
    }
    if (ARRAY_KEYS.has(key) && !Array.isArray(parsed)) throw new Error('备份中的列表记录格式不正确。');
    if (OBJECT_KEYS.has(key) && !isPlainObject(parsed)) throw new Error('备份中的对象记录格式不正确。');
    if (key==='ours-time-drafts-v1') {
      for (const [slot,d] of Object.entries(parsed)) {
        if (!(slot==='new' || /^(edit|cook|event|wish|order|day|source):/.test(slot)) ||
          !isPlainObject(d) || !isPlainObject(d.fields) || typeof d.revision!=='string' ||
          (d.id!=null && typeof d.id!=='string') ||
          Object.values(d.fields).some(v=>!['boolean','string'].includes(typeof v)) ||
          ['text','title','date'].some(k=>typeof d.fields[k]!=='string') ||
          !Array.isArray(d.photos) || d.photos.some(id=>typeof id!=='string' || !id || id.length>140)) {
          throw Error('备份中的时光草稿有误，未导入。');
        }
      }
    }
    if (key==='ours-private-note-copies' && parsed.some(n=>typeof n?.text!=='string')) throw Error('备份中的留言副本有误。');
    if (key === 'ours-next-meeting-v1' && parsed !== null && typeof parsed !== 'string') {
      throw new Error('备份中的见面日期格式不正确。');
    }
    if (key === 'ours-supper-heart-v2' && !window.OURS_HEARTS.parse(parsed)) {
      throw new Error('备份中的喜欢计数格式不正确。');
    }
    if (key === 'ours-quiz-results-v1' && parsed !== null && !isPlainObject(parsed)) {
      throw new Error('备份中的问答结果格式不正确。');
    }
  }

  function validatePayload(payload) {
    if (!isPlainObject(payload) || payload.app !== 'OURS') throw new Error('这不是有效的 OURS 备份文件。');
    if (![1, 2, 3, 4, 5, SCHEMA_VERSION].includes(Number(payload.schemaVersion))) throw new Error('备份版本不受支持。');
    if (!isPlainObject(payload.records) || !isPlainObject(payload.photos)) throw new Error('备份结构不完整。');
    let size = 0;
    try { size = JSON.stringify(payload).length; } catch { throw new Error('备份文件无法读取。'); }
    if (size > LIMITS.backupBytes) throw new Error('备份文件过大，无法安全导入。');

    const recordEntries = Object.entries(payload.records);
    const unknownKey = recordEntries.find(([key]) => !MANAGED_KEYS.includes(key));
    if (unknownKey) throw new Error(`备份包含当前版本无法识别的记录：${unknownKey[0]}`);
    let recordsBytes = 0;
    recordEntries.forEach(([key, value]) => {
      recordsBytes += String(value).length;
      validateRecord(key, value);
    });
    if (recordsBytes > LIMITS.recordsBytes) throw new Error('备份中的文字记录过大。');

    const photoEntries = Object.entries(payload.photos);
    if (photoEntries.length > LIMITS.photoCount) throw new Error('备份中的照片数量过多。');
    let photosBytes = 0;
    const photos = photoEntries.map(([id, dataUrl]) => {
      if (typeof id !== 'string' || !id || id.length > 140) throw new Error('备份中的照片标识不正确。');
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) throw new Error('备份中包含无法识别的图片。');
      if (dataUrl.length > LIMITS.photoBytes) throw new Error(`照片 ${id} 过大，无法导入。`);
      photosBytes += dataUrl.length;
      let blob;
      try { blob = dataUrlToBlob(dataUrl); } catch { throw new Error(`照片 ${id} 已损坏。`); }
      return { id, blob };
    });
    if (photosBytes > LIMITS.photosBytes) throw new Error('备份中的照片总大小过大。');
    return { records: Object.fromEntries(recordEntries), photos };
  }

  function snapshotRecords() {
    const snapshot = {};
    MANAGED_KEYS.forEach((key) => { snapshot[key] = window.OURS_DEVICE.getItem(key); });
    snapshot[SCHEMA_KEY] = window.OURS_DEVICE.getItem(SCHEMA_KEY);
    return snapshot;
  }

  function restoreRecords(snapshot) {
    Object.entries(snapshot).forEach(([key, value]) => {
      if (value === null) window.OURS_DEVICE.removeItem(key);
      else window.OURS_DEVICE.setItem(key, value);
    });
  }

  async function importData(payload) {
    return restoreValidated(validatePayload(payload));
  }

  function checkDraftPhotos(records,ids) {
    for (const d of Object.values(JSON.parse(records['ours-time-drafts-v1']||'{}'))) {
      if (d.photos.some(id=>id.startsWith('draft-photo-') && !ids.has(id))) throw Error('缺少时光草稿中的图片，请先检查备份。');
    }
  }

  async function restoreValidated(validated) {
    checkDraftPhotos(validated.records,new Set(validated.photos.map(p=>p.id)));
    const recordSnapshot = snapshotRecords();
    let photoSnapshot = [];
    try {
      photoSnapshot = await listPhotos();
    } catch {
      throw new Error('当前设备的照片存储不可用，无法安全导入。');
    }
    try {
      MANAGED_KEYS.forEach((key) => window.OURS_DEVICE.removeItem(key));
      Object.entries(validated.records).forEach(([key, value]) => window.OURS_DEVICE.setItem(key, value));
      window.OURS_DEVICE.setItem(SCHEMA_KEY, String(SCHEMA_VERSION));
      await replacePhotos(validated.photos);
    } catch (error) {
      try {
        restoreRecords(recordSnapshot);
        await replacePhotos(photoSnapshot);
      } catch {
        throw new Error('备份导入失败，自动恢复也未完成。请先导出当前数据再重试。');
      }
      throw new Error(error?.message || '备份导入失败，原有数据已恢复。');
    }
  }

  // ZIP entries are stored individually so the originals are never expanded to one giant base64 string.
  let zipReady;
  function zipper() {
    if (window.zip?.ZipWriter) return Promise.resolve(window.zip);
    if (!zipReady) zipReady=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=document.querySelector('script[src="bundle.js"]') ? 'assets/zip-core.min.js' : 'node_modules/@zip.js/zip.js/dist/zip-core.min.js';
      script.onload=()=>resolve(window.zip);
      script.onerror=()=>{zipReady=null; reject(new Error('备份工具加载失败，请联网重试。'));};
      document.head.append(script);
    });
    return zipReady;
  }

  async function archive(selection=null, progress=()=>{}) {
    const zip=await zipper();
    const records=collectRecords();
    const photos=selection ? [...new Set(selection)].map(id=>({id})) : await listPhotos();
    if (!selection) {
      const ids=new Set(photos.map(p=>p.id));
      checkDraftPhotos(records,ids);
      const profile=JSON.parse(records['ours-profile-v1']||'{}');
      if(profile?.photoId && !ids.has(profile.photoId)) throw new Error('封面照片尚未下载，请先同步或更换封面再导出。');
      for(const m of JSON.parse(records['ours-memories-v1']||'[]')) {
        if ([m.photoId,...(m.photoIds||[])].some(id=>id&&!ids.has(id)))
          throw new Error('有照片尚未下载，请先完成同步再备份。');
      }
    }
    const writer=new zip.ZipWriter(new zip.BlobWriter('application/zip'),{level:0,useWebWorkers:false});
    const manifest={app:'OURS',schemaVersion:SCHEMA_VERSION,exportedAt:new Date().toISOString(),records,photos:[]};
    for(const [i,photo] of photos.entries()) {
      progress(i+1,photos.length);
      const blob=photo.blob||await getPhoto(photo.id);
      if(!blob) throw new Error('有照片尚未下载，请同步后再试。');
      const ext=blob.type.split('/')[1]?.replace(/[^a-z0-9]/gi,'') || 'jpg';
      const filename=`photos/OURS-${String(i+1).padStart(5,'0')}.${ext}`;
      await writer.add(filename,new zip.BlobReader(blob));
      manifest.photos.push({id:photo.id,type:blob.type,filename,size:blob.size});
    }
    if (!selection) await writer.add('ours.json',new zip.TextReader(JSON.stringify(manifest)));
    return {blob:await writer.close(),count:photos.length};
  }

  async function restoreFile(file, confirmRestore) {
    async function commit(validated, exportedAt) {
      const summary = {
        exportedAt, photos: validated.photos.length,
        memories: JSON.parse(validated.records['ours-memories-v1'] || '[]').length,
        events: JSON.parse(validated.records['ours-events-v1'] || '[]').length,
      };
      if (confirmRestore && !await confirmRestore(summary)) return false;
      await restoreValidated(validated);
      return true;
    }
    if (!file.name.toLowerCase().endsWith('.zip')) {
      if (file.size>LIMITS.backupBytes) throw new Error('JSON 文件过大，请使用 ZIP 备份。');
      const data = JSON.parse(await file.text());
      return commit(validatePayload(data), data.exportedAt);
    }
    const zip=await zipper();
    const reader=new zip.ZipReader(new zip.BlobReader(file),{useWebWorkers:false,checkSignature:true});
    try {
      const entries=await reader.getEntries();
      const index=new Map(entries.map(entry=>[entry.filename,entry]));
      const meta=index.get('ours.json');
      if (!meta || meta.compressionMethod!==0 || meta.uncompressedSize>LIMITS.recordsBytes)
        throw new Error('请选择 OURS 完整备份，照片下载包不能恢复记录。');
      const manifest=JSON.parse(await meta.getData(new zip.TextWriter(),{checkSignature:true}));
      if(!Array.isArray(manifest.photos) || entries.length!==manifest.photos.length+1) throw new Error('备份不完整。');
      const validated=validatePayload({...manifest,photos:{}});
      const ids=new Set(), filenames=new Set();
      for(const {id,type,filename,size} of manifest.photos) {
        const entry=index.get(filename);
        if(typeof id!=='string'||!id||id.length>140||ids.has(id)||filenames.has(filename)||filename==='ours.json'||!entry||entry.compressionMethod!==0||
          entry.uncompressedSize!==size||size>LIMITS.photoBytes||!/^image\/[a-z0-9.+-]+$/i.test(type))
          throw new Error('备份中的照片清单有误。');
        const blob=await entry.getData(new zip.BlobWriter(type),{checkSignature:true});
        if(blob.size!==size) throw new Error('备份照片不完整。');
        ids.add(id);
        filenames.add(filename);
        validated.photos.push({id,blob});
      }
      const profile=JSON.parse(validated.records['ours-profile-v1']||'{}');
      if(profile?.photoId && !ids.has(profile.photoId))throw new Error('备份缺少封面照片，未导入。');
      for(const m of JSON.parse(validated.records['ours-memories-v1']||'[]')) {
        if ([m.photoId,...(m.photoIds||[])].some(id=>id&&!ids.has(id))) throw new Error('备份缺少照片。');
      }
      return await commit(validated, manifest.exportedAt);
    } finally {await reader.close();}
  }

  function markBackupExported(byteSize = 0) {
    return setJSON('ours-backup-meta-v1', {
      lastExportedAt: new Date().toISOString(),
      lastExportBytes: Math.max(0, Number(byteSize) || 0),
    });
  }

  function migrate() {
    const current = Number(window.OURS_DEVICE.getItem(SCHEMA_KEY) || 0);
    if (current < SCHEMA_VERSION) window.OURS_DEVICE.setItem(SCHEMA_KEY, String(SCHEMA_VERSION));
    return { from: current, to: SCHEMA_VERSION };
  }

  window.OURS_STORE = {
    getJSON, setJSON, putPhoto, getPhoto, deletePhoto, listPhotos, listPhotoIds, photoBytes,
    exportData, importData, archive, restoreFile, markBackupExported, migrate, SCHEMA_VERSION,
  };
})();
