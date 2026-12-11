(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s);};
var S={tok:'',uid:'',st:null,cur:null,busy:0};

function el(t,c,x){var n=document.createElement(t);if(c)n.className=c;if(x!=null)n.textContent=x;return n;}
function hue(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))%360;return h;}
function ava(node,seed,text){node.classList.add('ava');node.style.setProperty('--h',hue(seed));node.textContent=text;return node;}
function pad(n){return String(n).length<2?'0'+n:String(n);}
function fmtTime(ts){var d=new Date(ts);return pad(d.getHours())+':'+pad(d.getMinutes());}
function dayKey(ts){var d=new Date(ts);return d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();}
function fmtDay(ts){
  var d=new Date(ts),n=new Date();
  var t0=new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime();
  var t1=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
  var diff=Math.round((t0-t1)/86400000);
  if(diff===0)return '今天';
  if(diff===1)return '昨天';
  if(diff>1&&diff<7)return '星期'+'日一二三四五六'[d.getDay()];
  return (d.getMonth()+1)+'月'+d.getDate()+'日';
}

function api(path,opt){
  opt=opt||{};
  var init={method:opt.body?'POST':'GET',headers:{'content-type':'application/json'}};
  if(S.tok)init.headers.authorization='Bearer '+S.tok;
  if(opt.body)init.body=JSON.stringify(opt.body);
  return fetch(path,init).then(function(r){
    return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok||j.error){var e=new Error(j.error||('请求失败 '+r.status));e.status=r.status;throw e;}
      return j;
    });
  });
}

var toastTimer=null;
function toast(m,k){var t=$('#toast');t.textContent=m;t.className='toast show '+(k||'');clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.className='toast';},2600);}

/* ---------- 登录 ---------- */
function fillFromUrl(){
  var q=new URLSearchParams(location.search);
  var inv=q.get('invite'),ph=q.get('phone'),cd=q.get('code');
  if(inv)$('#invite').value=inv;
  if(ph)$('#phone').value=ph;
  if(cd)$('#code').value=cd;
  return !!(inv&&ph&&cd&&/^1\d{10}$/.test(ph)&&cd.length===6);
}
function showLogin(){
  $('#app').hidden=true;$('#login').hidden=false;
  var b=$('#dologin');b.disabled=false;b.textContent='进入';
}
function login(){
  var invite=$('#invite').value.trim(),phone=$('#phone').value.trim(),code=$('#code').value.trim();
  var err=$('#lerr');err.textContent='';
  if(!/^1\d{10}$/.test(phone)){err.textContent='手机号要 11 位、1 开头';return;}
  if(code.length!==6){err.textContent='验证码随便填 6 位';return;}
  var b=$('#dologin');b.disabled=true;b.textContent='进入中…';
  api('/api/login',{body:{invite:invite,phone:phone,code:code}}).then(function(j){
    S.tok=j.token;S.uid=j.userId;
    try{localStorage.setItem('aistar.tok',S.tok);}catch(e){}
    return refresh();
  }).catch(function(e){
    err.textContent=e.message||'登录失败';
    err.classList.add('shake');setTimeout(function(){err.classList.remove('shake');},420);
  }).then(function(){b.disabled=false;b.textContent='进入';});
}
function logout(){
  S.tok='';S.uid='';S.st=null;S.cur=null;
  try{localStorage.removeItem('aistar.tok');}catch(e){}
  $('#msgs').textContent='';$('#ctitle').textContent='选一个会话';$('#cmeta').textContent='';
  $('#aiChips').textContent='';
  $('#app').classList.remove('chatting');
  showLogin();
}
function refresh(){
  return api('/api/state').then(function(st){
    S.st=st;S.uid=st.me.id;
    $('#login').hidden=true;$('#app').hidden=false;
    $('#mename').textContent=st.me.name;
    var a=$('#meAva');a.textContent=st.me.name.slice(0,1);a.style.setProperty('--h',hue(st.me.id));
    var ok=st.convs.some(function(c){return c.id===S.cur;});
    if(!ok)S.cur=st.convs.length?st.convs[0].id:null;
    renderConvs();renderChat();
    var d=$('#dir');if(d&&!d.hidden)renderDir();
    return st;
  });
}

/* ---------- 数据小工具 ---------- */
function isAi(id){return !!(S.st&&S.st.ais[id]);}
function nameOf(id){
  var st=S.st;if(!st)return '?';
  if(st.users[id])return st.users[id].name;
  if(st.ais[id])return st.ais[id].name;
  return '?';
}
function aiIds(c){return c.members.filter(isAi);}
function lastOf(cid){var a=(S.st.msgs[cid]||[]);return a.length?a[a.length-1]:null;}
function convById(id){return S.st.convs.filter(function(c){return c.id===id;})[0]||null;}
function preview(c,m){
  var s=(c.type==='group'?nameOf(m.from)+'：':'')+(m.text||'');
  return s.length>36?s.slice(0,36)+'…':s;
}

/* ---------- 会话列表 ---------- */
function renderConvs(){
  var box=$('#convs');box.textContent='';
  var convs=S.st.convs.slice().sort(function(a,b){
    var la=lastOf(a.id),lb=lastOf(b.id);
    return ((lb&&lb.ts)||0)-((la&&la.ts)||0);
  });
  convs.forEach(function(c){
    var row=el('button','cv'+(c.id===S.cur?' on':''));row.type='button';
    var a=el('div');
    if(c.type==='group'){ava(a,'group','群');a.classList.add('grp');}
    else{var aid=aiIds(c)[0]||c.members[0];ava(a,aid,nameOf(aid).slice(0,1));}
    row.appendChild(a);
    var body=el('div','cvb');
    var top=el('div','cvtop');
    top.appendChild(el('b','cvt',c.type==='dm'?nameOf(c.members.filter(isAi)[0]||c.members[0]):c.title));
    var m=lastOf(c.id);
    if(m)top.appendChild(el('span','cvts',fmtTime(m.ts)));
    body.appendChild(top);
    var bot=el('div','cvbot');
    if(m)bot.appendChild(el('span','cvp',preview(c,m)));
    var n=aiIds(c).length;
    if(n)bot.appendChild(el('span','cvchip',n+' 个 AI'));
    body.appendChild(bot);
    row.appendChild(body);
    row.addEventListener('click',function(){openConv(c.id);});
    box.appendChild(row);
  });
  if(!convs.length)box.appendChild(el('div','empty-list','还没有会话'));
}
function openConv(id){
  var wasChatting=$('#app').classList.contains('chatting');
  S.cur=id;
  $('#app').classList.add('chatting');
  if(!wasChatting)history.pushState({chat:1},'');
  if(TAB!=='msg')setTab('msg');
  renderConvs();renderChat();
}

