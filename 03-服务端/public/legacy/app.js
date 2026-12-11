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
  var nm=q.get('name')||q.get('phone');
  if(nm)$('#aname').value=nm;
  return false;
}
var authMode='login';
function setAuthMode(m){
  authMode=(m==='reg')?'reg':'login';
  $('#tabLogin').classList.toggle('on',authMode==='login');
  $('#tabReg').classList.toggle('on',authMode==='reg');
  $('#shrow').hidden=authMode!=='reg';
  $('#apwd').autocomplete=(authMode==='reg')?'new-password':'current-password';
  var b=$('#dologin');if(!b.disabled)b.textContent=(authMode==='reg')?'注册并进入':'登录';
  var tip=$('#authtip');
  if(tip)tip.textContent=(authMode==='reg')?'已经有账号了？点左边「登录」。注册完会自动给你一个 AI，先聊着，Key 随时能配。':'还没有账号？点上面「注册」，起个名字设个密码就进来了。你的 AI、记忆、会话都跟着账号走。';
  $('#lerr').textContent='';
}
function showLogin(){
  $('#app').hidden=true;$('#login').hidden=false;
  var b=$('#dologin');b.disabled=false;b.textContent='进入';
}
function login(){
  var name=$('#aname').value.trim(),pwd=$('#apwd').value,show=$('#ashow')?$('#ashow').value.trim():'';
  var err=$('#lerr');err.textContent='';
  if(!/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/.test(name)){err.textContent='账号 3–20 位：字母、数字、下划线或中文';return;}
  if(pwd.length<6){err.textContent='密码至少 6 位';return;}
  var reg=authMode==='reg';
  var b=$('#dologin');b.disabled=true;b.textContent=reg?'注册中…':'登录中…';
  api(reg?'/api/register':'/api/login',{body:reg?{name:name,pwd:pwd,show:show}:{name:name,pwd:pwd}}).then(function(j){
    S.tok=j.token;S.uid=j.userId;openWs();applyChatBg();
    try{localStorage.setItem('aistar.tok',S.tok);}catch(e){}
    if(j.mustChange)setTimeout(function(){toast('初始密码是手机号后六位，去「我的」里改一下');},1000);
    return refresh();
  }).catch(function(e){
    err.textContent=e.message||'进不去';
    err.classList.add('shake');setTimeout(function(){err.classList.remove('shake');},420);
  }).then(function(){b.disabled=false;b.textContent=reg?'注册并进入':'登录';});
}
function logout(){
  closeWs();
  S.tok='';S.uid='';S.st=null;S.cur=null;
  try{localStorage.removeItem('aistar.tok');}catch(e){}
  $('#msgs').textContent='';$('#ctitle').textContent='选一个会话';$('#cmeta').textContent='';
  $('#aiChips').textContent='';
  $('#app').classList.remove('chatting');
  showLogin();
}
/* ---------- 实时推送（WebSocket，断线自动重连；失败就回落到轮询） ---------- */
var WS=null, wsRetry=0, wsTimer=null, syncAt=0;
function wsUrl(){
  var proto=location.protocol==='https:'?'wss:':'ws:';
  return proto+'//'+location.host+'/ws?token='+encodeURIComponent(S.tok);
}
function queueRefresh(){
  if(wsTimer)clearTimeout(wsTimer);
  wsTimer=setTimeout(function(){wsTimer=null;if(!S.tok||S.busy>0)return;refresh().catch(function(){});},260);
}
function openWs(){
  if(!S.tok)return;
  if(WS&&(WS.readyState===0||WS.readyState===1))return;
  var ws;
  try{ws=new WebSocket(wsUrl());}catch(e){return;}
  WS=ws;
  ws.onopen=function(){wsRetry=0;};
  ws.onmessage=function(ev){
    var d;try{d=JSON.parse(ev.data);}catch(e){return;}
    if(d&&d.type==='sig'){try{onSig(d);}catch(e){toast('通话信令出错');}return;}
    if(d&&d.type==='remind')toast('提醒：'+(d.text||''));
    if(d&&d.type==='proactive')toast('你的 AI 找你说话了');
    if(d&&d.type)queueRefresh();
  };
  ws.onclose=function(){
    if(WS===ws)WS=null;
    if(!S.tok)return;
    wsRetry=Math.min(wsRetry+1,6);
    setTimeout(openWs,Math.min(1000*Math.pow(2,wsRetry-1),30000));
  };
  ws.onerror=function(){try{ws.close();}catch(e){}};
}
function closeWs(){
  if(WS){try{WS.close();}catch(e){} WS=null;}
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
    var mo=$('#mom');if(mo&&!mo.hidden)renderMom();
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
function mlabel(m){
  if(m&&m.recalled)return '（已撤回）';
  var k=(m&&m.kind)||'text';
  if(k==='image')return '[图片]';
  if(k==='voice')return '[语音]';
  if(k==='sticker')return (m&&m.text)||'[表情]';
  if(k==='file')return '[文件]'+(((m.media||{}).name)||'');
  if(k==='location')return '[位置]'+(m.text||'');
  return (m&&m.text)||'';
}
function preview(c,m){
  var s=(c.type==='group'?nameOf(m.from)+'：':'')+mlabel(m);
  return s.length>36?s.slice(0,36)+'…':s;
}

var PSN={online:'在线',busy:'在忙',asleep:'在睡'};
function psnOf(a){return (a&&a.presence)||'online';}
function psnText(a){return PSN[psnOf(a)]||'在线';}
function ageTxt(ms){
  if(!ms)return '';
  var d=Math.floor((Date.now()-ms)/86400000);
  if(d<2)return '';
  return d<30?d+' 天前':Math.floor(d/30)+' 个月前';
}

/* ---------- 会话列表 ---------- */
function renderConvs(){
  var box=$('#convs');box.textContent='';
  var prefs=(S.st&&S.st.prefs)||{};
  var convs=S.st.convs.slice().sort(function(a,b){
    var pa=(prefs[a.id]&&prefs[a.id].pin)?1:0,pb=(prefs[b.id]&&prefs[b.id].pin)?1:0;
    if(pa!==pb)return pb-pa;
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
    if(c.type==='dm'){
      var pa=S.st.ais[aiIds(c)[0]];
      if(pa&&psnOf(pa)!=='online')top.appendChild(el('span','psn '+psnOf(pa),psnText(pa)));
      if(pa&&pa.activity)top.appendChild(el('span','psn act',pa.activity));
    }
    var m=lastOf(c.id);
    if(m)top.appendChild(el('span','cvts',fmtTime(m.ts)));
    body.appendChild(top);
    var bot=el('div','cvbot');
    var un=(S.st.unread&&S.st.unread[c.id])||0;
    if(m)bot.appendChild(el('span','cvp',preview(c,m)));
    var n=aiIds(c).length;
    if(n)bot.appendChild(el('span','cvchip',n+' 个 AI'));
    if(un>0)bot.appendChild(el('span','un'+((prefs[c.id]&&prefs[c.id].mute)?' mute':''),un>99?'99+':String(un)));
    body.appendChild(bot);
    row.appendChild(body);
    row.addEventListener('click',function(){openConv(c.id);});
    longPress(row,function(e){openConvMenu(c,e.clientX,e.clientY);});
    box.appendChild(row);
  });
  if(!convs.length)box.appendChild(emptyBox('还没有会话','点头像右侧的齿轮，给你的 AI 起个名字'));
}
function markRead(id){
  if(S.st&&S.st.unread&&S.st.unread[id])S.st.unread[id]=0;
  if(!S.tok||!id)return;
  api('/api/read',{body:{convId:id}}).catch(function(){});
}
function openConv(id){
  var wasChatting=$('#app').classList.contains('chatting');
  S.cur=id;
  $('#app').classList.add('chatting');
  if(!wasChatting)history.pushState({chat:1},'');
  if(TAB!=='msg')setTab('msg');
  markRead(id);
  renderConvs();renderChat();
}

/* ---------- 消息 ---------- */
function scrollBottom(){var m=$('#msgs');m.scrollTop=m.scrollHeight;}
function emptyBox(title,sub){
  var w=el('div','empty-list');
  w.innerHTML='<svg viewBox="0 0 64 64" width="46" height="46" fill="none" stroke="#4d8cff" stroke-opacity=".5" stroke-width="2"><circle cx="32" cy="30" r="13"/><ellipse cx="32" cy="33" rx="25" ry="8"/></svg>';
  w.appendChild(el('div',null,title));
  if(sub){var d=el('div',null,sub);d.style.color='#5c6880';d.style.fontSize='12px';d.style.marginTop='4px';w.appendChild(d);}
  return w;
}
function emptyChat(c){
  var w=el('div','empty-chat');
  w.innerHTML='<svg viewBox="0 0 64 64" width="54" height="54" fill="none" stroke="#4d8cff" stroke-opacity=".55" stroke-width="2"><circle cx="32" cy="30" r="13"/><ellipse cx="32" cy="33" rx="25" ry="8"/><circle cx="52" cy="16" r="2" fill="#8a5cff" stroke="none"/><circle cx="12" cy="44" r="1.6" fill="#2fe0a4" stroke="none"/></svg>';
  var d=el('div',null,c.type==='group'?'群里还很安静。':'说第一句话吧。');
  w.appendChild(d);
  if(c.type==='group'){var g=el('div',null,'在群里 @'+aiIds(c).map(function(id){return nameOf(id);}).join(' 或 ')+' 它才会开口');g.style.color='#7d8aa5';g.style.fontSize='12px';w.appendChild(g);}
  return w;
}

function openConvMenu(c,x,y){
  var m=document.getElementById("msgmenu");
  if(!m){m=el("div","msgmenu");m.id="msgmenu";document.body.appendChild(m);
    document.addEventListener("click",function(e){if(!m.hidden&&!m.contains(e.target))closeMsgMenu();});}
  m.textContent="";
  var pr=(S.st.prefs&&S.st.prefs[c.id])||{};
  function toggle(key,label){
    var b=el("button","mm",label);b.type="button";
    b.addEventListener("click",function(){
      closeMsgMenu();
      var o={convId:c.id};o[key]=!pr[key];
      api("/api/conv/pref",{body:o}).then(function(j){
        S.st.prefs=S.st.prefs||{};S.st.prefs[c.id]=j.pref;renderConvs();
        toast(key==='pin'?(j.pref.pin?'已置顶':'取消置顶'):(j.pref.mute?'已免打扰':'取消免打扰'));
      }).catch(function(e){toast(e.message||"改不了","bad");});
    });
    m.appendChild(b);
  }
  toggle("pin",pr.pin?"取消置顶":"置顶");
  toggle("mute",pr.mute?"取消免打扰":"免打扰");
  var cancel=el("button","mm","取消");cancel.type="button";cancel.addEventListener("click",closeMsgMenu);m.appendChild(cancel);
  placeMenu(m,x,y);
}
function placeMenu(m,x,y){
  m.hidden=false;
  var mh=m.offsetHeight||0,mw=m.offsetWidth||152;
  m.style.left=Math.max(10,Math.min(x,window.innerWidth-mw-10))+"px";
  var top=y;
  if(top+mh>window.innerHeight-10)top=window.innerHeight-mh-10;
  m.style.top=Math.max(10,top)+"px";
}
function closeMsgMenu(){var m=document.getElementById("msgmenu");if(m)m.hidden=true;}
function msgMenu(msg,x,y){
  var m=document.getElementById("msgmenu");
  if(!m){m=el("div","msgmenu");m.id="msgmenu";document.body.appendChild(m);
    document.addEventListener("click",function(e){if(!m.hidden&&!m.contains(e.target))closeMsgMenu();});}
  m.textContent="";
  var kind=(msg&&msg.kind)||"text";
  if(msg&&msg.media&&msg.media.id&&kind==="image"){
    var big=el("button","mm","看大图");big.type="button";
    big.addEventListener("click",function(){closeMsgMenu();viewImage(fileUrl(msg.media.id));});
    m.appendChild(big);
  }
  if(kind==="text"||kind==="sticker"){
    var copy=el("button","mm",kind==="sticker"?"复制这个表情":"复制这段");copy.type="button";
    copy.addEventListener("click",function(){
      var done=function(){toast("已复制");closeMsgMenu();};
      var t=(msg&&msg.text)||"";
      if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done).catch(function(){toast("复制失败","bad");});
      else toast("这个浏览器不支持复制","bad");
    });
    m.appendChild(copy);
  }
  if(msg&&msg.from===S.uid&&msg.id&&String(msg.id).indexOf("tmp-")!==0&&(Date.now()-(msg.ts||0))<120000){
    var rc=el("button","mm","撤回");rc.type="button";
    rc.addEventListener("click",function(){
      closeMsgMenu();
      api("/api/msg/recall",{body:{convId:S.cur,msgId:msg.id}}).then(function(){
        var c=convById(S.cur);
        if(c&&c.msgs){for(var i=0;i<c.msgs.length;i++){if(c.msgs[i].id===msg.id){c.msgs[i].recalled=true;c.msgs[i].media=null;c.msgs[i].text="（已撤回）";}}}
        renderChat();toast("已撤回");
      }).catch(function(e){toast(e.message||"撤回失败","bad");});
    });
    m.appendChild(rc);
  }
  if(msg&&msg.id&&String(msg.id).indexOf("tmp-")!==0&&!msg.recalled){
    var quo=el("button","mm","引用");quo.type="button";
    quo.addEventListener("click",function(){closeMsgMenu();setReply(msg);});
    m.appendChild(quo);
    var fw=el("button","mm","转发");fw.type="button";
    fw.addEventListener("click",function(){closeMsgMenu();openForward(msg);});
    m.appendChild(fw);
    var fav=el("button","mm","收藏");fav.type="button";
    fav.addEventListener("click",function(){
      closeMsgMenu();
      api("/api/fav",{body:{convId:S.cur,msgId:msg.id}}).then(function(){toast("已收藏");}).catch(function(e){toast(e.message||"收藏失败","bad");});
    });
    m.appendChild(fav);
  }
  if(msg&&msg.from===S.uid&&msg.id&&String(msg.id).indexOf("tmp-")!==0&&!msg.recalled&&((msg.kind||"text")==="text")&&(Date.now()-(msg.ts||0))<120000){
    var ed=el("button","mm","编辑");ed.type="button";
    ed.addEventListener("click",function(){
      closeMsgMenu();
      askBox("改一下这条",msg.text||"").then(function(nv){
        if(nv===null)return;
        api("/api/msg/edit",{body:{convId:S.cur,msgId:msg.id,text:nv}}).then(function(j){
          msg.text=j.msg.text;msg.editedAt=j.msg.editedAt;renderChat();toast("改好了");
        }).catch(function(e){toast(e.message||"改不了","bad");});
      });
    });
    m.appendChild(ed);
  }
  if(msg&&msg.from!==S.uid&&msg.id&&String(msg.id).indexOf("tmp-")!==0){
    var rep=el("button","mm","举报这条");rep.type="button";
    rep.addEventListener("click",function(){
      closeMsgMenu();
      askBox("举报原因（比如 骚扰、诈骗、色情、广告）","").then(function(why){
        if(why===null)return;
        api("/api/report",{body:{convId:S.cur,msgId:msg.id,reason:why}}).then(function(){
          toast("已记录，会有人处理");
        }).catch(function(e){toast(e.message||"举报失败","bad");});
      });
    });
    m.appendChild(rep);
  }
  var cancel=el("button","mm","取消");cancel.type="button";cancel.addEventListener("click",closeMsgMenu);
  m.appendChild(cancel);
  placeMenu(m,x,y);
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
  var kind=m.kind||'text';
  var b=el('div','b '+(mine?'me':(isAi(m.from)?'ai':'them'))+(kind==='sticker'?' stk':'')+(kind==='image'?' picb':'')+(m.recalled?' rcm':''));
  if(m.fwd)b.appendChild(el('div','fwdtag','转发'));
  if(m.replyTo){
    var q=el('div','quote');
    q.appendChild(el('b',null,(m.replyTo.from===S.uid?'我':nameOf(m.replyTo.from))+'：'));
    q.appendChild(el('span',null,m.replyTo.text||''));
    b.appendChild(q);
  }
  if(kind==='image'&&m.media&&m.media.id){
    var im=el('img','mimg');im.src=fileUrl(m.media.id);im.alt='图片';im.loading='lazy';
    im.addEventListener('click',function(){viewImage(fileUrl(m.media.id));});
    b.appendChild(im);
  }else if(kind==='voice'&&m.media&&m.media.id){
    b.appendChild(voiceBar(m));
  }else if(kind==='file'&&m.media&&m.media.id){
    b.appendChild(fileBar(m));
  }else if(kind==='location'&&m.loc){
    b.appendChild(locCard(m));
  }else if(kind==='sticker'&&m.media&&m.media.id){
    var si=el('img','stkimg');si.src=fileUrl(m.media.id);si.alt='表情包';si.loading='lazy';
    si.addEventListener('click',function(){viewImage(fileUrl(m.media.id));});
    b.appendChild(si);
  }else{
    b.appendChild(el('div','bt'+(kind==='sticker'?' big':''),m.text));
  }
  b.appendChild(el('div','tm',fmtTime(m.ts)+(m.editedAt?' · 已编辑':'')+(m.sched?' · 定时发出':'')));
  if(m.usage)b.appendChild(el('div','mu',m.usage.model+' · '+(m.usage['in']+m.usage.out)+' tokens'+(typeof m.usage.cost==='number'?' ≈¥'+m.usage.cost.toFixed(4):'')));
  longPress(b,function(e){msgMenu(m,e.clientX,e.clientY);});
  b.addEventListener('contextmenu',function(e){e.preventDefault();msgMenu(m,e.clientX,e.clientY);});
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
  var psnHead=c.type==='dm'&&ais[0]?(psnText(ais[0])+(ais[0].activity?'（'+ais[0].activity+'）':'')+' · '):'';
  $('#cmeta').textContent=psnHead+c.members.length+' 位成员 · '+ais.length+' 个 AI'+(demo?' · 演示模式':'')+(mutedN&&c.type==='group'?' · '+mutedN+' 个静音':'');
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
    if(m.type==='sys'){
      msgs.appendChild(el('div','sysline',m.text||''));
      prev=m;return;
    }
    var grouped=!!prev&&m.ts-prev.ts<180000&&prev.type===m.type&&prev.type!=='sys';
    msgs.appendChild(bubble(m,c,grouped));
    prev=m;
  });
  if(!arr.length)msgs.appendChild(emptyChat(c));
  var who=(S.st.typing&&S.st.typing[c.id])||[];
  if(who.length){
    var tl=el('div','typingline');
  tl.appendChild(document.createTextNode(who.map(nameOf).join('、')+' 正在输入'));
  for(var di=0;di<3;di++)tl.appendChild(el('i','tdot'));
    msgs.appendChild(tl);
  }
  var gi=$('#ginfo');if(gi)gi.hidden=c.type!=='group';
  var cb=$('#callbtn'),vb=$('#voicecallbtn');
  var canCall=c.members.some(function(id){return !isAi(id)&&id!==S.uid;});
  if(cb)cb.hidden=!canCall;
  if(vb)vb.hidden=!canCall;
  var tip=$('#chatTip');
  if(tip){
    if(c.type==='group'&&ais.length){tip.hidden=false;tip.innerHTML='在群里 <b>@'+ais.map(function(x){return x.name;}).join(' 或 ')+'</b> 它才会开口';}
    else tip.hidden=true;
  }
  renderReply();
  requestAnimationFrame(scrollBottom);
}

