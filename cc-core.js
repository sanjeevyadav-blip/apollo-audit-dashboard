/* Clinical Compliance Scorecard — shared data + scoring module (used by the Board page and the Deep-dive page).
   Reads the live Google Sheets straight from the browser (gviz), the same way the audit dashboard does.

   SCORE (revised 2026-10-10, deduction model — see compute()):
     Overall = 100 - (4 x critical-error % + 3 x High tickets per 1,000 orders + 2 x Medium per 1,000 + 1 x non-critical audit points missed)
   Earlier draft (replaced): Overall = 25% Audit Score + 75% Escalation Score
     Audit Score      = average Attained % of every scored audit (PDS, PDS-Mounjaro, Non Pharma, WLP-Non Pharma)
                        completed in the period (by Date of Audit). Zero-score audits are included and pull it down.
     Escalation Score = average of the three business lines' escalation-free %:
                        100 x (1 - weighted tickets / orders), weighted tickets = 2 x High + 1 x Medium
     Audit coverage   = audits completed / completed consults (D-1), shown against the 2-3% target (not scored). */
(function(root){
  "use strict";

  var CFG = {
    /* points lost per unit, heaviest first */
    D_CRITICAL: 6, D_HIGH: 4, D_MEDIUM: 2, D_OTHERS: 1,
    /* kept for the escalation-free % shown in the deep-dive */
    HIGH_WEIGHT: 2, MEDIUM_WEIGHT: 1,
    COVERAGE_TARGET_LOW: 2, COVERAGE_TARGET_HIGH: 3,
    /* RAG for the 0-100 scores */
    RAG: { green: 85, amber: 75 },
    FIRST_MONTH: "2026-08",          /* ticket + order data is complete from August 2026 */
    FILE_TICKETS: "1KlB3BOa5VRWux7_6ZTJyP13rA9SRtYoLrBjvtLUcaKU",
    GID_TICKETS_DATA: "0",           /* Consult + Diagnostics tickets */
    GID_TICKETS_MED: "544383008",    /* Medicine tickets */
    GID_ORDERS: "1767514440",        /* bu, Date, Orders */
    FILE_AUDIT: "1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA",
    FILE_WLP: "15S35EFbog1e00UwEByq0bQomvaw5OaBrHCkib_vHXzQ",
    FILE_CANCEL: "1AACuecSEz3JvPZPSwpzCj6XVWEkF8kY6NWlYHGZi7cY", CANCEL_GID: "909502922",
    CANCEL_NEW_TAB: "PDS_Cancellation_Sheet_2", CANCEL_SWITCH_DATE: "2026-09-28",
    FILE_CONSULT: "10uJxWSe0jWpfuJRA5girKGafhm7y_GLEw1tW5zz_hHg", CONSULT_GID: "1752463132", CONSULT_GID_OLD: "874680989"
  };

  var BUS = [
    {key:"consult", label:"Consult", orderBu:"consult"},
    {key:"pharma", label:"Pharmacy", orderBu:"pharma"},
    {key:"diagnostics", label:"Diagnostics", orderBu:"diagnostics"}
  ];

  /* High / Medium mapping. Consult + Medicine follow the ticket sheet's own Dashboard tab; Diagnostics agreed 2026-10-10.
     Anything not listed as High is Medium. Keys are lower-cased. */
  var HIGH = {
    consult: ["issue with prescription", "doctor charging extra", "i havent received my prescription after consultation"],
    pharma: ["adverse event", "cold chain", "cold chain temperature not maintained", "cold chain without ice pack",
             "received expired items", "medicine not as per prescription", "received wrong/different items"],
    diagnostics: ["wrong report received", "hematoma", "report challenge"]
  };
  /* display labels, as written in the sheets */
  var HIGH_LABELS = {
    consult: ["Issue with prescription", "Doctor Charging Extra", "I havent received my prescription after consultation"],
    pharma: ["Adverse event", "Cold Chain", "Cold chain temperature not maintained", "Cold Chain Without ICE PACK", "Received expired items", "Medicine not as per prescription", "Received wrong/different items"],
    diagnostics: ["Wrong Report Received", "Hematoma", "Report Challenge"]
  };
  /* "Did not receive complete item" started appearing in the Medicine tab in October 2026. The ticket
     sheet's own Dashboard tab leaves it out of the Medicines totals, so it is left out here too
     (to count it, remove it from this list). */
  var EXCLUDE_CATS = { pharma: ["did not receive complete item"] };
  function excluded(bu, cat){ var l=EXCLUDE_CATS[bu]; return !!(l && l.indexOf(String(cat||"").trim().toLowerCase())!==-1); }
  function severity(bu, cat){ return HIGH[bu].indexOf(String(cat||"").trim().toLowerCase()) !== -1 ? "High" : "Medium"; }

  var AUDIT_SOURCES = [
    {type:"PDS", file:CFG.FILE_AUDIT, sheet:"PDS Audit Sheet", headers:3},
    {type:"Non Pharma", file:CFG.FILE_AUDIT, sheet:"Non Pharma Audit Sheet", headers:3},
    {type:"PDS- Mounjaro", file:CFG.FILE_WLP, sheet:"PDS-Mounjaro", headers:0},
    {type:"WLP - Non Pharma", file:CFG.FILE_WLP, sheet:"BS WLP Audits", headers:0}
  ];
  /* Past data sheets (index: 1ZCXND9OMYLO268W3SuuX7M4BqZag4m3zYzc7PnjnHhI). Same layout as the live tabs; used only
     for dates before the live tab's first audit. */
  var ARCHIVE_SOURCES = [
    {type:"PDS", file:"1oAGOQkq4Oi67JhhlS1f8mzdlclgIkScaNZ7e5dcLtw8", sheet:"PDS Audit Sheet", headers:3},
    {type:"PDS", file:"1XCoF7l4JQErbJZ5YjOgFZrxFQG4yj0zTLkj5JaNHApQ", sheet:"PDS Audit Sheet", headers:3},
    {type:"PDS", file:"1QEL3Qz4N13IBtnDAgR0FjM_TowXZ5MR4kmPnjt4c3SU", sheet:"PDS Audit Sheet", headers:3},   /* Sep 2026 light copy (the original backup no longer answers) */
    {type:"PDS", file:"1JgnvytRhNYKEyRepjo9mQC2xn0xXT4JWK6j3Vy0SxFY", sheet:"PDS Audit Sheet", headers:3},   /* Oct 2026 PDS light copy */
    {type:"PDS", file:"1GFnfg-l2iRhTXQMJ6s3LL0YtiSnRK_0WD6AVrLYYkGY", sheet:"PDS Audit Sheet", headers:3},   /* Nov 2026 light copy (values only) */
    {type:"Non Pharma", file:"1oAGOQkq4Oi67JhhlS1f8mzdlclgIkScaNZ7e5dcLtw8", sheet:"Non Pharma Audit Sheet", headers:3},
    {type:"Non Pharma", file:"1XCoF7l4JQErbJZ5YjOgFZrxFQG4yj0zTLkj5JaNHApQ", sheet:"Non Pharma Audit Sheet", headers:3},
    {type:"Non Pharma", file:"1QEL3Qz4N13IBtnDAgR0FjM_TowXZ5MR4kmPnjt4c3SU", sheet:"Non Pharma Audit Sheet", headers:3},   /* Sep 2026 light copy (the original backup no longer answers) */
    {type:"Non Pharma", file:"1evS7P62DSEsrOed1Zf4T_Etf1QIRoIFchuA3YeYJtls", sheet:"Non Pharma Audit Sheet", headers:3},   /* Oct 2026 Non Pharma light copy */
    {type:"Non Pharma", file:"1GFnfg-l2iRhTXQMJ6s3LL0YtiSnRK_0WD6AVrLYYkGY", sheet:"Non Pharma Audit Sheet", headers:3},   /* Nov 2026 light copy (values only) */
    {type:"PDS- Mounjaro", file:"1PL-yTfCm6ZJa2gOtcXV_C1clCK0DSMY844FxtnDhckw", sheet:"PDS Mounjaro Audits from Jun 26", headers:0, hdrFix:{at:15, label:"Patient identification - -Age, Weight, Height, Marital Status, LMP (female patients)"}},
    {type:"PDS- Mounjaro", file:"1weGqlN-Abz4ErZfm5aS-lrbtqstd2IZgr7O3feEHgrA", sheet:"PDS-Mounjaro", headers:1},   /* Sep–Nov 2026 Mounjaro: lite (values-only) copy of backup 1-msmBRlh… (backup list row 14) */
    {type:"WLP - Non Pharma", file:"1PL-yTfCm6ZJa2gOtcXV_C1clCK0DSMY844FxtnDhckw", sheet:"BS WLP from Feb 2026", headers:0}
  ];
  var ARCHIVE_CANCEL = {file:"13GgExKCC_7Gstbwl-TOSSSvNzuQ7YNDFvs5KvR903fc", sheet:"PDS Cancellation Sheet"};
  /* archived sheets don't change: cache what was read for 7 days in this browser */
  function arcIdb(){ return new Promise(function(res,rej){ if(!window.indexedDB) return rej(new Error("no idb")); var q; try{ q=indexedDB.open("apollo_archive",1); }catch(e){ return rej(e); } q.onupgradeneeded=function(){ q.result.createObjectStore("kv"); }; q.onsuccess=function(){ res(q.result); }; q.onerror=function(){ rej(q.error); }; }); }
  function arcCacheGet(key){ return arcIdb().then(function(db){ return new Promise(function(res){ try{ var q=db.transaction("kv").objectStore("kv").get(key); q.onsuccess=function(){ var v=q.result; res(v && (Date.now()-v.t)<7*86400000 ? v.d : null); }; q.onerror=function(){ res(null); }; }catch(e){ res(null); } }); }).catch(function(){ return null; }); }
  function arcCachePut(key, d){ return arcIdb().then(function(db){ try{ db.transaction("kv","readwrite").objectStore("kv").put({t:Date.now(), d:d}, key); }catch(e){} }).catch(function(){}); }
  /* read past sheets several at a time (was one at a time — that alone cost ~25 s); a sheet that doesn't answer in 45 s counts as failed */
  function arcSeq(list, fn, failVal, limit){ limit=limit||6; var out=new Array(list.length), next=0;
    function worker(){ if(next>=list.length) return Promise.resolve(); var i=next++;
      return Promise.race([Promise.resolve().then(function(){ return fn(list[i],i); }), new Promise(function(res){ setTimeout(function(){ res(failVal===undefined?null:failVal); }, 45000); })])
        .then(function(v){ out[i]=v; }, function(){ out[i]=failVal===undefined?null:failVal; }).then(worker); }
    var w=[]; for(var k=0;k<Math.min(limit,list.length);k++) w.push(worker()); return Promise.all(w).then(function(){ return out; }); }
  /* COLUMN PLANS. Every sheet used to be read twice: a "select * limit 1" header probe (17-18 s on the main audit
     workbook), then the real query. The column letters found by the probe are now kept (seeded below, then learned in
     this browser), and the header row that comes back with the real query is checked against the saved labels — if a
     sheet's columns ever move, the check fails and the page probes again and saves the new plan. */
  var PLAN_LS="cc_plan_v1", PLAN_SEED=/*PLAN_SEED (13 Dec 2026)*/{"ck|1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|15S35EFbog1e00UwEByq0bQomvaw5OaBrHCkib_vHXzQ|PDS-Mounjaro|0":{"sel":"K,L,AO,H,A,M,N","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"cx|1AACuecSEz3JvPZPSwpzCj6XVWEkF8kY6NWlYHGZi7cY|gid=909502922":{"sel":"U,A,X,V,W","lab":["Date of Audit","Date of appointment","Auditor Name","Audit start Time","Audit End Time"],"at":[0,1,2,3,4]},"cx|1AACuecSEz3JvPZPSwpzCj6XVWEkF8kY6NWlYHGZi7cY|sheet=PDS_Cancellation_Sheet_2":{"sel":"X,A,AA,Y,Z","lab":["Date of Audit","Date of appointment","Auditor Name","Audit start Time","Audit End Time"],"at":[0,1,2,3,4]},"ck|1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"cx|13GgExKCC_7Gstbwl-TOSSSvNzuQ7YNDFvs5KvR903fc|sheet=PDS%20Cancellation%20Sheet":{"sel":"U,A,X,V,W","lab":["Date of Audit","Date of appointment","Auditor Name","Audit start Time","Audit End Time"],"at":[0,1,2,3,4]},"md|1KlB3BOa5VRWux7_6ZTJyP13rA9SRtYoLrBjvtLUcaKU|544383008":{"n":"A","d":"B","c":"C","f":"D","r":"E","s":"F","lab":["ticket_date","category","status"]},"ck|15S35EFbog1e00UwEByq0bQomvaw5OaBrHCkib_vHXzQ|BS WLP Audits|0":{"sel":"J,K,AN,G,A,L,M","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"cs|10uJxWSe0jWpfuJRA5girKGafhm7y_GLEw1tW5zz_hHg|1752463132":{"isDate":true,"d":"A","t":"B","s":"C","n":"F","lab":["Date","Consult_Type","Status"]},"ck|1oAGOQkq4Oi67JhhlS1f8mzdlclgIkScaNZ7e5dcLtw8|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1XCoF7l4JQErbJZ5YjOgFZrxFQG4yj0zTLkj5JaNHApQ|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"cs|10uJxWSe0jWpfuJRA5girKGafhm7y_GLEw1tW5zz_hHg|874680989":{"isDate":false,"d":"A","t":"B","s":"C","n":"F","lab":["Date","Consult_Type","Status"]},"ck|1oAGOQkq4Oi67JhhlS1f8mzdlclgIkScaNZ7e5dcLtw8|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1QEL3Qz4N13IBtnDAgR0FjM_TowXZ5MR4kmPnjt4c3SU|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1GFnfg-l2iRhTXQMJ6s3LL0YtiSnRK_0WD6AVrLYYkGY|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1JgnvytRhNYKEyRepjo9mQC2xn0xXT4JWK6j3Vy0SxFY|PDS Audit Sheet|3":{"sel":"N,O,AJ,J,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA|WLP_Audit_PDS-Mounjaro_Import|0":{"sel":"K,L,AO,H,A,M,N","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1XCoF7l4JQErbJZ5YjOgFZrxFQG4yj0zTLkj5JaNHApQ|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1QEL3Qz4N13IBtnDAgR0FjM_TowXZ5MR4kmPnjt4c3SU|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1evS7P62DSEsrOed1Zf4T_Etf1QIRoIFchuA3YeYJtls|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1GFnfg-l2iRhTXQMJ6s3LL0YtiSnRK_0WD6AVrLYYkGY|Non Pharma Audit Sheet|3":{"sel":"N,O,AT,I,A,P,Q","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1PL-yTfCm6ZJa2gOtcXV_C1clCK0DSMY844FxtnDhckw|PDS Mounjaro Audits from Jun 26|0":{"sel":"K,L,AO,H,A,M,N","lab":["Date of Audit","Auditor Name","Remarks","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6},"ck|1PL-yTfCm6ZJa2gOtcXV_C1clCK0DSMY844FxtnDhckw|BS WLP from Feb 2026|0":{"sel":"J,K,AN,G,A,L,M","lab":["Date of Audit","Auditor Name","Attained %","Doctor Type","Date of Appointment","Audit start Time","Audit End Time"],"it":true,"pAt":4,"sAt":5,"eAt":6}}/*END_SEED*/;
  function planAll(){ try{ return JSON.parse(localStorage.getItem(PLAN_LS)||"{}")||{}; }catch(e){ return {}; } }
  function planGet(k){ var m=planAll(); return m[k]||PLAN_SEED[k]||null; }
  function planPut(k,p){ try{ var m=planAll(); m[k]=p; localStorage.setItem(PLAN_LS, JSON.stringify(m)); }catch(e){} }
  function mismatch(){ var e=new Error("sheet columns moved"); e.planMismatch=true; return e; }
  function sameLabels(got, want){ if(!got||got.length<want.length) return false; for(var i=0;i<want.length;i++){ if(String(got[i]==null?"":got[i]).trim()!==String(want[i]==null?"":want[i]).trim()) return false; } return true; }
  function withPlan(key, probe, makePlan, run){
    function fresh(){ return probe().then(function(h){ var np=makePlan(h); planPut(key, np); return run(np, false); }); }
    var p=planGet(key); if(!p) return fresh();
    return run(p, true).catch(function(e){ if(e && e.planMismatch) return fresh(); throw e; });
  }
  /* past sheets are cached one by one (24 h), so one sheet that won't answer doesn't force the others to be re-read */
  function loadArchiveOne(s){ var key="cc_v7|"+s.file+"|"+s.sheet;
    return arcCacheGet(key).then(function(hit){ if(hit) return hit;
      return loadChecklist(s).then(function(x){ arcCachePut(key, x); return x; }); });
  }
  function loadArchiveList(idx){ return arcSeq(idx, function(i){ return loadArchiveOne(ARCHIVE_SOURCES[i]).catch(function(){ return null; }); }); }
  /* the archived Mounjaro tab's header row is missing the "Patient identification" label, so every label from
     column P onward sits one column to the left of its data; hdrFix puts the missing label back */
  function fixHdr(hdr, src){ if(!src||!src.hdrFix) return hdr; var h=hdr.slice(); h.splice(src.hdrFix.at, 0, src.hdrFix.label); return h; }
  function cutByDate(live, arc, key){ var m=null; live.forEach(function(r){ var d=r[key]; if(d && (!m||d<m)) m=d; }); return m ? arc.filter(function(r){ return r[key] && r[key]<m; }) : arc; }
  var PROJECTS = ["PDS","PDS- Mounjaro","PDS Cancellation","Non Pharma","WLP - Non Pharma"];
  var SCORED_SET = {"PDS":1,"PDS- Mounjaro":1,"Non Pharma":1,"WLP - Non Pharma":1};
  var BU_AUDITS = { pharma:["PDS","PDS- Mounjaro","WLP - Non Pharma"], consult:["Non Pharma"], diagnostics:[] };

  /* ---------- helpers ---------- */
  function pad2(n){ n=parseInt(n,10); return n<10?"0"+n:""+n; }
  var MON = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
  function parseAnyDate(s){
    s = String(s||"").trim(); var m;
    if((m = s.match(/^Date\((\d+),(\d+),(\d+)/))) return m[1]+"-"+pad2(parseInt(m[2],10)+1)+"-"+pad2(m[3]);
    if((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1]+"-"+pad2(m[2])+"-"+pad2(m[3]);
    if((m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/))){ if(m[3]<"2015"||m[3]>"2099") return null; return m[3]+"-"+pad2(m[1])+"-"+pad2(m[2]); }
    if((m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/)) && MON[m[2].toLowerCase()]) return m[3]+"-"+pad2(MON[m[2].toLowerCase()])+"-"+pad2(m[1]);
    return null;
  }
  function addDaysIso(iso,n){ var d=new Date(iso+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
  function monthEnd(ym){ var d=new Date(Date.UTC(+ym.slice(0,4), +ym.slice(5,7), 0)); return d.toISOString().slice(0,10); }
  function prevMonth(ym){ var y=+ym.slice(0,4), m=+ym.slice(5,7)-1; if(m<1){m=12;y--;} return y+"-"+pad2(m); }
  function nextMonth(ym){ var y=+ym.slice(0,4), m=+ym.slice(5,7)+1; if(m>12){m=1;y++;} return y+"-"+pad2(m); }
  function monthLabel(ym){ return ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][+ym.slice(5,7)-1]+" "+ym.slice(0,4); }
  function dateLabel(iso){ return iso ? new Date(iso+"T00:00:00Z").toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"}) : "—"; }
  function shortDate(iso){ return new Date(iso+"T00:00:00Z").toLocaleDateString("en-IN",{day:"2-digit",month:"short",timeZone:"UTC"}); }
  function canonicalAuditorName(raw){
    var s = String(raw||"").trim().replace(/\s+/g," ");
    return s.replace(/^(Dr|Dt)\.?\s+/i, function(m,p1){ return p1.charAt(0).toUpperCase()+p1.slice(1).toLowerCase()+". "; });
  }
  /* "9:42:48 AM", "10/15/2026 10:17:13", "14:05" -> seconds since midnight (same rule as the Full Dashboard) */
  function parseTimeAMPM(s){
    var t=String(s||"").trim().replace(/^(\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4})[ T]+/, "");
    var m=t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM)?$/i); if(!m) return null;
    var h=parseInt(m[1],10), mi=parseInt(m[2],10), se=m[3]?parseInt(m[3],10):0, ap=m[4]?m[4].toUpperCase():"";
    if(ap==="AM"){ if(h===12) h=0; } else if(ap==="PM"){ if(h!==12) h+=12; }
    if(h>23||mi>59||se>59) return null; return h*3600+mi*60+se; }
  /* audit minutes from start/end; null when missing or implausible (<=0 or >3h), like the Full Dashboard */
  function auditMinutes(a, b){ var x=parseTimeAMPM(a), y=parseTimeAMPM(b); if(x===null||y===null) return null; var d=y-x; if(d<0) d+=86400; var m=d/60; return (m>0 && m<=180) ? m : null; }
  function parsePct(s){ var t=String(s||"").trim(); if(!t) return null; var n=parseFloat(t.replace("%","")); return isNaN(n)?null:n/100; }
  function colLetter(idx){ var n=idx+1,s=""; while(n>0){ var r=(n-1)%26; s=String.fromCharCode(65+r)+s; n=Math.floor((n-1)/26);} return s; }
  function findIdx(hdr, re){ for(var i=0;i<hdr.length;i++){ if(re.test(hdr[i])) return i; } return -1; }
  function parseCSV(text){
    var rows=[],row=[],field="",q=false;
    for(var i=0;i<text.length;i++){ var ch=text[i];
      if(q){ if(ch==='"'){ if(text[i+1]==='"'){field+='"';i++;} else q=false; } else field+=ch; }
      else { if(ch==='"') q=true; else if(ch===","){row.push(field);field="";} else if(ch==="\r"){} else if(ch==="\n"){row.push(field);rows.push(row);row=[];field="";} else field+=ch; }
    }
    if(field.length||row.length){row.push(field);rows.push(row);}
    return rows;
  }
  /* each attempt gets 120 s (the main audit workbook can hang far longer than that); a failed attempt is retried twice */
  function fetchText(url, tries){ tries=tries==null?2:tries;
    var ctl = window.AbortController ? new AbortController() : null, tm = ctl ? setTimeout(function(){ ctl.abort(); }, 120000) : null;
    return fetch(url+"&_ts="+Date.now(), ctl ? {cache:"no-store", signal:ctl.signal} : {cache:"no-store"}).then(function(r){ if(!r.ok) throw new Error("http "+r.status); return r.text(); })
      .then(function(t){ if(tm) clearTimeout(tm); if(/^\s*<(!doctype|html)/i.test(t)) throw new Error("sheet returned an error page"); return t; }, function(e){ if(tm) clearTimeout(tm); throw e; })
      .catch(function(e){ if(tries<=0) throw e; return new Promise(function(res){ setTimeout(res, 1200*(3-tries)+Math.random()*800); }).then(function(){ return fetchText(url, tries-1); }); }); }
  function gvizCsv(file, base, tq, headers){
    return fetchText("https://docs.google.com/spreadsheets/d/"+file+"/gviz/tq?tqx=out:csv"+(headers?"&headers="+headers:"")+"&"+base+(tq?"&tq="+encodeURIComponent(tq):"")).then(parseCSV);
  }
  function gvizJson(file, base, tq){
    return fetchText("https://docs.google.com/spreadsheets/d/"+file+"/gviz/tq?tqx=out:json&"+base+"&tq="+encodeURIComponent(tq))
      .then(function(t){ return JSON.parse(t.replace(/^[^\(]*\(/,"").replace(/\);\s*$/,"")); });
  }
  function num(x){ var n=parseFloat(x); return isNaN(n)?null:n; }

  /* ---------- loaders ---------- */
  /* Tickets -> aggregated records {date, bu, cat, sub, sev, status, n, frtSum, frtN, resSum, resN} */
  function loadTicketsData(){
    /* full tab (no query): the ticket_date column mixes real dates and "2026-09-21" text, and a typed gviz
       query would blank the text ones — the plain export keeps both. */
    return gvizCsv(CFG.FILE_TICKETS, "gid="+CFG.GID_TICKETS_DATA, null, 0).then(function(rows){
      var h = rows[0].map(function(x){ return String(x).trim().toLowerCase(); });
      var ix = {date:h.indexOf("ticket_date"), type:h.indexOf("type"), c2:h.indexOf("c2"), c3:h.indexOf("c3"),
                frt:h.indexOf("first_response_time_in_hrs"), res:h.indexOf("resolution_time"), st:h.indexOf("status")};
      if(ix.date<0 || ix.type<0 || ix.c2<0) throw new Error("ticket Data tab columns not found");
      var out=[];
      for(var i=1;i<rows.length;i++){
        var r=rows[i]; if(!r) continue;
        var t=(r[ix.type]||"").trim().toLowerCase();
        var bu = t==="consult" ? "consult" : (t.indexOf("diagno")===0 ? "diagnostics" : null);
        if(!bu) continue;
        var d=parseAnyDate(r[ix.date]); if(!d) continue;
        var cat=(r[ix.c2]||"").trim()||"(blank)", sub=(r[ix.c3]||"").trim(); if(sub==="nan") sub="";
        var frt=num(r[ix.frt]), res=num(r[ix.res]);
        out.push({date:d, bu:bu, cat:cat, sub:sub, sev:severity(bu,cat), status:(r[ix.st]||"").trim(), n:1,
                  frtSum:frt||0, frtN:frt===null?0:1, resSum:res||0, resN:res===null?0:1});
      }
      return out;
    });
  }
  function loadTicketsMedicine(){
    /* summed server-side: one row per day x category x status (the tab has ~25k ticket rows) */
    var base="gid="+CFG.GID_TICKETS_MED;
    return withPlan("md|"+CFG.FILE_TICKETS+"|"+CFG.GID_TICKETS_MED, function(){ return gvizJson(CFG.FILE_TICKETS, base, "select * limit 1"); }, function(j){
      var L={}, lab={}; j.table.cols.forEach(function(c,i){ var l=(c.label||"").trim().toLowerCase(), x=colLetter(i);
        if(l==="ticket_date"){ L.d=x; lab.d=c.label; } else if(l==="category"){ L.c=x; lab.c=c.label; } else if(l==="status"){ L.s=x; lab.s=c.label; } else if(l==="ticket_no") L.n=x;
        else if(l==="first_response_time_in_hrs") L.f=x; else if(l==="resolution_time") L.r=x; });
      if(!L.d||!L.c||!L.n) throw new Error("Medicine tab columns not found");
      L.lab=[lab.d, lab.c].concat(L.s?[lab.s]:[]); return L;
    }, function(L, cached){
      return gvizJson(CFG.FILE_TICKETS, base,
        "select "+L.d+","+L.c+","+(L.s||L.c)+",count("+L.n+")"+(L.f?",sum("+L.f+"),count("+L.f+")":"")+(L.r?",sum("+L.r+"),count("+L.r+")":"")+
        " where "+L.d+" is not null group by "+L.d+","+L.c+(L.s?","+L.s:"")).then(function(j){
        if(cached && !sameLabels((j.table.cols||[]).map(function(c){ return c.label; }), L.lab)) throw mismatch();
        return j; });
    }).then(function(j){
      var out=[];
      (j.table.rows||[]).forEach(function(row){
        var c=row.c||[]; function v(i){ return c[i]&&c[i].v!=null ? c[i].v : null; }
        var d=parseAnyDate(v(0)); if(!d) return;
        var cat=String(v(1)||"(blank)").trim(); if(excluded("pharma",cat)) return;
        out.push({date:d, bu:"pharma", cat:cat, sub:"", sev:severity("pharma",cat), status:String(v(2)||"").trim(), n:v(3)||0,
                  frtSum:v(4)||0, frtN:v(5)||0, resSum:v(6)||0, resN:v(7)||0});
      });
      return out;
    });
  }
  function loadOrders(){
    function ok(rows){ var h=(rows[0]||[]).map(function(x){ return String(x).trim().toLowerCase(); }); return h.indexOf("bu")>=0 && h.indexOf("date")>=0 && h.indexOf("orders")>=0; }
    return gvizCsv(CFG.FILE_TICKETS, "sheet=Orders", null, 0).then(function(rows){ return ok(rows) ? rows : gvizCsv(CFG.FILE_TICKETS, "gid="+CFG.GID_ORDERS, null, 0); },
      function(){ return gvizCsv(CFG.FILE_TICKETS, "gid="+CFG.GID_ORDERS, null, 0); }).then(function(rows){
      var h=rows[0].map(function(x){ return String(x).trim().toLowerCase(); });
      var ib=h.indexOf("bu"), id=h.indexOf("date"), io=h.indexOf("orders");
      if(ib<0||id<0||io<0) throw new Error("Orders tab columns not found");
      var out=[];
      for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r) continue;
        var bu=(r[ib]||"").trim().toLowerCase(), d=parseAnyDate(r[id]), o=num(r[io]);
        if(bu && d && o!==null) out.push({bu:bu, date:d, orders:o}); }
      return out;
    });
  }
  /* Scored audits: {type, date, score(0-1)} by Date of Audit */
  function loadChecklist(src){
    var base="sheet="+encodeURIComponent(src.sheet), key="ck|"+src.file+"|"+src.sheet+"|"+(src.headers||0);
    return withPlan(key, function(){ return gvizCsv(src.file, base, "select * limit 1", src.headers); }, function(h){
      var raw=(h[0]||[]).map(function(x){ return String(x).trim(); }), hdr=fixHdr(raw, src);
      var ia=findIdx(hdr,/^date of audit$/i), iu=findIdx(hdr,/^auditor name$/i), is=findIdx(hdr,/^attained %$/i), it=findIdx(hdr,/^doctor type$/i), ip=findIdx(hdr,/^date of appointment/i);
      if(ia<0||iu<0||is<0) throw new Error("columns not found in "+src.sheet);
      var cols=[ia,iu,is].concat(it>=0?[it]:[]), pAt=-1; if(ip>=0){ pAt=cols.length; cols.push(ip); }
      var ist=findIdx(hdr,/^audit start time/i), ien=findIdx(hdr,/^audit end time/i); if(ist<0) ist=iu+1; if(ien<0) ien=iu+2;
      var sAt=cols.length; cols.push(ist); var eAt=cols.length; cols.push(ien);
      return {sel:cols.map(colLetter).join(","), lab:cols.map(function(i){ return raw[i]||""; }), it:it>=0, pAt:pAt, sAt:sAt, eAt:eAt};
    }, function(P, cached){
      return gvizCsv(src.file, base, "select "+P.sel, src.headers).then(function(rows){
        if(cached && !sameLabels(rows[0], P.lab)) throw mismatch();
        var out=[], leads={}, pAt=P.pAt, sAt=P.sAt, eAt=P.eAt, it=P.it;
        for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r) continue;
          if(pAt>=0){ var pd=parseAnyDate(r[pAt]); if(pd) leads[pd]=(leads[pd]||0)+1; }   /* Total Lead: every row, by Date of Appointment */
          var d=parseAnyDate(r[0]), au=canonicalAuditorName(r[1]); if(!d||!au) continue;
          out.push({type:src.type, date:d, score:parsePct(r[2]), dtype:(it?(r[3]||"").trim():"")||"—", au:au, min:auditMinutes(r[sAt], r[eAt])}); }
        out.leads=leads;
        return out;
      });
    });
  }
  /* only the 5 columns used (the tabs are 1-3 MB each as a full export) */
  function loadCancellationTab(base, file){
    file=file||CFG.FILE_CANCEL; var key="cx|"+file+"|"+base;
    return withPlan(key, function(){ return gvizCsv(file, base, "select * limit 1", 0); }, function(h){
      var hdr=(h[0]||[]).map(function(x){ return String(x).trim(); });
      var ix=[findIdx(hdr,/^date of audit$/i), findIdx(hdr,/^date of appointment/i), findIdx(hdr,/^auditor name$/i), findIdx(hdr,/^audit start time/i), findIdx(hdr,/^audit end time/i)];
      if(ix[0]<0) throw new Error("cancellation columns not found");
      var cols=[], at=ix.map(function(i){ if(i<0) return -1; cols.push(i); return cols.length-1; });
      return {sel:cols.map(colLetter).join(","), lab:cols.map(function(i){ return hdr[i]; }), at:at};
    }, function(P, cached){
      return gvizCsv(file, base, "select "+P.sel, 0).then(function(rows){
        if(cached && !sameLabels(rows[0], P.lab)) throw mismatch();
        var a=P.at, out=[];
        for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r) continue;
          out.push({a:parseAnyDate(r[a[0]]), p:a[1]>=0?parseAnyDate(r[a[1]]):null, au:a[2]>=0?(r[a[2]]||"").trim():"", min:(a[3]>=0&&a[4]>=0)?auditMinutes(r[a[3]], r[a[4]]):null}); }
        return out;
      });
    });
  }
  function loadCancellation(){
    return Promise.all([
      loadCancellationTab("gid="+CFG.CANCEL_GID),
      loadCancellationTab("sheet="+encodeURIComponent(CFG.CANCEL_NEW_TAB)).catch(function(){ return []; }),
      loadCancellationTab("sheet="+encodeURIComponent(ARCHIVE_CANCEL.sheet), ARCHIVE_CANCEL.file).catch(function(){ return []; })
    ]).then(function(res){
      function basis(r){ return r.p || (r.a ? addDaysIso(r.a,-1) : null); }
      var rows = res[0].filter(function(r){ var b=basis(r); return !b || b < CFG.CANCEL_SWITCH_DATE; })
        .concat(res[1].filter(function(r){ var b=basis(r); return b && b >= CFG.CANCEL_SWITCH_DATE; }));
      var live=rows, lpMin=live.reduce(function(m,r){ return r.p && (!m||r.p<m) ? r.p : m; }, null);
      rows = rows.concat(cutByDate(rows.filter(function(r){ return r.a; }), res[2].filter(function(r){ return r.a; }), "a"));
      var leads={};
      live.concat(res[2].filter(function(r){ return r.p && (!lpMin || r.p<lpMin); })).forEach(function(r){ if(r.p) leads[r.p]=(leads[r.p]||0)+1; });
      var out=rows.filter(function(r){ return r.a && r.au; }).map(function(r){ return {type:"PDS Cancellation", date:r.a, score:null, dtype:"—", au:canonicalAuditorName(r.au), min:r.min}; });
      out.leads=leads; return out;
    });
  }
  /* Completed consults per day x project (same rules as the audit dashboard's Total Consult):
     Completed only; WLP - Non Pharma (GLP) at booked level; PDS Cancellation = PDS consults with Status Cancelled. */
  function loadConsultsTab(gid){
    return withPlan("cs|"+CFG.FILE_CONSULT+"|"+gid, function(){ return gvizJson(CFG.FILE_CONSULT, "gid="+gid, "select * limit 1"); }, function(j){
      var L={isDate:false}, lab={};
      j.table.cols.forEach(function(c,i){ var l=(c.label||"").trim().toLowerCase(), x=colLetter(i);
        if(l==="date"){ L.d=x; L.isDate=/^date/.test(c.type||""); lab.d=c.label; } else if(l==="consult_type"){ L.t=x; lab.t=c.label; } else if(l==="status"){ L.s=x; lab.s=c.label; } else if(l==="total_consult") L.n=x; });
      if(!L.d||!L.t||!L.s||!L.n) throw new Error("Extract 1 columns not found");
      L.lab=[lab.d, lab.t, lab.s]; return L;
    }, function(L, cached){
      var floor="2026-07-01";
      return gvizJson(CFG.FILE_CONSULT, "gid="+gid,
        "select "+L.d+","+L.t+","+L.s+",sum("+L.n+") where "+L.d+" >= "+(L.isDate?"date '"+floor+"'":"'"+floor+"'")+" group by "+L.d+","+L.t+","+L.s).then(function(j){
        if(cached && !sameLabels((j.table.cols||[]).map(function(c){ return c.label; }), L.lab)) throw mismatch();
        return j; });
    }).then(function(j){
      var MAP={"PDS":"PDS","PDS Mounjaro":"PDS- Mounjaro","Non Pharma":"Non Pharma","GLP":"WLP - Non Pharma"};
      var out=[], rawList=[];
      (j.table.rows||[]).forEach(function(row){
        var c=row.c||[]; var d=parseAnyDate(c[0]&&(c[0].v!=null?c[0].v:"")); if(!d) return;
        var raw=c[1]&&c[1].v?String(c[1].v):"", st=c[2]&&c[2].v?String(c[2].v).trim():"", n=c[3]&&typeof c[3].v==="number"?c[3].v:0;
        if(raw==="PDS Cancellation") return;
        var type=MAP[raw]; if(!type) return;
        rawList.push({date:d, type:type, done:/^completed$/i.test(st), n:n});
        if(raw==="PDS" && /^cancel/i.test(st)) rawList.push({date:d, type:"PDS Cancellation", done:true, n:n, total:true});
        if(raw==="PDS" && /^cancel/i.test(st)) type="PDS Cancellation";
        else if(type!=="WLP - Non Pharma" && !/^completed$/i.test(st)) return;
        out.push({date:d, type:type, n:n});
      });
      out.raw=rawList;
      return out;
    });
  }

  /* "Extract 1" holds consults from 1 Oct 2026; "Extract 2" (same layout) holds Aug - early Oct 2026.
     Extract 2 fills only the days before Extract 1 starts, so no day is counted twice. */
  function loadConsults(){
    return Promise.all([loadConsultsTab(CFG.CONSULT_GID), loadConsultsTab(CFG.CONSULT_GID_OLD).catch(function(){ var e=[]; e.raw=[]; return e; })]).then(function(res){
      var a=res[0], b=res[1], min=null;
      a.forEach(function(x){ if(!min || x.date<min) min=x.date; }); (a.raw||[]).forEach(function(x){ if(!min || x.date<min) min=x.date; });
      function old(x){ return !min || x.date<min; }
      var out=a.concat(b.filter(old)); out.raw=(a.raw||[]).concat((b.raw||[]).filter(old));
      return out;
    });
  }
  /* Loads everything. Each source fails on its own (status recorded) so one broken sheet doesn't blank the page.
     The main audit workbook (PDS / Non Pharma tabs) can take minutes to answer, so load(onFast) calls onFast(data)
     as soon as every other sheet is in (data.auditPending = audit types still loading), then resolves with the
     full data. A type whose sheet failed is listed in data.auditFailed. */
  /* the last full result is kept in this browser (IndexedDB) so a repeat visit draws in well under a second;
     the live read carries on behind it and replaces it as soon as it is in */
  var SNAP_KEY="cc_snap_v1";
  function load(onFast){
    var status={}, liveShown=false;
    if(onFast) arcIdb().then(function(db){ return new Promise(function(res){ try{ var q=db.transaction("kv").objectStore("kv").get(SNAP_KEY); q.onsuccess=function(){ res(q.result); }; q.onerror=function(){ res(null); }; }catch(e){ res(null); } }); })
      .then(function(v){ if(!v || !v.d || liveShown || (Date.now()-v.t)>14*86400000) return; var d=v.d; d.savedAt=new Date(v.t); d.partial=true; d.auditPending=[]; try{ onFast(d); }catch(e){ if(window.console) console.error(e); } }).catch(function(){});
    function guard(name, p, fallback){ return p.then(function(v){ if(!status[name]) status[name]="ok"; return v; }).catch(function(e){ status[name]="error: "+(e&&e.message||e); return fallback; }); }
    var isSlow=function(s){ return s.file===CFG.FILE_AUDIT; };
    var liveRes=AUDIT_SOURCES.map(function(){ return undefined; }), arcRes=ARCHIVE_SOURCES.map(function(){ return undefined; });
    var liveP=AUDIT_SOURCES.map(function(s,i){ return loadChecklist(s).then(function(x){ liveRes[i]=x; }, function(){ liveRes[i]=null; }); });
    var fastIdx=[], slowIdx=[]; ARCHIVE_SOURCES.forEach(function(s,i){ (isSlow(s)?slowIdx:fastIdx).push(i); });
    function arcRun(idx){ return loadArchiveList(idx).then(function(list){ list.forEach(function(x,k){ arcRes[idx[k]] = x||null; }); }); }
    var other=Promise.all([
      guard("Consult & Diagnostics tickets", loadTicketsData(), []),
      guard("Medicine tickets", loadTicketsMedicine(), []),
      guard("Orders", loadOrders(), []),
      guard("PDS Cancellation reviews", loadCancellation(), []),
      guard("Consults (Extract 1)", loadConsults(), [])
    ]);
    var fastLive=Promise.all(liveP.filter(function(p,i){ return !isSlow(AUDIT_SOURCES[i]); })), fastArc=arcRun(fastIdx);
    var slowArc=arcRun(slowIdx);
    var slowLive=Promise.all(liveP.filter(function(p,i){ return isSlow(AUDIT_SOURCES[i]); }));
    function build(r, final){
      var st={}; Object.keys(status).forEach(function(k){ st[k]=status[k]; });
      var pending=[], failed=[], out=[];
      AUDIT_SOURCES.forEach(function(src,i){ var x=liveRes[i];
        if(x===undefined){ if(pending.indexOf(src.type)<0) pending.push(src.type); return; }
        if(x===null){ if(failed.indexOf(src.type)<0) failed.push(src.type); return; }
        out=out.concat(x); });
      var arcPend=arcRes.some(function(x){ return x===undefined; }), arcFail=arcRes.some(function(x){ return x===null; });
      AUDIT_SOURCES.forEach(function(src){ var lv=out.filter(function(x){ return x.type===src.type; }), ar=[];
        arcRes.forEach(function(rows,i){ if(ARCHIVE_SOURCES[i].type===src.type && rows) ar=ar.concat(rows); });
        out=out.concat(cutByDate(lv, ar, "date")); });
      st["Audits"] = pending.length ? "loading "+pending.join(" / ")+"…" : (failed.length ? "partial ("+failed.join(" / ")+" sheet failed)" : (arcFail ? "partial (a past sheet failed)" : (arcPend ? "loading past sheets…" : "ok")));
      var data={tickets:r[0].concat(r[1]), orders:r[2], audits:out.concat(r[3]), consults:r[4], status:st, fetchedAt:new Date(), auditPending:pending, auditFailed:failed, partial:!final};
      /* Total Lead per type and appointment day: live sheet rows, plus past sheets for days before the live sheet starts */
      var leads=[];
      AUDIT_SOURCES.forEach(function(src,i){ var x=liveRes[i], lv=(x&&x.leads)||{}, lvMin=Object.keys(lv).sort()[0], ar={};
        arcRes.forEach(function(rows,k){ if(ARCHIVE_SOURCES[k].type===src.type && rows && rows.leads){ for(var dd in rows.leads){ if(!lvMin || dd<lvMin) ar[dd]=(ar[dd]||0)+rows.leads[dd]; } } });
        [lv, ar].forEach(function(m){ for(var dd in m) leads.push({type:src.type, date:dd, n:m[dd]}); }); });
      var cl=(r[3]&&r[3].leads)||{}; for(var dd in cl) leads.push({type:"PDS Cancellation", date:dd, n:cl[dd]});
      data.leads=leads; data.consultsRaw=(r[4]&&r[4].raw)||[];
      /* earliest / latest audit date held per project — compute() flags periods the loaded audits don't cover */
      data.auditFrom={}; data.auditTo={};
      data.audits.forEach(function(a){ if(!data.auditFrom[a.type] || a.date<data.auditFrom[a.type]) data.auditFrom[a.type]=a.date; if(!data.auditTo[a.type] || a.date>data.auditTo[a.type]) data.auditTo[a.type]=a.date; });
      /* ticket tabs: earliest date held, and the Medicine tab's row count (an export capped at 25,000 rows drops old days) */
      data.medicineRows = r[1].reduce(function(s,x){ return s+x.n; },0);
      data.ticketFrom = data.tickets.reduce(function(m,x){ return (!m||x.date<m)?x.date:m; },null);
      var tMax=data.tickets.reduce(function(m,x){ return x.date>m?x.date:m; },"");
      var oMax=data.orders.reduce(function(m,x){ return x.date>m?x.date:m; },"");
      /* dates run to the latest ticket day; ticket rates use only days the Orders tab already has */
      data.through = tMax||oMax||null; data.ordersThrough = oMax||null;   /* "Data through" = last day in the ticket sheet */
      return data;
    }
    return Promise.all([other, fastLive, fastArc]).then(function(res){
      var r=res[0], slowDone=false; Promise.all([slowLive, slowArc]).then(function(){ slowDone=true; });
      return Promise.resolve().then(function(){
        if(onFast && !slowDone){ liveShown=true; try{ onFast(build(r, false)); }catch(e){ if(window.console) console.error(e); } }
        return Promise.all([slowLive, slowArc]);
      }).then(function(){ liveShown=true; var d=build(r, true);
        if(!d.auditFailed.length) arcIdb().then(function(db){ try{ db.transaction("kv","readwrite").objectStore("kv").put({t:Date.now(), d:d}, SNAP_KEY); }catch(e){} }).catch(function(){});
        return d; });
    });
  }

  function dumpPlans(){ return planAll(); }
  function localTodayIso(){ var d=new Date(); return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
  function quickRanges(D){
    var thr=D.through, first=CFG.FIRST_MONTH+"-01", out=[]; if(!thr) return out;
    var T=localTodayIso(); if(T<thr) T=thr;
    var ym=T.slice(0,7), m1=prevMonth(ym), m2=prevMonth(m1);
    function mk(k, chip, label, s, e, extra){
      var o={qk:k, chip:chip, label:label, start:s<first?first:s, end:e>thr?thr:e};
      o.off = (o.start>o.end) || e<first; if(extra) for(var x in extra) o[x]=extra[x];
      if(!o.off && o.key && o.end<e) o.partial=true;
      return o; }
    var Y=addDaysIso(T,-1);
    out.push(mk("today","Today","Today",T,T));
    out.push(mk("yesterday","Yesterday","Yesterday",Y,Y));
    out.push(mk("7d","Last 7 Days","Last 7 days",addDaysIso(thr,-6),thr));   /* last 7 / 30 days that have data */
    out.push(mk("mtd","MTD",monthLabel(ym)+" (MTD)",ym+"-01",T,{key:ym, partial:true}));
    out.push(mk("m1",monthLabel(m1),monthLabel(m1),m1+"-01",monthEnd(m1),{key:m1, short:monthLabel(m1)}));
    out.push(mk("m2",monthLabel(m2),monthLabel(m2),m2+"-01",monthEnd(m2),{key:m2, short:monthLabel(m2)}));
    var m3=prevMonth(m2), m4=prevMonth(m3);
    out.push(mk("m3",monthLabel(m3),monthLabel(m3),m3+"-01",monthEnd(m3),{key:m3, short:monthLabel(m3)}));
    out.push(mk("m4",monthLabel(m4),monthLabel(m4),m4+"-01",monthEnd(m4),{key:m4, short:monthLabel(m4)}));
    out.push(mk("30d","Last 30 Days","Last 30 days",addDaysIso(thr,-29),thr));
    out.push(mk("all","All Time","All time",first,thr));
    out.forEach(function(o){ if(o.key && o.start!==o.key+"-01"){ delete o.key; } });   /* month cut at the data start: compare by days */
    return out;
  }
  /* ---------- periods ---------- */
  /* Months from FIRST_MONTH to the data-through month. The last one is MTD when it isn't finished. */
  function periods(data){
    var out=[]; if(!data.through) return out;
    var lastYm=data.through.slice(0,7);
    for(var ym=CFG.FIRST_MONTH; ym<=lastYm; ym=nextMonth(ym)){
      var end=monthEnd(ym), partial=end>data.through;
      out.push({key:ym, start:ym+"-01", end:partial?data.through:end, label:monthLabel(ym)+(partial?" (MTD)":""), short:monthLabel(ym), partial:partial});
    }
    return out;
  }
  /* comparison window: the previous full month, or for an MTD window the same days last month (LMTD) */
  /* "Compare with": any chosen month instead of the previous period (kept in this browser, shared by all pages) */
  var CMP_LS="apollo_cmp_month";
  function getCompare(){ try{ var v=localStorage.getItem(CMP_LS)||""; return /^\d{4}-\d{2}$/.test(v) && v>=CFG.FIRST_MONTH ? v : ""; }catch(e){ return ""; } }
  function setCompare(ym){ try{ if(ym) localStorage.setItem(CMP_LS, ym); else localStorage.removeItem(CMP_LS); }catch(e){} }
  /* <option> list for a "Compare with" select: previous period + every month that has data */
  function compareOptions(D){ var cur=getCompare(), o='<option value="">Previous period</option>', last=D&&D.through?D.through.slice(0,7):null; if(!last) return o;
    for(var ym=last; ym>=CFG.FIRST_MONTH; ym=prevMonth(ym)) o+='<option value="'+ym+'"'+(ym===cur?' selected':'')+'>'+monthLabel(ym)+(ym===last && monthEnd(ym)>D.through?' (MTD)':'')+'</option>';
    return o; }
  function previousOf(p, auto){   /* auto = always the period just before (month-on-month tables) */
    var cm=auto ? "" : getCompare();
    if(cm && !(p.start>=cm+"-01" && p.end<=monthEnd(cm))) return {key:cm, start:cm+"-01", end:monthEnd(cm), label:monthLabel(cm), chosen:true};
    var pm=prevMonth(p.start.slice(0,7)), pmEnd=monthEnd(pm);
    if(!p.key){ var days=Math.round((new Date(p.end+"T00:00:00Z")-new Date(p.start+"T00:00:00Z"))/86400000)+1, pe=addDaysIso(p.start,-1); return {start:addDaysIso(pe,-(days-1)), end:pe, label:days===1?"previous day":"previous "+days+" days"}; }
    var e = p.partial ? pm+"-"+p.end.slice(8,10) : pmEnd; if(e>pmEnd) e=pmEnd;
    return {key:pm, start:pm+"-01", end:e, label:monthLabel(pm)+(p.partial?" (same days)":""), partial:p.partial};
  }

  /* ---------- scoring ---------- */
  function rag(score){ if(score===null||isNaN(score)) return "none"; return score>=CFG.RAG.green?"green":(score>=CFG.RAG.amber?"amber":"red"); }
  /* comparison windows: when the current range runs past the last day in the Orders tab, cut the comparison's
     ticket days by the same number of days, so both sides compare like with like */
  function ticketEndFor(D, cur, pv){ var o=D.ordersThrough||D.through; if(!o||!pv||!(cur.end>o)||cur.start>o) return null;
    var lag=Math.round((new Date(cur.end+"T00:00:00Z")-new Date(o+"T00:00:00Z"))/86400000); return addDaysIso(pv.end,-lag); }
  function compute(data, s, e, tEnd){
    function inR(d){ return d>=s && d<=e; }
    function inT(d){ return inR(d) && (!tEnd || d<=tEnd); }
    /* audits */
    var byProj={}; PROJECTS.forEach(function(p){ byProj[p]={type:p, audits:0, scored:0, sum:0, zero:0, pass:0, consults:0, totalConsult:0, completedConsult:0, leads:0}; });
    data.audits.forEach(function(a){ if(!inR(a.date)) return; var b=byProj[a.type]; if(!b) return;
      b.audits++; if(a.score!==null){ b.scored++; b.sum+=a.score; if(a.score===0) b.zero++; if(a.score>=0.9) b.pass++; } });
    var cs=addDaysIso(s,-1), ce=addDaysIso(e,-1);   /* D-1: audits on day X cover consults of day X-1 */
    data.consults.forEach(function(c){ if(c.date>=cs && c.date<=ce && byProj[c.type]) byProj[c.type].consults+=c.n; });
    /* same definitions as the Full Dashboard's Project-wise Audit Summary: Total Consult = booked (every status),
       Completed Consult = Completed only (PDS Cancellation = cancelled PDS consults for both), Total Lead = rows in
       the type's audit sheet by Date of Appointment; all on the D-1 window */
    (data.consultsRaw||[]).forEach(function(c){ if(c.date<cs || c.date>ce || !byProj[c.type]) return; var b=byProj[c.type]; b.totalConsult+=c.n; if(c.done) b.completedConsult+=c.n; });
    (data.leads||[]).forEach(function(l){ if(l.date>=cs && l.date<=ce && byProj[l.type]) byProj[l.type].leads+=l.n; });
    var A={audits:0, scored:0, sum:0, zero:0, pass:0, consults:0, totalConsult:0, completedConsult:0, leads:0};
    PROJECTS.forEach(function(p){ var b=byProj[p]; A.audits+=b.audits; A.scored+=b.scored; A.sum+=b.sum; A.zero+=b.zero; A.pass+=b.pass; A.consults+=b.consults;
      if(p!=="PDS Cancellation") A.totalConsult+=b.totalConsult;   /* cancelled PDS consults are already inside PDS booked */
      A.completedConsult+=b.completedConsult; A.leads+=b.leads;
      b.auditedPct = b.completedConsult ? b.audits/b.completedConsult*100 : null;
      b.avg=b.scored?b.sum/b.scored*100:null; b.coverage=b.consults?b.audits/b.consults*100:null; b.passPct=b.scored?b.pass/b.scored*100:null; });
    A.score = A.scored ? A.sum/A.scored*100 : null;
    A.coverage = A.consults ? A.audits/A.consults*100 : null;
    A.auditedPct = A.completedConsult ? A.audits/A.completedConsult*100 : null;
    /* auditor-wise: audits by type, scores given, critical errors found, time from Audit start / end */
    var AU={};
    data.audits.forEach(function(a){ if(!inR(a.date) || !a.au) return;
      var x=AU[a.au]||(AU[a.au]={auditor:a.au, audits:0, byType:{}, minByType:{}, scored:0, sum:0, zero:0, minutes:0, timed:0, days:{}});
      x.audits++; x.byType[a.type]=(x.byType[a.type]||0)+1; x.days[a.date]=1;
      if(a.score!==null && a.score!==undefined){ x.scored++; x.sum+=a.score; if(a.score===0) x.zero++; }
      if(a.min!=null){ x.minutes+=a.min; x.timed++; x.minByType[a.type]=(x.minByType[a.type]||0)+a.min; } });
    A.auditors=Object.keys(AU).map(function(k){ var x=AU[k]; x.workDays=Object.keys(x.days).length; delete x.days;
      x.perDay=x.workDays?x.audits/x.workDays:null; x.avg=x.scored?x.sum/x.scored*100:null; x.minPerDay=x.workDays?x.minutes/x.workDays:null; x.minPerAudit=x.timed?x.minutes/x.timed:null; return x; })
      .sort(function(a,b){ return b.audits-a.audits; });
    A.passPct = A.scored ? A.pass/A.scored*100 : null;
    A.projects = PROJECTS.map(function(p){ return byProj[p]; });
    /* projects whose live sheet doesn't reach back to the start of this window */
    var pend=data.auditPending||[], fail=data.auditFailed||[], to=data.auditTo||{};
    A.missing = ["PDS","Non Pharma","PDS- Mounjaro","WLP - Non Pharma"].filter(function(p){ var f=data.auditFrom&&data.auditFrom[p]; if(!f || f>s) return true; return (pend.indexOf(p)>=0 || fail.indexOf(p)>=0) && (!to[p] || to[p]<e); })
      .map(function(p){ return {type:p, from:data.auditFrom&&data.auditFrom[p]||null, pending:pend.indexOf(p)>=0, failed:fail.indexOf(p)>=0, to:to[p]||null}; });
    A.incomplete = A.missing.length>0;

    /* tickets */
    var bus={};
    BUS.forEach(function(b){ bus[b.key]={key:b.key, label:b.label, orders:0, high:0, medium:0, pending:0, cats:{}, frtSum:0, frtN:0, resSum:0, resN:0}; });
    data.orders.forEach(function(o){ if(!inT(o.date)) return; BUS.forEach(function(b){ if(o.bu===b.orderBu) bus[b.key].orders+=o.orders; }); });
    var oT=data.ordersThrough, waiting=0;
    data.tickets.forEach(function(t){ if(!inT(t.date)) return; if(oT && t.date>oT){ waiting+=(t.n||1); return; } var b=bus[t.bu]; if(!b) return;
      if(t.sev==="High") b.high+=t.n; else b.medium+=t.n;
      if(/pending|open/i.test(t.status)) b.pending+=t.n;
      b.frtSum+=t.frtSum; b.frtN+=t.frtN; b.resSum+=t.resSum; b.resN+=t.resN;
      var k=t.cat; var c=b.cats[k]||(b.cats[k]={cat:k, sev:t.sev, n:0, pending:0, frtSum:0, frtN:0, resSum:0, resN:0});
      c.n+=t.n; if(/pending|open/i.test(t.status)) c.pending+=t.n; c.frtSum+=t.frtSum; c.frtN+=t.frtN; c.resSum+=t.resSum; c.resN+=t.resN; });
    var T={orders:0, high:0, medium:0, tickets:0, weighted:0, pending:0, lines:[]};
    var scoreSum=0, scoreN=0;
    BUS.forEach(function(bd){ var b=bus[bd.key];
      b.tickets=b.high+b.medium; b.weighted=CFG.HIGH_WEIGHT*b.high+CFG.MEDIUM_WEIGHT*b.medium;
      b.per10k = b.orders ? b.weighted/b.orders*10000 : null;
      b.rawPer10k = b.orders ? b.tickets/b.orders*10000 : null;
      b.score = b.orders ? Math.max(0, 100*(1 - b.weighted/b.orders)) : null;
      b.frt = b.frtN ? b.frtSum/b.frtN : null; b.res = b.resN ? b.resSum/b.resN : null;
      b.catList = Object.keys(b.cats).map(function(k){ var c=b.cats[k]; c.frt=c.frtN?c.frtSum/c.frtN:null; c.res=c.resN?c.resSum/c.resN:null;
        c.per10k=b.orders?c.n/b.orders*10000:null; c.share=b.tickets?c.n/b.tickets*100:null; return c; })
        .sort(function(x,y){ return (x.sev===y.sev?0:(x.sev==="High"?-1:1)) || y.n-x.n; });
      if(b.score!==null){ scoreSum+=b.score; scoreN++; }
      T.orders+=b.orders; T.high+=b.high; T.medium+=b.medium; T.tickets+=b.tickets; T.weighted+=b.weighted; T.pending+=b.pending;
      T.lines.push(b); });
    T.score = scoreN ? scoreSum/scoreN : null;
    T.per10k = T.orders ? T.weighted/T.orders*10000 : null;

    /* ---- deduction model (agreed 2026-10-10): start at 100, lose points per problem, heaviest first ----
       Critical error  = zero-score audits as % of scored audits           x 6 points
       High ticket     = High tickets per 1,000 orders (avg of 3 lines)    x 4 points
       Medium ticket   = Medium tickets per 1,000 orders (avg of 3 lines)  x 2 points
       Others          = audit points lost on non-critical parameters      x 1 point
                         (100 - average score of the audits that scored above 0) */
    var nz=0, nzSum=0;
    data.audits.forEach(function(a){ if(inR(a.date) && a.score!==null && a.score>0 && SCORED_SET[a.type]){ nz++; nzSum+=a.score; } });
    var hSum=0, mSum=0, lines=0;
    T.lines.forEach(function(b){
      b.highPer1k = b.orders ? b.high/b.orders*1000 : null;
      b.medPer1k  = b.orders ? b.medium/b.orders*1000 : null;
      b.ptsLost   = b.orders ? CFG.D_HIGH*b.highPer1k + CFG.D_MEDIUM*b.medPer1k : null;
      if(b.orders){ hSum+=b.highPer1k; mSum+=b.medPer1k; lines++; }
    });
    var D = {
      critical: {rate: A.scored ? A.zero/A.scored*100 : null, unit:"% of audits", weight:CFG.D_CRITICAL, label:"Critical errors (zero-score audits)"},
      high:     {rate: lines ? hSum/lines : null, unit:"per 1,000 orders", weight:CFG.D_HIGH, label:"High-severity tickets"},
      medium:   {rate: lines ? mSum/lines : null, unit:"per 1,000 orders", weight:CFG.D_MEDIUM, label:"Medium-severity tickets"},
      others:   {rate: nz ? 100 - nzSum/nz*100 : null, unit:"audit points missed", weight:CFG.D_OTHERS, label:"Non-critical audit misses"}
    };
    var lost=0, have=0;
    ["critical","high","medium","others"].forEach(function(k){ var x=D[k]; x.pts = x.rate==null ? null : x.rate*x.weight; if(x.pts!=null){ lost+=x.pts; have++; } });
    D.total = lost;
    var noOrders = !!(oT && s>oT);
    var overall = (have && !noOrders) ? Math.max(0, 100 - lost) : null;
    A.nonZeroAvg = nz ? nzSum/nz*100 : null; A.nzN = nz;

    /* ---- score by business line (agreed 2026-10-24) — same weights, each line scored on its own:
       Pharmacy    = PDS + PDS- Mounjaro (WLP) + WLP - Non Pharma (GLP) audits + Pharmacy tickets
       Consult     = Non Pharma audits + Consult tickets
       Diagnostics = Diagnostics tickets only (no audits) */
    var BU = {};
    BUS.forEach(function(bd){
      var types = BU_AUDITS[bd.key]||[], tset={}; types.forEach(function(t){ tset[t]=1; });
      var au={audits:0, scored:0, zero:0, nz:0, nzSum:0, sum:0};
      if(types.length) data.audits.forEach(function(a){ if(!inR(a.date) || !tset[a.type]) return; au.audits++;
        if(a.score!==null){ au.scored++; au.sum+=a.score; if(a.score===0) au.zero++; else { au.nz++; au.nzSum+=a.score; } } });
      var line = T.lines.filter(function(b){ return b.key===bd.key; })[0];
      var dd = {
        critical: {rate: au.scored ? au.zero/au.scored*100 : null, weight:CFG.D_CRITICAL},
        high:     {rate: line && line.orders ? line.highPer1k : null, weight:CFG.D_HIGH},
        medium:   {rate: line && line.orders ? line.medPer1k : null, weight:CFG.D_MEDIUM},
        others:   {rate: au.nz ? 100 - au.nzSum/au.nz*100 : null, weight:CFG.D_OTHERS}
      };
      var bl=0, bh=0; Object.keys(dd).forEach(function(k){ var x=dd[k]; x.pts = x.rate==null ? null : x.rate*x.weight; if(x.pts!=null){ bl+=x.pts; bh++; } });
      dd.total = bl;
      var ticketsOk = !!(line && line.orders) && !noOrders;
      var sc = (bh && ticketsOk) ? Math.max(0, 100-bl) : null;
      BU[bd.key] = {key:bd.key, label:bd.label, types:types, audit:au, avgScore: au.scored ? au.sum/au.scored*100 : null, nonZeroAvg: au.nz ? au.nzSum/au.nz*100 : null,
                    tickets:line, ded:dd, score:sc, rag:rag(sc)};
    });
    return {bu:BU, ticketsWaiting:waiting, ordersThrough:oT, noOrders:noOrders, start:s, end:e, audit:A, tickets:T, deductions:D, overall:overall, rag:rag(overall), partialInputs:(have<4)};
  }

  /* weekly buckets (Mon-Sun) inside a window, for trend tables */
  function weeks(s, e){
    var out=[], d=new Date(s+"T00:00:00Z"); var dow=(d.getUTCDay()+6)%7; d.setUTCDate(d.getUTCDate()-dow);
    while(d.toISOString().slice(0,10)<=e){ var ws=d.toISOString().slice(0,10); var we=addDaysIso(ws,6);
      out.push({start:ws<s?s:ws, end:we>e?e:we}); d.setUTCDate(d.getUTCDate()+7); }
    return out;
  }

  root.CC = { dumpPlans:dumpPlans, CFG:CFG, BUS:BUS, HIGH:HIGH, HIGH_LABELS:HIGH_LABELS, PROJECTS:PROJECTS, BU_AUDITS:BU_AUDITS, load:load, periods:periods, quickRanges:quickRanges, previousOf:previousOf, getCompare:getCompare, setCompare:setCompare, compareOptions:compareOptions, ticketEndFor:ticketEndFor, compute:compute, weeks:weeks, rag:rag,
    util:{ dateLabel:dateLabel, shortDate:shortDate, monthLabel:monthLabel, addDaysIso:addDaysIso, parseAnyDate:parseAnyDate } };
})(typeof window!=="undefined" ? window : globalThis);