/* ---------- 消息 ---------- */
function scrollBottom(){var m=$('#msgs');m.scrollTop=m.scrollHeight;}
function emptyChat(c){
  var w=el('div','empty-chat');
  w.innerHTML='<svg viewBox="0 0 64 64" width="54" height="54" fill="none" stroke="#4d8cff" stroke-opacity=".55" stroke-width="2"><circle cx="32" cy="30" r="13"/><ellipse cx="32" cy="33" rx="25" ry="8"/><circle cx="52" cy="16" r="2" fill="#8a5cff" stroke="none"/><circle cx="12" cy="44" r="1.6" fill="#2fe0a4" stroke="none"/></svg>';
  var d=el('div',null,c.type==='group'?'群里还很安静。':'说第一句话吧。');
  w.appendChild(d);
  if(c.type==='group'){var g=el('div',null,'在群里 @'+aiIds(c).map(function(id){return nameOf(id);}).join(' 或 ')+' 它才会开口');g.style.color='#7d8aa5';g.style.fontSize='12px';w.appendChild(g);}
  return w;
}
function closeMsgMenu(){var m=document.getElementById("msgmenu");if(m)m.hidden=true;}
function msgMenu(text,x,y){
  var m=document.getElementById("msgmenu");
  if(!m){m=el("div","msgmenu");m.id="msgmenu";document.body.appendChild(m);
    document.addEventListener("click",function(e){if(!m.hidden&&!m.contains(e.target))closeMsgMenu();});}
  m.textContent="";
  var copy=el("button","mm","复制这段");copy.type="button";
  copy.addEventListener("click",function(){
    var done=function(){toast("已复制");closeMsgMenu();};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(text).then(done).catch(function(){toast("复制失败","bad");});
    else toast("这个浏览器不支持复制","bad");
  });
  var cancel=el("button","mm","取消");cancel.type="button";cancel.addEventListener("click",closeMsgMenu);
  m.appendChild(copy);m.appendChild(cancel);
  m.style.left=Math.max(10,Math.min(x,window.innerWidth-152))+"px";
  m.style.top=Math.min(y,window.innerHeight-108)+"px";
  m.hidden=false;
}
function longPress(node,cb){
  var t=null,sx=0,sy=0;
  node.addEventListener("pointerdown",function(e){
    sx=e.clientX;sy=e.clientY;
    t=setTimeout(function(){t=null;if(navigator.vibrate)navigator.vibrate(8);cb(e);},420);
  });
  node.addEventListener("pointermove",function(e){if(t&&(Math.abs(e.clientX-sx)>12||Math.abs(e.clientY-sy)>12)){clearTimeout(t);t=null;}});
  ["pointerup","pointercancel","pointerleave"].forEach(function(k){node.addEventListener(k,function(){if(t){clearTimeout(t);t=null;}});});
}
function bubble(m,c,grouped){
  var mine=m.from===S.uid;
  var w=el('div','m'+(mine?' self':'')+(grouped?' g':''));
  if(!mine){var a=el('div');ava(a,m.from,nameOf(m.from).slice(0,1));a.classList.add('sm');w.appendChild(a);}
  var stack=el('div','stack');
  if(!mine&&!grouped){
    var who=el('div','who',nameOf(m.from));
    if(isAi(m.from)){
      var ai=S.st.ais[m.from];
      who.appendChild(el('span','bdg ai','AI'));
      var ow=S.st.users[ai.ownerId];
      if(ow)who.appendChild(el('span','bdg owner',ow.name+'的'));
      if(!ai.hasKey)who.appendChild(el('span','bdg demo','演示'));
    }
    stack.appendChild(who);
  }
  var b=el('div','b '+(mine?'me':(isAi(m.from)?'ai':'them')));
  b.appendChild(el('div','bt',m.text));
  b.appendChild(el('div','tm',fmtTime(m.ts)));
  if(m.usage)b.appendChild(el('div','mu',m.usage.model+' · '+(m.usage['in']+m.usage.out)+' tokens'+(typeof m.usage.cost==='number'?' ≈¥'+m.usage.cost.toFixed(4):'')));
  longPress(b,function(e){msgMenu(m.text,e.clientX,e.clientY);});
  b.addEventListener('contextmenu',function(e){e.preventDefault();msgMenu(m.text,e.clientX,e.clientY);});
  stack.appendChild(b);
  w.appendChild(stack);
  return w;
}
function typingNode(c){
  var w=el('div','m g typing');
  var a=el('div');ava(a,aiIds(c)[0]||'ai','…');a.classList.add('sm');w.appendChild(a);
  var stack=el('div','stack');
  var b=el('div','b '+(aiIds(c).length?'ai':'them'));
  var dots=el('div','dots');dots.appendChild(el('i'));dots.appendChild(el('i'));dots.appendChild(el('i'));
  b.appendChild(dots);stack.appendChild(b);w.appendChild(stack);
  return w;
}
function renderChat(){
  var msgs=$('#msgs');msgs.textContent='';
  var chips=$('#aiChips');chips.textContent='';
  var mt=$('#mention');mt.hidden=true;
  var c=convById(S.cur);
  if(!c){$('#ctitle').textContent='选一个会话';$('#cmeta').textContent='';return;}
  var ais=aiIds(c).map(function(id){return S.st.ais[id];}).filter(Boolean);
  $('#ctitle').textContent=c.type==='dm'?(ais[0]?ais[0].name:c.title):c.title;
  var demo=ais.some(function(a){return !a.hasKey;});
  var mutedN=ais.filter(function(a){return modeOf(c,a.id)==='silent';}).length;
  $('#cmeta').textContent=c.members.length+' 位成员 · '+ais.length+' 个 AI'+(demo?' · 演示模式':'')+(mutedN&&c.type==='group'?' · '+mutedN+' 个静音':'');
  ais.forEach(function(a){
    var b=el('button','chip',a.name);b.type='button';b.title='打开 '+a.name+' 的设置与记忆';
    b.addEventListener('click',function(){openSheet(a.id);});
    chips.appendChild(b);
  });
  mt.hidden=c.type!=='group';
  var arr=(S.st.msgs[c.id]||[]);
  var lastDay='',prev=null;
  arr.forEach(function(m){
    var dk=dayKey(m.ts);
    if(dk!==lastDay){msgs.appendChild(el('div','day',fmtDay(m.ts)));lastDay=dk;prev=null;}
    var grouped=!!prev&&m.ts-prev.ts<180000&&prev.type===m.type;
    msgs.appendChild(bubble(m,c,grouped));
    prev=m;
  });
  if(!arr.length)msgs.appendChild(emptyChat(c));
  requestAnimationFrame(scrollBottom);
}