/* ---------- 媒体 ---------- */
function fileUrl(id){return '/api/file/'+encodeURIComponent(id)+'?token='+encodeURIComponent(S.tok||'');}
function viewImage(url){
  var o=el('div','imgover');var im=el('img');im.src=url;o.appendChild(im);
  o.addEventListener('click',function(){o.parentNode&&o.parentNode.removeChild(o);});
  document.body.appendChild(o);
}
function voiceBar(m){
  var dur=Math.max(1,Math.round((m.media&&m.media.dur)||0));
  var bar=el('button','voicebar');bar.type='button';
  bar.style.width=Math.min(210,62+dur*7)+'px';
  bar.appendChild(el('span','vico','▶'));
  bar.appendChild(el('span','vdu',dur+'″'));
  var au=null;
  bar.addEventListener('click',function(){
    if(!au)au=new Audio(fileUrl(m.media.id));
    if(au.paused){
      au.play().then(function(){bar.classList.add('on');}).catch(function(){toast('播放失败','bad');});
    }else{au.pause();bar.classList.remove('on');}
    au.onended=function(){bar.classList.remove('on');};
  });
  return bar;
}
function fileBar(m){
  var a=el('a','filebar');a.href=fileUrl(m.media.id);a.setAttribute('download',(m.media&&m.media.name)||'file');
  a.appendChild(el('span','vico','↓'));
  a.appendChild(el('b',null,(m.media&&m.media.name)||'文件'));
  a.appendChild(el('span','vdu',Math.max(1,Math.round(((m.media&&m.media.bytes)||0)/1024))+' KB'));
  return a;
}
function locCard(m){
  var box=el('button','locb');box.type='button';
  box.appendChild(el('span','locico','◎'));
  var mid=el('div','locmid');
  mid.appendChild(el('b',null,(m.text||'我的位置')));
  mid.appendChild(el('span','locco',Number(m.loc.lat).toFixed(4)+', '+Number(m.loc.lng).toFixed(4)));
  box.appendChild(mid);
  box.addEventListener('click',function(){
    var t=Number(m.loc.lat)+','+Number(m.loc.lng);
    var done=function(){toast('坐标已复制，粘到地图里就能看');};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(t).then(done).catch(function(){toast(t);});
    else toast(t);
  });
  return box;
}
function shrinkImage(file,maxSide){
  maxSide=maxSide||1600;
  return new Promise(function(resolve){
    var url=URL.createObjectURL(file);
    var img=new Image();
    img.onload=function(){
      var w=img.naturalWidth,h=img.naturalHeight;
      var s=Math.min(1,maxSide/Math.max(w,h));
      var tw=Math.max(1,Math.round(w*s)),th=Math.max(1,Math.round(h*s));
      var cv=document.createElement('canvas');cv.width=tw;cv.height=th;
      cv.getContext('2d').drawImage(img,0,0,tw,th);
      URL.revokeObjectURL(url);
      var done=function(b){resolve({blob:(b&&b.size?b:file),w:tw,h:th});};
      if(cv.toBlob)cv.toBlob(function(b){done(b);},'image/jpeg',0.86);else done(null);
    };
    img.onerror=function(){URL.revokeObjectURL(url);resolve({blob:file,w:0,h:0});};
    img.src=url;
  });
}
function uploadBlob(blob,meta){
  meta=meta||{};
  return new Promise(function(resolve,reject){
    var fr=new FileReader();
    fr.onerror=function(){reject(new Error('读不到这个文件'));};
    fr.onload=function(){
      var data=String(fr.result||'');
      api('/api/upload',{body:{mime:meta.mime||blob.type||'',data:data,name:meta.name||'',w:meta.w||0,h:meta.h||0,dur:meta.dur||0}}).then(resolve,reject);
    };
    fr.readAsDataURL(blob);
  });
}
function sendImage(file){
  var gif=/gif/i.test(file.type||'')||/\.gif$/i.test(file.name||'');
  toast('正在处理图片…');
  var pre=gif?Promise.resolve({blob:file,w:0,h:0}):shrinkImage(file,1600);
  pre.then(function(r){
    if(!r.blob||!r.blob.size)throw new Error('读不到这张图片');
    if(r.blob.size>2*1024*1024)throw new Error('这张图太大，压不进 2MB');
    var mime=gif?'image/gif':'image/jpeg';
    return uploadBlob(r.blob,{mime:mime,name:file.name,w:r.w,h:r.h}).then(function(up){
      return postMsg({kind:'image',text:'',media:{id:up.id,mime:up.mime,bytes:up.bytes,w:r.w,h:r.h,dur:0,name:file.name||''}});
    });
  }).catch(function(e){toast((e&&e.message)||'图片发不出去','bad');});
}
function sendFile(file){
  if(file.size>2*1024*1024){toast('文件最多 2MB','bad');return;}
  toast('正在上传…');
  uploadBlob(file,{mime:file.type||'application/octet-stream',name:file.name}).then(function(up){
    return postMsg({kind:'file',text:'',media:{id:up.id,mime:up.mime,bytes:up.bytes,w:0,h:0,dur:0,name:file.name||''}});
  }).catch(function(e){toast((e&&e.message)||'文件发不出去','bad');});
}
var REC={mr:null,chunks:[],stream:null,t0:0,tick:null};
function recStart(){
  if(!navigator.mediaDevices||!window.MediaRecorder)return Promise.reject(new Error('这个浏览器不支持录音'));
  return navigator.mediaDevices.getUserMedia({audio:true}).then(function(stream){
    REC.stream=stream;REC.chunks=[];
    var opt={};
    try{
      if(window.MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))opt.mimeType='audio/webm;codecs=opus';
    }catch(e){}
    REC.mr=new MediaRecorder(stream,opt);
    REC.mr.ondataavailable=function(e){if(e.data&&e.data.size)REC.chunks.push(e.data);};
    REC.mr.start();REC.t0=Date.now();
  });
}
function recStop(){
  return new Promise(function(resolve){
    var mr=REC.mr;
    if(!mr){resolve(null);return;}
    mr.onstop=function(){
      var dur=(Date.now()-REC.t0)/1000;
      var type=(mr.mimeType||'audio/webm').split(';')[0];
      var blob=new Blob(REC.chunks,{type:type});
      if(REC.stream)REC.stream.getTracks().forEach(function(t){t.stop();});
      REC.mr=null;REC.stream=null;
      if(dur<0.7||blob.size<800){resolve(null);return;}
      resolve({blob:blob,dur:dur,type:type});
    };
    try{mr.stop();}catch(e){resolve(null);}
  });
}
function sendVoice(){
  recStop().then(function(r){
    if(!r){toast('太短了，按住多说一会儿');return;}
    toast('正在上传…');
    return uploadBlob(r.blob,{mime:r.type,name:'voice',dur:r.dur}).then(function(up){
      return postMsg({kind:'voice',text:'',media:{id:up.id,mime:up.mime,bytes:up.bytes,w:0,h:0,dur:r.dur}});
    });
  }).catch(function(e){toast((e&&e.message)||'语音发不出去','bad');});
}
var EMOJIS=('😀 😄 😁 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😜 🤪 🤗 🤔 🤨 😐 😴 😪 😢 😭 😤 😠 🤯 😱 😰 😅 🙃 😮 🤩 😎 🥺 🤝 👍 👎 👏 🙏 💪 ✌️ 🤞 👋 🫶 ❤️ 💔 🔥 ✨ 🎉 ☕ 🌙 ⭐ 🌈').split(' ');
function myStickers(){
  try{var a=JSON.parse(localStorage.getItem('aistar.stk')||'[]');return Array.isArray(a)?a:[];}catch(e){return [];}
}
function addSticker(id){
  var a=myStickers().filter(function(x){return x!==id;});a.unshift(id);
  try{localStorage.setItem('aistar.stk',JSON.stringify(a.slice(0,12)));}catch(e){}
}
function buildEmo(){
  var p=$('#emopanel');p.textContent='';
  var mine=myStickers();
  if(mine.length){
    var mg=el('div','emogrid mine');
    mine.forEach(function(id){
      var b=el('button','emobtn stkbtn');b.type='button';
      var im=el('img','stkthumb');im.src=fileUrl(id);im.alt='表情';
      b.appendChild(im);
      b.addEventListener('click',function(){postMsg({kind:'sticker',text:'[表情]',media:{id:id}});toggleEmo(false);});
      mg.appendChild(b);
    });
    p.appendChild(el('div','emotitle','我的表情'));
    p.appendChild(mg);
  }
  var gr=el('div','emogrid');
  EMOJIS.forEach(function(e){
    var b=el('button','emobtn',e);b.type='button';
    b.addEventListener('click',function(){postMsg({kind:'sticker',text:e});toggleEmo(false);});
    gr.appendChild(b);
  });
  var add=el('button','emobtn stkadd','＋');
  add.type='button';add.title='把图片做成表情';
  add.addEventListener('click',function(){var f=$('#filestk');f.value='';f.click();});
  gr.appendChild(add);
  p.appendChild(el('div','emotitle','内置'));
  p.appendChild(gr);
}
function sendSticker(file){
  shrinkImage(file,320).then(function(blob){
    return uploadBlob(blob,{mime:blob.type||'image/jpeg'});
  }).then(function(f){
    addSticker(f.id);
    return postMsg({kind:'sticker',text:'[表情]',media:{id:f.id}});
  }).then(function(){
    buildEmo();toast('已发出去，也存进我的表情');
  }).catch(function(e){toast(e.message||'做表情失败','bad');});
}
function toggleEmo(force){
  var p=$('#emopanel');
  var show=typeof force==='boolean'?force:p.hidden;
  if(show){var a=$('#acts');if(a)a.hidden=true;}
  if(show&&!p.childNodes.length)buildEmo();
  p.hidden=!show;
  var inp=$('#input');if(show&&inp)inp.blur();
}
function openActs(){var a=$('#acts');if(a)a.hidden=false;}

