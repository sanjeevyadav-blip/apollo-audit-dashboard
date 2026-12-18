/* AI Audit Check (page 10): how often the AI audit matched the human-validated answer, and how much audit time AI saves.
   Source: AI audit tab (gid 1277479338) of the ticket workbook — one row per consult x checklist parameter.
   Patient names (column D) are never requested. Manual-audit baseline times come from CC.load() (PDS audit sheets). */
(function(){
  "use strict";
  var FILE="1KlB3BOa5VRWux7_6ZTJyP13rA9SRtYoLrBjvtLUcaKU", GID="1277479338";
  var COLS=["ORDER_AUTO_ID","AUDIT_TYPE","DOCTOR_DISPLAY_NAME","AUDIT_BATCH_DATE","CODE","AI_VALUE","HUMAN_VALUE","EFFECTIVE_VALUE","PARAMETER_CATEGORY","AUDIT_STATUS","AUDITED_BY","ASSIGNED_AT","AUDITED_AT"];
  var DEF_SEL="select A,B,C,E,F,G,H,I,J,K,L,M,N";
  var MAX_MIN=180;
  var MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  var C_AI="var(--accent)", C_HU="#E0A64B", C_BAD="#E37060", C_OK="#5FBF7A";

  function esc(s){ return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
  function fi(n){ return (n==null||isNaN(n)) ? "—" : Math.round(n).toLocaleString("en-IN"); }
  function f1(n,d){ return (n==null||isNaN(n)||!isFinite(n)) ? "—" : n.toFixed(d==null?1:d); }
  function pc(a,b){ return b ? a/b*100 : null; }
  function pf(n,d){ return n==null ? "—" : f1(n,d==null?1:d)+"%"; }
  function dl(iso){ return iso ? (+iso.slice(8,10))+" "+MON[+iso.slice(5,7)-1] : "—"; }
  function dlY(iso){ return iso ? dl(iso)+" "+iso.slice(0,4) : "—"; }
  function median(a){ if(!a.length) return null; var s=a.slice().sort(function(x,y){ return x-y; }), m=s.length>>1; return s.length%2 ? s[m] : (s[m-1]+s[m])/2; }
  /* outlier cut-off (Tukey): anything above Q3 + 1.5 x IQR is left out of time figures */
  function q(a,p){ var s=a.slice().sort(function(x,y){ return x-y; }); if(!s.length) return null; var i=(s.length-1)*p, lo=Math.floor(i), hi=Math.ceil(i); return s[lo]+(s[hi]-s[lo])*(i-lo); }
  function fenceOf(a){ if(a.length<8) return MAX_MIN; var q1=q(a,.25), q3=q(a,.75); return Math.min(MAX_MIN, q3+1.5*(q3-q1)); }
  var AIFENCE=MAX_MIN;
  function okMin(m){ return m!=null && m>0 && m<=AIFENCE; }
  function mean(a){ return a.length ? a.reduce(function(s,x){ return s+x; },0)/a.length : null; }
  function pill(v, g, a){ if(v==null) return '<span class="muted">—</span>'; var c=v>=g?"g":(v>=a?"a":"r"); return '<span class="pill '+c+'">'+f1(v)+'%</span>'; }
  function pad2(n){ n=+n; return (n<10?"0":"")+n; }
  function addD(iso,n){ var d=new Date(iso+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
  function nice(code){ return String(code||"").toLowerCase().replace(/_/g," ").replace(/\bhopi\b/g,"HOPI").replace(/^./,function(c){ return c.toUpperCase(); }); }
  function catNice(c){ c=String(c||"").trim(); return c ? c.charAt(0)+c.slice(1).toLowerCase() : "—"; }
  function clean(v){ return String(v==null?"":v).replace(/"/g,"").trim().toUpperCase(); }

  /* "12/4/2026", "12/4/2026 8:35:20", "2026-12-04 08:35:20" -> {iso, ms} */
  function parseDT(s){
    s=String(s||"").trim(); if(!s) return null; var m, y, mo, d, h=0, mi=0, se=0, ap="";
    if((m=s.match(/^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+),(\d+))?/))){ y=+m[1]; mo=+m[2]+1; d=+m[3]; h=+(m[4]||0); mi=+(m[5]||0); se=+(m[6]||0); }
    else if((m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/))){ y=+m[1]; mo=+m[2]; d=+m[3]; h=+(m[4]||0); mi=+(m[5]||0); se=+(m[6]||0); }
    else if((m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i))){ mo=+m[1]; d=+m[2]; y=+m[3]; h=+(m[4]||0); mi=+(m[5]||0); se=+(m[6]||0); ap=(m[7]||"").toUpperCase(); }
    else return null;
    if(ap==="AM" && h===12) h=0; if(ap==="PM" && h!==12) h+=12;
    if(y<2015||y>2099||mo<1||mo>12||d<1||d>31) return null;
    return {iso:y+"-"+pad2(mo)+"-"+pad2(d), ms:Date.UTC(y,mo-1,d,h,mi,se)};
  }
  function parseCSV(text){
    var rows=[],row=[],field="",q=false;
    for(var i=0;i<text.length;i++){ var ch=text[i];
      if(q){ if(ch==='"'){ if(text[i+1]==='"'){field+='"';i++;} else q=false; } else field+=ch; }
      else { if(ch==='"') q=true; else if(ch===","){row.push(field);field="";} else if(ch==="\r"){} else if(ch==="\n"){row.push(field);rows.push(row);row=[];field="";} else field+=ch; } }
    if(field.length||row.length){row.push(field);rows.push(row);}
    return rows;
  }
  function gviz(tq){
    var url="https://docs.google.com/spreadsheets/d/"+FILE+"/gviz/tq?tqx=out:csv&gid="+GID+"&tq="+encodeURIComponent(tq)+"&_ts="+Date.now();
    function go(n){ return fetch(url,{cache:"no-store"}).then(function(r){ if(!r.ok) throw new Error("http "+r.status); return r.text(); })
      .then(function(t){ if(/^\s*<(!doctype|html)/i.test(t)) throw new Error("the AI audit tab is not shared or returned an error page"); return parseCSV(t); })
      .catch(function(e){ if(n<=0) throw e; return new Promise(function(r){ setTimeout(r,1500); }).then(function(){ return go(n-1); }); }); }
    return go(2);
  }
  function colLetter(idx){ var n=idx+1,s=""; while(n>0){ var r=(n-1)%26; s=String.fromCharCode(65+r)+s; n=Math.floor((n-1)/26);} return s; }
  function same(row){ if(!row||row.length<COLS.length) return false; for(var i=0;i<COLS.length;i++){ if(String(row[i]).trim().toUpperCase()!==COLS[i]) return false; } return true; }
  /* read only the 13 columns used (never PATIENT_DISPLAY_NAME); if the tab's columns move, find them by name */
  function loadAI(){
    return gviz(DEF_SEL).then(function(rows){ if(same(rows[0])) return rows; throw new Error("moved"); })
      .catch(function(e){ if(!/moved|400/.test(e.message||"")) throw e;
        return gviz("select * limit 1").then(function(h){ var hdr=(h[0]||[]).map(function(x){ return String(x).trim().toUpperCase(); });
          var idx=COLS.map(function(c){ return hdr.indexOf(c); }); if(idx[0]<0||idx[4]<0||idx[5]<0||idx[7]<0) throw new Error("AI audit tab columns not found");
          return gviz("select "+idx.map(function(i){ return i<0?null:colLetter(i); }).filter(Boolean).join(",")).then(function(rows){
            var got=(rows[0]||[]).map(function(x){ return String(x).trim().toUpperCase(); });
            return [COLS].concat(rows.slice(1).map(function(r){ return COLS.map(function(c){ var k=got.indexOf(c); return k<0?"":r[k]; }); })); }); }); })
      .then(function(rows){
        var P=[], O={};
        for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r||!r[0]) continue;
          var oid=String(r[0]).trim(), code=String(r[4]||"").trim(); if(!oid||!code) continue;
          var ai=clean(r[5]), hu=clean(r[6]), ef=clean(r[7]), fin=ef||hu;
          var st=String(r[9]||"").trim().toUpperCase(), asg=parseDT(r[11]), aud=parseDT(r[12]), bd=parseDT(r[3]);
          var o=O[oid]; if(!o){ o=O[oid]={o:oid, type:String(r[1]||"").trim()||"—", doc:String(r[2]||"").trim()||"—", bd:bd?bd.iso:null, by:String(r[10]||"").trim().toLowerCase(),
              asg:asg?asg.ms:null, asgIso:asg?asg.iso:null, aud:aud?aud.ms:null, ad:aud?aud.iso:null, st:st, params:[]};
            o.done = st==="AUDITED" && !!aud; o.min = (o.done && o.asg!=null) ? (o.aud-o.asg)/60000 : null; }
          var p={o:o, code:code, cat:String(r[8]||"").trim().toUpperCase()||"—", ai:ai, fin:fin};
          o.params.push(p); P.push(p); }
        var orders=Object.keys(O).map(function(k){ return O[k]; });
        return {params:P, orders:orders};
      });
  }

  /* ---------- auditor names: "priyanka.desai@…" <-> "Dr. Priyanka" in the manual sheets ---------- */
  function tok(s){ s=String(s||"").toLowerCase().replace(/@.*/,"").replace(/^(dr|dt)[.\s]+/,""); return (s.split(/[^a-z]+/).filter(Boolean)[0])||""; }
  function sameP(a,b){ if(!a||!b) return false; var n=Math.min(5,a.length,b.length); return n>=3 && a.slice(0,n)===b.slice(0,n); }
  function emailName(e){ var l=String(e||"").replace(/@.*/,""); if(!l) return "(not yet validated)"; return l.split(/[._]+/).filter(Boolean).map(function(w){ return w.charAt(0).toUpperCase()+w.slice(1); }).join(" "); }
  var MANUAL_NAMES=[];
  function valName(email){ var t=tok(email); for(var i=0;i<MANUAL_NAMES.length;i++){ if(sameP(t, tok(MANUAL_NAMES[i]))) return MANUAL_NAMES[i]; } return emailName(email); }

  /* ---------- state ---------- */
  var AI=null, BASE=null, BASE_SAVED=false, F={basis:"v", from:"", to:"", cat:"", val:"", type:""}, BASEWIN="nov", SORT={}, DOCQ="", DOCALL=false, TB={};
  try{ var sv=JSON.parse(localStorage.getItem("ai_filters")||"null"); if(sv&&typeof sv==="object"){ ["basis","cat","val","type"].forEach(function(k){ if(sv[k]!=null) F[k]=sv[k]; }); } var bw=localStorage.getItem("ai_basewin2"); if(bw) BASEWIN=bw; }catch(e){}
  function saveF(){ try{ localStorage.setItem("ai_filters", JSON.stringify({basis:F.basis, cat:F.cat, val:F.val, type:F.type})); localStorage.setItem("ai_basewin2", BASEWIN); }catch(e){} }

  function oDate(o){ return F.basis==="b" ? o.bd : (o.ad||o.asgIso); }
  function inScope(o){ var d=oDate(o); if(F.from && (!d||d<F.from)) return false; if(F.to && (!d||d>F.to)) return false;
    if(F.val && o.by!==F.val) return false; if(F.type && o.type!==F.type) return false; return true; }
  function pOk(p){ return !F.cat || p.cat===F.cat; }

  function stats(ps){
    var S={n:0, agree:0, cm:{}, finFail:0, aiFail:0, caught:0, missed:0, fa:0, na:0, aiPass:0, finPass:0};
    ["PASS","FAIL","NA"].forEach(function(a){ S.cm[a]={PASS:0,FAIL:0,NA:0}; });
    ps.forEach(function(p){ S.n++; var a=p.ai, f=p.fin; if(S.cm[a]&&S.cm[a][f]!=null) S.cm[a][f]++;
      if(a===f) S.agree++; if(f==="FAIL") S.finFail++; if(a==="FAIL") S.aiFail++; if(a==="PASS") S.aiPass++; if(f==="PASS") S.finPass++;
      if(a==="FAIL"&&f==="FAIL") S.caught++; else if(f==="FAIL") S.missed++; else if(a==="FAIL") S.fa++; else if(a!==f) S.na++; });
    S.agreePct=pc(S.agree,S.n); S.catchPct=pc(S.caught,S.finFail); S.precPct=pc(S.caught,S.aiFail); S.missPct=pc(S.missed,S.n); S.faPct=pc(S.fa,S.n);
    return S;
  }
  function score(ps, key){ var p=0,f=0; ps.forEach(function(x){ if(x[key]==="PASS") p++; else if(x[key]==="FAIL") f++; }); return (p+f) ? p/(p+f)*100 : null; }
  function orderStats(orders){
    var full=0, n=0, aiS=[], fiS=[], gap=[];
    orders.forEach(function(o){ var ps=o.params.filter(pOk); if(!ps.length) return; n++;
      if(ps.every(function(p){ return p.ai===p.fin; })) full++;
      var a=score(ps,"ai"), f=score(ps,"fin"); if(a!=null) aiS.push(a); if(f!=null) fiS.push(f); if(a!=null&&f!=null) gap.push(a-f); });
    return {n:n, full:full, fullPct:pc(full,n), aiScore:mean(aiS), finScore:mean(fiS), gap:mean(gap)};
  }
  function groupBy(list, keyFn){ var m={}, order=[]; list.forEach(function(x){ var k=keyFn(x); if(k==null) return; if(!m[k]){ m[k]=[]; order.push(k); } m[k].push(x); }); return {m:m, keys:order}; }

  /* ---------- charts ---------- */
  function lineChart(labels, series, opt){
    opt=opt||{}; var W=opt.w||620, H=opt.h||220, L=46, Rm=14, T=16, B=28, n=labels.length;
    var vals=[]; series.forEach(function(sr){ if(sr.flat!=null) vals.push(sr.flat); (sr.vals||[]).forEach(function(v){ if(v!=null&&isFinite(v)) vals.push(v); }); });
    if(!vals.length) return '<div class="empty" style="font-size:12px">No data in this range.</div>';
    var lo=opt.zero?0:Math.min.apply(null,vals), hi=Math.max.apply(null,vals); if(hi===lo){ hi+=1; lo=Math.max(opt.zero?0:-1e9, lo-1); }
    var padv=(hi-lo)*0.12; hi+=padv; if(!opt.zero) lo-=padv; if(opt.max!=null) hi=Math.min(hi,opt.max); if(opt.min!=null) lo=Math.max(lo,opt.min);
    function X(i){ return L+(n===1?(W-L-Rm)/2:i*(W-L-Rm)/(n-1)); } function Y(v){ return T+(hi-v)/(hi-lo)*(H-T-B); }
    var fmt=opt.fmt||function(v){ return f1(v,0); };
    var s='<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(opt.label||"trend")+'">';
    var tk=[0,1,2,3].map(function(k){ return lo+(hi-lo)*k/3; });
    s+='<g class="grid">'+tk.map(function(t){ return '<line x1="'+L+'" x2="'+(W-Rm)+'" y1="'+Y(t).toFixed(1)+'" y2="'+Y(t).toFixed(1)+'"/>'; }).join("")+'</g>';
    s+=tk.map(function(t){ return '<text x="'+(L-6)+'" y="'+(Y(t)+3.5).toFixed(1)+'" text-anchor="end">'+fmt(t)+'</text>'; }).join("");
    var every=Math.max(1,Math.ceil(n/12));
    labels.forEach(function(l,i){ if(i%every===0||i===n-1) s+='<text x="'+X(i).toFixed(1)+'" y="'+(H-9)+'" text-anchor="middle">'+esc(l)+'</text>'; });
    series.forEach(function(sr){
      if(sr.flat!=null){ s+='<line x1="'+L+'" x2="'+(W-Rm)+'" y1="'+Y(sr.flat).toFixed(1)+'" y2="'+Y(sr.flat).toFixed(1)+'" stroke="'+sr.color+'" stroke-width="2" stroke-dasharray="6 4"><title>'+esc(sr.name+': '+fmt(sr.flat))+'</title></line>'; return; }
      var seg=[], segs=[]; sr.vals.forEach(function(v,i){ if(v==null||!isFinite(v)){ if(seg.length) segs.push(seg); seg=[]; } else seg.push([X(i),Y(v),v,i]); }); if(seg.length) segs.push(seg);
      segs.forEach(function(g){ if(g.length>1) s+='<polyline fill="none" stroke="'+sr.color+'" stroke-width="2" points="'+g.map(function(p){ return p[0].toFixed(1)+","+p[1].toFixed(1); }).join(" ")+'"/>'; });
      segs.forEach(function(g){ g.forEach(function(p){ s+='<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3" fill="'+sr.color+'" stroke="var(--surface)" stroke-width="1.5"><title>'+esc(sr.name+" · "+labels[p[3]]+": "+fmt(p[2])+(sr.tip?sr.tip(p[3]):""))+'</title></circle>'; }); });
    });
    return s+'</svg>';
  }
  function legend(series){ return '<div class="leg">'+series.map(function(s){ return '<span><i'+(s.flat!=null?' class="dash" style="color:'+s.color+'"':' style="background:'+s.color+'"')+'></i>'+esc(s.name)+'</span>'; }).join("")+'</div>'; }
  function hbar(label, sub, v, max, color, txt){ var w=max? Math.max(0,Math.min(100, v/max*100)) : 0;
    return '<div class="hb"><div class="l" title="'+esc(label)+'">'+esc(label)+(sub?'<small>'+sub+'</small>':'')+'</div><div class="t"><i style="width:'+w.toFixed(1)+'%;background:'+color+'"></i></div><b>'+(txt!=null?txt:f1(v))+'</b></div>'; }

  /* ---------- sortable tables ---------- */
  function table(id, cols, rows, def){
    TB[id]={cols:cols, rows:rows}; if(!SORT[id]) SORT[id]=def||{k:cols[1].k, d:-1};
    return '<div class="tbl-wrap" id="tw_'+id+'">'+tableInner(id)+'</div>';
  }
  function tableInner(id){
    var t=TB[id], so=SORT[id], rows=t.rows.slice();
    if(id==="doc"){ var q=DOCQ.trim().toLowerCase(); if(q) rows=rows.filter(function(r){ return String(r.name).toLowerCase().indexOf(q)>=0; }); }
    rows.sort(function(a,b){ var x=a[so.k], y=b[so.k]; if(x==null&&y==null) return 0; if(x==null) return 1; if(y==null) return -1; return (typeof x==="string" ? x.localeCompare(y) : x-y)*so.d; });
    var total=rows.length; if(id==="doc" && !DOCALL && !DOCQ) rows=rows.slice(0,30);
    var h='<table class="ai-tbl"><thead><tr>'+t.cols.map(function(c){ return '<th data-t="'+id+'" data-k="'+c.k+'" class="'+(c.num?"num ":"")+(so.k===c.k?"sorted":"")+'" title="'+esc(c.tip||"Sort")+'">'+c.h+(so.k===c.k?(so.d>0?" ▲":" ▼"):"")+'</th>'; }).join("")+'</tr></thead><tbody>';
    h+=rows.length ? rows.map(function(r){ return '<tr>'+t.cols.map(function(c){ var v=c.f?c.f(r):(r[c.k]==null?"—":esc(r[c.k])); return '<td class="'+(c.num?"num":"")+(c.cls?" "+c.cls:"")+'">'+v+'</td>'; }).join("")+'</tr>'; }).join("") : '<tr><td colspan="'+t.cols.length+'" class="empty">Nothing in this range.</td></tr>';
    h+='</tbody></table>';
    if(id==="doc" && !DOCQ && total>30) h+='<p class="desc" style="margin-top:8px"><button class="btn" type="button" id="docAll">'+(DOCALL?"Show top 30 only":"Show all "+total+" doctors")+'</button></p>';
    return h;
  }
  function redrawTable(id){ var el=document.getElementById("tw_"+id); if(el) el.innerHTML=tableInner(id); }

  /* ---------- page ---------- */
  function render(){
    var allO=AI.orders.filter(inScope), done=allO.filter(function(o){ return o.done; }), pend=allO.filter(function(o){ return !o.done; });
    var ps=[]; done.forEach(function(o){ o.params.forEach(function(p){ if(pOk(p)) ps.push(p); }); });
    var S=stats(ps), OS=orderStats(done);
    var dates=done.map(function(o){ return oDate(o); }).filter(Boolean).sort(), dFrom=dates[0], dTo=dates[dates.length-1];
    var h='';
    if(!done.length){ document.getElementById("content").innerHTML='<div class="panel empty">No validated AI audits in this range'+(pend.length?' ('+pend.length+' still waiting for review)':'')+'.</div>'; return; }

    /* time */
    var T=timeBlock(done);

    /* 01 headline */
    h+='<div class="section-label"><span class="n">01</span>At a glance &middot; '+esc(dlY(dFrom))+' &ndash; '+esc(dlY(dTo))+(F.cat?' &middot; '+esc(catNice(F.cat))+' parameters':'')+'</div>';
    h+='<div class="ai-tiles">'+
      tile("acc","Consults AI-audited", fi(done.length), fi(S.n)+' parameters checked'+(pend.length?' &middot; <b>'+fi(pend.length)+'</b> waiting for review':''))+
      tile(S.agreePct>=90?"good":(S.agreePct>=80?"mid":"bad"),"AI matched the human", pf(S.agreePct), fi(S.agree)+' of '+fi(S.n)+' answers were the same')+
      tile(OS.fullPct>=50?"good":(OS.fullPct>=25?"mid":"bad"),"Consults AI got fully right", pf(OS.fullPct), fi(OS.full)+' of '+fi(OS.n)+' consults needed no change by the auditor')+
      tile(S.catchPct>=80?"good":(S.catchPct>=50?"mid":"bad"),"Failures the AI caught", pf(S.catchPct), fi(S.caught)+' of '+fi(S.finFail)+' FAILs found by the human were also FAIL by AI')+
      tile(S.missPct<=5?"good":(S.missPct<=10?"mid":"bad"),"Missed failures", pf(S.missPct), fi(S.missed)+' answers: AI said PASS/NA, human said FAIL')+
      tile(S.precPct>=80?"good":(S.precPct>=60?"mid":"bad"),"AI FAIL was right", pf(S.precPct), 'of '+fi(S.aiFail)+' AI FAILs, '+fi(S.caught)+' were confirmed &middot; '+fi(S.fa)+' false alarms')+
      tile("acc","Score: AI vs final", f1(OS.aiScore)+' / '+f1(OS.finScore), 'average consult score (PASS &divide; PASS+FAIL) &middot; AI is <b>'+f1(Math.abs(OS.gap))+'</b> pts '+(OS.gap>=0?'higher':'lower'))+
      tile(T.saved!=null&&T.saved>0?"good":"acc","Audit time per consult", T.aiMed!=null?f1(T.aiMed)+' min':'—', T.baseMed!=null ? 'manual full audit: <b>'+f1(T.baseMed)+' min</b>'+(T.saved!=null?' &middot; '+(T.saved>=0?'saves ':'takes longer by ')+'<b>'+f1(Math.abs(T.savedP),0)+'%</b>':'') : (BASE?'no manual audits in the baseline window':'loading manual audit times…'))+
      '</div>';

    /* insights */
    h+=insights(S, OS, done, ps, T);

    /* 02 weekly view */
    h+=weekly(dFrom, dTo, T);

    /* 02 matrix + answers */
    h+='<div class="section-label"><span class="n">03</span>AI answer vs final answer &middot; where the AI and the auditor disagree</div>';
    h+='<div class="ai-row2"><div class="panel"><h2>Answer matrix</h2><p class="desc">Rows = what the AI said, columns = the final (human) answer. Green = AI right; red = a failure the AI missed; amber = AI said FAIL but the human did not (false alarm); grey = NA mix-ups.</p>'+matrix(S)+'</div>';
    h+='<div class="panel"><h2>How the AI leans</h2><p class="desc">Share of answers marked PASS / FAIL / NA by the AI and by the auditor. If the AI marks PASS far more often than the auditor, it is too lenient and misses failures.</p>';
    ["PASS","FAIL","NA"].forEach(function(v){ var a=S.cm[v].PASS+S.cm[v].FAIL+S.cm[v].NA, f=S.cm.PASS[v]+S.cm.FAIL[v]+S.cm.NA[v];
      h+=hbar(v+" · AI", fi(a)+' answers', pc(a,S.n), 100, C_AI, pf(pc(a,S.n)))+hbar(v+" · final", fi(f)+' answers', pc(f,S.n), 100, C_HU, pf(pc(f,S.n))); });
    h+='</div></div>';

    /* 03 by parameter + category */
    var byP=groupBy(ps, function(p){ return p.code; }), prow=byP.keys.map(function(k){ var x=stats(byP.m[k]); return {name:nice(k), code:k, cat:catNice(byP.m[k][0].cat), n:x.n, agree:x.agreePct, finFail:x.finFail, caught:x.caught, catchP:x.catchPct, missed:x.missed, fa:x.fa, na:x.na, aiFailP:pc(x.aiFail,x.n), finFailP:pc(x.finFail,x.n)}; });
    var byC=groupBy(ps, function(p){ return p.cat; });
    h+='<div class="section-label"><span class="n">04</span>Where the AI fails &middot; accuracy by checklist parameter &amp; category</div>';
    h+='<div class="ai-row2" style="grid-template-columns:minmax(0,1fr) minmax(0,2fr)"><div class="panel"><h2>By category</h2><p class="desc">Clinical checks vs operational checks.</p>'+
      byC.keys.map(function(k){ var x=stats(byC.m[k]); return '<div style="margin-bottom:12px"><div class="st-ct" style="font-weight:700;font-size:13px">'+esc(catNice(k))+' <span class="muted" style="font-weight:400;font-size:11.5px">'+fi(x.n)+' answers</span></div>'+
        hbar("Matched human","",x.agreePct,100,C_AI,pf(x.agreePct))+hbar("Failures caught",fi(x.caught)+' of '+fi(x.finFail),x.catchPct,100,C_OK,pf(x.catchPct))+hbar("Missed failures",fi(x.missed)+' answers',x.missPct,100,C_BAD,pf(x.missPct))+hbar("False alarms",fi(x.fa)+' answers',x.faPct,100,C_HU,pf(x.faPct))+'</div>'; }).join("")+
      '</div><div class="panel"><h2>Agreement by parameter</h2><p class="desc">Lowest agreement first. Bar = % of answers where the AI matched the auditor.</p>'+
      prow.slice().sort(function(a,b){ return a.agree-b.agree; }).map(function(r){ return hbar(r.name, r.cat+' &middot; '+fi(r.missed)+' missed &middot; '+fi(r.fa)+' false alarms', r.agree, 100, r.agree>=90?C_OK:(r.agree>=75?C_HU:C_BAD), pf(r.agree)); }).join("")+'</div></div>';
    h+='<div class="panel" style="margin-top:16px"><h2>Parameter detail</h2><p class="desc">Click a column to sort. <b>Missed</b> = AI said PASS/NA, auditor said FAIL. <b>False alarm</b> = AI said FAIL, auditor said PASS/NA. <b>NA mix-up</b> = PASS vs NA disagreements.</p>'+
      table("par",[{k:"name",h:"Parameter",cls:"nm"},{k:"cat",h:"Category"},{k:"n",h:"Answers",num:1,f:function(r){ return fi(r.n); }},{k:"agree",h:"AI matched human",num:1,f:function(r){ return pill(r.agree,90,75); }},
        {k:"finFailP",h:"Human FAIL rate",num:1,f:function(r){ return pf(r.finFailP); }},{k:"aiFailP",h:"AI FAIL rate",num:1,f:function(r){ return pf(r.aiFailP); }},{k:"finFail",h:"Human FAILs",num:1,f:function(r){ return fi(r.finFail); }},
        {k:"catchP",h:"Failures caught",num:1,f:function(r){ return r.finFail?pill(r.catchP,80,50)+' <span class="muted">('+fi(r.caught)+')</span>':'<span class="muted">no FAILs</span>'; }},
        {k:"missed",h:"Missed",num:1,f:function(r){ return fi(r.missed); }},{k:"fa",h:"False alarm",num:1,f:function(r){ return fi(r.fa); }},{k:"na",h:"NA mix-up",num:1,f:function(r){ return fi(r.na); }}],
        prow, {k:"agree", d:1})+'</div>';

    /* 04 trend by date */
    var byD=groupBy(done, function(o){ return oDate(o); }), days=byD.keys.sort();
    var dRows=days.map(function(d){ var os=byD.m[d], pp=[]; os.forEach(function(o){ o.params.forEach(function(p){ if(pOk(p)) pp.push(p); }); }); var x=stats(pp), y=orderStats(os);
      var mins=os.map(function(o){ return o.min; }).filter(okMin);
      return {d:d, lbl:dl(d), orders:os.length, n:x.n, agree:x.agreePct, catchP:x.catchPct, missP:x.missPct, full:y.fullPct, aiS:y.aiScore, fiS:y.finScore, med:median(mins)}; });
    var sr1=[{name:"AI matched human %",color:C_AI,vals:dRows.map(function(r){ return r.agree; })},{name:"Failures caught %",color:C_OK,vals:dRows.map(function(r){ return r.catchP; })},{name:"Consults fully right %",color:C_HU,vals:dRows.map(function(r){ return r.full; })}];
    var sr2=[{name:"AI score",color:C_AI,vals:dRows.map(function(r){ return r.aiS; })},{name:"Final (human) score",color:C_HU,vals:dRows.map(function(r){ return r.fiS; })}];
    h+='<div class="section-label"><span class="n">05</span>Day by day &middot; by '+(F.basis==="b"?"consult (batch) date":"validated date")+' &middot; is the AI getting better?</div>';
    h+='<div class="ai-row2"><div class="panel ai-chart"><h2>Accuracy trend</h2>'+legend(sr1)+lineChart(dRows.map(function(r){ return r.lbl; }), sr1, {zero:1, max:100, fmt:function(v){ return f1(v,0)+"%"; }, label:"accuracy by day"})+'</div>'+
      '<div class="panel ai-chart"><h2>Consult score: AI vs final</h2><p class="desc" style="margin:0">The gap is how much the AI over-scores consults before the auditor corrects it.</p>'+legend(sr2)+lineChart(dRows.map(function(r){ return r.lbl; }), sr2, {fmt:function(v){ return f1(v,0); }, label:"score by day"})+'</div></div>';
    h+='<div class="panel" style="margin-top:16px">'+table("day",[{k:"d",h:"Date",f:function(r){ return esc(dlY(r.d)); }},{k:"orders",h:"Consults",num:1,f:function(r){ return fi(r.orders); }},{k:"n",h:"Answers",num:1,f:function(r){ return fi(r.n); }},
      {k:"agree",h:"AI matched human",num:1,f:function(r){ return pill(r.agree,90,75); }},{k:"full",h:"Consults fully right",num:1,f:function(r){ return pf(r.full); }},{k:"catchP",h:"Failures caught",num:1,f:function(r){ return pf(r.catchP); }},{k:"missP",h:"Missed failures",num:1,f:function(r){ return pf(r.missP); }},
      {k:"aiS",h:"AI score",num:1,f:function(r){ return f1(r.aiS); }},{k:"fiS",h:"Final score",num:1,f:function(r){ return f1(r.fiS); }},{k:"med",h:"Median audit time (min)",num:1,f:function(r){ return f1(r.med); }}], dRows, {k:"d", d:-1})+'</div>';

    /* 05 by doctor */
    var byDoc=groupBy(done, function(o){ return o.doc; });
    var docRows=byDoc.keys.map(function(k){ var os=byDoc.m[k], pp=[]; os.forEach(function(o){ o.params.forEach(function(p){ if(pOk(p)) pp.push(p); }); }); var x=stats(pp), y=orderStats(os);
      return {name:k, orders:os.length, n:x.n, agree:x.agreePct, full:y.fullPct, finFail:x.finFail, missed:x.missed, fa:x.fa, catchP:x.catchPct, aiS:y.aiScore, fiS:y.finScore, gap:y.gap}; });
    h+='<div class="section-label"><span class="n">06</span>By doctor &middot; where the AI&rsquo;s view of a doctor differs most from the auditor&rsquo;s</div>';
    h+='<div class="panel"><div class="tbar"><input type="search" id="docQ" placeholder="Search doctor…" value="'+esc(DOCQ)+'"><span class="desc" style="margin:0">'+fi(docRows.length)+' doctors &middot; sorted by missed failures; click a column to sort. Score gap = AI score &minus; final score (positive = AI too generous).</span></div>'+
      table("doc",[{k:"name",h:"Doctor",cls:"nm"},{k:"orders",h:"Consults",num:1,f:function(r){ return fi(r.orders); }},{k:"agree",h:"AI matched human",num:1,f:function(r){ return pill(r.agree,90,75); }},{k:"full",h:"Consults fully right",num:1,f:function(r){ return pf(r.full,0); }},
        {k:"finFail",h:"Human FAILs",num:1,f:function(r){ return fi(r.finFail); }},{k:"missed",h:"Missed by AI",num:1,f:function(r){ return fi(r.missed); }},{k:"fa",h:"False alarms",num:1,f:function(r){ return fi(r.fa); }},
        {k:"catchP",h:"Failures caught",num:1,f:function(r){ return r.finFail?pf(r.catchP,0):'<span class="muted">—</span>'; }},{k:"aiS",h:"AI score",num:1,f:function(r){ return f1(r.aiS); }},{k:"fiS",h:"Final score",num:1,f:function(r){ return f1(r.fiS); }},
        {k:"gap",h:"Score gap",num:1,f:function(r){ return r.gap==null?"—":'<b style="color:'+(r.gap>10?'var(--crit)':'inherit')+'">'+(r.gap>0?'+':'')+f1(r.gap)+'</b>'; }}], docRows, {k:"missed", d:-1})+'</div>';

    /* 06 by validator */
    var byV=groupBy(done, function(o){ return o.by||"—"; });
    var vRows=byV.keys.map(function(k){ var os=byV.m[k], pp=[]; os.forEach(function(o){ o.params.forEach(function(p){ if(pOk(p)) pp.push(p); }); }); var x=stats(pp), y=orderStats(os);
      var mins=os.map(function(o){ return o.min; }).filter(okMin); var nm=valName(k), bm=T.baseBy[nm];
      var med=median(mins), bmed=bm?median(bm):null;
      return {name:nm, orders:os.length, agree:x.agreePct, chg:os.length?(x.n-x.agree)/os.length:null, full:y.fullPct, missed:x.missed, fa:x.fa, med:med, mean:mean(mins), bmed:bmed, bn:bm?bm.length:0, saved:(med!=null&&bmed!=null)?bmed-med:null, savedP:(med!=null&&bmed)?(bmed-med)/bmed*100:null}; });
    h+='<div class="section-label"><span class="n">07</span>By validating auditor &middot; how much each auditor changes, and how fast they validate</div>';
    h+='<div class="panel"><p class="desc">An auditor who changes far more (or fewer) answers than the others may be applying the checklist differently &mdash; worth a calibration. Manual time = the same person&rsquo;s full manual PDS audits in the baseline window chosen in section 07.</p>'+
      table("val",[{k:"name",h:"Auditor",cls:"nm"},{k:"orders",h:"Consults validated",num:1,f:function(r){ return fi(r.orders); }},{k:"agree",h:"AI matched",num:1,f:function(r){ return pill(r.agree,90,75); }},{k:"chg",h:"Answers changed per consult",num:1,f:function(r){ return f1(r.chg); }},
        {k:"full",h:"Accepted AI as-is",num:1,f:function(r){ return pf(r.full,0); }},{k:"missed",h:"FAILs added",num:1,f:function(r){ return fi(r.missed); }},{k:"fa",h:"AI FAILs overturned",num:1,f:function(r){ return fi(r.fa); }},
        {k:"med",h:"AI audit time (median min)",num:1,f:function(r){ return f1(r.med); }},{k:"bmed",h:"Manual audit time (median min)",num:1,f:function(r){ return r.bmed==null?'<span class="muted">—</span>':f1(r.bmed)+' <span class="muted">('+fi(r.bn)+')</span>'; }},
        {k:"savedP",h:"Time saved",num:1,f:function(r){ return r.saved==null?"—":'<b style="color:'+(r.saved>=0?'var(--good)':'var(--crit)')+'">'+(r.saved>=0?'':'&minus;')+f1(Math.abs(r.saved))+' min ('+f1(r.savedP,0)+'%)</b>'; }}], vRows, {k:"orders", d:-1})+'</div>';

    /* 07 time */
    h+=T.html;

    /* 08 downloads */
    h+='<div class="section-label"><span class="n">09</span>Download</div><div class="panel"><p class="desc">Excel with every AI-vs-auditor disagreement in the current filters (no patient names), plus the parameter, doctor, auditor, day and audit-time tables.</p><button class="btn" type="button" id="dlX">Download Excel</button> <span class="desc" id="dlMsg"></span></div>';

    document.getElementById("content").innerHTML=h;
    var wsi=document.getElementById("wStart"); if(wsi) wsi.addEventListener("change", function(){ if(/^\d{4}-\d{2}-\d{2}$/.test(wsi.value)){ WSTART=wsi.value; try{ localStorage.setItem("ai_wstart", WSTART); }catch(e){} render(); } });
    var q=document.getElementById("docQ"); if(q) q.addEventListener("input", function(){ DOCQ=q.value; redrawTable("doc"); });
    var bw=document.getElementById("fBase"); if(bw) bw.addEventListener("change", function(){ BASEWIN=bw.value; saveF(); render(); });
    document.getElementById("dlX").addEventListener("click", function(){ download(done, prow, dRows, docRows, vRows); });
  }
  function tile(cls, k, v, s){ return '<div class="ai-tile '+cls+'"><div class="k">'+k+'</div><div class="v">'+v+'</div><div class="s">'+s+'</div></div>'; }
  function matrix(S){
    var V=["PASS","FAIL","NA"], h='<table class="cm"><thead><tr><th></th><th colspan="3">Final (human) answer</th></tr><tr><th></th>'+V.map(function(v){ return '<th>'+v+'</th>'; }).join("")+'</tr></thead><tbody>';
    V.forEach(function(a){ var rt=S.cm[a].PASS+S.cm[a].FAIL+S.cm[a].NA;
      h+='<tr><th class="rh">AI '+a+'</th>'+V.map(function(f){ var n=S.cm[a][f], cls=a===f?"ok":(f==="FAIL"?"miss":(a==="FAIL"?"fa":""));
        return '<td class="'+cls+'"><b>'+fi(n)+'</b><small>'+pf(pc(n,S.n))+' of all &middot; '+pf(pc(n,rt),0)+' of AI '+a+'</small></td>'; }).join("")+'</tr>'; });
    return h+'</tbody></table>';
  }

  /* ---------- 07: audit time vs manual ---------- */
  /* ---------- 02: week by week. 7-day weeks counted from the chosen start date (default 5 Dec 2026, when AI audits went live);
     days before the start date are left out of this view. Shows every week, not only the From/To range; the other filters apply. ---------- */
  var WSTART="2026-12-05"; try{ var ws0=localStorage.getItem("ai_wstart"); if(/^\d{4}-\d{2}-\d{2}$/.test(ws0||"")) WSTART=ws0; }catch(e){}
  function dayNo(iso){ return Math.round(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/86400000); }
  function wkStart(iso){ return addD(WSTART, Math.floor((dayNo(iso)-dayNo(WSTART))/7)*7); }
  function wsInput(){ return '<div class="fsel"><span class="lbl">Weeks start on</span><input type="date" id="wStart" value="'+esc(WSTART)+'"></div>'; }
  function isPds(o){ return /^PDS/i.test(o.type) && !/MOUNJARO|CANCEL/i.test(o.type); }
  function weekly(selFrom, selTo, T){
    var all=AI.orders.filter(function(o){ if(!o.done) return false; if(F.val && o.by!==F.val) return false; if(F.type && o.type!==F.type) return false; var d=oDate(o); return !!d && d>=WSTART; });
    if(!all.length) return '<div class="section-label"><span class="n">02</span>Week by week</div><div class="panel empty">No validated AI audits on or after '+esc(dlY(WSTART))+'. '+wsInput()+'</div>';
    var lastDay=all.map(oDate).sort().pop();
    var g=groupBy(all, function(o){ return wkStart(oDate(o)); }), wks=g.keys.sort();
    var W=wks.map(function(w){ var os=g.m[w], pp=[]; os.forEach(function(o){ o.params.forEach(function(p){ if(pOk(p)) pp.push(p); }); });
      var x=stats(pp), y=orderStats(os), mins=os.filter(isPds).map(function(o){ return o.min; }).filter(okMin), med=median(mins), end=addD(w,6);
      var pend=AI.orders.filter(function(o){ if(o.done) return false; var d=oDate(o); return d && d>=w && d<=end && d>=WSTART && (!F.val||o.by===F.val) && (!F.type||o.type===F.type); }).length;
      return {w:w, end:end, part:end>lastDay, lbl:dl(w)+" – "+dl(end>lastDay?lastDay:end), short:dl(w), orders:os.length, pend:pend, n:x.n,
        agree:x.agreePct, full:y.fullPct, catchP:x.catchPct, missP:x.missPct, prec:x.precPct, fa:x.fa, aiS:y.aiScore, fiS:y.finScore, gap:y.gap,
        med:med, timed:mins.length, saved:(med!=null&&T.baseMed!=null)?T.baseMed-med:null, savedP:(med!=null&&T.baseMed)?(T.baseMed-med)/T.baseMed*100:null,
        inSel:(!selFrom||end>=selFrom)&&(!selTo||w<=selTo)}; });
    var cur=W[W.length-1], prev=W.length>1?W[W.length-2]:null;
    function delta(k, good, unit, d){ if(!prev||cur[k]==null||prev[k]==null) return '<span class="muted">no week before</span>';
      var v=cur[k]-prev[k], better=good>0?v>0:v<0, col=Math.abs(v)<0.05?'var(--ink-soft)':(better?'var(--good)':'var(--crit)');
      return '<b style="color:'+col+'">'+(v>0?'&#9650; +':(v<0?'&#9660; &minus;':''))+f1(Math.abs(v),d==null?1:d)+(unit||'')+'</b> vs '+esc(prev.short)+' week ('+f1(prev[k],d==null?1:d)+(unit===' pts'?'':(unit||''))+')'; }
    var h='<div class="section-label"><span class="n">02</span>Week by week &middot; 7-day weeks from '+esc(dlY(WSTART))+' &middot; latest week vs the week before</div>';
    h+='<div class="tbar">'+wsInput()+'<span class="desc" style="margin:0">Weeks run '+esc(dl(WSTART))+' &ndash; '+esc(dl(addD(WSTART,6)))+', '+esc(dl(addD(WSTART,7)))+' &ndash; '+esc(dl(addD(WSTART,13)))+' and so on. Audits before '+esc(dl(WSTART))+' are left out of this weekly view (they still count in the other sections).</span></div>';
    h+='<div class="ai-tiles">'+
      tile("acc","Consults validated · week of "+esc(cur.short), fi(cur.orders), (cur.part?'week still running &middot; ':'')+delta("orders",1,"",0)+(cur.pend?' &middot; '+fi(cur.pend)+' waiting':''))+
      tile(cur.agree>=90?"good":(cur.agree>=80?"mid":"bad"),"AI matched the human", pf(cur.agree), delta("agree",1," pts"))+
      tile(cur.full>=50?"good":(cur.full>=25?"mid":"bad"),"Consults AI got fully right", pf(cur.full), delta("full",1," pts"))+
      tile(cur.catchP>=80?"good":(cur.catchP>=50?"mid":"bad"),"Failures the AI caught", pf(cur.catchP), delta("catchP",1," pts"))+
      tile(cur.missP<=5?"good":(cur.missP<=10?"mid":"bad"),"Missed failures", pf(cur.missP), delta("missP",-1," pts"))+
      tile(cur.prec>=80?"good":(cur.prec>=60?"mid":"bad"),"AI FAIL was right", pf(cur.prec), delta("prec",1," pts"))+
      tile("acc","Score: AI vs final", f1(cur.aiS)+' / '+f1(cur.fiS), 'gap '+f1(cur.gap)+' pts &middot; '+delta("gap",-1," pts"))+
      tile(cur.saved!=null&&cur.saved>0?"good":"acc","PDS audit time per consult", cur.med!=null?f1(cur.med)+' min':'—', (T.baseMed!=null&&cur.savedP!=null?'saves <b>'+f1(cur.savedP,0)+'%</b> vs manual '+f1(T.baseMed)+' min &middot; ':'')+delta("med",-1," min",2))+
      '</div>';
    var L=W.map(function(r){ return r.short+(r.part?"*":""); });
    var c1=[{name:"AI matched human %",color:C_AI,vals:W.map(function(r){ return r.agree; })},{name:"Consults fully right %",color:C_HU,vals:W.map(function(r){ return r.full; })}];
    var c2=[{name:"Failures caught %",color:C_OK,vals:W.map(function(r){ return r.catchP; })},{name:"Missed failures %",color:C_BAD,vals:W.map(function(r){ return r.missP; })},{name:"AI FAIL was right %",color:"#6FA8DC",vals:W.map(function(r){ return r.prec; })}];
    var c3=[{name:"AI score",color:C_AI,vals:W.map(function(r){ return r.aiS; })},{name:"Final (human) score",color:C_HU,vals:W.map(function(r){ return r.fiS; })}];
    var c4=[{name:"AI PDS audit + validation (median min)",color:C_AI,vals:W.map(function(r){ return r.med; }),tip:function(i){ return " · "+W[i].timed+" consults"; }}].concat(T.baseMed!=null?[{name:"Full manual PDS median",color:C_HU,flat:T.baseMed}]:[]);
    var pctF=function(v){ return f1(v,0)+"%"; };
    h+='<div class="ai-row2" style="margin-top:16px"><div class="panel ai-chart"><h2>Accuracy</h2>'+legend(c1)+lineChart(L,c1,{zero:1,max:100,fmt:pctF,label:"weekly accuracy",w:560,h:200})+'</div>'+
       '<div class="panel ai-chart"><h2>Failures: caught, missed, AI FAIL right</h2>'+legend(c2)+lineChart(L,c2,{zero:1,max:100,fmt:pctF,label:"weekly failures",w:560,h:200})+'</div></div>';
    h+='<div class="ai-row2" style="margin-top:16px"><div class="panel ai-chart"><h2>Consult score: AI vs final</h2>'+legend(c3)+lineChart(L,c3,{fmt:function(v){ return f1(v,0); },label:"weekly score",w:560,h:200})+'</div>'+
       '<div class="panel ai-chart"><h2>PDS audit time vs manual</h2>'+legend(c4)+lineChart(L,c4,{zero:1,fmt:function(v){ return f1(v,1); },label:"weekly audit time",w:560,h:200})+'</div></div>';
    h+='<div class="panel" style="margin-top:16px"><p class="desc">Every week from the start date; the other filters (category, auditor, audit type) apply, the From/To dates do not. Weeks inside the selected dates are marked &#9679;. * = week still running. Weeks are by '+(F.basis==="b"?"consult (batch) date":"validated date")+'.</p>'+
      table("wk",[{k:"w",h:"Week",f:function(r){ return (r.inSel?'<span style="color:var(--accent)">&#9679;</span> ':'')+esc(r.lbl)+(r.part?' *':''); }},{k:"orders",h:"Consults",num:1,f:function(r){ return fi(r.orders)+(r.pend?' <span class="muted">(+'+fi(r.pend)+' waiting)</span>':''); }},
        {k:"agree",h:"AI matched human",num:1,f:function(r){ return pill(r.agree,90,75); }},{k:"full",h:"Consults fully right",num:1,f:function(r){ return pf(r.full); }},{k:"catchP",h:"Failures caught",num:1,f:function(r){ return pf(r.catchP); }},
        {k:"missP",h:"Missed failures",num:1,f:function(r){ return pf(r.missP); }},{k:"prec",h:"AI FAIL right",num:1,f:function(r){ return pf(r.prec); }},{k:"fa",h:"False alarms",num:1,f:function(r){ return fi(r.fa); }},
        {k:"aiS",h:"AI score",num:1,f:function(r){ return f1(r.aiS); }},{k:"fiS",h:"Final score",num:1,f:function(r){ return f1(r.fiS); }},{k:"gap",h:"Score gap",num:1,f:function(r){ return r.gap==null?"—":(r.gap>0?"+":"")+f1(r.gap); }},
        {k:"med",h:"PDS audit time (median min)",num:1,f:function(r){ return f1(r.med); }},{k:"savedP",h:"Saved vs manual",num:1,f:function(r){ return r.saved==null?"—":'<b style="color:'+(r.saved>=0?'var(--good)':'var(--crit)')+'">'+(r.saved>=0?'':'&minus;')+f1(Math.abs(r.saved))+' min ('+f1(r.savedP,0)+'%)</b>'; }}],
        W, {k:"w", d:-1})+'</div>';
    h+='<div class="panel" style="margin-top:16px"><h2>What each measure means and how it is worked out</h2><p class="desc">Every % uses the answers or consults in the week after the filters at the top (category, auditor, audit type).</p><div class="tbl-wrap"><table class="ai-defs"><thead><tr><th style="width:190px">Measure</th><th>Definition</th><th style="width:36%">Formula</th></tr></thead><tbody><tr><td class="nm"><b>Week</b></td><td style="white-space:normal">7 days counted from the start date picked above (default 5 Dec 2026: 5&ndash;11 Dec, 12&ndash;18 Dec, &hellip;), by validated date (or consult/batch date if chosen at the top). * = week still running.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">—</td></tr><tr><td class="nm"><b>Answer</b></td><td style="white-space:normal">One checklist parameter of one consult (17 per PDS consult), e.g. &ldquo;Allergy history&rdquo; for one order. The <b>final answer</b> is the human auditor&rsquo;s (EFFECTIVE_VALUE).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">—</td></tr><tr><td class="nm"><b>Consults</b></td><td style="white-space:normal">Consults the AI audited and a human has validated in the week (status AUDITED). &ldquo;Waiting&rdquo; = AI-audited but not yet reviewed; not counted anywhere else.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">count of validated consults</td></tr><tr><td class="nm"><b>AI matched human</b></td><td style="white-space:normal">How often the AI&rsquo;s PASS / FAIL / NA was the same as the auditor&rsquo;s final answer.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">answers where AI = final &divide; all answers &times; 100</td></tr><tr><td class="nm"><b>Consults fully right</b></td><td style="white-space:normal">Consults the auditor accepted exactly as the AI marked them (no answer changed).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">consults with all answers AI = final &divide; consults &times; 100</td></tr><tr><td class="nm"><b>Failures caught</b></td><td style="white-space:normal">Of the failures the auditor found, how many the AI had also marked FAIL (the AI&rsquo;s sensitivity).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">AI FAIL and final FAIL &divide; all final FAILs &times; 100</td></tr><tr><td class="nm"><b>Missed failures</b></td><td style="white-space:normal">Answers where the AI said PASS or NA but the auditor said FAIL &mdash; failures the AI would have let through.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">(AI PASS/NA and final FAIL) &divide; all answers &times; 100</td></tr><tr><td class="nm"><b>AI FAIL right</b></td><td style="white-space:normal">When the AI said FAIL, how often the auditor agreed (the AI&rsquo;s precision).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">AI FAIL and final FAIL &divide; all AI FAILs &times; 100</td></tr><tr><td class="nm"><b>False alarms</b></td><td style="white-space:normal">Answers where the AI said FAIL but the auditor said PASS or NA.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">count of (AI FAIL and final PASS/NA)</td></tr><tr><td class="nm"><b>AI score</b></td><td style="white-space:normal">Average consult score if the AI&rsquo;s answers were final. NA answers are left out.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">per consult: PASS &divide; (PASS + FAIL) &times; 100 using AI answers; then the average over consults</td></tr><tr><td class="nm"><b>Final score</b></td><td style="white-space:normal">The same score using the auditor&rsquo;s final answers.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">per consult: PASS &divide; (PASS + FAIL) &times; 100 using final answers; then the average</td></tr><tr><td class="nm"><b>Score gap</b></td><td style="white-space:normal">How much the AI over-scores (positive) or under-scores (negative) consults.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">average of (AI score &minus; final score) per consult</td></tr><tr><td class="nm"><b>PDS audit time (median min)</b></td><td style="white-space:normal">Time an auditor spends on an AI-audited PDS consult, from being assigned to finishing validation. Middle value of the week, so a few slow audits don&rsquo;t distort it.</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">median of (Audited at &minus; Assigned at) in minutes; outliers above Q3 + 1.5 &times; IQR (and anything &gt; 3 h or &le; 0) left out</td></tr><tr><td class="nm"><b>Saved vs manual</b></td><td style="white-space:normal">Time saved per consult compared with a full manual PDS audit (PDS Audit Sheet, Audit start &rarr; end time) in the baseline chosen in section 08 (default 1&ndash;30 Nov 2026, outliers removed the same way).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">manual median &minus; week&rsquo;s AI median (min); % = that &divide; manual median &times; 100</td></tr><tr><td class="nm"><b>&#9650; / &#9660; on the tiles</b></td><td style="white-space:normal">Change from the week before. Green = better, red = worse (for Missed failures, Score gap and audit time, down is better).</td><td style="white-space:normal;font-family:var(--font-mono);font-size:11.5px">latest week &minus; week before (percentage points for % measures)</td></tr></tbody></table></div></div>';
    WEEKS=W;
    return h;
  }
  var WEEKS=[];
  function timeBlock(done){
    done=done.filter(function(o){ return /^PDS/i.test(o.type) && !/MOUNJARO|CANCEL/i.test(o.type); });   /* PDS consult audits only, compared with PDS Audit Sheet times */
    var mins=[], excl=0; done.forEach(function(o){ if(o.min==null) return; if(okMin(o.min)) mins.push(o.min); else excl++; });
    var aiMed=median(mins), aiMean=mean(mins), out={aiMed:aiMed, aiMean:aiMean, baseBy:{}, baseMed:null, saved:null, savedP:null};
    var start=AI.start, base=[], bLabel="";
    if(BASE){
      var lo, hi;
      if(BASEWIN==="same"){ var ds=done.map(function(o){ return o.ad; }).filter(Boolean).sort(); lo=ds[0]; hi=ds[ds.length-1]; bLabel="manual PDS audits done on the same days ("+dl(lo)+" – "+dl(hi)+")"; }
      else if(BASEWIN==="last30"){ lo=addD(start,-30); hi=addD(start,-1); bLabel="the 30 days before AI audits started ("+dl(lo)+" – "+dl(hi)+")"; }
      else if(BASEWIN==="pre"){ lo=CC.CFG.FIRST_MONTH+"-01"; hi=addD(start,-1); bLabel="before AI audits started ("+dlY(lo)+" – "+dlY(hi)+")"; }
      else { lo="2026-11-01"; hi="2026-11-30"; bLabel="November 2026 (1 – 30 Nov)"; }
      base=BASE.filter(function(a){ return a.date>=lo && a.date<=hi; });
      var bf=fenceOf(base.map(function(a){ return a.min; })); out.baseAll=base.length; out.baseFence=bf;
      base=base.filter(function(a){ return a.min<=bf; }); out.baseExcl=out.baseAll-base.length;
      base.forEach(function(a){ (out.baseBy[a.au]||(out.baseBy[a.au]=[])).push(a.min); });
    }
    var bm=base.map(function(a){ return a.min; }), baseMed=median(bm), baseMean=mean(bm);
    out.baseMed=baseMed; if(baseMed!=null && aiMed!=null){ out.saved=baseMed-aiMed; out.savedP=out.saved/baseMed*100; }
    var h='<div class="section-label"><span class="n">08</span>Audit time &middot; AI audit + human validation vs full manual audit</div>';
    h+='<div class="panel"><div class="tbar"><div class="fsel"><span class="lbl">Compare with manual audits</span><select id="fBase">'+
      [["nov","November 2026 (1–30 Nov)"],["pre","Before AI started (Aug onward)"],["last30","30 days before AI started"],["same","Manual audits on the same days"]].map(function(o){ return '<option value="'+o[0]+'"'+(BASEWIN===o[0]?' selected':'')+'>'+o[1]+'</option>'; }).join("")+'</select></div>'+
      '<span class="desc" style="margin:0">AI audit time = <b>Audited at &minus; Assigned at</b>. Manual time = Audit start &rarr; end time in the <b>PDS Audit Sheet only</b> (not Mounjaro, Non Pharma, WLP or Cancellation).</span></div>';
    if(!BASE){ h+='<div class="loading">Reading the manual PDS audit times…</div></div>'; out.html=h; return out; }
    var savedTot=out.saved!=null ? out.saved*mins.length/60 : null;
    h+='<div class="vs" style="margin:10px 0 18px"><div><div class="lab">Full manual PDS audit</div><div class="big">'+f1(baseMed)+' <small style="font-size:14px">min</small></div><div class="muted" style="font-size:11.5px">median of '+fi(bm.length)+' audits &middot; average '+f1(baseMean)+' min<br>'+esc(bLabel)+(out.baseExcl?'<br>'+fi(out.baseExcl)+' outliers left out (over '+f1(out.baseFence)+' min)':'')+'</div></div>'+
      '<div class="arrow" style="background:'+(out.saved>=0?'color-mix(in srgb,var(--good) 16%,var(--surface));color:var(--good)':'color-mix(in srgb,var(--crit) 14%,var(--surface));color:var(--crit)')+'">'+(out.saved==null?'—':(out.saved>=0?'&minus;':'+')+f1(Math.abs(out.saved))+' min<br>'+(out.saved>=0?'':'+')+f1(-out.savedP,0)+'%')+'</div>'+
      '<div><div class="lab">AI PDS audit + validation</div><div class="big">'+f1(aiMed)+' <small style="font-size:14px">min</small></div><div class="muted" style="font-size:11.5px">median of '+fi(mins.length)+' consults &middot; average '+f1(aiMean)+' min'+(excl?'<br>'+fi(excl)+' outliers left out (over '+f1(AIFENCE)+' min)':'')+'</div></div></div>';
    h+='<div class="ai-tiles" style="margin-bottom:16px">'+
      tile("acc","Time saved per consult", out.saved==null?"—":f1(out.saved)+' min', 'median manual &minus; median AI-assisted')+
      tile(out.savedP>=0?"good":"bad","Faster by", out.savedP==null?"—":f1(out.savedP,0)+'%', 'share of the manual audit time saved')+
      tile("acc","Hours saved so far", savedTot==null?"—":f1(savedTot)+' h', fi(mins.length)+' consults &times; '+f1(out.saved)+' min')+
      tile("acc","Hours saved per 1,000 audits", out.saved==null?"—":f1(out.saved*1000/60)+' h', 'at the same per-consult saving')+'</div>';
    /* distribution */
    var BK=[[0,1,"under 1 min"],[1,2,"1–2 min"],[2,3,"2–3 min"],[3,5,"3–5 min"],[5,10,"5–10 min"],[10,1e9,"10 min +"]];
    function dist(a){ return BK.map(function(b){ return pc(a.filter(function(m){ return m>b[0]&&m<=b[1] || (b[0]===0&&m>0&&m<=b[1]); }).length, a.length); }); }
    var dA=dist(mins), dB=dist(bm);
    h+='<div class="ai-row2"><div><h2 style="font-size:14px;margin:0 0 4px">How long audits take</h2><p class="desc">Share of audits in each time band.</p>'+legend([{name:"AI + validation",color:C_AI},{name:"Full manual",color:C_HU}])+
      BK.map(function(b,i){ return hbar(b[2],"",dA[i],100,C_AI,pf(dA[i],0))+hbar("","",dB[i],100,C_HU,pf(dB[i],0)); }).join("")+'</div>';
    var byD=groupBy(done.filter(function(o){ return okMin(o.min); }), function(o){ return o.ad; }), days=byD.keys.sort();
    var sr=[{name:"AI + validation (median min)",color:C_AI,vals:days.map(function(d){ return median(byD.m[d].map(function(o){ return o.min; })); }),tip:function(i){ return " · "+byD.m[days[i]].length+" consults"; }},{name:"Full manual median",color:C_HU,flat:baseMed}];
    h+='<div class="ai-chart"><h2 style="font-size:14px;margin:0 0 4px">Daily median audit time</h2><p class="desc">By validated date. Dashed line = manual baseline.</p>'+legend(sr)+lineChart(days.map(dl), sr, {zero:1, fmt:function(v){ return f1(v,1); }, label:"audit time by day"})+'</div></div>';
    h+='</div>';
    out.html=h; return out;
  }

  /* ---------- auto insights ---------- */
  function insights(S, OS, done, ps, T){
    var byP=groupBy(ps, function(p){ return p.code; }), P=byP.keys.map(function(k){ var x=stats(byP.m[k]); x.name=nice(k); return x; });
    var good=[], bad=[], ctx=[];
    var best=P.filter(function(x){ return x.n>=20; }).sort(function(a,b){ return b.agreePct-a.agreePct; }).slice(0,3);
    var worstMiss=P.slice().sort(function(a,b){ return b.missed-a.missed; }).filter(function(x){ return x.missed>0; }).slice(0,3);
    var worstFa=P.slice().sort(function(a,b){ return b.fa-a.fa; }).filter(function(x){ return x.fa>0; }).slice(0,2);
    good.push('The AI matched the auditor on <b>'+pf(S.agreePct)+'</b> of '+fi(S.n)+' answers.');
    if(best.length) good.push('Most reliable checks: '+best.map(function(x){ return '<b>'+esc(x.name)+'</b> ('+pf(x.agreePct,0)+')'; }).join(', ')+'.');
    if(T.saved!=null && T.saved>0) good.push('Audits take <b>'+f1(T.aiMed)+' min</b> (median) with AI vs <b>'+f1(T.baseMed)+' min</b> fully by hand &mdash; about <b>'+f1(T.savedP,0)+'% faster</b>.');
    if(S.precPct!=null && S.precPct>=60) good.push('When the AI says FAIL it is usually right: <b>'+pf(S.precPct,0)+'</b> of AI FAILs were confirmed.');
    if(S.catchPct!=null) bad.push('The AI caught only <b>'+pf(S.catchPct,0)+'</b> of the failures the auditor found ('+fi(S.caught)+' of '+fi(S.finFail)+'); <b>'+fi(S.missed)+'</b> FAILs were marked PASS/NA by the AI.');
    if(worstMiss.length) bad.push('Most missed failures: '+worstMiss.map(function(x){ return '<b>'+esc(x.name)+'</b> ('+fi(x.missed)+')'; }).join(', ')+' &mdash; the AI prompt/rules for these checks need tightening.');
    if(worstFa.length) bad.push('Most false alarms: '+worstFa.map(function(x){ return '<b>'+esc(x.name)+'</b> ('+fi(x.fa)+')'; }).join(', ')+'.');
    if(OS.gap!=null && OS.gap>3) bad.push('AI scores consults <b>'+f1(OS.gap)+' points higher</b> on average than the final score, so an AI-only audit would overstate compliance.');
    if(OS.fullPct!=null) ctx.push('<b>'+pf(OS.fullPct,0)+'</b> of consults were accepted exactly as the AI marked them; the rest needed at least one change.');
    var aiPassP=pc(S.aiPass,S.n), fPassP=pc(S.finPass,S.n); ctx.push('AI marked <b>'+pf(aiPassP,0)+'</b> of answers PASS vs <b>'+pf(fPassP,0)+'</b> after validation.');
    var pend=AI.orders.filter(function(o){ return inScope(o) && !o.done; }).length; if(pend) ctx.push('<b>'+fi(pend)+'</b> AI-audited consults are still waiting for human review and are not counted above.');
    ctx.push('Based on '+fi(done.length)+' validated consults from '+fi(groupBy(done,function(o){ return o.doc; }).keys.length)+' doctors; a few days of data can swing these numbers.');
    function card(c, t, l){ return '<div class="panel '+c+'"><h2 style="font-size:14px">'+t+'</h2><ul>'+l.map(function(x){ return '<li>'+x+'</li>'; }).join("")+'</ul></div>'; }
    return '<div class="ins">'+card("g","What is working",good)+card("b","What needs fixing",bad)+card("c","Context",ctx)+'</div>';
  }

  /* ---------- Excel ---------- */
  function download(done, prow, dRows, docRows, vRows){
    var msg=document.getElementById("dlMsg"); if(!window.XLSX){ msg.textContent="The Excel library is still loading — try again in a moment."; return; }
    function ts(ms){ if(ms==null) return ""; var d=new Date(ms); return d.toISOString().slice(0,10)+" "+d.toISOString().slice(11,19); }
    var dis=[["Order ID","Audit type","Doctor","Consult (batch) date","Parameter","Category","AI answer","Final (human) answer","Difference","Validated by","Assigned at","Audited at","Audit minutes"]];
    done.forEach(function(o){ o.params.forEach(function(p){ if(!pOk(p) || p.ai===p.fin) return;
      var kind=p.fin==="FAIL"?"Missed failure":(p.ai==="FAIL"?"False alarm":"NA mix-up");
      dis.push([o.o,o.type,o.doc,o.bd||"",nice(p.code),catNice(p.cat),p.ai,p.fin,kind,valName(o.by),ts(o.asg),ts(o.aud),o.min==null?"":+o.min.toFixed(2)]); }); });
    var times=[["Order ID","Doctor","Validated by","Assigned at","Audited at","Audit minutes","Counted in time figures"]];
    done.forEach(function(o){ times.push([o.o,o.doc,valName(o.by),ts(o.asg),ts(o.aud),o.min==null?"":+o.min.toFixed(2),okMin(o.min)?"Yes":(o.min==null?"No (missing)":"No (outlier, over "+AIFENCE.toFixed(1)+" min)")]); });
    function r1(v){ return v==null||isNaN(v)?"":+v.toFixed(1); }
    var wb=XLSX.utils.book_new();
    function add(name, aoa){ var ws=XLSX.utils.aoa_to_sheet(aoa); ws["!cols"]=aoa[0].map(function(h){ return {wch:Math.max(12,String(h).length+2)}; }); XLSX.utils.book_append_sheet(wb, ws, name); }
    add("Disagreements", dis);
    add("By parameter", [["Parameter","Category","Answers","AI matched %","Human FAILs","Failures caught %","Missed","False alarms","NA mix-ups"]].concat(prow.map(function(r){ return [r.name,r.cat,r.n,r1(r.agree),r.finFail,r1(r.catchP),r.missed,r.fa,r.na]; })));
    add("By doctor", [["Doctor","Consults","AI matched %","Consults fully right %","Human FAILs","Missed by AI","False alarms","AI score","Final score","Score gap"]].concat(docRows.map(function(r){ return [r.name,r.orders,r1(r.agree),r1(r.full),r.finFail,r.missed,r.fa,r1(r.aiS),r1(r.fiS),r1(r.gap)]; })));
    add("By auditor", [["Auditor","Consults validated","AI matched %","Answers changed per consult","Accepted as-is %","FAILs added","AI FAILs overturned","AI audit median min","Manual audit median min","Saved min"]].concat(vRows.map(function(r){ return [r.name,r.orders,r1(r.agree),r1(r.chg),r1(r.full),r.missed,r.fa,r1(r.med),r1(r.bmed),r1(r.saved)]; })));
    add("By day", [["Date","Consults","Answers","AI matched %","Consults fully right %","Failures caught %","Missed failures %","AI score","Final score","Median audit min"]].concat(dRows.map(function(r){ return [r.d,r.orders,r.n,r1(r.agree),r1(r.full),r1(r.catchP),r1(r.missP),r1(r.aiS),r1(r.fiS),r1(r.med)]; })));
    add("By week", [["Week start","Week end","Consults","Answers","AI matched %","Consults fully right %","Failures caught %","Missed failures %","AI FAIL right %","False alarms","AI score","Final score","Score gap","PDS audit median min","Saved vs manual min","Saved %"]].concat(WEEKS.map(function(r){ return [r.w,r.end,r.orders,r.n,r1(r.agree),r1(r.full),r1(r.catchP),r1(r.missP),r1(r.prec),r.fa,r1(r.aiS),r1(r.fiS),r1(r.gap),r1(r.med),r1(r.saved),r1(r.savedP)]; })));
    add("Audit times", times);
    XLSX.writeFile(wb, "AI audit check "+(F.from||"")+(F.to?" to "+F.to:"")+".xlsx"); msg.textContent="";
  }

  /* ---------- filters ---------- */
  function fillFilters(){
    var cats={}, vals={}, types={}; AI.params.forEach(function(p){ cats[p.cat]=1; }); AI.orders.forEach(function(o){ if(o.by) vals[o.by]=1; types[o.type]=1; });
    function opts(el, all, list, cur, lab){ el.innerHTML='<option value="">'+all+'</option>'+list.map(function(v){ return '<option value="'+esc(v)+'"'+(v===cur?' selected':'')+'>'+esc(lab?lab(v):v)+'</option>'; }).join(""); if(cur && list.indexOf(cur)<0) el.value=""; }
    opts(document.getElementById("fCat"),"All categories",Object.keys(cats).sort(),F.cat,catNice);
    opts(document.getElementById("fVal"),"All auditors",Object.keys(vals).sort(function(a,b){ return valName(a).localeCompare(valName(b)); }),F.val,valName);
    opts(document.getElementById("fType"),"All types",Object.keys(types).sort(),F.type,function(t){ return t==="PDSCONSULT"?"PDS consult":t; });
    document.getElementById("fBasis").value=F.basis;
    var ds=AI.orders.map(function(o){ return oDate(o); }).filter(Boolean).sort(), fF=document.getElementById("fFrom"), fT=document.getElementById("fTo");
    fF.min=fT.min=ds[0]||""; fF.max=fT.max=ds[ds.length-1]||""; fF.value=F.from; fT.value=F.to;
  }
  function wire(){
    ["fBasis","fCat","fVal","fType","fFrom","fTo"].forEach(function(id){ document.getElementById(id).addEventListener("change", function(){
      F.basis=document.getElementById("fBasis").value; F.cat=document.getElementById("fCat").value; F.val=document.getElementById("fVal").value; F.type=document.getElementById("fType").value;
      var a=document.getElementById("fFrom").value, b=document.getElementById("fTo").value; F.from=a; F.to=b; if(a&&b&&a>b){ F.to=a; document.getElementById("fTo").value=a; }
      if(id==="fBasis") fillFilters(); saveF(); render(); }); });
    document.getElementById("fReset").addEventListener("click", function(){ F={basis:"v", from:"", to:"", cat:"", val:"", type:""}; DOCQ=""; saveF(); fillFilters(); render(); });
    document.getElementById("content").addEventListener("click", function(e){
      var th=e.target.closest&&e.target.closest("th[data-t]"); if(th){ var id=th.getAttribute("data-t"), k=th.getAttribute("data-k"), s=SORT[id]; SORT[id]= s.k===k ? {k:k, d:-s.d} : {k:k, d:(k==="name"||k==="cat"||k==="d")?1:-1}; redrawTable(id); return; }
      if(e.target.id==="docAll"){ DOCALL=!DOCALL; redrawTable("doc"); } });
  }
  function setStatus(){
    var t=document.getElementById("statusText"), chip=document.getElementById("status");
    var last=AI.orders.map(function(o){ return o.ad; }).filter(Boolean).sort().pop();
    document.getElementById("through").textContent=last?dlY(last):"—";
    chip.className="status-chip"+(BASE?"":" off");
    t.textContent= BASE ? "Live from Google Sheets"+(BASE_SAVED?" · manual times from saved copy":"") : "Live · loading manual audit times…";
  }

  loadAI().then(function(d){
    AI=d; AIFENCE=fenceOf(d.orders.filter(function(o){ return o.done && o.min!=null && o.min>0 && o.min<=MAX_MIN; }).map(function(o){ return o.min; })); AI.start=AI.orders.map(function(o){ return o.asgIso; }).filter(Boolean).sort()[0]||"2026-12-01";
    if(!AI.orders.length){ document.getElementById("content").innerHTML='<div class="panel empty">The AI audit tab has no rows yet.</div>'; return; }
    fillFilters(); wire(); setStatus(); render();
  }).catch(function(e){ document.getElementById("content").innerHTML='<div class="panel empty">Could not read the AI audit tab: '+esc(e&&e.message||e)+'</div>'; });

  /* manual PDS audit times (Audit start -> end) from the same loader the scorecard uses; the saved copy draws first */
  function onBase(data, saved){
    var list=[], names={};
    (data.audits||[]).forEach(function(a){ if(a.type==="PDS" && a.min!=null && a.min>0 && a.min<=MAX_MIN){ list.push({date:a.date, au:a.au, min:a.min}); names[a.au]=1; } });
    BASE=list; BASE_SAVED=!!saved; MANUAL_NAMES=Object.keys(names);
    if(AI){ fillFilters(); setStatus(); render(); }
  }
  CC.load(function(d){ onBase(d, !!d.savedAt); }).then(function(d){ onBase(d, false); }).catch(function(){ BASE=BASE||[]; if(AI){ setStatus(); render(); } });
})();