/* ---------- 发送 ---------- */
function grow(){
  var t=$('#input');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,132)+'px';
}
function send(){
  var c=convById(S.cur);if(!c)return;
  var input=$('#input');
  var text=input.value.trim();if(!text)return;
  input.value='';grow();
  if(c.type==='group'){
    var hit=aiIds(c).filter(function(id){return text.indexOf('@'+nameOf(id))>=0&&modeOf(c,id)==='silent';});
    if(hit.length)toast(nameOf(hit[0])+' 在这个群被静音了，它不会开口（主人可以解开）');
  }
  var mine={id:'tmp-'+Date.now(),from:S.uid,type:'user',text:text,ts:Date.now()};
  (S.st.msgs[c.id]=S.st.msgs[c.id]||[]).push(mine);
  renderConvs();renderChat();
  var aiCount=aiIds(c).length;
  var willReply=aiCount>0&&(c.type==='dm'||aiIds(c).some(function(id){return text.indexOf('@'+nameOf(id))>=0&&modeOf(c,id)!=='silent';}));
  var ty=null;
  if(willReply){ty=typingNode(c);$('#msgs').appendChild(ty);scrollBottom();}
  S.busy++;$('#send').disabled=true;
  api('/api/send',{body:{convId:c.id,text:text}}).then(function(j){
    var arr=S.st.msgs[c.id];
    for(var i=0;i<arr.length;i++){if(arr[i].id===mine.id){arr[i]=j.msg;break;}}
    (j.replies||[]).forEach(function(r){arr.push(r);});
  }).catch(function(e){
    var arr=S.st.msgs[c.id];
    for(var i=0;i<arr.length;i++){if(arr[i].id===mine.id){arr.splice(i,1);break;}}
    input.value=text;grow();
    toast(e.message||'发送失败','bad');
  }).then(function(){
    S.busy--;$('#send').disabled=S.busy>0;
    if(ty&&ty.parentNode)ty.parentNode.removeChild(ty);
    renderConvs();renderChat();
  });
}

/* ---------- 设置面板 ---------- */
var sheetAi=null;
function showSheet(){
  $('#sheet').hidden=false;document.body.style.overflow='hidden';
  if(!history.state||!history.state.sheet)history.pushState({sheet:1},'');
}
var sheetClosing=false;
function hideSheet(fromPop){
  if(!$('#sheet').hidden){$('#sheet').hidden=true;document.body.style.overflow='';sheetAi=null;}
  if(!fromPop&&history.state&&history.state.sheet){
    // 自己关面板时历史里退掉 {sheet:1}，这会产生一次 popstate；
    // 若不标记出来，下面的 popstate 处理器会把聊天页一起关掉（手机上表现就是被顶回列表页）。
    sheetClosing=true;history.back();
    setTimeout(function(){sheetClosing=false;},500);
  }
}
window.addEventListener('popstate',function(){
  if(sheetClosing){sheetClosing=false;return;}
  if(!$('#sheet').hidden){hideSheet(true);return;}
  $('#app').classList.remove('chatting');
});
function fld(label,node){var w=el('label','fld');w.appendChild(el('span',null,label));w.appendChild(node);return w;}
function input(attrs){
  var n=document.createElement('input');
  Object.keys(attrs||{}).forEach(function(k){n.setAttribute(k,attrs[k]);});
  return n;
}
function ta(attrs,value){var n=document.createElement('textarea');Object.keys(attrs||{}).forEach(function(k){n.setAttribute(k,attrs[k]);});n.value=value||'';return n;}
function memCard(m,editable,aiId){
  var card=el('div','mcard');
  card.appendChild(el('span','mk',m.key||'记忆'));
  card.appendChild(el('span','mv',m.value||''));
  card.appendChild(el('span','ms '+(m.scope==='private'?'priv':'grp'),m.scope==='private'?'私密':'群内可用'));
  if(editable){
    var e=el('button','del','改');e.type='button';e.title='改掉这条的内容';
    e.addEventListener('click',function(){
      var v=window.prompt('改掉这条记忆：',m.value||'');
      if(v===null)return;
      api('/api/memory',{body:{aiId:aiId,id:m.id,value:v}}).then(function(j){
        S.st.memories[aiId]=j.memories;toast('已更新');openSheet(aiId);
      }).catch(function(err){toast(err.message,'bad');});
    });
    card.appendChild(e);
    var d=el('button','del','✕');d.type='button';d.title='删掉这条';
    d.addEventListener('click',function(){
      api('/api/memory/delete',{body:{aiId:aiId,memId:m.id}}).then(function(j){
        S.st.memories[aiId]=j.memories;toast('已删除');openSheet(aiId);
      }).catch(function(e){toast(e.message,'bad');});
    });
    card.appendChild(d);
  }
  return card;
}
function tgl(label,key,defOn){
  var w=el("label","tgl");
  var sp=el("span",null,label);w.appendChild(sp);
  var i=document.createElement("input");i.type="checkbox";
  i.checked=getLS(key,defOn?"1":"0")==="1";
  i.addEventListener("change",function(){setLS(key,i.checked?"1":"0");toast(i.checked?"已开启":"已关闭");});
  w.appendChild(i);return w;
}

function sw(label,field,on,aiId){
  var w=el("label","tgl");
  w.appendChild(el("span",null,label));
  var i=document.createElement("input");i.type="checkbox";i.checked=!!on;
  i.addEventListener("change",function(){
    var o={aiId:aiId};o[field]=i.checked;
    api("/api/ai",{body:o}).then(function(j){
      S.st.ais[aiId]=j.ai;toast(i.checked?"已允许":"已关闭");
    }).catch(function(e){i.checked=!i.checked;toast(e.message||"改不了","bad");});
  });
  w.appendChild(i);return w;
}