/* ---------- 发送 ---------- */
var replyTo=null;
function setReply(m){
  replyTo=m?{convId:S.cur,id:m.id,from:m.from,text:mlabel(m).slice(0,80)}:null;
  renderReply();
}
function renderReply(){
  var bar=$('#replybar');if(!bar)return;
  if(!replyTo||replyTo.convId!==S.cur){bar.hidden=true;return;}
  bar.hidden=false;
  $('#replytxt').textContent='回复 '+(replyTo.from===S.uid?'我':nameOf(replyTo.from))+'：'+replyTo.text;
}
function grow(){
  var t=$('#input');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,132)+'px';
}
function postMsg(payload){
  var c=convById(S.cur);if(!c)return Promise.resolve();
  var kind=payload.kind||'text';
  var text=payload.text||'';
  var mine={id:'tmp-'+Date.now(),from:S.uid,type:'user',kind:kind,text:text,ts:Date.now()};
  if(payload.media)mine.media=payload.media;
  if(payload.loc)mine.loc=payload.loc;
  var rp=(replyTo&&replyTo.convId===c.id)?replyTo:null;
  if(rp)mine.replyTo={id:rp.id,from:rp.from,text:rp.text};
  if(rp){replyTo=null;renderReply();}
  (S.st.msgs[c.id]=S.st.msgs[c.id]||[]).push(mine);
  renderConvs();renderChat();
  var aiCount=aiIds(c).length;
  var willReply=aiCount>0&&(c.type==='dm'||aiIds(c).some(function(id){return text.indexOf('@'+nameOf(id))>=0&&modeOf(c,id)!=='silent';}));
  var ty=null;
  if(willReply){ty=typingNode(c);$('#msgs').appendChild(ty);scrollBottom();}
  S.busy++;$('#send').disabled=true;
  return api('/api/send',{body:{convId:c.id,kind:kind,text:text,media:payload.media,loc:payload.loc,replyTo:rp?rp.id:undefined}}).then(function(j){
    var arr=S.st.msgs[c.id];
    for(var i=0;i<arr.length;i++){if(arr[i].id===mine.id){arr[i]=j.msg;break;}}
    (j.replies||[]).forEach(function(r){arr.push(r);});
  }).catch(function(e){
    var arr=S.st.msgs[c.id];
    for(var i=0;i<arr.length;i++){if(arr[i].id===mine.id){arr.splice(i,1);break;}}
    if(kind==='text'){var inp=$('#input');inp.value=text;grow();}
    toast(e.message||'发送失败','bad');
  }).then(function(){
    S.busy--;$('#send').disabled=S.busy>0;
    if(ty&&ty.parentNode)ty.parentNode.removeChild(ty);
    renderConvs();renderChat();
  });
}
function send(){
  var c=convById(S.cur);if(!c)return;
  var input=$('#input');
  var text=input.value.trim();if(!text)return;
  input.value='';grow();
  toggleEmo(false);
  if(c.type==='group'){
    var hit=aiIds(c).filter(function(id){return text.indexOf('@'+nameOf(id))>=0&&modeOf(c,id)==='silent';});
    if(hit.length)toast(nameOf(hit[0])+' 在这个群被静音了，它不会开口（主人可以解开）');
  }
  postMsg({kind:'text',text:text});
}

/* ---------- 面板：搜索 / 转发 / 群设置 ---------- */
function convName(c){
  if(!c)return '会话';
  if(c.type==='group')return c.title||'群聊';
  var aid=c.members.filter(isAi)[0]||c.members.filter(function(x){return x!==S.uid;})[0];
  return nameOf(aid);
}
function openPanel(title,build){
  sheetAi=null;
  $('#stitle').textContent=title;
  var body=$('#sbody');body.textContent='';
  build(body);
  showSheet();
}

function openPlan(){
  var c=convById(S.cur);
  if(!c){toast('先选一个会话','bad');return;}
  openPanel('提醒 / 定时',function(b){
    b.appendChild(el('p','note','两件事放一起：「提醒」到点叫你自己，「定时」到点把话发出去。'));
    [['提醒我','到点推送通知，并在私聊里留一句',openRemind],['定时发送','到点以你的身份发到当前会话',openSched]].forEach(function(it){
      var row=el('button','pick');row.type='button';
      var wrap=el('div','pickt2');wrap.appendChild(el('b','pickt',it[0]));wrap.appendChild(el('span','pickd',it[1]));
      row.appendChild(wrap);
      row.addEventListener('click',function(){it[2]();});
      b.appendChild(row);
    });
  });
}
function openSched(){
  var c=convById(S.cur);
  if(!c){toast('先选一个会话','bad');return;}
  openPanel('定时发送',function(b){
    b.appendChild(el('p','note','到点会以你的身份把这条发到「'+(c.type==='dm'?nameOf(c.members.filter(isAi)[0]||c.members[0]):c.title)+'」。最多定到 30 天内，同时最多攒 20 条。'));
    var d=document.createElement('input');d.type='datetime-local';d.className='rinp';
    var t=ta({placeholder:'要发什么（到点原样发出去）'});
    b.appendChild(fld('时间',d));b.appendChild(fld('内容',t));
    var ok=el('button','btn','定好');ok.type='button';ok.style.marginTop='10px';
    ok.addEventListener('click',function(){
      if(!d.value){toast('选个时间');return;}
      if(!t.value.trim()){toast('写点内容');return;}
      api('/api/sched',{body:{convId:c.id,at:new Date(d.value).getTime(),text:t.value.trim()}}).then(function(j){
        S.st.sched=(S.st.sched||[]).concat([j.sched]);
        hideSheet();toast('定好了，到点自动发出');
      }).catch(function(e){toast(e.message||'定不了','bad');});
    });
    b.appendChild(ok);
  });
}
function openRemind(){
  openPanel('设一个提醒',function(b){
    var ai=Object.values(S.st.ais).filter(function(a){return a.ownerId===S.uid;})[0];
    var d=document.createElement('input');d.type='datetime-local';d.className='rinp';
    var t=ta({placeholder:'提醒我做什么（100 字内）'});
    b.appendChild(fld('时间',d));b.appendChild(fld('内容',t));
    var ok=el('button','btn','设好');ok.type='button';ok.style.marginTop='10px';
    ok.addEventListener('click',function(){
      if(!d.value){toast('选个时间');return;}
      if(!t.value.trim()){toast('写点内容');return;}
      api('/api/remind',{body:{aiId:ai&&ai.id,at:new Date(d.value).getTime(),text:t.value.trim()}}).then(function(){
        hideSheet();toast('记下了，到点它会在私聊里叫你');
      }).catch(function(e){toast(e.message||'设不了','bad');});
    });
    b.appendChild(ok);
  });
}

function openSearch(){
  openPanel('搜索消息',function(b){
    var row=el('div','srow');
    var i=input({placeholder:'搜关键词，比如 集合、膝盖'});
    var btn=el('button','btn','搜');btn.type='button';
    row.appendChild(i);row.appendChild(btn);b.appendChild(row);
    var out=el('div','sres');b.appendChild(out);
    var go=function(){
      var q=i.value.trim();
      if(!q){toast('要搜什么');return;}
      out.textContent='';
      api('/api/search?q='+encodeURIComponent(q)).then(function(j){
        if(!j.total){out.appendChild(el('div','semp','没有找到'));return;}
        out.appendChild(el('div','scnt','共 '+j.total+' 条，显示最近 '+j.hits.length+' 条'));
        j.hits.forEach(function(h){
          var it=el('button','sitem');it.type='button';
          it.appendChild(el('div','sit',(h.convTitle||convName(convById(h.convId)))+' · '+nameOf(h.from)));
          it.appendChild(el('div','sib',h.text));
          it.appendChild(el('div','sid',fmtTime(h.ts)));
          it.addEventListener('click',function(){hideSheet();openConv(h.convId);});
          out.appendChild(it);
        });
      }).catch(function(e){toast(e.message||'搜索失败','bad');});
    };
    btn.addEventListener('click',go);
    i.addEventListener('keydown',function(e){if(e.key==='Enter')go();});
    setTimeout(function(){i.focus();},220);
  });
}
function openForward(msg){
  openPanel('转发到',function(b){
    b.appendChild(el('div','shint','点一个会话就发过去。'));
    S.st.convs.forEach(function(c){
      var row=el('button','pick');row.type='button';
      var a=el('div');
      if(c.type==='group'){ava(a,'group','群');a.classList.add('grp');}
      else{var aid=aiIds(c)[0]||c.members[0];ava(a,aid,nameOf(aid).slice(0,1));}
      row.appendChild(a);
      var tx=el('div','pickt');
      tx.appendChild(el('b',null,convName(c)));
      tx.appendChild(el('span',null,c.type==='group'?c.members.length+' 人':(aiIds(c).length?'和它的 AI':'私聊')));
      row.appendChild(tx);
      row.addEventListener('click',function(){
        api('/api/msg/forward',{body:{fromConv:S.cur,msgId:msg.id,toConv:c.id}}).then(function(){
          hideSheet();toast('已转发到 '+convName(c));
        }).catch(function(e){toast(e.message||'转发失败','bad');});
      });
      b.appendChild(row);
    });
  });
}
function openGroupSheet(c){
  var admin=c.admin||c.members[0];
  var mine=admin===S.uid;
  openPanel('群设置',function(b){
    b.appendChild(el('div','gtitle',(c.title||'群聊')+' · '+c.members.length+' 人'));
    b.appendChild(el('h4','sec','群公告'));
    b.appendChild(el('div','gann',c.announce?c.announce.text:'还没有公告'));
    if(mine){
      var t=ta({placeholder:'写一条公告，群里所有人都会看到'},c.announce?c.announce.text:'');
      b.appendChild(t);
      var sb=el('button','btn','发布公告');sb.type='button';
      sb.addEventListener('click',function(){
        api('/api/conv/announce',{body:{convId:c.id,text:t.value}}).then(function(j){
          c.announce=j.announce;
          (S.st.msgs[c.id]=S.st.msgs[c.id]||[]).push({id:'tmp-ann'+Date.now(),from:S.uid,type:'sys',kind:'text',text:'群公告：'+j.announce.text,ts:Date.now()});
          toast('公告已发布');renderChat();openGroupSheet(c);
        }).catch(function(e){toast(e.message||'发布失败','bad');});
      });
      b.appendChild(sb);
    }
    b.appendChild(el('h4','sec','群文件'));
    var fl=c.files||[];
    if(!fl.length)b.appendChild(el('div','semp','还没有群文件'));
    fl.forEach(function(f){
      var a=el('a','gfile');
      a.href=fileUrl(f.id);a.target='_blank';
      a.appendChild(el('span','gfn',f.name||'文件'));
      a.appendChild(el('span','gfs',Math.max(1,Math.round((f.bytes||0)/1024))+' KB'));
      b.appendChild(a);
    });
    var fu=el('button','btn ghost','上传群文件');fu.type='button';
    fu.addEventListener('click',function(){
      var inp=$('#fileany');
      inp.onchange=function(){
        var f=inp.files[0];inp.value='';
        if(!f)return;
        if(f.size>2*1024*1024){toast('文件最多 2MB','bad');return;}
        uploadBlob(f,{mime:f.type||'application/octet-stream',name:f.name}).then(function(up){
          return api('/api/conv/file',{body:{convId:c.id,fileId:up.id}});
        }).then(function(j){
          c.files=j.files;toast('已加入群文件');openGroupSheet(c);
        }).catch(function(e){toast(e.message||'上传失败','bad');});
      };
      inp.click();
    });
    b.appendChild(fu);
    b.appendChild(el('h4','sec','成员 '+c.members.length));
    var list=el('div','gmembers');
    c.members.forEach(function(uid){
      var row=el('div','gm');
      var a=el('div');ava(a,uid,nameOf(uid).slice(0,1));a.classList.add('sm');row.appendChild(a);
      var nm=el('div','gmn');
      nm.appendChild(el('b',null,nameOf(uid)+(uid===S.uid?'（你）':'')));
      nm.appendChild(el('span',null,isAi(uid)&&S.st.ais[uid]?(nameOf(S.st.ais[uid].ownerId)+'的 AI'):'人'));
      row.appendChild(nm);
      if(uid===admin)row.appendChild(el('span','gtag','群主'));
      if(mine&&uid!==S.uid){
        var mk=el('button','minibtn ghost','移出');mk.type='button';
        mk.addEventListener('click',function(){
          askSure('把 '+nameOf(uid)+' 移出这个群？').then(function(ok){
            if(!ok)return;
            api('/api/conv/kick',{body:{convId:c.id,uid:uid}}).then(function(){
              c.members=c.members.filter(function(x){return x!==uid;});
              toast('已移出');renderChat();openGroupSheet(c);
            }).catch(function(e){toast(e.message||'移出失败','bad');});
          });
        });
        row.appendChild(mk);
        var tr=el('button','minibtn ghost','设为群主');tr.type='button';
        tr.addEventListener('click',function(){
          askSure('把群主转给 '+nameOf(uid)+'？你就不能管理这个群了。').then(function(ok){
            if(!ok)return;
            api('/api/conv/admin',{body:{convId:c.id,uid:uid}}).then(function(j){
              c.admin=j.admin;toast('已转让');renderChat();openGroupSheet(c);
            }).catch(function(e){toast(e.message||'转让失败','bad');});
          });
        });
        row.appendChild(tr);
      }
      list.appendChild(row);
    });
    b.appendChild(list);
  });
}

