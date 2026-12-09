'use strict';

// ─── AUTH ─────────────────────────────────────────────────────────────────────
const DEFAULT_USERS = [
  { username:'admin',  password:'admin123',   role:'admin',  nome:'Amministratore' },
  { username:'hr',     password:'hr2024',     role:'editor', nome:'Ufficio HR' },
  { username:'viewer', password:'viewer2024', role:'viewer', nome:'Visualizzatore' },
];
const ALL_PERMISSIONS={view:{label:'Visualizza record',desc:'Vedere i dati nelle tabelle'},add:{label:'Aggiungi record',desc:'Inserire nuovi record'},edit:{label:'Modifica record',desc:'Modificare record esistenti'},delete:{label:'Elimina record',desc:'Cancellare record'},import:{label:'Importa dati',desc:'Caricare file Excel o ZIP'},export:{label:'Esporta dati',desc:'Scaricare Excel e backup'},print:{label:'Stampa',desc:'Stampare tabelle e report'},allegati:{label:'Gestione allegati PDF',desc:'Caricare e scaricare PDF'},quick_search:{label:'Ricerche rapide',desc:'Ricerche predefinite'},adv_search:{label:'Ricerca avanzata',desc:'Filtri avanzati'},stats:{label:'Statistiche per anno',desc:'Vedere le statistiche'},clear_table:{label:'Svuota tabella',desc:'Eliminare tutti i record'},manage_users:{label:'Gestione utenti',desc:'Solo admin'}};
const ROLE_DEFAULTS={admin:Object.keys(ALL_PERMISSIONS),editor:['view','add','edit','import','export','print','allegati','quick_search','adv_search','stats'],viewer:['view','quick_search','adv_search','stats','print']};
const Auth={
  getUsers(){const s=localStorage.getItem('gest_users');const users=s?JSON.parse(s):DEFAULT_USERS;return users.map(u=>{if(!u.permissions)u.permissions=ROLE_DEFAULTS[u.role]||ROLE_DEFAULTS.viewer;return u;});},
  saveUsers(u){localStorage.setItem('gest_users',JSON.stringify(u));},
  login(u,p){const x=this.getUsers().find(x=>x.username===u&&x.password===p);if(x){sessionStorage.setItem('gest_sess',JSON.stringify(x));return x;}return null;},
  logout(){sessionStorage.removeItem('gest_sess');},
  current(){const s=sessionStorage.getItem('gest_sess');return s?JSON.parse(s):null;},
  isAdmin(){const u=this.current();return u&&u.role==='admin';},
  can(perm){const u=this.current();if(!u)return false;if(u.role==='admin')return true;return(u.permissions||ROLE_DEFAULTS[u.role]||[]).includes(perm);},
  canEdit(){return this.can('edit')||this.can('add');},
  hiddenCompanies(){const u=this.current();if(!u||u.role==='admin')return[];return u.hiddenCompanies||[];},
};

// ─── STORE ────────────────────────────────────────────────────────────────────
// ─── STATO CONNESSIONE NAS (pallino verde/rosso) ──────────────────────────────
// Verde = NAS raggiungibile e salvataggi arrivati. Rosso = NAS non raggiungibile oppure un
// salvataggio non è arrivato: le modifiche restano su questo PC e vengono inviate (con
// unione dei dati) appena la connessione torna. Grigio = nessun NAS (modalità locale).
const NasStatus = {
  state:'unknown',          // 'unknown' | 'ok' | 'down' | 'local'
  _failed:new Set(),        // tabelle il cui ultimo salvataggio sul NAS non è riuscito
  _el:null, _timer:null, _toastAt:0,

  init(){
    this._build();
    if(!Store._nasBase()){ this.state='local'; this.render(); return; }
    this.render();
    this.ping();
    this._timer=setInterval(()=>this.ping(),5000);
    window.addEventListener('online',()=>this.ping());
    window.addEventListener('offline',()=>this.set('down'));
    // Avvisa se si chiude la pagina con modifiche non ancora arrivate sul NAS
    window.addEventListener('beforeunload',e=>{ if(Store._dirty.size && this._failed.size){ e.preventDefault(); e.returnValue=''; } });
  },

  _build(){
    if(this._el) return;
    const topbar=document.getElementById('topbar'); if(!topbar) return;
    if(!document.getElementById('nas-status-style')){
      const st=document.createElement('style'); st.id='nas-status-style';
      st.textContent='@keyframes nasPulse{0%,100%{opacity:1}50%{opacity:.35}}'+
        '#nas-status{display:inline-flex;align-items:center;gap:7px;padding:3px 11px;border-radius:999px;font-size:12px;font-weight:600;cursor:pointer;border:1px solid;white-space:nowrap;user-select:none;flex-shrink:0}'+
        '#nas-status .nas-dot{width:11px;height:11px;border-radius:50%;display:inline-block}'+
        '#nas-status.nas-down .nas-dot{animation:nasPulse 1s infinite}';
      document.head.appendChild(st);
    }
    const el=document.createElement('span'); el.id='nas-status';
    el.innerHTML='<span class="nas-dot"></span><span class="nas-text"></span>';
    el.onclick=()=>{ this.ping(); if(typeof App!=='undefined' && App._poll) App._poll(); };
    const anchor=document.getElementById('app-version-badge')||document.getElementById('topbar-title');
    if(anchor) anchor.insertAdjacentElement('afterend',el); else topbar.appendChild(el);
    this._el=el;
  },

  render(){
    const el=this._el; if(!el) return;
    const dirty=Store._dirty.size;
    let dot,bg,fg,bd,text,title,cls='';
    if(this.state==='local'){
      dot='#9ca3af'; bg='#f3f4f6'; fg='#4b5563'; bd='#d1d5db';
      text='Modalità locale'; title='Nessun NAS configurato: i dati sono salvati solo in questo browser.';
    } else if(this.state==='unknown'){
      dot='#9ca3af'; bg='#f3f4f6'; fg='#4b5563'; bd='#d1d5db';
      text='Verifica NAS…'; title='Controllo della connessione al NAS in corso.';
    } else if(this.state==='down' || this._failed.size){
      dot='#dc2626'; bg='#fee2e2'; fg='#991b1b'; bd='#fca5a5'; cls='nas-down';
      if(this.state==='down'){
        text=this._failed.size ? 'NAS non raggiungibile · modifiche non sincronizzate' : 'NAS non raggiungibile';
        title='Il NAS non risponde. Quello che inserisci viene salvato solo su questo PC e sarà inviato al NAS appena la connessione torna. Non chiudere la pagina. Clicca per ricontrollare.';
      } else {
        text='Salvataggio sul NAS non riuscito';
        title='Il NAS risponde ma un salvataggio non è andato a buon fine. Le modifiche sono su questo PC e si riprova in automatico. Clicca per ricontrollare.';
      }
    } else {
      dot='#16a34a'; bg='#dcfce7'; fg='#166534'; bd='#86efac';
      text='NAS connesso'; title='Connesso al NAS: i dati vengono salvati anche sul NAS. Clicca per ricontrollare.';
    }
    el.className=cls; el.title=title;
    el.style.background=bg; el.style.color=fg; el.style.borderColor=bd;
    el.querySelector('.nas-dot').style.background=dot;
    el.querySelector('.nas-text').textContent=text;
  },

  set(s){
    const prev=this.state; this.state=s; this.render();
    if(s==='ok' && prev==='down'){
      toast('✅ NAS di nuovo raggiungibile: sincronizzo le modifiche');
      if(typeof App!=='undefined' && App._poll) App._poll();
    }
    if(s==='down' && prev!=='down') this._warn('⚠️ NAS non raggiungibile: quello che inserisci resta su questo PC e viene inviato appena la connessione torna.');
  },

  _warn(msg){ if(Date.now()-this._toastAt>60000){ this._toastAt=Date.now(); toast(msg,'error'); } },

  async ping(){
    const base=Store._nasBase(); if(!base) return;
    const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),4000);
    try{
      const r=await fetch(base+'/health',{cache:'no-store',signal:ctl.signal});
      clearTimeout(to); this.set(r.ok?'ok':'down');
    }catch(e){ clearTimeout(to); this.set('down'); }
  },

  saveOk(t){ this._failed.delete(t); if(!this._failed.size && this.state==='down') this.state='ok'; this.render(); },
  saveFailed(t){ this._failed.add(t); this.state='down'; this.render(); this._warn('⚠️ Salvataggio sul NAS non riuscito: le modifiche sono su questo PC e verranno inviate appena la connessione torna.'); },
};

const Store = {
  data:{},
  _nasBase(){ return typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : ''; },

  // Carica i dati: se il NAS è configurato e raggiungibile, usa quelli (fonte di verità condivisa);
  // altrimenti fallback su localStorage (modalità locale/offline/GitHub Pages)
  async load(){
    const base = this._nasBase();
    for(const t of ['dipendenti','contratti','formazione','sorveglianza','aziende']){
      let loadedFromNas = false, unreachable = false;
      if(base){
        try{
          const r = await fetch(`${base}/api/${t}`);
          if(!r.ok) unreachable = true;
          if(r.ok){
            const remote = await r.json();
            // Solo se il NAS ha REALMENTE dati validi con colonne popolate.
            // Se columns è vuoto (tabella non ancora inizializzata sul server),
            // NON sovrascrivere: meglio usare i dati locali/embedded e poi sincronizzarli.
            if(remote && Array.isArray(remote.rows) && Array.isArray(remote.columns) && remote.columns.length>0){
              // Aggiunge colonne nuove presenti in data_embedded ma non ancora nel NAS
              // (es. campi aggiunti dopo l'ultimo import)
              const embeddedCols = EMBEDDED_DATA[t]?.columns || [];
              const remoteCols = new Set(remote.columns);
              const newCols = embeddedCols.filter(c=>!remoteCols.has(c));
              if(newCols.length){
                remote.columns = [...remote.columns, ...newCols];
                // Aggiunge il campo vuoto a ogni riga esistente
                remote.rows.forEach(row=>{ newCols.forEach(c=>{ if(!(c in row)) row[c]=''; }); });
                console.log(`Store.load: aggiunte ${newCols.length} colonne nuove a ${t}:`, newCols);
              }
              this.data[t] = remote;
              localStorage.setItem('gest_data_'+t, JSON.stringify(remote)); // cache locale di backup
              loadedFromNas = true;
              this._takeSnap(t);   // stato noto al NAS: serve a capire cosa si modifica offline
            }
          }
        }catch(e){ unreachable = true; console.warn('Store.load: NAS non raggiungibile per', t, e.message); }
      }
      if(!loadedFromNas){
        const local = localStorage.getItem('gest_data_'+t);
        if(local){
          try{
            const parsedLocal = JSON.parse(local);
            // Stesso controllo: se anche il locale ha columns vuoto, usa l'embedded
            if(parsedLocal && Array.isArray(parsedLocal.columns) && parsedLocal.columns.length>0){
              this.data[t] = parsedLocal;
            } else {
              this.data[t] = JSON.parse(JSON.stringify(EMBEDDED_DATA[t]));
            }
          }catch{ this.data[t]=JSON.parse(JSON.stringify(EMBEDDED_DATA[t])); }
        }
        else{ this.data[t]=JSON.parse(JSON.stringify(EMBEDDED_DATA[t])); }
        // Se il NAS ha risposto ma non aveva ancora dati validi per questa tabella, inizializzalo ora.
        // Se invece il NAS NON è raggiungibile non si invia nulla: i dati locali potrebbero essere vecchi.
        if(base && !unreachable) this.save(t);
        else if(base){ this._takeSnap(t); NasStatus.set('down'); }
      }
    }
    // Riallineamento retroattivo: propaga Data fine rapporto e Data Assunzione
    // da Contratti → Dipendenti per tutti i record dove Dipendenti li ha vuoti.
    // Questo risolve i casi in cui il dato esiste in Contratti ma non è mai stato
    // sincronizzato in Dipendenti (es. record creati prima dell'aggiunta di questa logica).
    this._ensureRecordIds();
    this._retroSyncDateFromContratti();
  },

  // I record importati da data_embedded.js non hanno _id. Gli allegati sono collegati al record
  // tramite _id: senza, ad ogni apertura del form veniva generato un id temporaneo diverso e i PDF
  // caricati restavano sul NAS ma non venivano più trovati. L'id è deterministico così due PC
  // che lo assegnano contemporaneamente ottengono lo stesso valore.
  _ensureRecordIds(){
    const hash = s => { let h=2166136261; for(let i=0;i<s.length;i++){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); } return (h>>>0).toString(36); };
    ['dipendenti','contratti','formazione','sorveglianza','aziende'].forEach(t=>{
      const rows=this.data[t]?.rows; if(!rows) return;
      let changed=false;
      rows.forEach((r,i)=>{
        if(r && !r._id){
          const socio=r['N° Socio']||r['Id Dipendente (N° Socio)']||'';
          r._id='m'+hash(t+'|'+i+'|'+socio+'|'+(r['Cognome']||'')+'|'+(r['Nome']||''))+i.toString(36);
          changed=true;
        }
      });
      if(changed){ console.log('Store: assegnati _id mancanti in', t); this.save(t); }
    });
  },

  // Copia Data fine rapporto e Data Assunzione da Contratti verso Dipendenti
  // per ogni dipendente che ha quei campi vuoti in Dipendenti.
  // Viene eseguita al caricamento e non sovrascrive valori già presenti.
  _retroSyncDateFromContratti(){
    const dipRows = this.data['dipendenti']?.rows;
    const conRows = this.data['contratti']?.rows;
    if(!dipRows || !conRows) return;
    const normalize = s => String(s||'').trim().replace(',','.').toUpperCase();

    // Costruisce una mappa N°Socio → record contratto più recente (per Data Assunzione)
    // e raccoglie la Data fine rapporto più recente tra tutti i contratti dello stesso socio
    const conBySocio = {};
    conRows.forEach(r => {
      const socio = normalize(r['Id Dipendente (N° Socio)'] || '');
      if(!socio) return;
      if(!conBySocio[socio]) conBySocio[socio] = [];
      conBySocio[socio].push(r);
    });

    let changed = false;
    dipRows.forEach(d => {
      const socio = normalize(d['N° Socio'] || '');
      if(!socio) return;
      const contracts = conBySocio[socio];
      if(!contracts || !contracts.length) return;

      // Data Assunzione: prende la più vecchia tra i contratti (prima assunzione)
      if(!d['Data assunzione'] || !d['Data assunzione'].trim()){
        const dates = contracts.map(c => c['Data Assunzione'] || '').filter(v => v.trim());
        if(dates.length){
          // ordina ISO-compatibile DD-MM-YYYY → YYYY-MM-DD per sort
          const toISO = s => { const p=s.split(/[-\/]/); return p[0].length===4?s:`${p[2]}-${p[1]}-${p[0]}`; };
          dates.sort((a,b) => toISO(a) > toISO(b) ? 1 : -1);
          d['Data assunzione'] = dates[0]; // la più vecchia
          changed = true;
        }
      }

      // Data fine rapporto: prende la più recente tra i contratti
      if(!d['Data fine rapporto'] || !d['Data fine rapporto'].trim()){
        const dates = contracts.map(c => c['Data fine rapporto'] || '').filter(v => v.trim());
        if(dates.length){
          const toISO = s => { const p=s.split(/[-\/]/); return p[0].length===4?s:`${p[2]}-${p[1]}-${p[0]}`; };
          dates.sort((a,b) => toISO(a) > toISO(b) ? -1 : 1);
          d['Data fine rapporto'] = dates[0]; // la più recente
          changed = true;
        }
      }
    });

    if(changed) this.save('dipendenti');
  },

  // Salva: sempre in localStorage (cache/fallback) e, se il NAS è configurato, anche lì (sorgente condivisa)
  // ── Salvataggio verificato sul NAS ───────────────────────────────────────────
  // _dirty:      tabelle con un invio al NAS in corso o fallito
  // _needsMerge: tabelle il cui ultimo invio è FALLITO: prima di reinviarle si uniscono ai dati
  //              presenti sul NAS, così non si cancellano le modifiche fatte da altri PC nel frattempo
  // _snap:       copia (id riga → JSON) dell'ultimo stato noto al NAS, per capire cosa è cambiato qui
  _dirty:new Set(), _needsMerge:new Set(), _ver:{}, _snap:{},

  _snapOf(t){ const m=new Map(); (this.data[t]?.rows||[]).forEach(r=>{ if(r && r._id) m.set(r._id, JSON.stringify(r)); }); return m; },
  _takeSnap(t){ this._snap[t]=this._snapOf(t); },

  save(t){
    localStorage.setItem('gest_data_'+t, JSON.stringify(this.data[t]));
    if(this._nasBase()) this._push(t);
  },

  async _push(t){
    if(this._needsMerge.has(t)) return this._reconcile(t);   // prima unisce, poi invia
    return this._post(t);
  },

  async _post(t){
    const base=this._nasBase(); if(!base) return false;
    const ver=(this._ver[t]=(this._ver[t]||0)+1);
    const snap=this._snapOf(t);
    const body=JSON.stringify(this.data[t]);
    this._dirty.add(t);
    try{
      const r=await fetch(`${base}/api/${t}`,{method:'POST',headers:{'Content-Type':'application/json'},body});
      if(!r.ok) throw new Error('HTTP '+r.status);
      if(this._ver[t]===ver){ this._dirty.delete(t); this._snap[t]=snap; }
      NasStatus.saveOk(t);
      return true;
    }catch(e){
      console.warn('Store.save: sync NAS fallita per', t, e.message);
      this._needsMerge.add(t);
      NasStatus.saveFailed(t);
      return false;
    }
  },

  // Unisce i dati locali (con modifiche non inviate) a quelli attuali del NAS e li reinvia.
  // Regole: riga cambiata qui → vince la versione locale; riga non toccata qui → vince il NAS;
  // riga nuova qui → viene aggiunta; riga nuova di un altro PC → resta; riga cancellata qui → resta
  // cancellata; riga cancellata altrove e non toccata qui → viene tolta.
  async _reconcile(t){
    const base=this._nasBase(); if(!base) return false;
    let remote;
    try{
      const r=await fetch(`${base}/api/${t}`,{cache:'no-store'});
      if(!r.ok) return false;
      remote=await r.json();
    }catch(e){ return false; }
    const local=this.data[t]; if(!local) return false;
    const snap=this._snap[t];
    const remoteRows=Array.isArray(remote?.rows)?remote.rows:[];
    const remoteById=new Map(); remoteRows.forEach(x=>{ if(x && x._id) remoteById.set(x._id,x); });
    const localById=new Map(); (local.rows||[]).forEach(x=>{ if(x && x._id) localById.set(x._id,x); });
    const changedHere=lr=>!snap || snap.get(lr._id)!==JSON.stringify(lr);
    const merged=[];
    remoteRows.forEach(rr=>{
      if(!rr || !rr._id){ merged.push(rr); return; }
      const lr=localById.get(rr._id);
      if(lr) merged.push(changedHere(lr)?lr:rr);
      else if(snap && snap.has(rr._id)) { /* cancellata qui: resta cancellata */ }
      else merged.push(rr);
    });
    (local.rows||[]).forEach(lr=>{
      if(!lr || !lr._id || remoteById.has(lr._id)) return;
      if(snap && snap.has(lr._id) && !changedHere(lr)) return;   // cancellata da un altro PC
      merged.push(lr);
    });
    const cols=[...(Array.isArray(remote?.columns)?remote.columns:[])];
    (local.columns||[]).forEach(c=>{ if(!cols.includes(c)) cols.push(c); });
    this.data[t]={columns:cols.length?cols:local.columns, rows:merged};
    localStorage.setItem('gest_data_'+t, JSON.stringify(this.data[t]));
    this._needsMerge.delete(t);
    return this._post(t);
  },
  getRows(t){ return this.data[t]?.rows||[]; },
  getCols(t){ return this.data[t]?.columns||[]; },
  addRow(t,row){
    row._id=Date.now().toString(36)+Math.random().toString(36).slice(2);
    this.data[t].rows.push(row);
    this.save(t);
    if(['dipendenti','contratti','formazione','sorveglianza'].includes(t)) this._syncAllTablesForSocio(row);
    if(['contratti','formazione','sorveglianza'].includes(t)) this._ensureDipendenteExists(row);
  },
  updateRow(t,idx,row){
    const id=this.data[t].rows[idx]?._id || ('m'+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
    this.data[t].rows[idx]={...row,_id:id};
    this.save(t);
    if(['dipendenti','contratti','formazione','sorveglianza'].includes(t)) this._syncAllTablesForSocio(this.data[t].rows[idx]);
    if(['contratti','formazione','sorveglianza'].includes(t)) this._ensureDipendenteExists(this.data[t].rows[idx]);
  },
  deleteRow(t,idx){ this.data[t].rows.splice(idx,1); this.save(t); },

  // Sincronizzazione UNIVERSALE tra tutte le tabelle collegate (Dipendenti, Contratti,
  // Formazione, Sorveglianza), tramite N° Socio. A differenza della vecchia logica
  // (che partiva solo da Dipendenti), questa funzione viene chiamata da QUALSIASI tabella
  // venga salvata/importata — così se modifichi "Stato Dipendente" direttamente in Contratti,
  // anche Formazione e Sorveglianza (e Dipendenti) si aggiornano, e viceversa.
  // Per ogni campo condiviso, usa il valore più recente trovato (quello della riga appena
  // salvata ha sempre priorità, dato che è la modifica più fresca).
  _syncAllTablesForSocio(sourceRow){
    const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
    // N° Socio può chiamarsi "N° Socio" (Dipendenti) o "Id Dipendente (N° Socio)" (altre tabelle)
    const nSocioRaw = String(sourceRow['N° Socio'] || sourceRow['Id Dipendente (N° Socio)'] || '').trim();
    if(!nSocioRaw) return;
    const nSocioNorm = normalize(nSocioRaw);

    // Campi condivisi da sincronizzare ovunque esistano (in forma lowercase per il match)
    const SYNC_FIELDS = ['cognome','nome','azienda','stato dipendente','mansione',
      'data di nascita','luogo di nascita','codice fiscale','data assunzione',
      'data fine rapporto','causa fine rapporto','telefono cellulare'];

    // Gruppi di campi EQUIVALENTI che rappresentano lo stesso dato ma con nomi diversi
    // in tabelle diverse (es. "Telefono Cellulare" in Dipendenti = "Recapito telefonico"
    // in Sorveglianza). Ogni gruppo è un array di nomi lowercase considerati intercambiabili:
    // se uno qualsiasi viene compilato/modificato, il valore si propaga a tutti gli altri.
    const FIELD_ALIAS_GROUPS = [
      ['telefono cellulare', 'recapito telefonico'],
    ];

    // Mappa: campo lowercase → valore preso dalla riga appena salvata (sourceRow),
    // usando la chiave reale presente lì (case-insensitive)
    const sourceKeyByLower = {};
    Object.keys(sourceRow).forEach(k=>{ sourceKeyByLower[k.toLowerCase().trim()] = k; });
    const valuesToSync = {};
    SYNC_FIELDS.forEach(fieldLower=>{
      const realKey = sourceKeyByLower[fieldLower];
      if(realKey && sourceRow[realKey] !== '' && sourceRow[realKey] !== undefined){
        valuesToSync[fieldLower] = sourceRow[realKey];
      }
    });
    // Per ogni gruppo di alias, se la riga sorgente ha compilato UNO dei nomi del gruppo,
    // quel valore va sincronizzato verso TUTTI i nomi del gruppo (non solo verso lo stesso nome)
    const aliasValuesToSync = []; // array di {names:[...], value}
    FIELD_ALIAS_GROUPS.forEach(group=>{
      for(const fieldLower of group){
        const realKey = sourceKeyByLower[fieldLower];
        if(realKey && sourceRow[realKey] !== '' && sourceRow[realKey] !== undefined){
          aliasValuesToSync.push({ names: group, value: sourceRow[realKey] });
          break; // basta il primo trovato nella riga sorgente
        }
      }
    });
    if(!Object.keys(valuesToSync).length && !aliasValuesToSync.length) return;

    ['dipendenti','contratti','formazione','sorveglianza'].forEach(targetTable=>{
      const rows = this.data[targetTable]?.rows;
      if(!rows) return;
      let changed = false;
      rows.forEach(r=>{
        if(r === sourceRow) return; // non risincronizzare la riga che ha appena scatenato l'update
        const rNSocio = normalize(r['N° Socio'] || r['Id Dipendente (N° Socio)'] || '');
        if(rNSocio !== nSocioNorm) return;

        const keyByLower = {};
        Object.keys(r).forEach(k=>{ keyByLower[k.toLowerCase().trim()] = k; });

        Object.entries(valuesToSync).forEach(([fieldLower, val])=>{
          const realKey = keyByLower[fieldLower];
          if(!realKey) return; // questa tabella non ha questo campo: salta
          if(r[realKey] !== val){ r[realKey] = val; changed = true; }
        });

        // Applica i gruppi di alias: scrive il valore su QUALSIASI nome del gruppo
        // presente in questa riga (es. sia "Telefono Cellulare" che "Recapito telefonico"
        // se per qualche motivo entrambi esistessero nella stessa tabella)
        aliasValuesToSync.forEach(({names, value})=>{
          names.forEach(fieldLower=>{
            const realKey = keyByLower[fieldLower];
            if(!realKey) return;
            if(r[realKey] !== value){ r[realKey] = value; changed = true; }
          });
        });
      });
      if(changed) this.save(targetTable);
    });
  },

  // Direzione INVERSA: quando si importa/salva un record in Contratti, Formazione o
  // Sorveglianza, verifica se esiste già un Dipendente con lo stesso N° Socio. Se manca,
  // lo crea automaticamente (con i dati anagrafici disponibili: Cognome, Nome, Azienda,
  // N° Socio) così la tabella Dipendenti resta sempre completa indipendentemente
  // dall'ordine in cui si importano i file.
  _ensureDipendenteExists(sourceRow){
    const nSocioRaw = String(sourceRow['Id Dipendente (N° Socio)']||'').trim();
    if(!nSocioRaw) return;
    const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
    const nSocioNorm = normalize(nSocioRaw);

    const dipRows = this.data['dipendenti']?.rows;
    if(!dipRows) return;
    const exists = dipRows.some(d => normalize(d['N° Socio']) === nSocioNorm);
    if(exists) return;

    if(!this.data['dipendenti'].columns || !this.data['dipendenti'].columns.length){
      this.data['dipendenti'].columns = JSON.parse(JSON.stringify(EMBEDDED_DATA['dipendenti'].columns));
    }
    // Copia tutti i campi condivisi disponibili nella riga sorgente (non solo Cognome/Nome/
    // Azienda), così se importi prima Sorveglianza o Formazione (che magari hanno già Codice
    // Fiscale, Data di Nascita ecc.), questi dati non vengono persi creando il Dipendente —
    // verranno comunque sincronizzati correttamente verso le altre tabelle dopo la creazione.
    const sourceKeyByLower = {};
    Object.keys(sourceRow).forEach(k=>{ sourceKeyByLower[k.toLowerCase().trim()] = k; });
    const SHARED_FIELDS_MAP = {
      'cognome':'Cognome', 'nome':'Nome', 'azienda':'Azienda',
      'stato dipendente':'Stato Dipendente', 'mansione':'Mansione',
      'data di nascita':'Data di Nascita', 'luogo di nascita':'Luogo di Nascita',
      'codice fiscale':'Codice Fiscale', 'data assunzione':'Data assunzione',
      'telefono cellulare':'Telefono Cellulare', 'recapito telefonico':'Telefono Cellulare',
    };
    const newDip = { 'N° Socio': nSocioRaw };
    Object.entries(SHARED_FIELDS_MAP).forEach(([srcKeyLower, dipField])=>{
      const realKey = sourceKeyByLower[srcKeyLower];
      if(realKey && sourceRow[realKey] && newDip[dipField]===undefined){
        newDip[dipField] = sourceRow[realKey];
      }
    });
    this.addRow('dipendenti', newDip);
    console.log('_ensureDipendenteExists: creato nuovo dipendente per N° Socio', nSocioRaw);
  },
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function esc(s){ return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function toast(msg,type='success'){
  const el=document.createElement('div');
  el.className='toast-msg '+type;
  el.innerHTML='<span>'+(type==='success'?'✓':'✕')+'</span> '+esc(msg);
  document.getElementById('toast').appendChild(el);
  setTimeout(()=>el.remove(),3200);
}

// ─── OPZIONI MENU (esatte dalle pagine HTML) ──────────────────────────────────
const OPT = {
  aziende: ['ALIANTE Soc. Coop.','FIPAM  Scarl','SERIAM Scarl','CAPITOLINA LOGISTICA Scarl','CONSORZIO CAPITOLINA Srl',"SNA Servizi & Management Srl","SOCIETA' CESTINO"],
  sesso: ['Femmina','Maschio'],
  domicilio: ['Sì','No'],
  tipoDoc: ['Carta Identità','Carta Identità Europea','Patente','Passaporto','PSP'],
  statoSocio: ['ATTIVO','NON ATTIVO'],
  statoDip: ['ATTIVO','CESSATO','NON ATTIVO'],
  mansioni: ['Addetto controllo accessi','Addetto manutenzione aree verdi','Addetto pulizie','Addetto pulizie esterne','Addetto Ristorazione','Autista pat. B','Cameriera ai piani','Cameriera ai piani / Addetto ristorazione','Custode','Facchino','Facchino / Muletto',"Facchino d'albergo","Facchino d'albergo / Addetto ristorazione",'Fattorino','Governante','Impiegato amministrativo','Magazziniere','Magazziniere / Muletto','Manutentore'],
  tipoPermesso: ['Asilo','Attesa occupazione','Carta di soggiorno','Lavoro autonomo','Lavoro subordinato','Motivi Familiari','Motivi di studio','Protezione Internazionale','Protezione Speciale','Protezione Sussidiaria','Protezione Temporanea','Soggiornante Lungo Periodo'],
  tipologiaCorso: ['Corso Base','Haccp','Preposto','Carrelli Elevatori / Muletti','Lavori in quota','Piattaforme aeree','Primo Soccorso','Antincendio','RLS','Corso datore di lavoro','Corso motosega'],
  statoCoro: ['Completato','Da completare'],
  statoAttestato: ['Ricevuto','Non ricevuto'],
  idoneo: ['Idoneo','Idoneo con prescrizioni','In attesa visita','In attesa idoneità'],
  analisi: ['Sì','No'],
  labAnalisi: ['CERBA HEALTH CARE - Albano','CERBA HEALTH CARE - Appia (Roma)','CERBA HEALTH CARE - Balduina (Roma)','CERBA HEALTH CARE - Bologna (Roma)','CERBA HEALTH CARE - Casetta Mattei (Roma)','CERBA HEALTH CARE - Cesano','CERBA HEALTH CARE - Cipro (Roma)','CERBA HEALTH CARE - Fiano Romano','CERBA HEALTH CARE - Formello','CERBA HEALTH CARE - Graf (Roma)','CERBA HEALTH CARE - Guidonia','CERBA HEALTH CARE - Ladispoli','CERBA HEALTH CARE - Mentana','CERBA HEALTH CARE - Monterotondo','CERBA HEALTH CARE - Spinaceto (Roma)','CERBA HEALTH CARE - Tiburtina (Roma)','Privato'],
  tipoContratto: ['Tempo determinato','Tempo indeterminato','Lavoro intermittente'],
  orario: ['Full Time','Part time'],
  oreSettimanali: ['15','18','20','21','24','25','30','34','36','38','40'],
  livello: ['1','2','3','4','5','6','6.1','7','B1','B2','C1','C2','D1','D2','D2.1'],
  causaFine: ['Dimissioni','Dimissioni concludenti','Dimissioni in prova','Licenziamento','Non superamento prova','Scadenza contratto'],
  incentivi: ['SI','NO'],
  assistenza: ['Sì','No'],
};

// ─── DEFINIZIONE CAMPI ────────────────────────────────────────────────────────
// type: 'text'|'date'|'select'|'radio'|'textarea'
const FIELDS = {
  // DIPENDENTI
  'Azienda':                        {type:'select', opts:'aziende'},
  'Sesso':                          {type:'select', opts:'sesso'},
  'Domicilio diverso Residenza':    {type:'select', opts:'domicilio'},
  'Tipo Documento':                 {type:'select', opts:'tipoDoc'},
  'Stato Socio':                    {type:'select', opts:'statoSocio'},
  'Stato Dipendente':               {type:'select', opts:'statoDip'},
  'Stato dipendente':               {type:'select', opts:'statoDip'},
  'Mansione':                       {type:'select', opts:'mansioni'},
  'Tipo permesso':                  {type:'select', opts:'tipoPermesso'},
  'Data di Nascita':                {type:'date'},
  'Data Rilascio Documento':        {type:'date'},
  'Scadenza Documento':             {type:'date'},
  'Data Delibera Ammissione':       {type:'date'},
  'Data Delibera Recesso / Esclusione': {type:'date'},
  'Data rilascio Permesso Soggiorno':   {type:'date'},
  'Data scadenza Permesso Soggiorno':   {type:'date'},
  'Data assunzione':                {type:'date'},
  // FORMAZIONE
  'Tipologia Corso':                {type:'select', opts:'tipologiaCorso'},
  'Tipo formazione':                {type:'select', opts:'tipologiaCorso'},
  'Stato Corso':                    {type:'radio',  opts:'statoCoro'},
  'Stato Attestato':                {type:'radio',  opts:'statoAttestato'},
  'Data Corso':                     {type:'date'},
  'Scadenza Corso':                 {type:'date'},
  'Data':                           {type:'date'},
  'Scadenza':                       {type:'date'},
  // SORVEGLIANZA
  'Stato idoneità':                 {type:'radio',  opts:'idoneo'},
  'Analisi':                        {type:'select', opts:'analisi'},
  'Laboratorio Analisi':            {type:'select', opts:'labAnalisi'},
  'Data visita medica':             {type:'date'},
  'Data visita':                    {type:'date'},
  'Scadenza Idoneità':              {type:'date'},
  'Data Analisi':                   {type:'date'},
  // CONTRATTI
  'Tipologia contrattuale':         {type:'select', opts:'tipoContratto'},
  'Tipologia orario contrattuale':  {type:'radio',  opts:'orario'},
  'Ore contrattuali settimanali':   {type:'select', opts:'oreSettimanali'},
  'Livello':                        {type:'select', opts:'livello'},
  'Causa fine rapporto':            {type:'select', opts:'causaFine'},
  'Requisiti Incentivi':            {type:'radio',  opts:'incentivi'},
  'Assistenza Sanitaria integrativa':{type:'radio', opts:'assistenza'},
  'Data inizio':                    {type:'date'},
  'Data fine':                      {type:'date'},
  'Data Assunzione':                {type:'date'},
  'Fine periodo 1° ingresso':       {type:'date'},
  'Fine periodo 1° ingresso ':      {type:'date'}, // variante con spazio finale presente nei dati reali
  'Fine 24 mesi':                   {type:'date'},
  'Data fine rapporto':             {type:'date'},
  'Data Proroga 1':                 {type:'date'},
  'Data Proroga 2':                 {type:'date'},
  'Data Proroga 3':                 {type:'date'},
  'Data Proroga 4':                 {type:'date'},
  'Data licenziamento':             {type:'date'},
  'Scadenza Contratto':             {type:'date'},
  // NOTE
  'Note':                           {type:'textarea'},
  'Note permesso':                  {type:'textarea'},
  'Note prescrizione':              {type:'textarea'},
  'Note Analisi':                   {type:'textarea'},
};


// ─── ALLEGATI ─────────────────────────────────────────────────────────────────
// Slot definitions per tabella: {label, slot, single}
// single=true → sovrascrive (attestato idoneità)
// single=false → multipli

const ALLEGATI_SLOTS = {
  dipendenti: [
    { label: '📎 Allegati Documenti Permesso', slot: 'permesso', single: false },
  ],
  contratti: [
    { label: '📋 UNILAV Assunzione',    slot: 'unilav_ass',   single: false },
    { label: '📋 UNILAV Proroghe',      slot: 'unilav_pro',   single: false },
    { label: '📋 UNILAV Trasformazioni',slot: 'unilav_tra',   single: false },
    { label: '📋 UNILAV Cessazioni',    slot: 'unilav_ces',   single: false },
    { label: '📋 UNILAV Annullati',     slot: 'unilav_ann',   single: false },
  ],
  formazione: [
    { label: '📎 Allegati Formazione',            slot: 'formazione',    single: false },
    { label: '📎 Allegato Aggiornamento Formazione', slot: 'agg_formazione', single: false },
  ],
  sorveglianza: [
    { label: '📄 Attestato Idoneità', slot: 'idoneita_single', single: true },
  ],
};

// Sezioni form in cui inserire i bottoni allegati
const ALLEGATI_AFTER = {
  dipendenti:   '🌍 Permesso di Soggiorno',
  contratti:    '⚙ Altro',
  formazione:   '🎓 Corso',
  sorveglianza: '🏥 Visita Medica',
};

// Mappa: colonna Excel (nome esatto come da export QuintaDB) → slot allegati corrispondente.
// Usata durante l'import per scaricare automaticamente i PDF dai vecchi link QuintaDB
// e associarli come allegati al record appena importato.
const PDF_LINK_COLUMNS = {
  dipendenti: {
    'Allegati documenti permesso': 'permesso',
  },
  contratti: {
    'UNILAV ASSUNZIONE':       'unilav_ass',
    'UNILAV PROROGHE':         'unilav_pro',
    'UNILAV TRASFORMAZIONI':   'unilav_tra',
    'UNILAV CESSAZIONE':       'unilav_ces',
  },
  formazione: {
    'Allegati formazione (Attestati)':       'formazione',
    'Allegati aggiornamento formazione':     'agg_formazione',
  },
  sorveglianza: {
    'Attestato Idoneità':  'idoneita_single',
    'Attestato Idoneità ': 'idoneita_single', // variante con spazio finale vista nei file reali
  },
};

// Il file "Scheda Anagrafica Dipendenti" esportato da QuintaDB contiene anche 3 blocchi
// di colonne ANNIDATE senza intestazione propria (Riepilogo Dati contrattuali, Riepilogo
// Formazione, Riepilogo Sorveglianza Sanitaria), ognuno con un riepilogo dell'ultimo record
// collegato di quella tabella. NOTA IMPORTANTE: QuintaDB lascia spesso, in queste colonne,
// il NOME del campo come testo placeholder invece del valore reale (es. la cella contiene
// letteralmente "Tipologia contrattuale" invece di "Tempo determinato"). Quando però il dato
// è stato effettivamente compilato, il valore reale sostituisce quel placeholder. Per questo,
// durante l'estrazione, ogni valore che coincide esattamente con l'etichetta della propria
// colonna viene scartato come "non compilato", e solo i valori realmente diversi vengono usati
// per creare/aggiornare i record in Contratti, Formazione e Sorveglianza.
const NESTED_BLOCKS = {
  contratti: {
    startColumn: 'Riepilogo Dati contrattuali',
    endColumn:   'Rilasciato da Questura',
    // offset relativo (0-based) → {campo: nome colonna reale in Contratti, label: etichetta placeholder attesa}
    fields: {
      0:  { field:'Id Dipendente (N° Socio)', label:'Numero Socio' },
      5:  { field:'Data Assunzione',          label:'Data Assunzione' },
      7:  { field:'Livello',                  label:'Livello' },
      8:  { field:'Tipologia contrattuale',   label:'Tipologia contrattuale' },
      9:  { field:'Tipologia orario contrattuale', label:'Tipologia orario contrattuale' },
      10: { field:'Ore contrattuali settimanali',  label:'Ore contrattuali settimanali' },
      11: { field:'Scadenza Contratto',       label:'Scadenza Contratto' },
      13: { field:'Requisiti Incentivi',      label:'Requisiti Incentivi' },
      14: { field:'Data Proroga 1',           label:'Data Proroga 1' },
      15: { field:'Data Proroga 2',           label:'Data Proroga 2' },
      16: { field:'Data Proroga 3',           label:'Data Proroga 3' },
      17: { field:'Data Proroga 4',           label:'Data Proroga 4' },
      19: { field:'Note',                     label:'Note' },
      22: { field:'Data fine rapporto',       label:'Data fine rapporto' },
      23: { field:'Causa fine rapporto',      label:'Causa fine rapporto' },
    },
    attachmentOffsets: { 12:'unilav_ass', 20:'unilav_pro', 21:'unilav_tra', 24:'unilav_ces' },
  },
  formazione: {
    startColumn: 'Riepilogo Formazione',
    endColumn:   'Riepilogo Sorveglianza Sanitaria',
    fields: {
      0: { field:'Id Dipendente (N° Socio)', label:'Id Dipendente (N° Socio)' },
      5: { field:'Tipologia Corso',          label:'Tipologia Corso' },
      6: { field:'Data Corso',               label:'Data Corso' },
      7: { field:'Scadenza Corso',           label:'Scadenza Corso' },
      10:{ field:'Note',                     label:'Note' },
    },
    attachmentOffsets: { 8:'formazione', 9:'agg_formazione' },
  },
  sorveglianza: {
    startColumn: 'Riepilogo Sorveglianza Sanitaria',
    endColumn:   null, // ultimo blocco: si estende fino alla fine della riga
    fields: {
      0: { field:'Id Dipendente (N° Socio)', label:'Id Dipendente (N° Socio)' },
      5: { field:'Data visita medica',       label:'Data visita medica' },
      6: { field:'Scadenza Idoneità',        label:'Scadenza Idoneità' },
      7: { field:'Stato idoneità',           label:'Stato idoneità' },
    },
    attachmentOffsets: {}, // l'Attestato Idoneità viene gestito separatamente (colonna dedicata)
  },
};

const Allegati = {
  // URL base API NAS - stessa della store
  base(){ return typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : ''; },

  // Estrae tutti gli URL PDF da un valore di cella (possono essere multipli, separati da virgola).
  // IMPORTANTE: alcuni export QuintaDB contengono spazi NON codificati nei nomi file
  // (es. "Attestato Agg. Formazione.pdf" invece di "Attestato%20Agg..."), quindi non si può
  // usare una regex che si interrompe sugli spazi: dividiamo invece sul pattern
  // ", http" (virgola seguita, dopo eventuali spazi, dall'inizio di un nuovo URL).
  _extractPdfUrls(cellValue){
    const s = String(cellValue||'').trim();
    if(!s) return [];
    return s.split(/,\s*(?=https?:\/\/)/i)
      .map(p=>p.trim())
      .filter(p=>/^https?:\/\//i.test(p) && /\.pdf/i.test(p));
  },

  // Ritorna l'insieme dei nomi originali (originalName) già presenti come allegati per
  // questo record/slot, usato per evitare di riscaricare lo stesso PDF più volte
  // (es. import eseguito più volte, o stesso dato recuperato da più fonti diverse).
  // Applica la STESSA sanitizzazione usata dal server (vedi server.js, route
  // /files/import-from-url) prima di confrontare i nomi: senza questo, il confronto tra il
  // nome "grezzo" dell'URL e il nome realmente salvato su disco (sanificato) non corrisponde
  // mai, e il controllo duplicati risulta sempre negativo.
  _sanitizeFilename(name){
    return String(name||'').replace(/[^a-zA-Z0-9._\- ]/g, '_');
  },

  async _getExistingAttachmentNames(recordId, slot){
    const names = new Set();
    try{
      const r = await fetch(`${this.base()}/files/${recordId}/${slot}`);
      if(r.ok){
        const files = await r.json();
        files.forEach(f => names.add(f.originalName));
      }
    }catch(e){ /* in caso di errore, procede comunque con il download */ }
    return names;
  },

  // Durante l'import Excel: per ogni colonna nota con link PDF (vedi PDF_LINK_COLUMNS),
  // scarica i file dal vecchio sistema (QuintaDB) e li allega al record appena creato sul NAS.
  // Ritorna {ok, fail} con i conteggi.
  async importFromRow(table, rawRow, recordId){
    const base = this.base();
    if(!base) return {ok:0, fail:0, skipped:true}; // richiede NAS configurato

    const colMap = PDF_LINK_COLUMNS[table];
    if(!colMap) return {ok:0, fail:0};

    let ok=0, fail=0, skippedDup=0;
    for(const [colName, slot] of Object.entries(colMap)){
      const cellValue = rawRow[colName];
      if(cellValue===undefined || cellValue===null || !String(cellValue).trim()) continue;
      const urls = this._extractPdfUrls(cellValue);
      if(!urls.length) continue;

      // Controlla quali allegati esistono già per questo record/slot, per evitare di
      // scaricare di nuovo lo stesso PDF se l'import viene eseguito più volte (es. import
      // di Dipendenti che recupera dati nascosti, seguito dall'import del file dedicato
      // della stessa tabella, oppure un Excel importato due volte per errore).
      let existingNames = await this._getExistingAttachmentNames(recordId, slot);

      for(const url of urls){
        const originalName = decodeURIComponent(url.split('/').pop()||'allegato.pdf');
        const sanitizedName = this._sanitizeFilename(originalName);
        if(existingNames.has(sanitizedName)){
          skippedDup++;
          continue; // già presente: non lo riscarica
        }
        try{
          const r = await fetch(`${base}/files/import-from-url/${recordId}/${slot}`, {
            method:'POST',
            headers:{'Content-Type':'application/json'},
            body: JSON.stringify({url, originalName})
          });
          if(r.ok){
            ok++;
            existingNames.add(sanitizedName); // evita doppio download nello stesso giro, se l'url si ripete
          } else {
            fail++;
            const errBody = await r.text().catch(()=>'');
            console.warn(`Allegati.importFromRow: FALLITO [${colName} / ${slot}] HTTP ${r.status} — ${originalName} — ${url}`, errBody);
          }
        }catch(e){
          fail++;
          console.warn(`Allegati.importFromRow: ERRORE RETE [${colName} / ${slot}] — ${url}`, e.message);
        }
      }
    }
    return {ok, fail, skippedDup};
  },

  // Apri modale allegati per un record
  async openModal(table, recordId, slotDef){
    const { label, slot, single } = slotDef;
    this._cur = { table, recordId, slotDef };

    // Usa un overlay DEDICATO e separato da quello del form (vedi index.html,
    // #allegati-modal-overlay), così il form di Aggiungi/Modifica sottostante resta
    // semplicemente nascosto ma vivo nel DOM — nessun dato inserito dall'utente viene perso,
    // perché non tocchiamo mai #modal-body/#modal-title/#modal-footer del form.
    document.getElementById('allegati-modal-title').textContent = label;

    const base = this.base();
    let files = [];
    if(base){
      try{
        const r = await fetch(`${base}/files/${recordId}/${slot}`);
        files = await r.json();
      }catch(e){ console.warn('NAS non raggiungibile'); }
    } else {
      // Modalità locale: leggi da localStorage
      const key = `allegati_${recordId}_${slot}`;
      files = JSON.parse(localStorage.getItem(key)||'[]');
    }

    const list = this._renderList(files, recordId, slot, base, single);

    document.getElementById('allegati-modal-body').innerHTML = `
      <div style="margin-bottom:16px">
        ${single ? '<p style="font-size:13px;color:var(--text3);margin-bottom:12px">⚠ Caricando un nuovo file, quello precedente viene sostituito.</p>' : ''}
        <label class="btn btn-primary" style="cursor:pointer;display:inline-flex;align-items:center;gap:8px">
          ➕ ${single ? 'Carica PDF (sostituisce)' : 'Aggiungi PDF'}
          <input type="file" accept=".pdf" style="display:none" id="file-input-${slot}" onchange="Allegati.upload('${table}','${recordId}','${slot}',${single},this)"/>
        </label>
        <button class="btn btn-ghost" style="margin-left:8px" onclick="Allegati.openOrphanPicker()" title="Cerca tra i PDF non collegati a nessun record e assegnane uno a questo">🔗 Assegna PDF orfano</button>
      </div>
      <div id="allegati-list-${slot}">${list}</div>`;

    document.getElementById('allegati-modal-footer').innerHTML =
      `<button class="btn btn-primary" onclick="Allegati.closeAndRestoreForm()">← Torna al modulo</button>`;
    document.getElementById('allegati-modal-overlay').classList.add('open');
  },

  // ── Assegna PDF orfano ──────────────────────────────────────────────────────
  // Mostra i PDF presenti sul NAS che non appartengono a nessun record e permette di
  // assegnarne uno al record e allo slot attualmente aperti, senza cercare il dipendente.
  // Raccoglie i PDF orfani: sul NAS (list-all) oppure, in modalità locale, nel localStorage del browser.
  async _collectOrphans(currentRecordId){
    const known=new Set([String(currentRecordId)]);
    ['dipendenti','contratti','formazione','sorveglianza'].forEach(t=>Store.getRows(t).forEach(r=>{ if(r._id) known.add(String(r._id)); }));
    const base=this.base();
    if(base){
      const r=await fetch(`${base}/files/list-all`,{cache:'no-store'});
      if(!r.ok) throw new Error('risposta '+r.status+' — aggiorna anche server.js sul NAS e riavvia il container');
      const files=await r.json();
      return files.filter(f=>f.recordId && f.size>0 && !known.has(f.recordId));
    }
    // Modalità locale: chiavi "allegati_<idRecord>_<slot>". Sia l'id che lo slot possono contenere "_",
    // quindi lo slot si riconosce dall'elenco degli slot noti (il più lungo per primo).
    const slots=[...new Set(Object.values(ALLEGATI_SLOTS).flat().map(s=>s.slot))].sort((a,b)=>b.length-a.length);
    const out=[];
    Object.keys(localStorage).filter(k=>k.startsWith('allegati_')).forEach(k=>{
      const rest=k.slice('allegati_'.length);
      const slot=slots.find(s=>rest.endsWith('_'+s)); if(!slot) return;
      const rid=rest.slice(0,rest.length-slot.length-1);
      if(!rid||known.has(rid)) return;
      let arr=[]; try{ arr=JSON.parse(localStorage.getItem(k)||'[]'); }catch(e){}
      arr.forEach(it=>{ if(it&&it.data) out.push({filename:it.filename,recordId:rid,slot,originalName:it.originalName||it.filename,size:it.size||0,date:it.date,localKey:k}); });
    });
    return out;
  },

  // Assegna un PDF orfano al record/slot correnti. Ritorna true se l'assegnazione è stata fatta.
  async _assignOrphan(f, cur){
    const { recordId, slotDef } = cur;
    const base=this.base();
    if(base){
      // slot a file singolo: il nuovo PDF sostituisce quello eventuale già presente
      let previous=[];
      if(slotDef.single){
        try{ const r0=await fetch(`${base}/files/${recordId}/${slotDef.slot}`); previous=await r0.json(); }catch(e){}
        if(previous.length && !confirm('In questa sezione c\'è già un PDF: verrà sostituito. Continuare?')) return false;
      }
      const r=await fetch(`${base}/files/move`,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({filename:f.filename,newId:recordId,newSlot:slotDef.slot})});
      if(!r.ok){ const d=await r.json().catch(()=>({})); throw new Error(d.error||('risposta '+r.status)); }
      for(const p of previous){ try{ await fetch(`${base}/files/download/${encodeURIComponent(p.filename)}`,{method:'DELETE'}); }catch(e){} }
      return true;
    }
    const dstKey=`allegati_${recordId}_${slotDef.slot}`;
    let dst=JSON.parse(localStorage.getItem(dstKey)||'[]');
    if(slotDef.single && dst.length && !confirm('In questa sezione c\'è già un PDF: verrà sostituito. Continuare?')) return false;
    const src=JSON.parse(localStorage.getItem(f.localKey)||'[]');
    const i=src.findIndex(x=>x.filename===f.filename);
    if(i<0) throw new Error('file non trovato');
    const [item]=src.splice(i,1);
    if(slotDef.single) dst=[];
    dst.unshift(item);
    localStorage.setItem(dstKey,JSON.stringify(dst));          // prima scrive la destinazione...
    if(src.length) localStorage.setItem(f.localKey,JSON.stringify(src)); else localStorage.removeItem(f.localKey); // ...poi svuota l'origine
    return true;
  },

  // ── Assegna PDF orfano ──────────────────────────────────────────────────────
  // Mostra i PDF che non appartengono a nessun record e permette di assegnarne uno al record e
  // allo slot attualmente aperti, senza cercare il dipendente.
  async openOrphanPicker(){
    const cur = this._cur; if(!cur) return;
    const { table, recordId, slotDef } = cur;
    const base = this.base();
    const el=(tag,css,text)=>{ const e=document.createElement(tag); if(css) e.style.cssText=css; if(text!==undefined) e.textContent=text; return e; };
    const body=document.getElementById('allegati-modal-body'), footer=document.getElementById('allegati-modal-footer');
    document.getElementById('allegati-modal-title').textContent='🔗 Assegna PDF orfano — '+slotDef.label;
    body.innerHTML=''; body.appendChild(el('p','color:var(--text3)','Ricerca dei PDF orfani…'));
    footer.innerHTML='';
    const back=el('button',null,'← Indietro'); back.className='btn btn-primary'; back.onclick=()=>Allegati.openModal(table,recordId,slotDef);
    footer.appendChild(back);

    let orphans;
    try{ orphans=await this._collectOrphans(recordId); }
    catch(e){ body.innerHTML=''; body.appendChild(el('p','color:var(--danger)','Errore: '+e.message)); return; }
    orphans.sort((a,b)=>new Date(b.date)-new Date(a.date));
    const slotLabelOf=s=>{ for(const t of Object.keys(ALLEGATI_SLOTS)){ const x=(ALLEGATI_SLOTS[t]||[]).find(y=>y.slot===s); if(x) return x.label; } return s; };

    body.innerHTML='';
    body.appendChild(el('p','font-size:13px;margin-bottom:8px',
      `${orphans.length} PDF orfani ${base?'sul NAS':'in questo browser'}. "Assegna qui" lo collega a questo record, nella sezione "${slotDef.label}".`));
    const tools=el('div','display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px');
    const search=el('input','flex:1;min-width:180px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px');
    search.placeholder='Filtra per nome file…';
    const chkLbl=el('label','font-size:12px;display:flex;align-items:center;gap:4px;cursor:pointer');
    const chk=document.createElement('input'); chk.type='checkbox';
    chkLbl.appendChild(chk); chkLbl.appendChild(document.createTextNode('Mostra anche altri tipi di allegato'));
    tools.appendChild(search); tools.appendChild(chkLbl); body.appendChild(tools);
    const listEl=el('div'); body.appendChild(listEl);

    const assign=async(f)=>{
      try{
        if(!(await Allegati._assignOrphan(f,cur))) return;
        toast('PDF assegnato ✓');
        Allegati.openModal(table,recordId,slotDef);
      }catch(e){ toast('Errore assegnazione: '+e.message,'error'); }
    };

    const draw=()=>{
      listEl.innerHTML='';
      const q=search.value.trim().toLowerCase();
      const rows=orphans.filter(f=>(chk.checked||f.slot===slotDef.slot) && (!q||String(f.originalName).toLowerCase().includes(q)));
      if(!rows.length){
        listEl.appendChild(el('p','color:var(--text3);font-size:13px',
          chk.checked||q ? 'Nessun PDF orfano corrisponde.' : 'Nessun PDF orfano di questo tipo. Prova a spuntare "Mostra anche altri tipi di allegato".'));
        return;
      }
      rows.slice(0,100).forEach(f=>{
        const isTemp=/^(new_|tmp_)/.test(f.recordId);
        const card=el('div','border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap');
        const info=el('div','flex:1;min-width:200px');
        const a=el('a','font-size:13px;cursor:pointer;text-decoration:underline',f.originalName); a.href='#';
        a.onclick=ev=>{ ev.preventDefault(); Allegati.preview(f.filename,f.originalName); };
        info.appendChild(a);
        const when=f.date?new Date(f.date).toLocaleString('it-IT'):'';
        info.appendChild(el('div','font-size:11px;color:var(--text3)',
          `${slotLabelOf(f.slot)} · ${Math.round((f.size||0)/1024)} KB · ${when} · ${isTemp?'record senza ID':'record non più esistente'}`));
        const btn=el('button',null,'Assegna qui'); btn.className='btn btn-primary'; btn.style.fontSize='12px'; btn.onclick=()=>assign(f);
        card.appendChild(info); card.appendChild(btn); listEl.appendChild(card);
      });
      if(rows.length>100) listEl.appendChild(el('p','font-size:12px;color:var(--text3)',`Mostrati i 100 più recenti su ${rows.length}: usa il filtro per restringere.`));
    };
    search.oninput=draw; chk.onchange=draw; draw();
  },

  // Chiude la vista allegati. Il form sottostante non è mai stato toccato, quindi
  // ricompare automaticamente con tutti i dati che l'utente aveva già inserito.
  closeAndRestoreForm(e){
    if(e && e.target !== document.getElementById('allegati-modal-overlay')) return;
    document.getElementById('allegati-modal-overlay').classList.remove('open');
  },

  _renderList(files, recordId, slot, base, single){
    if(!files.length) return '<p style="color:var(--text3);font-size:13px;padding:8px 0">Nessun allegato presente.</p>';
    return files.map(f => `
      <div class="allegato-item">
        <span class="allegato-icon">📄</span>
        <span class="allegato-name" title="${esc(f.originalName)}">${esc(f.originalName)}</span>
        <span class="allegato-size">${this._size(f.size)}</span>
        <div class="allegato-actions">
          <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px"
            onclick="Allegati.preview('${f.filename}','${esc(f.originalName)}')" title="Visualizza">👁 Anteprima</button>
          <button class="btn btn-ghost" style="font-size:12px;padding:5px 10px"
            onclick="Allegati.download('${f.filename}','${esc(f.originalName)}')">⬇ Scarica</button>
          <button class="btn btn-danger" style="font-size:12px;padding:5px 10px"
            onclick="Allegati.delete('${f.filename}','${recordId}','${slot}',${single},this)">✕</button>
        </div>
      </div>`).join('');
  },

  _size(bytes){
    if(!bytes) return '';
    if(bytes < 1024) return bytes+'B';
    if(bytes < 1024*1024) return Math.round(bytes/1024)+'KB';
    return (bytes/1024/1024).toFixed(1)+'MB';
  },

  async upload(table, recordId, slot, single, input){
    const file = input.files[0];
    if(!file){ console.warn('Allegati.upload: nessun file selezionato'); return; }

    // Controllo PDF più permissivo: alcuni browser/dispositivi non riportano
    // correttamente il MIME type, quindi controlliamo anche l'estensione
    const isPdfMime = file.type === 'application/pdf';
    const isPdfExt  = file.name.toLowerCase().endsWith('.pdf');
    if(!isPdfMime && !isPdfExt){
      toast('Solo file PDF (file selezionato: '+(file.type||'tipo sconosciuto')+')','error');
      console.warn('Allegati.upload: file non PDF', {name:file.name, type:file.type});
      return;
    }

    const base = this.base();
    console.log('Allegati.upload: inizio upload', {table, recordId, slot, base: base||'(locale)', fileName:file.name, fileSize:file.size});

    if(base){
      // Carica sul NAS
      const fd = new FormData();
      fd.append('file', file);
      try{
        const r = await fetch(`${base}/files/${recordId}/${slot}`, { method:'POST', body:fd });
        console.log('Allegati.upload: risposta server', r.status);
        if(!r.ok){
          const errText = await r.text().catch(()=>'');
          throw new Error('HTTP '+r.status+(errText?': '+errText:''));
        }
        toast('Allegato caricato ✓');
      }catch(e){
        console.error('Allegati.upload: ERRORE', e);
        toast('Errore upload: '+e.message,'error');
        return;
      }
    } else {
      // Modalità locale: salva come base64 in localStorage
      const reader = new FileReader();
      reader.onload = e => {
        const key = `allegati_${recordId}_${slot}`;
        let files = JSON.parse(localStorage.getItem(key)||'[]');
        if(single) files = [];
        files.unshift({ filename: Date.now()+'__'+file.name, originalName: file.name, size: file.size, data: e.target.result, date: new Date() });
        localStorage.setItem(key, JSON.stringify(files));
        toast('Allegato salvato localmente ✓');
        this.openModal(table, recordId, {label:document.getElementById('modal-title').textContent, slot, single});
      };
      reader.readAsDataURL(file);
      return;
    }
    // Ricarica lista
    this.openModal(table, recordId, {label:document.getElementById('modal-title').textContent, slot, single});
  },

  // Apre il PDF in una nuova tab per la visualizzazione diretta (senza scaricarlo).
  async preview(filename, origName){
    const base = this.base();
    if(base){
      const url = `${base}/files/preview/${encodeURIComponent(filename)}`;
      window.open(url, '_blank');
    } else {
      // Modalità locale: i PDF sono salvati come base64 in localStorage. I data URL
      // con tipo application/pdf vengono mostrati inline dal browser quando aperti
      // direttamente in una nuova tab (senza attributo download).
      const allKeys = Object.keys(localStorage).filter(k=>k.startsWith('allegati_'));
      for(const k of allKeys){
        const files = JSON.parse(localStorage.getItem(k)||'[]');
        const f = files.find(x=>x.filename===filename);
        if(f&&f.data){
          window.open(f.data, '_blank');
          return;
        }
      }
      toast('File non trovato','error');
    }
  },

  async download(filename, origName){
    const base = this.base();
    if(base){
      const url = `${base}/files/download/${encodeURIComponent(filename)}`;
      const a = document.createElement('a');
      a.href = url; a.download = origName; a.target = '_blank';
      a.click();
    } else {
      // Modalità locale: cerca in localStorage
      const allKeys = Object.keys(localStorage).filter(k=>k.startsWith('allegati_'));
      for(const k of allKeys){
        const files = JSON.parse(localStorage.getItem(k)||'[]');
        const f = files.find(x=>x.filename===filename);
        if(f&&f.data){
          const a = document.createElement('a');
          a.href = f.data; a.download = origName; a.click();
          return;
        }
      }
      toast('File non trovato','error');
    }
  },

  // Rinomina allegati da tempId a realId dopo il salvataggio
  async renameTempFiles(tempId, realId){
    const base = this.base();
    if(base){
      // Chiama API per rinominare i file sul NAS
      try{
        await fetch(`${base}/files/rename`, {
          method: 'POST',
          headers: {'Content-Type':'application/json'},
          body: JSON.stringify({ oldId: tempId, newId: realId })
        });
      }catch(e){ console.warn('Rename files failed:', e.message); }
    } else {
      // Modalità locale: rinomina le chiavi in localStorage
      const keys = Object.keys(localStorage).filter(k => k.startsWith('allegati_'+tempId+'_'));
      keys.forEach(k => {
        const newKey = k.replace('allegati_'+tempId+'_', 'allegati_'+realId+'_');
        localStorage.setItem(newKey, localStorage.getItem(k));
        localStorage.removeItem(k);
      });
    }
  },

  async delete(filename, recordId, slot, single, btn){
    if(!confirm('Eliminare questo allegato?')) return;
    const base = this.base();
    if(base){
      try{
        await fetch(`${base}/files/download/${encodeURIComponent(filename)}`, { method:'DELETE' });
        toast('Allegato eliminato','error');
      }catch(e){ toast('Errore eliminazione','error'); return; }
    } else {
      const key = `allegati_${recordId}_${slot}`;
      let files = JSON.parse(localStorage.getItem(key)||'[]');
      files = files.filter(f=>f.filename!==filename);
      localStorage.setItem(key, JSON.stringify(files));
      toast('Allegato eliminato','error');
    }
    this.openModal(btn.closest('.modal').querySelector('h3')?.textContent||'Allegati',
      recordId, {label:'', slot, single});
  },
};

// ─── SEZIONI FORM PER TABELLA ─────────────────────────────────────────────────
// Etichette personalizzate per campo — sovrascrivono il nome del campo nel form e nelle colonne
const FIELD_LABELS = {
  dipendenti:   { 'Note': 'Note Dipendenti' },
  contratti:    { 'Note': 'Note Contratti' },
  formazione:   { 'Note': 'Note Formazione' },
  sorveglianza: { 'Note': 'Note Sorveglianza' },
};

// Restituisce l'etichetta da mostrare per un campo in una tabella
function fieldLabel(table, field){
  return (FIELD_LABELS[table]?.[field]) || field;
}

// Campi obbligatori per tabella — se vuoti bloccano il salvataggio e vengono evidenziati in rosso
const REQUIRED_FIELDS = {
  dipendenti: [
    'Azienda','Cognome','Nome','Data di Nascita','Luogo di Nascita','Cittadinanza',
    'Codice Fiscale','Comune Residenza','Provincia Residenza','N° Socio','Data Delibera Ammissione',
  ],
  contratti: [
    'Stato Dipendente','Mansione','Livello','Tipologia contrattuale',
    'Ore contrattuali settimanali','Data Assunzione',
  ],
};

const SECTIONS = {
  dipendenti: [
    {t:'👤 Dati Anagrafici',       c:['Cognome','Nome','Data di Nascita','Luogo di Nascita','Sesso','Cittadinanza','Codice Fiscale']},
    {t:'🏠 Residenza',             c:['Indirizzo Residenza','Comune Residenza','CAP','Provincia Residenza']},
    {t:'📦 Domicilio',             c:['Domicilio diverso Residenza','Indirizzo Domicilio','Comune Domicilio','CAP domicilio','Provincia Domicilio']},
    {t:'📞 Contatti',              c:['Telefono Cellulare','Altro Recapito','Email']},
    {t:'🪪 Documento',             c:['Tipo Documento','N° Documento','Data Rilascio Documento','Scadenza Documento']},
    {t:'🏢 Dati Associativi',      c:['Azienda','N° Socio','Stato Socio','Data Delibera Ammissione','Data Delibera Recesso / Esclusione','Appalto / sede di lavoro']},
    {t:'🌍 Permesso di Soggiorno', c:['Tipo permesso','Rilasciato da Questura','Data rilascio Permesso Soggiorno','Data scadenza Permesso Soggiorno','Note permesso']},
    {t:'📝 Note',                  c:['Note']},
  ],
  contratti: [
    {t:'👤 Dipendente',   c:['Cognome e Nome','Azienda','Stato Dipendente','Mansione','Data assunzione']},
    {t:'📄 Contratto',    c:['Tipologia contrattuale','Tipologia orario contrattuale','Livello','Ore contrattuali settimanali','CCNL','Data inizio','Data fine','Scadenza Contratto','Causa fine rapporto','Data licenziamento']},
    {t:'📋 Proroghe',     c:['Data Proroga 1','Data Proroga 2','Data Proroga 3','Data Proroga 4']},
    {t:'⚙ Altro',         c:['Requisiti Incentivi','Assistenza Sanitaria integrativa','Appalto / sede di lavoro','Note']},
  ],
  formazione: [
    {t:'👤 Dipendente',   c:['Cognome e Nome','Azienda','Stato Dipendente','Mansione','Data assunzione','Appalto / sede di lavoro']},
    {t:'🎓 Corso',        c:['Tipologia Corso','Data Corso','Scadenza Corso','Stato Corso','Stato Attestato','Ore','Docente','Note']},
  ],
  sorveglianza: [
    {t:'👤 Dipendente',   c:['Cognome e Nome','Azienda','Stato dipendente','Mansione','Appalto / sede di lavoro','Data assunzione']},
    {t:'🏥 Visita Medica', c:['Data visita medica','Scadenza Idoneità','Stato idoneità','Note prescrizione','Medico']},
    {t:'🧪 Analisi',      c:['Analisi','Data Analisi','Laboratorio Analisi','Note Analisi']},
  ],
  aziende: [
    {t:'🏢 Anagrafica',   c:['ID Ditta','Denominazione Ditta','Indirizzo','Partita IVA','Codice Univoco','PEC','Email','Codice ATECO','PAT','Posizione INPS','Codice Ditta INAIL','Cod. Fiscale Legale Rappresentante']},
  ],
};

// colonne mostrate in tabella
const TABLE_META = {
  dipendenti:   {label:'Dipendenti',             cols:['N° Socio','Azienda','Cognome','Nome','Mansione','Stato Dipendente','Codice Fiscale'],   status:null},
  contratti:    {label:'Contratti di Lavoro',    cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia contrattuale','Data Proroga 1','Data Proroga 2','Data Proroga 3','Data Proroga 4','Scadenza Contratto','Stato Dipendente'], status:null},
  formazione:   {label:'Formazione',             cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia Corso','Data Corso','Scadenza Corso','Stato Corso','Stato Dipendente'], status:'Stato Corso'},
  sorveglianza: {label:'Sorveglianza Sanitaria', cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Data visita medica','Scadenza Idoneità','Stato idoneità','Stato dipendente'], status:'Stato idoneità'},
  aziende:      {label:'Anagrafica Aziende',     cols:['Denominazione Ditta','Partita IVA','PEC','Email','Codice ATECO'], status:null},
};

// ─── LAYOUT PERSONALIZZATO (solo admin) ────────────────────────────────────────
// Permette di riordinare i campi e spostarli tra sezioni, per ciascuna tabella.
// La configurazione personalizzata viene salvata in localStorage (e sincronizzata
// sul NAS se configurato) e sovrascrive a runtime la struttura di default SECTIONS.
const CustomLayout = {
  _cache: {},
  base(){ return typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : ''; },

  async load(t){
    if(this._cache[t]) return this._cache[t];
    const base = this.base();
    if(base){
      try{
        const r = await fetch(`${base}/api/layout_${t}`);
        if(r.ok){
          const data = await r.json();
          if(data && Array.isArray(data.sections) && data.sections.length){
            this._cache[t] = data.sections;
            localStorage.setItem('layout_'+t, JSON.stringify(data.sections));
            return data.sections;
          }
        }
      }catch(e){ console.warn('CustomLayout.load: NAS non raggiungibile, uso locale', e.message); }
    }
    const local = localStorage.getItem('layout_'+t);
    if(local){
      try{ this._cache[t] = JSON.parse(local); return this._cache[t]; }catch{}
    }
    return null; // nessuna personalizzazione: usa il default SECTIONS[t]
  },

  async save(t, sections){
    this._cache[t] = sections;
    localStorage.setItem('layout_'+t, JSON.stringify(sections));
    const base = this.base();
    if(base){
      try{
        await fetch(`${base}/api/layout_${t}`, {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify({sections})
        });
      }catch(e){ console.warn('CustomLayout.save: sync NAS fallita', e.message); }
    }
  },

  async reset(t){
    this._cache[t] = null;
    localStorage.removeItem('layout_'+t);
    const base = this.base();
    if(base){
      try{
        await fetch(`${base}/api/layout_${t}`, {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify({sections:[]})
        });
      }catch(e){ console.warn('CustomLayout.reset: sync NAS fallita', e.message); }
    }
  },

  // Ritorna la struttura sezioni da usare per la tabella t: quella personalizzata se
  // presente in cache, altrimenti il default SECTIONS[t]. Da chiamare DOPO load(t) almeno
  // una volta (es. al boot dell'app), altrimenti ritorna sempre il default alla prima vista.
  get(t){
    return this._cache[t] && this._cache[t].length ? this._cache[t] : (SECTIONS[t]||null);
  },
};

// ─── ETICHETTE PERSONALIZZATE PER LE RICERCHE RAPIDE (solo admin) ──────────────
// Permette di rinominare il titolo mostrato sulle card delle ricerche rapide,
// ─── COLONNE PERSONALIZZATE ELENCO (solo admin) ───────────────────────────────
// Permette di scegliere quali colonne mostrare nella vista a elenco e in che ordine,
// sia per le tabelle principali che per i risultati delle ricerche rapide.
// Chiave NAS: colsconfig_<tabella>.json
const CustomCols = {
  _cache: {}, // { [table]: [...colNames] }

  _key(t){ return 'gest_colscfg_'+t; },

  async load(t){
    // Prima prova NAS, poi localStorage
    const base = Store._nasBase();
    if(base){
      try{
        const r = await fetch(`${base}/api/colsconfig_${t}`, { cache:'no-store' });
        if(r.ok){
          const d = await r.json();
          if(Array.isArray(d?.cols) && d.cols.length){
            this._cache[t] = d.cols;
            localStorage.setItem(this._key(t), JSON.stringify(d.cols));
            return;
          }
        }
      }catch(e){}
    }
    const local = localStorage.getItem(this._key(t));
    if(local){ try{ const p=JSON.parse(local); if(Array.isArray(p) && p.length) this._cache[t]=p; }catch(e){} }
  },

  async save(t, cols){
    this._cache[t] = cols;
    localStorage.setItem(this._key(t), JSON.stringify(cols));
    console.log('CustomCols.save:', t, '→', cols.length, 'colonne');
    const base = Store._nasBase();
    if(base){
      try{
        const url = `${base}/api/colsconfig_${t}`;
        console.log('CustomCols.save: POST a', url);
        const r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({cols}) });
        console.log('CustomCols.save: risposta', r.status);
      }catch(e){ console.error('CustomCols.save error:', e); }
    }
  },

  get(t, defaultCols){
    const cached = this._cache[t];
    if(!cached || !cached.length) return defaultCols;
    return cached;
  },

  reset(t){
    delete this._cache[t];
    localStorage.removeItem(this._key(t));
    const base = Store._nasBase();
    if(base){ try{ fetch(`${base}/api/colsconfig_${t}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({cols:[]}) }); }catch(e){} }
  },

  // Carica tutte le colonne personalizzate delle ricerche rapide (qs_*) da localStorage + NAS
  async loadAllQs(){
    // Prima carica da localStorage (fallback offline)
    Object.keys(localStorage).filter(k=>k.startsWith('gest_colscfg_qs_')).forEach(k=>{
      const id = k.replace('gest_colscfg_','');
      try{ const p=JSON.parse(localStorage.getItem(k)); if(Array.isArray(p)&&p.length) this._cache[id]=p; }catch(e){}
    });
    const base = Store._nasBase();
    if(!base) return;
    try{
      const r = await fetch(`${base}/api/colsconfig_keys`, { cache:'no-store' });
      console.log('loadAllQs: colsconfig_keys status', r.status);
      if(!r.ok) return;
      const { keys } = await r.json();
      console.log('loadAllQs: chiavi trovate sul NAS:', keys);
      await Promise.all(keys.map(async id=>{
        try{
          const r2 = await fetch(`${base}/api/colsconfig_${id}`, { cache:'no-store' });
          if(!r2.ok) return;
          const d = await r2.json();
          if(Array.isArray(d?.cols) && d.cols.length){
            this._cache[id] = d.cols;
            localStorage.setItem(this._key(id), JSON.stringify(d.cols));
            console.log('loadAllQs: caricato', id, '→', d.cols.length, 'colonne');
          }
        }catch(e){}
      }));
    }catch(e){ console.error('loadAllQs error:', e); }
  },
};

// senza modificare l'id interno o la logica del filtro. Persistita allo stesso modo
// del layout: localStorage + sincronizzazione NAS se configurato.
const CustomLabels = {
  _cache: {},
  base(){ return typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : ''; },

  async load(t){
    if(this._cache[t]) return this._cache[t];
    const base = this.base();
    if(base){
      try{
        const r = await fetch(`${base}/api/qslabels_${t}`);
        if(r.ok){
          const data = await r.json();
          if(data && data.labels && typeof data.labels==='object'){
            this._cache[t] = data.labels;
            localStorage.setItem('qslabels_'+t, JSON.stringify(data.labels));
            return data.labels;
          }
        }
      }catch(e){ console.warn('CustomLabels.load: NAS non raggiungibile, uso locale', e.message); }
    }
    const local = localStorage.getItem('qslabels_'+t);
    if(local){
      try{ this._cache[t] = JSON.parse(local); return this._cache[t]; }catch{}
    }
    this._cache[t] = {};
    return {};
  },

  async save(t, labels){
    this._cache[t] = labels;
    localStorage.setItem('qslabels_'+t, JSON.stringify(labels));
    const base = this.base();
    if(base){
      try{
        await fetch(`${base}/api/qslabels_${t}`, {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify({labels})
        });
      }catch(e){ console.warn('CustomLabels.save: sync NAS fallita', e.message); }
    }
  },

  // Etichetta da mostrare per la ricerca con id `searchId` nella tabella t: quella
  // personalizzata se presente, altrimenti l'etichetta di default passata come fallback.
  get(t, searchId, defaultLabel){
    return (this._cache[t] && this._cache[t][searchId]) || defaultLabel;
  },

  async rename(t, searchId, newLabel){
    const labels = this._cache[t] || {};
    if(newLabel && newLabel.trim()) labels[searchId] = newLabel.trim();
    else delete labels[searchId]; // stringa vuota = ripristina il nome originale
    await this.save(t, labels);
  },
};

// ─── RICERCHE RAPIDE PERSONALIZZATE (solo admin) ───────────────────────────────
// Permette di aggiungere nuove ricerche rapide, ed eliminare (nascondere) quelle
// esistenti, senza dover modificare il codice. Salvate per tabella:
// { added: [ {id, icon, label, desc, criteria} , ... ], removed: [id, id, ...] }
const CustomQuickSearches = {
  _cache: {},
  base(){ return typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : ''; },

  async load(t){
    if(this._cache[t]) return this._cache[t];
    const base = this.base();
    if(base){
      try{
        const r = await fetch(`${base}/api/qscustom_${t}`);
        if(r.ok){
          const data = await r.json();
          if(data && (Array.isArray(data.added) || Array.isArray(data.removed))){
            const val = { added: data.added||[], removed: data.removed||[] };
            this._cache[t] = val;
            localStorage.setItem('qscustom_'+t, JSON.stringify(val));
            return val;
          }
        }
      }catch(e){ console.warn('CustomQuickSearches.load: NAS non raggiungibile, uso locale', e.message); }
    }
    const local = localStorage.getItem('qscustom_'+t);
    if(local){
      try{ this._cache[t] = JSON.parse(local); return this._cache[t]; }catch{}
    }
    this._cache[t] = { added: [], removed: [] };
    return this._cache[t];
  },

  async save(t, val){
    this._cache[t] = val;
    localStorage.setItem('qscustom_'+t, JSON.stringify(val));
    const base = this.base();
    if(base){
      try{
        await fetch(`${base}/api/qscustom_${t}`, {
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body: JSON.stringify(val)
        });
      }catch(e){ console.warn('CustomQuickSearches.save: sync NAS fallita', e.message); }
    }
  },

  get(t){
    return this._cache[t] || { added: [], removed: [] };
  },

  async addSearch(t, searchDef){
    const val = this.get(t);
    val.added.push(searchDef);
    await this.save(t, val);
  },

  async updateSearch(t, searchId, searchDef){
    const val = this.get(t);
    const idx = val.added.findIndex(s=>s.id===searchId);
    if(idx>=0) val.added[idx] = searchDef;
    await this.save(t, val);
  },

  async removeSearch(t, searchId, isCustom){
    const val = this.get(t);
    if(isCustom){
      // Ricerca personalizzata creata dall'admin: ogni variante (azienda/tutte) è generata
      // dinamicamente da un'unica definizione "base" salvata in "added" — non possiamo
      // eliminare solo una variante dall'array (non esiste come oggetto separato), quindi
      // la nascondiamo comunque tramite "removed", usando il suo id specifico di variante.
      if(!val.removed.includes(searchId)) val.removed.push(searchId);
    } else {
      // Ricerca predefinita nel codice: nasconde SOLO la variante specifica cliccata
      // (es. "form_scadenza_mese_aliante"), lasciando intatte le altre aziende e "Tutte".
      if(!val.removed.includes(searchId)) val.removed.push(searchId);
    }
    await this.save(t, val);
  },

  async restoreSearch(t, searchId){
    const val = this.get(t);
    val.removed = val.removed.filter(id=>id!==searchId);
    await this.save(t, val);
  },

  // Ritorna l'elenco completo e finale delle ricerche per la tabella t: quelle
  // predefinite nel codice (escluse quelle rimosse dall'admin) + quelle personalizzate
  // aggiunte dall'admin, ciascuna espansa con le varianti per-azienda come le altre.
  // Il filtro lavora a livello di SINGOLA VARIANTE (s.id), non di gruppo: rimuovere
  // "form_scadenza_mese_aliante" nasconde solo quella, non le altre aziende o "Tutte".
  getFullList(t, defaultSearches){
    const val = this.get(t);
    const baseFiltered = defaultSearches.filter(s => !val.removed.includes(s.id));
    const customExpanded = val.added.flatMap(b => [
      { ...b, id:b.id+'_tutte', label:b.label+' — Tutte le Aziende', desc:(b.desc||'')+' (tutte le aziende)', _isCustomBase:true, _customBaseId:b.id },
      ...perCompanyVariants(b).map(v=>({...v, _isCustomBase:true, _customBaseId:b.id})),
    ]).filter(s => !val.removed.includes(s.id));
    return [...baseFiltered, ...customExpanded];
  },
};


const SKIP = new Set(['_id','Riepilogo Dipendente','Riepilogo Dati contrattuali','Riepilogo Formazione',
  'Riepilogo Sorveglianza Sanitaria','Allegati documenti permesso','Allegati formazione (Attestati)',
  'Allegati aggiornamento formazione','Attestato Idoneità ','UNILAV ASSUNZIONE','UNILAV PROROGHE',
  'UNILAV TRASFORMAZIONI','UNILAV CESSAZIONE','Anagrafica Dipendente','Dati Associativi',
  'Sezione stranieri','Dettagli permesso di soggiorno']);

function dispCols(t){
  const m=TABLE_META[t], all=Store.getCols(t);
  const defaultCols = m.cols.filter(c=>all.includes(c)||c==='__proroga_max');
  const custom = CustomCols.get(t, null);
  if(custom && custom.length){
    // Usa le colonne personalizzate, mantenendo solo quelle che esistono ancora
    return custom.filter(c=>all.includes(c)||c==='__proroga_max');
  }
  const p = defaultCols;
  return p.length?p:all.filter(c=>!SKIP.has(c)).slice(0,7);
}

function pill(val){
  if(!val)return '';
  const v=val.toLowerCase().trim();
  if(v==='completato'||v==='attivo'||(v==='idoneo')) return '<span class="pill pill-green">'+esc(val)+'</span>';
  if(v==='da completare'||v==='non in forza'||v==='non attivo') return '<span class="pill pill-gray">'+esc(val)+'</span>';
  if(v.includes('non idon')||v.includes('inidon')) return '<span class="pill pill-red">'+esc(val)+'</span>';
  if(v.includes('prescrizioni')) return '<span class="pill pill-yellow">'+esc(val)+'</span>';
  if(v.includes('attesa')) return '<span class="pill pill-blue">'+esc(val)+'</span>';
  return '<span class="pill pill-gray">'+esc(val)+'</span>';
}

// ─── COSTRUZIONE CAMPO FORM ────────────────────────────────────────────────────
function fid(col){ return 'ff_'+col.replace(/[^a-zA-Z0-9]/g,'_'); }


function buildSocioDatalist(){
  const dipRows=Store.getRows('dipendenti');
  let opts='';
  for(const r of dipRows){
    const socio=r['N° Socio']||'';
    const label=socio+(r.Cognome?' — '+r.Cognome+' '+r.Nome:'');
    if(socio) opts+=`<option value="${esc(socio)}">${esc(label)}</option>`;
  }
  return `<datalist id="socio-datalist">${opts}</datalist>`;
}

function buildField(col, val){
  val = String(val??'');
  const def = FIELDS[col];

  // Special: N° Socio trigger field for autofill
  if(col==='Id Dipendente (N° Socio)'){
    const inputId=fid(col);
    return '<div style="display:flex;gap:8px;align-items:center">' +
      '<input type="text" id="'+inputId+'" value="'+esc(val)+'" placeholder="es. 2081.AL" autocomplete="off" list="socio-datalist" style="flex:1" oninput="clearTimeout(this._t);this._t=setTimeout(()=>autofillFromSocio(this.value),600)"/>'+
      '<button type="button" class="btn btn-ghost" style="padding:8px 12px;font-size:13px;white-space:nowrap" onclick="autofillFromSocio(document.getElementById('+JSON.stringify(inputId)+').value)">🔍 Carica</button>'+
      '</div>'+
      buildSocioDatalist();
  }

  if(!def || def.type==='text'){
    return '<input type="text" id="'+fid(col)+'" value="'+esc(val)+'" placeholder="'+esc(col)+'" autocomplete="off"/>';
  }
  if(def.type==='textarea'){
    return '<textarea id="'+fid(col)+'" rows="3">'+esc(val)+'</textarea>';
  }
  if(def.type==='date'){
    let dval=val;
    // normalize DD-MM-YYYY or DD/MM/YYYY → YYYY-MM-DD for input[type=date]
    if(/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(val)){
      const p=val.split(/[\/\-]/); dval=p[2]+'-'+p[1]+'-'+p[0];
    }
    return '<input type="date" id="'+fid(col)+'" value="'+esc(dval)+'"/>';
  }
  if(def.type==='select'){
    const opts=OPT[def.opts]||[];
    let html='<select id="'+fid(col)+'"><option value="">-- seleziona --</option>';
    let found=false;
    for(const o of opts){ const sel=o.trim()===val.trim(); if(sel) found=true; html+='<option value="'+esc(o)+'"'+(sel?' selected':'')+'>'+esc(o)+'</option>'; }
    // Valore già salvato nel record ma non più presente nell'elenco: lo si mantiene, altrimenti
    // aprendo e salvando il record andrebbe perso.
    if(val && val.trim() && !found) html+='<option value="'+esc(val)+'" selected>'+esc(val)+' (non più in elenco)</option>';
    html+='</select>';
    return html;
  }
  if(def.type==='radio'){
    const opts=OPT[def.opts]||[];
    const name=fid(col);
    let html='<div class="radio-group">';
    for(const o of opts){
      const chk=o.trim()===val.trim()||o===val;
      html+='<label><input type="radio" name="'+name+'" value="'+esc(o)+'"'+(chk?' checked':'')+'/> '+esc(o)+'</label>';
    }
    html+='</div>';
    return html;
  }
  return '<input type="text" id="'+fid(col)+'" value="'+esc(val)+'" autocomplete="off"/>';
}

function readField(col){
  const def=FIELDS[col];
  if(def?.type==='radio'){
    const el=document.querySelector('input[name="'+fid(col)+'"]:checked');
    return el?el.value:'';
  }
  if(def?.type==='date'){
    const el=document.getElementById(fid(col));
    if(!el||!el.value)return '';
    // convert back YYYY-MM-DD → DD-MM-YYYY
    const p=el.value.split('-');
    return p.length===3?p[2]+'-'+p[1]+'-'+p[0]:el.value;
  }
  const el=document.getElementById(fid(col));
  return el?el.value:'';
}


// ─── AUTOCOMPLETE N° SOCIO ────────────────────────────────────────────────────
// Mapping from N° Socio → dipendente row for quick lookup
function buildSocioMap(){
  const map={};
  for(const r of Store.getRows('dipendenti')){
    if(r['N° Socio']) map[r['N° Socio'].trim()]=r;
  }
  return map;
}

// Campi da copiare dal dipendente alle altre tabelle quando si inserisce il N° Socio
// campo nella tabella target → campo nella tabella dipendenti
const AUTOFILL_MAP = {
  'Cognome':                       'Cognome',
  'Nome':                          'Nome',
  'Azienda':                       'Azienda',
  'Stato Dipendente':              'Stato Dipendente',
  'Stato dipendente':              'Stato Dipendente',
  'Mansione':                      'Mansione',
  'Appalto / sede di lavoro':      'Appalto / sede di lavoro',
  'Data di nascita':               'Data di Nascita',
  'Data di Nascita':               'Data di Nascita',
  'Luogo di nascita':              'Luogo di Nascita',
  'Luogo di Nascita':              'Luogo di Nascita',
  'Codice Fiscale':                'Codice Fiscale',
  'Codice fiscale':                'Codice Fiscale',
  'Data assunzione':               'Data assunzione',
  'Data Assunzione':               'Data assunzione',
  'Sesso':                         'Sesso',
  'Cittadinanza':                  'Cittadinanza',
  'Telefono Cellulare':            'Telefono Cellulare',
  'Recapito telefonico':           'Telefono Cellulare',
  'Altro Recapito':                'Altro Recapito',
  'Email':                         'Email',
  'Indirizzo Residenza':           'Indirizzo Residenza',
  'Comune Residenza':              'Comune Residenza',
  'CAP':                           'CAP',
  'Provincia Residenza':           'Provincia Residenza',
  'Indirizzo Domicilio':           'Indirizzo Domicilio',
  'Comune Domicilio':              'Comune Domicilio',
  'CAP domicilio':                 'CAP domicilio',
  'Provincia Domicilio':           'Provincia Domicilio',
  'Tipo Documento':                'Tipo Documento',
  'Data Rilascio Documento':       'Data Rilascio Documento',
  'Scadenza Documento':            'Scadenza Documento',
  'Stato Socio':                   'Stato Socio',
  'Data Delibera Ammissione':      'Data Delibera Ammissione',
  'Data Delibera Recesso / Esclusione': 'Data Delibera Recesso / Esclusione',
  'Tipo permesso':                 'Tipo permesso',
  'Rilasciato da Questura':        'Rilasciato da Questura',
  'Data rilascio Permesso Soggiorno': 'Data rilascio Permesso Soggiorno',
  'Data scadenza Permesso Soggiorno': 'Data scadenza Permesso Soggiorno',
  'Note permesso':                 'Note permesso',
  'Matricola':                     'N° Socio',
  'Cognome e Nome':                '__SKIP__',
  'Data di nascita':               'Data di Nascita',
  'Luogo di nascita':              'Luogo di Nascita',
  'Codice fiscale':                'Codice Fiscale',
  'Recapito telefonico':           'Telefono Cellulare',
  'Data Assunzione':               'Data assunzione',
};

function autofillFromSocio(socioVal){
  const map=buildSocioMap();
  const dip=map[socioVal.trim()];
  if(!dip) return;
  // Also fill composite "Cognome e Nome" field if it exists
  const cnEl=document.getElementById('ff_Cognome_e_Nome');
  if(cnEl) cnEl.value=((dip['Cognome']||'')+' '+(dip['Nome']||'')).trim();
  // Fill each matching field in the current form
  for(const [targetCol, srcCol] of Object.entries(AUTOFILL_MAP)){
    const val=dip[srcCol]||'';
    if(!val) continue;
    const def=FIELDS[targetCol];
    if(def?.type==='date'){
      const el=document.getElementById(fid(targetCol));
      if(el){
        // convert DD-MM-YYYY → YYYY-MM-DD for date input
        let dval=val;
        if(/^\d{2}[\/-]\d{2}[\/-]\d{4}$/.test(val)){const p=val.split(/[\/\-]/);dval=p[2]+'-'+p[1]+'-'+p[0];}
        el.value=dval;
      }
    } else if(def?.type==='select'){
      const el=document.getElementById(fid(targetCol));
      if(el){
        // try to find matching option
        const opts=[...el.options];
        const match=opts.find(o=>o.value.trim()===val.trim()||o.text.trim()===val.trim());
        if(match) el.value=match.value;
      }
    } else {
      const el=document.getElementById(fid(targetCol));
      if(el) el.value=val;
    }
  }
  toast('Dati dipendente precompilati ✓');
}

// ─── STATO FORM CORRENTE (evita di passare JSON in onclick) ───────────────────
let _formState = {table:null, cols:[], idx:null};

// ─── APP ──────────────────────────────────────────────────────────────────────
const App = {
  view:null, table:null,
  page:1, pageSize:25, sortCol:null, sortDir:1, filter:'', filtered:[],

  login(){
    const u=document.getElementById('login-user').value.trim();
    const p=document.getElementById('login-pass').value;
    const user=Auth.login(u,p);
    const err=document.getElementById('login-error');
    if(user){
      err.style.display='none';
      document.getElementById('login-screen').style.display='none';
      this.initApp(user);
    } else {
      err.textContent='Credenziali non valide.';
      err.style.display='block';
    }
  },

  logout(){
    Auth.logout();
    document.getElementById('app').style.display='none';
    document.getElementById('login-screen').style.display='flex';
    document.getElementById('login-user').value='';
    document.getElementById('login-pass').value='';
  },

  initApp(user){
    document.getElementById('app').style.display='flex';
    document.getElementById('user-label').textContent=user.nome+' · '+user.role;
    ['dipendenti','contratti','formazione','sorveglianza','aziende'].forEach(t=>{
      const b=document.getElementById('badge-'+t); if(b) b.textContent=Store.getRows(t).length;
    });
    if(Auth.isAdmin()){
      document.getElementById('admin-section').style.display='';
      document.getElementById('nav-utenti').style.display='';
    }
    this.show('dashboard');
  },

  show(v){
    this.view=v; this.page=1; this.filter=''; this.sortCol=null;
    document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('active'));
    document.querySelector('[data-view="'+v+'"]')?.classList.add('active');
    document.getElementById('topbar-title').textContent=TABLE_META[v]?.label||(v==='dashboard'?'Dashboard':'Gestione Utenti');
    const vb = document.getElementById('app-version-badge');
    if(vb && typeof APP_VERSION !== 'undefined') vb.textContent = 'v'+APP_VERSION;
    const sw=document.getElementById('search-wrap'), ba=document.getElementById('btn-add');
    document.getElementById('search-input').value='';
    if(v==='dashboard'){
      sw.style.display='none';
      ba.style.display='none'; // nascondo il singolo btn, uso due btn nel topbar
      this.renderDash();
    } else if(v==='utenti'){
      const db=document.getElementById('dash-btns'); if(db)db.remove();
      sw.style.display='none'; ba.style.display=Auth.isAdmin()?'':'none';
      ba.textContent='+ Aggiungi'; ba.className='btn btn-primary';
      ba.onclick=()=>this.openAddUser(); this.renderUsers();
    } else {
      const db=document.getElementById('dash-btns'); if(db)db.remove();
      this.table=v; sw.style.display=''; ba.style.display=Auth.can('add')?'':'none';
      ba.textContent='+ Aggiungi'; ba.className='btn btn-primary';
      ba.onclick=()=>this.openAdd(); this.renderTable(v);
    }
  },

  search(val){ this.filter=val.toLowerCase().trim(); this.page=1; this.renderTable(this.table); },

  // ── DASHBOARD ──────────────────────────────────────────────────────────────
  renderDash(){
    const D=Store.getRows('dipendenti'), C=Store.getRows('contratti'),
          F=Store.getRows('formazione'), S=Store.getRows('sorveglianza'), A=Store.getRows('aziende');
    const azC={};C.forEach(r=>{const a=r.Azienda||'N/D';azC[a]=(azC[a]||0)+1;});
    const topAz=Object.entries(azC).sort((a,b)=>b[1]-a[1]).slice(0,8),mAz=topAz[0]?.[1]||1;
    const ftC={};F.forEach(r=>{const t=r['Tipologia Corso']||r['Tipo formazione']||'N/D';ftC[t]=(ftC[t]||0)+1;});
    const topF=Object.entries(ftC).sort((a,b)=>b[1]-a[1]).slice(0,8),mF=topF[0]?.[1]||1;
    const gC={};S.forEach(r=>{const g=r['Stato idoneità']||'N/D';gC[g]=(gC[g]||0)+1;});
    const oggi=new Date(),lim=new Date();lim.setDate(oggi.getDate()+90);
    let sc=0;S.forEach(r=>{const s=r['Scadenza Idoneità'];if(!s)return;const p=s.split(/[\/\-]/);if(p.length===3){const d=p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);if(!isNaN(d)&&d>=oggi&&d<=lim)sc++;}});
    let pp=0;D.forEach(r=>{const tp=r['Tipo permesso'];if(tp&&tp.trim()&&tp!=='nan')pp++;});
    let ps=0;D.forEach(r=>{const s=r['Data scadenza Permesso Soggiorno'];if(!s)return;const p=s.split(/[\/\-]/);if(p.length===3){const d=p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);if(!isNaN(d)&&d>=oggi&&d<=lim)ps++;}});

    const sc_=(cl,id,l,v,s,onclick)=>{
      const displayLabel = CustomLabels.get('dashboard', id, l);
      const renameBtn = Auth.isAdmin()
        ? `<button class="icon-btn" title="Rinomina" style="position:absolute;top:6px;right:6px;background:#fff"
            onclick="event.stopPropagation();App.renameDashCard('${id}','${esc(l).replace(/'/g,"\\'")}')">✏</button>`
        : '';
      const styleAttr = onclick ? 'position:relative;cursor:pointer' : 'position:relative';
      return `<div class="stat-card ${cl}" style="${styleAttr}"${onclick?' onclick="'+onclick+'"':''} title="${onclick?'Clicca per dettagli':''}">${renameBtn}<div class="stat-label">${esc(displayLabel)}</div><div class="stat-value">${v}</div><div class="stat-sub">${s}</div></div>`;
    };
    const bar_=(l,n,m,c,cb)=>`<div class="bar-item"${cb?' onclick="'+cb+'" style="cursor:pointer"':''} title="${cb?'Clicca per filtrare':''}"><span class="bar-label" title="${esc(l)}">${esc(l)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(n/m*100)}%;background:${c}"></div></div><span class="bar-count">${n}</span></div>`;
    const pan_=(t,b)=>`<div class="panel"><div class="panel-header">${t}</div><div class="panel-body">${b}</div></div>`;

    // Aggiungi bottoni Import/Export nel topbar per la dashboard
    const topbarEl = document.getElementById('topbar');
    if(!document.getElementById('dash-btns')){
      const btnWrap = document.createElement('div');
      btnWrap.id = 'dash-btns';
      btnWrap.style.cssText = 'display:flex;gap:8px;margin-left:auto';
      btnWrap.innerHTML =
        (Auth.can('stats')?'<button class="btn btn-ghost" style="font-size:13px" onclick="App.openStats()">📊 Statistiche per Anno</button>':'')+
        '<button class="btn btn-ghost" style="font-size:13px" onclick="App.exportGestionale()">↓ Esporta Gestionale</button>' +
        '<button class="btn btn-primary" style="font-size:13px" onclick="App.importGestionale()">📂 Importa Gestionale</button>' +
        (Auth.can('manage_users')?'<button class="btn btn-ghost" style="font-size:13px" onclick="App.cleanupEmptyAttachments()" title="Rimuove allegati PDF da 0 byte e i duplicati (mantenendo solo la copia più recente)">🧹 Pulisci Allegati</button>':'');
      topbarEl.appendChild(btnWrap);
    }

    document.getElementById('content').innerHTML=
      '<div class="stats-grid">'+
      sc_('blue','dip_count','Dipendenti',D.length,'in anagrafica',"App.show('dipendenti')")+
      sc_('cyan','cont_count','Contratti',C.length,'rapporti di lavoro',"App.show('contratti')")+
      sc_('green','form_count','Formazione',F.length,'corsi registrati',"App.show('formazione')")+
      sc_('warn','scad_sorv','Scadenze Sorveglianza',sc,'entro 90 giorni',"App.dashDetail('scadenze')")+
      sc_('red','sorv_count','Sorveglianza',S.length,'visite registrate',"App.show('sorveglianza')")+
      sc_('blue','az_count','Aziende',A.length,'in anagrafica',"App.show('aziende')")+
      sc_('red','scad_perm','Scadenze Permesso',ps,'entro 90 giorni',"App.dashDetail('permessi')")+
      sc_('cyan','perm_sogg','Permessi Soggiorno',pp,'dipendenti con permesso',"App.dashDetail('tutti_permessi')")+
      '</div><div class="dash-grid">'+
      pan_('📄 Contratti per Azienda',topAz.map(([a,n])=>`<div class="bar-item" data-table="contratti" data-col="Azienda" data-val="${esc(a)}" onclick="App.dashFilterEl(this)" style="cursor:pointer" title="Filtra contratti per azienda"><span class="bar-label" title="${esc(a)}">${esc(a)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(n/mAz*100)}%;background:var(--accent)"></div></div><span class="bar-count">${n}</span></div>`).join(''))+
      pan_('🎓 Formazione per Tipo',topF.map(([t,n])=>`<div class="bar-item" data-table="formazione" data-col="Tipologia Corso" data-val="${esc(t)}" onclick="App.dashFilterEl(this)" style="cursor:pointer" title="Filtra formazione per tipo"><span class="bar-label" title="${esc(t)}">${esc(t)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(n/mF*100)}%;background:var(--accent2)"></div></div><span class="bar-count">${n}</span></div>`).join(''))+
      pan_('🏥 Giudizi Sorveglianza',Object.entries(gC).sort((a,b)=>b[1]-a[1]).map(([g,n],gi)=>`<div class="bar-item" data-table="sorveglianza" data-col="Stato idoneità" data-val="${esc(g)}" onclick="App.dashFilterEl(this)" style="cursor:pointer" title="Clicca per filtrare"><span class="bar-label">${pill(g)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(n/S.length*100)}%;background:var(--success)"></div></div><span class="bar-count">${n}</span></div>`).join(''))+
      pan_('📊 Riepilogo','<table style="width:100%;font-size:14px">'+
        [
          ['👤 Dipendenti',           D.length, '',                     "App.show('dipendenti')"],
          ['📄 Contratti',            C.length, '',                     "App.show('contratti')"],
          ['🎓 Formazione',           F.length, '',                     "App.show('formazione')"],
          ['🏥 Sorveglianza',         S.length, '',                     "App.show('sorveglianza')"],
          ['⚠ Scad. Sorveglianza 90gg', sc,    'color:var(--warn)',    "App.dashDetail('scadenze')"],
          ['🌍 Permessi Soggiorno',   pp,       '',                     "App.dashDetail('tutti_permessi')"],
          ['⚠ Scad. Permessi 90gg',  ps,       'color:var(--danger)',  "App.dashDetail('permessi')"],
        ].map(([l,v,s,fn],i,a)=>
          `<tr onclick="${fn}" style="cursor:pointer" title="Clicca per dettagli">
            <td style="color:var(--text2);padding:8px 4px;${i<a.length-1?'border-bottom:1px solid var(--border)':''}">${l}</td>
            <td style="text-align:right;font-weight:700;padding:8px 4px;${s};${i<a.length-1?'border-bottom:1px solid var(--border)':''}">
              ${v} <span style="font-size:10px;color:var(--text4);font-weight:400">›</span>
            </td>
          </tr>`
        ).join('')+'</table>')+
      '</div>'+
      (Auth.can('manage_users')?
        '<div class="panel" style="margin-top:16px"><div class="panel-header">📎 Strumenti allegati</div><div class="panel-body">'+
        '<p style="font-size:13px;color:var(--text3);margin-bottom:10px">Controlla i PDF presenti nella cartella allegati del NAS.</p>'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap">'+
        '<button class="btn btn-primary" onclick="App.openOrphanAttachments()" title="PDF presenti sul NAS ma non collegati a nessun record">🔗 Allegati orfani</button>'+
        '<button class="btn btn-ghost" onclick="App.cleanupEmptyAttachments()" title="Rimuove PDF da 0 byte e duplicati">🧹 Pulisci Allegati</button>'+
        '</div></div></div>':'');
  },

  // ── TABELLA ────────────────────────────────────────────────────────────────
  renderTable(t){
    const all=Store.getRows(t), cols=dispCols(t), meta=TABLE_META[t], canEdit=Auth.canEdit();
    let rows=all;
    if(this.filter){
      // Supporta più termini separati da spazio (logica AND)
      // es. "rossi mario" trova righe che contengono ENTRAMBI "rossi" E "mario"
      const terms=this.filter.split(/\s+/).filter(t=>t.length>0);
      rows=all.filter(r=>{
        const allValues=Object.values(r).map(v=>String(v||'').toLowerCase()).join(' ');
        return terms.every(t=>allValues.includes(t));
      });
    }
    if(this.sortCol){const sc=this.sortCol,sd=this.sortDir;rows=[...rows].sort((a,b)=>{const va=String(a[sc]||'').toLowerCase(),vb=String(b[sc]||'').toLowerCase();return va<vb?-sd:va>vb?sd:0;});}
    // Filtra le società nascoste per l'utente corrente
    const hiddenCos = Auth.hiddenCompanies();
    if(hiddenCos.length){
      rows = rows.filter(r=>{
        const az = String(r['Azienda']||r['azienda']||'').toLowerCase();
        return !hiddenCos.some(h=>az.includes(h.toLowerCase()));
      });
    }
    this.filtered=rows;
    const tot=rows.length, tp=Math.max(1,Math.ceil(tot/this.pageSize));
    if(this.page>tp)this.page=tp;
    const s0=(this.page-1)*this.pageSize, page=rows.slice(s0,s0+this.pageSize);

    const ths=cols.map(c=>`<th class="${this.sortCol===c?'sorted':''}" onclick="App.sortBy('${esc(c)}')">${esc(c)} <span class="sort-icon">${this.sortCol===c?(this.sortDir===1?'↑':'↓'):'↕'}</span></th>`).join('')+
    `<th style="width:100px;cursor:pointer" onclick="App.sortCol=null;App.sortDir=1;App.renderTable('${t}')" title="Torna all'ordine di inserimento">
      ${!this.sortCol?'🕒 Inserimento':'↺'}</th>`;

    const trs=page.map(row=>{
      const oi=all.indexOf(row);
      const tds=cols.map(c=>{const v=row[c]??'';return meta.status===c?'<td>'+pill(v)+'</td>':`<td title="${esc(v)}">${esc(v)}</td>`;}).join('');
      const actView=`<button class="icon-btn view" title="Visualizza" onclick="App.openView('${t}',${oi})">👁</button>`;
      const actEdit=canEdit?`<button class="icon-btn" title="Modifica" onclick="App.openEdit('${t}',${oi})">✎</button><button class="icon-btn danger" title="Elimina" onclick="App.confirmDelete('${t}',${oi})">✕</button>`:'';
      return`<tr>${tds}<td><div class="td-actions">${actView}${actEdit}</div></td></tr>`;
    }).join('')||'<tr><td colspan="99" style="text-align:center;color:var(--text3);padding:36px">Nessun risultato</td></tr>';

    let pgs='';const mB=7,sP=Math.max(1,Math.min(this.page-3,tp-mB+1)),eP=Math.min(tp,sP+mB-1);
    for(let i=sP;i<=eP;i++)pgs+=`<button class="page-btn ${i===this.page?'active':''}" onclick="App.goPage(${i})">${i}</button>`;

    document.getElementById('content').innerHTML=`
      <div class="table-wrap">
        <div class="table-toolbar">
          <span style="font-size:14px;color:var(--text2);font-weight:600">${meta.label}</span>
          <span class="record-count">${this.filter?tot+' filtrati / ':''}${all.length} totali</span>
          <button class="btn btn-ghost" style="font-size:13px;background:var(--accent);color:#fff;border-color:var(--accent)" onclick="App.openQuickSearches('${t}')">⚡ Ricerche Rapide</button>
        <button class="btn btn-ghost" style="font-size:13px;border-color:var(--accent);color:var(--accent)" onclick="App.openAdvSearch('${t}')">🔍 Ricerca Avanzata</button>
          <button class="btn btn-ghost" style="font-size:13px" onclick="App.exportXLSX('${t}')">↓ Excel</button>
          <button class="btn btn-ghost" style="font-size:13px" onclick="App.importXLSX('${t}')">↑ Importa</button>
          <button class="btn btn-ghost" style="font-size:13px" onclick="App.printTable('${t}')">🖨 Stampa</button>
          <button class="btn btn-ghost" style="font-size:13px;color:var(--danger);border-color:#fca5a5" onclick="App.clearTable('${t}')">🗑 Svuota</button>
        </div>
        <div class="table-scroll"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>
        <div class="pagination">
          <span class="page-info">${s0+1}–${Math.min(s0+this.pageSize,tot)} di ${tot}</span>
          <button class="page-btn" onclick="App.goPage(1)" ${this.page===1?'disabled':''}>«</button>
          <button class="page-btn" onclick="App.goPage(${this.page-1})" ${this.page===1?'disabled':''}>‹</button>
          ${pgs}
          <button class="page-btn" onclick="App.goPage(${this.page+1})" ${this.page===tp?'disabled':''}>›</button>
          <button class="page-btn" onclick="App.goPage(${tp})" ${this.page===tp?'disabled':''}>»</button>
        </div>
      </div>`;
  },

  sortBy(c){if(this.sortCol===c)this.sortDir*=-1;else{this.sortCol=c;this.sortDir=1;}this.renderTable(this.table);},
  goPage(p){const tp=Math.max(1,Math.min(p,Math.max(1,Math.ceil(this.filtered.length/this.pageSize))));this.page=tp;this.renderTable(this.table);},

  // ── SELEZIONE MULTIPLA ─────────────────────────────────────────────────────
  toggleSelectRow(t, id, checked){
    if(!this.selected) this.selected = new Set();
    if(checked) this.selected.add(id); else this.selected.delete(id);
    this.renderTable(t);
  },
  toggleSelectAllPage(t, checked){
    if(!this.selected) this.selected = new Set();
    const s0=(this.page-1)*this.pageSize, page=this.filtered.slice(s0,s0+this.pageSize);
    page.forEach(r=>{ if(checked) this.selected.add(r._id); else this.selected.delete(r._id); });
    this.renderTable(t);
  },
  clearSelection(t){
    this.selected = new Set();
    this.renderTable(t);
  },

  // Apre il modale per scegliere un campo e un valore da applicare a tutti i record selezionati
  openBulkEdit(t){
    if(!this.selected || !this.selected.size){ toast('Nessun record selezionato','error'); return; }
    const allCols = Store.getCols(t).filter(c=>!SKIP.has(c)&&c!=='_id');
    // Per Dipendenti, escludi i campi sincronizzati da Contratti (non editabili direttamente)
    const editableCols = (t==='dipendenti')
      ? allCols.filter(c=>!['Stato Dipendente','Mansione','Data assunzione','Data fine rapporto'].includes(c))
      : allCols;

    document.getElementById('modal-title').textContent = `✎ Modifica campo per ${this.selected.size} record selezionati`;
    document.getElementById('modal-body').innerHTML = `
      <div style="font-size:13px;color:var(--text2);margin-bottom:14px">
        Scegli il campo da modificare e il nuovo valore: verrà applicato a tutti i record selezionati,
        sovrascrivendo il valore attuale.
      </div>
      <div class="form-group">
        <label class="field-label">Campo da modificare</label>
        <select id="bulk-edit-field" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"
          onchange="App._renderBulkEditValueInput('${t}')">
          <option value="">-- Seleziona campo --</option>
          ${editableCols.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('')}
        </select>
      </div>
      <div id="bulk-edit-value-wrap"></div>
    `;
    document.getElementById('modal-footer').innerHTML = `
      <button class="btn btn-ghost" onclick="App.closeModal()">Annulla</button>
      <button class="btn btn-primary" onclick="App._applyBulkEdit('${t}')">Applica a tutti</button>`;
    App.openModal();
  },

  _renderBulkEditValueInput(t){
    const field = document.getElementById('bulk-edit-field').value;
    const wrap = document.getElementById('bulk-edit-value-wrap');
    if(!field){ wrap.innerHTML=''; return; }
    wrap.innerHTML = `<div class="form-group"><label class="field-label">Nuovo valore</label>${buildField(field,'')}</div>`;
  },

  async _applyBulkEdit(t){
    const field = document.getElementById('bulk-edit-field').value;
    if(!field){ toast('Seleziona un campo','error'); return; }
    const def = FIELDS[field];
    let newValue;
    if(def?.type==='radio'){
      const el = document.querySelector(`input[name="ff_${field.replace(/[^a-zA-Z0-9]/g,'_')}"]:checked`);
      newValue = el ? el.value : '';
    } else if(def?.type==='date'){
      const el = document.getElementById('ff_'+field.replace(/[^a-zA-Z0-9]/g,'_'));
      if(el && el.value){
        const p = el.value.split('-');
        newValue = p.length===3 ? p[2]+'-'+p[1]+'-'+p[0] : el.value;
      } else { newValue = ''; }
    } else {
      const el = document.getElementById('ff_'+field.replace(/[^a-zA-Z0-9]/g,'_'));
      newValue = el ? el.value : '';
    }

    const rows = Store.getRows(t);
    let count = 0;
    rows.forEach((row, idx)=>{
      if(this.selected.has(row._id)){
        const updated = {...row, [field]: newValue};
        Store.updateRow(t, idx, updated);
        count++;
      }
    });
    toast(`Campo "${field}" aggiornato su ${count} record ✓`);
    this.selected = new Set();
    this.closeModal();
    this.renderTable(t);
  },

  bulkDelete(t){
    if(!this.selected || !this.selected.size){ toast('Nessun record selezionato','error'); return; }
    const count = this.selected.size;
    document.getElementById('confirm-title').textContent='Elimina record selezionati';
    document.getElementById('confirm-msg').textContent=`Eliminare ${count} record selezionati? Operazione non reversibile.`+
      (t==='dipendenti' ? ' Verranno eliminati anche i record collegati in Contratti, Formazione e Sorveglianza.' : '');
    document.getElementById('confirm-ok').onclick=()=>{
      const ids = new Set(this.selected);
      // Elimina dal fondo per non sballare gli indici durante lo splice
      const rows = Store.getRows(t);
      const indicesToRemove = [];
      rows.forEach((r,idx)=>{ if(ids.has(r._id)) indicesToRemove.push(idx); });
      indicesToRemove.sort((a,b)=>b-a).forEach(idx=>{
        if(t==='dipendenti'){
          // Riusa la stessa logica di cascata di confirmDelete
          const row = Store.getRows(t)[idx];
          const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
          const nSocioNorm = normalize(row['N° Socio']);
          if(nSocioNorm){
            ['contratti','formazione','sorveglianza'].forEach(tt=>{
              const rr = Store.getRows(tt);
              const toRemove = [];
              rr.forEach((r,i)=>{ if(normalize(r['Id Dipendente (N° Socio)'])===nSocioNorm) toRemove.push(i); });
              toRemove.sort((a,b)=>b-a).forEach(i=>Store.deleteRow(tt,i));
              const b=document.getElementById('badge-'+tt); if(b) b.textContent=Store.getRows(tt).length;
            });
          }
        }
        Store.deleteRow(t, idx);
      });
      toast(`${count} record eliminati`,'error');
      this.selected = new Set();
      const b=document.getElementById('badge-'+t); if(b) b.textContent=Store.getRows(t).length;
      this.closeConfirm();
      this.renderTable(t);
    };
    document.getElementById('confirm-overlay').classList.add('open');
  },

  // ── VISUALIZZA DETTAGLIO ───────────────────────────────────────────────────
  openView(t, idx){
    let row=Store.getRows(t)[idx];
    const meta=TABLE_META[t];
    document.getElementById('modal-title').textContent='👁 Dettaglio — '+meta.label;

    // In Dipendenti, sincronizza Stato Dipendente, Mansione, Data assunzione e Data fine
    // rapporto dal contratto associato (per N° Socio). Usa una copia locale per la sola
    // visualizzazione, senza modificare il record nello Store.
    if(t==='dipendenti'){
      const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
      const contrattoRow = Store.getRows('contratti').find(c=>
        normalize(c['Id Dipendente (N° Socio)']) === normalize(row['N° Socio'])
      );
      if(contrattoRow){
        row = {...row,
          'Stato Dipendente': contrattoRow['Stato Dipendente'] || row['Stato Dipendente'],
          'Mansione': contrattoRow['Mansione'] || row['Mansione'],
          'Data assunzione': contrattoRow['Data Assunzione'] || contrattoRow['Data assunzione'] || row['Data assunzione'],
          'Data fine rapporto': contrattoRow['Data fine rapporto'] || row['Data fine rapporto'],
        };
      }
    }

    const allCols=Store.getCols(t).filter(c=>!SKIP.has(c)&&c!=='_id');
    const allSecs=CustomLayout.get(t)||[{t:'Dati',c:allCols}];
    const secs=allSecs.filter(s=>!s.__hidden); // le sezioni nascoste non vengono mostrate

    let html='';
    for(const sec of secs){
      const visCols=sec.c.filter(c=>allCols.includes(c)&&row[c]);
      if(!visCols.length)continue;
      html+=`<div class="form-section"><div class="form-section-title">${sec.t}</div><div class="view-grid">`;
      for(const c of visCols){
        const v=row[c]||'';
        html+=`<div class="view-field"><span class="view-label">${esc(c)}</span><span class="view-val">${FIELDS[c]?.type==='radio'?pill(v):esc(v)}</span></div>`;
      }
      html+='</div></div>';
    }
    // extra cols not in sections (i campi nascosti contano come "noti", quindi non finiscono qui)
    const secCols=new Set(allSecs.flatMap(s=>s.c));
    const extra=allCols.filter(c=>!secCols.has(c)&&row[c]);
    if(extra.length){
      html+='<div class="form-section"><div class="form-section-title">📁 Altri dati</div><div class="view-grid">';
      for(const c of extra) html+=`<div class="view-field"><span class="view-label">${esc(c)}</span><span class="view-val">${esc(row[c]||'')}</span></div>`;
      html+='</div></div>';
    }

    // Allegati nella vista dettaglio
    const allegSlotsV = ALLEGATI_SLOTS[t] || [];
    if(allegSlotsV.length){
      const recordId = row._id || '';
      html += '<div class="form-section"><div class="form-section-title">📎 Allegati</div><div style="padding:14px;display:flex;flex-wrap:wrap;gap:10px">';
      for(const slotDef of allegSlotsV){
        html += `<button type="button" class="btn btn-ghost" style="font-size:13px"
          onclick="Allegati.openModal('${t}','${recordId}',{label:'${slotDef.label.replace(/'/g,"\'")}',slot:'${slotDef.slot}',single:${slotDef.single}})">
          ${slotDef.label}</button>`;
      }
      html += '</div></div>';
    }

    document.getElementById('modal-body').innerHTML=html||'<p style="color:var(--text3);padding:8px">Nessun dato disponibile.</p>';
    document.getElementById('modal-footer').innerHTML=
      (Auth.canEdit()?`<button class="btn btn-primary" onclick="App.closeModal();App.openEdit('${t}',${idx})">✎ Modifica</button>`:'') +
      `<button class="btn btn-ghost" onclick="App.closeModal()">Chiudi</button>`;
    this.openModal();
  },

  // ── ADD / EDIT ─────────────────────────────────────────────────────────────
  openAdd(){ this._openForm(this.table,null,null); },
  openEdit(t,idx){ this._openForm(t,Store.getRows(t)[idx],idx); },

  _openForm(t,row,idx){
    _formState={table:t, idx:idx, cols:[], tempId:null, recordId:null};
    document.getElementById('modal-title').textContent=(idx!==null?'✎ Modifica':'＋ Nuovo')+' — '+TABLE_META[t].label;

    // Only use cols that actually exist in the store
    const allCols=Store.getCols(t).filter(c=>!SKIP.has(c)&&c!=='_id');
    const secs=CustomLayout.get(t)||[{t:'Campi',c:allCols}];

    // Insieme dei campi marcati come "nascosti" tramite l'editor di layout: non vengono
    // mostrati nel modulo, ma restano nel dato salvato (vedi _formState.cols più sotto).
    const hiddenFields=new Set(secs.filter(s=>s.__hidden).flatMap(s=>s.c));

    // Build an ordered list: first cols that appear in sections, then the rest
    const ordered=[];
    const seen=new Set();
    for(const sec of secs){
      if(sec.__hidden) continue; // i campi nascosti non entrano nel rendering del form
      for(const c of sec.c){
        if(allCols.includes(c)&&!seen.has(c)){ ordered.push({c,sec:sec.t}); seen.add(c); }
      }
    }
    secs.filter(s=>s.__hidden).forEach(s=>s.c.forEach(c=>seen.add(c))); // segna come "visti" senza renderizzarli
    for(const c of allCols){ if(!seen.has(c)){ ordered.push({c,sec:'📁 Altri campi'}); seen.add(c); } }
    // In Dipendenti, Stato Dipendente, Mansione, Data assunzione e Data fine rapporto sono
    // mostrati in sola lettura (sincronizzati da Contratti) dentro la sezione "Dati Associativi"
    // — escludili dal fallback "Altri campi" per evitare campi editabili duplicati e disallineati.
    const orderedFiltered = (t==='dipendenti')
      ? ordered.filter(o=>!(o.sec==='📁 Altri campi' && ['Stato Dipendente','Mansione','Data assunzione','Data fine rapporto'].includes(o.c)))
      : ordered;

    // Group by section title
    const bySection={};
    for(const {c,sec} of orderedFiltered){
      if(!bySection[sec])bySection[sec]=[];
      bySection[sec].push(c);
    }

    // In Dipendenti, Stato Dipendente, Mansione, Data assunzione e Data fine rapporto sono
    // mostrati in sola lettura, sincronizzati dal contratto di lavoro associato (tabella
    // Contratti). Calcolati una volta sola, e applicati ovunque questi campi compaiano nel
    // layout (anche se l'admin li ha spostati con l'editor di layout in un'altra sezione).
    const SYNCED_READONLY_FIELDS = new Set(['Stato Dipendente','Mansione','Data assunzione','Data fine rapporto']);
    let syncedValues = {};
    if(t==='dipendenti'){
      const nSocio = String(row?.['N° Socio']||'').trim();
      const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
      const contrattoRow = nSocio ? Store.getRows('contratti').find(c=>
        normalize(c['Id Dipendente (N° Socio)']) === normalize(nSocio)
      ) : null;
      // Normalizza DD-MM-YYYY / DD/MM/YYYY → YYYY-MM-DD per l'input type="date"
      const toDateInputVal = v => {
        v = String(v||'');
        if(/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(v)){ const p=v.split(/[\/\-]/); return p[2]+'-'+p[1]+'-'+p[0]; }
        return v;
      };
      syncedValues = {
        'Stato Dipendente': contrattoRow?.['Stato Dipendente'] || '',
        'Mansione': contrattoRow?.['Mansione'] || '',
        'Data assunzione': toDateInputVal(contrattoRow?.['Data Assunzione'] || contrattoRow?.['Data assunzione'] || ''),
        'Data fine rapporto': toDateInputVal(contrattoRow?.['Data fine rapporto'] || ''),
      };
    }

    let html='';
    for(const [secTitle,cols] of Object.entries(bySection)){
      html+=`<div class="form-section"><div class="form-section-title">${secTitle}</div><div class="form-grid">`;
      for(const c of cols){
        if(t==='dipendenti' && SYNCED_READONLY_FIELDS.has(c)){
          const inputType = (c==='Data assunzione' || c==='Data fine rapporto') ? 'date' : 'text';
          html+=`<div class="form-group"><label class="field-label">${esc(c)} <small style="color:#888">(da Contratti)</small></label>
            <input type="${inputType}" value="${esc(syncedValues[c])}" disabled style="background:#f3f4f6;color:#555;cursor:not-allowed"/></div>`;
          continue;
        }
        const def=FIELDS[c];
        const wide=def?.type==='radio'||def?.type==='textarea'||c.toLowerCase().includes('note')||c.toLowerCase().includes('indirizzo');
        const isRequired = (REQUIRED_FIELDS[t]||[]).includes(c);
        const reqMark = isRequired ? ' <span style="color:var(--danger);font-weight:700" title="Campo obbligatorio">*</span>' : '';
        const addCourse = (t==='formazione' && c==='Tipologia Corso' && Auth.isAdmin())
          ? ' <a href="#" onclick="App.quickAddCourse(event);return false;" style="font-weight:600;font-size:11px;margin-left:8px;text-transform:none;letter-spacing:0">＋ nuovo corso</a>' : '';
        html+=`<div class="form-group ${wide?'full':''}"><label class="field-label">${esc(fieldLabel(t,c))}${reqMark}${addCourse}</label>${buildField(c,row?row[c]:'')}</div>`;
      }
      html+='</div></div>';
    }

    _formState.cols=allCols;

    // Aggiungi sezioni allegati - disponibili sia in modifica che in aggiunta
    const allegSlots = ALLEGATI_SLOTS[t] || [];
    if(allegSlots.length && Auth.can('allegati')){
      // Per nuovi record genera un ID temporaneo persistente nella sessione
      let recordId;
      if(idx !== null){
        const row = Store.getRows(t)[idx];
        if(row && !row._id){ row._id = 'm'+Date.now().toString(36)+Math.random().toString(36).slice(2,6); Store.save(t); }
        recordId = row?._id || ('new_'+Date.now());
      } else {
        // Nuovo record: usa un ID temporaneo salvato in _formState
        if(!_formState.tempId) _formState.tempId = 'tmp_'+Date.now().toString(36)+Math.random().toString(36).slice(2);
        recordId = _formState.tempId;
      }
      _formState.recordId = recordId;
      html += '<div class="form-section"><div class="form-section-title">📎 Allegati</div><div style="padding:14px;display:flex;flex-wrap:wrap;gap:10px">';
      for(const slotDef of allegSlots){
        html += `<button type="button" class="btn btn-ghost" style="font-size:13px"
          onclick="Allegati.openModal('${t}','${recordId}',{label:'${slotDef.label.replace(/'/g,"\'")}',slot:'${slotDef.slot}',single:${slotDef.single}})">
          ${slotDef.label}</button>`;
      }
      html += '</div></div>';
    }

    document.getElementById('modal-body').innerHTML=html;
    document.getElementById('modal-footer').innerHTML=`
      <button class="btn btn-ghost" onclick="App.closeModal()">Annulla</button>
      <button class="btn btn-primary" id="btn-save-form">${idx!==null?'✓ Salva modifiche':'＋ Aggiungi'}</button>`;
    document.getElementById('btn-save-form').addEventListener('click',()=>App.saveForm());
    this.openModal();
  },

  async saveForm(){
    const {table,idx,cols}=_formState;
    if(!table||!cols||cols.length===0){
      toast('Errore interno: riprova','error');
      return;
    }
    const row={};
    const hiddenLayoutFields = (() => {
      const secs = CustomLayout.get(table) || [];
      return new Set(secs.filter(s=>s.__hidden).flatMap(s=>s.c));
    })();
    for(const c of cols){
      // Campi nascosti tramite l'editor di layout: nessun input nel form, preserva il
      // valore esistente nel record invece di sovrascriverlo con una stringa vuota.
      if(hiddenLayoutFields.has(c)){
        row[c] = idx!==null ? (Store.getRows(table)[idx]?.[c] ?? '') : '';
        continue;
      }
      // In Dipendenti, Stato Dipendente e Mansione non sono più campi editabili nel form
      // (sono mostrati in sola lettura, sincronizzati da Contratti) — al salvataggio,
      // scrivi nel record il valore REALE preso dal contratto associato (per N° Socio),
      // così la colonna nella tabella resta sempre coerente, anche se prima era vuota.
      // In Dipendenti, Stato Dipendente, Mansione, Data assunzione e Data fine rapporto non
      // sono più campi editabili nel form (sono mostrati in sola lettura, sincronizzati da
      // Contratti) — al salvataggio, scrivi nel record il valore REALE preso dal contratto
      // associato (per N° Socio), così la colonna nella tabella resta sempre coerente.
      if(table==='dipendenti' && ['Stato Dipendente','Mansione','Data assunzione','Data fine rapporto'].includes(c)){
        const nSocioEl = document.getElementById('ff_N__Socio'); // il campo N° Socio nel form, se presente
        const nSocioVal = nSocioEl ? nSocioEl.value : (idx!==null ? Store.getRows(table)[idx]?.['N° Socio'] : '');
        const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
        const contrattoRow = nSocioVal ? Store.getRows('contratti').find(cr=>
          normalize(cr['Id Dipendente (N° Socio)']) === normalize(nSocioVal)
        ) : null;
        const fallback = idx!==null ? (Store.getRows(table)[idx]?.[c] || '') : '';
        // "Data assunzione" in Contratti può essere scritta come "Data Assunzione" (maiuscola)
        const contrattoVal = c==='Data assunzione'
          ? (contrattoRow?.['Data Assunzione'] || contrattoRow?.['Data assunzione'])
          : contrattoRow?.[c];
        row[c] = contrattoVal || fallback;
        continue;
      }
      try{
        const def=FIELDS[c];
        if(def?.type==='radio'){
          const el=document.querySelector('input[name="ff_'+c.replace(/[^a-zA-Z0-9]/g,'_')+'"]:checked');
          row[c]=el?el.value:'';
        } else if(def?.type==='date'){
          const el=document.getElementById('ff_'+c.replace(/[^a-zA-Z0-9]/g,'_'));
          if(el&&el.value){
            const p=el.value.split('-');
            row[c]=p.length===3?p[2]+'-'+p[1]+'-'+p[0]:el.value;
          } else { row[c]=''; }
        } else {
          const el=document.getElementById('ff_'+c.replace(/[^a-zA-Z0-9]/g,'_'));
          row[c]=el?el.value:'';
        }
      } catch(e){ row[c]=''; }
    }
    // Validazione campi obbligatori
    const requiredFields = REQUIRED_FIELDS[table] || [];
    if(requiredFields.length){
      const missing = requiredFields.filter(f => {
        const v = String(row[f]||'').trim();
        return !v || v === '-- seleziona --';
      });
      if(missing.length){
        const labels = missing.map(f=>fieldLabel(table,f)).join(', ');
        toast(`⚠️ Campi obbligatori mancanti: ${labels}`, 'error');
        return;
      }
    }

    // Controllo unicità N° Socio
    const nSocioFields = { dipendenti:'N° Socio', contratti:'Id Dipendente (N° Socio)', formazione:'Id Dipendente (N° Socio)', sorveglianza:'Id Dipendente (N° Socio)' };
    const nSocioField = nSocioFields[table];
    if(nSocioField && row[nSocioField] && table === 'dipendenti'){
      const nSocioVal = String(row[nSocioField]).trim().toUpperCase();
      const duplicate = Store.getRows('dipendenti').find((r,i)=>{
        if(idx!==null && i===idx) return false;
        return String(r['N° Socio']||'').trim().toUpperCase() === nSocioVal;
      });
      if(duplicate){
        toast(`⚠️ N° Socio "${row[nSocioField]}" già esistente (${duplicate['Cognome']||''} ${duplicate['Nome']||''}) — usa un numero diverso`, 'error');
        return;
      }
    }
    try{
      if(idx!==null){
        Store.updateRow(table,idx,row);
        toast('Record aggiornato ✓');
      } else {
        Store.addRow(table,row);
        const newRow = Store.getRows(table)[Store.getRows(table).length-1];
        if(_formState.tempId && newRow?._id){
          await Allegati.renameTempFiles(_formState.tempId, newRow._id);
        }
        this.createRelatedRows(table, newRow);
        toast('Record aggiunto ✓');
      }
      // Avviso (non bloccante) se il Codice Fiscale è già presente in un altro dipendente
      if(table === 'dipendenti' && row['Codice Fiscale'] && row['Codice Fiscale'].trim()){
        const cfVal = String(row['Codice Fiscale']).trim().toUpperCase();
        const currentIdx = idx !== null ? idx : Store.getRows('dipendenti').length - 1;
        const duplicate = Store.getRows('dipendenti').find((r,i)=>{
          if(i === currentIdx) return false;
          return String(r['Codice Fiscale']||'').trim().toUpperCase() === cfVal;
        });
        if(duplicate){
          setTimeout(()=>{
            toast(`⚠️ Attenzione: Codice Fiscale già presente per ${duplicate['Cognome']||''} ${duplicate['Nome']||''} (${duplicate['Azienda']||''})`, 'error');
          }, 800);
        }
      }
      this.closeModal();
      const b=document.getElementById('badge-'+table);
      if(b) b.textContent=Store.getRows(table).length;
      this.renderTable(table);
    } catch(e){
      console.error('Errore saveForm:',e);
      toast('Errore salvataggio: '+e.message,'error');
    }
  },

  confirmDelete(t,idx){
    const row=Store.getRows(t)[idx];
    const name=Object.values(row).find(v=>v&&String(v).trim()&&v!=='_id')||'questo record';

    // Per Dipendenti: conta quanti record collegati verrebbero eliminati a cascata
    // in Contratti, Formazione, Sorveglianza (stesso N° Socio), per avvisare l'utente.
    let cascadeMsg = '';
    if(t==='dipendenti'){
      const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
      const nSocioNorm = normalize(row['N° Socio']);
      if(nSocioNorm){
        const counts = ['contratti','formazione','sorveglianza'].map(tt=>{
          const n = Store.getRows(tt).filter(r=>normalize(r['Id Dipendente (N° Socio)'])===nSocioNorm).length;
          return {tt, n};
        }).filter(c=>c.n>0);
        if(counts.length){
          const labels = {contratti:'Contratti', formazione:'Formazione', sorveglianza:'Sorveglianza Sanitaria'};
          cascadeMsg = ' Verranno eliminati anche ' + counts.map(c=>`${c.n} record in ${labels[c.tt]}`).join(', ') + '.';
        }
      }
    }

    document.getElementById('confirm-title').textContent='Elimina record';
    document.getElementById('confirm-msg').textContent=`Eliminare "${String(name).slice(0,70)}"? Operazione non reversibile.${cascadeMsg}`;
    document.getElementById('confirm-ok').onclick=()=>{
      // Cascata: se elimino un dipendente, elimino anche i record collegati nelle altre tabelle
      if(t==='dipendenti'){
        const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
        const nSocioNorm = normalize(row['N° Socio']);
        if(nSocioNorm){
          ['contratti','formazione','sorveglianza'].forEach(tt=>{
            const rows = Store.getRows(tt);
            const toRemove = [];
            rows.forEach((r,i)=>{ if(normalize(r['Id Dipendente (N° Socio)'])===nSocioNorm) toRemove.push(i); });
            // Rimuove dal fondo per non sballare gli indici durante lo splice
            toRemove.sort((a,b)=>b-a).forEach(i=>Store.deleteRow(tt,i));
            const b=document.getElementById('badge-'+tt); if(b) b.textContent=Store.getRows(tt).length;
            if(this.table===tt) this.renderTable(tt);
          });
        }
      }
      Store.deleteRow(t,idx);
      toast('Record eliminato','error');
      const b=document.getElementById('badge-'+t);if(b)b.textContent=Store.getRows(t).length;
      this.closeConfirm();
      this.renderTable(t);
    };
    document.getElementById('confirm-overlay').classList.add('open');
  },

  // ── UTENTI ─────────────────────────────────────────────────────────────────
  renderUsers(){
    document.getElementById('content').innerHTML=
      '<div class="table-wrap"><div class="table-scroll"><table>'+
      '<thead><tr><th>Username</th><th>Nome</th><th>Ruolo</th><th>Permessi attivi</th><th>Azioni</th></tr></thead><tbody>'+
      Auth.getUsers().map((u,i)=>{
        const perms=u.permissions||ROLE_DEFAULTS[u.role]||[];
        const labels=perms.map(p=>ALL_PERMISSIONS[p]?.label||p).join(' · ');
        return '<tr>'+
          '<td>'+esc(u.username)+'</td><td>'+esc(u.nome)+'</td>'+
          '<td><span class="pill '+(u.role==='admin'?'pill-red':u.role==='editor'?'pill-blue':'pill-gray')+'">'+u.role+'</span></td>'+
          '<td style="font-size:11px;color:var(--text3);white-space:normal;line-height:1.5;max-width:250px">'+esc(labels)+'</td>'+
          '<td><div class="td-actions">'+
          '<button class="icon-btn" onclick="App.openEditUser('+i+')">✎</button>'+
          '<button class="icon-btn danger" onclick="App.confirmDeleteUser('+i+')">✕</button>'+
          '</div></td></tr>';
      }).join('')+
      '</tbody></table></div></div>';
  },
  openAddUser(){ this._openUserForm(null,null); },
  openEditUser(i){ this._openUserForm(Auth.getUsers()[i],i); },
  _openUserForm(u,idx){
    document.getElementById('modal-title').textContent=u?'Modifica Utente':'Nuovo Utente';
    const curPerms=u?.permissions||ROLE_DEFAULTS[u?.role||'viewer']||[];
    const curHidden=u?.hiddenCompanies||[];
    const permsHtml=Object.entries(ALL_PERMISSIONS).map(([key,def])=>
      '<label class="perm-item">'+
      '<input type="checkbox" name="perm_chk" value="'+key+'" '+(curPerms.includes(key)?'checked':'')+'/> '+
      '<span class="perm-label"><strong>'+esc(def.label)+'</strong> — <small>'+esc(def.desc)+'</small></span></label>'
    ).join('');
    const companiesHtml = COMPANIES.map(({value,short})=>
      '<label class="perm-item">'+
      '<input type="checkbox" name="hidden_co" value="'+esc(short)+'" '+(curHidden.includes(short)?'checked':'')+'/> '+
      '<span class="perm-label"><strong>'+esc(short)+'</strong> — <small>'+esc(value)+'</small></span></label>'
    ).join('');
    document.getElementById('modal-body').innerHTML=
      '<div class="form-grid" style="padding:0;margin-bottom:16px">'+
      '<div class="form-group"><label class="field-label">Username</label><input type="text" id="u_un" value="'+esc(u?.username||'')+'"/></div>'+
      '<div class="form-group"><label class="field-label">Nome</label><input type="text" id="u_no" value="'+esc(u?.nome||'')+'"/></div>'+
      '<div class="form-group"><label class="field-label">Password</label><input type="password" id="u_pw" placeholder="'+(u?'Lascia vuoto per non cambiare':'Nuova password')+'"/></div>'+
      '<div class="form-group"><label class="field-label">Ruolo base</label>'+
      '<select id="u_ro" onchange="App.resetPermsToRole()">'+
      '<option value="viewer"'+(u?.role==='viewer'?' selected':'')+'>viewer – solo lettura</option>'+
      '<option value="editor"'+(u?.role==='editor'?' selected':'')+'>editor – modifica</option>'+
      '<option value="admin"'+(u?.role==='admin'?' selected':'')+'>admin – completo</option>'+
      '</select></div></div>'+
      '<div class="form-section">'+
      '<div class="form-section-title" style="display:flex;justify-content:space-between;align-items:center">'+
      '🔐 Permessi personalizzati'+
      '<button type="button" class="btn btn-ghost" style="font-size:11px;padding:3px 10px" onclick="App.resetPermsToRole()">↺ Ripristina dal ruolo</button></div>'+
      '<div class="perm-grid" id="perm-grid">'+permsHtml+'</div></div>'+
      '<div class="form-section" style="margin-top:16px">'+
      '<div class="form-section-title">🏢 Società nascoste</div>'+
      '<p style="font-size:12px;color:var(--text3);margin-bottom:8px">Le società selezionate non saranno visibili a questo utente in nessuna tabella.</p>'+
      '<div class="perm-grid" id="hidden-co-grid">'+companiesHtml+'</div></div>';
    document.getElementById('modal-footer').innerHTML=
      '<button class="btn btn-ghost" onclick="App.closeModal()">Annulla</button>'+
      '<button class="btn btn-primary" id="btn-save-user">Salva</button>';
    document.getElementById('btn-save-user').addEventListener('click',()=>{
      const un=document.getElementById('u_un').value.trim();
      const no=document.getElementById('u_no').value.trim();
      const pw=document.getElementById('u_pw').value;
      const ro=document.getElementById('u_ro').value;
      if(!un||!no){toast('Compila tutti i campi','error');return;}
      const perms=this.getSelectedPerms();
      const hiddenCo=[...document.querySelectorAll('#hidden-co-grid input[type=checkbox]:checked')].map(cb=>cb.value);
      const users=Auth.getUsers();
      if(idx===null){if(!pw){toast('Inserisci una password','error');return;}users.push({username:un,nome:no,password:pw,role:ro,permissions:perms,hiddenCompanies:hiddenCo});}
      else{users[idx]={username:un,nome:no,role:ro,password:pw||users[idx].password,permissions:perms,hiddenCompanies:hiddenCo};}
      Auth.saveUsers(users);toast('Utente salvato');this.closeModal();this.renderUsers();
    });
    this.openModal();
  },
  resetPermsToRole(){
    const role=document.getElementById('u_ro')?.value||'viewer';
    const defs=ROLE_DEFAULTS[role]||[];
    document.querySelectorAll('#perm-grid input[type=checkbox]').forEach(cb=>{cb.checked=defs.includes(cb.value);});
  },
  getSelectedPerms(){
    return[...document.querySelectorAll('#perm-grid input[type=checkbox]:checked')].map(cb=>cb.value);
  },
    confirmDeleteUser(i){
    const u=Auth.getUsers()[i];
    document.getElementById('confirm-title').textContent='Elimina Utente';
    document.getElementById('confirm-msg').textContent=`Eliminare l'utente "${u.username}"?`;
    document.getElementById('confirm-ok').onclick=()=>{
      const us=Auth.getUsers();us.splice(i,1);Auth.saveUsers(us);
      toast('Utente eliminato','error');this.closeConfirm();this.renderUsers();
    };
    document.getElementById('confirm-overlay').classList.add('open');
  },

  // ── DASHBOARD INTERACTIVITY ───────────────────────────────────────────────────
  dashFilterEl(el){
    const t=el.dataset.table, c=el.dataset.col, v=el.dataset.val;
    this.dashFilter(t,c,v);
  },
  dashFilter(table, col, val){
    this.show(table);
    // apply filter
    setTimeout(()=>{
      this.filter=val.toLowerCase();
      document.getElementById('search-input').value=val;
      this.renderTable(table);
    },50);
  },

  dashDetail(type){
    if(type==='scadenze'){
      // Show modal with all sorveglianza expiring in 90 days
      const oggi=new Date(), lim=new Date(); lim.setDate(oggi.getDate()+90);
      const rows=Store.getRows('sorveglianza').filter(r=>{
        const s=r['Scadenza Idoneità']; if(!s)return false;
        const p=s.split(/[\/\-]/);
        if(p.length!==3)return false;
        const d=p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);
        return !isNaN(d)&&d>=oggi&&d<=lim;
      });
      rows.sort((a,b)=>{
        const da=a['Scadenza Idoneità']||'',db=b['Scadenza Idoneità']||'';
        return da.localeCompare(db);
      });
      document.getElementById('modal-title').textContent='⚠ Scadenze Sorveglianza — prossimi 90 giorni';
      let html='<div class="table-scroll"><table><thead><tr><th>N° Socio</th><th>Azienda</th><th>Cognome</th><th>Nome</th><th>Scadenza Idoneità</th><th>Stato</th></tr></thead><tbody>';
      if(!rows.length){html+='<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text3)">Nessuna scadenza nei prossimi 90 giorni 🎉</td></tr>';}
      else{
        rows.forEach((r,i)=>{
          const oi=Store.getRows('sorveglianza').indexOf(r);
          html+=`<tr style="cursor:pointer" onclick="App.closeModal();App.openView('sorveglianza',${oi})">
            <td>${esc(r['Id Dipendente (N° Socio)']||'')}</td>
            <td>${esc(r['Azienda']||'')}</td>
            <td>${esc(r['Cognome']||'')}</td>
            <td>${esc(r['Nome']||'')}</td>
            <td style="font-weight:700;color:var(--warn)">${esc(r['Scadenza Idoneità']||'')}</td>
            <td>${pill(r['Stato idoneità']||'')}</td>
          </tr>`;
        });
      }
      html+='</tbody></table></div>';
      document.getElementById('modal-body').innerHTML=html;
      document.getElementById('modal-footer').innerHTML=
        `<button class="btn btn-ghost" onclick="App.printScadenze('sorveglianza')">🖨 Stampa lista</button>`+
        `<button class="btn btn-ghost" onclick="App.show('sorveglianza')">Vai alla tabella</button>`+
        `<button class="btn btn-primary" onclick="App.closeModal()">Chiudi</button>`;
      this.openModal();
    } else if(type==='permessi'){
      const oggi=new Date(), lim=new Date(); lim.setDate(oggi.getDate()+90);
      const rows=Store.getRows('dipendenti').filter(r=>{
        const s=r['Data scadenza Permesso Soggiorno']; if(!s)return false;
        const p=s.split(/[\/\-]/);
        if(p.length!==3)return false;
        const d=p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);
        return !isNaN(d)&&d>=oggi&&d<=lim;
      });
      rows.sort((a,b)=>(a['Data scadenza Permesso Soggiorno']||'').localeCompare(b['Data scadenza Permesso Soggiorno']||''));
      document.getElementById('modal-title').textContent='🌍 Scadenze Permesso di Soggiorno — prossimi 90 giorni';
      let html='<div class="table-scroll"><table><thead><tr><th>N° Socio</th><th>Azienda</th><th>Cognome</th><th>Nome</th><th>Tipo Permesso</th><th>Scadenza</th></tr></thead><tbody>';
      if(!rows.length){
        html+='<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text3)">Nessun permesso in scadenza nei prossimi 90 giorni 🎉</td></tr>';
      } else {
        rows.forEach(r=>{
          const oi=Store.getRows('dipendenti').indexOf(r);
          const scad=r['Data scadenza Permesso Soggiorno']||'';
          const lim30=new Date(); lim30.setDate(new Date().getDate()+30);
          const pts=scad.split(/[\/\-]/);
          const d=pts.length===3?(pts[0].length===4?new Date(pts[0]+'-'+pts[1]+'-'+pts[2]):new Date(pts[2]+'-'+pts[1]+'-'+pts[0])):null;
          const urgente=d&&d<=lim30;
          html+=`<tr style="cursor:pointer" onclick="App.closeModal();App.openView('dipendenti',${oi})">
            <td>${esc(r['N° Socio']||'')}</td>
            <td>${esc(r['Azienda']||'')}</td>
            <td>${esc(r['Cognome']||'')}</td>
            <td>${esc(r['Nome']||'')}</td>
            <td>${esc(r['Tipo permesso']||'')}</td>
            <td style="font-weight:700;color:${urgente?'var(--danger)':'var(--warn)'}">${esc(scad)}</td>
          </tr>`;
        });
      }
      html+='</tbody></table></div>';
      document.getElementById('modal-body').innerHTML=html;
      document.getElementById('modal-footer').innerHTML=
        `<button class="btn btn-ghost" onclick="App.printScadenze('permessi')">🖨 Stampa lista</button>`+
        `<button class="btn btn-ghost" onclick="App.show('dipendenti')">Vai ai Dipendenti</button>`+
        `<button class="btn btn-primary" onclick="App.closeModal()">Chiudi</button>`;
      this.openModal();
    } else if(type==='tutti_permessi'){
      // Tutti i dipendenti con permesso di soggiorno
      const tutti=Store.getRows('dipendenti').filter(r=>{
        const tp=r['Tipo permesso']; return tp&&tp.trim()&&tp!=='nan';
      });
      const oggi2=new Date(), lim90=new Date(); lim90.setDate(oggi2.getDate()+90);
      function parseDate(s){
        if(!s)return null;
        const p=s.split(/[\/\-]/);
        if(p.length!==3)return null;
        return p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);
      }
      tutti.sort((a,b)=>{
        const da=parseDate(a['Data scadenza Permesso Soggiorno']),db=parseDate(b['Data scadenza Permesso Soggiorno']);
        if(da&&db)return da-db;
        if(da)return -1; if(db)return 1;
        return 0;
      });
      document.getElementById('modal-title').textContent='🌍 Tutti i Permessi di Soggiorno ('+tutti.length+')';
      let html='<div class="table-scroll"><table><thead><tr><th>N° Socio</th><th>Azienda</th><th>Cognome</th><th>Nome</th><th>Tipo Permesso</th><th>Scadenza</th><th>Stato</th></tr></thead><tbody>';
      tutti.forEach(r=>{
        const oi=Store.getRows('dipendenti').indexOf(r);
        const scad=r['Data scadenza Permesso Soggiorno']||'';
        const d=parseDate(scad);
        const scaduto=d&&d<oggi2;
        const urgente=d&&d>=oggi2&&d<=lim90;
        const stato=scaduto?'<span class="pill pill-red">SCADUTO</span>':urgente?'<span class="pill pill-yellow">IN SCADENZA</span>':'<span class="pill pill-green">VALIDO</span>';
        html+=`<tr style="cursor:pointer" onclick="App.closeModal();App.openView('dipendenti',${oi})">
          <td>${esc(r['N° Socio']||'')}</td>
          <td>${esc(r['Azienda']||'')}</td>
          <td>${esc(r['Cognome']||'')}</td>
          <td>${esc(r['Nome']||'')}</td>
          <td>${esc(r['Tipo permesso']||'')}</td>
          <td style="font-weight:700;color:${scaduto?'var(--danger)':urgente?'var(--warn)':'var(--success)'}">${esc(scad)}</td>
          <td>${stato}</td>
        </tr>`;
      });
      html+='</tbody></table></div>';
      document.getElementById('modal-body').innerHTML=html;
      document.getElementById('modal-footer').innerHTML=
        `<button class="btn btn-ghost" onclick="App.printScadenze('permessi_tutti')">🖨 Stampa lista</button>`+
        `<button class="btn btn-ghost" onclick="App.show('dipendenti')">Vai ai Dipendenti</button>`+
        `<button class="btn btn-primary" onclick="App.closeModal()">Chiudi</button>`;
      this.openModal();
    }
  },

  // ── STAMPA SCADENZE ─────────────────────────────────────────────────────────
  printScadenze(tipo){
    const oggi=new Date(), lim90=new Date(); lim90.setDate(oggi.getDate()+90);
    const oggiStr=oggi.toLocaleDateString('it-IT');
    function parseDate(s){
      if(!s)return null;
      const p=s.split(/[\/\-]/);
      if(p.length!==3)return null;
      return p[0].length===4?new Date(p[0]+'-'+p[1]+'-'+p[2]):new Date(p[2]+'-'+p[1]+'-'+p[0]);
    }

    let title, rows, cols, colDefs;

    if(tipo==='sorveglianza'){
      title='Scadenze Sorveglianza Sanitaria — prossimi 90 giorni';
      rows=Store.getRows('sorveglianza').filter(r=>{
        const d=parseDate(r['Scadenza Idoneità']); return d&&d>=oggi&&d<=lim90;
      }).sort((a,b)=>(parseDate(a['Scadenza Idoneità'])||0)-(parseDate(b['Scadenza Idoneità'])||0));
      cols=['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Mansione','Data visita medica','Scadenza Idoneità','Stato idoneità','Medico'];
    } else if(tipo==='permessi'){
      title='Scadenze Permesso di Soggiorno — prossimi 90 giorni';
      rows=Store.getRows('dipendenti').filter(r=>{
        const d=parseDate(r['Data scadenza Permesso Soggiorno']); return d&&d>=oggi&&d<=lim90;
      }).sort((a,b)=>(parseDate(a['Data scadenza Permesso Soggiorno'])||0)-(parseDate(b['Data scadenza Permesso Soggiorno'])||0));
      cols=['N° Socio','Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Data scadenza Permesso Soggiorno'];
    } else if(tipo==='permessi_tutti'){
      title='Tutti i Permessi di Soggiorno';
      rows=Store.getRows('dipendenti').filter(r=>{
        const tp=r['Tipo permesso']; return tp&&tp.trim()&&tp!=='nan';
      }).sort((a,b)=>(parseDate(a['Data scadenza Permesso Soggiorno'])||0)-(parseDate(b['Data scadenza Permesso Soggiorno'])||0));
      cols=['N° Socio','Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Data scadenza Permesso Soggiorno'];
    }

    const allCols=Store.getCols(tipo==='sorveglianza'?'sorveglianza':'dipendenti');
    const printCols=cols.filter(c=>allCols.includes(c));
    const thead=printCols.map(c=>`<th>${esc(c)}</th>`).join('');
    const tbody=rows.map(r=>{
      return '<tr>'+printCols.map(c=>{
        const v=String(r[c]||'');
        // Highlight expiring dates
        const isDateCol=c.toLowerCase().includes('scadenza');
        const d=isDateCol?parseDate(v):null;
        const scaduto=d&&d<oggi;
        const urgente=d&&d>=oggi&&d<=lim90;
        const style=scaduto?'color:#dc2626;font-weight:700':urgente?'color:#d97706;font-weight:700':'';
        return `<td${style?` style="${style}"`:''}>` + esc(v) + '</td>';
      }).join('')+'</tr>';
    }).join('');

    const html=`<!DOCTYPE html>
<html lang="it"><head><meta charset="UTF-8"/>
<title>${title}</title>
<style>
  @page{size:A4 landscape;margin:8mm 8mm 10mm 8mm;}
  *{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:Arial,sans-serif;font-size:8px;color:#111;}
  .header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:8px;border-bottom:2px solid #1F4E79;padding-bottom:5px;}
  .header h1{font-size:13px;font-weight:800;color:#1F4E79;}
  .header p{font-size:8px;color:#555;}
  table{width:100%;border-collapse:collapse;table-layout:fixed;}
  th{background:#1F4E79;color:#fff;padding:4px 5px;text-align:left;font-size:7px;font-weight:700;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  td{padding:4px 5px;border-bottom:1px solid #e5e7eb;vertical-align:top;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  tr:nth-child(even) td{background:#EBF3FB;}
  .footer{margin-top:6px;font-size:7px;color:#999;display:flex;justify-content:space-between;}
  .legend{margin-top:5px;font-size:7.5px;display:flex;gap:16px;}
  .leg{display:flex;align-items:center;gap:4px;}
  .dot{width:8px;height:8px;border-radius:50%;display:inline-block;}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}thead{display:table-header-group;}tr{page-break-inside:avoid;}}
</style>
</head>
<body>
  <div class="header">
    <div><h1>${title}</h1><p>${rows.length} record</p></div>
    <p>Stampato il ${oggiStr}</p>
  </div>
  <table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>
  <div class="legend">
    <div class="leg"><div class="dot" style="background:#dc2626"></div> Scaduto</div>
    <div class="leg"><div class="dot" style="background:#d97706"></div> In scadenza entro 90gg</div>
    <div class="leg"><div class="dot" style="background:#16a34a"></div> Valido</div>
  </div>
  <div class="footer"><span>Gestionale Dipendenti</span><span>${rows.length} record — ${oggiStr}</span></div>
  <script>window.onload=function(){window.print();window.onafterprint=function(){window.close();};};<\/script>
</body></html>`;

    const w=window.open('','_blank');
    if(!w){toast('Abilita i popup per stampare','error');return;}
    w.document.write(html);
    w.document.close();
  },

  // ── STAMPA ───────────────────────────────────────────────────────────────────
  printTable(t){
    const rows = this.filtered.length ? this.filtered : Store.getRows(t);
    const meta = TABLE_META[t];
    const oggi = new Date().toLocaleDateString('it-IT');

    // Colonne da stampare per tabella (le più significative, max ~10 per stare in A4)
    const PRINT_COLS = {
      dipendenti:   ['N° Socio','Azienda','Cognome','Nome','Codice Fiscale','Mansione','Stato Dipendente','Telefono Cellulare','Email'],
      contratti:    ['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia contrattuale','Tipologia orario contrattuale','Livello','Data inizio','Data fine','Scadenza Contratto'],
      formazione:   ['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia Corso','Data Corso','Scadenza Corso','Stato Corso','Ore'],
      sorveglianza: ['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Data visita medica','Scadenza Idoneità','Stato idoneità','Medico','Analisi'],
      aziende:      ['Denominazione Ditta','Partita IVA','PEC','Email','Codice ATECO','PAT','Posizione INPS'],
    };

    // Usa solo colonne che esistono nello store
    const allCols = Store.getCols(t);
    const wantedCols = (PRINT_COLS[t] || meta.cols);
    const cols = wantedCols.filter(c => allCols.includes(c));

    // Calcola larghezza colonne in % in base alla lunghezza max dei valori
    const widths = cols.map(c => {
      const maxLen = Math.max(c.length, ...rows.slice(0,50).map(r => String(r[c]||'').length));
      return Math.min(maxLen, 20);
    });
    const totalW = widths.reduce((a,b)=>a+b,0);
    const pcts = widths.map(w => Math.max(5, Math.round(w/totalW*100)));

    const colgroup = cols.map((c,i) => `<col style="width:${pcts[i]}%"/>`).join('');
    const thead = cols.map(c => `<th>${esc(c)}</th>`).join('');
    const tbody = rows.map(r =>
      '<tr>' + cols.map(c => {
        const v = String(r[c]||'');
        return `<td>${esc(v)}</td>`;
      }).join('') + '</tr>'
    ).join('');

    const html = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8"/>
  <title>${meta.label}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm 8mm 10mm 8mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; font-size: 7.5px; color: #111; }
    .header { display:flex; justify-content:space-between; align-items:flex-end; margin-bottom:6px; border-bottom:2px solid #1F4E79; padding-bottom:5px; }
    .header h1 { font-size:13px; font-weight:800; color:#1F4E79; }
    .header p  { font-size:8px; color:#555; }
    table { width:100%; border-collapse:collapse; table-layout:fixed; }
    th { background:#1F4E79; color:#fff; padding:4px 4px; text-align:left; font-size:7px; font-weight:700; text-transform:uppercase; letter-spacing:.03em; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
    td { padding:3px 4px; border-bottom:1px solid #e5e7eb; vertical-align:top; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    tr:nth-child(even) td { background:#EBF3FB; }
    .footer { margin-top:5px; font-size:7px; color:#999; display:flex; justify-content:space-between; }
    @media print {
      body { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
      thead { display:table-header-group; }
      tr { page-break-inside:avoid; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${meta.label}</h1>
      <p>${rows.length} record${this.filter ? ' · filtrati per: "'+this.filter+'"' : ''}</p>
    </div>
    <p>Stampato il ${oggi}</p>
  </div>
  <table>
    <colgroup>${colgroup}</colgroup>
    <thead><tr>${thead}</tr></thead>
    <tbody>${tbody}</tbody>
  </table>
  <div class="footer">
    <span>Gestionale Dipendenti</span>
    <span>${rows.length} record — ${oggi}</span>
  </div>
  <script>window.onload=function(){window.print();window.onafterprint=function(){window.close();};};<\/script>
</body>
</html>`;

    const w = window.open('', '_blank');
    if(!w){ toast('Abilita i popup per stampare','error'); return; }
    w.document.write(html);
    w.document.close();
  },

    // ── SINCRONIZZAZIONE TABELLE COLLEGATE ───────────────────────────────────────

  // Campi da copiare da dipendenti alle tabelle collegate. Scritti in lowercase: la
  // funzione che li usa (createRelatedRows) li applicherà cercando la chiave reale
  // (case-insensitive) in ciascuna tabella di destinazione.
  _dipFields(dip){
    return {
      'id dipendente (n° socio)': dip['N° Socio']||'',
      'cognome':                  dip['Cognome']||'',
      'nome':                     dip['Nome']||'',
      'azienda':                  dip['Azienda']||'',
      'mansione':                 dip['Mansione']||'',
      'stato dipendente':         dip['Stato Dipendente']||'',
      'appalto / sede di lavoro': dip['Appalto / sede di lavoro']||'',
      'data assunzione':          dip['Data assunzione']||'',
      'codice fiscale':           dip['Codice Fiscale']||'',
      'data di nascita':          dip['Data di Nascita']||'',
      'luogo di nascita':         dip['Luogo di Nascita']||'',
    };
  },

  // Quando si aggiunge un dipendente → crea riga vuota in contratti, formazione, sorveglianza
  createRelatedRows(table, newRow){
    if(table !== 'dipendenti') return;
    const shared = this._dipFields(newRow);
    const sid = newRow['N° Socio']||'';
    if(!sid) return;

    const targets = ['contratti','formazione','sorveglianza'];
    for(const t of targets){
      const cols = Store.getCols(t);
      const row = {};
      cols.forEach(c => {
        const val = shared[c.toLowerCase().trim()];
        row[c] = val !== undefined ? val : '';
      });
      Store.addRow(t, row);
      const b = document.getElementById('badge-'+t);
      if(b) b.textContent = Store.getRows(t).length;
    }
    toast('Riga creata automaticamente in Contratti, Formazione e Sorveglianza ✓');
  },

  // Quando si modifica un dipendente → aggiorna i campi condivisi nelle righe collegate
  syncRelatedTables(table, updatedRow, idx){
    if(table !== 'dipendenti') return;
    const sid = updatedRow['N° Socio']||'';
    if(!sid) return;
    const shared = this._dipFields(updatedRow);
    const targets = ['contratti','formazione','sorveglianza'];
    let updated = 0;
    for(const t of targets){
      const rows = Store.getRows(t);
      rows.forEach((r, i) => {
        if((r['Id Dipendente (N° Socio)']||'').trim() === sid.trim()){
          const newR = {...r};
          Object.entries(shared).forEach(([k,v]) => {
            if(k in newR) newR[k] = v;
          });
          Store.updateRow(t, i, newR);
          updated++;
        }
      });
      const b = document.getElementById('badge-'+t);
      if(b) b.textContent = Store.getRows(t).length;
    }
    if(updated > 0) toast(`Aggiornate ${updated} righe collegate ✓`);
  },

    // ── EXPORT XLSX ─────────────────────────────────────────────────────────────
  exportXLSX(t){
    const rows=this.filtered.length?this.filtered:Store.getRows(t);
    const cols=Store.getCols(t).filter(c=>c&&c!=='_id');
    const meta=TABLE_META[t];
    // Build array of arrays: header + data rows
    const data=[cols];
    rows.forEach(r=>data.push(cols.map(c=>r[c]||'')));
    const ws=XLSX.utils.aoa_to_sheet(data);
    // Column widths
    ws['!cols']=cols.map(c=>({wch:Math.max(c.length,12)}));
    // Freeze top row
    ws['!freeze']={xSplit:0,ySplit:1};
    const wb=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb,ws,meta.label.slice(0,31));
    XLSX.writeFile(wb,meta.label.replace(/[^a-zA-Z0-9]/g,'_')+'_'+new Date().toISOString().slice(0,10)+'.xlsx');
    toast('Export Excel completato ✓');
  },

  // ── ESPORTA GESTIONALE COMPLETO ─────────────────────────────────────────────
  async exportGestionale(){
    const base = typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : '';

    if(base){
      // NAS: scarica ZIP con dati + PDF allegati
      try{
        toast('Preparazione backup in corso...');
        const url = base + '/backup/export';
        const a = document.createElement('a');
        a.href = url;
        a.download = 'gestionale_backup_'+new Date().toISOString().slice(0,10)+'.zip';
        a.click();
        toast('Backup ZIP scaricato (dati + allegati PDF) ✓');
      }catch(e){
        toast('Errore backup NAS: '+e.message,'error');
      }
      return;
    }

    // Modalità locale: esporta solo Excel (no PDF in localStorage)
    const tables = [
      { key:'dipendenti',   label:'Anagrafica Dipendente' },
      { key:'contratti',    label:'Contratti di Lavoro' },
      { key:'formazione',   label:'Formazione' },
      { key:'sorveglianza', label:'Sorveglianza Sanitaria' },
      { key:'aziende',      label:'Anagrafica Azienda' },
    ];
    const wb = XLSX.utils.book_new();
    for(const t of tables){
      const rows = Store.getRows(t.key);
      const cols = Store.getCols(t.key).filter(c => c && c !== '_id');
      const data = [cols];
      rows.forEach(r => data.push(cols.map(c => r[c]||'')));
      const ws = XLSX.utils.aoa_to_sheet(data);
      ws['!cols'] = cols.map(c => ({ wch: Math.max(c.length, 12) }));
      ws['!freeze'] = { xSplit:0, ySplit:1 };
      XLSX.utils.book_append_sheet(wb, ws, t.label.slice(0,31));
    }
    const today = new Date().toISOString().slice(0,10);
    XLSX.writeFile(wb, `Gestionale_Dipendenti_backup_${today}.xlsx`);
    toast('Backup Excel scaricato ✓');
  },

  // ── IMPORTA GESTIONALE (ZIP con PDF o XLSX) ─────────────────────────────────
  async cleanupEmptyAttachments(){
    const base = typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : '';
    if(!base){ toast('Funzione disponibile solo con NAS configurato','error'); return; }
    if(!confirm('Rimuovere tutti gli allegati PDF da 0 byte (rotti) e i PDF duplicati (mantenendo solo la copia più recente di ognuno)? Questa operazione non è reversibile.')) return;
    try{
      const r = await fetch(`${base}/files/cleanup-empty`, { method:'DELETE' });
      const data = await r.json();
      if(r.ok){
        const parts = [];
        if(data.removedEmpty) parts.push(`${data.removedEmpty} file vuoti`);
        if(data.removedDup) parts.push(`${data.removedDup} duplicati`);
        toast(parts.length ? `Pulizia completata: rimossi ${parts.join(' e ')}` : 'Pulizia completata: nessun file da rimuovere');
      } else {
        toast('Errore pulizia: '+(data.error||'sconosciuto'),'error');
      }
    }catch(e){
      toast('Errore pulizia: '+e.message,'error');
    }
  },

  // ── Editor Colonne Elenco (solo admin) ─────────────────────────────────────
  openColsEditor(t){
    if(App._colsEditorOpening) return;
    App._colsEditorOpening = true;
    setTimeout(()=>{ App._colsEditorOpening = false; }, 500);
    console.log('openColsEditor chiamato per:', t);
    if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
    const rawCols = Store.getCols(t);
    console.log('rawCols:', rawCols?.length, typeof rawCols?.[0]);
    const all = rawCols.map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(c=>c&&!SKIP.has(c)&&c!=='_id');
    console.log('all cols:', all.length);
    const virtualCols = t==='contratti' ? ['__proroga_max'] : [];
    const allWithVirtual = [...all, ...virtualCols];
    console.log('allWithVirtual:', allWithVirtual.length);
    const defaultCols = TABLE_META[t].cols.filter(c=>allWithVirtual.includes(c)||c==='__proroga_max');
    console.log('defaultCols:', defaultCols);
    const current = CustomCols.get(t, null) || defaultCols;
    console.log('current:', current);
    const active = current.filter(c=>allWithVirtual.includes(c));
    console.log('active:', active);
    const available = allWithVirtual.filter(c=>!active.includes(c));
    console.log('available:', available.length);
    console.log('step 1: labelOf');
    const labelOf = c => c==='__proroga_max' ? 'Proroga (data più futura)' : c;
    console.log('step 2: assegno _colsEditState');
    App._colsEditState = { t, active, available };
    console.log('step 3: chiamo _colsOpenModal, esiste?', typeof App._colsOpenModal);
    App._colsOpenModal(t);
    console.log('step 4: dopo _colsOpenModal');
  },

  _colsOpenModal(t){
    const s = App._colsEditState;
    const lbl = c => c==='__proroga_max' ? 'Proroga (data più futura)' : c;
    document.getElementById('modal-title').textContent = '⚙ Colonne Elenco — ' + TABLE_META[t].label;
    const body = document.getElementById('modal-body');
    body.innerHTML = '';
    const intro = document.createElement('p');
    intro.style.cssText = 'color:var(--text3);font-size:13px;margin-bottom:12px';
    intro.textContent = 'Trascina per riordinare · Clicca ✕ per nascondere · Clicca ＋ per aggiungere';
    body.appendChild(intro);
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:16px';
    const lDiv = document.createElement('div');
    const lTitle = document.createElement('div');
    lTitle.style.cssText = 'font-weight:600;font-size:13px;margin-bottom:8px;color:var(--accent)';
    lTitle.textContent = 'Colonne visibili';
    lDiv.appendChild(lTitle);
    const activeEl = document.createElement('div');
    activeEl.id = 'cols-active';
    activeEl.style.cssText = 'min-height:80px;border:1px solid var(--border);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:4px';
    App._colsBuildActive(t, activeEl);
    lDiv.appendChild(activeEl);
    grid.appendChild(lDiv);
    const rDiv = document.createElement('div');
    const rTitle = document.createElement('div');
    rTitle.style.cssText = 'font-weight:600;font-size:13px;margin-bottom:8px;color:var(--text3)';
    rTitle.textContent = 'Colonne disponibili';
    rDiv.appendChild(rTitle);
    const availEl = document.createElement('div');
    availEl.id = 'cols-avail';
    availEl.style.cssText = 'min-height:80px;border:1px dashed var(--border);border-radius:8px;padding:8px;max-height:320px;overflow-y:auto';
    App._colsBuildAvail(t, availEl);
    rDiv.appendChild(availEl);
    grid.appendChild(rDiv);
    body.appendChild(grid);
    const footer = document.getElementById('modal-footer');
    footer.innerHTML = '';
    const bReset = document.createElement('button'); bReset.className='btn btn-ghost'; bReset.textContent='↺ Ripristina default'; bReset.onclick=()=>App._colsReset(t);
    const bCancel = document.createElement('button'); bCancel.className='btn btn-ghost'; bCancel.textContent='Annulla'; bCancel.onclick=(e)=>App.closeModal(e);
    const bSave = document.createElement('button'); bSave.className='btn btn-primary'; bSave.textContent='💾 Salva'; bSave.onclick=()=>App._colsSave(t);
    footer.appendChild(bReset); footer.appendChild(bCancel); footer.appendChild(bSave);
    document.getElementById('modal-overlay').classList.add('open');
  },

  _colsBuildActive(t, container){
    const s = App._colsEditState;
    const lbl = c => c==='__proroga_max' ? 'Proroga (data più futura)' : c;
    container.innerHTML = '';
    s.active.forEach((c,i)=>{
      const row = document.createElement('div');
      row.className='cols-editor-row'; row.draggable=true;
      row.ondragstart=(e)=>{ App._colsDragSrc=i; e.dataTransfer.effectAllowed='move'; };
      row.ondragover=(e)=>e.preventDefault();
      row.ondrop=(e)=>{ e.preventDefault(); App._colsDropIdx(i,t); };
      const handle=document.createElement('span'); handle.style.cssText='cursor:grab;color:var(--text3);margin-right:8px'; handle.textContent='⠿';
      const label=document.createElement('span'); label.style.cssText='flex:1;font-size:13px'; label.textContent=lbl(c);
      const btn=document.createElement('button'); btn.style.cssText='background:none;border:none;cursor:pointer;color:var(--danger);font-size:16px'; btn.title='Rimuovi'; btn.textContent='✕'; btn.onclick=()=>App._colsRemoveIdx(i,t);
      row.appendChild(handle); row.appendChild(label); row.appendChild(btn); container.appendChild(row);
    });
  },

  _colsBuildAvail(t, container){
    const s = App._colsEditState;
    const lbl = c => c==='__proroga_max' ? 'Proroga (data più futura)' : c;
    container.innerHTML = '';
    if(!s.available.length){
      const p=document.createElement('p'); p.style.cssText='color:var(--text3);font-size:13px;padding:8px'; p.textContent='Tutte le colonne sono già visibili'; container.appendChild(p); return;
    }
    s.available.forEach(c=>{
      const row=document.createElement('div');
      row.style.cssText='padding:6px 10px;cursor:pointer;border-radius:6px;font-size:13px;display:flex;align-items:center;gap:8px';
      row.onmouseover=()=>row.style.background='var(--hover)'; row.onmouseout=()=>row.style.background='';
      row.onclick=()=>App._colsAddItem(c,t);
      const plus=document.createElement('span'); plus.style.color='var(--accent)'; plus.textContent='＋';
      const label=document.createElement('span'); label.textContent=lbl(c);
      row.appendChild(plus); row.appendChild(label); container.appendChild(row);
    });
  },


  _colsDragSrc: null,
  _colsDragStart(e, i){ App._colsDragSrc = i; e.dataTransfer.effectAllowed='move'; },
  _colsDropIdx(targetIdx, t){
    const src = App._colsDragSrc;
    if(src===null||src===targetIdx) return;
    const s = App._colsEditState;
    const moved = s.active.splice(src,1)[0];
    s.active.splice(targetIdx,0,moved);
    App._colsBuildActive(t, document.getElementById('cols-active'));
  },
  _colsRemoveIdx(i, t){
    const s = App._colsEditState;
    const removed = s.active.splice(i,1)[0];
    s.available.push(removed);
    App._colsBuildActive(t, document.getElementById('cols-active'));
    App._colsBuildAvail(t, document.getElementById('cols-avail'));
  },
  _colsAddItem(c, t){
    const s = App._colsEditState;
    const idx = s.available.indexOf(c);
    if(idx===-1) return;
    s.available.splice(idx,1);
    s.active.push(c);
    App._colsBuildActive(t, document.getElementById('cols-active'));
    App._colsBuildAvail(t, document.getElementById('cols-avail'));
  },
  async _colsSave(t){
    const cols = App._colsEditState.active;
    if(!cols.length){ toast('Seleziona almeno una colonna','error'); return; }
    await CustomCols.save(t, cols);
    // Se è una ricerca rapida (t inizia con qs_), riapri la ricerca
    if(t.startsWith('qs_')){
      const [,origT,searchId] = App._colsEditState.qsMeta || [];
      this.closeModal();
      if(origT && searchId) this.runQuickSearch(origT, searchId);
    } else {
      this.closeModal();
      this.renderTable(t);
    }
    toast('Colonne aggiornate ✓');
  },
  async _colsReset(t){
    if(!confirm('Ripristinare le colonne di default?')) return;
    CustomCols.reset(t);
    if(t.startsWith('qs_')){
      const [,origT,searchId] = App._colsEditState.qsMeta || [];
      this.closeModal();
      if(origT && searchId) this.runQuickSearch(origT, searchId);
    } else {
      this.closeModal();
      this.renderTable(t);
    }
    toast('Colonne ripristinate');
  },

  openColsEditorQs(t, searchId, srcTable){
    const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t]||[]);
    const s = searches.find(x=>x.id===searchId);
    if(!s) return;

    // Raccoglie colonne da TUTTE le tabelle dati, con prefisso per distinguerle
    // Le colonne della tabella sorgente non hanno prefisso; le altre hanno "[Tabella] "
    const ALL_TABLES = ['dipendenti','contratti','formazione','sorveglianza'];
    const allColsMap = {}; // colName → true (deduplicato)
    const allColsList = []; // [{col, fromTable, label}]
    const seen = new Set();

    // Prima aggiungi le colonne della tabella sorgente (senza prefisso)
    const srcRaw = Store.getCols(srcTable);
    const srcCols = srcRaw.map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(c=>c&&!SKIP.has(c)&&c!=='_id');
    srcCols.forEach(c=>{ if(!seen.has(c)){ seen.add(c); allColsList.push({col:c, fromTable:srcTable, label:c}); } });

    // Poi aggiungi le colonne delle altre tabelle con prefisso
    ALL_TABLES.filter(tb=>tb!==srcTable).forEach(tb=>{
      const raw = Store.getCols(tb);
      const cols = raw.map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(c=>c&&!SKIP.has(c)&&c!=='_id');
      const tableLabel = TABLE_META[tb]?.label || tb;
      cols.forEach(c=>{
        // Evita duplicati esatti (es. Cognome, Nome, Azienda già presenti)
        if(!seen.has(c)){
          seen.add(c);
          allColsList.push({col:c, fromTable:tb, label:`[${tableLabel}] ${c}`});
        }
      });
    });

    const allColNames = allColsList.map(x=>x.col);
    const defaultCols = (s.cols&&s.cols.length) ? s.cols.filter(c=>allColNames.includes(c)) : srcCols.slice(0,8);
    const current = getQsCustomCols(s) || defaultCols;
    const active = current.filter(c=>allColNames.includes(c));
    const availableItems = allColsList.filter(x=>!active.includes(x.col));

    // Salva la mappa col→fromTable per usarla durante il rendering dei risultati
    CustomCols._qsColTableMap = CustomCols._qsColTableMap || {};
    CustomCols._qsColTableMap[searchId] = Object.fromEntries(allColsList.map(x=>[x.col,x.fromTable]));

    App._colsEditState = { t:'qs_'+searchId, active, available: availableItems.map(x=>x.col), availableItems, qsMeta:[null,t,searchId] };

    const esc = v=>String(v||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

    document.getElementById('modal-title').textContent = `⚙ Colonne — ${s.icon||''} ${s.label}`;

    const body = document.getElementById('modal-body');
    body.innerHTML = '';
    const intro = document.createElement('p');
    intro.style.cssText = 'color:var(--text3);font-size:13px;margin-bottom:12px';
    intro.textContent = 'Trascina per riordinare · Clicca ✕ per nascondere · Clicca ＋ per aggiungere';
    body.appendChild(intro);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:16px';

    const lDiv = document.createElement('div');
    const lTitle = document.createElement('div');
    lTitle.style.cssText = 'font-weight:600;font-size:13px;margin-bottom:8px;color:var(--accent)';
    lTitle.textContent = 'Colonne visibili';
    lDiv.appendChild(lTitle);
    const activeEl = document.createElement('div');
    activeEl.id = 'cols-active';
    activeEl.style.cssText = 'min-height:80px;border:1px solid var(--border);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:4px';
    App._colsBuildActive('qs_'+searchId, activeEl);
    lDiv.appendChild(activeEl);
    grid.appendChild(lDiv);

    const rDiv = document.createElement('div');
    const rTitle = document.createElement('div');
    rTitle.style.cssText = 'font-weight:600;font-size:13px;margin-bottom:8px;color:var(--text3)';
    rTitle.textContent = 'Colonne disponibili';
    rDiv.appendChild(rTitle);
    const availEl = document.createElement('div');
    availEl.id = 'cols-avail';
    availEl.style.cssText = 'min-height:80px;border:1px dashed var(--border);border-radius:8px;padding:8px;max-height:320px;overflow-y:auto';

    // Costruisce la lista disponibili con label estesa
    availEl.innerHTML = '';
    if(!availableItems.length){
      const p = document.createElement('p'); p.style.cssText='color:var(--text3);font-size:13px;padding:8px'; p.textContent='Tutte le colonne sono già visibili'; availEl.appendChild(p);
    } else {
      availableItems.forEach(item=>{
        const row = document.createElement('div');
        row.style.cssText='padding:6px 10px;cursor:pointer;border-radius:6px;font-size:13px;display:flex;align-items:center;gap:8px';
        row.onmouseover=()=>row.style.background='var(--hover)'; row.onmouseout=()=>row.style.background='';
        row.onclick=()=>App._colsAddItem(item.col,'qs_'+searchId);
        const plus = document.createElement('span'); plus.style.color='var(--accent)'; plus.textContent='＋';
        const lbl = document.createElement('span');
        lbl.textContent = item.label;
        if(item.fromTable !== srcTable){ lbl.style.cssText='color:var(--text3)'; }
        row.appendChild(plus); row.appendChild(lbl); availEl.appendChild(row);
      });
    }
    rDiv.appendChild(availEl);
    grid.appendChild(rDiv);
    body.appendChild(grid);

    const footer = document.getElementById('modal-footer');
    footer.innerHTML = '';
    const bReset = document.createElement('button'); bReset.className='btn btn-ghost'; bReset.textContent='↺ Ripristina default'; bReset.onclick=()=>App._colsReset('qs_'+searchId);
    const bCancel = document.createElement('button'); bCancel.className='btn btn-ghost'; bCancel.textContent='Annulla'; bCancel.onclick=()=>App.runQuickSearch(t,searchId);
    const bSave = document.createElement('button'); bSave.className='btn btn-primary'; bSave.textContent='💾 Salva'; bSave.onclick=()=>App._colsSave('qs_'+searchId);
    footer.appendChild(bReset); footer.appendChild(bCancel); footer.appendChild(bSave);

    document.getElementById('modal-overlay').classList.add('open');
  },

  // ── Editor Layout Personalizzato (solo admin) ─────────────────────────────────
  _layoutEditState: null, // {table, sections: [{t, c:[...]}]}

  openLayoutEditor(t){
    if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
    const allCols = Store.getCols(t).filter(c=>!SKIP.has(c)&&c!=='_id');
    const currentSecs = CustomLayout.get(t) || [{t:'Dati', c:allCols}];
    // Copia profonda di lavoro, includendo anche eventuali campi non ancora assegnati a nessuna sezione
    const usedCols = new Set(currentSecs.flatMap(s=>s.c));
    const unassigned = allCols.filter(c=>!usedCols.has(c));
    const workingSecs = currentSecs.map(s=>({t:s.t, c:[...s.c]}));
    if(unassigned.length) workingSecs.push({t:'📁 Non assegnati', c:unassigned});

    this._layoutEditState = { table:t, sections:workingSecs };
    this._renderLayoutEditor();
    App.openModal();
  },

  _renderLayoutEditor(){
    const { table, sections } = this._layoutEditState;
    document.getElementById('modal-title').textContent = `🧩 Personalizza Layout — ${TABLE_META[table].label}`;

    let html = `<div style="font-size:13px;color:var(--text2);margin-bottom:14px">
      Riordina i campi con le frecce, spostali tra sezioni con il menu, o crea nuove sezioni.
      Usa 🚫 per nascondere un campo dal modulo (il dato resta salvato, semplicemente non si vede).
      Le modifiche si applicano al modulo di inserimento/modifica e alla vista dettaglio.
    </div>`;

    // Separa la sezione speciale "Campi Nascosti" (se esiste) dalle altre, per mostrarla
    // sempre in fondo con uno stile visivo distinto.
    const hiddenIdx = sections.findIndex(s=>s.__hidden);
    const normalIndices = sections.map((s,i)=>i).filter(i=>i!==hiddenIdx);

    const renderSection = (si) => {
      const sec = sections[si];
      const isHiddenSec = !!sec.__hidden;
      html += `<div class="form-section" style="margin-bottom:14px;${isHiddenSec?'opacity:.75;background:repeating-linear-gradient(45deg,#fafafa,#fafafa 10px,#f3f4f6 10px,#f3f4f6 20px)':''}">
        <div class="form-section-title" style="display:flex;align-items:center;gap:8px;justify-content:space-between">
          ${isHiddenSec
            ? `<span style="font-weight:700;font-size:13px;flex:1">🚫 Campi Nascosti <small style="color:#888;font-weight:400">(non compaiono nel modulo)</small></span>`
            : `<input type="text" value="${esc(sec.t)}" data-sec-title="${si}"
                onchange="App._layoutRenameSection(${si}, this.value)"
                style="font-weight:700;border:1px solid var(--border);border-radius:6px;padding:4px 8px;font-size:13px;flex:1"/>`}
          <div style="display:flex;gap:4px">
            ${!isHiddenSec && normalIndices.indexOf(si)>0?`<button class="icon-btn" title="Sposta sezione su" onclick="App._layoutMoveSection(${si},-1)">⬆</button>`:''}
            ${!isHiddenSec && normalIndices.indexOf(si)<normalIndices.length-1?`<button class="icon-btn" title="Sposta sezione giù" onclick="App._layoutMoveSection(${si},1)">⬇</button>`:''}
            ${!isHiddenSec && sections.length>1?`<button class="icon-btn danger" title="Elimina sezione (i campi tornano in Non assegnati)" onclick="App._layoutDeleteSection(${si})">✕</button>`:''}
          </div>
        </div>
        <div style="padding:10px">`;

      if(!sec.c.length){
        html += `<div style="color:var(--text3);font-size:12px;padding:6px 0">Nessun campo in questa sezione.</div>`;
      }
      sec.c.forEach((col, ci) => {
        const otherSections = sections.map((s2,si2)=>({si2, t:s2.t})).filter(s2=>s2.si2!==si && !s2.t.startsWith('🚫'));
        html += `<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border-light)">
          <span style="flex:1;font-size:13px${isHiddenSec?';color:#999;text-decoration:line-through':''}">${esc(col)}</span>
          ${isHiddenSec
            ? `<button class="icon-btn" title="Mostra di nuovo questo campo" onclick="App._layoutUnhideField(${si},${ci})">👁 Mostra</button>`
            : `<button class="icon-btn" title="Sposta su" ${ci===0?'disabled style="opacity:.3"':''} onclick="App._layoutMoveField(${si},${ci},-1)">⬆</button>
               <button class="icon-btn" title="Sposta giù" ${ci===sec.c.length-1?'disabled style="opacity:.3"':''} onclick="App._layoutMoveField(${si},${ci},1)">⬇</button>
               <select style="font-size:12px;padding:3px 6px;border:1px solid var(--border);border-radius:5px"
                 onchange="App._layoutMoveFieldToSection(${si},${ci},this.value)">
                 <option value="">↔ Sposta in...</option>
                 ${otherSections.map(s2=>`<option value="${s2.si2}">${esc(s2.t)}</option>`).join('')}
               </select>
               <button class="icon-btn danger" title="Nascondi questo campo" onclick="App._layoutHideField(${si},${ci})">🚫</button>`}
        </div>`;
      });
      html += `</div></div>`;
    };

    normalIndices.forEach(renderSection);
    if(hiddenIdx>=0) renderSection(hiddenIdx);

    html += `<button class="btn btn-ghost" style="font-size:13px;width:100%" onclick="App._layoutAddSection()">+ Nuova sezione</button>`;

    document.getElementById('modal-body').innerHTML = html;
    document.getElementById('modal-footer').innerHTML = `
      <button class="btn btn-ghost" style="color:var(--danger)" onclick="App._layoutResetDefault()">↺ Ripristina default</button>
      <span style="flex:1"></span>
      <button class="btn btn-ghost" onclick="App.closeModal()">Annulla</button>
      <button class="btn btn-primary" onclick="App._layoutSave()">💾 Salva Layout</button>`;
  },

  _layoutMoveField(si, ci, dir){
    const sec = this._layoutEditState.sections[si];
    const newCi = ci+dir;
    if(newCi<0 || newCi>=sec.c.length) return;
    [sec.c[ci], sec.c[newCi]] = [sec.c[newCi], sec.c[ci]];
    this._renderLayoutEditor();
  },

  _layoutMoveFieldToSection(si, ci, targetSiStr){
    if(targetSiStr===''){ this._renderLayoutEditor(); return; }
    const targetSi = parseInt(targetSiStr,10);
    const sections = this._layoutEditState.sections;
    const [col] = sections[si].c.splice(ci,1);
    sections[targetSi].c.push(col);
    this._renderLayoutEditor();
  },

  _layoutHideField(si, ci){
    const sections = this._layoutEditState.sections;
    const [col] = sections[si].c.splice(ci,1);
    let hiddenSec = sections.find(s=>s.__hidden);
    if(!hiddenSec){ hiddenSec = {t:'🚫 Campi Nascosti', c:[], __hidden:true}; sections.push(hiddenSec); }
    hiddenSec.c.push(col);
    this._renderLayoutEditor();
  },

  _layoutUnhideField(si, ci){
    const sections = this._layoutEditState.sections;
    const [col] = sections[si].c.splice(ci,1);
    // Rimette il campo nella prima sezione "normale" disponibile (non nascosta)
    let target = sections.find(s=>!s.__hidden);
    if(!target){ target = {t:'Dati', c:[]}; sections.unshift(target); }
    target.c.push(col);
    this._renderLayoutEditor();
  },

  _layoutMoveSection(si, dir){
    const sections = this._layoutEditState.sections;
    const newSi = si+dir;
    if(newSi<0 || newSi>=sections.length) return;
    [sections[si], sections[newSi]] = [sections[newSi], sections[si]];
    this._renderLayoutEditor();
  },

  _layoutRenameSection(si, newTitle){
    this._layoutEditState.sections[si].t = newTitle;
  },

  _layoutDeleteSection(si){
    const sections = this._layoutEditState.sections;
    const removed = sections.splice(si,1)[0];
    // I campi della sezione eliminata tornano in "Non assegnati" (creandola se non esiste)
    let unassignedSec = sections.find(s=>s.t==='📁 Non assegnati');
    if(!unassignedSec){ unassignedSec = {t:'📁 Non assegnati', c:[]}; sections.push(unassignedSec); }
    unassignedSec.c.push(...removed.c);
    this._renderLayoutEditor();
  },

  _layoutAddSection(){
    this._layoutEditState.sections.push({t:'Nuova Sezione', c:[]});
    this._renderLayoutEditor();
  },

  async _layoutSave(){
    const { table, sections } = this._layoutEditState;
    // Rimuove le sezioni rimaste vuote (es. "Non assegnati" se tutto è stato spostato altrove)
    const finalSections = sections.filter(s=>s.c.length>0);
    await CustomLayout.save(table, finalSections);
    toast('Layout salvato ✓');
    this.closeModal();
    if(this.table===table) this.renderTable(table);
  },

  async _layoutResetDefault(){
    if(!confirm('Ripristinare il layout originale per questa tabella? La personalizzazione attuale verrà eliminata.')) return;
    const { table } = this._layoutEditState;
    await CustomLayout.reset(table);
    toast('Layout ripristinato al default');
    this.closeModal();
    if(this.table===table) this.renderTable(table);
  },

  importGestionale(){
    const base = typeof NAS_API !== 'undefined' ? NAS_API.replace('/api','') : '';

    if(base){
      // NAS: accetta ZIP (dati + PDF) o XLSX (solo dati)
      const input = document.createElement('input');
      input.type  = 'file';
      input.accept = '.zip,.xlsx,.xls';
      input.onchange = async(e) => {
        const file = e.target.files[0]; if(!file) return;
        const isZip = file.name.toLowerCase().endsWith('.zip');

        if(isZip){
          // Carica ZIP sul NAS → ripristina tutto
          toast('Caricamento backup ZIP in corso...');
          try{
            const fd = new FormData();
            fd.append('backup', file);
            const r = await fetch(base+'/backup/import', { method:'POST', body:fd });
            if(!r.ok) throw new Error('HTTP '+r.status);
            const result = await r.json();
            toast(result.message || 'Backup ripristinato ✓');
            // Ricarica tutti i dati dal NAS
            await Store.load();
            ['dipendenti','contratti','formazione','sorveglianza','aziende'].forEach(t=>{
              const b=document.getElementById('badge-'+t); if(b) b.textContent=Store.getRows(t).length;
            });
            this.renderDash();
          }catch(err){
            toast('Errore ripristino: '+err.message,'error');
          }
        } else {
          // XLSX: importa solo i dati (come prima)
          this.importXLSX('dipendenti');
        }
      };
      input.click();
    } else {
      // Modalità locale: solo XLSX
      this.importXLSX('dipendenti');
    }
  },

    // ── IMPORT XLSX ──────────────────────────────────────────────────────────────
  // Mapping: foglio xlsx → chiave tabella interna
  _sheetMap(){
    return {
      // Nomi esatti del file esportato
      'Anagrafica Dipendente':  'dipendenti',
      'Contratti di Lavoro':    'contratti',
      'Formazione':             'formazione',
      'Sorveglianza Sanitaria': 'sorveglianza',
      'Anagrafica Azienda':     'aziende',
      // Varianti nomi
      'Anagrafica Aziende':     'aziende',
      'Scheda Anagrafica Dipendente': 'dipendenti',
      'Gestione Contratti di Lavoro': 'contratti',
      'Dipendenti':             'dipendenti',
      'Contratti':              'contratti',
      'Aziende':                'aziende',
    };
  },

  importXLSX(targetTable){
    const input=document.createElement('input');
    input.type='file'; input.accept='.xlsx,.xls,.XLS,.XLSX';
    input.onchange=async(e)=>{
      const file=e.target.files[0]; if(!file)return;
      try{
        if(typeof XLSX === 'undefined'){
          toast('Libreria Excel non caricata — verifica la connessione internet','error');
          return;
        }
        const buf=await file.arrayBuffer();
        // Supporta sia .xlsx che .xls
        const wb=XLSX.read(new Uint8Array(buf),{type:'array',raw:false,cellDates:false,cellText:true,WTF:false});
        const sheetMap=this._sheetMap();

        // Detect if this is the full multi-sheet gestionale or a single sheet
        const matchedSheets=wb.SheetNames.filter(n=>sheetMap[n]);
        const isFullFile=matchedSheets.length>1;

        if(isFullFile){
          // Multi-sheet: import all sheets at once
          const preview=matchedSheets.map(n=>{
            const ws=wb.Sheets[n];
            const rows=XLSX.utils.sheet_to_json(ws,{raw:false,defval:''});
            return `• ${n}: ${rows.length} righe`;
          }).join('\n');
          document.getElementById('confirm-title').textContent='📂 Importa Gestionale Completo';
          document.getElementById('confirm-msg').textContent=
            `Trovati ${matchedSheets.length} fogli nel file "${file.name}":\n${preview}\n\nSostituisce TUTTI i dati esistenti.`;
          this._setupConfirmBtns('Importa tutto',async()=>{
            let total=0;
            for(const sheetName of matchedSheets){
              const t=sheetMap[sheetName];
              const ws=wb.Sheets[sheetName];
              const rows=XLSX.utils.sheet_to_json(ws,{raw:false,defval:''});
              await this._doReplace(t,rows);
              total+=rows.length;
            }
            toast(`Importati ${total} record su ${matchedSheets.length} tabelle ✓`);
            // Aggiorna tutti i badge
            ['dipendenti','contratti','formazione','sorveglianza','aziende'].forEach(t=>{
              const b=document.getElementById('badge-'+t);
              if(b) b.textContent=Store.getRows(t).length;
            });
            if(this.view==='dashboard') this.renderDash();
          });
        } else {
          // Single sheet: import into target table
          const sheetName=wb.SheetNames[0];
          const ws=wb.Sheets[sheetName];
          const rows=XLSX.utils.sheet_to_json(ws,{raw:false,defval:''});
          if(!rows.length){toast('File vuoto','error');return;}
          const tableName=sheetMap[sheetName]||targetTable;
          document.getElementById('confirm-title').textContent='Importa dati';
          document.getElementById('confirm-msg').textContent=
            `Trovate ${rows.length} righe in "${sheetName}".\nAggiungere ai dati esistenti o sostituire tutto?`;
          const existingBtns=document.querySelector('.confirm-box .btns');
          // Add "Aggiungi" button
          let addBtn=document.getElementById('_addBtn');
          if(!addBtn){addBtn=document.createElement('button');addBtn.id='_addBtn';existingBtns.insertBefore(addBtn,document.getElementById('confirm-ok'));}
          addBtn.className='btn btn-primary';addBtn.textContent='Aggiungi';addBtn.style.display='';
          addBtn.onclick=async()=>{await this._doAppend(tableName,rows);this._resetConfirm();this.closeConfirm();};
          document.getElementById('confirm-ok').textContent='Sostituisci';
          document.getElementById('confirm-ok').className='btn btn-danger';
          document.getElementById('confirm-ok').onclick=async()=>{await this._doReplace(tableName,rows);this._resetConfirm();this.closeConfirm();};
          document.getElementById('confirm-overlay').classList.add('open');
          return;
        }
      }catch(err){
        console.error(err);
        toast('Errore lettura file: '+err.message,'error');
      }
    };
    input.click();
  },

  _setupConfirmBtns(label, fn){
    // Hide extra add button if visible
    const ab=document.getElementById('_addBtn'); if(ab)ab.style.display='none';
    document.getElementById('confirm-ok').textContent=label;
    document.getElementById('confirm-ok').className='btn btn-primary';
    document.getElementById('confirm-ok').onclick=()=>{fn();this._resetConfirm();this.closeConfirm();};
    document.getElementById('confirm-overlay').classList.add('open');
  },

  _resetConfirm(){
    const ab=document.getElementById('_addBtn'); if(ab)ab.style.display='none';
    document.getElementById('confirm-ok').textContent='Elimina';
    document.getElementById('confirm-ok').className='btn btn-danger';
  },

  // Mappa riga xlsx → riga interna, gestendo nomi colonna esatti e varianti
  _mapRow(t, rawRow){
    const storeCols=Store.getCols(t);
    const row={};

    // Normalizza le chiavi della riga raw per confronto case-insensitive
    const rawKeys=Object.keys(rawRow);
    const rawLower={};
    rawKeys.forEach(k=>{ rawLower[k.toLowerCase().trim()]=k; });

    for(const col of storeCols){
      // 1. Corrispondenza esatta
      if(rawRow[col]!==undefined && rawRow[col]!==null){ row[col]=String(rawRow[col]||'').trim(); continue; }
      // 2. Corrispondenza case-insensitive
      const lc=col.toLowerCase().trim();
      if(rawLower[lc]){ const v=rawRow[rawLower[lc]]; row[col]=String(v||'').trim(); continue; }
      // 3. Varianti note
      const aliases={
        'n° socio':               ['n socio','n.socio','nsocio','numero socio'],
        'id dipendente (n° socio)':['id dipendente','id_dipendente','numero socio','n° socio','n socio'],
        'codice fiscale':         ['codice fiscale','codicefiscale','cf','cod. fiscale','cod fiscale'],
        'stato dipendente':       ['stato dipendente','stato_dipendente','stato','status dipendente','stato dip'],
        'stato dipendente':       ['stato dipendente','stato_dipendente'],
        'data assunzione':        ['data assunzione','data_assunzione','data di assunzione','assunzione'],
        'tipologia corso':        ['tipo formazione','tipologia corso','tipo corso','tipo_corso'],
        'scadenza idoneità':      ['scadenza idoneita','scadenza idoneit','scad. idoneità','scad idoneita'],
        'stato idoneità':         ['stato idoneita','stato idoneit','stato_idoneità','giudizio'],
        'tipologia contrattuale': ['tipo contratto','tipologia contratto','tipo_contratto'],
        'data di nascita':        ['data nascita','data_nascita','nascita','datanascita'],
        'luogo di nascita':       ['luogo nascita','luogo_nascita','città nascita'],
        'appalto / sede di lavoro':['appalto','sede lavoro','sede di lavoro','appalto sede'],
        'azienda':                ['ragione sociale','azienda','società','societa'],
        'mansione':               ['mansione','qualifica','ruolo','job'],
        'telefono cellulare':     ['telefono','cellulare','cell','tel','recapito telefonico'],
        'data scadenza permesso soggiorno':['scadenza permesso','scad. permesso','scadenza ps'],
      };
      const found=Object.entries(aliases).find(([k])=>k===lc);
      if(found){
        for(const alias of found[1]){
          if(rawLower[alias]){row[col]=String(rawRow[rawLower[alias]]||'');break;}
        }
        if(row[col]===undefined)row[col]='';
        continue;
      }
      row[col]='';
    }
    return row;
  },

  // Validazione "intelligente" di una riga raw, prima del mapping. Oltre a scartare le righe
  // completamente vuote, per Dipendenti richiede che Cognome o Nome siano compilati nei campi
  // anagrafici principali — questo esclude le righe spurie/vuote che capitano negli export
  // QuintaDB (es. righe placeholder per blocchi di sotto-tabelle annidate senza un dipendente reale).
  _isValidImportRow(t, rawRow){
    const hasAnyValue = Object.values(rawRow).some(v=>v!==null&&v!==undefined&&String(v).trim()!=='');
    if(!hasAnyValue) return false;

    if(t==='dipendenti'){
      const cognome = String(rawRow['Cognome']||'').trim();
      const nome = String(rawRow['Nome']||'').trim();
      if(!cognome && !nome) return false;
    }

    return true;
  },

  async _doReplace(t,rawRows){
    // Salta righe completamente vuote o "fantasma" (intestazioni ripetute per errore)
    const validRows=rawRows.filter(r=>this._isValidImportRow(t,r));
    // Garantisce che le colonne non siano mai vuote (es. se il NAS non le aveva ancora inizializzate)
    if(!Store.data[t].columns || !Store.data[t].columns.length){
      Store.data[t].columns = JSON.parse(JSON.stringify(EMBEDDED_DATA[t].columns));
    }
    const pairs = validRows.map(r=>{
      const row=this._mapRow(t,r);
      row._id=Date.now().toString(36)+Math.random().toString(36).slice(2);
      return {row, rawRow:r};
    });
    Store.data[t].rows = pairs.map(p=>p.row);
    Store.save(t);
    // Sincronizzazione universale: se è un import su una delle 4 tabelle collegate, propaga
    // i campi condivisi (Stato Dipendente, Mansione, ecc.) verso tutte le altre (vedi
    // addRow/updateRow, qui bypassati per efficienza in import massivi).
    if(['dipendenti','contratti','formazione','sorveglianza'].includes(t)){
      Store.getRows(t).forEach(row => Store._syncAllTablesForSocio(row));
    }
    // Direzione inversa: se è un import di Contratti/Formazione/Sorveglianza, crea
    // automaticamente in Dipendenti i record mancanti per N° Socio non ancora presenti.
    if(['contratti','formazione','sorveglianza'].includes(t)){
      Store.getRows(t).forEach(row => Store._ensureDipendenteExists(row));
    }
    const b=document.getElementById('badge-'+t); if(b)b.textContent=Store.getRows(t).length;
    if(this.table===t) this.renderTable(t);
    // Se siamo nella dashboard, aggiorna la dashboard
    if(this.view==='dashboard') this.renderDash();

    // Scarica e allega i PDF collegati nel vecchio sistema (se il NAS è configurato e ci sono link)
    await this._importAttachmentsForRows(t, pairs);

    // Estrae dai blocchi annidati (Riepilogo Contratti/Formazione/Sorveglianza) i dati reali
    // e crea/aggiorna i record corrispondenti in quelle tabelle, scaricando anche gli allegati.
    if(t==='dipendenti') await this._syncNestedTablesFromDipendenti(rawRows, pairs);
  },

  async _doAppend(t,rawRows){
    const validRows=rawRows.filter(r=>this._isValidImportRow(t,r));
    // Garantisce che le colonne non siano mai vuote (es. se il NAS non le aveva ancora inizializzate)
    if(!Store.data[t].columns || !Store.data[t].columns.length){
      Store.data[t].columns = JSON.parse(JSON.stringify(EMBEDDED_DATA[t].columns));
    }
    const pairs = [];
    validRows.forEach(r=>{
      const row=this._mapRow(t,r);
      Store.addRow(t,row);
      pairs.push({row, rawRow:r});
    });
    const b=document.getElementById('badge-'+t); if(b)b.textContent=Store.getRows(t).length;
    if(this.table===t) this.renderTable(t);

    await this._importAttachmentsForRows(t, pairs);

    if(t==='dipendenti') await this._syncNestedTablesFromDipendenti(rawRows, pairs);
  },

  // Per ogni riga importata, scarica eventuali PDF collegati (vecchi link QuintaDB) e li allega.
  // Mostra un toast di riepilogo al termine. Richiede NAS configurato; altrimenti viene saltato.
  async _importAttachmentsForRows(t, pairs){
    if(!PDF_LINK_COLUMNS[t]){ console.log('_importAttachmentsForRows: nessuna colonna PDF nota per', t); return; }
    if(!Allegati.base()){ console.log('_importAttachmentsForRows: NAS non configurato, salto'); return; }

    const hasAnyLink = pairs.some(p=>
      Object.keys(PDF_LINK_COLUMNS[t]).some(col=>{
        const v = p.rawRow[col];
        return v && Allegati._extractPdfUrls(v).length>0;
      })
    );
    console.log('_importAttachmentsForRows: tabella', t, '- righe totali', pairs.length, '- hasAnyLink:', hasAnyLink);
    if(!hasAnyLink){
      // Diagnostica: mostra cosa c'era davvero nelle colonne attese, per capire perché non trova link
      const sample = pairs[0]?.rawRow;
      if(sample){
        Object.keys(PDF_LINK_COLUMNS[t]).forEach(col=>{
          console.log('  colonna "'+col+'" nella prima riga:', JSON.stringify(sample[col]));
        });
      }
      return;
    }

    toast(`Download allegati PDF in corso (potrebbe richiedere qualche minuto)...`);
    let totalOk=0, totalFail=0, totalSkippedDup=0, rowsWithLinks=0;
    const failedRecords = [];
    for(const {row, rawRow} of pairs){
      const hasLink = Object.keys(PDF_LINK_COLUMNS[t]).some(col=>{
        const v=rawRow[col]; return v && Allegati._extractPdfUrls(v).length>0;
      });
      if(!hasLink) continue;
      rowsWithLinks++;
      const result = await Allegati.importFromRow(t, rawRow, row._id);
      totalOk += result.ok||0;
      totalFail += result.fail||0;
      totalSkippedDup += result.skippedDup||0;
      if(result.fail>0){
        const nome = `${rawRow['Cognome']||''} ${rawRow['Nome']||''}`.trim() || row._id;
        failedRecords.push(`${nome} (${result.fail} falliti)`);
      }
    }
    if(rowsWithLinks>0){
      toast(`Allegati importati: ${totalOk} ok${totalFail?`, ${totalFail} falliti`:''}${totalSkippedDup?`, ${totalSkippedDup} già presenti (saltati)`:''} (${rowsWithLinks} record con link)`, totalFail?'error':'success');
      if(failedRecords.length){
        console.warn('Record con almeno un allegato fallito:', failedRecords);
        toast(`Allegati falliti per: ${failedRecords.slice(0,5).join(', ')}${failedRecords.length>5?` e altri ${failedRecords.length-5}`:''} — vedi console per dettagli`, 'error');
      }
    }
  },

  // Estrae dai blocchi annidati del file "Scheda Anagrafica Dipendenti" (Riepilogo Dati
  // contrattuali, Riepilogo Formazione, Riepilogo Sorveglianza Sanitaria) i dati REALI
  // (quando compilati — QuintaDB a volte lascia solo l'etichetta del campo come placeholder)
  // e li usa per CREARE un nuovo record o AGGIORNARE quello esistente nella tabella
  // corrispondente (Contratti, Formazione, Sorveglianza), incrociando per N° Socio.
  // Scarica anche gli eventuali PDF collegati come allegati. Va eseguita dopo aver importato
  // i Dipendenti (così il blocco annidato di ogni riga è disponibile per l'estrazione).
  // IMPORTANTE: nel file "Scheda Anagrafica Dipendenti", il blocco annidato con i dati REALI
  // di Contratti/Formazione/Sorveglianza non si trova nella stessa riga del dipendente, ma
  // nella riga IMMEDIATAMENTE SUCCESSIVA (una riga "fantasma" senza Cognome/Nome, che porta
  // solo questi dati aggiuntivi). Questa funzione scorre l'array originale (non filtrato) per
  // ricostruire questa associazione, poi crea/aggiorna i record nelle tabelle corrispondenti.
  async _syncNestedTablesFromDipendenti(rawRows, dipendentiPairs){
    const normalize = s => String(s||'').trim().replace(',', '.').toUpperCase();
    const hasNas = !!Allegati.base();

    // Mappa N° Socio (normalizzato) → _id del dipendente appena importato (per riferimento)
    const idByNSocio = {};
    dipendentiPairs.forEach(({row})=>{
      const ns = normalize(row['N° Socio']);
      if(ns) idByNSocio[ns] = row._id;
    });

    // Costruisce le coppie (rigaDipendente, rigaDatiAnnidati) scorrendo l'array originale:
    // ogni riga con Cognome/Nome è un dipendente; se la riga successiva non ha Cognome/Nome,
    // si presume porti i dati annidati reali per quel dipendente.
    const employeeDataPairs = [];
    for(let i=0; i<rawRows.length; i++){
      const r = rawRows[i];
      const hasIdentity = String(r['Cognome']||'').trim() || String(r['Nome']||'').trim();
      if(!hasIdentity) continue;
      const next = rawRows[i+1];
      const nextIsDataRow = next && !String(next['Cognome']||'').trim() && !String(next['Nome']||'').trim();
      employeeDataPairs.push({ employeeRow: r, dataRow: nextIsDataRow ? next : r });
    }

    let summary = { contratti:{created:0,updated:0}, formazione:{created:0,updated:0}, sorveglianza:{created:0,updated:0} };
    let attachOk=0, attachFail=0;

    for(const targetTable of ['contratti','formazione','sorveglianza']){
      const blockCfg = NESTED_BLOCKS[targetTable];
      let tableChanged = false;

      for(const {employeeRow, dataRow} of employeeDataPairs){
        const keys = Object.keys(dataRow);
        const startIdx = keys.indexOf(blockCfg.startColumn);
        if(startIdx===-1) continue;
        const endIdx = blockCfg.endColumn ? keys.indexOf(blockCfg.endColumn) : keys.length;
        if(blockCfg.endColumn && (endIdx===-1 || endIdx<=startIdx)) continue;

        // N° Socio è sempre il primo campo del blocco (offset 0). Se manca o è solo il
        // placeholder, usa il N° Socio del dipendente (riga principale) come fallback.
        let nSocioRaw = String(dataRow[keys[startIdx]]||'').trim();
        if(!nSocioRaw || nSocioRaw === blockCfg.fields[0]?.label){
          nSocioRaw = String(employeeRow['N° Socio']||'').trim();
        }
        if(!nSocioRaw) continue;
        const nSocioNorm = normalize(nSocioRaw);

        // Estrae i campi testuali reali (scarta i placeholder identici all'etichetta)
        const extracted = {};
        let hasAnyRealField = false;
        for(const [offsetStr, cfg] of Object.entries(blockCfg.fields)){
          const offset = parseInt(offsetStr,10);
          const colIdx = startIdx + offset;
          if(colIdx>=endIdx) continue;
          const raw = String(dataRow[keys[colIdx]]||'').trim();
          if(!raw || raw === cfg.label) continue; // non compilato: resta il placeholder o è vuoto
          extracted[cfg.field] = raw;
          if(cfg.field !== 'Id Dipendente (N° Socio)') hasAnyRealField = true;
        }
        if(!hasAnyRealField) continue; // nessun dato reale per questo dipendente in questa tabella

        // Trova il record esistente per N° Socio, o prepara la creazione di uno nuovo
        const existingIdx = Store.getRows(targetTable).findIndex(r=>
          normalize(r['Id Dipendente (N° Socio)']) === nSocioNorm
        );

        if(existingIdx >= 0){
          const existing = Store.getRows(targetTable)[existingIdx];
          const merged = {...existing, ...extracted};
          merged['Cognome'] = employeeRow['Cognome'] || merged['Cognome'];
          merged['Nome'] = employeeRow['Nome'] || merged['Nome'];
          merged['Azienda'] = employeeRow['Azienda'] || merged['Azienda'];
          Store.data[targetTable].rows[existingIdx] = merged;
          summary[targetTable].updated++;
        } else {
          const newRow = {
            'Id Dipendente (N° Socio)': nSocioRaw,
            'Cognome': employeeRow['Cognome']||'',
            'Nome': employeeRow['Nome']||'',
            'Azienda': employeeRow['Azienda']||'',
            ...extracted,
          };
          newRow._id = Date.now().toString(36)+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2,5);
          Store.data[targetTable].rows.push(newRow);
          summary[targetTable].created++;
        }
        tableChanged = true;

        // Scarica eventuali PDF collegati per questo blocco, se il NAS è configurato
        if(hasNas && Object.keys(blockCfg.attachmentOffsets).length){
          const recordIdx = existingIdx >= 0 ? existingIdx : Store.data[targetTable].rows.length - 1;
          const recordId = Store.data[targetTable].rows[recordIdx]._id;
          for(const [offsetStr, slot] of Object.entries(blockCfg.attachmentOffsets)){
            const colIdx = startIdx + parseInt(offsetStr,10);
            if(colIdx>=endIdx) continue;
            const cellValue = dataRow[keys[colIdx]];
            if(!cellValue || !String(cellValue).trim()) continue;
            const urls = Allegati._extractPdfUrls(cellValue);
            if(!urls.length) continue;
            const existingNames = await Allegati._getExistingAttachmentNames(recordId, slot);
            for(const url of urls){
              const originalName = decodeURIComponent(url.split('/').pop()||'allegato.pdf');
              const sanitizedName = Allegati._sanitizeFilename(originalName);
              if(existingNames.has(sanitizedName)){ continue; } // già presente: non lo riscarica
              try{
                const r = await fetch(`${Allegati.base()}/files/import-from-url/${recordId}/${slot}`, {
                  method:'POST',
                  headers:{'Content-Type':'application/json'},
                  body: JSON.stringify({url, originalName})
                });
                if(r.ok){ attachOk++; existingNames.add(sanitizedName); } else attachFail++;
              }catch(e){
                console.warn('_syncNestedTablesFromDipendenti: errore download allegato', url, e.message);
                attachFail++;
              }
            }
          }
        }
      }

      if(tableChanged) Store.save(targetTable);
    }

    // Aggiorna i badge e la tabella visibile, se serve
    ['contratti','formazione','sorveglianza'].forEach(t=>{
      const b=document.getElementById('badge-'+t); if(b) b.textContent=Store.getRows(t).length;
      if(App.table===t) App.renderTable(t);
    });

    const totalCreated = summary.contratti.created+summary.formazione.created+summary.sorveglianza.created;
    const totalUpdated = summary.contratti.updated+summary.formazione.updated+summary.sorveglianza.updated;
    if(totalCreated || totalUpdated){
      toast(`Sincronizzazione da Dipendenti: Contratti +${summary.contratti.created}/~${summary.contratti.updated}, `+
            `Formazione +${summary.formazione.created}/~${summary.formazione.updated}, `+
            `Sorveglianza +${summary.sorveglianza.created}/~${summary.sorveglianza.updated}`+
            `${attachOk||attachFail?` — Allegati: ${attachOk} ok${attachFail?`, ${attachFail} falliti`:''}`:''}`,
            'success');
    }
  },

  // Kept for backward compat
  data_replace(t,rows){ this._doReplace(t,rows); },
  data_append(t,rows){ this._doAppend(t,rows); },

  // ── SVUOTA TABELLA ────────────────────────────────────────────────────────────
  clearTable(t){
    const cascadeWarning = t==='dipendenti'
      ? ' Verranno svuotate anche le tabelle Contratti, Formazione e Sorveglianza Sanitaria.'
      : '';
    document.getElementById('confirm-title').textContent='⚠ Svuota tabella';
    document.getElementById('confirm-msg').textContent=
      `Sei sicuro di voler eliminare TUTTI i ${Store.getRows(t).length} record di "${TABLE_META[t].label}"? Operazione irreversibile.${cascadeWarning}`;
    document.getElementById('confirm-ok').textContent='Svuota tutto';
    document.getElementById('confirm-ok').className='btn btn-danger';
    document.getElementById('confirm-ok').onclick=()=>{
      Store.data[t].rows=[];
      Store.save(t);
      // Cascata: svuotando Dipendenti, svuota anche le tabelle collegate (sarebbero
      // record orfani senza nessun dipendente a cui appartenere)
      if(t==='dipendenti'){
        ['contratti','formazione','sorveglianza'].forEach(tt=>{
          Store.data[tt].rows=[];
          Store.save(tt);
          const b=document.getElementById('badge-'+tt); if(b) b.textContent=0;
          if(this.table===tt) this.renderTable(tt);
        });
      }
      const b=document.getElementById('badge-'+t); if(b)b.textContent=0;
      this.closeConfirm();
      document.getElementById('confirm-ok').textContent='Elimina';
      this.renderTable(t);
      toast('Tabella svuotata','error');
    };
    document.getElementById('confirm-overlay').classList.add('open');
  },

  // ── MODAL ──────────────────────────────────────────────────────────────────
  openModal(){ document.getElementById('modal-overlay').classList.add('open'); },
  closeModal(e){ if(e&&e.target!==document.getElementById('modal-overlay'))return; document.getElementById('modal-overlay').classList.remove('open'); },
  closeConfirm(e){ if(e&&e.target!==document.getElementById('confirm-overlay'))return; document.getElementById('confirm-overlay').classList.remove('open'); },
  handleKey(e){
    if(e.key==='Escape'){this.closeModal();this.closeConfirm();}
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){
      const b=document.getElementById('btn-save-form')||document.getElementById('btn-save-user');
      if(b)b.click();
    }
  }
};


// ─── ELENCO TIPOLOGIE DI CORSO (modificabile dall'admin) ──────────────────────
// Le voci del menu "Tipologia Corso" = voci predefinite del programma − voci rimosse + voci aggiunte.
// Non si rinominano le voci: i record salvati conservano il testo originale. Lo stato è salvato sul
// NAS (chiave optlist_tipologiacorso) e arriva a tutti i PC con la sincronizzazione automatica.
const CustomLists = {
  LOCAL:'gest_optlist_tipologiacorso', DIRTY:'gest_optlist_tipologiacorso_dirty', NAS:'optlist_tipologiacorso',
  _defaults:null, state:{added:[],removed:[]},
  _norm(s){ return String(s||'').trim().toLowerCase(); },
  _isDirty(){ return localStorage.getItem(this.DIRTY)==='1'; },
  _setDirty(v){ if(v) localStorage.setItem(this.DIRTY,'1'); else localStorage.removeItem(this.DIRTY); },
  init(){
    this._defaults=[...OPT.tipologiaCorso];
    try{
      const l=JSON.parse(localStorage.getItem(this.LOCAL)||'null');
      if(l && Array.isArray(l.added) && Array.isArray(l.removed)) this.state={added:l.added,removed:l.removed};
    }catch(e){}
    this.apply();
  },
  apply(){
    const rem=new Set(this.state.removed.map(x=>this._norm(x)));
    const list=this._defaults.filter(x=>!rem.has(this._norm(x)));
    this.state.added.forEach(a=>{ if(!list.some(x=>this._norm(x)===this._norm(a))) list.push(a); });
    OPT.tipologiaCorso.length=0; list.forEach(x=>OPT.tipologiaCorso.push(x));
  },
  _persistLocal(){ localStorage.setItem(this.LOCAL, JSON.stringify(this.state)); },
  async _fetchRemote(){
    const base=Store._nasBase(); if(!base) return null;
    try{
      const r=await fetch(`${base}/api/${this.NAS}`,{cache:'no-store'}); if(!r.ok) return null;
      const d=await r.json();
      return (Array.isArray(d?.added)&&Array.isArray(d?.removed)) ? {added:d.added,removed:d.removed} : null;
    }catch(e){ return null; }
  },
  async _push(){
    const base=Store._nasBase(); if(!base) return true;
    try{
      const r=await fetch(`${base}/api/${this.NAS}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(this.state)});
      if(!r.ok) throw new Error('HTTP '+r.status);
      this._setDirty(false); return true;
    }catch(e){ this._setDirty(true); return false; }
  },
  // All'avvio: se c'è una modifica non ancora inviata la si invia, altrimenti si scarica quella del NAS
  async load(){
    if(!Store._nasBase()) return;
    if(this._isDirty()){ await this._push(); return; }
    const d=await this._fetchRemote();
    if(d){ this.state=d; this._persistLocal(); this.apply(); }
  },
  // Chiamata dalla sincronizzazione automatica: ritorna true se l'elenco è cambiato
  async sync(){
    if(!Store._nasBase()) return false;
    if(this._isDirty()){ await this._push(); return false; }
    const d=await this._fetchRemote(); if(!d) return false;
    if(JSON.stringify(d)===JSON.stringify(this.state)) return false;
    this.state=d; this._persistLocal(); this.apply(); return true;
  },
  async _commit(){
    this._persistLocal(); this.apply();
    const ok=await this._push();
    if(!ok) toast('⚠️ Elenco corsi salvato solo su questo PC: verrà inviato al NAS appena la connessione torna','error');
    return ok;
  },
  list(){ return [...OPT.tipologiaCorso]; },
  isDefault(name){ return this._defaults.some(x=>this._norm(x)===this._norm(name)); },
  usage(name){ const n=this._norm(name); return Store.getRows('formazione').filter(r=>this._norm(r['Tipologia Corso'])===n).length; },
  async add(name){
    name=String(name||'').replace(/\s+/g,' ').trim();
    if(!name) return {ok:false,msg:'Scrivi il nome del corso'};
    if(name.length>80) return {ok:false,msg:'Nome troppo lungo (massimo 80 caratteri)'};
    const n=this._norm(name);
    if(this.list().some(x=>this._norm(x)===n)) return {ok:false,msg:'Questo corso esiste già'};
    this.state.removed=this.state.removed.filter(x=>this._norm(x)!==n);   // se era stato rimosso, torna disponibile
    if(!this.isDefault(name)) this.state.added.push(name);
    await this._commit();
    return {ok:true,name:(this.list().find(x=>this._norm(x)===n)||name)};
  },
  async remove(name){
    const n=this._norm(name);
    this.state.added=this.state.added.filter(x=>this._norm(x)!==n);
    if(this.isDefault(name) && !this.state.removed.some(x=>this._norm(x)===n)) this.state.removed.push(name);
    await this._commit();
  },
  async restore(){ this.state={added:[],removed:[]}; await this._commit(); },
};

App.openCourseManager = function(){
  if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
  const el=(tag,css,text)=>{ const e=document.createElement(tag); if(css) e.style.cssText=css; if(text!==undefined) e.textContent=text; return e; };
  const body=document.getElementById('modal-body'), footer=document.getElementById('modal-footer');
  document.getElementById('modal-title').textContent='📚 Tipologie di corso';
  const render=()=>{
    body.innerHTML='';
    body.appendChild(el('p','font-size:13px;color:var(--text3);margin-bottom:10px',
      'Sono le voci del menu "Tipologia Corso" (Formazione, Ricerca Avanzata, Ricerche Rapide). Le modifiche valgono per tutti i PC.'));
    const row=el('div','display:flex;gap:8px;margin-bottom:12px');
    const inp=el('input','flex:1;padding:8px;border:1px solid var(--border);border-radius:6px;font-size:13px');
    inp.placeholder='Nome del nuovo corso (es. Corso gru)'; inp.maxLength=80;
    const bAdd=el('button',null,'＋ Aggiungi'); bAdd.className='btn btn-primary';
    const doAdd=async()=>{
      const r=await CustomLists.add(inp.value);
      if(!r.ok){ toast(r.msg,'error'); return; }
      toast('Corso aggiunto: '+r.name+' ✓'); render();
    };
    bAdd.onclick=doAdd; inp.onkeydown=e=>{ if(e.key==='Enter'){ e.preventDefault(); doAdd(); } };
    row.appendChild(inp); row.appendChild(bAdd); body.appendChild(row);
    CustomLists.list().forEach(name=>{
      const n=CustomLists.usage(name);
      const line=el('div','display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;margin-bottom:4px');
      line.appendChild(el('span','flex:1;font-size:13px',name));
      line.appendChild(el('span','font-size:11px;color:var(--text3)',n?(n+' record'):'non usato'));
      const bDel=el('button','background:none;border:none;cursor:pointer;color:var(--danger);font-size:16px','✕'); bDel.title='Togli dal menu';
      bDel.onclick=async()=>{
        const msg=n?`"${name}" è usato in ${n} record. Verrà tolto dal menu ma i record conservano il valore. Continuare?`:`Togliere "${name}" dal menu?`;
        if(!confirm(msg)) return;
        await CustomLists.remove(name); render();
      };
      line.appendChild(bDel); body.appendChild(line);
    });
  };
  render();
  footer.innerHTML='';
  const bReset=el('button',null,'↺ Ripristina elenco originale'); bReset.className='btn btn-ghost';
  bReset.onclick=async()=>{ if(!confirm('Ripristinare l\'elenco originale dei corsi? Le voci aggiunte verranno tolte dal menu.')) return; await CustomLists.restore(); render(); };
  const bClose=el('button',null,'Chiudi'); bClose.className='btn btn-primary'; bClose.onclick=()=>App.closeModal();
  footer.appendChild(bReset); footer.appendChild(bClose);
  document.getElementById('modal-overlay').classList.add('open');
};

// Aggiunta rapida dal form (senza chiuderlo): il corso nuovo viene subito selezionato
App.quickAddCourse = async function(ev){
  if(ev){ ev.preventDefault(); ev.stopPropagation(); }
  if(!Auth.isAdmin()) return;
  const name=prompt('Nome del nuovo corso:'); if(name===null) return;
  const r=await CustomLists.add(name);
  if(!r.ok){ toast(r.msg,'error'); return; }
  const sel=document.getElementById(fid('Tipologia Corso'));
  if(sel){
    sel.innerHTML='<option value="">-- seleziona --</option>'+OPT.tipologiaCorso.map(o=>'<option value="'+esc(o)+'"'+(o===r.name?' selected':'')+'>'+esc(o)+'</option>').join('');
  }
  toast('Corso aggiunto e selezionato: '+r.name+' ✓');
};

// ─── ALLEGATI ORFANI ──────────────────────────────────────────────────────────
// Elenca i PDF presenti nella cartella allegati del NAS il cui id record non corrisponde a
// nessun record esistente, e permette di riassegnarli a un record.
App.openOrphanAttachments = async function(){
  const base = Store._nasBase();
  const el=(tag,css,text)=>{ const e=document.createElement(tag); if(css) e.style.cssText=css; if(text!==undefined) e.textContent=text; return e; };
  document.getElementById('modal-title').textContent='🔗 Allegati orfani';
  const body=document.getElementById('modal-body'), footer=document.getElementById('modal-footer');
  body.innerHTML=''; body.appendChild(el('p','color:var(--text3)','Analisi della cartella allegati in corso…'));
  footer.innerHTML='';
  const bClose=el('button',null,'Chiudi'); bClose.className='btn btn-ghost'; bClose.onclick=()=>App.closeModal();
  footer.appendChild(bClose);
  document.getElementById('modal-overlay').classList.add('open');

  const TABLES=['dipendenti','contratti','formazione','sorveglianza'];
  let orphans;
  try{ orphans=await Allegati._collectOrphans(''); }
  catch(e){ body.innerHTML=''; body.appendChild(el('p','color:var(--danger)','Errore: '+e.message)); return; }
  App._orphanPrint={ orphans, base };
  const bPrint=el('button',null,'🖨 Stampa elenco'); bPrint.className='btn btn-primary'; bPrint.onclick=()=>App.printOrphanAttachments();
  footer.appendChild(bPrint);
  const groups={};
  orphans.forEach(f=>{ (groups[f.recordId]=groups[f.recordId]||[]).push(f); });
  const list=Object.entries(groups).map(([id,fs])=>({id,files:fs.sort((a,b)=>new Date(b.date)-new Date(a.date))}))
    .sort((a,b)=>new Date(b.files[0].date)-new Date(a.files[0].date));
  const tableOfSlot=slot=>TABLES.find(t=>(ALLEGATI_SLOTS[t]||[]).some(s=>s.slot===slot));

  body.innerHTML='';
  const head=el('div','display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px');
  head.appendChild(el('span','font-size:13px',
    `${orphans.length} PDF orfani ${base?'sul NAS':'in questo browser'} (${list.length} gruppi)`));
  const bPrintTop=el('button',null,'🖨 Stampa elenco'); bPrintTop.className='btn btn-ghost'; bPrintTop.style.fontSize='13px';
  bPrintTop.onclick=()=>App.printOrphanAttachments();
  head.appendChild(bPrintTop);
  body.appendChild(head);
  if(!list.length){ body.appendChild(el('p','color:var(--text3)','Nessun allegato orfano: tutti i PDF sono collegati a un record.')); return; }
  body.appendChild(el('p','font-size:12px;color:var(--text3);margin-bottom:10px',
    'Scegli il record corretto per ogni gruppo e premi Assegna: il PDF comparirà nella scheda di quel record.'));

  list.slice(0,150).forEach((g,gi)=>{
    const isTemp=/^(new_|tmp_)/.test(g.id);
    const slot=g.files[0].slot, table=tableOfSlot(slot);
    const slotLabel=table?((ALLEGATI_SLOTS[table].find(s=>s.slot===slot)||{}).label||slot):slot;
    const card=el('div','border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:8px');
    card.appendChild(el('div','font-size:12px;color:var(--text3);margin-bottom:4px',
      `${slotLabel} · ${table?TABLE_META[table].label:'tabella sconosciuta'} · ${isTemp?'caricato su un record senza ID':'record non più esistente'} · ${new Date(g.files[0].date).toLocaleDateString('it-IT')}`));
    g.files.forEach(f=>{
      const row=el('div','font-size:13px');
      const a=el('a','cursor:pointer;text-decoration:underline',f.originalName); a.href='#'; a.onclick=ev=>{ ev.preventDefault(); Allegati.preview(f.filename,f.originalName); };
      row.appendChild(a); row.appendChild(el('span','color:var(--text3);font-size:11px',` (${Math.round(f.size/1024)} KB)`));
      card.appendChild(row);
    });
    if(table){
      const recs=Store.getRows(table).filter(r=>r._id).map(r=>({
        id:r._id,
        label:`${r['Cognome']||''} ${r['Nome']||''} — ${r['N° Socio']||r['Id Dipendente (N° Socio)']||''}`.trim()
      }));
      const dl=el('datalist'); dl.id='orph-dl-'+gi;
      recs.forEach(x=>{ const o=document.createElement('option'); o.value=x.label; dl.appendChild(o); });
      const inp=el('input','width:60%;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px;margin-top:6px');
      inp.setAttribute('list',dl.id); inp.placeholder='Cerca record (cognome, nome o N° socio)…';
      const btn=el('button','margin-left:6px',' Assegna'); btn.className='btn btn-primary'; btn.textContent='Assegna';
      btn.onclick=async()=>{
        const rec=recs.find(x=>x.label===inp.value.trim());
        if(!rec){ toast('Scegli un record dall\'elenco','error'); return; }
        try{
          if(base){
            const r=await fetch(`${base}/files/rename`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({oldId:g.id,newId:rec.id})});
            if(!r.ok) throw new Error('risposta '+r.status);
          } else {
            for(const f of g.files) await Allegati._assignOrphan(f,{recordId:rec.id,slotDef:{slot:f.slot,single:false}});
          }
          toast('Allegato assegnato a '+rec.label+' ✓');
          App.openOrphanAttachments();
        }catch(e){ toast('Errore: '+e.message,'error'); }
      };
      card.appendChild(dl); card.appendChild(inp); card.appendChild(btn);
    }
    body.appendChild(card);
  });
  if(list.length>150) body.appendChild(el('p','color:var(--text3);font-size:12px',`Mostrati i 150 gruppi più recenti su ${list.length}.`));
};

// Stampa l'elenco completo dei PDF orfani (non solo i 150 gruppi mostrati a video)
App.printOrphanAttachments = function(){
  const st=App._orphanPrint;
  if(!st||!st.orphans.length){ toast('Nessun allegato orfano da stampare','error'); return; }
  const slotLabelOf=s=>{ for(const t of Object.keys(ALLEGATI_SLOTS)){ const x=(ALLEGATI_SLOTS[t]||[]).find(y=>y.slot===s); if(x) return {label:x.label, table:(TABLE_META[t]||{}).label||t}; } return {label:s,table:''}; };
  const list=[...st.orphans].sort((a,b)=>new Date(b.date)-new Date(a.date));
  const now=new Date().toLocaleString('it-IT');
  const rows=list.map((f,i)=>{
    const sl=slotLabelOf(f.slot);
    const isTemp=/^(new_|tmp_)/.test(f.recordId);
    return `<tr><td>${i+1}</td><td>${esc(f.originalName)}</td><td>${esc(sl.label)}</td><td>${esc(sl.table)}</td>`+
      `<td>${f.date?esc(new Date(f.date).toLocaleString('it-IT')):''}</td><td style="text-align:right">${Math.round((f.size||0)/1024)} KB</td>`+
      `<td>${isTemp?'Record senza ID':'Record non più esistente'}</td></tr>`;
  }).join('');
  const html=`<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"/><title>Allegati orfani</title>
  <style>
    @page{size:A4 landscape;margin:12mm}
    body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#111}
    h1{font-size:16px;margin:0 0 4px}
    .sub{color:#555;margin-bottom:10px}
    table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top}
    th{background:#e8edf5}
    thead{display:table-header-group}
    tr{page-break-inside:avoid}
  </style></head><body>
  <h1>Elenco allegati orfani</h1>
  <div class="sub">Stampato il ${esc(now)} · ${list.length} PDF non collegati a nessun record · origine: ${st.base?'cartella allegati del NAS':'browser (modalità locale)'}</div>
  <table><thead><tr><th>#</th><th>Nome file</th><th>Tipo allegato</th><th>Tabella</th><th>Caricato il</th><th>Dimensione</th><th>Stato</th></tr></thead><tbody>${rows}</tbody></table>
  <script>window.onload=function(){window.print();window.onafterprint=function(){window.close();};};<\/script>
  </body></html>`;
  const w=window.open('','_blank');
  if(!w){ toast('Il browser ha bloccato la finestra di stampa: consenti i popup per questo sito','error'); return; }
  w.document.write(html); w.document.close();
};

// ─── BOOT ─────────────────────────────────────────────────────────────────────
window.addEventListener('keydown',e=>App.handleKey(e));
['login-user','login-pass'].forEach(id=>document.getElementById(id)?.addEventListener('keydown',e=>{if(e.key==='Enter')App.login();}));
(async()=>{
  CustomLists.init();
  NasStatus.init();
  try{ await Store.load(); }catch(e){ console.error('Store error:',e); }
  try{ await Promise.all(['dipendenti','contratti','formazione','sorveglianza','aziende'].map(t=>CustomLayout.load(t))); }catch(e){ console.warn('CustomLayout boot load error:',e); }
  try{ await Promise.all(['dipendenti','contratti','formazione','sorveglianza','aziende'].map(t=>CustomCols.load(t))); }catch(e){ console.warn('CustomCols boot load error:',e); }
  // Carica le colonne personalizzate di tutte le ricerche rapide (qs_*) da localStorage + NAS
  try{ await CustomCols.loadAllQs(); }catch(e){ console.warn('CustomCols QS load error:',e); }
  try{ await CustomLists.load(); }catch(e){ console.warn('CustomLists load error:',e); }
  try{ await Promise.all(['dipendenti','contratti','formazione','sorveglianza','dashboard'].map(t=>CustomLabels.load(t))); }catch(e){ console.warn('CustomLabels boot load error:',e); }
  try{ await Promise.all(['dipendenti','contratti','formazione','sorveglianza'].map(t=>CustomQuickSearches.load(t))); }catch(e){ console.warn('CustomQuickSearches boot load error:',e); }
  document.getElementById('loading').classList.add('hidden');
  const _sess=Auth.current();
  if(_sess){ document.getElementById('login-screen').style.display='none'; App.initApp(_sess); }
  else      { document.getElementById('login-screen').style.display='flex'; }

  // ── Sincronizzazione automatica tra PC ───────────────────────────────────
  // Ogni 30 secondi controlla se il NAS ha dati più recenti e li ricarica
  // silenziosamente, aggiornando la tabella visibile se non è aperto un form.
  const POLL_INTERVAL_MS = 30000;
  const TABLES = ['dipendenti','contratti','formazione','sorveglianza','aziende'];

  async function pollForUpdates(){
    const base = Store._nasBase();
    if(!base) return;
    if(document.getElementById('modal-overlay')?.classList.contains('open')) return;

    let changed = false;
    for(const t of TABLES){
      // Tabella con modifiche non inviate: non si sovrascrive mai, si unisce e si reinvia
      if(Store._needsMerge.has(t)){ if(await Store._reconcile(t)) changed = true; continue; }
      if(Store._dirty.has(t)) continue;   // invio in corso
      try{
        const r = await fetch(`${base}/api/${t}`, { cache:'no-store' });
        if(!r.ok) continue;
        const remote = await r.json();
        if(!remote?.rows?.length) continue;
        const local = Store.data[t];
        const remoteCount = remote.rows.length;
        const localCount  = local?.rows?.length ?? -1;
        const remoteLastId = remote.rows[remoteCount-1]?._id ?? '';
        const localLastId  = local?.rows?.[localCount-1]?._id ?? '';
        if(remoteCount !== localCount || remoteLastId !== localLastId){
          Store.data[t] = remote;
          Store._takeSnap(t);
          localStorage.setItem('gest_data_'+t, JSON.stringify(remote));
          changed = true;
        }
      }catch(e){}
    }

    // Sincronizza colonne personalizzate (tabelle + ricerche rapide) tra tutti i PC
    try{
      const kr = await fetch(`${base}/api/colsconfig_keys`, { cache:'no-store' });
      if(kr.ok){
        const { keys } = await kr.json();
        for(const id of (keys||[])){
          try{
            const r2 = await fetch(`${base}/api/colsconfig_${id}`, { cache:'no-store' });
            if(!r2.ok) continue;
            const d = await r2.json();
            if(!Array.isArray(d?.cols)||!d.cols.length) continue;
            const localStr = localStorage.getItem('gest_colscfg_'+id);
            const localCols = localStr ? JSON.parse(localStr) : null;
            if(JSON.stringify(d.cols) !== JSON.stringify(localCols)){
              CustomCols._cache[id] = d.cols;
              localStorage.setItem('gest_colscfg_'+id, JSON.stringify(d.cols));
              changed = true;
            }
          }catch(e){}
        }
      }
    }catch(e){}

    // Elenco delle tipologie di corso (condiviso tra tutti i PC)
    try{ if(await CustomLists.sync()) changed = true; }catch(e){}

    if(changed && Auth.current()){
      const currentView = App.currentView;
      if(currentView && TABLE_META[currentView]) App.renderTable(currentView);
      const badge = document.getElementById('app-version-badge');
      if(badge){
        const orig = badge.textContent;
        badge.textContent = '↻ aggiornato';
        badge.style.color = 'var(--accent)';
        setTimeout(()=>{ badge.textContent = orig; badge.style.color = ''; }, 2000);
      }
    }
  }

  App._poll = pollForUpdates;
  setInterval(pollForUpdates, POLL_INTERVAL_MS);
})();
if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});

// ─── VERSIONE ────────────────────────────────────────────────────────────────
const APP_VERSION = '1.3';
// Versione visibile anche nella schermata di login. Se la pagina HTML in cache è vecchia e non
// contiene l'elemento, lo crea qui, così la scritta compare comunque.
(function(){
  let lv=document.getElementById('login-version');
  if(!lv){
    const wrap=document.querySelector('#login-screen .login-wrap');
    if(wrap){
      lv=document.createElement('div'); lv.id='login-version';
      lv.style.cssText='text-align:center;font-size:12px;color:var(--text3);margin-top:16px';
      wrap.appendChild(lv);
    }
  }
  if(lv) lv.textContent='Versione '+APP_VERSION;
})();


// Campi disponibili per tabella con tipo e opzioni
const ADV_FIELDS = {
  dipendenti: [
    { label:'N° Socio',                field:'N° Socio',                           type:'text' },
    { label:'Cognome',                 field:'Cognome',                            type:'text' },
    { label:'Nome',                    field:'Nome',                               type:'text' },
    { label:'Azienda',                 field:'Azienda',                            type:'select', opts:'aziende' },
    { label:'Stato Dipendente',        field:'Stato Dipendente',                   type:'select', opts:'statoDip' },
    { label:'Stato Socio',             field:'Stato Socio',                        type:'select', opts:'statoSocio' },
    { label:'Mansione',                field:'Mansione',                           type:'select', opts:'mansioni' },
    { label:'Sesso',                   field:'Sesso',                              type:'select', opts:'sesso' },
    { label:'Codice Fiscale',          field:'Codice Fiscale',                     type:'text' },
    { label:'Cittadinanza',            field:'Cittadinanza',                       type:'text' },
    { label:'Data di Nascita',         field:'Data di Nascita',                    type:'date' },
    { label:'Luogo di Nascita',        field:'Luogo di Nascita',                   type:'text' },
    { label:'Indirizzo Residenza',     field:'Indirizzo Residenza',                type:'text' },
    { label:'Comune Residenza',        field:'Comune Residenza',                   type:'text' },
    { label:'CAP',                     field:'CAP',                                type:'text' },
    { label:'Provincia Residenza',     field:'Provincia Residenza',                type:'text' },
    { label:'Telefono Cellulare',      field:'Telefono Cellulare',                 type:'text' },
    { label:'Altro Recapito',          field:'Altro Recapito',                     type:'text' },
    { label:'Email',                   field:'Email',                              type:'text' },
    { label:'Tipo Documento',          field:'Tipo Documento',                     type:'select', opts:'tipoDoc' },
    { label:'Data Rilascio Documento', field:'Data Rilascio Documento',            type:'date' },
    { label:'Scadenza Documento',      field:'Scadenza Documento',                 type:'date' },
    { label:'Appalto / Sede',          field:'Appalto / sede di lavoro',           type:'text' },
    { label:'Data assunzione',         field:'Data assunzione',                    type:'date' },
    { label:'Data fine rapporto',      field:'Data fine rapporto',                 type:'date' },
    { label:'Tipo Permesso',           field:'Tipo permesso',                      type:'select', opts:'tipoPermesso' },
    { label:'Rilasciato da Questura',  field:'Rilasciato da Questura',             type:'text' },
    { label:'Data rilascio Permesso',  field:'Data rilascio Permesso Soggiorno',   type:'date' },
    { label:'Scad. Permesso Soggiorno',field:'Data scadenza Permesso Soggiorno',   type:'date' },
    { label:'Data Delibera Ammissione',field:'Data Delibera Ammissione',           type:'date' },
    { label:'Data Delibera Recesso',   field:'Data Delibera Recesso / Esclusione', type:'date' },
    { label:'Note Dipendenti',        field:'Note',                               type:'text' },
  ],
  contratti: [
    { label:'ID Socio',                field:'Id Dipendente (N° Socio)',            type:'text' },
    { label:'Cognome',                 field:'Cognome',                             type:'text' },
    { label:'Nome',                    field:'Nome',                                type:'text' },
    { label:'Azienda',                 field:'Azienda',                             type:'select', opts:'aziende' },
    { label:'Stato Dipendente',        field:'Stato Dipendente',                    type:'select', opts:'statoDip' },
    { label:'Mansione',                field:'Mansione',                            type:'select', opts:'mansioni' },
    { label:'Matricola',               field:'Matricola',                           type:'text' },
    { label:'Tipologia contrattuale',  field:'Tipologia contrattuale',              type:'select', opts:'tipoContratto' },
    { label:'Tipo orario',             field:'Tipologia orario contrattuale',       type:'select', opts:'orario' },
    { label:'Livello',                 field:'Livello',                             type:'select', opts:'livello' },
    { label:'Ore settimanali',         field:'Ore contrattuali settimanali',        type:'select', opts:'oreSettimanali' },
    { label:'Appalto / Sede',          field:'Appalto / sede di lavoro',            type:'text' },
    { label:'Data Assunzione',         field:'Data Assunzione',                     type:'date' },
    { label:'Scadenza Contratto',      field:'Scadenza Contratto',                  type:'date' },
    { label:'Data fine rapporto',      field:'Data fine rapporto',                  type:'date' },
    { label:'Causa fine rapporto',     field:'Causa fine rapporto',                 type:'select', opts:'causaFine' },
    { label:'Data Proroga 1',          field:'Data Proroga 1',                      type:'date' },
    { label:'Data Proroga 2',          field:'Data Proroga 2',                      type:'date' },
    { label:'Data Proroga 3',          field:'Data Proroga 3',                      type:'date' },
    { label:'Data Proroga 4',          field:'Data Proroga 4',                      type:'date' },
    { label:'Fine periodo 1° ingresso',field:'Fine periodo 1° ingresso ',           type:'date' },
    { label:'Fine 24 mesi',            field:'Fine 24 mesi',                        type:'date' },
    { label:'Requisiti Incentivi',     field:'Requisiti Incentivi',                 type:'select', opts:'incentivi' },
    { label:'Assistenza Sanitaria',    field:'Assistenza Sanitaria integrativa',    type:'select', opts:'assistenza' },
    { label:'Note Contratti',       field:'Note',                                type:'text' },
  ],
  formazione: [
    { label:'ID Socio',                field:'Id Dipendente (N° Socio)',            type:'text' },
    { label:'Cognome',                 field:'Cognome',                             type:'text' },
    { label:'Nome',                    field:'Nome',                                type:'text' },
    { label:'Data di Nascita',         field:'Data di nascita',                     type:'date' },
    { label:'Luogo di nascita',        field:'Luogo di nascita',                    type:'text' },
    { label:'Codice Fiscale',          field:'Codice Fiscale',                      type:'text' },
    { label:'Azienda',                 field:'Azienda',                             type:'select', opts:'aziende' },
    { label:'Stato Dipendente',        field:'Stato Dipendente',                    type:'select', opts:'statoDip' },
    { label:'Mansione',                field:'Mansione',                            type:'select', opts:'mansioni' },
    { label:'Appalto / Sede',          field:'Appalto / sede di lavoro',            type:'text' },
    { label:'Data assunzione',         field:'Data assunzione',                     type:'date' },
    { label:'Tipologia Corso',         field:'Tipologia Corso',                     type:'select', opts:'tipologiaCorso' },
    { label:'Data Corso',              field:'Data Corso',                          type:'date' },
    { label:'Scadenza Corso',          field:'Scadenza Corso',                      type:'date' },
    { label:'Stato Corso',             field:'Stato Corso',                         type:'select', opts:'statoCoro' },
    { label:'Stato Attestato',         field:'Stato Attestato',                     type:'select', opts:'statoAttestato' },
    { label:'Note Formazione',       field:'Note',                                type:'text' },
  ],
  sorveglianza: [
    { label:'ID Socio',                field:'Id Dipendente (N° Socio)',            type:'text' },
    { label:'Cognome',                 field:'Cognome',                             type:'text' },
    { label:'Nome',                    field:'Nome',                                type:'text' },
    { label:'Data di Nascita',         field:'Data di nascita',                     type:'date' },
    { label:'Luogo di nascita',        field:'Luogo di nascita',                    type:'text' },
    { label:'Codice fiscale',          field:'Codice fiscale',                      type:'text' },
    { label:'Azienda',                 field:'Azienda',                             type:'select', opts:'aziende' },
    { label:'Stato Dipendente',        field:'Stato dipendente',                    type:'select', opts:'statoDip' },
    { label:'Mansione',                field:'Mansione',                            type:'select', opts:'mansioni' },
    { label:'Appalto / Sede',          field:'Appalto / sede di lavoro',            type:'text' },
    { label:'Data assunzione',         field:'Data assunzione',                     type:'date' },
    { label:'Data visita medica',      field:'Data visita medica',                  type:'date' },
    { label:'Scadenza Idoneità',       field:'Scadenza Idoneità',                   type:'date' },
    { label:'Stato Idoneità',          field:'Stato idoneità',                      type:'select', opts:'idoneo' },
    { label:'Analisi',                 field:'Analisi',                             type:'select', opts:'analisi' },
    { label:'Data Analisi',            field:'Data Analisi',                        type:'date' },
    { label:'Laboratorio Analisi',     field:'Laboratorio Analisi',                 type:'select', opts:'labAnalisi' },
    { label:'Recapito Telefonico',     field:'Recapito telefonico',                 type:'text' },
    { label:'Note Sorveglianza',       field:'Note',                                type:'text' },
    { label:'Note Analisi',            field:'Note Analisi',                        type:'text' },
    { label:'Note prescrizione',       field:'Note prescrizione',                   type:'text' },
  ],
  aziende: [
    { label:'Denominazione',           field:'Denominazione Ditta',                 type:'text' },
    { label:'Partita IVA',             field:'Partita IVA',                         type:'text' },
    { label:'Codice ATECO',            field:'Codice ATECO',                        type:'text' },
    { label:'PEC',                     field:'PEC',                                 type:'text' },
    { label:'Email',                   field:'Email',                               type:'text' },
  ],
}

// Operatori per tipo di campo
const ADV_OPS_TEXT = [
  { value:'contains',      label:'contiene' },
  { value:'not_contains',  label:'non contiene' },
  { value:'is',            label:'uguale a' },
  { value:'is_not',        label:'diverso da' },
  { value:'starts_with',   label:'inizia con' },
  { value:'ends_with',     label:'termina con' },
  { value:'is_empty',      label:'è vuoto' },
  { value:'is_not_empty',  label:'non è vuoto' },
];
const ADV_OPS_SELECT = [
  { value:'is',            label:'è uguale a' },
  { value:'is_not',        label:'non è uguale a' },
  { value:'is_empty',      label:'è vuoto' },
  { value:'is_not_empty',  label:'non è vuoto' },
];
const ADV_OPS_DATE = [
  { value:'is',              label:'è uguale a' },
  { value:'before',          label:'prima del' },
  { value:'after',           label:'dopo il' },
  { value:'between',         label:"nell'intervallo" },
  { value:'is_empty',        label:'è vuoto' },
  { value:'is_not_empty',    label:'non è vuoto' },
  { value:'today',           label:'Oggi' },
  { value:'yesterday',       label:'Ieri' },
  { value:'tomorrow',        label:'Domani' },
  { value:'today_or_after',  label:'Oggi o dopo' },
  { value:'last_7_days',     label:'Precedenti 7 giorni' },
  { value:'last_30_days',    label:'Precedenti 30 giorni' },
  { value:'last_60_days',    label:'Precedenti 60 giorni' },
  { value:'last_90_days',    label:'Precedenti 90 giorni' },
  { value:'last_120_days',   label:'Precedenti 120 giorni' },
  { value:'next_7_days',     label:'I seguenti 7 giorni' },
  { value:'next_30_days',    label:'I seguenti 30 giorni' },
  { value:'next_60_days',    label:'I seguenti 60 giorni' },
  { value:'next_90_days',    label:'I seguenti 90 giorni' },
  { value:'next_120_days',   label:'I seguenti 120 giorni' },
  { value:'next_n_days',     label:'I seguenti N giorni' },
  { value:'last_n_days',     label:'N giorni precedenti' },
  { value:'last_week',       label:'Ultima settimana' },
  { value:'this_week',       label:'Questa settimana' },
  { value:'next_week',       label:'La prossima settimana' },
  { value:'this_and_last_week',  label:'Attuale e ultima settimana' },
  { value:'this_and_next_week',  label:'Attuale e la prossima settimana' },
  { value:'next_n_weeks',    label:'Le seguenti N settimane' },
  { value:'last_n_weeks',    label:'N settimane precedenti' },
  { value:'last_month',      label:'Il mese scorso' },
  { value:'this_month',      label:'In questo mese' },
  { value:'next_month',      label:'Il mese prossimo' },
  { value:'this_and_last_month', label:'Attuale e il mese scorso' },
  { value:'this_and_next_month', label:'Il mese corrente e il prossimo' },
  { value:'next_n_months',   label:'I seguenti N mesi' },
  { value:'last_n_months',   label:'Ultimi N mesi' },
  { value:'last_year',       label:"L'anno scorso" },
  { value:'this_year',       label:"Quest'anno" },
  { value:'next_year',       label:"L'anno prossimo" },
  { value:'last_2_years',    label:'Ultimi 2 anni' },
  { value:'next_2_years',    label:'Prossimi 2 anni' },
  { value:'this_and_last_year',  label:"Attuale e l'anno scorso" },
  { value:'this_and_next_year',  label:"Attuale e l'anno prossimo" },
  { value:'next_n_years',    label:'I seguenti N anni' },
  { value:'last_n_years',    label:'N anni precedenti' },
];

let _advRowCount = 0;
let _advTable = '';
let _advCriteria = [];

App.advCriteria = [];
App.advCustomFilterKey = null;
App.advCompanyFilter = null;

App.openAdvSearch = function(t){
  if(!TABLE_META[t]){ toast('Ricerca avanzata non disponibile per questa vista','error'); return; }
  _advTable = t;
  _advRowCount = 0;
  App.advCriteria = [];
  App.advCustomFilterKey = null;
  App.advCompanyFilter = null;

  document.getElementById('modal-title').textContent = '🔍 Ricerca Avanzata — '+TABLE_META[t].label;
  document.getElementById('modal-body').innerHTML = `
    <div class="adv-info">
      Aggiungi uno o più criteri. Tra un criterio e l'altro appare il connettore
      <strong style="color:var(--accent)">AND</strong> (devono essere entrambi veri) oppure
      <strong style="color:var(--warn)">OR</strong> (basta uno dei due) — cliccaci sopra per cambiarlo.
    </div>
    <div id="adv-rows"></div>
    <button type="button" class="btn btn-ghost" style="margin-top:12px;font-size:13px;color:var(--accent);border-color:var(--accent)" onclick="App.addAdvRow()">
      ＋ Aggiungi criterio di ricerca
    </button>`;

  document.getElementById('modal-footer').innerHTML = `
    <button class="btn btn-ghost" onclick="App.resetAdvFilters()">↺ Reset</button>
    <button class="btn btn-ghost" onclick="App.closeModal()">Annulla</button>
    <button class="btn btn-primary" onclick="App.applyAdvSearch()">🔍 Cerca</button>`;

  // Add first row automatically
  App.addAdvRow();
  App.openModal();
};

App.addAdvRow = function(){
  try{
  const t = _advTable;
  const fields = ADV_FIELDS[t] || [];
  console.log('addAdvRow: t=',t,'fields=',fields.length);
  const rowId = _advRowCount++;
  const isFirst = rowId === 0;

  const fieldOpts = fields.map(f =>
    `<option value="${esc(f.field)}">${esc(f.label)}</option>`
  ).join('');

  const row = document.createElement('div');
  row.className = 'adv-row';
  row.id = 'adv-row-'+rowId;
  row.innerHTML = `
    ${!isFirst ? `<div class="adv-connector">
      <button type="button" class="adv-conn-btn active" id="adv-conn-${rowId}" data-val="AND" onclick="App.toggleConnector(${rowId})">AND</button>
      <span class="adv-conn-hint">clicca per cambiare in OR</span>
    </div>` : ''}
    <div class="adv-row-inner">
      <select class="adv-select adv-field-sel" onchange="App.onAdvFieldChange(${rowId})">
        <option value="">— seleziona campo —</option>
        ${fieldOpts}
      </select>
      <select class="adv-select adv-op-sel" id="adv-op-${rowId}">
        <option value="contains">contiene</option>
      </select>
      <div class="adv-val-wrap" id="adv-val-wrap-${rowId}">
        <input type="text" class="adv-input" id="adv-val-${rowId}" placeholder="valore..."/>
      </div>
      <button type="button" class="adv-del-btn" onclick="document.getElementById('adv-row-${rowId}').remove()" title="Rimuovi">✕</button>
    </div>`;
  document.getElementById('adv-rows').appendChild(row);
  }catch(e){ console.error('addAdvRow error:', e); }
};

App.toggleConnector = function(rowId){
  const btn = document.getElementById('adv-conn-'+rowId);
  if(!btn) return;
  if(btn.dataset.val === 'AND'){
    btn.dataset.val = 'OR';
    btn.textContent = 'OR';
    btn.classList.remove('active');
    btn.classList.add('or');
    btn.title = 'Clicca per cambiare in AND';
    btn.nextElementSibling.textContent = 'clicca per cambiare in AND';
  } else {
    btn.dataset.val = 'AND';
    btn.textContent = 'AND';
    btn.classList.remove('or');
    btn.classList.add('active');
    btn.title = 'Clicca per cambiare in OR';
    btn.nextElementSibling.textContent = 'clicca per cambiare in OR';
  }
};

App.onAdvFieldChange = function(rowId){
  const t = _advTable;
  const fields = ADV_FIELDS[t] || [];
  const row = document.getElementById('adv-row-'+rowId);
  const fieldSel = row.querySelector('.adv-field-sel');
  const fieldName = fieldSel.value;
  const fieldDef = fields.find(f => f.field === fieldName);
  if(!fieldDef) return;

  // Update operators
  const opSel = document.getElementById('adv-op-'+rowId);
  let ops;
  if(fieldDef.type === 'date')   ops = ADV_OPS_DATE;
  else if(fieldDef.type === 'select') ops = ADV_OPS_SELECT;
  else ops = ADV_OPS_TEXT;
  opSel.innerHTML = ops.map(o=>`<option value="${o.value}">${o.label}</option>`).join('');
  opSel.onchange = () => App.onAdvOpChange(rowId, fieldDef);

  // Show initial value input
  App.onAdvOpChange(rowId, fieldDef);
};

App.onAdvOpChange = function(rowId, fieldDef){
  const opSel = document.getElementById('adv-op-'+rowId);
  const op = opSel.value;
  const wrap = document.getElementById('adv-val-wrap-'+rowId);

  // No-value operators
  const NO_VALUE_OPS = ['is_empty','is_not_empty','today','yesterday','tomorrow','today_or_after',
    'last_7_days','last_30_days','last_60_days','last_90_days','last_120_days',
    'next_7_days','next_30_days','next_60_days','next_90_days','next_120_days',
    'last_week','this_week','next_week','this_and_last_week','this_and_next_week',
    'last_month','this_month','next_month','this_and_last_month','this_and_next_month',
    'last_year','this_year','next_year','last_2_years','next_2_years',
    'this_and_last_year','this_and_next_year'];
  if(NO_VALUE_OPS.includes(op)){
    wrap.innerHTML = '<span style="color:var(--text3);font-size:12px;line-height:36px">nessun valore richiesto</span>';
    return;
  }
  // Operatori che richiedono un numero N
  const N_VALUE_OPS = ['next_n_days','last_n_days','next_n_weeks','last_n_weeks','next_n_months','last_n_months','next_n_years','last_n_years'];
  if(N_VALUE_OPS.includes(op)){
    wrap.innerHTML = '<input type="number" min="1" class="adv-input" id="adv-val-'+rowId+'" placeholder="N giorni/settimane/mesi/anni" style="width:200px"/>';
    return;
  }

  // Date range
  if(op === 'between' && fieldDef.type === 'date'){
    wrap.innerHTML = `
      <input type="date" class="adv-input" id="adv-val-${rowId}" placeholder="da"/>
      <span style="color:var(--text3);font-size:13px;padding:0 4px">—</span>
      <input type="date" class="adv-input" id="adv-val2-${rowId}" placeholder="a"/>`;
    return;
  }

  // Select field
  if(fieldDef.type === 'select' && (op === 'is' || op === 'is_not')){
    const opts = OPT[fieldDef.opts] || [];
    wrap.innerHTML = `<select class="adv-input" id="adv-val-${rowId}">
      <option value="">— seleziona —</option>
      ${opts.map(o=>`<option value="${esc(o)}">${esc(o)}</option>`).join('')}
    </select>`;
    return;
  }

  // Date single
  if(fieldDef.type === 'date'){
    wrap.innerHTML = `<input type="date" class="adv-input" id="adv-val-${rowId}"/>`;
    return;
  }

  // Text default
  wrap.innerHTML = `<input type="text" class="adv-input" id="adv-val-${rowId}" placeholder="valore..."/>`;
};

App.applyAdvSearch = function(){
  const t = _advTable;
  const fields = ADV_FIELDS[t] || [];
  const criteria = [];

  document.querySelectorAll('.adv-row').forEach(row => {
    const fieldSel = row.querySelector('.adv-field-sel');
    const opSel = row.querySelector('.adv-op-sel');
    if(!fieldSel || !fieldSel.value) return;
    const fieldName = fieldSel.value;
    const op = opSel ? opSel.value : 'contains';
    const fieldDef = fields.find(f => f.field === fieldName);
    if(!fieldDef) return;

    const rowId = row.id.replace('adv-row-','');
    const val1El = document.getElementById('adv-val-'+rowId);
    const val2El = document.getElementById('adv-val2-'+rowId);
    const val1 = val1El ? val1El.value.trim() : '';
    const val2 = val2El ? val2El.value.trim() : '';

    // Read connector (AND/OR) - first row has no connector, defaults to AND
    const connBtn = document.getElementById('adv-conn-'+rowId);
    const connector = connBtn ? connBtn.dataset.val : 'AND';

    criteria.push({ field: fieldName, fieldDef, op, val1, val2, connector });
  });

  App.advCriteria = criteria;
  App.filter = '';
  document.getElementById('search-input').value = '';
  App.page = 1;
  App.closeModal();
  App.renderTable(t);
  if(criteria.length) toast(`${criteria.length} filtro/i attivo/i — ${App.filtered.length} risultati`);
};

App.resetAdvFilters = function(){
  App.advCriteria = [];
  App.advCustomFilterKey = null;
  App.advCompanyFilter = null;
  App.filter = '';
  const si = document.getElementById('search-input');
  if(si) si.value = '';
  const ar = document.getElementById('adv-rows');
  if(ar){ ar.innerHTML = ''; _advRowCount = 0; App.addAdvRow(); }
  // Ripristina le colonne originali se erano state cambiate da una ricerca rapida
  if(App._qsColsBackup){
    const { table, cols, isDefault } = App._qsColsBackup;
    if(isDefault){ delete CustomCols._cache[table]; }
    else { CustomCols._cache[table] = cols; }
    App._qsColsBackup = null;
    App.renderTable(table);
  }
};

// ── Date helpers ──────────────────────────────────────────────────────────────
function advParseDate(s){
  if(!s) return null;
  const p = s.split(/[\/\-]/);
  if(p.length !== 3) return null;
  const d = p[0].length===4
    ? new Date(p[0]+'-'+p[1]+'-'+p[2])
    : new Date(p[2]+'-'+p[1]+'-'+p[0]);
  return isNaN(d) ? null : d;
}
function advDateISO(s){
  const d = advParseDate(s);
  if(!d) return '';
  return d.toISOString().slice(0,10);
}
function todayISO(){ return new Date().toISOString().slice(0,10); }
function daysAgoISO(n){ const d=new Date(); d.setDate(d.getDate()-n); return d.toISOString().slice(0,10); }
function daysAheadISO(n){ const d=new Date(); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); }

function advMatchesCriteria(row, criteria){
  if(!criteria.length) return true;
  // Evaluate using AND/OR connectors
  // Group criteria into AND/OR chains
  // Logic: evaluate left to right, connector applies between previous result and current
  let result = evalCriterion(row, criteria[0]);
  for(let i = 1; i < criteria.length; i++){
    const c = criteria[i];
    const cur = evalCriterion(row, c);
    if(c.connector === 'OR'){
      result = result || cur;
    } else {
      result = result && cur;
    }
  }
  return result;
}

function evalCriterion(row, c){
    const rawVal = String(row[c.field]||'').trim();
    const { op, val1, val2 } = c;

    // No-value ops
    if(op==='is_empty')     return !rawVal;
    if(op==='is_not_empty') return !!rawVal;

    // Date-relative ops
    const today = todayISO();
    const yesterday = daysAgoISO(1);
    const rowISO = advDateISO(rawVal);
    if(op==='today')         return rowISO === today;
    if(op==='yesterday')     return rowISO === yesterday;
    if(op==='last_7_days')   return rowISO >= daysAgoISO(7)   && rowISO <= today;
    if(op==='last_30_days')  return rowISO >= daysAgoISO(30)  && rowISO <= today;
    if(op==='last_60_days')  return rowISO >= daysAgoISO(60)  && rowISO <= today;
    if(op==='last_90_days')  return rowISO >= daysAgoISO(90)  && rowISO <= today;
    if(op==='last_120_days') return rowISO >= daysAgoISO(120) && rowISO <= today;
    if(op==='next_7_days')   return rowISO >= today && rowISO <= daysAheadISO(7);
    if(op==='next_30_days')  return rowISO >= today && rowISO <= daysAheadISO(30);
    if(op==='next_60_days')  return rowISO >= today && rowISO <= daysAheadISO(60);
    if(op==='next_90_days')  return rowISO >= today && rowISO <= daysAheadISO(90);
    if(op==='next_120_days') return rowISO >= today && rowISO <= daysAheadISO(120);
    if(op==='tomorrow'){     const t=daysAheadISO(1); return rowISO===t; }
    if(op==='today_or_after') return rowISO >= today;
    // Settimane
    if(op==='last_week'){
      const now=new Date(); const dow=now.getDay()||7;
      const lm=new Date(now); lm.setDate(now.getDate()-dow-6);
      const ls=new Date(now); ls.setDate(now.getDate()-dow);
      return rowISO>=lm.toISOString().slice(0,10) && rowISO<=ls.toISOString().slice(0,10);
    }
    if(op==='this_week'){
      const now=new Date(); const dow=now.getDay()||7;
      const wm=new Date(now); wm.setDate(now.getDate()-dow+1);
      const ws=new Date(now); ws.setDate(now.getDate()-dow+7);
      return rowISO>=wm.toISOString().slice(0,10) && rowISO<=ws.toISOString().slice(0,10);
    }
    if(op==='next_week'){
      const now=new Date(); const dow=now.getDay()||7;
      const nm=new Date(now); nm.setDate(now.getDate()-dow+8);
      const ns=new Date(now); ns.setDate(now.getDate()-dow+14);
      return rowISO>=nm.toISOString().slice(0,10) && rowISO<=ns.toISOString().slice(0,10);
    }
    if(op==='this_and_last_week') return rowISO>=daysAgoISO(13) && rowISO<=daysAheadISO(6);
    if(op==='this_and_next_week') return rowISO>=daysAgoISO(6)  && rowISO<=daysAheadISO(13);
    if(op==='next_n_weeks'){  const n=parseInt(val1)||1; return rowISO>=today && rowISO<=daysAheadISO(n*7); }
    if(op==='last_n_weeks'){  const n=parseInt(val1)||1; return rowISO>=daysAgoISO(n*7) && rowISO<=today; }
    // Mesi
    if(op==='this_month'){    const m=today.slice(0,7); return rowISO.startsWith(m); }
    if(op==='last_month'){
      const d=new Date(); d.setMonth(d.getMonth()-1);
      return rowISO.startsWith(d.toISOString().slice(0,7));
    }
    if(op==='next_month'){
      const d=new Date(); d.setMonth(d.getMonth()+1);
      return rowISO.startsWith(d.toISOString().slice(0,7));
    }
    if(op==='this_and_last_month'){
      const d=new Date(); d.setMonth(d.getMonth()-1);
      return rowISO.startsWith(today.slice(0,7)) || rowISO.startsWith(d.toISOString().slice(0,7));
    }
    if(op==='this_and_next_month'){
      const d=new Date(); d.setMonth(d.getMonth()+1);
      return rowISO.startsWith(today.slice(0,7)) || rowISO.startsWith(d.toISOString().slice(0,7));
    }
    if(op==='next_n_months'){ const n=parseInt(val1)||1; return rowISO>=today && rowISO<=daysAheadISO(n*30); }
    if(op==='last_n_months'){ const n=parseInt(val1)||1; return rowISO>=daysAgoISO(n*30) && rowISO<=today; }
    // Anni
    if(op==='this_year'){     return rowISO.startsWith(today.slice(0,4)); }
    if(op==='last_year'){
      const y=(parseInt(today.slice(0,4))-1).toString(); return rowISO.startsWith(y);
    }
    if(op==='next_year'){
      const y=(parseInt(today.slice(0,4))+1).toString(); return rowISO.startsWith(y);
    }
    if(op==='last_2_years'){  return rowISO>=daysAgoISO(730) && rowISO<=today; }
    if(op==='next_2_years'){  return rowISO>=today && rowISO<=daysAheadISO(730); }
    if(op==='this_and_last_year'){
      const y=today.slice(0,4); const py=(parseInt(y)-1).toString();
      return rowISO.startsWith(y)||rowISO.startsWith(py);
    }
    if(op==='this_and_next_year'){
      const y=today.slice(0,4); const ny=(parseInt(y)+1).toString();
      return rowISO.startsWith(y)||rowISO.startsWith(ny);
    }
    if(op==='next_n_years'){  const n=parseInt(val1)||1; return rowISO>=today && rowISO<=daysAheadISO(n*365); }
    if(op==='last_n_years'){  const n=parseInt(val1)||1; return rowISO>=daysAgoISO(n*365) && rowISO<=today; }
    if(op==='next_n_days'){   const n=parseInt(val1)||1; return rowISO>=today && rowISO<=daysAheadISO(n); }
    if(op==='last_n_days'){   const n=parseInt(val1)||1; return rowISO>=daysAgoISO(n) && rowISO<=today; }

    // Date with value
    if(op==='before')   return rowISO && rowISO < val1;
    if(op==='after')    return rowISO && rowISO > val1;
    if(op==='between')  return rowISO && rowISO >= val1 && rowISO <= val2;

    // Text/select ops
    const rv = rawVal.toLowerCase();
    const v1 = val1.toLowerCase();
    // Equivalenza: "non in forza" e "non attivo" sono lo stesso stato in tabelle diverse
    const NON_ATTIVO_EQUIV = ['cessato','non attivo'];
    const rvNorm = NON_ATTIVO_EQUIV.includes(rv) ? 'non_attivo_equiv' : rv;
    const v1Norm = NON_ATTIVO_EQUIV.includes(v1) ? 'non_attivo_equiv' : v1;
    if(op==='is')           return rvNorm === v1Norm;
    if(op==='is_not')       return rvNorm !== v1Norm;
    if(op==='contains')     return rv.includes(v1);
    if(op==='not_contains') return !rv.includes(v1);
    if(op==='starts_with')  return rv.startsWith(v1);
    if(op==='ends_with')    return rv.endsWith(v1);
  return true;
}

// Override renderTable to support advCriteria
App.renderTable = function(t){
  const all=Store.getRows(t), cols=dispCols(t), meta=TABLE_META[t], canEdit=Auth.canEdit();

  let rows=all;
  if(this.filter){
    const terms=this.filter.split(/\s+/).filter(x=>x.length>0);
    rows=all.filter(r=>{
      const allValues=Object.values(r).map(v=>String(v||'').toLowerCase()).join(' ');
      return terms.every(x=>allValues.includes(x));
    });
  }
  if(this.advCriteria && this.advCriteria.length){
    rows=rows.filter(r=>advMatchesCriteria(r, this.advCriteria));
  }
  if(this.advCustomFilterKey){
    rows=applyCustomFilter(this.advCustomFilterKey, rows, this.advCompanyFilter);
  }
  if(this.sortCol){
    const sc=this.sortCol, sd=this.sortDir;
    rows=[...rows].sort((a,b)=>{
      const va=String(a[sc]||'').toLowerCase(), vb=String(b[sc]||'').toLowerCase();
      return va<vb?-sd:va>vb?sd:0;
    });
  } else {
    // Default: ordine di inserimento (più recente prima) tramite _id
    rows=[...rows].sort((a,b)=>{
      const ia=String(a._id||''), ib=String(b._id||'');
      if(!ia && !ib) return 0;
      if(!ia) return 1;
      if(!ib) return -1;
      // _id starts with timestamp in base36 — compare as strings (lexicographic = chronological)
      const ta=ia.slice(0,8), tb=ib.slice(0,8);
      return tb.localeCompare(ta); // newest first
    });
  }
  // Filtra le società nascoste per l'utente corrente
  const _hiddenCos2 = Auth.hiddenCompanies();
  if(_hiddenCos2.length){
    rows = rows.filter(r=>{
      const az = String(r['Azienda']||r['azienda']||'').toLowerCase();
      return !_hiddenCos2.some(h=>az.includes(h.toLowerCase()));
    });
  }
  this.filtered=rows;
  const tot=rows.length, tp=Math.max(1,Math.ceil(tot/this.pageSize));
  if(this.page>tp)this.page=tp;
  const s0=(this.page-1)*this.pageSize, page=rows.slice(s0,s0+this.pageSize);

  const advCount=(this.advCriteria?this.advCriteria.length:0) + (this.advCustomFilterKey?1:0);
  const advBadge=advCount?`<span style="background:var(--accent);color:#fff;border-radius:12px;padding:1px 8px;font-size:11px;margin-left:4px">${advCount} filtri</span>`:'';
  const resetBtn=advCount?`<button class="btn btn-ghost" style="font-size:12px;color:var(--danger)" onclick="App.advCriteria=[];App.advCustomFilterKey=null;App.advCompanyFilter=null;App.resetAdvFilters();App.renderTable('${t}')">✕ Rimuovi filtri</button>`:'';

  // Selezione multipla: mantiene gli _id selezionati attraverso paginazione/filtri (this.selected)
  if(!this.selected) this.selected = new Set();
  if(this._selectedTable !== t){ this.selected = new Set(); this._selectedTable = t; } // cambio tabella: azzera selezione
  const pageIds = page.map(r=>r._id);
  const allPageSelected = pageIds.length>0 && pageIds.every(id=>this.selected.has(id));

  const ths=`<th style="width:34px"><input type="checkbox" ${allPageSelected?'checked':''} onchange="App.toggleSelectAllPage('${t}',this.checked)" title="Seleziona tutti in questa pagina"/></th>`+
    `<th style="width:100px">Azioni</th>`+
    cols.map(c=>{
      const label = c==='__proroga_max' ? 'Proroga' : c;
      return `<th class="${this.sortCol===c?'sorted':''}" onclick="App.sortBy('${esc(c)}')">${esc(label)} <span class="sort-icon">${this.sortCol===c?(this.sortDir===1?'↑':'↓'):'↕'}</span></th>`;
    }).join('');
  // Per Dipendenti, Stato Dipendente e Mansione vengono sincronizzati dal contratto
  // associato (per N° Socio) anche nella vista a elenco, non solo nel form di modifica.
  const normalizeNSocioList = s => String(s||'').trim().replace(',', '.').toUpperCase();
  let contrattiByNSocio = null;
  if(t==='dipendenti'){
    contrattiByNSocio = {};
    Store.getRows('contratti').forEach(c=>{
      const key = normalizeNSocioList(c['Id Dipendente (N° Socio)']);
      if(key) contrattiByNSocio[key] = c;
    });
  }
  const trs=page.map(row=>{
    const oi=all.indexOf(row);
    const isSel = this.selected.has(row._id);
    const tds=cols.map(c=>{
      // Colonna virtuale: proroga più futura tra Data Proroga 1-4
      if(c==='__proroga_max'){
        const proroghe = ['Data Proroga 1','Data Proroga 2','Data Proroga 3','Data Proroga 4']
          .map(k=>row[k]||'').filter(d=>d.trim());
        if(!proroghe.length) return `<td style="color:var(--text3)">—</td>`;
        // Ordina le date e prende la più futura (parseDate gestisce DD-MM-YYYY e YYYY-MM-DD)
        const sorted = proroghe.sort((a,b)=>{
          const pa=a.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/), pb=b.match(/^(\d{2})[\/\-](\d{2})[\/\-](\d{4})$/);
          const da=pa?`${pa[3]}-${pa[2]}-${pa[1]}`:a, db=pb?`${pb[3]}-${pb[2]}-${pb[1]}`:b;
          return da>db?1:-1;
        });
        const latest = sorted[sorted.length-1];
        return `<td title="${esc(latest)}">${esc(latest)}</td>`;
      }
      let v=row[c]??'';
      if(t==='dipendenti' && ['Stato Dipendente','Mansione','Data assunzione','Data fine rapporto'].includes(c)){
        const contratto = contrattiByNSocio[normalizeNSocioList(row['N° Socio'])];
        if(contratto){
          const contrattoVal = c==='Data assunzione'
            ? (contratto['Data Assunzione'] || contratto['Data assunzione'])
            : contratto[c];
          v = contrattoVal ?? v;
        }
      }
      return meta.status===c?'<td>'+pill(v)+'</td>':`<td title="${esc(v)}">${esc(v)}</td>`;
    }).join('');
    const actView=`<button class="icon-btn view" title="Visualizza" onclick="App.openView('${t}',${oi})">👁</button>`;
    const actMod=Auth.can('edit')?`<button class="icon-btn" title="Modifica" onclick="App.openEdit('${t}',${oi})">✎</button>`:'';
    const actDel=Auth.can('delete')?`<button class="icon-btn danger" title="Elimina" onclick="App.confirmDelete('${t}',${oi})">✕</button>`:'';
    const actionsTd=`<td><div class="td-actions">${actView}${actMod}${actDel}</div></td>`;
    const checkboxTd=`<td><input type="checkbox" ${isSel?'checked':''} onchange="App.toggleSelectRow('${t}','${row._id}',this.checked)"/></td>`;
    return`<tr class="${isSel?'row-selected':''}">${checkboxTd}${actionsTd}${tds}</tr>`;
  }).join('')||'<tr><td colspan="99" style="text-align:center;color:var(--text3);padding:36px">Nessun risultato</td></tr>';

  const selCount = this.selected.size;
  const bulkBar = selCount>0 ? `
    <div class="bulk-edit-bar" style="display:flex;align-items:center;gap:10px;background:#eff6ff;border:1px solid var(--accent);border-radius:8px;padding:8px 14px;margin-bottom:10px">
      <span style="font-weight:600;font-size:13px;color:var(--accent)">${selCount} selezionat${selCount===1?'o':'i'}</span>
      ${Auth.can('edit')?`<button class="btn btn-primary" style="font-size:13px" onclick="App.openBulkEdit('${t}')">✎ Modifica campo per tutti</button>`:''}
      ${Auth.can('delete')?`<button class="btn btn-ghost" style="font-size:13px;color:var(--danger);border-color:#fca5a5" onclick="App.bulkDelete('${t}')">✕ Elimina selezionati</button>`:''}
      <button class="btn btn-ghost" style="font-size:13px;margin-left:auto" onclick="App.clearSelection('${t}')">Deseleziona tutto</button>
    </div>` : '';

  let pgs='';const mB=7,sP=Math.max(1,Math.min(this.page-3,tp-mB+1)),eP=Math.min(tp,sP+mB-1);
  for(let i=sP;i<=eP;i++)pgs+=`<button class="page-btn ${i===this.page?'active':''}" onclick="App.goPage(${i})">${i}</button>`;

  document.getElementById('content').innerHTML=`
    <div class="table-wrap">
      <div class="table-toolbar">
        <span style="font-size:14px;color:var(--text2);font-weight:600">${meta.label}${advBadge}</span>
        ${resetBtn}
        ${this.sortCol?`<button class="btn btn-ghost" style="font-size:12px" onclick="App.sortCol=null;App.sortDir=1;App.renderTable('${t}')" title="Torna all'ordine di inserimento">↺ Ordine inserimento</button>`:''}
        <span class="record-count">${this.filter||advCount?tot+' filtrati / ':''}${all.length} totali</span>
        ${Auth.can('quick_search')?`<button class="btn btn-ghost" style="font-size:13px;background:var(--accent);color:#fff;border-color:var(--accent)" onclick="App.openQuickSearches('${t}')">⚡ Ricerche Rapide</button>`:''}
        ${Auth.can('adv_search')?`<button class="btn btn-ghost" style="font-size:13px;border-color:var(--accent);color:var(--accent)" onclick="App.openAdvSearch('${t}')">🔍 Ricerca Avanzata</button>`:''}
        ${Auth.can('export')?`<button class="btn btn-ghost" style="font-size:13px" onclick="App.exportXLSX('${t}')">↓ Excel</button>`:''}
        ${Auth.can('import')?`<button class="btn btn-ghost" style="font-size:13px" onclick="App.importXLSX('${t}')">↑ Importa</button>`:''}
        ${Auth.can('print')?`<button class="btn btn-ghost" style="font-size:13px" onclick="App.printTable('${t}')">🖨 Stampa</button>`:''}
        ${Auth.can('clear_table')?`<button class="btn btn-ghost" style="font-size:13px;color:var(--danger);border-color:#fca5a5" onclick="App.clearTable('${t}')">🗑 Svuota</button>`:''}
        ${Auth.isAdmin()&&t==='formazione'?`<button class="btn btn-ghost" style="font-size:13px" onclick="event.stopPropagation();App.openCourseManager()" title="Aggiungi o rimuovi voci dal menu Tipologia Corso">📚 Corsi</button>`:''}
        ${Auth.isAdmin()&&TABLE_META[t]?`<button class="btn btn-ghost" style="font-size:13px" onclick="event.stopPropagation();App.openColsEditor('${t}')" title="Scegli quali colonne mostrare nell'elenco">⚙ Colonne</button>`:''}
        ${Auth.isAdmin()?`<button class="btn btn-ghost" style="font-size:13px" onclick="App.openLayoutEditor('${t}')" title="Personalizza l'ordine e la posizione dei campi (solo admin)">🧩 Personalizza Layout</button>`:''}
      </div>
      ${bulkBar}
      <div class="table-scroll"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>
      <div class="pagination">
        <span class="page-info">${s0+1}–${Math.min(s0+this.pageSize,tot)} di ${tot}</span>
        <button class="page-btn" onclick="App.goPage(1)" ${this.page===1?'disabled':''}>«</button>
        <button class="page-btn" onclick="App.goPage(${this.page-1})" ${this.page===1?'disabled':''}>‹</button>
        ${pgs}
        <button class="page-btn" onclick="App.goPage(${this.page+1})" ${this.page===tp?'disabled':''}>›</button>
        <button class="page-btn" onclick="App.goPage(${tp})" ${this.page===tp?'disabled':''}>»</button>
      </div>
    </div>`;
};

// ─── RICERCHE RAPIDE ──────────────────────────────────────────────────────────

// Elenco aziende con etichetta breve, usato per generare automaticamente una ricerca
// rapida per ogni singola azienda (oltre alla versione "Tutte le aziende" già esistente).
const COMPANIES = [
  { value:'ALIANTE Soc. Coop.',          short:'ALIANTE' },
  { value:'CAPITOLINA LOGISTICA Scarl',  short:'CAPITOLINA LOGISTICA' },
  { value:'FIPAM  Scarl',                short:'FIPAM' },
  { value:'SERIAM Scarl',                short:'SERIAM' },
  { value:'CONSORZIO CAPITOLINA Srl',    short:'CONSORZIO CAPITOLINA' },
  { value:'SNA Servizi & Management Srl',short:'SNA' },
  { value:"SOCIETA' CESTINO",            short:'CESTINO' },
];

// Genera le varianti per-azienda di una ricerca rapida "base": stessa configurazione,
// ma con un criterio aggiuntivo che filtra per una singola azienda. L'id, la label e la
// descrizione vengono prefissati col nome breve dell'azienda per distinguerle a colpo d'occhio.
// IMPORTANTE: il filtro usa "contains" con la parola chiave breve (es. "ALIANTE") invece di un
// confronto esatto con il nome completo, perché nei dati reali il nome azienda può comparire
// con piccole variazioni (es. "ALIANTE Soc. Coop." vs "ALIANTE Soc. Coop" senza punto finale,
// o "FIPAM  Scarl" vs "FIPAM Soc. Coop.") — un match esatto escluderebbe alcuni dipendenti
// che invece compaiono correttamente nella ricerca generale "Tutte le Aziende".
function perCompanyVariants(base){
  return COMPANIES.map(({short}) => ({
    ...base,
    id: `${base.id}_${short.toLowerCase().replace(/[^a-z0-9]/g,'_')}`,
    label: `${short} — ${base.label}`,
    desc: `${base.desc} (${short})`,
    criteria: base.criteria ? [
      ...base.criteria,
      { field:'Azienda', fieldDef:{type:'select'}, op:'contains', val1:short, val2:'', connector:'AND' },
    ] : base.criteria,
    // Se la ricerca usa un customFilter, lo manteniamo identico ma aggiungiamo il filtro azienda
    // come ulteriore step applicato dopo (vedi applyCustomFilter, che lo gestisce per nome chiave).
    _companyFilter: base.customFilter ? short : undefined,
    _baseId: base.id, // preserva sempre l'id originale, per identificare correttamente la ricerca "madre"
  }));
}

// Restituisce le colonne personalizzate per una ricerca rapida.
// Prima cerca per l'id completo della variante (es. qs_custom_abc_aliante),
// poi per l'id base (es. qs_custom_abc) — così le colonne impostate alla creazione
// si applicano a tutte le varianti per azienda.
function getQsCustomCols(s){
  const direct = CustomCols.get('qs_'+s.id, null);
  if(direct && direct.length) return direct;
  const baseId = s._baseId || s._customBaseId;
  if(baseId){
    const base = CustomCols.get('qs_'+baseId, null);
    if(base && base.length) return base;
  }
  // Prova anche con l'id senza il suffisso azienda (ultimo tentativo)
  const idWithoutCompany = s.id.replace(/_[^_]+$/, '');
  if(idWithoutCompany !== s.id){
    const stripped = CustomCols.get('qs_'+idWithoutCompany, null);
    if(stripped && stripped.length) return stripped;
  }
  return null;
}

const QUICK_SEARCHES = {
  dipendenti: [
    {
      id:'aliante_soci', icon:'👥',
      label:'ALIANTE — Elenco Soci per Assemblee',
      desc:'Soci ATTIVI di ALIANTE Soc. Coop.',
      table:'dipendenti',
      cols:['N° Socio','Cognome','Nome','Data Delibera Ammissione','Note'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains', val1:'ALIANTE', val2:'', connector:'AND'},
        {field:'Stato Socio',    fieldDef:{type:'select'}, op:'is', val1:'ATTIVO',              val2:'', connector:'AND'},
      ]
    },
    {
      id:'capitolina_soci', icon:'👥',
      label:'CAPITOLINA LOGISTICA — Elenco Soci per Assemblee',
      desc:'Soci ATTIVI di CAPITOLINA LOGISTICA Scarl',
      table:'dipendenti',
      cols:['N° Socio','Cognome','Nome','Data Delibera Ammissione','Note'],
      criteria:[
        {field:'Azienda',     fieldDef:{type:'select'}, op:'contains', val1:'CAPITOLINA LOGISTICA', val2:'', connector:'AND'},
        {field:'Stato Socio', fieldDef:{type:'select'}, op:'is', val1:'ATTIVO',                     val2:'', connector:'AND'},
      ]
    },
    {
      id:'fipam_soci', icon:'👥',
      label:'FIPAM — Elenco Soci per Assemblee',
      desc:'Soci ATTIVI di FIPAM Scarl',
      table:'dipendenti',
      cols:['N° Socio','Cognome','Nome','Data Delibera Ammissione','Note'],
      criteria:[
        {field:'Azienda',     fieldDef:{type:'select'}, op:'contains', val1:'FIPAM', val2:'', connector:'AND'},
        {field:'Stato Socio', fieldDef:{type:'select'}, op:'is', val1:'ATTIVO',       val2:'', connector:'AND'},
      ]
    },
    {
      id:'seriam_soci', icon:'👥',
      label:'SERIAM — Elenco Soci per Assemblee',
      desc:'Soci ATTIVI di SERIAM Scarl',
      table:'dipendenti',
      cols:['N° Socio','Cognome','Nome','Data Delibera Ammissione','Note'],
      criteria:[
        {field:'Azienda',     fieldDef:{type:'select'}, op:'contains', val1:'SERIAM', val2:'', connector:'AND'},
        {field:'Stato Socio', fieldDef:{type:'select'}, op:'is', val1:'ATTIVO',       val2:'', connector:'AND'},
      ]
    },
    {
      id:'aliante_permessi', icon:'🌍',
      label:'ALIANTE — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti ALIANTE con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'ALIANTE', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',                   val2:'', connector:'AND'},
      ]
    },
    {
      id:'capitolina_permessi', icon:'🌍',
      label:'CAPITOLINA LOGISTICA — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti CAPITOLINA LOGISTICA con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'CAPITOLINA LOGISTICA', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',                           val2:'', connector:'AND'},
      ]
    },
    {
      id:'fipam_permessi', icon:'🌍',
      label:'FIPAM — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti FIPAM con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'FIPAM', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',             val2:'', connector:'AND'},
      ]
    },
    {
      id:'seriam_permessi', icon:'🌍',
      label:'SERIAM — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti SERIAM con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'SERIAM', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',             val2:'', connector:'AND'},
      ]
    },
    {
      id:'consorzio_permessi', icon:'🌍',
      label:'CONSORZIO CAPITOLINA — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti CONSORZIO CAPITOLINA con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'CONSORZIO CAPITOLINA', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',                         val2:'', connector:'AND'},
      ]
    },
    {
      id:'sna_permessi', icon:'🌍',
      label:'SNA — Scadenzario Permessi di Soggiorno',
      desc:'Dipendenti SNA Servizi & Management con permesso di soggiorno',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'SNA', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',                             val2:'', connector:'AND'},
      ]
    },
    {
      id:'cestino_permessi', icon:'🌍',
      label:'CESTINO — Scadenzario Permessi di Soggiorno',
      desc:"Dipendenti SOCIETA' CESTINO con permesso di soggiorno",
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Azienda',        fieldDef:{type:'select'}, op:'contains',     val1:'CESTINO', val2:'', connector:'AND'},
        {field:'Tipo permesso',  fieldDef:{type:'select'}, op:'is_not_empty', val1:'',                 val2:'', connector:'AND'},
      ]
    },
    {
      id:'tutti_permessi', icon:'🌍',
      label:'Scadenzario Permessi — Tutti',
      desc:'Tutti i dipendenti con permesso in scadenza (anno corrente e precedente)',
      table:'dipendenti',
      cols:['Azienda','Cognome','Nome','Tipo permesso','Data rilascio Permesso Soggiorno','Appalto / sede di lavoro','Data scadenza Permesso Soggiorno','Note permesso'],
      criteria:[
        {field:'Tipo permesso', fieldDef:{type:'select'}, op:'is_not_empty', val1:'', val2:'', connector:'AND'},
      ]
    },
    {
      id:'entrate_uscite', icon:'📊',
      label:'Situazione Entrate / Uscite Dipendenti — Settimana Precedente',
      desc:'Dipendenti assunti o cessati nella settimana precedente (tutte le aziende)',
      table:'contratti',
      cols:['Azienda','Cognome','Nome','Mansione','Stato Dipendente','Data Assunzione','Data fine rapporto','Tipologia contrattuale'],
      criteria:[], // dynamic - computed at runtime
      dynamic: 'entrate_uscite',
    },
    {
      id:'dipendenti_attivi', icon:'✅',
      label:'Tutti i Dipendenti Attivi',
      desc:'Dipendenti con stato ATTIVO in tutte le aziende',
      table:'dipendenti',
      cols:['N° Socio','Azienda','Cognome','Nome','Mansione','Stato Dipendente','Data assunzione','Appalto / sede di lavoro'],
      criteria:[
        {field:'Stato Dipendente', fieldDef:{type:'select'}, op:'is', val1:'ATTIVO', val2:'', connector:'AND'},
      ]
    },
    {
      id:'dipendenti_non_forza', icon:'❌',
      label:'Dipendenti Non in Forza',
      desc:'Dipendenti con stato CESSATO',
      table:'dipendenti',
      cols:['N° Socio','Azienda','Cognome','Nome','Mansione','Stato Dipendente','Data assunzione'],
      criteria:[
        {field:'Stato Dipendente', fieldDef:{type:'select'}, op:'is', val1:'CESSATO', val2:'', connector:'AND'},
      ]
    },
  ],
  formazione: (() => {
    const bases = [
      {
        id:'form_scadenza_mese', icon:'📅',
        label:'Scadenzario Formazione — Mese Corrente e Prossimo',
        desc:'Corsi con scadenza nei prossimi 60 giorni',
        table:'formazione',
        cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Stato Dipendente','Mansione','Appalto / sede di lavoro','Tipologia Corso','Scadenza Corso','Stato Corso'],
        criteria:[
          {field:'Scadenza Corso', fieldDef:{type:'date'}, op:'next_60_days', val1:'', val2:'', connector:'AND'},
        ]
      },
      {
        id:'form_corso_base', icon:'📅',
        label:'Scadenzario Formazione CORSO BASE — Mese Corrente e Prossimo',
        desc:'Corso Base in scadenza nei prossimi 60 giorni',
        table:'formazione',
        cols:['Cognome','Nome','Mansione','Stato Dipendente','Appalto / sede di lavoro','Data di nascita','Luogo di nascita','Codice Fiscale','Data assunzione','Azienda'],
        criteria:[
          {field:'Tipologia Corso', fieldDef:{type:'select'}, op:'is', val1:'Corso Base', val2:'', connector:'AND'},
          {field:'Scadenza Corso',  fieldDef:{type:'date'}, op:'next_60_days', val1:'', val2:'', connector:'AND'},
        ]
      },
    ];
    return bases.flatMap(b => [
      { ...b, id:b.id+'_tutte', label:b.label+' — Tutte le Aziende', desc:b.desc+' (tutte le aziende)', _baseId:b.id },
      ...perCompanyVariants(b),
    ]);
  })(),
  sorveglianza: (() => {
    const bases = [
      {
        id:'sorv_scadenza_mese', icon:'📅',
        label:'Scadenze Idoneità — Mese Corrente e Prossimo',
        desc:'Visite con scadenza nei prossimi 60 giorni',
        table:'sorveglianza',
        cols:['Azienda','Cognome','Nome','Mansione','Appalto / sede di lavoro','Data assunzione','Scadenza Idoneità','Stato idoneità','Data Analisi','Recapito telefonico','Note'],
        criteria:[
          {field:'Scadenza Idoneità', fieldDef:{type:'date'}, op:'next_60_days', val1:'', val2:'', connector:'AND'},
        ]
      },
      {
        id:'sorv_report_medico', icon:'🩺',
        label:'Report per Medico del Lavoro',
        desc:'Anagrafica completa dipendenti per il medico competente',
        table:'sorveglianza',
        cols:['Cognome','Nome','Azienda','Mansione','Data di nascita','Luogo di nascita','Codice fiscale','Data assunzione','Recapito telefonico'],
        criteria:[]
      },
    ];
    return bases.flatMap(b => [
      { ...b, id:b.id+'_tutte', label:b.label+' — Tutte le Aziende', desc:b.desc+' (tutte le aziende)', _baseId:b.id },
      ...perCompanyVariants(b),
    ]);
  })(),
  contratti: (() => {
    const bases = [
      {
        id:'cont_scadenza_30', icon:'📅',
        label:'Contratti in Scadenza — Prossimi 30 Giorni',
        desc:'Contratti a tempo determinato in scadenza (considerando l\'ultima proroga) — solo dipendenti ATTIVI',
        table:'contratti',
        cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia contrattuale','Data inizio','Scadenza Contratto','Data Proroga 1','Data Proroga 2','Data Proroga 3','Data Proroga 4','Mansione'],
        criteria:[], // gestito da customFilter
        customFilter: 'cont_scadenza_30_proroga',
      },
      {
        id:'cont_indeterminato', icon:'✅',
        label:'Contratti Tempo Indeterminato Attivi',
        desc:'Tutti i contratti a tempo indeterminato',
        table:'contratti',
        cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia contrattuale','Livello','Data inizio','Mansione'],
        criteria:[
          {field:'Tipologia contrattuale', fieldDef:{type:'select'}, op:'is', val1:'Tempo indeterminato', val2:'', connector:'AND'},
          {field:'Stato Dipendente',       fieldDef:{type:'select'}, op:'is', val1:'ATTIVO',              val2:'', connector:'AND'},
        ]
      },
      {
        id:'cont_intermittente', icon:'🔄',
        label:'Contratti Intermittenti',
        desc:'Tutti i contratti di lavoro intermittente',
        table:'contratti',
        cols:['Id Dipendente (N° Socio)','Azienda','Cognome','Nome','Tipologia contrattuale','Livello','Data inizio'],
        criteria:[
          {field:'Tipologia contrattuale', fieldDef:{type:'select'}, op:'is', val1:'Lavoro intermittente', val2:'', connector:'AND'},
        ]
      },
    ];
    return bases.flatMap(b => [
      { ...b, id:b.id+'_tutte', label:b.label+' — Tutte le Aziende', desc:b.desc+' (tutte le aziende)', _baseId:b.id },
      ...perCompanyVariants(b),
    ]);
  })(),
  aziende:[],
};

// ── Dynamic criteria helpers ──────────────────────────────────────────────────
function buildDynamicCriteria(dynamicKey){
  if(dynamicKey === 'entrate_uscite'){
    // Settimana precedente: da lunedì scorso a domenica scorsa.
    // Esempio: oggi 07/07/2026 (martedì) → lastMon = 29/06/2026, lastSun = 05/07/2026
    const now = new Date(); now.setHours(0,0,0,0);
    const dayOfWeek = now.getDay(); // 0=dom, 1=lun, 2=mar...
    const daysToLastMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // giorni dall'ultimo lunedì
    const lastMon = new Date(now);
    lastMon.setDate(now.getDate() - daysToLastMon - 7); // lunedì della settimana scorsa
    const lastSun = new Date(lastMon);
    lastSun.setDate(lastMon.getDate() + 6); // domenica della settimana scorsa
    const fromISO = lastMon.toISOString().slice(0,10);
    const toISO   = lastSun.toISOString().slice(0,10);
    return [
      // ENTRATE: Data Assunzione (con A maiuscola, nome reale del campo in Contratti)
      {field:'Data Assunzione',    fieldDef:{type:'date'}, op:'between', val1:fromISO, val2:toISO, connector:'AND'},
      // USCITE: Data fine rapporto (in OR: trova sia chi è entrato che chi è uscito)
      {field:'Data fine rapporto', fieldDef:{type:'date'}, op:'between', val1:fromISO, val2:toISO, connector:'OR'},
    ];
  }
  return [];
}

// Calcola la data di scadenza EFFETTIVA di un contratto: se ci sono proroghe (Data Proroga 1-4),
// usa la più recente tra quelle compilate; altrimenti usa "Scadenza Contratto".
function getEffectiveContractExpiry(row){
  const candidates = ['Data Proroga 4','Data Proroga 3','Data Proroga 2','Data Proroga 1','Scadenza Contratto']
    .map(col => advParseDate(row[col]))
    .filter(d => d);
  if(!candidates.length) return null;
  return candidates.reduce((max,d) => d > max ? d : max);
}

// Filtri custom: usati quando la logica non è esprimibile con i criteri standard campo/operatore
// (es. richiede un calcolo su più colonne, come la data di scadenza effettiva con proroghe)
function applyCustomFilter(key, rows, companyFilter){
  let result = rows;
  if(key === 'cont_scadenza_30_proroga'){
    const now = new Date(); now.setHours(0,0,0,0);
    const lim30 = new Date(now); lim30.setDate(now.getDate()+30);
    result = rows.filter(r=>{
      if(String(r['Stato Dipendente']||'').trim().toUpperCase() !== 'ATTIVO') return false;
      const expiry = getEffectiveContractExpiry(r);
      if(!expiry) return false;
      return expiry >= now && expiry <= lim30;
    });
  }
  // Filtro azienda aggiuntivo per le varianti per-singola-azienda di ricerche con customFilter
  if(companyFilter){
    const cf = companyFilter.toLowerCase();
    result = result.filter(r => String(r['Azienda']||'').toLowerCase().includes(cf));
  }
  return result;
}

// ── Quick search modal ────────────────────────────────────────────────────────
App.openQuickSearches = function(t){
  const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
  const meta = TABLE_META[t];
  if(!searches.length && !Auth.isAdmin()){ toast('Nessuna ricerca rapida per questa tabella','error'); return; }

  document.getElementById('modal-title').textContent = '⚡ Ricerche Rapide — '+meta.label;

  let html = searches.length ? '<div class="quick-search-grid">' : '<p style="color:var(--text3);font-size:13px;padding:20px 0;text-align:center">Nessuna ricerca rapida configurata per questa tabella.</p>';
  searches.forEach(s => {
    const crit = s.dynamic ? buildDynamicCriteria(s.dynamic) : s.criteria;
    const srcRows = Store.getRows(s.table || t);
    let matched = srcRows.filter(r => advMatchesCriteria(r, crit));
    if(s.customFilter) matched = applyCustomFilter(s.customFilter, matched, s._companyFilter);
    const count = matched.length;
    const displayLabel = CustomLabels.get(t, s.id, s.label);
    const isCustom = !!s._isCustomBase;
    html += `
      <div class="quick-card" style="position:relative" onclick="App.runQuickSearch('${t}','${s.id}')">
        ${Auth.isAdmin()?`<div style="position:absolute;top:6px;right:6px;display:flex;gap:3px">
          <button class="icon-btn" title="Rinomina" style="background:#fff"
            onclick="event.stopPropagation();App.renameQuickSearch('${t}','${s.id}')">✏</button>
          <button class="icon-btn danger" title="Rimuovi" style="background:#fff"
            onclick="event.stopPropagation();App.removeQuickSearch('${t}','${s.id}',${isCustom})">🚫</button>
        </div>`:''}
        <div class="quick-card-icon">${s.icon}</div>
        <div class="quick-card-label">${esc(displayLabel)}</div>
        <div class="quick-card-desc">${esc(s.desc)}</div>
        <div class="quick-card-count">${count} record</div>
      </div>`;
  });
  if(searches.length) html += '</div>';

  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-footer').innerHTML =
    (Auth.isAdmin()?`<button class="btn btn-primary" onclick="App.openQuickSearchEditor('${t}')">➕ Nuova Ricerca</button>
     ${App._hiddenQuickSearchesCount(t) ? `<button class="btn btn-ghost" onclick="App.showHiddenQuickSearches('${t}')">↺ Ricerche rimosse (${App._hiddenQuickSearchesCount(t)})</button>` : ''}`:'') +
    `<button class="btn btn-ghost" onclick="App.closeModal()">Chiudi</button>`;
  App.openModal();
};

// Rinomina (solo admin) una ricerca rapida: chiede il nuovo nome e salva la personalizzazione.
// Lasciare vuoto ripristina il nome originale.
App.renameQuickSearch = async function(t, searchId){
  if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
  const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
  const s = searches.find(x => x.id === searchId);
  if(!s) return;
  if(!s._originalLabel) s._originalLabel = s.label; s.label = CustomLabels.get(t, s.id, s._originalLabel); // applica l'etichetta personalizzata, preservando sempre il nome originale
  const current = CustomLabels.get(t, searchId, s.label);
  const newLabel = prompt('Nuovo nome per questa ricerca rapida (lascia vuoto per ripristinare il nome originale):', current);
  if(newLabel === null) return; // annullato
  await CustomLabels.rename(t, searchId, newLabel);
  toast(newLabel.trim() ? 'Nome aggiornato ✓' : 'Nome ripristinato al default');
  App.openQuickSearches(t);
};

// Rimuove (nasconde) una ricerca rapida. Per quelle predefinite nel codice, le marca come
// "removed" (recuperabili); per quelle create dall'admin, le elimina davvero.
App.removeQuickSearch = async function(t, searchId, isCustom){
  if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
  if(!confirm('Rimuovere questa ricerca rapida?')) return;
  await CustomQuickSearches.removeSearch(t, searchId, isCustom);
  toast('Ricerca rapida rimossa');
  App.openQuickSearches(t);
};

App._hiddenQuickSearchesCount = function(t){
  return CustomQuickSearches.get(t).removed.length;
};

App.showHiddenQuickSearches = function(t){
  const removed = CustomQuickSearches.get(t).removed;
  if(!removed.length){ toast('Nessuna ricerca rimossa','error'); return; }
  const baseSearches = QUICK_SEARCHES[t] || []; // già espanso con tutte le varianti per azienda
  const items = removed.map(id => {
    const match = baseSearches.find(s => s.id === id);
    return { id, label: match ? CustomLabels.get(t, match.id, match.label) : id };
  });
  document.getElementById('modal-title').textContent = '↺ Ricerche Rapide Rimosse';
  document.getElementById('modal-body').innerHTML = items.map(it=>`
    <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border-light)">
      <span style="font-size:13px">${esc(it.label)}</span>
      <button class="btn btn-ghost" style="font-size:12px" onclick="App.restoreQuickSearch('${t}','${it.id}')">↺ Ripristina</button>
    </div>`).join('');
  document.getElementById('modal-footer').innerHTML = `<button class="btn btn-ghost" onclick="App.openQuickSearches('${t}')">← Torna alle ricerche</button>`;
  App.openModal();
};

App.restoreQuickSearch = async function(t, searchId){
  await CustomQuickSearches.restoreSearch(t, searchId);
  toast('Ricerca rapida ripristinata ✓');
  App.showHiddenQuickSearches(t);
};

// ── Editor di creazione/modifica per le ricerche rapide personalizzate (solo admin) ──
App._qsEditState = null; // {table, id, icon, label, desc, criteria:[{field,op,val1,val2}]}

App.openQuickSearchEditor = function(t, existingId){
  if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
  let editing = null;
  if(existingId){
    const val = CustomQuickSearches.get(t);
    editing = val.added.find(s=>s.id===existingId);
  }
  App._qsEditState = editing
    ? { table:t, id:editing.id, icon:editing.icon||'⭐', label:editing.label, desc:editing.desc||'', criteria:JSON.parse(JSON.stringify(editing.criteria||[])), cols:JSON.parse(JSON.stringify(CustomCols.get('qs_'+editing.id,null)||[])) }
    : { table:t, id:null, icon:'⭐', label:'', desc:'', criteria:[], cols:[] };
  App._renderQuickSearchEditor();
};

App._renderQuickSearchEditor = function(){
  const st = App._qsEditState;
  const fields = ADV_FIELDS[st.table] || [];
  document.getElementById('modal-title').textContent = st.id ? '✎ Modifica Ricerca Rapida' : '➕ Nuova Ricerca Rapida';

  // Inizializza colonne se non presenti
  if(!st.cols) st.cols = [];

  // Costruisce lista colonne da tutte le tabelle collegate
  const ALL_TABLES = ['dipendenti','contratti','formazione','sorveglianza'];
  const allColsList = [];
  const seen = new Set();
  const srcTable = st.table;
  Store.getCols(srcTable).map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(c=>c&&!SKIP.has(c)&&c!=='_id').forEach(c=>{
    if(!seen.has(c)){ seen.add(c); allColsList.push({col:c, label:c}); }
  });
  ALL_TABLES.filter(tb=>tb!==srcTable).forEach(tb=>{
    const tLabel = TABLE_META[tb]?.label||tb;
    Store.getCols(tb).map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(c=>c&&!SKIP.has(c)&&c!=='_id').forEach(c=>{
      if(!seen.has(c)){ seen.add(c); allColsList.push({col:c, label:`[${tLabel}] ${c}`}); }
    });
  });

  const activeCols = st.cols.filter(c=>allColsList.some(x=>x.col===c));
  const availItems = allColsList.filter(x=>!activeCols.includes(x.col));

  const colsActiveHtml = activeCols.length
    ? activeCols.map((c,i)=>`
        <div style="display:flex;align-items:center;gap:6px;padding:4px 6px;background:var(--surface);border:1px solid var(--border);border-radius:6px;font-size:12px">
          <span style="cursor:grab;color:var(--text3)">⠿</span>
          <span style="flex:1">${esc(c)}</span>
          <button onclick="App._qsColRemove(${i})" style="background:none;border:none;cursor:pointer;color:var(--danger);font-size:14px">✕</button>
        </div>`).join('')
    : `<p style="color:var(--text3);font-size:12px;padding:4px">Nessuna colonna selezionata — verranno usate le colonne di default</p>`;

  const colsAvailHtml = availItems.map(item=>`
    <div onclick="App._qsColAdd('${esc(item.col)}')"
      style="padding:4px 8px;cursor:pointer;border-radius:4px;font-size:12px;display:flex;align-items:center;gap:6px"
      onmouseover="this.style.background='var(--hover)'" onmouseout="this.style.background=''">
      <span style="color:var(--accent)">＋</span> ${esc(item.label)}
    </div>`).join('');

  const critRows = st.criteria.map((c, ci) => {
    const fieldDef = fields.find(f=>f.field===c.field) || fields[0] || {type:'text'};
    const opsList = fieldDef.type==='date' ? ADV_OPS_DATE : fieldDef.type==='select' ? ADV_OPS_SELECT : ADV_OPS_TEXT;
    const needsVal = !['is_empty','is_not_empty'].includes(c.op);
    const connector = c.connector || 'AND';

    // Riga di separazione col connettore AND/OR, visibile solo dal secondo criterio in poi
    const connectorRow = ci > 0 ? `
      <div style="display:flex;align-items:center;gap:8px;margin:4px 0 4px 0">
        <div style="flex:1;height:1px;background:var(--border)"></div>
        <button type="button"
          onclick="App._qsCritConnectorChange(${ci})"
          style="padding:3px 14px;border-radius:20px;border:2px solid ${connector==='AND'?'var(--accent)':'var(--danger)'};
            background:${connector==='AND'?'#eff6ff':'#fef2f2'};
            color:${connector==='AND'?'var(--accent)':'var(--danger)'};
            font-weight:800;font-size:12px;cursor:pointer;min-width:54px"
          title="Clicca per alternare tra AND e OR">
          ${connector}
        </button>
        <div style="flex:1;height:1px;background:var(--border)"></div>
      </div>` : '';

    return `${connectorRow}
      <div style="display:flex;gap:6px;align-items:center;margin-bottom:4px;flex-wrap:wrap">
        <select style="flex:1;min-width:140px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px" onchange="App._qsCritFieldChange(${ci},this.value)">
          ${fields.map(f=>`<option value="${esc(f.field)}" ${f.field===c.field?'selected':''}>${esc(f.label)}</option>`).join('')}
        </select>
        <select style="flex:1;min-width:120px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px" onchange="App._qsCritOpChange(${ci},this.value)">
          ${opsList.map(o=>`<option value="${o.value}" ${o.value===c.op?'selected':''}>${esc(o.label)}</option>`).join('')}
        </select>
        ${needsVal ? (() => {
          if(fieldDef.type === 'date'){
            return `<input type="date" value="${esc(c.val1||'')}" placeholder="Valore"
              style="flex:1;min-width:120px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px"
              onchange="App._qsCritValChange(${ci},this.value)"/>`;
          } else if(fieldDef.type === 'select' && fieldDef.opts && OPT[fieldDef.opts]){
            const optValues = OPT[fieldDef.opts];
            return `<select style="flex:1;min-width:120px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px"
              onchange="App._qsCritValChange(${ci},this.value)">
              <option value="">— seleziona —</option>
              ${optValues.map(o=>`<option value="${esc(o)}" ${o===c.val1?'selected':''}>${esc(o)}</option>`).join('')}
            </select>`;
          } else {
            return `<input type="text" value="${esc(c.val1||'')}" placeholder="Valore"
              style="flex:1;min-width:120px;padding:6px;border:1px solid var(--border);border-radius:6px;font-size:13px"
              onchange="App._qsCritValChange(${ci},this.value)"/>`;
          }
        })() : ''}
        <button class="icon-btn danger" title="Rimuovi criterio" onclick="App._qsRemoveCrit(${ci})">✕</button>
      </div>`;
  }).join('');

  document.getElementById('modal-body').innerHTML = `
    <div class="form-group"><label class="field-label">Icona (emoji)</label>
      <input type="text" id="qs-icon" value="${esc(st.icon)}" maxlength="4" style="width:70px;text-align:center;font-size:18px;padding:6px;border:1px solid var(--border);border-radius:6px"/></div>
    <div class="form-group"><label class="field-label">Nome ricerca</label>
      <input type="text" id="qs-label" value="${esc(st.label)}" placeholder="Es. Scadenze formazione prossimi 30 giorni"
        style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"/></div>
    <div class="form-group"><label class="field-label">Descrizione (opzionale)</label>
      <input type="text" id="qs-desc" value="${esc(st.desc)}" placeholder="Breve descrizione mostrata sotto il titolo"
        style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px"/></div>
    <div class="form-group">
      <label class="field-label">Criteri di filtro (tutti applicati insieme, in AND)</label>
      <div id="qs-criteria">${critRows || '<p style="color:var(--text3);font-size:12px">Nessun criterio: la ricerca mostrerà tutti i record.</p>'}</div>
      <button class="btn btn-ghost" style="font-size:12px;margin-top:6px" onclick="App._qsAddCrit()">+ Aggiungi criterio</button>
    </div>
    <div class="form-group" style="margin-top:12px">
      <label class="field-label">Colonne da mostrare nei risultati</label>
      <p style="font-size:11px;color:var(--text3);margin-bottom:6px">Se non selezioni nulla vengono usate le colonne di default. Le colonne in grigio provengono da altre tabelle.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div>
          <div style="font-size:11px;font-weight:600;color:var(--accent);margin-bottom:4px">Colonne visibili</div>
          <div id="qs-cols-active" style="min-height:60px;border:1px solid var(--border);border-radius:6px;padding:6px;display:flex;flex-direction:column;gap:3px">
            ${colsActiveHtml}
          </div>
        </div>
        <div>
          <div style="font-size:11px;font-weight:600;color:var(--text3);margin-bottom:4px">Colonne disponibili</div>
          <div id="qs-cols-avail" style="min-height:60px;max-height:200px;overflow-y:auto;border:1px dashed var(--border);border-radius:6px;padding:6px">
            ${colsAvailHtml}
          </div>
        </div>
      </div>
    </div>`;

  document.getElementById('modal-footer').innerHTML = `
    <button class="btn btn-ghost" onclick="App.openQuickSearches('${st.table}')">Annulla</button>
    <button class="btn btn-primary" onclick="App._qsSave()">💾 Salva Ricerca</button>`;
  App.openModal();
};

App._qsColAdd = function(col){
  if(!App._qsEditState.cols) App._qsEditState.cols = [];
  if(!App._qsEditState.cols.includes(col)) App._qsEditState.cols.push(col);
  App._renderQuickSearchEditor();
};
App._qsColRemove = function(i){
  if(!App._qsEditState.cols) return;
  App._qsEditState.cols.splice(i,1);
  App._renderQuickSearchEditor();
};

App._qsAddCrit = function(){
  const fields = ADV_FIELDS[App._qsEditState.table] || [];
  const f = fields[0];
  if(!f) return;
  const ops = f.type==='date' ? ADV_OPS_DATE : f.type==='select' ? ADV_OPS_SELECT : ADV_OPS_TEXT;
  App._qsEditState.criteria.push({ field:f.field, fieldDef:{type:f.type, opts:f.opts}, op:ops[0].value, val1:'', val2:'', connector:'AND' });
  App._renderQuickSearchEditor();
};
App._qsRemoveCrit = function(ci){
  App._qsEditState.criteria.splice(ci,1);
  App._renderQuickSearchEditor();
};
App._qsCritFieldChange = function(ci, fieldName){
  const fields = ADV_FIELDS[App._qsEditState.table] || [];
  const f = fields.find(x=>x.field===fieldName);
  if(!f) return;
  const ops = f.type==='date' ? ADV_OPS_DATE : f.type==='select' ? ADV_OPS_SELECT : ADV_OPS_TEXT;
  App._qsEditState.criteria[ci] = { field:f.field, fieldDef:{type:f.type, opts:f.opts}, op:ops[0].value, val1:'', val2:'', connector:'AND' };
  App._renderQuickSearchEditor();
};
App._qsCritOpChange = function(ci, op){
  App._qsEditState.criteria[ci].op = op;
  App._renderQuickSearchEditor();
};
App._qsCritValChange = function(ci, val){
  App._qsEditState.criteria[ci].val1 = val;
};
App._qsCritConnectorChange = function(ci){
  const current = App._qsEditState.criteria[ci].connector || 'AND';
  App._qsEditState.criteria[ci].connector = current === 'AND' ? 'OR' : 'AND';
  App._renderQuickSearchEditor();
};

App._qsSave = async function(){
  const st = App._qsEditState;
  const icon = document.getElementById('qs-icon').value.trim() || '⭐';
  const label = document.getElementById('qs-label').value.trim();
  const desc = document.getElementById('qs-desc').value.trim();
  if(!label){ toast('Inserisci un nome per la ricerca','error'); return; }

  const id = st.id || ('custom_'+Date.now().toString(36)+Math.random().toString(36).slice(2,6));
  const searchDef = {
    id, icon, label, desc,
    table: st.table,
    cols: (ADV_FIELDS[st.table]||[]).map(f=>f.field), // colonne default (sovrascrivibili con CustomCols)
    criteria: st.criteria,
  };

  if(st.id){
    await CustomQuickSearches.updateSearch(st.table, st.id, searchDef);
    toast('Ricerca rapida aggiornata ✓');
  } else {
    await CustomQuickSearches.addSearch(st.table, searchDef);
    toast('Ricerca rapida creata ✓');
  }
  // Salva le colonne personalizzate se ne sono state selezionate
  // Usa sempre l'id base (senza suffisso azienda) così si applica a tutte le varianti
  const colsSaveId = id; // l'id è già quello base al momento della creazione/modifica
  if(st.cols && st.cols.length){
    await CustomCols.save('qs_'+colsSaveId, st.cols);
  } else if(st.id){
    CustomCols.reset('qs_'+colsSaveId);
  }
  App._qsEditState = null;
  App.openQuickSearches(st.table);
};

// Rinomina (solo admin) una card della Dashboard. Lasciare vuoto ripristina il nome originale.
App.renameDashCard = async function(cardId, defaultLabel){
  if(!Auth.isAdmin()){ toast('Funzione riservata agli amministratori','error'); return; }
  const current = CustomLabels.get('dashboard', cardId, defaultLabel);
  const newLabel = prompt('Nuovo nome per questa voce della Dashboard (lascia vuoto per ripristinare il nome originale):', current);
  if(newLabel === null) return; // annullato
  await CustomLabels.rename('dashboard', cardId, newLabel);
  toast(newLabel.trim() ? 'Nome aggiornato ✓' : 'Nome ripristinato al default');
  App.renderDash();
};

// ── Run quick search → show results in styled table inside modal ──────────────
App.runQuickSearch = function(t, id){
  const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
  const s = searches.find(x => x.id === id);
  if(!s) return;
  if(!s._originalLabel) s._originalLabel = s.label; s.label = CustomLabels.get(t, s.id, s._originalLabel); // applica l'etichetta personalizzata, preservando sempre il nome originale

  const srcTable = s.table || t;
  const crit = s.dynamic ? buildDynamicCriteria(s.dynamic) : s.criteria;
  const allRows = Store.getRows(srcTable);
  const storeCols = Store.getCols(srcTable);
  let rows = allRows.filter(r => advMatchesCriteria(r, crit));
  if(s.customFilter) rows = applyCustomFilter(s.customFilter, rows, s._companyFilter);
  const _qsHidCo = Auth.hiddenCompanies();
  if(_qsHidCo.length) rows = rows.filter(r=>{ const az=String(r['Azienda']||r['azienda']||'').toLowerCase(); return !_qsHidCo.some(h=>az.includes(h.toLowerCase())); });

  // Colonne di tutte le tabelle per supportare colonne cross-table
  const ALL_TABLES = ['dipendenti','contratti','formazione','sorveglianza'];
  const allColsMap = {};
  ALL_TABLES.forEach(tb=>{
    Store.getCols(tb).map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(Boolean).forEach(c=>{ if(!allColsMap[c]) allColsMap[c]=tb; });
  });
  // Ricostruisce sempre la mappa colonna→tabella (non dipende dall'editor)
  CustomCols._qsColTableMap = CustomCols._qsColTableMap || {};
  CustomCols._qsColTableMap[id] = allColsMap;

  const storeColNames = storeCols.map(c => typeof c === 'string' ? c : (c.name||c.field||''));
  const defaultCols = (s.cols && s.cols.length)
    ? s.cols.filter(c => c !== '__proroga_max')
    : storeColNames.filter(c => c && c !== '_id');
  // Usa colonne personalizzate se presenti (chiave: qs_<id>)
  // Non filtriamo per storeColNames perché le cols custom possono venire da tabelle diverse
  const customQsCols = getQsCustomCols(s);
  const cols = (customQsCols && customQsCols.length)
    ? customQsCols
    : defaultCols;

  // Sort by Cognome if available
  if(cols.includes('Cognome')) rows.sort((a,b) => (a.Cognome||'').localeCompare(b.Cognome||''));

  document.getElementById('modal-title').textContent = s.icon+' '+s.label+' ('+rows.length+' record)';

  // Mappa colonna→tabella per colonne cross-table (salvata dall'editor colonne)
  const colTableMap = CustomCols._qsColTableMap?.[id] || {};
  // Indice per lookup cross-table: per ogni tabella non-sorgente, mappa N°Socio→riga
  const crossTableIdx = {};
  ['dipendenti','contratti','formazione','sorveglianza'].filter(tb=>tb!==srcTable).forEach(tb=>{
    const idx = {};
    Store.getRows(tb).forEach(r=>{ const k=String(r['N° Socio']||r['Id Dipendente (N° Socio)']||'').trim(); if(k) idx[k]=r; });
    crossTableIdx[tb] = idx;
  });
  const getSocioKey = row => String(row['N° Socio']||row['Id Dipendente (N° Socio)']||'').trim();

  // Build HTML table like the original reports
  const thead = cols.map(c => `<th>${esc(c)}</th>`).join('');

  // Status color for certain columns
  const tbody = rows.map((row, ri) => {
    const tds = cols.map(c => {
      // Se la colonna viene da una tabella diversa, cerca il valore lì
      let v = row[c];
      if((v === undefined || v === null || v === '') && colTableMap[c] && colTableMap[c] !== srcTable){
        const altTable = colTableMap[c];
        const socioKey = getSocioKey(row);
        if(socioKey && crossTableIdx[altTable]){
          const altRow = crossTableIdx[altTable][socioKey];
          if(altRow) v = altRow[c];
        }
      }
      v = v || '';
      if(c === 'Stato idoneità' || c === 'Stato Corso' || c === 'Stato Dipendente') return '<td>'+pill(v)+'</td>';
      // Highlight expiring dates in orange/red
      if(c.toLowerCase().includes('scadenza') || c.toLowerCase().includes('scad')){
        const d = advParseDate(v);
        const now = new Date();
        const lim30 = new Date(); lim30.setDate(now.getDate()+30);
        if(d && d < now)  return `<td style="color:var(--danger);font-weight:700">${esc(v)}</td>`;
        if(d && d < lim30) return `<td style="color:var(--warn);font-weight:700">${esc(v)}</td>`;
      }
      return `<td>${esc(v)}</td>`;
    }).join('');
    return `<tr>${tds}</tr>`;
  }).join('') || '<tr><td colspan="99" style="text-align:center;padding:24px;color:var(--text3)">Nessun risultato</td></tr>';

  const html = `
    <div style="margin-bottom:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <span style="font-size:13px;color:var(--text3)">${esc(s.desc)}</span>
      <span style="font-family:var(--font-mono);font-size:12px;background:#dbeafe;color:var(--accent);padding:2px 10px;border-radius:12px;font-weight:700">${rows.length} record</span>
    </div>
    <div class="table-scroll" style="max-height:55vh">
      <table class="quick-result-table">
        <thead><tr>${thead}</tr></thead>
        <tbody>${tbody}</tbody>
      </table>
    </div>`;

  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('modal-footer').innerHTML = `
    <button class="btn btn-ghost" onclick="App.openQuickSearches('${t}')">← Torna alle ricerche</button>
    ${Auth.isAdmin()?`<button class="btn btn-ghost" style="font-size:13px" onclick="App.openColsEditorQs('${t}','${id}','${srcTable}')">⚙ Colonne</button>`:''}
    <button class="btn btn-ghost" style="font-size:13px" onclick="App.printQuickResult('${s.id}','${t}')">🖨 Stampa</button>
    <button class="btn btn-ghost" style="font-size:13px" onclick="App.exportQuickResult('${s.id}','${t}')">↓ Excel</button>
    <button class="btn btn-primary" onclick="App.applyQuickFilter('${t}','${s.id}')">Mostra in tabella</button>`;
};

// ── Apply quick filter to main table ─────────────────────────────────────────
App.applyQuickFilter = function(t, id){
  const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
  const s = searches.find(x => x.id === id);
  if(!s) return;
  if(!s._originalLabel) s._originalLabel = s.label; s.label = CustomLabels.get(t, s.id, s._originalLabel);
  const srcTable = s.table || t;
  App.advCriteria = s.dynamic ? buildDynamicCriteria(s.dynamic) : s.criteria;
  App.advCustomFilterKey = s.customFilter || null;
  App.advCompanyFilter = s._companyFilter || null;
  App.filter = '';
  document.getElementById('search-input').value = '';
  App.page = 1;
  // Applica temporaneamente le colonne personalizzate della ricerca rapida alla tabella
  const customQsCols = getQsCustomCols(s);
  if(customQsCols && customQsCols.length){
    // Salva le colonne ATTUALI della tabella (quelle vere, prima di qualsiasi sovrascrittura)
    // solo se non è già stato salvato un backup (evita di sovrascrivere il backup con cols di un'altra ricerca)
    if(!App._qsColsBackup || App._qsColsBackup.table !== srcTable){
      App._qsColsBackup = {
        table: srcTable,
        cols: CustomCols._cache[srcTable] !== undefined ? CustomCols._cache[srcTable] : null,
        isDefault: CustomCols._cache[srcTable] === undefined
      };
    }
    CustomCols._cache[srcTable] = customQsCols;
  }
  App.closeModal();
  App.show(srcTable);
  App.renderTable(srcTable);
  toast(s.icon+' '+s.label+' — '+App.filtered.length+' risultati');
};

// ── Print quick result ────────────────────────────────────────────────────────
App.printQuickResult = function(id, t){
  const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
  const s = searches.find(x => x.id === id);
  if(!s) return;
  if(!s._originalLabel) s._originalLabel = s.label; s.label = CustomLabels.get(t, s.id, s._originalLabel);
  const srcTable = s.table || t;
  const crit = s.dynamic ? buildDynamicCriteria(s.dynamic) : s.criteria;
  const allRows = Store.getRows(srcTable);
  const storeCols = Store.getCols(srcTable);
  let rows = allRows.filter(r => advMatchesCriteria(r, crit));
  if(s.customFilter) rows = applyCustomFilter(s.customFilter, rows, s._companyFilter);
  const _prHidCo = Auth.hiddenCompanies();
  if(_prHidCo.length) rows = rows.filter(r=>{ const az=String(r['Azienda']||r['azienda']||'').toLowerCase(); return !_prHidCo.some(h=>az.includes(h.toLowerCase())); });
  if(rows.includes && rows.sort) rows.sort((a,b) => (a.Cognome||'').localeCompare(b.Cognome||''));

  // Usa colonne personalizzate se presenti, altrimenti default
  const storeColNames = storeCols.map(c => typeof c === 'string' ? c : (c.name||c.field||''));
  const defaultCols = (s.cols && s.cols.length) ? s.cols.filter(c=>c!=='__proroga_max') : storeColNames.filter(c=>c&&c!=='_id');
  const customQsCols = getQsCustomCols(s);
  const cols = (customQsCols && customQsCols.length) ? customQsCols : defaultCols;

  // Cross-table lookup
  const allColsMap = {};
  ['dipendenti','contratti','formazione','sorveglianza'].forEach(tb=>{
    Store.getCols(tb).map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(Boolean).forEach(c=>{ if(!allColsMap[c]) allColsMap[c]=tb; });
  });
  const crossTableIdx = {};
  ['dipendenti','contratti','formazione','sorveglianza'].filter(tb=>tb!==srcTable).forEach(tb=>{
    const idx={}; Store.getRows(tb).forEach(r=>{ const k=String(r['N° Socio']||r['Id Dipendente (N° Socio)']||'').trim(); if(k) idx[k]=r; }); crossTableIdx[tb]=idx;
  });
  const getSocioKey = row => String(row['N° Socio']||row['Id Dipendente (N° Socio)']||'').trim();

  const oggi = new Date().toLocaleDateString('it-IT');
  const thead = cols.map(c=>`<th>${esc(c)}</th>`).join('');
  const tbody = rows.map(r=>'<tr>'+cols.map(c=>{
    let v = r[c];
    if((v===undefined||v===null||v==='') && allColsMap[c] && allColsMap[c]!==srcTable){
      const altRow = crossTableIdx[allColsMap[c]]?.[getSocioKey(r)];
      if(altRow) v = altRow[c];
    }
    v = v||'';
    const d=advParseDate(v);
    const now=new Date(), lim30=new Date(); lim30.setDate(now.getDate()+30);
    const style=(c.toLowerCase().includes('scad')&&d)?(d<now?'color:#dc2626;font-weight:700':d<lim30?'color:#d97706;font-weight:700':''):'';
    return `<td${style?` style="${style}"`:''}>${esc(v)}</td>`;
  }).join('')+'</tr>').join('');

  const html=`<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"/>
  <title>${s.label}</title>
  <style>
    @page{size:A4 landscape;margin:8mm 8mm 10mm 8mm;}
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:Arial,sans-serif;font-size:8px;color:#111;}
    .header{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:8px;border-bottom:2px solid #1F4E79;padding-bottom:5px;}
    .header h1{font-size:13px;font-weight:800;color:#1F4E79;}
    .header p{font-size:8px;color:#555;}
    table{width:100%;border-collapse:collapse;table-layout:fixed;}
    th{background:#1F4E79;color:#fff;padding:4px 5px;font-size:7px;font-weight:700;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:left;}
    td{padding:4px 5px;border-bottom:1px solid #e5e7eb;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
    tr:nth-child(even) td{background:#EBF3FB;}
    .footer{margin-top:6px;font-size:7px;color:#999;display:flex;justify-content:space-between;}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}thead{display:table-header-group;}tr{page-break-inside:avoid;}}
  </style></head><body>
  <div class="header">
    <div><h1>${s.icon} ${s.label}</h1><p>${esc(s.desc)} · ${rows.length} record</p></div>
    <p>Stampato il ${oggi}</p>
  </div>
  <table><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>
  <div class="footer"><span>Gestionale Dipendenti</span><span>${rows.length} record — ${oggi}</span></div>
  <script>window.onload=function(){window.print();window.onafterprint=function(){window.close();};};<\/script>
  </body></html>`;
  const w=window.open('','_blank');
  if(!w){toast('Abilita i popup','error');return;}
  w.document.write(html); w.document.close();
};

// ── Export quick result to Excel ──────────────────────────────────────────────
App.exportQuickResult = function(id, t){
  try{
    const searches = CustomQuickSearches.getFullList(t, QUICK_SEARCHES[t] || []);
    const s = searches.find(x => x.id === id);
    if(!s){ toast('Ricerca non trovata','error'); return; }
    if(!s._originalLabel) s._originalLabel = s.label; s.label = CustomLabels.get(t, s.id, s._originalLabel);
    const srcTable = s.table || t;
    const crit = s.dynamic ? buildDynamicCriteria(s.dynamic) : s.criteria;
    const allRows = Store.getRows(srcTable);
    const storeCols = Store.getCols(srcTable);
    const storeColNames = storeCols.map(c => typeof c === 'string' ? c : (c.name || c.field || ''));
    let rows = allRows.filter(r => advMatchesCriteria(r, crit));
    if(s.customFilter) rows = applyCustomFilter(s.customFilter, rows, s._companyFilter);
    const _exHidCo = Auth.hiddenCompanies();
    if(_exHidCo.length) rows = rows.filter(r=>{ const az=String(r['Azienda']||r['azienda']||'').toLowerCase(); return !_exHidCo.some(h=>az.includes(h.toLowerCase())); });

    // Usa colonne personalizzate se presenti
    const defaultCols = s.cols && s.cols.length ? s.cols.filter(c=>c!=='__proroga_max') : storeColNames.filter(c=>c&&c!=='_id');
    const customQsCols = getQsCustomCols(s);
    const cols = (customQsCols && customQsCols.length) ? customQsCols : defaultCols;
    if(!cols.length){ toast('Nessuna colonna da esportare','error'); return; }

    // Cross-table lookup
    const allColsMap = {};
    ['dipendenti','contratti','formazione','sorveglianza'].forEach(tb=>{
      Store.getCols(tb).map(c=>typeof c==='string'?c:(c.name||c.field||'')).filter(Boolean).forEach(c=>{ if(!allColsMap[c]) allColsMap[c]=tb; });
    });
    const crossTableIdx = {};
    ['dipendenti','contratti','formazione','sorveglianza'].filter(tb=>tb!==srcTable).forEach(tb=>{
      const idx={}; Store.getRows(tb).forEach(r=>{ const k=String(r['N° Socio']||r['Id Dipendente (N° Socio)']||'').trim(); if(k) idx[k]=r; }); crossTableIdx[tb]=idx;
    });
    const getSocioKey = row => String(row['N° Socio']||row['Id Dipendente (N° Socio)']||'').trim();

    const data = [cols, ...rows.map(r => cols.map(c => {
      let v = r[c];
      if((v===undefined||v===null||v==='') && allColsMap[c] && allColsMap[c]!==srcTable){
        const altRow = crossTableIdx[allColsMap[c]]?.[getSocioKey(r)];
        if(altRow) v = altRow[c];
      }
      return v ?? '';
    }))];
    const ws = XLSX.utils.aoa_to_sheet(data);
    ws['!cols'] = cols.map(c => ({wch: Math.max(c.length, 12)}));
    const wb = XLSX.utils.book_new();
    // Sanitizza nome foglio: max 31 chars, niente caratteri speciali Excel
    const sheetName = s.label.replace(/[\/\\?\*\[\]:]/g, '-').slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    // Sanitizza nome file
    const fileName = s.label.replace(/[^a-zA-Z0-9àèìòùÀÈÌÒÙ]/g, '_').replace(/_+/g, '_').slice(0, 50)
      + '_' + new Date().toISOString().slice(0, 10) + '.xlsx';
    XLSX.writeFile(wb, fileName);
    toast('Excel scaricato ✓');
  } catch(e){
    console.error('exportQuickResult error:', e);
    toast('Errore export Excel: ' + e.message, 'error');
  }
};

// ─── STATISTICHE PER ANNO ─────────────────────────────────────────────────────

const EU_COUNTRIES = new Set([
  'italiana','italiano','italiana/o','italiana / italiano',
  'tedesca','francese','spagnola','portoghese','olandese','belga','austriaca',
  'greca','polacca','rumena','bulgara','ungherese','ceca','slovacca','slovena',
  'croata','estone','lettone','lituana','finlandese','svedese','danese',
  'irlandese','cipriota','lussemburghese','maltese','ue','europea',
  'germany','france','spain','poland','romania','portugal','netherlands',
  'eu','european','comunitario','comunitaria'
]);

function isEU(cittadinanza){
  if(!cittadinanza) return false;
  return EU_COUNTRIES.has(cittadinanza.toLowerCase().trim());
}

function parseYear(dateStr){
  if(!dateStr) return null;
  const p = dateStr.split(/[\/\-]/);
  if(p.length !== 3) return null;
  const y = p[0].length === 4 ? parseInt(p[0]) : parseInt(p[2]);
  return isNaN(y) ? null : y;
}

App.openStats = function(){
  // Build year selector from 2020 to current year
  const currentYear = new Date().getFullYear();
  const years = [];
  for(let y = currentYear; y >= 2020; y--) years.push(y);

  document.getElementById('modal-title').textContent = '📊 Statistiche per Anno';
  document.getElementById('modal-body').innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px;flex-wrap:wrap">
      <label style="font-size:13px;font-weight:700;color:var(--text2)">Anno di riferimento:</label>
      <select id="stats-year" onchange="App.renderStats()" style="font-size:15px;font-weight:700;padding:8px 16px;border-radius:8px;border:2px solid var(--accent);color:var(--accent);background:var(--surface);cursor:pointer;outline:none">
        ${years.map(y => `<option value="${y}">${y}</option>`).join('')}
      </select>
      <span style="font-size:12px;color:var(--text3)">Scorri per cambiare anno</span>
    </div>
    <div id="stats-content"></div>`;

  document.getElementById('modal-footer').innerHTML =
    `<button class="btn btn-ghost" onclick="App.printStats()">🖨 Stampa</button>
     <button class="btn btn-primary" onclick="App.closeModal()">Chiudi</button>`;

  this.openModal();
  requestAnimationFrame(()=>requestAnimationFrame(()=>this.renderStats()));

  // Mouse wheel on year selector
  document.getElementById('stats-year').addEventListener('wheel', function(e){
    e.preventDefault();
    const opts = [...this.options];
    const cur = this.selectedIndex;
    if(e.deltaY > 0 && cur < opts.length-1) this.selectedIndex = cur+1;
    if(e.deltaY < 0 && cur > 0) this.selectedIndex = cur-1;
    App.renderStats();
  }, {passive:false});
};

App.renderStats = function(){
  const year = parseInt(document.getElementById('stats-year').value);
  const dip  = Store.getRows('dipendenti');
  const cont = Store.getRows('contratti');
  const form = Store.getRows('formazione');

  const AZIENDE = ['ALIANTE Soc. Coop.','CAPITOLINA LOGISTICA Scarl','FIPAM  Scarl',
                   'SERIAM Scarl','CONSORZIO CAPITOLINA Srl','SNA Servizi & Management Srl',"SOCIETA' CESTINO"];

  function activeInYear(r, yr){
    const assYear = parseYear(r['Data assunzione']||r['Data Assunzione']||'');
    const fineStr = r['Data fine rapporto']||'';
    const fineYear = parseYear(fineStr);
    if(!assYear || assYear > yr) return false;
    if(fineYear && fineYear < yr) return false;
    return true;
  }

  function contrattiForDip(nsocio, yr){
    return cont.filter(c => {
      const id = (c['Id Dipendente (N° Socio)']||c['Matricola']||'').trim();
      if(!id || id !== nsocio.trim()) return false;
      const startY = parseYear(c['Data inizio']||c['Data assunzione']||c['Data Assunzione']||'');
      const endY   = parseYear(c['Data fine']||c['Scadenza Contratto']||'');
      if(!startY || startY > yr) return false;
      if(endY && endY < yr) return false;
      return true;
    });
  }

  // Build stats per azienda with M/F breakdown for each metric
  const stats = {};
  [...AZIENDE, 'Altra'].forEach(az => {
    stats[az] = {
      attivi:{tot:0,m:0,f:0},  non_attivi:{tot:0,m:0,f:0},
      det:{tot:0,m:0,f:0},     indet:{tot:0,m:0,f:0},
      fulltime:{tot:0,m:0,f:0},parttime:{tot:0,m:0,f:0},
      eu:{tot:0,m:0,f:0},      extraeu:{tot:0,m:0,f:0},
    };
  });

  dip.forEach(r => {
    const az = AZIENDE.find(a => a.trim() === (r.Azienda||'').trim()) || 'Altra';
    const sesso = (r.Sesso||'').toLowerCase();
    const isM = sesso.includes('maschio')||sesso==='m';
    const isF = sesso.includes('femmina')||sesso==='f';
    const mf  = isM?'m':isF?'f':null;

    function inc(obj){
      obj.tot++;
      if(mf) obj[mf]++;
    }

    const active = activeInYear(r, year);
    if(active) inc(stats[az].attivi); else inc(stats[az].non_attivi);

    // EU/ExtraEU
    const citt = r.Cittadinanza||r['Nazionalità']||'';
    if(citt){ if(isEU(citt)) inc(stats[az].eu); else inc(stats[az].extraeu); }

    // Contratto e orario
    const nsocio = (r['N° Socio']||'').trim();
    if(nsocio){
      const cs = contrattiForDip(nsocio, year);
      if(cs.length){
        const last = cs[cs.length-1];
        const tipo = (last['Tipologia contrattuale']||'').toLowerCase();
        if(tipo.includes('indeterminato')) inc(stats[az].indet);
        else if(tipo.includes('determinato')||tipo.includes('intermittente')) inc(stats[az].det);
        const orario = (last['Tipologia orario contrattuale']||'').toLowerCase();
        if(orario.includes('full')) inc(stats[az].fulltime);
        else if(orario.includes('part')) inc(stats[az].parttime);
      }
    }
  });

  // Formazione per tipo e anno
  const formByTipo = {};
  form.forEach(r => {
    const y = parseYear(r['Data Corso']||r['Data']||'');
    if(y !== year) return;
    const tipo = r['Tipologia Corso']||r['Tipo formazione']||'N/D';
    if(!formByTipo[tipo]) formByTipo[tipo]=0;
    formByTipo[tipo]++;
  });
  const totalForm = Object.values(formByTipo).reduce((a,b)=>a+b,0);

  // ── Render helpers ──────────────────────────────────────
  function statRow(label, obj, color=''){
    const num = typeof obj === 'object' ? obj.tot : obj;
    const hasMF = typeof obj === 'object' && (obj.m || obj.f);
    return `<div class="stat-row-block">
      <div class="stat-row">
        <span class="stat-row-label">${label}</span>
        <span class="stat-row-val"${color?` style="color:${color}"`:''}>${num}</span>
      </div>
      ${hasMF ? `<div class="stat-mf-row">
        <span class="mf-item male">👨 Uomini: <strong>${obj.m||0}</strong></span>
        <span class="mf-item female">👩 Donne: <strong>${obj.f||0}</strong></span>
      </div>` : ''}
    </div>`;
  }

  function azCard(az, idx){
    const s = stats[az];
    const tot = s.attivi.tot + s.non_attivi.tot;
    if(!tot) return '';
    const shortAz = az.replace(' Soc. Coop.','').replace(' Scarl','').replace(' Srl','').replace("SOCIETA' CESTINO","CESTINO");
    return `<div class="stats-az-card">
      <div class="stats-az-header">
        ${shortAz}
        <button class="stats-print-btn" onclick="App.printSingleStats('${az.replace(/'/g,"\'")}',${year})" title="Stampa ${shortAz}">🖨</button>
      </div>
      <div class="stats-az-body">
        <div class="stats-section-title">👤 Stato Dipendenti</div>
        ${statRow('✅ Attivi', s.attivi, 'var(--success)')}
        ${statRow('❌ Non in forza', s.non_attivi, 'var(--danger)')}
        ${statRow('Totale', {tot,m:s.attivi.m+s.non_attivi.m,f:s.attivi.f+s.non_attivi.f})}
        <div class="stats-section-title">📄 Tipo Contratto</div>
        ${statRow('Tempo indeterminato', s.indet, 'var(--success)')}
        ${statRow('Tempo determinato', s.det)}
        <div class="stats-section-title">⏱ Orario</div>
        ${statRow('Full Time', s.fulltime)}
        ${statRow('Part Time', s.parttime)}
        <div class="stats-section-title">🌍 Cittadinanza</div>
        ${statRow('Comunitari (EU)', s.eu)}
        ${statRow('Extracomunitari', s.extraeu, 'var(--warn)')}
      </div>
    </div>`;
  }

  const allAz = [...AZIENDE, 'Altra'];
  const cardsHtml = allAz.map((az,i) => azCard(az,i)).join('');

  const formHtml = Object.entries(formByTipo).sort((a,b)=>b[1]-a[1]).map(([tipo,n]) => {
    const pct = totalForm ? Math.round(n/totalForm*100) : 0;
    return `<div class="bar-item">
      <span class="bar-label" title="${esc(tipo)}">${esc(tipo)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:var(--accent2)"></div></div>
      <span class="bar-count">${n}</span>
    </div>`;
  }).join('') || '<p style="color:var(--text3);font-size:13px">Nessun corso per questo anno.</p>';

  document.getElementById('stats-content').innerHTML =
    '<p style="font-size:12px;color:var(--text3);margin-bottom:14px">I contatori 👨/👩 indicano la suddivisione uomini/donne per ogni voce.</p>' +
    '<div class="stats-az-grid">' + cardsHtml + '</div>' +
    '<div class="panel" style="margin-top:16px"><div class="panel-header">🎓 Formazione per Tipo — Anno ' + year + ' (' + totalForm + ' corsi totali)</div><div class="panel-body">' + formHtml + '</div></div>' +
    '<div class="panel stats-content-screen-only" style="margin-top:16px"><div class="panel-header">📊 Grafico Complessivo — Anno ' + year + '</div><div class="panel-body"><canvas id="chart-overall" height="120"></canvas></div></div>' +
    allAz.filter(az=>(stats[az]?.attivi?.tot||0)+(stats[az]?.non_attivi?.tot||0)>0).map(az=>
      '<div class="panel stats-content-screen-only" style="margin-top:14px"><div class="panel-header">📊 ' + az.replace(' Soc. Coop.','').replace(' Scarl','').replace(' Srl','') + ' — Anno ' + year + '</div>' +
      '<div class="panel-body" style="display:grid;grid-template-columns:1fr 1fr;gap:16px">' +
      '<canvas id="chart-' + az.replace(/[^a-zA-Z0-9]/g,'_') + '-stato" height="200"></canvas>' +
      '<canvas id="chart-' + az.replace(/[^a-zA-Z0-9]/g,'_') + '-dettagli" height="200"></canvas>' +
      '</div></div>'
    ).join('');

  // Draw charts after DOM update (timeout per garantire che il modal sia visibile e dimensionato)
  requestAnimationFrame(()=>requestAnimationFrame(()=>App._drawStatsCharts(year, stats, allAz, formByTipo)));

  // Store stats for print
  App._lastStats = {year, stats, formByTipo, totalForm, allAz};
};

App._drawStatsCharts = function(year, stats, allAz, formByTipo){
  function drawBar(canvasId, labels, datasets, title){
    const canvas = document.getElementById(canvasId);
    if(!canvas) return;
    const ctx = canvas.getContext('2d');
    const parentW = canvas.parentElement ? canvas.parentElement.clientWidth : 0;
    const W = Math.max(canvas.offsetWidth, parentW, 380);
    const H = parseInt(canvas.getAttribute('height')) || 200;
    canvas.style.width = W+'px';
    canvas.style.height = H+'px';
    canvas.width = W;
    canvas.height = H;
    const barW = Math.max(8, (W - 60) / (labels.length * datasets.length + labels.length));
    const groupW = barW * datasets.length + 4;
    const maxVal = Math.max(1, ...datasets.flatMap(d=>d.data));
    const COLORS = ['#2563eb','#db2777','#16a34a','#d97706','#7c3aed','#0891b2'];
    const padL=50, padT=30, padB=60, padR=10;
    const chartH = H - padT - padB;
    const chartW = W - padL - padR;

    ctx.clearRect(0,0,W,H);
    // Title
    ctx.fillStyle='#374151'; ctx.font='bold 11px Arial'; ctx.textAlign='center';
    ctx.fillText(title, W/2, 16);

    // Grid lines
    ctx.strokeStyle='#e5e7eb'; ctx.lineWidth=0.5;
    for(let i=0;i<=4;i++){
      const y = padT + chartH - (i/4)*chartH;
      ctx.beginPath(); ctx.moveTo(padL,y); ctx.lineTo(W-padR,y); ctx.stroke();
      ctx.fillStyle='#9ca3af'; ctx.font='9px Arial'; ctx.textAlign='right';
      ctx.fillText(Math.round(maxVal*i/4), padL-4, y+3);
    }

    // Bars
    labels.forEach((label,gi)=>{
      const gx = padL + (gi/(labels.length))*(chartW) + chartW/(labels.length*2) - groupW/2;
      datasets.forEach((ds,di)=>{
        const val = ds.data[gi]||0;
        const bx = gx + di*barW;
        const bh = (val/maxVal)*chartH;
        const by = padT + chartH - bh;
        ctx.fillStyle = COLORS[di % COLORS.length];
        ctx.fillRect(bx, by, barW-2, bh);
        if(val>0){
          ctx.fillStyle='#111'; ctx.font='9px Arial'; ctx.textAlign='center';
          ctx.fillText(val, bx+barW/2-1, by-2);
        }
      });
      // Label
      ctx.fillStyle='#374151'; ctx.font='9px Arial'; ctx.textAlign='center';
      const lx = padL + (gi+0.5)*(chartW/labels.length);
      ctx.save(); ctx.translate(lx, H-padB+14);
      if(label.length>8){ctx.rotate(-0.4);}
      ctx.fillText(label.slice(0,14), 0, 0);
      ctx.restore();
    });

    // Legend
    datasets.forEach((ds,di)=>{
      ctx.fillStyle=COLORS[di%COLORS.length];
      ctx.fillRect(padL + di*80, H-12, 10, 8);
      ctx.fillStyle='#374151'; ctx.font='9px Arial'; ctx.textAlign='left';
      ctx.fillText(ds.label, padL+di*80+13, H-5);
    });
  }

  const AZIENDE_SHORT = {
    'ALIANTE Soc. Coop.':          'ALIANTE',
    'CAPITOLINA LOGISTICA Scarl':  'CAPITOLINA',
    'FIPAM  Scarl':                'FIPAM',
    'SERIAM Scarl':                'SERIAM',
    'CONSORZIO CAPITOLINA Srl':    'CONSORZIO',
    'SNA Servizi & Management Srl':'SNA',
    "SOCIETA' CESTINO":            'CESTINO',
    'Altra':                       'Altra',
  };

  const activeAz = allAz.filter(az=>(stats[az]?.attivi?.tot||0)+(stats[az]?.non_attivi?.tot||0)>0);
  const labels = activeAz.map(az=>AZIENDE_SHORT[az]||az.slice(0,10));

  // ── Grafico complessivo (tutti gli indicatori per azienda) ──────────────────
  drawBar('chart-overall', labels, [
    {label:'Attivi',        data: activeAz.map(az=>stats[az].attivi.tot||0)},
    {label:'Non in forza',  data: activeAz.map(az=>stats[az].non_attivi.tot||0)},
    {label:'T.Indeterminato',data:activeAz.map(az=>stats[az].indet.tot||0)},
    {label:'T.Determinato', data: activeAz.map(az=>stats[az].det.tot||0)},
    {label:'Full Time',     data: activeAz.map(az=>stats[az].fulltime.tot||0)},
    {label:'Part Time',     data: activeAz.map(az=>stats[az].parttime.tot||0)},
  ], 'Tutti gli indicatori per Azienda');

  // ── Grafici per singola azienda ────────────────────────────────────────────
  activeAz.forEach(az=>{
    const s = stats[az];
    const key = az.replace(/[^a-zA-Z0-9]/g,'_');

    // Grafico 1: Stato + Genere
    drawBar('chart-'+key+'-stato',
      ['Attivi','Non in forza','Uomini','Donne'],
      [
        {label:'Totale', data:[s.attivi.tot, s.non_attivi.tot, s.attivi.m+s.non_attivi.m, s.attivi.f+s.non_attivi.f]},
        {label:'Uomini', data:[s.attivi.m, s.non_attivi.m, 0, 0]},
        {label:'Donne',  data:[s.attivi.f, s.non_attivi.f, 0, 0]},
      ],
      'Stato Dipendenti e Genere'
    );

    // Grafico 2: Contratto + Orario + Cittadinanza
    drawBar('chart-'+key+'-dettagli',
      ['T.Indet.','T.Det.','Full Time','Part Time','EU','ExtraEU'],
      [
        {label:'Totale', data:[s.indet.tot, s.det.tot, s.fulltime.tot, s.parttime.tot, s.eu.tot, s.extraeu.tot]},
        {label:'Uomini', data:[s.indet.m,   s.det.m,   s.fulltime.m,   s.parttime.m,   s.eu.m,   s.extraeu.m]},
        {label:'Donne',  data:[s.indet.f,   s.det.f,   s.fulltime.f,   s.parttime.f,   s.eu.f,   s.extraeu.f]},
      ],
      'Contratto, Orario e Cittadinanza'
    );
  });
};

App.printSingleStats = function(az, year){
  App._printStatsFor([az], year);
};

App.printStats = function(){
  const year = parseInt(document.getElementById('stats-year')?.value || new Date().getFullYear());
  if(!App._lastStats) return;
  App._printStatsFor(App._lastStats.allAz, year);
};

App._printStatsFor = function(aziende, year){
  if(!App._lastStats) return;
  const {stats, formByTipo, totalForm, allAz} = App._lastStats;
  const oggi = new Date().toLocaleDateString('it-IT');
  const isSingle = aziende.length === 1;

  // Forza il ridisegno dei grafici (solo se stampa singola azienda, serve per i 2 grafici)
  if(isSingle){
    try{ App._drawStatsCharts(year, stats, allAz, formByTipo); }catch(e){ console.warn('Ridisegno grafici fallito:', e.message); }
  }

  function mfLine(label, obj, color=''){
    const num = typeof obj==='object' ? obj.tot : obj;
    const mf = typeof obj==='object' ? `<small style="color:#666"> (👨${obj.m||0} 👩${obj.f||0})</small>` : '';
    return `<div class="sr"><span>${label}</span><span${color?` style="color:${color};font-weight:700"`:' style="font-weight:700"'}>${num}${mf}</span></div>`;
  }

  const cards = aziende.map(az => {
    const s = stats[az];
    if(!s) return '';
    const tot = s.attivi.tot + s.non_attivi.tot;
    if(!tot) return '';
    const shortAz = az.replace(' Soc. Coop.','').replace(' Scarl','').replace(' Srl','');
    return `<div class="card">
      <div class="card-hdr">${shortAz}</div>
      <div class="card-body">
        <div class="sec">👤 Stato</div>
        ${mfLine('Attivi',s.attivi,'#16a34a')}
        ${mfLine('Non in forza',s.non_attivi,'#dc2626')}
        ${mfLine('Totale',{tot,m:s.attivi.m+s.non_attivi.m,f:s.attivi.f+s.non_attivi.f})}
        <div class="sec">📄 Contratto</div>
        ${mfLine('Tempo indeterminato',s.indet,'#16a34a')}
        ${mfLine('Tempo determinato',s.det)}
        <div class="sec">⏱ Orario</div>
        ${mfLine('Full Time',s.fulltime)}
        ${mfLine('Part Time',s.parttime)}
        <div class="sec">🌍 Cittadinanza</div>
        ${mfLine('Comunitari',s.eu)}
        ${mfLine('Extracomunitari',s.extraeu,'#d97706')}
      </div>
    </div>`;
  }).join('');

  const formRows = Object.entries(formByTipo).sort((a,b)=>b[1]-a[1]).map(([t,n])=>
    `<div class="sr"><span>${t}</span><span style="font-weight:700">${n}</span></div>`).join('');

  // ── Estrai i grafici già disegnati come immagini PNG ─────────────────────────
  let chartsHtml = '';
  try{
    if(isSingle){
      const key = aziende[0].replace(/[^a-zA-Z0-9]/g,'_');
      const c1 = document.getElementById('chart-'+key+'-stato');
      const c2 = document.getElementById('chart-'+key+'-dettagli');
      const img1 = (c1 && c1.width>0) ? c1.toDataURL('image/png') : '';
      const img2 = (c2 && c2.width>0) ? c2.toDataURL('image/png') : '';
      if(img1 || img2){
        chartsHtml = `<div class="chart-section">
          <div class="chart-hdr">📊 Grafici — ${aziende[0]}</div>
          <div class="chart-body">
            ${img1?`<img src="${img1}" class="chart-img"/>`:''}
            ${img2?`<img src="${img2}" class="chart-img"/>`:''}
          </div>
        </div>`;
      } else {
        chartsHtml = '<div class="chart-warn">⚠ Grafici non disponibili: apri prima la finestra Statistiche e attendi il caricamento, poi stampa.</div>';
      }
    }
    // Stampa complessiva (tutte le aziende): nessun grafico, solo dati tabellari
  }catch(e){
    console.warn('Impossibile estrarre i grafici:', e.message);
    if(isSingle) chartsHtml = '<div class="chart-warn">⚠ Errore nel caricamento dei grafici: '+e.message+'</div>';
  }

  const html=`<!DOCTYPE html><html lang="it"><head><meta charset="UTF-8"/>
  <title>Statistiche ${year}${isSingle?' — '+aziende[0]:''}</title>
  <style>
    @page{size:A4 portrait;margin:10mm;}
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:Arial,sans-serif;font-size:9px;color:#111;}
    .header{border-bottom:2px solid #1F4E79;padding-bottom:6px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:flex-end;}
    .header h1{font-size:14px;font-weight:800;color:#1F4E79;}
    .grid{display:grid;grid-template-columns:repeat(${isSingle?'1':'3'},1fr);gap:8px;margin-bottom:10px;}
    .card{border:1px solid #d1d9e6;border-radius:6px;overflow:hidden;break-inside:avoid;}
    .card-hdr{background:#1F4E79;color:#fff;padding:5px 8px;font-size:9px;font-weight:700;}
    .card-body{padding:5px 8px;}
    .sec{font-size:8px;font-weight:700;color:#2E75B6;text-transform:uppercase;margin:5px 0 2px;padding-bottom:2px;border-bottom:1px solid #e5e7eb;}
    .sr{display:flex;justify-content:space-between;padding:2px 0;font-size:8px;border-bottom:1px solid #f8f8f8;}
    .form-section{border:1px solid #d1d9e6;border-radius:6px;overflow:hidden;margin-top:8px;}
    .form-hdr{background:#0891b2;color:#fff;padding:5px 8px;font-size:9px;font-weight:700;}
    .form-body{padding:6px 8px;}
    .chart-section{border:1px solid #d1d9e6;border-radius:6px;overflow:hidden;margin-top:10px;break-inside:avoid;}
    .chart-hdr{background:#475569;color:#fff;padding:5px 8px;font-size:9px;font-weight:700;}
    .chart-body{padding:8px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;}
    .chart-img{max-width:48%;height:auto;border:1px solid #e5e7eb;border-radius:4px;}
    .chart-img-full{max-width:100%;height:auto;border:1px solid #e5e7eb;border-radius:4px;}
    .chart-warn{background:#fef9c3;border:1px solid #eab308;border-radius:6px;padding:8px 12px;font-size:9px;color:#92400e;margin-top:8px;}
    .footer{margin-top:6px;font-size:7px;color:#999;text-align:right;}
    @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
    .card,.chart-section{break-inside:avoid;}}
  </style></head><body>
  <div class="header">
    <h1>📊 Statistiche ${isSingle?aziende[0]:'Tutte le Aziende'} — Anno ${year}</h1>
    <span style="font-size:8px;color:#555">${oggi}</span>
  </div>
  <div class="grid">${cards}</div>
  ${chartsHtml}
  ${totalForm>0?`<div class="form-section">
    <div class="form-hdr">🎓 Formazione per Tipo — ${totalForm} corsi totali</div>
    <div class="form-body">${formRows}</div>
  </div>`:''}
  <div class="footer">Gestionale Dipendenti — ${oggi}</div>
  <script>
    window.onload=function(){
      // Aspetta che tutte le immagini (grafici) siano caricate prima di stampare
      const imgs=[...document.images];
      const pending=imgs.filter(img=>!img.complete);
      if(pending.length===0){
        setTimeout(()=>window.print(),100);
      } else {
        let loaded=0;
        pending.forEach(img=>{
          img.onload=img.onerror=()=>{ loaded++; if(loaded===pending.length) setTimeout(()=>window.print(),100); };
        });
      }
      window.onafterprint=function(){window.close();};
    };
  <\/script>
  </body></html>`;
  const w=window.open('','_blank');
  if(!w){toast('Abilita i popup per stampare','error');return;}
  w.document.write(html);w.document.close();
  console.log('Stampa generata. Grafici inclusi:', chartsHtml.length>0);
};

// (funzione printStats legacy rimossa - era duplicata e copiava innerHTML grezzo coi canvas vuoti)