function openSheet(aiId){
  var ai=S.st.ais[aiId];if(!ai)return;
  sheetAi=aiId;
  var mine=ai.ownerId===S.uid;
  $('#stitle').textContent=ai.name+' · '+(mine?'你的 AI':'别人的 AI');
  var body=$('#sbody');body.textContent='';
  var head=el('div','aihead');
  var a=el('div');ava(a,ai.id,ai.name.slice(0,1));head.appendChild(a);
  var info=el('div','aiinfo');
  info.appendChild(el('b','ain',ai.name));
  info.appendChild(el('div','ait',ai.tagline||''));
  var stat=el('div','aistat');
  stat.appendChild(el('span','pill '+(ai.hasKey?'ok':'warn'),ai.hasKey?'已配置模型 Key':'演示模式 · 未配 Key'));
  info.appendChild(stat);head.appendChild(info);body.appendChild(head);

  if(mine){
    body.appendChild(el('h4','sec','身份'));
    var nName=input({id:'sName',placeholder:'名字'});nName.value=ai.name||'';body.appendChild(fld('名字',nName));
    var nTag=input({id:'sTag',placeholder:'一句话，像签名'});nTag.value=ai.tagline||'';body.appendChild(fld('一句话',nTag));
    var nPer=ta({id:'sPer',placeholder:'它怎么说话'},ai.persona||'');body.appendChild(fld('人格',nPer));
    body.appendChild(el('h4','sec','模型'));
    var row=el('div','cfgrow');
    var nMod=input({id:'sModel',placeholder:'deepseek-chat'});nMod.value=ai.model||'';
    var nProv=input({id:'sProv',placeholder:'https://api.deepseek.com/v1'});nProv.value=ai.provider||'';
    row.appendChild(fld('模型',nMod));row.appendChild(fld('接口地址',nProv));
    body.appendChild(row);
    var nKey=input({id:'sKey',type:'password',placeholder:ai.hasKey?'sk-… 留空表示不修改':'sk-… 粘进来就能真跑'});
    body.appendChild(fld('API Key（保存在服务端，AES-256-GCM 加密）',nKey));
    var act=el('div','actions');
    var save=el('button','btn primary','保存');save.type='button';
    save.addEventListener('click',function(){
      var p={aiId:ai.id,name:nName.value.trim()||ai.name,tagline:nTag.value.trim(),persona:nPer.value.trim(),model:nMod.value.trim(),provider:nProv.value.trim()};
      var k=nKey.value.trim();if(k)p.apiKey=k;
      save.disabled=true;save.textContent='保存中…';
      api('/api/ai',{body:p}).then(function(){return refresh();}).then(function(){toast('已保存');openSheet(ai.id);})
      .catch(function(e){toast(e.message,'bad');save.disabled=false;save.textContent='保存';});
    });
    act.appendChild(save);
    if(ai.hasKey){
      var clr=el('button','btn ghost','清除 Key');clr.type='button';
      clr.addEventListener('click',function(){
        api('/api/ai',{body:{aiId:ai.id,clearKey:true}}).then(function(){return refresh();}).then(function(){toast('Key 已清除');openSheet(ai.id);})
        .catch(function(e){toast(e.message,'bad');});
      });
      act.appendChild(clr);
    }
    body.appendChild(act);
  }else{
    body.appendChild(el('p','note','这是 '+nameOf(ai.ownerId)+' 的 AI。你能看到它在群里能用的记忆，但不能改。'));
  }

  body.appendChild(el('h4','sec','记忆卡 · 它记得的事'));
  var memos=(S.st.memories[aiId]||[]).filter(function(m){return mine||m.scope!=='private';});
  if(!memos.length)body.appendChild(el('p','note','还没有记忆卡。'));
  memos.forEach(function(m){body.appendChild(memCard(m,mine,aiId));});

  if(mine){
    var priv=memos.filter(function(m){return m.scope==='private';}).length;
    body.appendChild(el('p','note','AI 对你的了解：共 '+memos.length+' 条，其中私密 '+priv+' 条（私密只在私聊里用，群里不出现）。逐条可改可删。'));
    var ex=el('button','btn ghost','导出记忆（JSON）');ex.type='button';
    ex.addEventListener('click',function(){
      var blob=new Blob([JSON.stringify({ai:ai.name,exported:new Date().toISOString(),memories:memos},null,2)],{type:'application/json'});
      var a2=document.createElement('a');a2.href=URL.createObjectURL(blob);a2.download=(ai.name||'ai')+'-记忆卡.json';a2.click();
      setTimeout(function(){URL.revokeObjectURL(a2.href);},3000);
    });
    body.appendChild(ex);
    var ub=el('p','note','本月：统计中…');body.appendChild(ub);
    api('/api/usage').then(function(u){
      ub.textContent='本月：'+u.msgs+' 条 AI 回复 · '+(u['in']+u.out)+' tokens'+(u.cost?' · ≈¥'+u.cost.toFixed(2):' · 价目表里没有这个模型，只显示 token');
    }).catch(function(){ub.textContent='本月：暂时取不到用量';});

    body.appendChild(el('h4','sec','加一条记忆'));
    var row2=el('div','cfgrow');
    var nKey2=input({id:'nKey',placeholder:'标题，如 咖啡'});
    var nScope=document.createElement('select');
    var o1=document.createElement('option');o1.value='private';o1.textContent='私密 · 只在私聊用';
    var o2=document.createElement('option');o2.value='group';o2.textContent='群内可用';
    nScope.appendChild(o1);nScope.appendChild(o2);
    row2.appendChild(fld('标题',nKey2));row2.appendChild(fld('谁能看到',nScope));
    body.appendChild(row2);
    var nVal=input({id:'nVal',placeholder:'内容，如 只喝冰美式，不加糖'});
    body.appendChild(fld('内容',nVal));
    var add=el('button','btn ghost','添加');add.type='button';
    add.addEventListener('click',function(){
      if(!nVal.value.trim()){toast('内容不能为空','bad');return;}
      api('/api/memory',{body:{aiId:ai.id,key:nKey2.value.trim()||'记忆',value:nVal.value.trim(),scope:nScope.value}})
      .then(function(j){S.st.memories[aiId]=j.memories;toast('已记住');openSheet(ai.id);})
      .catch(function(e){toast(e.message,'bad');});
    });
    body.appendChild(add);
    body.appendChild(el('h4','sec','把以前的记忆搬过来'));
    body.appendChild(el('p','note','可以直接选 ChatGPT / Claude / DeepSeek 导出的 .json，或者任意 .txt / .md。文件只在你的手机上拆开读取，只有下面这段文字会在点「提炼」时上传。'));
    var fin=document.createElement('input');
    fin.type='file';fin.accept='.json,.jsonl,.txt,.md,application/json,text/plain';fin.className='filein';
    var finWrap=fld('选文件',fin);
    body.appendChild(finWrap);
    var stat=el('p','note','');
    body.appendChild(stat);
    body.appendChild(el('p','note','或者直接粘一段对话：'));
    var imp=ta({id:'impText',placeholder:'把以前的对话粘在这里'},'');
    body.appendChild(imp);
    fin.addEventListener('change',function(){
      var f=fin.files&&fin.files[0];
      if(!f)return;
      if(f.size>8*1024*1024){toast('文件太大（超过 8MB），先截一部分再导','bad');return;}
      stat.textContent='正在读…';
      var fr=new FileReader();
      fr.onload=function(){
        try{
          var parsed=parseExport(fr.result);
          imp.value=parsed.text;
          stat.textContent='读到 '+parsed.convs+' 段对话 · '+parsed.msgs+' 条你的发言 · 约 '+Math.round(parsed.text.length/100)/10+' 千字'+(parsed.trimmed?'（太多，只取了最近的 4 万字）':'');
        }catch(e){stat.textContent='这个文件读不出来，换个格式试试';}
      };
      fr.onerror=function(){stat.textContent='文件读取失败';};
      fr.readAsText(f);
    });
    var btnImp=el('button','btn ghost','提炼');btnImp.type='button';
    var picks=el('div');picks.style.marginTop='10px';
    btnImp.addEventListener('click',function(){
      var txt=imp.value.trim();
      if(txt.length<20){toast('至少粘一段对话','bad');return;}
      btnImp.disabled=true;btnImp.textContent='读…';picks.textContent='';
      api('/api/memory/import',{body:{aiId:ai.id,text:txt}}).then(function(j){
        btnImp.disabled=false;btnImp.textContent='提炼';
        if(!j.cards||!j.cards.length){toast(j.skipped?'这 '+j.skipped+' 条它都已经记得了':'没提炼出东西，换一段试试',j.skipped?'':'bad');return;}
        picks.appendChild(el('p','note',(j.source==='model'?'用模型':'本地规则')+'提炼出 '+j.cards.length+' 条'+(j.skipped?'（另有 '+j.skipped+' 条它已经记得了）':'')+'，勾选后保存：'));
        var boxes=[];
        j.cards.forEach(function(cd){
          var lab=el('label','pick');
          var cb=document.createElement('input');cb.type='checkbox';cb.checked=true;
          var txt2=el('span',null,(cd.key?cd.key+'：':'')+cd.value+'　['+(cd.scope==='private'?'私密':'群内可用')+']');
          lab.appendChild(cb);lab.appendChild(txt2);picks.appendChild(lab);
          boxes.push({cb:cb,card:cd});
        });
        var saveSel=el('button','btn primary','保存选中的');saveSel.type='button';
        saveSel.addEventListener('click',function(){
          var list=boxes.filter(function(b){return b.cb.checked;}).map(function(b){return b.card;});
          if(!list.length){toast('一条都没勾','bad');return;}
          saveSel.disabled=true;saveSel.textContent='保存中…';
          var chain=Promise.resolve();
          list.forEach(function(cd){
            chain=chain.then(function(){return api('/api/memory',{body:{aiId:ai.id,key:cd.key||'记忆',value:cd.value,scope:cd.scope||'private'}});});
          });
          chain.then(function(){return refresh();}).then(function(){toast('已保存 '+list.length+' 条');openSheet(ai.id);})
          .catch(function(e){toast(e.message,'bad');saveSel.disabled=false;saveSel.textContent='保存选中的';});
        });
        picks.appendChild(saveSel);
      }).catch(function(e){btnImp.disabled=false;btnImp.textContent='提炼';toast(e.message,'bad');});
    });
    body.appendChild(btnImp);body.appendChild(picks);
    body.appendChild(el("h4","sec","外观"));
    var bgs=[["","极夜"],["nebula","星云"],["ink","墨绿"],["eclipse","日蚀"],["sand","暖砂"]];
    var bgRow=el("div","chips2");
    bgs.forEach(function(p){
      var on=getLS("aistar.bg","")===p[0];
      var b=el("button","chip2"+(on?" on":""),p[1]);b.type="button";
      b.addEventListener("click",function(){setLS("aistar.bg",p[0]);applyBg();openSheet(ai.id);});
      bgRow.appendChild(b);
    });
    body.appendChild(bgRow);
    body.appendChild(tgl("跳过入场动画","aistar.skipIntro",false));
    if(IS_TOUCH)body.appendChild(tgl("触屏光效","aistar.fx",true));
    if(mine){
      body.appendChild(el("h4","sec","别人能对它做什么"));
      body.appendChild(sw("允许别人把它拉进群","allowInvite",ai.allowInvite!==false,ai.id));
      body.appendChild(sw("允许别人直接找它私聊","allowDm",ai.allowDm===true,ai.id));
      body.appendChild(el("p","dirtip","关掉之后别人发起会被拦成一个请求，堆在你通讯录顶部，同意才会生效。"));
    }
    var quit=el("button","btn ghost","退出登录");quit.type="button";
    quit.style.marginTop='28px';
    quit.addEventListener('click',function(){hideSheet();setTimeout(logout,180);});
    body.appendChild(quit);
  }
  showSheet();
  body.scrollTop=0;
}