/* ---------- 聊天背景（设备偏好，不上传） ---------- */
var CHATBG={'':'','mist':'linear-gradient(180deg,#0d1424,#101a2e)','ink':'linear-gradient(180deg,#08120f,#0f1d18)','sand':'linear-gradient(180deg,#191310,#231a12)'};
function applyChatBg(){
  var v=getLS('aistar.chatbg','');
  var m=$('#msgs');if(!m)return;
  m.classList.remove('hasbg');
  if(v&&CHATBG[v]){m.style.background=CHATBG[v];return;}
  if(v&&v.indexOf('data:')===0){m.style.background='linear-gradient(rgba(8,10,18,.74),rgba(8,10,18,.74)),url('+v+') center/cover no-repeat';m.classList.add('hasbg');return;}
  m.style.background='';
}
/* ---------- 设置面板 ---------- */
var sheetAi=null;
function showSheet(){
  $('#sheet').hidden=false;document.body.style.overflow='hidden';
  if(!history.state||!history.state.sheet)history.pushState({sheet:1},'');
}
var sheetClosing=false;
/* ---------- 页面内对话框：安卓 WebView 不实现 window.prompt/confirm，必须自己画 ---------- */
function askBox(title,def,opt){
  opt=opt||{};
  return new Promise(function(resolve){
    var old=document.getElementById('askovl');if(old)old.remove();
    var ov=el('div','askovl');ov.id='askovl';
    var card=el('div','askcard');
    card.appendChild(el('div','askt',title||''));
    var box=document.createElement(opt.multi?'textarea':'input');
    if(!opt.multi)box.type=opt.pwd?'password':'text';
    if(opt.multi)box.rows=opt.rows||4;
    box.className='askin';box.value=def||'';
    if(opt.readonly)box.readOnly=true;
    card.appendChild(box);
    var row=el('div','askrow');
    var cancel=el('button','btn ghost','取消');cancel.type='button';
    cancel.addEventListener('click',function(){ov.remove();resolve(null);});
    row.appendChild(cancel);
    if(opt.copy){
      var cp=el('button','btn ghost','复制');cp.type='button';
      cp.addEventListener('click',function(){
        try{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(box.value);toast('已复制');return;}}catch(e){}
        try{box.select();document.execCommand('copy');toast('已复制');}catch(e2){toast('复制不了，自己选中吧','bad');}
      });
      row.appendChild(cp);
    }
    var ok=el('button','btn','确定');ok.type='button';
    ok.addEventListener('click',function(){ov.remove();resolve(box.value);});
    row.appendChild(ok);
    card.appendChild(row);
    ov.appendChild(card);
    ov.addEventListener('click',function(e){if(e.target===ov){ov.remove();resolve(null);}});
    document.body.appendChild(ov);
    setTimeout(function(){try{box.focus();if(!opt.readonly)box.select();}catch(e){}},40);
    box.addEventListener('keydown',function(e){if(e.key==='Enter'&&!opt.multi){e.preventDefault();ov.remove();resolve(box.value);}});
  });
}
function askSure(text){
  return new Promise(function(resolve){
    var old=document.getElementById('askovl');if(old)old.remove();
    var ov=el('div','askovl');ov.id='askovl';
    var card=el('div','askcard');
    card.appendChild(el('div','askt',text||'确定吗？'));
    var row=el('div','askrow');
    var no=el('button','btn ghost','取消');no.type='button';no.addEventListener('click',function(){ov.remove();resolve(false);});
    var yes=el('button','btn','确定');yes.type='button';yes.addEventListener('click',function(){ov.remove();resolve(true);});
    row.appendChild(no);row.appendChild(yes);card.appendChild(row);ov.appendChild(card);
    ov.addEventListener('click',function(e){if(e.target===ov){ov.remove();resolve(false);}});
    document.body.appendChild(ov);
  });
}
var CARDOVL = null;

function cardInitial(n) { return String(n || '·').slice(0, 1); }

function closeCardView() {
  if (CARDOVL && CARDOVL.parentNode) CARDOVL.parentNode.removeChild(CARDOVL);
  CARDOVL = null;
}

function flipCard(paper) {
  if (!paper || paper.classList.contains('flip')) return;
  paper.classList.add('flip');
  setTimeout(function () {
    paper.classList.remove('flip');
    var f = paper.querySelector('.pfront'), b = paper.querySelector('.pback');
    if (f) f.hidden = !f.hidden;
    if (b) b.hidden = !b.hidden;
  }, 190);
}

function openCardView(card, opts) {
  opts = opts || {};
  closeCardView();
  var ov = el('div', 'cardovl');
  var paper = el('div', 'paper');
  var front = el('div', 'pface pfront');
  var cov = el('div', 'pcover');
  if (card.coverId) { var im = el('img'); im.src = fileUrl(card.coverId); cov.appendChild(im); }
  else if (card.cover) { var im2 = el('img'); im2.src = card.cover; cov.appendChild(im2); }
  else cov.appendChild(el('div', 'pinit', cardInitial(card.name)));
  front.appendChild(cov);
  var meta = el('div', 'pmeta');
  if (card.en) meta.appendChild(el('div', 'pen', String(card.en).toUpperCase()));
  meta.appendChild(el('div', 'pn', card.name || '未命名'));
  if (card.role) meta.appendChild(el('div', 'prole', card.role));
  var rows = el('div', 'prows');
  [['年龄', card.age], ['身高', card.height]].forEach(function (p) {
    if (!p[1]) return;
    var r = el('div', 'prow');
    r.appendChild(el('span', 'pk', p[0]));
    r.appendChild(el('span', 'pv', p[1]));
    rows.appendChild(r);
  });
  if (card.tags && card.tags.length) {
    var tr = el('div', 'prow');
    tr.appendChild(el('span', 'pk', '标签'));
    var tw = el('span', 'pv');
    card.tags.forEach(function (t) { tw.appendChild(el('span', 'ptag', t)); });
    tr.appendChild(tw);
    rows.appendChild(tr);
  }
  meta.appendChild(rows);
  if (card.story) meta.appendChild(el('div', 'pstory', card.story));
  front.appendChild(meta);
  front.appendChild(el('div', 'pflip', '点击卡片，翻到背面'));
  front.addEventListener('click', function () { flipCard(paper); });

  var back = el('div', 'pface pback');
  back.hidden = true;
  back.appendChild(el('div', 'pbackt', (card.name || '') + ' · 背 面'));
  back.appendChild(el('div', 'pflipback', card.flip || '这一面还是空的。'));
  var acts = el('div', 'pacts');
  if (opts.install) {
    var b = el('button', 'btn primary', '装这个');
    b.type = 'button';
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      b.disabled = true;
      api('/api/cards/install', { body: { id: card.id, aiId: opts.aiId } }).then(function () {
        return refresh();
      }).then(function () {
        toast(opts.aiName ? '装到 ' + opts.aiName + ' 上了' : '装好了');
        closeCardView();
      }).catch(function (e) { b.disabled = false; toast(e.message, 'bad'); });
    });
    acts.appendChild(b);
  }
  var bc = el('button', 'btn ghost', '关闭');
  bc.type = 'button';
  bc.addEventListener('click', function (ev) { ev.stopPropagation(); closeCardView(); });
  acts.appendChild(bc);
  back.appendChild(acts);
  back.addEventListener('click', function () { flipCard(paper); });

  paper.appendChild(front);
  paper.appendChild(back);
  ov.appendChild(paper);
  ov.addEventListener('click', function (ev) { if (ev.target === ov) closeCardView(); });
  document.body.appendChild(ov);
  CARDOVL = ov;
}

