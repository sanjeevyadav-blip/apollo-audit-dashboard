/* Apollo dashboards — read the twice-daily synced copies instead of the live Google Sheets.
   A Google Apps Script copies only the tabs the dashboards use into two light spreadsheets
   every day around 08:00 and 12:30 IST. This file sends every page's Google Sheets (gviz)
   request for one of those tabs to its synced copy. If the synced copy can't be read or is
   still empty, the request falls back to the live sheet, so nothing breaks.
   Past-data (archive) sheets are not listed here and are still read directly. */
(function (root) {
  if (root.APOLLO_SYNC) return;
  var MAIN = "1r60CNVIf0IAnO93Jo6bvBVZW6yzRGbYn4QmZElcDBds";   // Apollo Dashboard Data (synced) - Audits
  var OPS  = "1cnvNnDBecouFoQmSX7TQ_tY2s99aAJGJ905--VyrTmM";   // Apollo Dashboard Data (synced) - Ops
  /* source file id -> [[source gid, source tab name, synced file, synced gid], ...] */
  var MAP = {
    "1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA": [          // Revised Audit Sheet - QT_updated
      ["1450256701", "Merge Overall Sheet", MAIN, 1007],
      ["324972189", "Non Pharma Audit Sheet", MAIN, 1008],
      ["0", "PDS Audit Sheet", MAIN, 1009],
      ["849247866", "WLP_Audit_BS WLP Audits_Import", MAIN, 1010],
      ["1491140796", "WLP_Audit_PDS-Mounjaro_Import", MAIN, 1011]],
    "15S35EFbog1e00UwEByq0bQomvaw5OaBrHCkib_vHXzQ": [          // WLP Audits
      ["1328268744", "PDS-Mounjaro", MAIN, 1001],
      ["1348901453", "BS WLP Audits", MAIN, 1002]],
    "1AACuecSEz3JvPZPSwpzCj6XVWEkF8kY6NWlYHGZi7cY": [          // PDS Cancellations - Audit Sheet_updated
      ["909502922", "PDS Cancellation Sheet", MAIN, 1003],
      ["796650823", "PDS_Cancellation_Sheet_2", MAIN, 1004]],
    "1vIZ-sIvDExXL8euub4Rh6opkHjqR5ANwuO5yeFFJzVo": [          // login hours (from PDS System Supply)
      [null, "Doctors", MAIN, 1005],
      [null, "LoginDaily", MAIN, 1006]],
    "1NKOgta897n5SJH38fx-Q3rGiCmfd-x0zEUuAliVhhG4": [          // Patient escalation Tickets - Audit
      ["2075545445", "Tickets 2026", OPS, 2001]],
    "19utnwA01R-poW79N2RlkzbzrTHdozns6Jo8TQjGMjqw": [          // CS_MOM
      ["0", "Sheet1", OPS, 2002]],
    "1NQ7mxCPLjjHOM_R_s1QPGo4nUMTs03xfIa3S_eN6Ey8": [          // Trainer Acknowledgement (Responses)
      ["456645703", "Form Responses 1", OPS, 2003]],
    "1ZpL8LwvgG_QNeSbqKtQ5SAmL8wrLg2cbfsXt-AfeDmM": [          // CSAT Rating & Patient Review
      ["1513006442", "Negative Review Appointments", OPS, 2004]],
    "1EaxJ4Y6f2o3g9d5r5-HOnvsjRCGrD8sDAEPyY6lRP3Y": [          // Ms. Mubaraka Consults Tracker
      ["126456079", "GLP1 Leads", OPS, 2005]],
    "1KlB3BOa5VRWux7_6ZTJyP13rA9SRtYoLrBjvtLUcaKU": [          // Doctor Tickets
      ["1767514440", "Orders", OPS, 2006],
      ["0", "Data", OPS, 2007],
      ["544383008", "Medicine", OPS, 2008]],
    "10uJxWSe0jWpfuJRA5girKGafhm7y_GLEw1tW5zz_hHg": [          // Total_Consults
      ["1752463132", "Extract 1", OPS, 2009]]
  };
  var stats = {synced: 0, fallback: 0, direct: 0};

  /* gviz URL of a listed tab -> the same request against the synced copy (or null) */
  function syncedUrl(url) {
    var m = String(url).match(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]+)\/gviz\/tq\?(.*)$/);
    if (!m || !MAP[m[1]]) return null;
    var parts = m[2].split("&"), gid = null, sheet = null, keep = [];
    parts.forEach(function (p) {
      var k = p.split("=")[0];
      if (k === "gid") gid = decodeURIComponent(p.slice(4));
      else if (k === "sheet") sheet = decodeURIComponent(p.slice(6).replace(/\+/g, " "));
      else keep.push(p);
    });
    var hit = null;
    MAP[m[1]].forEach(function (e) {
      if (hit) return;
      if (gid !== null && e[0] !== null && gid === e[0]) hit = e;
      else if (sheet !== null && sheet.trim().toLowerCase() === e[1].toLowerCase()) hit = e;
    });
    if (!hit) return null;
    return "https://docs.google.com/spreadsheets/d/" + hit[2] + "/gviz/tq?" + keep.concat("gid=" + hit[3]).join("&");
  }

  /* true when a synced reply has no usable data (tab not filled yet, or an error page) */
  function emptyOrError(text) {
    var t = String(text || "");
    if (!t.trim()) return true;
    if (/^\s*<(!doctype|html)/i.test(t)) return true;
    if (/^\s*\{\s*"version"/.test(t) && /"status"\s*:\s*"error"/.test(t)) return true;   // csv-mode error reply
    if (/google\.visualization\.Query\.setResponse/.test(t)) {
      if (/"status"\s*:\s*"error"/.test(t)) return true;
      try {                                   // a never-filled tab: no rows and no column labels
        var j = JSON.parse(t.replace(/^[^(]*\(/, "").replace(/\);?\s*$/, ""));
        var tb = j.table || {};
        if (!(tb.rows || []).length && !(tb.cols || []).some(function (c) { return c && c.label; })) return true;
      } catch (e) {}
    }
    return false;
  }

  var nativeFetch = root.fetch && root.fetch.bind(root);
  if (!nativeFetch) return;
  root.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url);
    var su = url ? syncedUrl(url) : null;
    if (!su) { if (url && /docs\.google\.com\/spreadsheets/.test(url)) stats.direct++; return nativeFetch(input, init); }
    return nativeFetch(su, init).then(function (r) {
      if (!r.ok) throw new Error("synced http " + r.status);
      return r.text().then(function (t) {
        if (emptyOrError(t)) throw new Error("synced copy empty");
        stats.synced++;
        return new Response(t, {status: 200, statusText: "OK", headers: {"Content-Type": r.headers.get("Content-Type") || "text/plain"}});
      });
    }).catch(function (e) {
      if (init && init.signal && init.signal.aborted) throw e;
      stats.fallback++;
      return nativeFetch(input, init);
    });
  };

  root.APOLLO_SYNC = {
    main: MAIN, ops: OPS, stats: stats, url: syncedUrl,
    /* when the synced copies were last refreshed (from the _meta tab), e.g. "2026-12-02 12:31" */
    lastSync: function () {
      return nativeFetch("https://docs.google.com/spreadsheets/d/" + MAIN + "/gviz/tq?tqx=out:csv&gid=1000&range=B1&headers=0&_ts=" + Date.now(), {cache: "no-store"})
        .then(function (r) { return r.ok ? r.text() : ""; })
        .then(function (t) { t = String(t).replace(/"/g, "").trim(); return /^\d{4}-\d{2}-\d{2}/.test(t) ? t : null; })
        .catch(function () { return null; });
    }
  };
})(typeof window !== "undefined" ? window : this);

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
    FILE_CONSULT: "10uJxWSe0jWpfuJRA5girKGafhm7y_GLEw1tW5zz_hHg", CONSULT_GID: "1752463132"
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
    {type:"PDS- Mounjaro", file:"1GUocnux4UV3hDTs0fgQuRF9HHN1VJo4sj1j2kd4YkMA", sheet:"WLP_Audit_PDS-Mounjaro_Import", headers:0},   /* Sep–Oct 2026 Mounjaro (the live PDS-Mounjaro tab was reset in Nov) */
    {type:"WLP - Non Pharma", file:"1PL-yTfCm6ZJa2gOtcXV_C1clCK0DSMY844FxtnDhckw", sheet:"BS WLP from Feb 2026", headers:0}
  ];
  var ARCHIVE_CANCEL = {file:"13GgExKCC_7Gstbwl-TOSSSvNzuQ7YNDFvs5KvR903fc", sheet:"PDS Cancellation Sheet"};
  /* archived sheets don't change: cache what was read for 24 h in this browser and read them one at a time (less load on Google) */
  function arcIdb(){ return new Promise(function(res,rej){ if(!window.indexedDB) return rej(new Error("no idb")); var q; try{ q=indexedDB.open("apollo_archive",1); }catch(e){ return rej(e); } q.onupgradeneeded=function(){ q.result.createObjectStore("kv"); }; q.onsuccess=function(){ res(q.result); }; q.onerror=function(){ rej(q.error); }; }); }
  function arcCacheGet(key){ return arcIdb().then(function(db){ return new Promise(function(res){ try{ var q=db.transaction("kv").objectStore("kv").get(key); q.onsuccess=function(){ var v=q.result; res(v && (Date.now()-v.t)<86400000 ? v.d : null); }; q.onerror=function(){ res(null); }; }catch(e){ res(null); } }); }).catch(function(){ return null; }); }
  function arcCachePut(key, d){ return arcIdb().then(function(db){ try{ db.transaction("kv","readwrite").objectStore("kv").put({t:Date.now(), d:d}, key); }catch(e){} }).catch(function(){}); }
  function arcSeq(list, fn, failVal){ var out=[], p=Promise.resolve(); list.forEach(function(x,i){ p=p.then(function(){ /* a past sheet that doesn't answer in 45s counts as failed, so one slow file can't hold up the page */ return Promise.race([fn(x,i), new Promise(function(res){ setTimeout(function(){ res(failVal===undefined?null:failVal); }, 45000); })]); }).then(function(v){ out[i]=v; }); }); return p.then(function(){ return out; }); }
  /* past sheets are cached one by one (24 h), so one sheet that won't answer doesn't force the others to be re-read */
  function loadArchiveOne(s){ var key="cc_v5|"+s.file+"|"+s.sheet;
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
    return gvizJson(CFG.FILE_TICKETS, "gid="+CFG.GID_TICKETS_MED, "select * limit 1").then(function(j){
      var L={}; j.table.cols.forEach(function(c,i){ var l=(c.label||"").trim().toLowerCase(), x=colLetter(i);
        if(l==="ticket_date") L.d=x; else if(l==="category") L.c=x; else if(l==="status") L.s=x; else if(l==="ticket_no") L.n=x;
        else if(l==="first_response_time_in_hrs") L.f=x; else if(l==="resolution_time") L.r=x; });
      if(!L.d||!L.c||!L.n) throw new Error("Medicine tab columns not found");
      return gvizJson(CFG.FILE_TICKETS, "gid="+CFG.GID_TICKETS_MED,
        "select "+L.d+","+L.c+","+(L.s||L.c)+",count("+L.n+")"+(L.f?",sum("+L.f+"),count("+L.f+")":"")+(L.r?",sum("+L.r+"),count("+L.r+")":"")+
        " where "+L.d+" is not null group by "+L.d+","+L.c+(L.s?","+L.s:""));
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
    var base="sheet="+encodeURIComponent(src.sheet);
    return gvizCsv(src.file, base, "select * limit 1", src.headers).then(function(h){
      var hdr=fixHdr((h[0]||[]).map(function(x){ return String(x).trim(); }), src);
      var ia=findIdx(hdr,/^date of audit$/i), iu=findIdx(hdr,/^auditor name$/i), is=findIdx(hdr,/^attained %$/i), it=findIdx(hdr,/^doctor type$/i);
      if(ia<0||iu<0||is<0) throw new Error("columns not found in "+src.sheet);
      var sel=[ia,iu,is].concat(it>=0?[it]:[]).map(colLetter).join(",");
      return gvizCsv(src.file, base, "select "+sel, src.headers).then(function(rows){
        var out=[];
        for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r) continue;
          var d=parseAnyDate(r[0]), au=canonicalAuditorName(r[1]); if(!d||!au) continue;
          out.push({type:src.type, date:d, score:parsePct(r[2]), dtype:(it>=0?(r[3]||"").trim():"")||"—"}); }
        return out;
      });
    });
  }
  function loadCancellationTab(base, file){
    return gvizCsv(file||CFG.FILE_CANCEL, base, "select *", 0).then(function(rows){
      var hdr=rows[0].map(function(x){ return String(x).trim(); });
      var ia=findIdx(hdr,/^date of audit$/i), ip=findIdx(hdr,/^date of appointment/i), iu=findIdx(hdr,/^auditor name$/i);
      if(ia<0) throw new Error("cancellation columns not found");
      var out=[];
      for(var i=1;i<rows.length;i++){ var r=rows[i]; if(!r) continue;
        out.push({a:parseAnyDate(r[ia]), p:ip>=0?parseAnyDate(r[ip]):null, au:iu>=0?(r[iu]||"").trim():""}); }
      return out;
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
      rows = rows.concat(cutByDate(rows.filter(function(r){ return r.a; }), res[2].filter(function(r){ return r.a; }), "a"));
      return rows.filter(function(r){ return r.a && r.au; }).map(function(r){ return {type:"PDS Cancellation", date:r.a, score:null, dtype:"—"}; });
    });
  }
  /* Completed consults per day x project (same rules as the audit dashboard's Total Consult):
     Completed only; WLP - Non Pharma (GLP) at booked level; PDS Cancellation = PDS consults with Status Cancelled. */
  function loadConsults(){
    return gvizJson(CFG.FILE_CONSULT, "gid="+CFG.CONSULT_GID, "select * limit 1").then(function(j){
      var L={}, isDate=false;
      j.table.cols.forEach(function(c,i){ var l=(c.label||"").trim().toLowerCase(), x=colLetter(i);
        if(l==="date"){ L.d=x; isDate=/^date/.test(c.type||""); } else if(l==="consult_type") L.t=x; else if(l==="status") L.s=x; else if(l==="total_consult") L.n=x; });
      if(!L.d||!L.t||!L.s||!L.n) throw new Error("Extract 1 columns not found");
      var floor="2026-07-01";
      return gvizJson(CFG.FILE_CONSULT, "gid="+CFG.CONSULT_GID,
        "select "+L.d+","+L.t+","+L.s+",sum("+L.n+") where "+L.d+" >= "+(isDate?"date '"+floor+"'":"'"+floor+"'")+" group by "+L.d+","+L.t+","+L.s);
    }).then(function(j){
      var MAP={"PDS":"PDS","PDS Mounjaro":"PDS- Mounjaro","Non Pharma":"Non Pharma","GLP":"WLP - Non Pharma"};
      var out=[];
      (j.table.rows||[]).forEach(function(row){
        var c=row.c||[]; var d=parseAnyDate(c[0]&&(c[0].v!=null?c[0].v:"")); if(!d) return;
        var raw=c[1]&&c[1].v?String(c[1].v):"", st=c[2]&&c[2].v?String(c[2].v).trim():"", n=c[3]&&typeof c[3].v==="number"?c[3].v:0;
        if(raw==="PDS Cancellation") return;
        var type=MAP[raw]; if(!type) return;
        if(raw==="PDS" && /^cancel/i.test(st)) type="PDS Cancellation";
        else if(type!=="WLP - Non Pharma" && !/^completed$/i.test(st)) return;
        out.push({date:d, type:type, n:n});
      });
      return out;
    });
  }

  /* Loads everything. Each source fails on its own (status recorded) so one broken sheet doesn't blank the page.
     The main audit workbook (PDS / Non Pharma tabs) can take minutes to answer, so load(onFast) calls onFast(data)
     as soon as every other sheet is in (data.auditPending = audit types still loading), then resolves with the
     full data. A type whose sheet failed is listed in data.auditFailed. */
  function load(onFast){
    var status={};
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
    var slowArc=fastArc.then(function(){ return arcRun(slowIdx); });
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
        if(onFast && !slowDone){ try{ onFast(build(r, false)); }catch(e){ if(window.console) console.error(e); } }
        return Promise.all([slowLive, slowArc]);
      }).then(function(){ return build(r, true); });
    });
  }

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
  function previousOf(p){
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
    var byProj={}; PROJECTS.forEach(function(p){ byProj[p]={type:p, audits:0, scored:0, sum:0, zero:0, pass:0, consults:0}; });
    data.audits.forEach(function(a){ if(!inR(a.date)) return; var b=byProj[a.type]; if(!b) return;
      b.audits++; if(a.score!==null){ b.scored++; b.sum+=a.score; if(a.score===0) b.zero++; if(a.score>=0.9) b.pass++; } });
    var cs=addDaysIso(s,-1), ce=addDaysIso(e,-1);   /* D-1: audits on day X cover consults of day X-1 */
    data.consults.forEach(function(c){ if(c.date>=cs && c.date<=ce && byProj[c.type]) byProj[c.type].consults+=c.n; });
    var A={audits:0, scored:0, sum:0, zero:0, pass:0, consults:0};
    PROJECTS.forEach(function(p){ var b=byProj[p]; A.audits+=b.audits; A.scored+=b.scored; A.sum+=b.sum; A.zero+=b.zero; A.pass+=b.pass; A.consults+=b.consults;
      b.avg=b.scored?b.sum/b.scored*100:null; b.coverage=b.consults?b.audits/b.consults*100:null; b.passPct=b.scored?b.pass/b.scored*100:null; });
    A.score = A.scored ? A.sum/A.scored*100 : null;
    A.coverage = A.consults ? A.audits/A.consults*100 : null;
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

  root.CC = { CFG:CFG, BUS:BUS, HIGH:HIGH, HIGH_LABELS:HIGH_LABELS, PROJECTS:PROJECTS, BU_AUDITS:BU_AUDITS, load:load, periods:periods, quickRanges:quickRanges, previousOf:previousOf, ticketEndFor:ticketEndFor, compute:compute, weeks:weeks, rag:rag,
    util:{ dateLabel:dateLabel, shortDate:shortDate, monthLabel:monthLabel, addDaysIso:addDaysIso, parseAnyDate:parseAnyDate } };
})(typeof window!=="undefined" ? window : globalThis);