/* ---------- 旧对话导出解析（本地，不上传） ---------- */
function collectUserMsgs(data,bag){
  if(!data)return;
  if(Array.isArray(data)){for(var i=0;i<data.length;i++)collectUserMsgs(data[i],bag);return;}
  if(typeof data!=='object')return;
  if(data.mapping&&typeof data.mapping==='object'){
    Object.keys(data.mapping).forEach(function(k){
      var node=data.mapping[k]||{},m=node.message;
      if(!m||!m.author)return;
      if(m.author.role!=='user')return;
      var c=m.content||{},t='';
      if(Array.isArray(c.parts))t=c.parts.filter(function(x){return typeof x==='string';}).join(' ');
      else if(typeof c.text==='string')t=c.text;
      if(t&&t.trim())bag.texts.push(t);
    });
    bag.convs++;
    return;
  }
  var arr=data.chat_messages||data.messages||data.msgs;
  if(Array.isArray(arr)){
    arr.forEach(function(m){
      if(!m)return;
      var role=m.sender||m.role||'',t=m.text||m.content||'';
      if(Array.isArray(t))t=t.map(function(x){return typeof x==='string'?x:(x&&x.text)||'';}).join(' ');
      if(typeof t!=='string')return;
      if((role==='human'||role==='user')&&t.trim())bag.texts.push(t);
    });
    bag.convs++;
    return;
  }
  ['conversations','chats','sessions','data','items'].forEach(function(k){
    if(data[k])collectUserMsgs(data[k],bag);
  });
}
function parseExport(raw){
  var s=String(raw||''),texts=[],convs=0,json=null;
  if(/^\s*[\[{]/.test(s)&&s.length<8000000){try{json=JSON.parse(s);}catch(e){json=null;}}
  if(json){var bag={texts:[],convs:0};collectUserMsgs(json,bag);texts=bag.texts;convs=bag.convs;}
  if(!texts.length){
    var lines=s.split(/\r?\n/),jl=[];
    for(var i=0;i<lines.length;i++){
      var L=lines[i].trim();
      if(!L||L.charAt(0)!=='{')continue;
      try{
        var o=JSON.parse(L),role=o.role||o.sender||'',t=o.content||o.text||'';
        if(Array.isArray(t))t=t.join(' ');
        if(typeof t==='string'&&(role==='user'||role==='human'))jl.push(t);
      }catch(e){}
    }
    if(jl.length){texts=jl;convs=1;}
    else{
      var ln=s.split(/\r?\n/).filter(function(x){return x.trim().length>3;});
      var mine=ln.filter(function(x){return /^\s*(我|用户|user|human|Human)\s*[:：]/.test(x);});
      texts=mine.length?mine:ln;
      convs=1;
    }
  }
  var seen={},clean=[];
  texts.forEach(function(t){
    t=String(t).replace(/\s+/g,' ').trim();
    if(t.length<4||t.length>400)return;
    var k=t.slice(0,30);
    if(seen[k])return;
    seen[k]=1;clean.push(t);
  });
  var CAP=40000,total=clean.join('\n').length,joined='';
  if(total<=CAP)joined=clean.join('\n');
  else{
    var picked=[],len=0;
    for(var j=clean.length-1;j>=0;j--){
      var t2=clean[j];
      if(len+t2.length>CAP)break;
      picked.unshift(t2);len+=t2.length+1;
    }
    joined=picked.join('\n');
  }
  return {text:joined,convs:convs,msgs:clean.length,trimmed:total>CAP};
}

/* ---------- 通讯录与 @ 选择器 ---------- */
var TAB='msg';
var MODE_LABEL={listening:'旁听',summoned:'只 @ 时',silent:'静音'};
var MODE_HINT={listening:'会一直听着这个群',summoned:'只有被 @ 时才醒',silent:'在这个群静音了'};
function modeOf(c,aiId){return (c&&c.aiMode&&c.aiMode[aiId])||'listening';}
function setTab(t){
  TAB=t;
  $('#tabMsg').classList.toggle('on',t==='msg');
  $('#tabDir').classList.toggle('on',t==='dir');
  $('#convs').hidden=t!=='msg';
  $('#dir').hidden=t!=='dir';
  if(t==='dir')renderDir();else renderConvs();
}
function dmWith(aiId){var c=S.st.convs.filter(function(x){return x.type==='dm'&&x.members.indexOf(aiId)>=0;})[0];return c?c.id:null;}
function convsWith(id){return S.st.convs.filter(function(c){return c.members.indexOf(id)>=0;});}
function groupsWith(id){return S.st.convs.filter(function(c){return c.type==='group'&&c.members.indexOf(id)>=0;});}
function dirRow(seed,text,title,sub,chip,onclick){
  var row=el('button','cv dirrow');row.type='button';
  var a=el('div');ava(a,seed,text);row.appendChild(a);
  var body=el('div','cvb');
  var top=el('div','cvtop');top.appendChild(el('b','cvt',title));body.appendChild(top);
  var bot=el('div','cvbot');
  if(sub)bot.appendChild(el('span','cvp',sub));
  if(chip)bot.appendChild(el('span','cvchip',chip));
  body.appendChild(bot);
  row.appendChild(body);
  if(onclick)row.addEventListener('click',onclick);
  return row;
}
function dirSec(title){var h=el('div','dirsec',title);$('#dir').appendChild(h);}
function renderDir(){
  var box=$('#dir');box.textContent='';
  if(!S.st)return;
  var ais=Object.keys(S.st.ais).map(function(k){return S.st.ais[k];});
  var me=S.st.users[S.uid]||{};
  var mine=ais.filter(function(a){return a.ownerId===S.uid;});
  var reqs=S.st.requests||[];
  if(reqs.length){
    dirSec('待你批准（'+reqs.length+'）');
    reqs.forEach(function(r){
      var ai=S.st.ais[r.aiId]||{};
      var who=S.st.users[r.fromUid]||{};
      var conv=r.convId?convById(r.convId):null;
      var what=r.kind==='invite'?('想把它拉进「'+((conv&&conv.title)||'那个群')+'」'):'想直接找它私聊';
      var row=el('div','reqrow');
      var b=el('div','reqbody');
      b.appendChild(el('b','reqt',(who.name||'有人')+' '+what));
      b.appendChild(el('div','reqs',ai.name||''));
      row.appendChild(b);
      var ok=el('button','minibtn','同意');ok.type='button';
      var no=el('button','minibtn ghost','拒绝');no.type='button';
      function decide(acc){
        api('/api/requests/decide',{body:{id:r.id,accept:acc}}).then(function(){
          toast(acc?'已同意':'已拒绝');refresh();
        }).catch(function(e){toast(e.message||'处理不了','bad');});
      }
      ok.addEventListener('click',function(){decide(true);});
      no.addEventListener('click',function(){decide(false);});
      row.appendChild(ok);row.appendChild(no);
      box.appendChild(row);
    });
  }
  var nts=S.st.notices||[];
  if(nts.length){
    var head=el('div','dirsec','通知');
    var clr=el('button','minibtn ghost','清空');clr.type='button';
    clr.addEventListener('click',function(){api('/api/notices/clear',{body:{}}).then(function(){refresh();});});
    head.appendChild(clr);box.appendChild(head);
    nts.slice(0,3).forEach(function(n){box.appendChild(el('div','ntrow',n.text));});
  }
  dirSec('我的 AI');
  if(!mine.length)box.appendChild(el('div','dirtip','你还没有自己的 AI'));
  mine.forEach(function(a){
    box.appendChild(dirRow(a.id,a.name.slice(0,1),a.name,a.tagline||'','我的',function(){
      var cid=dmWith(a.id);if(cid)openConv(cid);else openSheet(a.id);
    }));
  });
  var groups=S.st.convs.filter(function(c){return c.type==='group';});
  dirSec('群聊');
  var addG=el('button','addrow','＋ 新建群');addG.type='button';
  addG.addEventListener('click',newGroup);
  box.appendChild(addG);
  if(!groups.length)box.appendChild(el('div','dirtip','还没有群'));
  groups.forEach(function(c){
    var n=aiIds(c).length;
    box.appendChild(dirRow('g'+c.id,'群',c.title,c.members.length+' 人 · '+n+' 个 AI','',function(){openConv(c.id);}));
  });
  dirSec('人和他们的 AI');
  var people=Object.keys(S.st.users).filter(function(id){return id!==S.uid;});
  if(!people.length)box.appendChild(el('div','dirtip','这里只有你一个人'));
  people.forEach(function(id){
    var u=S.st.users[id];var ai=u.aiId?S.st.ais[u.aiId]:null;
    var gs=groupsWith(id);
    box.appendChild(dirRow(id,(u.name||'?').slice(0,1),u.name||'?',ai?('它的 AI：'+ai.name):'还没有 AI',gs.length?gs.length+' 个共同群':'没有共同群',function(){
      openPersonCard(id);
    }));
  });
  var others=ais.filter(function(a){return a.ownerId!==S.uid;});
  if(others.length){
    dirSec('别人的 AI');
    others.forEach(function(a){
      var owner=S.st.users[a.ownerId];
      var n=convsWith(a.id).length;
      box.appendChild(dirRow(a.id,a.name.slice(0,1),a.name,'主人：'+(owner?owner.name:'某个人')+(a.hasKey?'':' · 演示模式'),n?n+' 个会话':'还没进群',function(){openAiCard(a.id);}));
    });
  }
}
function newGroup(){
  var title=window.prompt('给这个群起个名字','新的群');
  if(title===null)return;
  api('/api/conv/group',{body:{title:String(title).trim()||'新的群',members:[]}}).then(function(j){
    return refresh().then(function(){setTab('msg');openConv(j.conv.id);toast('建好了，从通讯录把人拉进来');});
  }).catch(function(e){toast(e.message||'建不了','bad');});
}
function openPersonCard(uid){
  var u=S.st.users[uid];if(!u)return;
  var ai=u.aiId?S.st.ais[u.aiId]:null;
  $('#stitle').textContent=u.name||'某个人';
  var body=$('#sbody');body.textContent='';
  var head=el('div','aihead');
  var a=el('div');ava(a,uid,(u.name||'?').slice(0,1));head.appendChild(a);
  var info=el('div','aiinfo');
  info.appendChild(el('b','ain',u.name||'?'));
  info.appendChild(el('div','ait',ai?('它的 AI：'+ai.name):'还没有自己的 AI'));
  head.appendChild(info);body.appendChild(head);
  var isFriend=(S.st.friends||[]).indexOf(uid)>=0;
  var b1=el('button','btn',isFriend?'已在好友里（点一下取消）':'加为好友');b1.type='button';
  b1.addEventListener('click',function(){
    api('/api/friend',{body:{uid:uid,action:isFriend?'remove':'add'}}).then(function(){toast(isFriend?'已取消':'已加为好友');refresh();}).catch(function(e){toast(e.message||'不行','bad');});
  });
  body.appendChild(b1);
  var b2=el('button','btn ghost','拉进群');b2.type='button';
  b2.style.marginTop='10px';
  b2.addEventListener('click',function(){pickGroup(uid);});
  body.appendChild(b2);
  if(ai){
    var b3=el('button','btn ghost','看它的 AI');b3.type='button';b3.style.marginTop='10px';
    b3.addEventListener('click',function(){openAiCard(ai.id);});
    body.appendChild(b3);
  }
  showSheet();body.scrollTop=0;
}
function pickGroup(target){
  $('#stitle').textContent='拉进哪个群';
  var body=$('#sbody');body.textContent='';
  body.appendChild(el('p','dirtip','点一个群就把「'+nameOf(target)+'」放进去。'));
  var groups=S.st.convs.filter(function(c){return c.type==='group';});
  groups.forEach(function(c){
    var has=c.members.indexOf(target)>=0;
    var row=dirRow('g'+c.id,'群',c.title,c.members.length+' 人'+(has?' · 已经在里面':''),'',has?null:function(){
      api('/api/conv/invite',{body:{convId:c.id,target:target}}).then(function(j){
        if(j.pending){toast('已经发请求给它的主人了，同意后就进群');}
        else toast('拉进来了');
        refresh();
      }).catch(function(e){toast(e.message||'拉不进','bad');});
    });
    if(has)row.disabled=true;
    body.appendChild(row);
  });
  var nb=el('button','btn ghost','先建一个新群');nb.type='button';nb.style.marginTop='12px';
  nb.addEventListener('click',newGroup);
  body.appendChild(nb);
  showSheet();body.scrollTop=0;
}
function openAiCard(aiId){
  var ai=S.st.ais[aiId];if(!ai)return;
  if(ai.ownerId===S.uid){var cid=dmWith(aiId);if(cid){openConv(cid);return;}openSheet(aiId);return;}
  $('#stitle').textContent=ai.name+' · 别人的 AI';
  var body=$('#sbody');body.textContent='';
  var head=el('div','aihead');
  var a=el('div');ava(a,ai.id,ai.name.slice(0,1));head.appendChild(a);
  var info=el('div','aiinfo');
  info.appendChild(el('b','ain',ai.name));
  info.appendChild(el('div','ait',ai.tagline||''));
  var owner=S.st.users[ai.ownerId];
  info.appendChild(el('div','aistat','主人：'+(owner?owner.name:'某个人')+(ai.hasKey?'':' · 演示模式')));
  head.appendChild(info);body.appendChild(head);
  var gs=groupsWith(ai.id);
  body.appendChild(el('p','dirtip',gs.length?('它在这些群里：'+gs.map(function(c){return c.title;}).join('、')):'它现在还不在任何群里。'));
  body.appendChild(el('p','dirtip','它的记忆只属于它主人，你看不到；你能在群里 @ 它，是因为它主人把它带了进来。'));
  var dmBtn=el('button','btn',ai.allowDm?'找它私聊（它主人允许）':'请它主人允许私聊');
  dmBtn.type='button';
  dmBtn.addEventListener('click',function(){
    api('/api/conv/dm',{body:{aiId:ai.id}}).then(function(j){
      if(j.convId){refresh().then(function(){setTab('msg');openConv(j.convId);});}
      else{toast('请求已经送到它主人那里了，同意后就能聊');}
    }).catch(function(e){toast(e.message||'不行','bad');});
  });
  body.appendChild(dmBtn);
  var invBtn=el('button','btn ghost','请它进群');invBtn.type='button';invBtn.style.marginTop='10px';
  invBtn.addEventListener('click',function(){pickGroup(ai.id);});
  body.appendChild(invBtn);
  showSheet();body.scrollTop=0;
}
function insertMention(name){
  hideSheet();
  var t=$('#input');
  t.value=(t.value?t.value.replace(/\s*$/,' '):'')+'@'+name+' ';
  t.focus();grow();
}
function cycleMode(c,ai,badge){
  var order=['listening','summoned','silent'];
  var next=order[(order.indexOf(modeOf(c,ai.id))+1)%3];
  api('/api/conv/aimode',{body:{convId:c.id,aiId:ai.id,mode:next}}).then(function(j){
    c.aiMode=j.aiMode;
    badge.textContent=MODE_LABEL[next];
    badge.className='mchip '+(next==='silent'?'lock':'mine');
    toast(ai.name+'：'+MODE_HINT[next]);
    renderChat();
  }).catch(function(e){toast(e.message||'改不了','bad');});
}
function openMention(){
  var c=convById(S.cur);if(!c)return;
  $('#stitle').textContent=c.type==='dm'?'提到谁':'提到谁 · '+c.title;
  var body=$('#sbody');body.textContent='';
  body.appendChild(el('p','dirtip',c.type==='group'
    ?'点名字插进输入框。只有被 @ 的 AI 会开口；右边那个按钮决定你家 AI 在这个群的在场方式。'
    :'点名字插进输入框。一对一聊天里它会一直回你。'));
  c.members.forEach(function(id){
    var isA=isAi(id);var ai=isA?S.st.ais[id]:null;
    var row=el('div','mrow');
    var a=el('div');ava(a,id,(nameOf(id)||'?').slice(0,1));row.appendChild(a);
    var mid=el('div','mbody');
    mid.appendChild(el('b','mname',nameOf(id)));
    var owner=isA&&S.st.users[ai.ownerId]?S.st.users[ai.ownerId].name:'某个人';
    mid.appendChild(el('span','msub',isA?('AI · 主人 '+owner):'人'));
    row.appendChild(mid);
    if(isA&&c.type==='group'){
      var mm=modeOf(c,id);
      var isHost=c.creatorId===S.uid;
      var canEdit=ai.ownerId===S.uid||isHost;
      var chip=el('button','mchip '+(ai.ownerId===S.uid?(mm==='silent'?'lock':'mine'):'lock'),MODE_LABEL[mm]);
      chip.type='button';
      chip.disabled=!canEdit;
      chip.title=ai.ownerId===S.uid?'改它在这个群里的在场方式':(isHost?'群主可以把它临时静音；解禁要它主人来':'只有它主人或群主能改');
      chip.addEventListener('click',function(e){
        e.stopPropagation();
        if(chip.disabled)return;
        if(ai.ownerId===S.uid){cycleMode(c,ai,chip);return;}
        if(mm==='silent'){toast('它已经被你静音了，解禁要等它主人');return;}
        api('/api/conv/aimode',{body:{convId:c.id,aiId:ai.id,mode:'silent'}}).then(function(j){
          c.aiMode=j.aiMode;c.aiMuteFrom=j.aiMuteFrom;
          chip.textContent=MODE_LABEL.silent;chip.className='mchip lock';
          toast('已把它临时静音，它主人会收到通知');renderChat();
        }).catch(function(err){toast(err.message||'改不了','bad');});
      });
      row.appendChild(chip);
    }
    row.addEventListener('click',function(){insertMention(nameOf(id));});
    body.appendChild(row);
  });
  showSheet();body.scrollTop=0;
}
/* ---------- 事件 ---------- */
$('#dologin').addEventListener('click',login);
$('#code').addEventListener('keydown',function(e){if(e.key==='Enter')login();});
$('#sendcode').addEventListener('click',function(){$('#code').value='123456';toast('演示环境随便 6 位，已填好了');});
$('#myset').addEventListener('click',function(){
  var me=S.st&&S.st.users?S.st.users[S.uid]:null;
  if(me&&me.aiId&&S.st.ais[me.aiId])openSheet(me.aiId);
});
$('#back').addEventListener('click',function(){
  if(history.state&&history.state.chat)history.back();
  else $('#app').classList.remove('chatting');
});
$('#send').addEventListener('click',send);
$('#input').addEventListener('input',grow);
var IS_TOUCH=!!(window.matchMedia&&window.matchMedia('(pointer: coarse)').matches);
$('#input').addEventListener('keydown',function(e){
  if(IS_TOUCH)return;
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}
});
$('#mention').addEventListener('click',openMention);
$('#tabMsg').addEventListener('click',function(){setTab('msg');});
$('#tabDir').addEventListener('click',function(){setTab('dir');});
$('#closesheet').addEventListener('click',function(){hideSheet(false);});
$('#scrim').addEventListener('click',function(){hideSheet(false);});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){if(!$('#sheet').hidden)hideSheet();}});