function openCardShop() {
  function mine() {
    var list = (S.st && S.st.ais) || [];
    for (var i = 0; i < list.length; i++) if (list[i].ownerId === S.uid) return list[i];
    return null;
  }
  api('/api/cards').then(function (r) {
    openPanel('角色卡商店', function (body) {
      body.appendChild(el('div', 'shint', '官方的卡，免费装。装的是设定，不带记忆、不带 Key。'));
      (r.cards || []).forEach(function (c) {
        var row = el('button', 'cscard');
        row.type = 'button';
        row.appendChild(el('span', 'csava', c.first || '·'));
        var t = el('div', 'cstext');
        t.appendChild(el('b', '', c.name + (c.en ? ' · ' + c.en : '')));
        t.appendChild(el('div', 'csrole', (c.role || '') + (c.age ? ' · ' + c.age : '')));
        var tg = el('div', 'cstags');
        (c.tags || []).forEach(function (x) { tg.appendChild(el('span', 'ptag', x)); });
        t.appendChild(tg);
        row.appendChild(t);
        row.appendChild(el('span', 'csgo', '看'));
        row.addEventListener('click', function () {
          hideSheet();
          api('/api/cards?id=' + encodeURIComponent(c.id)).then(function (d) {
            var m = mine();
            openCardView(d.card, { install: true, aiId: m ? m.id : undefined, aiName: m ? m.name : '' });
          }).catch(function (e) { toast(e.message, 'bad'); });
        });
        body.appendChild(row);
      });
      body.appendChild(el('p', 'note', '这些卡都是我们写的；想把自己的卡放上来，把导出的卡发给我们。'));
    });
  }).catch(function (e) { toast(e.message, 'bad'); });
}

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
  if(m.auto)card.appendChild(el('span','ms auto','自动'));
  var at=ageTxt(m.createdAt);if(at)card.appendChild(el('span','mage',at));
  if(editable){
    var e=el('button','del','改');e.type='button';e.title='改掉这条的内容';
    e.addEventListener('click',function(){
      askBox('改掉这条记忆：',m.value||'',{multi:true,rows:3}).then(function(v){
        if(v===null)return;
        api('/api/memory',{body:{aiId:aiId,id:m.id,value:v}}).then(function(j){
          S.st.memories[aiId]=j.memories;toast('已更新');openSheet(aiId);
        }).catch(function(err){toast(err.message,'bad');});
      });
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
    var nCall=input({id:'sCall',placeholder:'它怎么称呼你'});nCall.value=ai.call||'';body.appendChild(fld('称呼你',nCall));
    var nOpen=input({id:'sOpen',placeholder:'它平常怎么打招呼（会写进提示词）'});nOpen.value=ai.opener||'';body.appendChild(fld('开场白',nOpen));
    var nSt=document.createElement('select');nSt.id='sStatus';
    [['auto','自动（深夜会睡）'],['online','一直在线'],['busy','在忙'],['asleep','在睡']].forEach(function(o){
      var op=document.createElement('option');op.value=o[0];op.textContent=o[1];nSt.appendChild(op);
    });
    nSt.value=ai.status||'auto';body.appendChild(fld('状态',nSt));
    var nAct=input({id:'sAct',placeholder:'此刻在做什么（会进提示词，如：刚下班，在厨房煮面）'});nAct.value=ai.activity||'';body.appendChild(fld('此刻（最多 30 字）',nAct));
    var nAuto=input({id:'sAuto',type:'checkbox'});nAuto.checked=ai.autoMem!==false;
    var autoWrap=el('label','chk');autoWrap.appendChild(nAuto);autoWrap.appendChild(el('span',null,'自动记住重要的事（用它自己的 Key 提炼，每天最多一次）'));
    body.appendChild(autoWrap);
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
      var p={aiId:ai.id,name:nName.value.trim()||ai.name,tagline:nTag.value.trim(),persona:nPer.value.trim(),call:nCall.value.trim(),opener:nOpen.value.trim(),model:nMod.value.trim(),provider:nProv.value.trim(),status:nSt.value,activity:nAct.value.trim(),autoMem:Boolean(nAuto.checked)};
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
    body.appendChild(el('h4','sec','聊天背景（只在你这一台设备上）'));
    var bgrow=el('div','chiprow');
    [['','默认'],['mist','雾'],['ink','墨'],['sand','砂']].forEach(function(p){
      var b=el('button','chip'+(getLS('aistar.chatbg','')===p[0]?' on':''),p[1]);b.type='button';
      b.addEventListener('click',function(){setLS('aistar.chatbg',p[0]);applyChatBg();openSheet(ai.id);});
      bgrow.appendChild(b);
    });
    var bpic=el('input');bpic.type='file';bpic.accept='image/*';bpic.style.display='none';
    bpic.addEventListener('change',function(){
      var f=bpic.files&&bpic.files[0];if(!f)return;
      shrinkImage(f,1400).then(function(blob){
        var rd=new FileReader();
        rd.onload=function(){setLS('aistar.chatbg',String(rd.result));applyChatBg();openSheet(ai.id);toast('背景换好了');};
        rd.readAsDataURL(blob);
      }).catch(function(){toast('这张图读不了','bad');});
    });
    body.appendChild(bpic);
    var bbtn=el('button','btn ghost','用自己的图');bbtn.type='button';
    bbtn.addEventListener('click',function(){bpic.click();});
    if(getLS('aistar.chatbg','').indexOf('data:')===0){
      var bclr=el('button','btn ghost','恢复默认');bclr.type='button';
      bclr.addEventListener('click',function(){setLS('aistar.chatbg','');applyChatBg();openSheet(ai.id);});
      bgrow.appendChild(bbtn);bgrow.appendChild(bclr);
    } else bgrow.appendChild(bbtn);
    body.appendChild(bgrow);
    body.appendChild(el('h4','sec','角色卡'));
    var cardTip=el('div','shint','把这张卡发给朋友，他粘进自己的 AI 就能用同一套设定（不含记忆、不含 Key）。');
    body.appendChild(cardTip);
    var crow=el('div','actions');
    var cexp=el('button','btn ghost','导出这张卡');cexp.type='button';
    cexp.addEventListener('click',function(){
      api('/api/ai/card?aiId='+encodeURIComponent(ai.id)).then(function(r){
        var txt=JSON.stringify(r.card,null,2);
        try{ if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(txt); }catch(e){}
        askBox('这张卡，复制走',txt,{multi:true,rows:8,readonly:true,copy:true});
      }).catch(function(e){toast(e.message,'bad');});
    });
    var cimp=el('button','btn ghost','导入一张卡');cimp.type='button';
    cimp.addEventListener('click',function(){
      askBox('把别人给你的卡粘在这里','',{multi:true,rows:6}).then(function(txt){
        if(!txt)return;
        api('/api/ai/card',{body:{aiId:ai.id,card:txt}}).then(function(){return refresh();}).then(function(){toast('卡已装上');openSheet(ai.id);})
        .catch(function(e){toast(e.message,'bad');});
      });
    });
    crow.appendChild(cexp);crow.appendChild(cimp);body.appendChild(crow);
    var crow2=el('div','actions');
    var cview=el('button','btn ghost','我的档案卡');cview.type='button';
    cview.addEventListener('click',function(){hideSheet();openCardView(Object.assign({name:ai.name,tagline:ai.tagline}, ai.card||{}),{});});
    var cshop=el('button','btn ghost','角色卡商店');cshop.type='button';
    cshop.addEventListener('click',function(){hideSheet();openCardShop();});
    crow2.appendChild(cview);crow2.appendChild(cshop);body.appendChild(crow2);
    var cvrow=el('div','actions');
    var cvbtn=el('button','btn ghost','换封面');cvbtn.type='button';
    var cvpic=el('input');cvpic.type='file';cvpic.accept='image/*';cvpic.hidden=true;
    cvpic.addEventListener('change',function(){
      var f=cvpic.files&&cvpic.files[0];if(!f)return;
      shrinkImage(f,1000).then(function(blob){return uploadBlob(blob,{mime:blob.type||'image/jpeg',name:'cover'});}).then(function(r){
        return api('/api/ai/cover',{body:{aiId:ai.id,fileId:r.id}});
      }).then(function(){return refresh();}).then(function(){toast('封面换好了');openSheet(ai.id);}).catch(function(e){toast(e.message,'bad');});
    });
    cvbtn.addEventListener('click',function(){cvpic.click();});
    cvrow.appendChild(cvbtn);cvrow.appendChild(cvpic);body.appendChild(cvrow);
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

    var favs=(S.st.favs||[]);
    body.appendChild(el('h4','sec','我收藏的（'+favs.length+'）'));
    if(!favs.length)body.appendChild(el('p','note','在消息上长按 → 收藏，存下来的话在这里。'));
    favs.slice(0,20).forEach(function(f){
      var rf=el('div','favrow');
      rf.appendChild(el('div','favt',f.text));
      var del=el('button','minibtn','删');del.type='button';
      del.addEventListener('click',function(){
        api('/api/fav/delete',{body:{msgId:f.msgId}}).then(function(j){S.st.favs=j.favs;openSheet(aiId);}).catch(function(e){toast(e.message||'删不了','bad');});
      });
      rf.appendChild(del);body.appendChild(rf);
    });
    var sc=(S.st.sched||[]);
    body.appendChild(el('h4','sec','还没发的定时（'+sc.length+'）'));
    if(!sc.length)body.appendChild(el('p','note','在 + 面板里点「定时」，到点它会以你的身份发出去。'));
    sc.slice(0,20).forEach(function(x){
      var rs=el('div','favrow');
      rs.appendChild(el('div','favt',fmtTime(x.at)+' · '+x.text));
      var dc=el('button','minibtn','取消');dc.type='button';
      dc.addEventListener('click',function(){
        api('/api/sched/delete',{body:{id:x.id}}).then(function(){S.st.sched=sc.filter(function(y){return y.id!==x.id;});openSheet(aiId);}).catch(function(e){toast(e.message||'取消不了','bad');});
      });
      rs.appendChild(dc);body.appendChild(rs);
    });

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
    var wbtn=el("button","btn ghost","会员与额度 · 余额 "+money(creditNow()));wbtn.type="button";wbtn.style.marginTop="10px";
    wbtn.addEventListener("click",function(){openWallet();});
    body.appendChild(wbtn);
    body.appendChild(el("h4","sec","外观"));
    var bgRow=el("div","bgchips");
    BGS.forEach(function(p){
      var b=el("button","bgcard");b.type="button";b.setAttribute("data-bg",p[0]);
      var sw=el("div","bgc");sw.style.background=p[2];b.appendChild(sw);
      b.appendChild(el("div","bgn",p[1]));
      b.addEventListener("click",function(){setLS("aistar.bg",p[0]);applyBg(true);refreshBgChips();});
      bgRow.appendChild(b);
    });
    body.appendChild(bgRow);
    refreshBgChips();
    body.appendChild(tgl("跳过入场动画","aistar.skipIntro",false));
    if(IS_TOUCH)body.appendChild(tgl("触屏光效","aistar.fx",true));
    if(mine){
      body.appendChild(el("h4","sec","别人能对它做什么"));
      body.appendChild(sw("允许别人把它拉进群","allowInvite",ai.allowInvite!==false,ai.id));
      body.appendChild(sw("允许别人直接找它私聊","allowDm",ai.allowDm===true,ai.id));
body.appendChild(sw("允许它主动找你说话","proactive",ai.proactive===true,ai.id));
      body.appendChild(el("p","dirtip","关掉之后别人发起会被拦成一个请求，堆在你通讯录顶部，同意才会生效。"));
    }
    var pwdbtn=el('button','btn ghost','改密码');pwdbtn.type='button';pwdbtn.style.marginTop='14px';
    pwdbtn.addEventListener('click',function(){
      askBox('现在的密码','',{pwd:true}).then(function(op){
        if(op===null)return null;
        return askBox('新密码（至少 6 位）','',{pwd:true}).then(function(np){
          if(np===null)return null;
          return api('/api/pwd',{body:{oldPwd:op,newPwd:np}}).then(function(){toast('密码改好了');});
        });
      }).catch(function(e){toast(e.message||'改不了','bad');});
    });
    body.appendChild(pwdbtn);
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
  $('#tabMom').classList.toggle('on',t==='mom');
  $('#convs').hidden=t!=='msg';
  $('#dir').hidden=t!=='dir';
  $('#mom').hidden=t!=='mom';
  if(t==='dir')renderDir();else if(t==='mom')renderMom();else renderConvs();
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
  var af=el('div','addfriend');
  var afi=el('input','afinp');afi.type='tel';afi.placeholder='输入手机号找人（11 位）';
  var afb=el('button','minibtn','找人');afb.type='button';
  af.appendChild(afi);af.appendChild(afb);box.appendChild(af);
  var afout=el('div','afout');box.appendChild(afout);
  function doLook(){
    var v=String(afi.value||'').replace(/\D/g,'');
    if(v.length!==11){toast('手机号要 11 位','bad');return;}
    afout.textContent='';
    api('/api/lookup?phone='+v).then(function(r){
      var row=el('div','afrow');
      var av=el('div');ava(av,r.uid,(r.name||'?').slice(0,1));row.appendChild(av);
      var mid=el('div','mbody');
      mid.appendChild(el('b','mname',r.name));
      mid.appendChild(el('span','msub',r.aiName?('它的 AI：'+r.aiName):'还没有 AI'));
      row.appendChild(mid);
      var bt=el('button','minibtn',r.friend?'已是好友':'加为好友');bt.type='button';
      bt.disabled=!!r.friend;
      bt.addEventListener('click',function(){
        api('/api/friend',{body:{uid:r.uid}}).then(function(){
          toast('加上了');bt.textContent='已是好友';bt.disabled=true;refresh();
        }).catch(function(e){toast(e.message||'加不上','bad');});
      });
      row.appendChild(bt);
      afout.appendChild(row);
    }).catch(function(e){
      afout.appendChild(el('div','dirtip',e.status===404?'没有这个号码':'查不了：'+(e.message||'')));
    });
  }
  afb.addEventListener('click',doLook);
  afi.addEventListener('keydown',function(e){if(e.key==='Enter')doLook();});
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
  askBox('给这个群起个名字','新的群').then(function(title){
    if(title===null)return;
    api('/api/conv/group',{body:{title:String(title).trim()||'新的群',members:[]}}).then(function(j){
      return refresh().then(function(){setTab('msg');openConv(j.conv.id);toast('建好了，从通讯录把人拉进来');});
    }).catch(function(e){toast(e.message||'建不了','bad');});
  });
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
    mid.appendChild(el('span','msub',isA?('AI · 主人 '+owner+(ai&&ai.activity?' · '+ai.activity:'')):'人'));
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
$('#tabLogin').addEventListener('click',function(){setAuthMode('login');});
$('#tabReg').addEventListener('click',function(){setAuthMode('reg');});
$('#apwd').addEventListener('keydown',function(e){if(e.key==='Enter')login();});
$('#aname').addEventListener('keydown',function(e){if(e.key==='Enter')$('#apwd').focus();});
setAuthMode('login');
$('#myset').addEventListener('click',function(){
  var me=S.st&&S.st.users?S.st.users[S.uid]:null;
  if(me&&me.aiId&&S.st.ais[me.aiId])openSheet(me.aiId);
});
$('#back').addEventListener('click',function(){
  if(history.state&&history.state.chat)history.back();
  else $('#app').classList.remove('chatting');
});
$('#send').addEventListener('click',send);
$('#searchbtn').addEventListener('click',openSearch);
$('#ginfo').addEventListener('click',function(){
  var c=convById(S.cur);
  if(c&&c.type==='group')openGroupSheet(c);
});
$('#replyx').addEventListener('click',function(){setReply(null);});
var typeAt=0;
function pingTyping(){
  var c=convById(S.cur);
  if(!c||!S.tok)return;
  if(Date.now()-typeAt<3500)return;
  typeAt=Date.now();
  api('/api/typing',{body:{convId:c.id}}).catch(function(){});
}
$('#input').addEventListener('input',function(){grow();pingTyping();});
setInterval(function(){
  if(document.hidden||!S.tok||S.busy>0)return;
  var live=WS&&WS.readyState===1;
  if(live&&Date.now()-(window.__syncAt||0)<20000)return;
  window.__syncAt=Date.now();
  refresh().catch(function(){});
},6000);
setInterval(function(){if(S.tok)openWs();},15000);
var IS_TOUCH=!!(window.matchMedia&&window.matchMedia('(pointer: coarse)').matches);
$('#input').addEventListener('keydown',function(e){
  if(IS_TOUCH)return;
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send();}
});
$('#mention').addEventListener('click',openMention);
/* ---------- 朋友圈 ---------- */
var MO={pics:[],draft:'',busy:false};
function relTime(ts){
  var d=new Date(ts),n=new Date();
  var t0=new Date(n.getFullYear(),n.getMonth(),n.getDate()).getTime();
  var t1=new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
  var diff=Math.round((t0-t1)/86400000);
  if(diff<=0)return '今天 '+fmtTime(ts);
  if(diff===1)return '昨天 '+fmtTime(ts);
  if(diff<7)return diff+' 天前';
  return (d.getMonth()+1)+'月'+d.getDate()+'日';
}
function momShell(){
  if($('#mom-compose'))return;
  var box=$('#mom');
  var c=el('div','mom-compose');c.id='mom-compose';
  var ta=el('textarea','mom-inp');ta.id='mom-inp';ta.rows=2;ta.placeholder='这一刻的想法…';
  ta.value=MO.draft||'';
  ta.addEventListener('input',function(){MO.draft=ta.value;});
  c.appendChild(ta);
  var strip=el('div','mom-pics');strip.id='mom-pics';c.appendChild(strip);
  var bar=el('div','mom-bar');
  var pb=el('button','minibtn ghost','＋ 图片');pb.type='button';
  pb.addEventListener('click',function(){var f=$('#mopics-in');if(f)f.click();});
  bar.appendChild(pb);
  bar.appendChild(el('span','mom-bar-sp','最多 9 张，单张 2MB 内'));
  var go=el('button','btn primary sm','发布');go.type='button';go.id='mom-pub';
  go.addEventListener('click',publishMoment);
  bar.appendChild(go);
  c.appendChild(bar);
  box.appendChild(c);
  var l=el('div','mom-list');l.id='mom-list';box.appendChild(l);
}
function renderMomPics(){
  var strip=$('#mom-pics');if(!strip)return;
  strip.textContent='';
  MO.pics.forEach(function(p,i){
    var cell=el('div','mom-pic');
    var im=document.createElement('img');im.src=fileUrl(p.id);cell.appendChild(im);
    var x=el('button','mom-picx','×');x.type='button';
    x.addEventListener('click',function(){MO.pics.splice(i,1);renderMomPics();});
    cell.appendChild(x);strip.appendChild(cell);
  });
}
function renderMom(){
  momShell();renderMomPics();
  var box=$('#mom-list');if(!box)return;
  box.textContent='';
  var list=(S.st&&S.st.moments)||[];
  if(!list.length){box.appendChild(emptyBox('还没有朋友圈','发一条，好友能看到'));return;}
  list.forEach(function(m){
    var card=el('div','mom-card');
    var head=el('div','mom-head');
    head.appendChild(ava(el('div'),m.uid,String(m.name||'?').slice(0,1)));
    var ht=el('div','mom-ht');
    ht.appendChild(el('b','mom-hn',m.name+(m.mine?'（我）':'')));
    ht.appendChild(el('span','mom-ts',relTime(m.ts)));
    head.appendChild(ht);card.appendChild(head);
    if(m.text)card.appendChild(el('p','mom-text',m.text));
    if(m.media&&m.media.length){
      var g=el('div','mom-grid'+(m.media.length===1?' one':''));
      m.media.forEach(function(x){
        var im=document.createElement('img');im.className='mom-img';im.src=fileUrl(x.id);
        im.addEventListener('click',function(){viewImage(fileUrl(x.id));});
        g.appendChild(im);
      });
      card.appendChild(g);
    }
    var foot=el('div','mom-foot');
    var lk=el('button','mom-act'+(m.liked?' on':''),(m.liked?'♥ ':'♡ ')+(m.likes||0));
    lk.type='button';
    lk.addEventListener('click',function(){
      api('/api/moment/like',{body:{id:m.id}}).then(function(){return refresh();},function(e){toast(e.message);});
    });
    foot.appendChild(lk);
    var cm=el('button','mom-act','评论'+(m.comments.length?' '+m.comments.length:''));
    cm.type='button';
    cm.addEventListener('click',function(){
      askBox('评论 '+m.name,'').then(function(t){
        if(!t)return;
        api('/api/moment/comment',{body:{id:m.id,text:t}}).then(function(){return refresh();},function(e){toast(e.message);});
      });
    });
    foot.appendChild(cm);
    if(m.mine){
      var del=el('button','mom-act danger','删除');del.type='button';
      del.addEventListener('click',function(){
        askSure('删掉这条？').then(function(ok){
          if(!ok)return;
          api('/api/moment/delete',{body:{id:m.id}}).then(function(){return refresh();},function(e){toast(e.message);});
        });
      });
      foot.appendChild(del);
    }
    card.appendChild(foot);
    if(m.comments&&m.comments.length){
      var cl=el('div','mom-comments');
      m.comments.forEach(function(x){
        var row=el('div','mom-crow');
        row.appendChild(el('b','mom-cn',x.name+'：'));
        row.appendChild(el('span','mom-ct',x.text));
        cl.appendChild(row);
      });
      card.appendChild(cl);
    }
    box.appendChild(card);
  });
}
function publishMoment(){
  if(MO.busy)return;
  var ta=$('#mom-inp');
  var text=ta?ta.value.trim():'';
  if(!text&&!MO.pics.length){toast('写点什么，或者放张图');return;}
  MO.busy=true;
  api('/api/moment',{body:{text:text,media:MO.pics.map(function(p){return p.id;})}}).then(function(){
    MO.busy=false;MO.pics=[];MO.draft='';
    var t=$('#mom-inp');if(t)t.value='';
    renderMomPics();
    return refresh().then(function(){toast('发出去了');});
  },function(e){MO.busy=false;toast(e.message);});
}
function addMomentPics(files){
  var arr=Array.prototype.slice.call(files||[]);
  var room=9-MO.pics.length;
  if(room<=0){toast('最多 9 张');return;}
  arr=arr.slice(0,room);
  var i=0;
  function next(){
    if(i>=arr.length){renderMomPics();return;}
    var f=arr[i++];
    shrinkImage(f,1600).then(function(r){
      return uploadBlob(r.blob,{name:f.name||'图片',mime:r.blob.type||f.type,w:r.w,h:r.h}).then(function(j){MO.pics.push({id:j.id});});
    }).then(next,function(e){toast(e&&e.message||'这张图没传上去');next();});
  }
  next();
}


$('#tabMsg').addEventListener('click',function(){setTab('msg');});
$('#tabDir').addEventListener('click',function(){setTab('dir');});
$('#tabMom').addEventListener('click',function(){setTab('mom');});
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
/* 预设表：值、名字、预设卡上的缩略渐变（只用于预览，不参与页面配色） */
var BGS=[
  ["","极夜","linear-gradient(150deg,#101a33,#070a12 62%)"],
  ["nebula","星云","linear-gradient(150deg,#3a1e6e,#0a0716 62%)"],
  ["ink","墨绿","linear-gradient(150deg,#0e5a48,#04120e 62%)"],
  ["eclipse","日蚀","linear-gradient(150deg,#241038,#050409 62%)"],
  ["sand","暖砂","linear-gradient(150deg,#6b3a12,#140d07 62%)"]
];
/* ---------- 会员主题（在免费五套之后追加） ---------- */
BGS.push(["gilded","鎏金","linear-gradient(150deg,#6b4a12,#120c04 62%)",1]);
BGS.push(["aurora","极光","linear-gradient(150deg,#0a5c66,#040f16 62%)",1]);
BGS.push(["sakura","樱","linear-gradient(150deg,#7a2f47,#12070c 62%)",1]);
var LOCKED_BG_F=['gilded','aurora','sakura'];
/* ---------- 会员与额度 / 绘图 / 管理（2026-12-05） ---------- */
var ADM_LS='aistar.adminkey';
function isMemberNow(){var m=S.st&&S.st.member;return !!(m&&Number(m.until)>Date.now());}
function money(n){return '¥'+(Math.round((Number(n)||0)*100)/100).toFixed(2);}
function creditNow(){return (S.st&&S.st.wallet)?(Number(S.st.wallet.credits)||0):0;}
function fmtDay(ts){var d=new Date(Number(ts)||0);return (d.getMonth()+1)+'月'+d.getDate()+'日';}

function adminApi(payload){
  var k=getLS(ADM_LS,'');
  return fetch('/api/admin/commerce',{method:'POST',headers:{'content-type':'application/json','x-admin-key':k},body:JSON.stringify(payload)}).then(function(r){
    return r.json().catch(function(){return {};}).then(function(j){
      if(!r.ok||j.error){var e=new Error(j.error||('请求失败 '+r.status));e.status=r.status;throw e;}
      return j;
    });
  });
}

function openWallet(){
  openPanel('会员与额度',function(b){
    var head=el('div','walletcard');
    var bal=el('div','wbalance','—');
    var sub=el('div','wsub','加载中…');
    head.appendChild(bal);head.appendChild(sub);b.appendChild(head);
    var list=el('div','wlist');b.appendChild(list);
    function paint(w){
      if(!w)return;
      if(S.st){S.st.wallet=w.wallet;S.st.member=w.member;}
      bal.textContent=money(w.wallet.credits);
      var m=w.member;
      sub.textContent=(m&&Number(m.until)>Date.now()?'会员 · 到 '+fmtDay(m.until)+' 为止':'还不是会员')
        +' · 画图 '+(w.draw&&w.draw.ready?money(w.draw.price)+' 一张':'未开')
        +' · 官方 Key '+(w.official&&w.official.ready?'已就绪':'未配')
        +' · 微信支付 '+((w.pay&&w.pay.online)?'可用':'未配');
      list.textContent='';
      (w.plans||[]).forEach(function(p){
        var row=el('button','plancard');row.type='button';
        var l=el('div','planl');
        l.appendChild(el('b','planh',p.name));
        l.appendChild(el('span','pland','¥'+p.price+' · '+p.days+' 天 · 赠 '+p.credits+' 元额度'));
        row.appendChild(l);row.appendChild(el('span','plango','开通'));
        row.addEventListener('click',function(){buyPlan(p);});
        list.appendChild(row);
      });
      var rr=el('button','pick wrow');rr.type='button';
      var rw=el('div','pickt2');rw.appendChild(el('b','pickt','兑换码'));rw.appendChild(el('span','pickd','有码就输，直接到账'));
      rr.appendChild(rw);rr.addEventListener('click',redeem);list.appendChild(rr);
      var ad=el('button','pick wrow');ad.type='button';
      var aw=el('div','pickt2');aw.appendChild(el('b','pickt','管理（主人用）'));aw.appendChild(el('span','pickd','官方 Key / 绘图 Key / 兑换码 / 订单'));
      ad.appendChild(aw);ad.addEventListener('click',openAdmin);list.appendChild(ad);
      var ords=w.orders||[];
      if(ords.length){
        list.appendChild(el('h4','sec','最近的单'));
        ords.forEach(function(o){
          var r=el('div','orderrow');
          var t=el('div','orderl');
          t.appendChild(el('b','orderh',(o.planId==='pro_year'?'年卡':'月卡')+' · '+money(o.amount)));
          t.appendChild(el('span','orderd',(o.status==='paid'?'已到账':(o.status==='claimed'?'你说付了，等确认':'待支付'))+' · '+fmtDay(o.createdAt)));
          r.appendChild(t);
          if(o.status!=='paid'){
            if(o.payMode==='wx'){
              var qb=el('button','minibtn','看二维码');qb.type='button';
              qb.addEventListener('click',function(){
                api('/api/order/qr',{body:{orderId:o.id}}).then(showPayCard).catch(function(e){toast(e.message,'bad');});
              });
              r.appendChild(qb);
              var c3=el('button','minibtn','我付好了');c3.type='button';
              c3.addEventListener('click',function(){
                c3.disabled=true;
                api('/api/order/check',{body:{orderId:o.id}}).then(function(k){
                  if(k.paid){toast('到账了');load();}else{c3.disabled=false;toast(k.note||'还没收到钱','bad');}
                }).catch(function(e){c3.disabled=false;toast(e.message,'bad');});
              });
              r.appendChild(c3);
            } else {
              var c=el('button','minibtn','我付好了');c.type='button';
              c.addEventListener('click',function(){
                api('/api/order/claim',{body:{orderId:o.id}}).then(function(){toast('记下了，等确认');load();}).catch(function(e){toast(e.message,'bad');});
              });
              r.appendChild(c);
            }
          }
          list.appendChild(r);
        });
      }
      var tr=w.ledger||[];
      if(tr.length){
        list.appendChild(el('h4','sec','流水'));
        tr.forEach(function(x){
          var r=el('div','orderrow');
          var t=el('div','orderl');
          t.appendChild(el('b','orderh',(Number(x.amount)>0?'+':'')+money(x.amount)+' · '+(x.note||x.kind||'')));
          t.appendChild(el('span','orderd',fmtDay(x.ts)));
          r.appendChild(t);list.appendChild(r);
        });
      }
    }
    function load(){api('/api/wallet').then(paint).catch(function(e){sub.textContent=e.message||'打不开';});}
    function done(j){
      if(j&&j.wallet&&S.st)S.st.wallet=j.wallet;
      if(j&&j.member&&S.st)S.st.member=j.member;
      load();
    }
    function buyPlan(p){
      api('/api/order',{body:{planId:p.id}}).then(function(j){
        if(j.mode==='wx'&&j.qr){showPayCard(j);return;}
        toast(j.note||'下单了，等确认');load();
      }).catch(function(e){toast(e.message,'bad');});
    }
    function showPayCard(j){
      var o=j.order||{};var qr=j.qr||'';
      openPanel('扫码支付 '+money(o.amount),function(b){
        b.appendChild(el('p','note','用微信扫这个码付款，付完点「我付好了」，到账后自动开通。'));
        if(qr){var im=document.createElement('img');im.className='qrimg';im.src=qr;im.alt='微信支付二维码';b.appendChild(im);}
        else b.appendChild(el('p','note',j.note||'没拿到二维码'));
        var row=el('div','payrow');
        var ok=el('button','btn','我付好了');ok.type='button';
        ok.addEventListener('click',function(){
          ok.disabled=true;ok.textContent='正在查…';
          api('/api/order/check',{body:{orderId:o.id}}).then(function(k){
            if(k.paid){toast('到账了 '+money((k.wallet||{}).credits||0));openWallet();}
            else{ok.disabled=false;ok.textContent='我付好了';toast(k.note||'还没收到钱','bad');}
          }).catch(function(e){ok.disabled=false;ok.textContent='我付好了';toast(e.message,'bad');});
        });
        var back=el('button','btn ghost','返回');back.type='button';
        back.addEventListener('click',function(){openWallet();});
        row.appendChild(ok);row.appendChild(back);b.appendChild(row);
      });
    }
    function redeem(){
      askBox('兑换码','VIP-XXXXXXXX').then(function(v){
        if(!v)return;
        api('/api/redeem',{body:{code:String(v).trim()}}).then(function(j){toast(j.note||'到账了');done(j);})
          .catch(function(e){toast(e.message,'bad');});
      });
    }
    load();
  });
}

function openDraw(){
  var c=convById(S.cur);
  if(!c){toast('先选一个会话','bad');return;}
  askBox('画一张','',{multi:true,rows:3}).then(function(v){
    var p=String(v||'').trim();
    if(!p)return;
    toast('画着呢，好了会出现在这个会话里');
    api('/api/draw',{body:{convId:c.id,prompt:p}}).then(function(j){
      if(S.st&&j.credits!=null)S.st.wallet.credits=j.credits;
      toast('画好了 · 余额 '+money(j.credits));
      refresh();
    }).catch(function(e){toast(e.message||'画不出来','bad');});
  });
}

function openAdmin(){
  var go=function(){
    openPanel('管理',function(b){
      b.appendChild(el('p','note','只给主人用。管理员密钥存在这台设备的 localStorage 里，不上传。'));
      var rows=[
        ['官方 Key（DeepSeek）','没配自己 Key 的 AI 走这个，按 token 从主人的额度里扣',setOfficialKey],
        ['绘图 Key','兼容 /images/generations 的服务（火山 Ark / 中转站）',setDrawKey],
        ['生成兑换码','一次一批，发给别人用',genCodes],
        ['赠额度 / 开会员','按 uid 给（形如 u_xxxx）',grantOne],
        ['确认订单','把某笔单标成已付，并自动开通会员',confirmOrder],
        ['微信支付','商户号 / AppID / 证书序列号 / 商户私钥（pem 全文）',setWxPay]
      ];
      rows.forEach(function(it){
        var row=el('button','pick');row.type='button';
        var w=el('div','pickt2');w.appendChild(el('b','pickt',it[0]));w.appendChild(el('span','pickd',it[1]));
        row.appendChild(w);
        row.addEventListener('click',function(){it[2]();});
        b.appendChild(row);
      });
    });
  };
  var k=getLS(ADM_LS,'');
  if(!k){
    askBox('管理员密钥','').then(function(v){
      if(!v)return;
      setLS(ADM_LS,String(v).trim());go();
    });
    return;
  }
  go();
}
function setOfficialKey(){
  askBox('官方接口地址','https://api.deepseek.com/v1').then(function(base){
    if(base==null)return;
    askBox('官方模型名','deepseek-chat').then(function(md){
      if(md==null)return;
      askBox('官方 Key','sk-… 粘进来',{multi:true,rows:3}).then(function(v){
        if(!v)return;
        adminApi({official:{provider:String(base).trim()||undefined,model:String(md).trim()||undefined,apiKey:String(v).trim()}})
          .then(function(){toast('官方 Key 已保存');}).catch(function(e){toast(e.message,'bad');});
      });
    });
  });
}
function setDrawKey(){
  askBox('绘图接口地址','https://ark.cn-beijing.volces.com/api/v3').then(function(base){
    if(base==null)return;
    askBox('绘图模型名','doubao-seedream-3-0-t2i-250415').then(function(md){
      if(md==null)return;
      askBox('绘图 Key','粘进来',{multi:true,rows:3}).then(function(v){
        if(!v)return;
        adminApi({draw:{provider:String(base).trim()||undefined,model:String(md).trim()||undefined,apiKey:String(v).trim()}})
          .then(function(){toast('绘图 Key 已保存');}).catch(function(e){toast(e.message,'bad');});
      });
    });
  });
}
function setWxPay(){
  askBox('商户号 mchid','10 位数字').then(function(m){
    if(m==null)return;
    askBox('AppID','wx 开头的那串').then(function(ap){
      if(ap==null)return;
      askBox('证书序列号','商户平台 API 证书的序列号').then(function(sn){
        if(sn==null)return;
        askBox('商户私钥','apiclient_key.pem 全文粘进来（含 BEGIN/END 两行）',{multi:true,rows:6}).then(function(pk){
          if(!pk)return;
          adminApi({wx:{mchid:String(m).trim(),appid:String(ap).trim(),serial:String(sn).trim(),privateKey:String(pk).trim(),enabled:true}})
            .then(function(){toast('微信支付参数已保存');}).catch(function(e){toast(e.message,'bad');});
        });
      });
    });
  });
}
function genCodes(){
  askBox('天数,额度,数量','30,6,5').then(function(v){
    if(!v)return;
    var p=String(v).split(/[,，\s]+/);
    adminApi({redeemNew:{days:Number(p[0])||0,credits:Number(p[1])||0,count:Number(p[2])||1,note:'管理员生成'}})
      .then(function(j){
        var cs=(j.codes||[]).join('\n');
        askBox('这批码（'+(j.codes||[]).length+' 个）',cs,{multi:true,rows:8,readonly:true,copy:true});
      }).catch(function(e){toast(e.message,'bad');});
  });
}
function grantOne(){
  askBox('uid,金额','u_xxx,20').then(function(v){
    if(!v)return;
    var p=String(v).split(/[,，\s]+/);
    if(!p[0])return;
    adminApi({grant:{uid:p[0],amount:Number(p[1])||0,note:'管理员充值'}})
      .then(function(){toast('给了');}).catch(function(e){toast(e.message,'bad');});
  });
}
function confirmOrder(){
  askBox('订单号','o…').then(function(v){
    if(!v)return;
    adminApi({orderPaid:{orderId:String(v).trim()}}).then(function(){toast('已标记到账');}).catch(function(e){toast(e.message,'bad');});
  });
}

/* 锁标：每次重画 chip 时补/删「会员」角标 */
var _origBgChips=refreshBgChips;
refreshBgChips=function(){
  _origBgChips();
  var cards=document.querySelectorAll('.bgcard');
  for(var i=0;i<cards.length;i++){
    var id=cards[i].getAttribute('data-bg')||'';
    var locked=LOCKED_BG_F.indexOf(id)>=0;
    var ex=cards[i].querySelector('.bglock');
    if(locked&&!isMemberNow()){
      if(!ex){var sp=el('span','bglock','会员');cards[i].appendChild(sp);}
    }else if(ex&&ex.parentNode){ex.parentNode.removeChild(ex);}
  }
};
/* 未开会员点会员主题：拦在原监听之前（capture），并顺手把主题记到服务端 */
document.addEventListener('click',function(e){
  var t=e.target;
  while(t&&t!==document&&!(t.classList&&t.classList.contains('bgcard')))t=t.parentNode;
  if(!t||t===document)return;
  var id=t.getAttribute('data-bg')||'';
  var locked=LOCKED_BG_F.indexOf(id)>=0;
  if(locked&&!isMemberNow()){
    e.stopPropagation();e.preventDefault();
    toast('这套主题是会员的','bad');openWallet();return;
  }
  if(S.tok)api('/api/theme',{body:{bg:id}}).catch(function(){});
},true);

var BG_KEYS=['--bg','--aurora-top','--aurora-bottom','--aurora-shape','--veil','--band',
  '--blob-a','--blob-b','--blob-c','--blob-o1','--blob-o2','--blob-o3','--surface','--chat-glow'];
function reduceMotion(){return !!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);}
function syncThemeColor(){
  var m=document.querySelector('meta[name=theme-color]');if(!m)return;
  var v='';try{v=(getComputedStyle(document.body).getPropertyValue('--bg')||'').trim();}catch(e){}
  m.setAttribute('content',v||'#070a12');
}
/* 把「旧」配色冻结在 clone 自身，否则 clone 会跟着 body 的新 data-bg 一起变 */
function freezeAurora(node){
  var cs=getComputedStyle(document.body);
  BG_KEYS.forEach(function(k){var v=cs.getPropertyValue(k);if(v)node.style.setProperty(k,v.trim());});
}
function dropGhosts(){
  var gs=document.querySelectorAll('.aurora-ghost');
  for(var i=0;i<gs.length;i++)if(gs[i].parentNode)gs[i].parentNode.removeChild(gs[i]);
}
function applyBg(animate){
  var b=getLS("aistar.bg",""),aur=document.querySelector('.aurora'),ghost=null;
  if(animate&&!reduceMotion()&&aur){
    dropGhosts();
    ghost=aur.cloneNode(true);
    ghost.className='aurora aurora-ghost';
    freezeAurora(ghost);
    aur.parentNode.insertBefore(ghost,aur.nextSibling);
  }
  if(b)document.body.setAttribute("data-bg",b);
  else document.body.removeAttribute("data-bg");
  syncThemeColor();
  if(ghost){
    requestAnimationFrame(function(){ghost.style.opacity='0';});
    setTimeout(function(){if(ghost.parentNode)ghost.parentNode.removeChild(ghost);},360);
  }
}
/* 点 chip 只切高亮，不重建面板（面板是长表单，重建会丢滚动位置） */
function refreshBgChips(){
  var cur=getLS("aistar.bg",""),cards=document.querySelectorAll('.bgcard');
  for(var i=0;i<cards.length;i++){
    if(cards[i].getAttribute('data-bg')===cur)cards[i].classList.add('on');
    else cards[i].classList.remove('on');
  }
}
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
/* ---------- 媒体与好友：事件 ---------- */
function closeActs(){var a=$('#acts');if(a)a.hidden=true;}
function pickImage(cam){
  var inp=$('#filepic');
  inp.value='';
  if(cam)inp.setAttribute('capture','environment');else inp.removeAttribute('capture');
  inp.setAttribute('accept','image/*');
  inp.click();
}
$('#plus').addEventListener('click',function(e){e.stopPropagation();toggleEmo(false);var a=$('#acts');a.hidden=!a.hidden;});
document.addEventListener('click',function(e){
  var a=$('#acts');
  if(a&&!a.hidden&&!a.contains(e.target)&&e.target!==$('#plus')&&!$('#plus').contains(e.target))a.hidden=true;
  var p=$('#emopanel');
  if(p&&!p.hidden&&!p.contains(e.target)&&e.target!==$('#emobtn')&&!$('#emobtn').contains(e.target))p.hidden=true;
});
$('#emobtn').addEventListener('click',function(e){e.stopPropagation();toggleEmo();});
function sendLocation(){
  if(!navigator.geolocation)return toast('这个环境拿不到定位','bad');
  toast('正在定位…');
  navigator.geolocation.getCurrentPosition(function(p){
    var c=p.coords;
    postMsg({kind:'location',text:'我的位置',loc:{lat:c.latitude,lng:c.longitude,acc:Math.round(c.accuracy||0)}});
  },function(e){
    var msg='定位失败';
    if(e&&e.code===1)msg='没给定位权限';
    else if(e&&e.code===2)msg='定位不可用';
    else if(e&&e.code===3)msg='定位超时';
    toast(msg,'bad');
  },{enableHighAccuracy:true,timeout:15000,maximumAge:60000});
}
function openScan(){
  if(!('BarcodeDetector' in window)||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
    return toast('这个浏览器不支持扫码','bad');
  }
  var over=el('div','scanover');
  var vid=el('video','scanvid');vid.setAttribute('playsinline','');vid.muted=true;
  var tip=el('div','scantip','把二维码放进取景框');
  var shut=el('button','scanx','关');shut.type='button';
  over.appendChild(vid);over.appendChild(tip);over.appendChild(shut);document.body.appendChild(over);
  var stream=null,stop=false;
  var fin=function(txt,err){
    if(stop)return;stop=true;
    if(stream)stream.getTracks().forEach(function(t){t.stop();});
    if(over.parentNode)over.parentNode.removeChild(over);
    if(err)return toast(err,'bad');
    var inp=$('#input');inp.value=txt;grow();inp.focus();
    toast('扫到了，内容已填进输入框');
  };
  shut.addEventListener('click',function(){fin('','');});
  navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false}).then(function(s){
    stream=s;vid.srcObject=s;return vid.play();
  }).then(function(){
    var det=new window.BarcodeDetector({formats:['qr_code']});
    var loop=function(){
      if(stop)return;
      det.detect(vid).then(function(list){
        if(list&&list.length&&list[0].rawValue)return fin(String(list[0].rawValue).slice(0,500),'');
        setTimeout(loop,320);
      }).catch(function(){setTimeout(loop,500);});
    };
    loop();
  }).catch(function(){fin('','打不开摄像头');});
}
$('#actLoc').addEventListener('click',function(){closeActs();sendLocation();});
$('#actScan').addEventListener('click',function(){closeActs();openScan();});
$('#actPic').addEventListener('click',function(){closeActs();pickImage(false);});
$('#actCam').addEventListener('click',function(){closeActs();pickImage(true);});
var voiceMode=false;
function setVoiceMode(on){
  voiceMode=!!on;
  $('#composer').classList.toggle('rec',voiceMode);
  $('#voicetog').classList.toggle('on',voiceMode);
  $('#holdbar').hidden=!voiceMode;
  if(voiceMode){try{$('#input').blur();}catch(e){}toggleEmo(false);closeActs();}
  else{$('#holdbtn').classList.remove('on');$('#holdbtn').textContent='按住 说话';}
}
$('#voicetog').addEventListener('click',function(){setVoiceMode(!voiceMode);});
$('#actFile').addEventListener('click',function(){closeActs();var f=$('#fileany');f.value='';f.click();});
$('#actPlan').addEventListener('click',function(){closeActs();openPlan();});
$('#filepic').addEventListener('change',function(){
  var f=this.files&&this.files[0];
  if(f)sendImage(f);
});
$('#filestk').addEventListener('change',function(){
  var f=this.files&&this.files[0];
  if(f)sendSticker(f);
});
$('#mopics-in').addEventListener('change',function(){
  addMomentPics(this.files);
  this.value='';
});
$('#fileany').addEventListener('change',function(){
  var f=this.files&&this.files[0];
  if(f)sendFile(f);
});
$('#holdcancel').addEventListener('click',function(){
  setVoiceMode(false);
  $('#holdbtn').classList.remove('on');
  $('#holdbtn').textContent='按住 说话';
});
var holdDown=false,holdReady=false;
$('#holdbtn').addEventListener('pointerdown',function(e){
  e.preventDefault();
  if(holdDown)return;
  holdDown=true;
  var btn=this;
  btn.classList.add('on');btn.textContent='松开发送 · 0.0″';
  recStart().then(function(){
    if(!holdDown){recStop();return;}
    holdReady=true;
    REC.tick=setInterval(function(){
      var s=((Date.now()-REC.t0)/1000).toFixed(1);
      btn.textContent='松开发送 · '+s+'″';
    },200);
  }).catch(function(err){
    holdDown=false;holdReady=false;
    if(REC.tick){clearInterval(REC.tick);REC.tick=null;}
    btn.classList.remove('on');btn.textContent='按住 说话';
    $('#holdbar').hidden=!voiceMode;
    toast((err&&err.message)||'拿不到麦克风','bad');
  });
});
["pointerup","pointercancel","pointerleave"].forEach(function(k){
  $('#holdbtn').addEventListener(k,function(){
    if(!holdDown)return;
    holdDown=false;
    if(REC.tick){clearInterval(REC.tick);REC.tick=null;}
    this.classList.remove('on');this.textContent='按住 说话';
    $('#holdbar').hidden=!voiceMode;
    if(!holdReady){recStop();return;}
    holdReady=false;
    sendVoice();
  });
});

