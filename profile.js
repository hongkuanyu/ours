(() => {
  const PROFILE_KEY='ours-profile-v1';
  const defaults=window.OURS_CONFIG;
  const initialProfile={myName:defaults.myName,herName:defaults.herName,relationshipStart:'',
    birthdayMonth:null,birthdayDay:null,birthdayYear:null};
  window.OURS_INITIAL_RECORDS = { [PROFILE_KEY]: initialProfile, 'ours-events-v1': [] };
  function refreshProfile(){
    const saved=window.OURS_STORE.getJSON(PROFILE_KEY,null)||{};
    const p={...initialProfile,...saved};
    defaults.myName=p.myName;
    defaults.herName=p.herName;
    defaults.coupleLabel=p.myName+' × '+p.herName;
    defaults.relationshipStart=p.relationshipStart||'';
    defaults.birthday={month:p.birthdayMonth,day:p.birthdayDay,year:p.birthdayYear};
  }
  // Keep the original member's birthday keys, even when the other device edits.
  const sections=[
    ['myName'],['herName'],['relationshipStart'],['birthdayMonth','birthdayDay','birthdayYear'],
    ['ownerBirthdayMonth','ownerBirthdayDay','ownerBirthdayYear'],['favoriteColor'],['photoId'],['heroCaption']
  ];
  function birthdays(p) {
    return ['owner','member'].map(role=>{
      const key=role==='owner'?'ownerBirthday':'birthday';
      return {role,id:role==='owner'?'birthday-owner':'birthday',title:window.OURS_NAMES.name(role)+'的生日',
        month:p[key+'Month'],day:p[key+'Day'],year:p[key+'Year']};
    }).filter(b=>b.month && b.day);
  }
  function merge(base,local,remote,prefer=''){
    if(!local || !remote || Array.isArray(local) || Array.isArray(remote))return null;
    const merged={...local,...remote};
    for(const fields of sections){
      const group=p=>JSON.stringify(fields.map(k=>p?.[k] || initialProfile[k] || null));
      const a=group(local), b=group(remote), old=group(base);
      if(a===b || a===old)continue;
      if(b!==old && !prefer)return null;
      if(b===old || prefer==='local')for(const k of fields)merged[k]=local[k];
    }
    merged.updatedAt=[local.updatedAt,remote.updatedAt].filter(Boolean).sort().pop();
    return merged;
  }
  window.OURS_PROFILE={birthdays,merge};
  refreshProfile();
  document.addEventListener('ours:data-changed',event=>{
    if(['cloud','profile'].includes(event.detail?.source)){
      refreshProfile();
      window.OURS_APP?.updateDates();
    }
  });
})();
// Keep the profile's two original storage slots stable on both devices.
window.OURS_NAMES = (() => {
  const role = () => window.OURS_CLOUD?.getAuth()?.couple?.role || 'owner';
  const name = who => {
    const pair = window.OURS_STORE.getJSON('ours-profile-v1', {}) || {};
    const key = who === 'member' ? 'herName' : 'myName';
    if (!pair[key] || pair.myName===pair.herName || (pair.myName==='我' && pair.herName==='对方')) return who===role()?'我':'对方';
    return String(pair[key]).trim();
  };
  return { name, role, self:(who=role())=>name(who),
    other:(who=role())=>name(who==='member'?'owner':'member'),
    visibility:()=>window.OURS_CLOUD?.getAuth()?.syncEnabled
      ? '保存后会同步到双人空间' : '当前保存在本机，开启同步后双方可见' };
})();