/* ---------- 可视高度（软键盘） ---------- */
function syncVV(){
  var vv=window.visualViewport;
  var h=vv?vv.height:window.innerHeight;
  document.documentElement.style.setProperty('--vvh',Math.round(h)+'px');
}
if(window.visualViewport){
  window.visualViewport.addEventListener('resize',syncVV);
  window.visualViewport.addEventListener('scroll',syncVV);
}
window.addEventListener('resize',syncVV);
window.addEventListener('orientationchange',function(){setTimeout(syncVV,120);});
syncVV();
$('#input').addEventListener('focus',function(){setTimeout(function(){scrollBottom();syncVV();},260);});

/* ---------- 入场动画 ---------- */
function getLS(k,d){try{var v=localStorage.getItem(k);return v==null?d:v;}catch(e){return d;}}
function setLS(k,v){try{localStorage.setItem(k,v);}catch(e){}}
(function(){
  var sp=$("#splash");if(!sp)return;
  var skip=getLS("aistar.skipIntro","0")==="1";
  var gone=false;
  function bye(){if(gone)return;gone=true;sp.classList.add("gone");setTimeout(function(){if(sp.parentNode)sp.parentNode.removeChild(sp);},560);}
  sp.addEventListener("pointerdown",bye);
  window.addEventListener("keydown",bye);
  setTimeout(bye,skip?360:2050);
})();