/* ---------- 启动 ---------- */
try{S.tok=localStorage.getItem('aistar.tok')||'';}catch(e){}
if(S.tok)openWs();
applyChatBg();
var auto=fillFromUrl();
if(S.tok){
  refresh().catch(function(){logout();if(auto)login();});
}else if(auto){
  login();
}

/* ---------- 视频通话（1 对 1，信令复用 WS） ---------- */
var CALL={on:false,pc:null,stream:null,conv:null,peer:'',peerName:'',mode:'video',muted:false,incoming:null,pending:[]};
var RTC_CFG={iceServers:[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}]};
function wsSendMsg(o){if(WS&&WS.readyState===1){try{WS.send(JSON.stringify(o));}catch(e){}}}
function callUi(show){var o=$('#callov');if(o){o.hidden=!show;if(!show)o.classList.remove('ringing');}}
function callState(t){var s=$('#callState');if(s)s.textContent=t||'';}
function callBar(show){var b=$('#callbar');if(b)b.hidden=!show;}
function convTitleOf(id){var c=convById(id);if(!c)return '';if(c.type==='dm'){var a=aiIds(c)[0];return a?nameOf(a):c.title;}return c.title;}
function sigSend(data){if(!CALL.conv||!CALL.peer)return;wsSendMsg({type:'sig',convId:CALL.conv,to:CALL.peer,data:data});}
function callMode(mode){
  CALL.mode=(mode==='audio'?'audio':'video');
  var near=$('#callNear'),av=$('#callAv'),far=$('#callFar');
  var audio=CALL.mode==='audio';
  if(far)far.hidden=false;
  if(near)near.hidden=audio||!CALL.stream;
  if(av)av.hidden=!audio;
  if(audio){var n=$('#callAvName');if(n)n.textContent=CALL.peerName||'—';}
}
function mediaFor(mode){
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)return Promise.reject(new Error('这个浏览器拿不到麦克风'));
  if(mode==='audio')return navigator.mediaDevices.getUserMedia({audio:true}).catch(function(){throw new Error('拿不到麦克风，检查一下权限');});
  return navigator.mediaDevices.getUserMedia({video:{width:640,height:480},audio:true}).catch(function(){
    return navigator.mediaDevices.getUserMedia({audio:true}).catch(function(){throw new Error('拿不到摄像头或麦克风，检查一下权限');});
  });
}
function newPc(){
  var pc=new RTCPeerConnection(RTC_CFG);
  pc.onicecandidate=function(e){if(e.candidate)sigSend({kind:'ice',candidate:e.candidate});};
  pc.ontrack=function(e){
    var far=$('#callFar');
    if(far&&e.streams&&e.streams[0])far.srcObject=e.streams[0];
    callState('通话中');
  };
  pc.onconnectionstatechange=function(){
    if(pc.connectionState==='failed')callState('连接失败，换个网络试试');
    else if(pc.connectionState==='disconnected')callState('网络不稳…');
  };
  return pc;
}
function attachLocal(pc){
  if(!CALL.stream)return;
  CALL.stream.getTracks().forEach(function(t){pc.addTrack(t,CALL.stream);});
  if(CALL.mode!=='audio'){var near=$('#callNear');if(near){near.srcObject=CALL.stream;near.hidden=false;}}
}
function flushPending(pc){
  var q=CALL.pending||[];CALL.pending=[];
  q.forEach(function(cd){pc.addIceCandidate(cd).catch(function(){});});
}
function pickCall(kind){
  var mode=kind==='audio'?'audio':'video';
  var c=convById(S.cur);if(!c)return;
  var others=c.members.filter(function(id){return !isAi(id)&&id!==S.uid;});
  if(!others.length){toast('这里没有可通话的人');return;}
  if(others.length===1){startCall(others[0],mode);return;}
  openPanel('和谁通话',function(box){
    others.forEach(function(id){
      var row=el('button','pick');row.type='button';
      row.appendChild(el('b','pickt',nameOf(id)));
      row.addEventListener('click',function(){hideSheet();startCall(id,mode);});
      box.appendChild(row);
    });
  });
}
function startCall(peerUid,kind){
  if(CALL.on){toast('正在通话中');return;}
  kind=(kind==='audio'?'audio':'video');
  CALL.conv=S.cur;CALL.peer=peerUid;CALL.muted=false;CALL.incoming=null;CALL.pending=[];
  CALL.peerName=nameOf(peerUid);
  $('#callWho').textContent=CALL.peerName;
  $('#callRing').hidden=true;callUi(true);callState('正在呼叫…');
  callMode(kind);
  mediaFor(kind).then(function(st){
    CALL.stream=st;CALL.on=true;callBar(true);
    var pc=CALL.pc=newPc();attachLocal(pc);
    return pc.createOffer().then(function(off){return pc.setLocalDescription(off);}).then(function(){
      sigSend({kind:'invite',sdp:pc.localDescription,mode:kind});
      callState('等待对方接听…');
    });
  }).catch(function(e){
    if(CALL.peer)sigSend({kind:'hangup'});
    endCall(false);
    toast((e&&e.message)||'拿不到摄像头或麦克风');
  });
}
function answerCall(){
  var inc=CALL.incoming;if(!inc)return;
  CALL.conv=inc.convId;CALL.peer=inc.from;CALL.muted=false;CALL.pending=[];
  $('#callWho').textContent=inc.fromName||nameOf(inc.from);
  $('#callRing').hidden=true;callUi(true);callState('接听中…');
  CALL.peerName=inc.fromName||nameOf(inc.from);
  callMode((inc.data&&inc.data.mode)||'video');
  mediaFor((inc.data&&inc.data.mode)||'video').then(function(st){
    CALL.stream=st;CALL.on=true;callBar(true);
    var pc=CALL.pc=newPc();attachLocal(pc);
    return pc.setRemoteDescription(inc.data.sdp).then(function(){
      flushPending(pc);
      return pc.createAnswer();
    }).then(function(ans){return pc.setLocalDescription(ans);}).then(function(){
      sigSend({kind:'answer',sdp:pc.localDescription});
      callState('通话中');
    });
  }).catch(function(e){
    sigSend({kind:'hangup'});
    endCall(false);
    toast((e&&e.message)||'接听失败');
  });
}
function onSig(d){
  var data=(d&&d.data)||{};
  if(data.kind==='invite'){
    if(CALL.on||CALL.incoming){wsSendMsg({type:'sig',convId:d.convId,to:d.from,data:{kind:'busy'}});return;}
    CALL.incoming={convId:d.convId,from:d.from,fromName:d.fromName,data:data};
    CALL.conv=d.convId;CALL.peer=d.from;CALL.pending=[];
    $('#ringWho').textContent=(d.fromName||nameOf(d.from))+(convTitleOf(d.convId)?' · '+convTitleOf(d.convId):'');
    $('#callWho').textContent=d.fromName||nameOf(d.from);
    $('#callov').classList.add('ringing');
    var rt=$('#ringText');if(rt)rt.textContent=((data.mode==='audio')?'邀请你语音通话':'邀请你视频通话');
    $('#callRing').hidden=false;callUi(true);callState('来电');
    return;
  }
  if(data.kind==='answer'){
    if(!CALL.pc)return;
    CALL.pc.setRemoteDescription(data.sdp).then(function(){flushPending(CALL.pc);callState('通话中');},function(){});
    return;
  }
  if(data.kind==='ice'){
    if(!CALL.pc||!data.candidate)return;
    if(CALL.pc.remoteDescription)CALL.pc.addIceCandidate(data.candidate).catch(function(){});
    else CALL.pending.push(data.candidate);
    return;
  }
  if(data.kind==='reject'){toast('对方没接');endCall(false);return;}
  if(data.kind==='busy'){toast('对方正在通话');endCall(false);return;}
  if(data.kind==='hangup'){if(CALL.on||CALL.incoming){toast('通话结束了');endCall(false);}return;}
}
function endCall(notify){
  if(notify&&CALL.peer)sigSend({kind:'hangup'});
  if(CALL.pc){try{CALL.pc.close();}catch(e){}}
  if(CALL.stream)CALL.stream.getTracks().forEach(function(t){t.stop();});
  var far=$('#callFar'),near=$('#callNear');
  if(far)far.srcObject=null;
  if(near){near.srcObject=null;near.hidden=true;}
  callBar(false);
  CALL={on:false,pc:null,stream:null,conv:null,peer:'',peerName:'',mode:'video',muted:false,incoming:null,pending:[]};
  var av=$('#callAv');if(av)av.hidden=true;
  var ring=$('#callRing');if(ring)ring.hidden=true;
  callUi(false);callState('');
  var mb=$('#callMute');if(mb)mb.textContent='静音';
}
function toggleMute(){
  if(!CALL.stream)return;
  CALL.muted=!CALL.muted;
  CALL.stream.getAudioTracks().forEach(function(t){t.enabled=!CALL.muted;});
  var b=$('#callMute');if(b)b.textContent=CALL.muted?'取消静音':'静音';
}
$('#callbtn').addEventListener('click',function(){pickCall('video');});
$('#voicecallbtn').addEventListener('click',function(){pickCall('audio');});
$('#callHang').addEventListener('click',function(){endCall(true);});
$('#callMute').addEventListener('click',toggleMute);
$('#ringYes').addEventListener('click',answerCall);
$('#ringNo').addEventListener('click',function(){if(CALL.incoming)sigSend({kind:'reject'});endCall(false);});


})();