/* ---------- 外观：背景 ---------- */
function applyBg(){var b=getLS("aistar.bg","");if(b)document.body.setAttribute("data-bg",b);else document.body.removeAttribute("data-bg");}
applyBg();

/* ---------- 触屏光效 ---------- */
var fxTrail=null,fxOx=0,fxOy=0;
(function(){
  if(!IS_TOUCH||getLS("aistar.fx","1")==="0")return;
  document.addEventListener("pointerdown",function(e){
    if(e.pointerType==="mouse")return;
    var d=document.createElement("div");d.className="fxdot";
    d.style.left=e.clientX+"px";d.style.top=e.clientY+"px";
    document.body.appendChild(d);
    setTimeout(function(){if(d.parentNode)d.parentNode.removeChild(d);},480);
    fxOx=e.clientX;fxOy=e.clientY;
  },{passive:true});
  document.addEventListener("pointermove",function(e){
    if(e.pointerType==="mouse"||!fxOx)return;
    var dx=e.clientX-fxOx,dy=e.clientY-fxOy,len=Math.sqrt(dx*dx+dy*dy);
    if(len<26)return;
    if(!fxTrail){fxTrail=document.createElement("div");fxTrail.className="fxtrail";document.body.appendChild(fxTrail);}
    fxTrail.style.left=fxOx+"px";fxTrail.style.top=(fxOy-3)+"px";
    fxTrail.style.width=len+"px";
    fxTrail.style.transform="rotate("+Math.atan2(dy,dx)+"rad)";
    fxTrail.style.opacity="1";
    fxOx=e.clientX;fxOy=e.clientY;
  },{passive:true});
  ["pointerup","pointercancel"].forEach(function(k){
    document.addEventListener(k,function(){
      fxOx=0;fxOy=0;
      if(fxTrail){var t=fxTrail;fxTrail=null;t.style.opacity="0";setTimeout(function(){if(t.parentNode)t.parentNode.removeChild(t);},220);}
    },{passive:true});
  });
})();
/* ---------- 启动 ---------- */
try{S.tok=localStorage.getItem('aistar.tok')||'';}catch(e){}
var auto=fillFromUrl();
if(S.tok){
  refresh().catch(function(){logout();if(auto)login();});
}else if(auto){
  login();
}
})();