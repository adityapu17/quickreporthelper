// Functions/rostering.js — single-page rostering: pick month/year → calendar view with inline editing

const ROSTERING_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rostering — Intan</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"></script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/shell.css">
<style>
  :root{
    --ink:#1b2430; --slate:#425066; --slate-soft:#6b7a8f; --line:#d9e0e8;
    --paper:#f6f8fa; --card:#ffffff; --teal:#0f7a6b; --teal-soft:#e4f2ef;
    --red:#b3432f; --amber:#c98a1d; --blue:#3568c9;
    --mono: "IBM Plex Mono", "SFMono-Regular", Consolas, monospace;
    --sans: "Segoe UI", "Poppins", Arial, sans-serif;
    --heading: "Poppins", "Segoe UI", Arial, sans-serif;
  }
  *{box-sizing:border-box;}
  @keyframes pageFade{ from{opacity:0;} to{opacity:1;} }
  @keyframes cardIn{ from{opacity:0; transform:translateY(6px);} to{opacity:1; transform:translateY(0);} }
  @keyframes popIn{ from{opacity:0; transform:translateY(-4px) scale(.97);} to{opacity:1; transform:translateY(0) scale(1);} }
  body{ animation:pageFade .2s ease; margin:0; background:var(--paper); color:var(--ink); font-family:var(--sans); }
  button, select, input, a{ transition:background-color .15s ease, border-color .15s ease, color .15s ease, transform .1s ease, box-shadow .15s ease; }
  button:active{ transform:scale(.96); }
  select:focus, input:focus{ outline:none; border-color:var(--teal); box-shadow:0 0 0 3px rgba(15,122,107,.12); }
  .fade-in{ animation:cardIn .2s ease both; }

  header{padding:20px 24px 14px; border-bottom:1px solid var(--line); background:var(--card); display:flex; align-items:center; justify-content:space-between; gap:16px; flex-wrap:wrap;}
  header h1{margin:0; font-size:18px; letter-spacing:-0.01em; font-weight:700; font-family:var(--heading);}
  .header-account{display:flex; align-items:center; gap:10px; font-size:12px; color:var(--slate-soft); white-space:nowrap;}
  .header-account button{background:none; border:1px solid var(--line); border-radius:6px; padding:5px 11px; font-size:12px; cursor:pointer; color:var(--slate); font-family:var(--sans);}
  .header-account button:hover{background:var(--paper);}

  .bot-helper{ position:relative; }
  .bot-helper button{ border:none; border-radius:10px; width:36px; height:36px; padding:2px; background:none; cursor:pointer; }
  .bot-helper button:hover{ background:var(--paper); }
  @keyframes botFloat{ 0%,100%{transform:translateY(0);} 50%{transform:translateY(-2px);} }
  .bot-helper button img{ width:100%; height:100%; object-fit:contain; display:block; animation:botFloat 3.2s ease-in-out infinite; }
  .bot-bubble{
    position:absolute; top:calc(100% + 10px); right:0; width:260px;
    background:#fff; border:1px solid var(--line); border-radius:12px; padding:12px 14px;
    font-size:12px; line-height:1.5; color:var(--ink); box-shadow:0 6px 20px rgba(20,30,45,.14);
    display:none; z-index:30; text-align:left; white-space:normal; overflow-wrap:break-word;
  }
  .bot-bubble.show{ display:block; animation:popIn .18s ease; }
  .bot-bubble::after{ content:''; position:absolute; top:-6px; right:13px; width:11px; height:11px; background:#fff; border-left:1px solid var(--line); border-top:1px solid var(--line); transform:rotate(45deg); }
  .bot-bubble b{ display:block; margin-bottom:4px; color:var(--teal); }

  .wrap{max-width:1600px; margin:0 auto; padding:16px 24px 48px;}

  .card{background:var(--card); border:1px solid var(--line); border-radius:14px; margin-bottom:16px; overflow:hidden; box-shadow:0 1px 2px rgba(20,30,45,.04);}
  .card h2{margin:0; padding:12px 16px; font-size:13.5px; font-weight:700; border-bottom:1px solid var(--line); display:flex; align-items:center; justify-content:space-between; background:#fbfcfd; font-family:var(--heading);}

  .btn-primary{ background:var(--teal); border:1px solid var(--teal); color:#fff; font-weight:600; border-radius:7px; padding:8px 16px; font-size:13px; cursor:pointer; }
  .btn-primary:hover{ filter:brightness(1.05); }
  .btn-ghost{ font-family:var(--sans); font-size:13px; border-radius:7px; border:1px solid var(--line); padding:7px 14px; background:var(--card); color:var(--ink); cursor:pointer; }
  .btn-ghost:hover{ background:var(--paper); }
  .btn-danger{ background:var(--red); border:1px solid var(--red); color:#fff; font-weight:600; border-radius:7px; padding:8px 16px; font-size:13px; cursor:pointer; }
  .btn-sm{ font-size:11.5px; padding:4px 10px; }

  .empty-state{ background:var(--card); border:1px solid var(--line); border-radius:10px; padding:32px; text-align:center; color:var(--slate-soft); font-size:13.5px; }

  /* Month/Year picker */
  .picker-bar{display:flex; gap:12px; align-items:end; flex-wrap:wrap; padding:16px;}
  .picker-field{display:flex; flex-direction:column; gap:4px;}
  .picker-field label{font-size:11px; font-weight:700; color:var(--slate-soft); text-transform:uppercase; letter-spacing:.03em;}
  .picker-field select, .picker-field input[type=number]{font-family:var(--sans); font-size:13.5px; border-radius:7px; border:1px solid var(--line); padding:8px 12px; background:var(--card); color:var(--ink); min-width:140px;}

  /* Tabs */
  .roster-tabs{display:inline-flex; gap:4px; padding:4px; background:#e9edf2; border-radius:11px; margin-bottom:16px;}
  .roster-tab{border:none; background:transparent; font-family:var(--sans); font-size:13px; font-weight:600; color:var(--slate-soft); padding:8px 18px; border-radius:8px; cursor:pointer;}
  .roster-tab:hover{color:var(--ink);}
  .roster-tab.active{background:var(--card); color:var(--teal); box-shadow:0 1px 3px rgba(20,30,45,.14);}

  /* Calendar (modern, tetap simple) */
  .calendar-wrap{overflow:auto; max-height:680px; padding-bottom:4px;}
  .calendar-table{width:100%; border-collapse:separate; border-spacing:0; font-size:12px; min-width:max-content; table-layout:fixed;}
  .calendar-table th{position:sticky; top:0; z-index:10; background:#fff; padding:8px 2px 6px; border-bottom:1px solid var(--line); font-weight:600; color:var(--slate-soft); text-align:center;}
  .calendar-table th .dn{display:block; font-size:9.5px; text-transform:uppercase; letter-spacing:.05em;}
  .calendar-table th .dd{display:block; font-size:15px; font-weight:700; color:var(--ink); margin-top:2px; line-height:1.3;}
  .calendar-table th.weekend .dn, .calendar-table th.weekend .dd{color:var(--red);}
  .calendar-table th.today .dd{background:var(--teal); color:#fff; border-radius:999px; width:26px; height:26px; line-height:26px; margin:2px auto 0; font-size:13px;}
  .calendar-table th.agent-col{left:0; z-index:20; text-align:left; padding:8px 14px; font-size:10.5px; text-transform:uppercase; letter-spacing:.05em; vertical-align:bottom;}
  .calendar-table td{text-align:center; padding:3px 2px; height:38px; border-bottom:1px solid #f0f3f6; vertical-align:middle; background:#fff;}
  .calendar-table td.weekend{background:#fdf4f2;}
  .calendar-table td.today{background:#eaf6f3;}
  .calendar-table td.agent-col{position:sticky; left:0; z-index:15; text-align:left; padding:3px 8px 3px 10px; background:#fff; box-shadow:1px 0 0 #eef1f4;}
  .calendar-table tbody tr:hover td{background-image:linear-gradient(rgba(15,122,107,.06),rgba(15,122,107,.06));}

  .section-row td{background:var(--sec,#f0f4f8); padding:7px 14px; height:auto; font-size:10.5px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--slate); border-bottom:1px solid #e6ebf0;}
  .section-row td.agent-col{background:var(--sec,#f0f4f8); box-shadow:none;}
  .calendar-table tbody tr.section-row:hover td{background-image:none;}

  .shift-select{appearance:none; -webkit-appearance:none; width:100%; height:28px; border:1px solid transparent; background:transparent; font-family:var(--sans); font-size:11px; font-weight:700; text-align:center; text-align-last:center; cursor:pointer; padding:0 2px; border-radius:8px;}
  .shift-select:hover{border-color:var(--line);}
  .shift-select:focus{outline:none; border-color:var(--teal); box-shadow:0 0 0 3px rgba(15,122,107,.14);}

  .stats-table{width:100%; border-collapse:collapse; font-size:12px; margin:0;}
  .stats-table th{text-align:right; padding:8px 12px; font-size:10px; text-transform:uppercase; letter-spacing:.05em; color:var(--slate-soft); border-bottom:1px solid var(--line); background:#fbfcfd;}
  .stats-table th:first-child, .stats-table td:first-child{text-align:left;}
  .stats-table td{text-align:right; padding:7px 12px; border-bottom:1px solid #f0f3f6; font-variant-numeric:tabular-nums;}
  .stats-table tr.team td{font-weight:700; background:var(--teal-soft); border-bottom:none;}


  /* Data Karyawan */
  .emp-block{padding:14px 16px 4px;}
  .emp-label{font-size:10.5px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:var(--slate-soft); margin-bottom:8px;}
  .emp-teams{display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px;}
  .emp-chip{display:inline-flex; align-items:center; gap:6px; padding:5px 12px; border-radius:999px; border:1px solid var(--line); font-size:12px; font-weight:600; color:var(--ink);}
  .emp-chip b{font-weight:700; color:var(--slate-soft);}
  .emp-chip button{background:none; border:none; cursor:pointer; color:var(--red); font-size:11px; padding:0 0 0 2px;}
  .emp-form{display:flex; flex-wrap:wrap; gap:8px; align-items:center;}
  .emp-form input[type=text], .emp-form select, .emp-table select{font-family:var(--sans); font-size:13px; padding:7px 10px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--ink);}
  .emp-form input:focus, .emp-form select:focus, .emp-table select:focus{outline:none; border-color:var(--teal); box-shadow:0 0 0 3px rgba(15,122,107,.12);}
  .emp-table-wrap{padding:6px 16px 8px; max-height:560px; overflow:auto;}
  .emp-table{width:100%; border-collapse:collapse; font-size:13px;}
  .emp-table th{text-align:left; padding:8px 10px; font-size:10.5px; letter-spacing:.05em; text-transform:uppercase; color:var(--slate-soft); border-bottom:1px solid var(--line); position:sticky; top:0; background:#fff;}
  .emp-table td{padding:7px 10px; border-bottom:1px solid #f0f3f6;}
  .emp-table td .emp-act{display:flex; gap:6px; justify-content:flex-end;}
  .emp-note{padding:6px 16px 16px; font-size:12px; color:var(--slate-soft);}
  .emp-msg{padding:0 16px; font-size:12.5px; color:var(--red); min-height:0;}

  /* Created Roster */
  .saved-grid{display:grid; grid-template-columns:repeat(auto-fill,minmax(270px,1fr)); gap:12px; padding:16px;}
  .saved-roster{border:1px solid var(--line); border-radius:12px; padding:14px 16px; background:#fff; display:flex; flex-direction:column; gap:14px;}
  .saved-roster:hover{border-color:var(--teal); box-shadow:0 4px 14px rgba(20,30,45,.08);}
  .saved-roster-title{display:block; font-family:var(--heading); font-weight:700; font-size:15px;}
  .saved-roster-meta{display:block; font-size:12px; color:var(--slate-soft); margin-top:4px; line-height:1.6;}
  .saved-roster-actions{display:flex; gap:8px;}
  .saved-roster-actions .btn-primary{padding:5px 14px; font-size:12px;}

  /* New shift code colors */
  .shift-OFF{background:rgba(25,135,84,.18); color:#198754;}      /* Green */
  .shift-CT{background:rgba(13,110,253,.18); color:#0d6efd;}      /* Blue */
  .shift-TR{background:rgba(253,126,20,.18); color:#fd7e14;}      /* Orange */
  .shift--{background:rgba(220,53,69,.18); color:#dc3545;}       /* Red */
  /* Other shift codes: black/white, no color bg */
  .shift-B2,.shift-C2,.shift-D1,.shift-D2,.shift-E2,.shift-F1,.shift-H1,.shift-I2,.shift-J1,.shift-K1,.shift-L,.shift-M{background:transparent; color:#111827;}
  .shift-empty{background:transparent; color:var(--slate-soft);}

  /* Agent name dropdown styling */
  .agent-name-select{width:100%; height:30px; border:1px solid transparent; background:transparent; font-family:var(--sans); font-size:12px; font-weight:600; text-align:left; cursor:pointer; padding:0 4px; border-radius:8px; color:#111827;}
  .agent-name-select:hover{border-color:var(--line);}
  .agent-name-select:focus{outline:none; background:var(--teal-soft);}

  .shift-legend{display:flex; flex-wrap:wrap; gap:6px; padding:12px 16px 10px; font-size:10.5px;}
  .shift-legend-item{display:flex; align-items:center; gap:5px; padding:3px 10px; border-radius:999px; background:#fff; border:1px solid var(--line); font-weight:600; color:var(--slate);}
  .shift-legend-color{width:10px; height:10px; border-radius:50%; border:1px solid rgba(0,0,0,.12);}

  .agent-name-input{width:100%; border:none; background:transparent; font:inherit; font-weight:600; font-size:11.5px; color:var(--ink); padding:2px 4px;}
  .agent-name-input:focus{outline:none; background:var(--teal-soft); border-radius:3px;}

  .agent-row-name{width:100%; min-width:180px; display:flex; align-items:center; gap:6px;}
  .agent-name-wrapper{display:flex; align-items:center; gap:4px;}
  .agent-delete-btn{background:none; border:1px solid var(--line); border-radius:6px; width:22px; height:22px; flex:none; cursor:pointer; color:var(--red); font-size:9px; display:flex; align-items:center; justify-content:center; opacity:0;}
  tr:hover .agent-delete-btn, .agent-delete-btn:focus{opacity:1;}
  @media (hover:none){ .agent-delete-btn{opacity:1;} }

  .toolbar{display:flex; gap:8px; align-items:center; flex-wrap:wrap; padding:8px 16px; border-top:1px solid var(--line); background:#fafbfc;}
  .toolbar-left{display:flex; gap:8px; align-items:center;}
  .toolbar-right{margin-left:auto; display:flex; gap:8px; align-items:center;}

  .roster-info{font-size:12px; color:var(--slate); font-weight:500;}

  /* Dropdown for tambah agent */
  #addAgentDropdownContainer{position:relative; display:inline-block;}
  #addAgentDropdown{width:0; height:0; opacity:0; position:absolute; cursor:pointer;}
  #addAgentOptions{
    position:absolute; bottom:100%; left:0; background:var(--card); border:1px solid var(--line); border-radius:6px;
    box-shadow:0 4px 12px rgba(20,30,45,.14); padding:4px; min-width:140px; z-index:100; display:none;
    flex-direction:column; gap:2px;
  }
  #addAgentOptions button{width:100%; text-align:left; padding:6px 10px; font-size:12px; border:none; background:none; color:var(--ink); cursor:pointer; border-radius:4px;}
  #addAgentOptions button:hover{background:var(--paper);}

  @media (max-width:900px){
    .calendar-table th.agent-col,.calendar-table td.agent-col{width:150px; min-width:150px;}
    .shift-select{font-size:10px;}
  }
</style>
</head>
<body data-section="rostering">
<script src="/shell.js"></script>

<header>
  <div>
    <h1>Rostering</h1>
  </div>
  <div class="header-account">
    <span id="whoami"></span>
    <div class="bot-helper">
      <button id="btn-bot" aria-label="Bantuan" title="Bantuan"><img src="/help-icon.png" alt="Bantuan"></button>
      <div class="bot-bubble" id="bot-bubble">
        <b>Cara pakai</b>
        <div style="margin-top:6px;">1. Pilih <b>Bulan</b> & <b>Tahun</b>, klik <b>Buka Kalender</b></div>
        <div style="margin-top:3px;">2. Kalender langsung terbuka — edit nama agent & pilih shift per tanggal</div>
        <div style="margin-top:3px;">3. <b>+ Tambah Agent</b> — pilih grup (Supervisor/EOS/Helpdesk)</div>
        <div style="margin-top:3px;">4. <b>Isi Weekend (L)</b> otomatis mengisi Sabtu/Minggu</div>
        <div style="margin-top:3px;">5. <b>Ekspor Excel</b> / <b>Simpan Semua</b> ke database</div>
      </div>
    </div>
    <button id="btn-logout">Logout</button>
  </div>
</header>

<div class="wrap">
  <div class="roster-tabs" id="rosterTabs">
    <button class="roster-tab active" id="tabBuat" type="button">Buat / Buka Roster</button>
    <button class="roster-tab" id="tabCreated" type="button">Created Roster</button>
    <button class="roster-tab" id="tabEmployees" type="button">Data Karyawan</button>
  </div>

  <!-- DATA KARYAWAN -->
  <div class="card" id="employeeCard" style="display:none;">
    <h2>
      <span>Data Karyawan</span>
      <span class="roster-info" id="empCount"></span>
    </h2>
    <div class="emp-block">
      <div class="emp-label">Tim</div>
      <div class="emp-teams" id="empTeams"></div>
      <div class="emp-form">
        <input type="text" id="empNewTeam" placeholder="Nama tim baru, mis. QA" maxlength="50">
        <button class="btn-ghost btn-sm" id="empAddTeamBtn" type="button">+ Tambah Tim</button>
      </div>
    </div>
    <div class="emp-block">
      <div class="emp-label">Tambah Karyawan</div>
      <div class="emp-form">
        <input type="text" id="empNewName" placeholder="Nama karyawan" maxlength="80" style="min-width:240px;">
        <select id="empNewTeamSel"></select>
        <button class="btn-primary" id="empAddBtn" type="button">Tambah Karyawan</button>
      </div>
    </div>
    <div class="emp-block" style="padding-bottom:6px;">
      <div class="emp-form">
        <input type="text" id="empSearch" placeholder="Cari nama..." style="min-width:200px;">
        <select id="empFilterTeam"></select>
      </div>
    </div>
    <div class="emp-table-wrap">
      <table class="emp-table">
        <thead><tr><th style="width:44px;">#</th><th>Nama</th><th style="width:240px;">Tim</th><th style="width:150px;"></th></tr></thead>
        <tbody id="empBody"></tbody>
      </table>
    </div>
    <div class="emp-note">Nama dan tim di sini otomatis jadi pilihan di kolom Agent pada kalender roster. Memilih nama di roster akan menempatkan agent ke tim karyawan itu.</div>
  </div>

  <!-- PICKER SECTION -->
  <div class="card" id="pickerCard">
    <h2>Pilih Bulan & Tahun</h2>
    <div class="picker-bar">
      <div class="picker-field">
        <label for="rosterBulan">Bulan</label>
        <select id="rosterBulan" required>
          <option value="">Pilih bulan</option>
          <option value="1">Januari</option>
          <option value="2">Februari</option>
          <option value="3">Maret</option>
          <option value="4">April</option>
          <option value="5">Mei</option>
          <option value="6">Juni</option>
          <option value="7">Juli</option>
          <option value="8">Agustus</option>
          <option value="9">September</option>
          <option value="10">Oktober</option>
          <option value="11">November</option>
          <option value="12">Desember</option>
        </select>
      </div>
      <div class="picker-field">
        <label for="rosterTahun">Tahun</label>
        <input type="number" id="rosterTahun" min="2020" max="2100" placeholder="2026" required>
      </div>
      <div style="margin-left:auto; display:flex; gap:8px; align-items:end;">
        <button class="btn-primary" id="openCalendarBtn">Buka Kalender</button>
        <button class="btn-ghost" id="loadExistingBtn">Muat Roster Ada</button>
      </div>
    </div>
    <div class="empty-state" id="pickerHint" style="margin:0 16px 16px; display:none;">Belum ada roster untuk bulan/tahun ini. Klik <b>Buka Kalender</b> untuk buat baru (otomatis disimpan saat pertama kali buka).</div>
  </div>

  <!-- CALENDAR SECTION (hidden initially) -->
  <div class="card" id="calendarCard" style="display:none;">
    <h2>
      <span id="calendarTitle">Kalender Shift</span>
      <span class="roster-info" id="calendarMeta"></span>
    </h2>
    <div class="shift-legend" id="shiftLegend"></div>
    <div class="calendar-wrap" id="calendarWrap">
      <div class="empty-state" id="calendarEmpty">Memuat kalender...</div>
      <table class="calendar-table" id="calendarTable" style="display:none;">
        <thead>
          <tr>
            <th class="agent-col">Agent / Tanggal</th>
          </tr>
        </thead>
        <tbody id="calendarBody"></tbody>
      </table>
    </div>
    <div class="toolbar">
        <div class="toolbar-left">
        <!-- Tambah Agent with dropdown -->
        <div id="addAgentDropdownContainer" style="position:relative; display:inline-block;">
          <button class="btn-ghost btn-sm" id="addAgentDropdownBtn" style="cursor:pointer;">+ Tambah Agent ▼</button>
          <div id="addAgentOptions">
            <button data-group="Supervisor">Supervisor</button>
            <button data-group="Engineer on Site (EOS)">Engineer on Site (EOS)</button>
            <button data-group="Helpdesk">Helpdesk</button>
          </div>
        </div>
        <button class="btn-ghost btn-sm" id="manageRostersBtn">Kelola Roster</button>
        <button class="btn-ghost btn-sm" id="autoFillWeekendsBtn">Isi Weekend (OFF)</button>
        <button class="btn-ghost btn-sm" id="clearAllBtn">Kosongkan Semua</button>
      </div>
      <div class="toolbar-right">
        <button class="btn-ghost btn-sm" id="exportExcelBtn">Ekspor Excel</button>
        <button class="btn-primary" id="saveAllShiftsBtn">Simpan Semua Shift</button>
        <button class="btn-ghost" id="backToPickerBtn">← Ganti Bulan/Tahun</button>
      </div>
    </div>
  </div>

  <!-- MANAGE ROSTER SECTION (hidden initially) -->
  <div class="card" id="manageCard" style="display:none;">
    <h2>
      <span>Created Roster</span>
      <span class="roster-info" id="manageCount"></span>
    </h2>
    <div id="manageListContent" style="padding:4px;">
      <div class="empty-state" id="manageEmptyList">Memuat...</div>
      <div id="manageList" class="saved-grid" style="display:none;"></div>
    </div>
  </div>
</div>

<script>
// Wait for DOM to be fully ready
document.addEventListener('DOMContentLoaded', () => {
  try {
    document.getElementById('btn-bot').addEventListener('click', (e) => { e.stopPropagation(); document.getElementById('bot-bubble').classList.toggle('show'); });
    document.addEventListener('click', (e) => { const b = document.getElementById('bot-bubble'); if (b.classList.contains('show') && !e.target.closest('.bot-helper')) b.classList.remove('show'); });
    document.getElementById('btn-logout').addEventListener('click', async () => { await fetch('/api/logout', { method: 'POST' }); window.location.href = '/login'; });
    fetch('/api/me').then(r => r.ok ? r.json() : null).then(d => { if (d && d.email) document.getElementById('whoami').textContent = d.email; }).catch(() => {});
  } catch (err) {
    console.error('Init error:', err);
  }

  const MONTHS = ['','Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const DAY_NAMES = ['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const SHIFT_CODES = {
  'B2': {label:'B2', color:'#111827', bg:'transparent'},
  'C2': {label:'C2', color:'#111827', bg:'transparent'},
  'D1': {label:'D1', color:'#111827', bg:'transparent'},
  'D2': {label:'D2', color:'#111827', bg:'transparent'},
  'E2': {label:'E2', color:'#111827', bg:'transparent'},
  'F1': {label:'F1', color:'#111827', bg:'transparent'},
  'H1': {label:'H1', color:'#111827', bg:'transparent'},
  'I2': {label:'I2', color:'#111827', bg:'transparent'},
  'J1': {label:'J1', color:'#111827', bg:'transparent'},
  'K1': {label:'K1', color:'#111827', bg:'transparent'},
  'L':  {label:'L',  color:'#111827', bg:'transparent'},
  'M':  {label:'M',  color:'#111827', bg:'transparent'},
  'OFF':{label:'OFF',color:'#198754', bg:'rgba(25,135,84,.18)'},
  'CT': {label:'CT', color:'#0d6efd', bg:'rgba(13,110,253,.18)'},
  'TR': {label:'TR', color:'#fd7e14', bg:'rgba(253,126,20,.18)'},
  '-':  {label:'-',  color:'#dc3545', bg:'rgba(220,53,69,.18)'},
  '':   {label:'—',  color:'var(--slate-soft)', bg:'transparent'}
};

// Initial section definitions — these define the ORDER and DEFAULT colors
// The agent-to-section mapping is stored in a data structure, not hardcoded
const SECTION_DEFS = [
  {name:'Supervisor', count:3, color:'#e8f5e9'},
  {name:'Engineer on Site (EOS)', count:5, color:'#fff3e0'},
  {name:'Helpdesk', count:99, color:'#e3f2fd'}
];

// Default agent names when creating a new roster (3 Sup, 5 EOS, 6 Helpdesk = 14 total)
const DEFAULT_AGENT_NAMES = [
  'Kelana Fransiscus Sianipar',  // 1 - Supervisor
  'Deki Ahmad Fauzi',            // 2 - Supervisor
  'Dien Darul Dienurillah',      // 3 - Supervisor
  'Gusti Frans Gunawan',         // 4 - EOS
  'Hasudungan Silaban',          // 5 - EOS
  'Ade Bahtiar Soleh',           // 6 - EOS
  'Rizki Muhammad',              // 7 - EOS
  'Aji Fikrian Akbar',           // 8 - EOS
  'Yohanes Harryanto',           // 9 - Helpdesk
  'Agus Rudiansyah',             // 10 - Helpdesk
  'Ahmad Ridwan',                // 11 - Helpdesk
  'Pendi Suhendi',               // 12 - Helpdesk
  'M. Ilham Saputra',            // 13 - Helpdesk
  'Ahmad Ridwan'                 // 14 - Helpdesk
];

// Preset agent names dropdown
const PRESET_AGENT_NAMES = [
  'Kelana Fransiscus Sianipar',
  'Aditya Putra Patria',
  'Dien Darul Dienurillah',
  'Gusti Frans Gunawan',
  'Hasudungan Silaban',
  'Ade Bahtiar Soleh',
  'Rizki Muhammad',
  'Aji Fikrian Akbar',
  'Yohanes Harryanto',
  'Agus Rudiansyah',
  'Deki Ahmad Fauzi',
  'Pendi Suhendi',
  'M. Ilham Saputra',
  'Ahmad Ridwan',
  'Muhammad Panji Dwi Nugroho'
];


// ============ DATA KARYAWAN (master nama + tim) ============
let employees = [];
let teamList = [];
function employeeTeam(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) return null;
  const e = employees.find(x => x.name.toLowerCase() === k);
  return e ? e.team : null;
}
function defaultSection(i, name) {
  return employeeTeam(name) || (i <= 3 ? 'Supervisor' : (i <= 8 ? 'Engineer on Site (EOS)' : 'Helpdesk'));
}
function presetNames() {
  return employees.length ? employees.map(e => e.name) : PRESET_AGENT_NAMES;
}
function syncSectionDefs() {
  if (!teamList.length) return;
  SECTION_DEFS.length = 0;
  teamList.forEach(t => SECTION_DEFS.push({ name: t.name, count: 0, color: t.color || '#f0f4f8' }));
}

// NS = count of codes E2, F1, H1, I2, J1, K1, L, M (per JIDWIL 2026)
function isNSCode(code) {
  return code === 'E2' || code === 'F1' || code === 'H1' || code === 'I2' || code === 'J1' || code === 'K1' || code === 'L' || code === 'M';
}
// LS = count of L + M only
function isLSCode(code) {
  return code === 'L' || code === 'M';
}
// OFF = count of "OFF"; CT = count of "CT"
// TOTAL HL = OFF + CT ; TOTAL HK = total_day_cols - TOTAL_HL

// Compute per-agent stats (mirrors the JIDWIL 2026 sheet formulas)
function computeAgentStatsForRow(shiftsForAgent, daysInMonth) {
  let NS = 0, LS = 0, OFF = 0, CT = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const code = shiftsForAgent[d] || '';
    if (isNSCode(code)) NS++;
    if (isLSCode(code)) LS++;
    if (code === 'OFF') OFF++;
    if (code === 'CT') CT++;
  }
  const TOTAL_HL = OFF + CT;
  const TOTAL_HK = daysInMonth - TOTAL_HL;
  return { NS, LS, OFF, CT, TOTAL_HL, TOTAL_HK };
}

// Section layout: which agent belongs to which section
// { agentIndex -> sectionName }
let agentSections = {};

let currentRoster = null;
let currentCalendarAgents = {};
let shiftMap = {};
let currentRosterId = null;

// Helper: format date as "1-Oct-26"
function formatDateShort(date) {
  const day = date.getDate();
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const mon = months[date.getMonth()];
  const yr = String(date.getFullYear()).slice(-2);
  return day + '-' + mon + '-' + yr;
}

// Helper: format day name as "Mon", "Tue", ...
function dayNameShort(date) {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  return days[date.getDay()];
}

// ============ API HELPERS ============
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({error: 'Request failed'}));
    throw new Error(err.error || 'Request failed: ' + res.status);
  }
  return res.json();
}

async function upsertRostering(bulan, tahun, jumlahKaryawan, hariLiburNasional, cutiBersama) {
  return apiFetch('/api/rostering', {
    method: 'POST',
    body: JSON.stringify({ bulan, tahun, jumlah_karyawan: jumlahKaryawan, hari_libur_nasional: hariLiburNasional, cuti_bersama: cutiBersama })
  });
}

async function getRostering(id) {
  return apiFetch('/api/rostering/' + id);
}

async function getShifts(rosteringId) {
  return apiFetch('/api/rostering/' + rosteringId + '/shifts');
}

async function saveShifts(rosteringId, shifts) {
  return apiFetch('/api/rostering/' + rosteringId + '/shifts', {
    method: 'POST',
    body: JSON.stringify({ shifts, agentNames: currentCalendarAgents })
  });
}

async function getShifts(rosteringId) {
  const data = await apiFetch('/api/rostering/' + rosteringId + '/shifts');
  if (Array.isArray(data)) return { shifts: data, agentNames: {} };
  return data; // { shifts: [...], agentNames: {...} }
}

// Load agent names into currentCalendarAgents
// eslint-disable-next-line no-unused-vars
function loadAgentNames(agentNames) {
  if (agentNames) {
    Object.keys(agentNames).forEach(k => {
      currentCalendarAgents[k] = agentNames[k];
    });
  }
}

async function checkExistingRoster(bulan, tahun) {
  const rosters = await apiFetch('/api/rostering');
  return rosters.find(r => r.bulan === bulan && r.tahun === tahun) || null;
}

async function openCalendar(bulan, tahun) {
  let existing = null;
  try {
    existing = await checkExistingRoster(bulan, tahun);
  } catch (err) {
    console.error('Failed to check existing roster:', err);
  }
  if (existing) {
    currentRosterId = existing.id;
    currentRoster = existing;
    await openCalendarFromRoster(existing);
    return;
  }
  // New roster: default 14 agents (3 Sup, 5 EOS, 6 Helpdesk)
  const jumlahDefault = 14;
  currentRoster = { bulan: bulan, tahun: tahun, jumlah_karyawan: jumlahDefault, hari_libur_nasional: 0, cuti_bersama: 0, id: null };
  currentRosterId = null;
  currentCalendarAgents = {};
  shiftMap = {};
  agentSections = {};
  // Assign default sections (3 Supervisor, 5 EOS, 6 Helpdesk)
  for (let i = 1; i <= jumlahDefault; i++) {
    currentCalendarAgents[i] = DEFAULT_AGENT_NAMES[i - 1] || ('Agent ' + i);
    agentSections[i] = defaultSection(i, currentCalendarAgents[i]);
  }
  // Persist new roster to DB so it gets an ID
  try {
    const result = await upsertRostering(bulan, tahun, jumlahDefault, 0, 0);
    currentRosterId = result.id;
    currentRoster.id = result.id;
  } catch (err) {
    console.error('Failed to create roster:', err);
  }
  showCalendarView();
  renderCalendar();
}

async function openCalendarFromRoster(roster) {
  currentRoster = roster;
  currentRosterId = roster.id;
  showCalendarView();
  try {
    const result = await getShifts(roster.id);
    const shifts = result.shifts;
    // Load saved agent names
    if (result.agentNames) {
      Object.keys(result.agentNames).forEach(k => {
        currentCalendarAgents[parseInt(k)] = result.agentNames[k];
      });
    }
    buildShiftMap(shifts);
    shifts.forEach(s => {
      if (!currentCalendarAgents[s.agent_index]) currentCalendarAgents[s.agent_index] = 'Agent ' + s.agent_index;
    });
    // 3 Supervisor (idx 1-3), 5 EOS (idx 4-8), 6 Helpdesk (idx 9-14)
    for (let i = 1; i <= roster.jumlah_karyawan; i++) {
      if (!currentCalendarAgents[i]) currentCalendarAgents[i] = DEFAULT_AGENT_NAMES[i - 1] || ('Agent ' + i);
      if (!agentSections[i]) agentSections[i] = defaultSection(i, currentCalendarAgents[i]);
    }
    renderCalendar();
  } catch (err) {
    alert('Gagal memuat shift: ' + err.message);
    renderCalendar();
  }
}

function setRosterTab(name) {
  document.getElementById('tabBuat').classList.toggle('active', name === 'buat');
  document.getElementById('tabCreated').classList.toggle('active', name === 'created');
  document.getElementById('tabEmployees').classList.toggle('active', name === 'employees');
  if (name !== 'employees') document.getElementById('employeeCard').style.display = 'none';
}

function showCalendarView() {
  setRosterTab('buat');
  document.getElementById('manageCard').style.display = 'none';
  document.getElementById('pickerCard').style.display = 'none';
  document.getElementById('calendarCard').style.display = 'block';
  document.getElementById('calendarTitle').textContent = MONTHS[currentRoster.bulan] + ' ' + currentRoster.tahun;
  updateCalendarMeta();
}

function updateCalendarMeta() {
  const counts = {};
  Object.values(agentSections).forEach(s => counts[s] = (counts[s] || 0) + 1);
  const metaText = 'Total: ' + currentRoster.jumlah_karyawan + ' agent • ' +
    Object.entries(counts).map(([k,v]) => v + ' ' + k).join(', ');
  document.getElementById('calendarMeta').textContent = metaText;
}

// Build per-agent stats row: NS, LS, OFF, CT, TOTAL HL, TOTAL HK
// Per-agent stats using JIDWIL 2026 sheet formulas
function computeAgentStats(agentIdx) {
  const hariDalamBulan = new Date(currentRoster.tahun, currentRoster.bulan, 0).getDate();
  const shiftsForAgent = shiftMap[agentIdx] || {};
  return computeAgentStatsForRow(shiftsForAgent, hariDalamBulan);
}

// Render per-agent stat strip below the calendar table
function escH(v) { return String(v == null ? '' : v).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;').split('"').join('&quot;').split("'").join('&#39;'); }
function renderCalendarStats() {
  const statsContainer = document.getElementById('calendarStats') || (() => {
    const el = document.createElement('div');
    el.id = 'calendarStats';
    el.style.cssText = 'margin-top:12px; border-top:1px solid var(--line);';
    const wrap = document.getElementById('calendarWrap');
    if (wrap) wrap.appendChild(el);
    return el;
  })();
  if (!currentRoster) { statsContainer.innerHTML = ''; return; }

  const ordered = Object.keys(currentCalendarAgents).map(Number).sort((a,b)=>a-b);
  let html = '<table class="stats-table"><thead><tr><th>Agent</th><th>NS</th><th>LS</th><th>OFF</th><th>CT</th><th>Total HL</th><th>Total HK</th></tr></thead><tbody>';
  ordered.forEach(idx => {
    const stats = computeAgentStats(idx);
    const name = currentCalendarAgents[idx] || ('Agent ' + idx);
    html += '<tr><td>' + escH(name) + '</td><td>' + stats.NS + '</td><td>' + stats.LS + '</td><td>' + stats.OFF + '</td><td>' + stats.CT + '</td><td>' + stats.TOTAL_HL + '</td><td>' + stats.TOTAL_HK + '</td></tr>';
  });
  let sNS=0,sLS=0,sOFF=0,sCT=0;
  ordered.forEach(idx => { const st=computeAgentStats(idx); sNS+=st.NS; sLS+=st.LS; sOFF+=st.OFF; sCT+=st.CT; });
  const hariDalamBulan = new Date(currentRoster.tahun, currentRoster.bulan, 0).getDate();
  const grandHL = sOFF + sCT;
  const grandHK = hariDalamBulan * ordered.length - grandHL;
  html += '<tr class="team"><td>Team</td><td>' + sNS + '</td><td>' + sLS + '</td><td>' + sOFF + '</td><td>' + sCT + '</td><td>' + grandHL + '</td><td>' + grandHK + '</td></tr></tbody></table>';
  statsContainer.innerHTML = html;
}

function backToPicker() {
  setRosterTab('buat');
  document.getElementById('manageCard').style.display = 'none';
  document.getElementById('calendarCard').style.display = 'none';
  document.getElementById('pickerCard').style.display = 'block';
  document.getElementById('calendarEmpty').style.display = 'block';
  document.getElementById('calendarTable').style.display = 'none';
  currentRoster = null;
  currentRosterId = null;
  currentCalendarAgents = {};
  shiftMap = {};
  agentSections = {};
}

// ============ CALENDAR RENDERING ============
function renderShiftLegend() {
  const container = document.getElementById('shiftLegend');
  container.innerHTML = '';
  Object.entries(SHIFT_CODES).forEach(([code, info]) => {
    if (code === '') return;
    const el = document.createElement('span');
    el.className = 'shift-legend-item';
    el.innerHTML = '<span class="shift-legend-color" style="background:' + info.bg + '"></span>' + info.label;
    container.appendChild(el);
  });
}

function buildShiftMap(shifts) {
  shiftMap = {};
  shifts.forEach(s => {
    if (!shiftMap[s.agent_index]) shiftMap[s.agent_index] = {};
    shiftMap[s.agent_index][s.tanggal] = s.shift_code;
  });
}

function renderCalendar() {
  if (!currentRoster) return;
  const hariDalamBulan = new Date(currentRoster.tahun, currentRoster.bulan, 0).getDate();
  const firstDayOfWeek = new Date(currentRoster.tahun, currentRoster.bulan - 1, 1).getDay();

  renderShiftLegend();

  // Clear entire table (including thead AND tbody) for clean re-render
  const table = document.getElementById('calendarTable');
  const thead = document.createElement('thead');
  const tbody = document.createElement('tbody');
  tbody.id = 'calendarBody';
  table.innerHTML = '';
  table.appendChild(thead);
  table.appendChild(tbody);

  // Explicit colgroup for reliable column alignment with table-layout:fixed
  const colgroup = document.createElement('colgroup');
  const agentCol = document.createElement('col');
  agentCol.style.width = '210px';
  agentCol.style.minWidth = '210px';
  colgroup.appendChild(agentCol);
  for (let d = 1; d <= hariDalamBulan; d++) {
    const col = document.createElement('col');
    col.style.width = '46px';
    col.style.minWidth = '46px';
    colgroup.appendChild(col);
  }
  table.appendChild(colgroup);

  const headRow = document.createElement('tr');
  const agentHeader = document.createElement('th');
  agentHeader.className = 'agent-col';
  agentHeader.textContent = 'Agent';
  headRow.appendChild(agentHeader);
  const nowD = new Date();
  const isTodayDay = function (d) {
    return currentRoster.tahun === nowD.getFullYear() && currentRoster.bulan - 1 === nowD.getMonth() && d === nowD.getDate();
  };
  for (let d = 1; d <= hariDalamBulan; d++) {
    const date = new Date(currentRoster.tahun, currentRoster.bulan - 1, d);
    const isWeekend = (date.getDay() === 0 || date.getDay() === 6);
    const th = document.createElement('th');
    th.className = 'day-col' + (isWeekend ? ' weekend' : '') + (isTodayDay(d) ? ' today' : '');
    th.title = d + ' ' + MONTHS[currentRoster.bulan] + ' ' + currentRoster.tahun;
    th.innerHTML = '<span class="dn">' + DAY_NAMES[date.getDay()] + '</span><span class="dd">' + d + '</span>';
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);

  // Build tbody with dynamic sections
  tbody.innerHTML = '';

  // Build ordered list of (agentIndex, sectionName) pairs and group them
  const agentOrder = [];
  for (let i = 1; i <= currentRoster.jumlah_karyawan; i++) {
    const sec = agentSections[i] || 'Helpdesk';
    agentOrder.push({idx: i, section: sec});
  }

  // Sort by SECTION_DEFS order so agents of the same section are grouped together
  // even if they were added out of order (e.g., EOS added after Helpdesk)
  const sectionSortOrder = {};
  SECTION_DEFS.forEach((s, i) => { sectionSortOrder[s.name] = i; });
  agentOrder.sort((a, b) => {
    const oa = sectionSortOrder[a.section] !== undefined ? sectionSortOrder[a.section] : 99;
    const ob = sectionSortOrder[b.section] !== undefined ? sectionSortOrder[b.section] : 99;
    return oa - ob;
  });

  // Group by section (now agents of same section are contiguous)
  const sectionGroups = [];
  let currentGroup = null;
  agentOrder.forEach(a => {
    if (currentGroup && currentGroup.section === a.section) {
      currentGroup.agents.push(a.idx);
    } else {
      currentGroup = {section: a.section, agents: [a.idx]};
      sectionGroups.push(currentGroup);
    }
  });

  sectionGroups.forEach((group) => {
    const secDef = SECTION_DEFS.find(s => s.name === group.section) || {name: group.section, count: group.agents.length, color:'#f0f4f8'};

    // Baris section: label di kolom agent (sticky, selalu terlihat saat scroll), warna lewat --sec
    const sectionRow = document.createElement('tr');
    sectionRow.className = 'section-row';
    sectionRow.style.setProperty('--sec', secDef.color);
    const agentColCell = document.createElement('td');
    agentColCell.className = 'agent-col';
    agentColCell.textContent = group.section + ' (' + group.agents.length + ')';
    sectionRow.appendChild(agentColCell);
    const sectionCell = document.createElement('td');
    sectionCell.colSpan = hariDalamBulan;
    sectionRow.appendChild(sectionCell);
    tbody.appendChild(sectionRow);

    // Agent rows for this section
    group.agents.forEach(agentIndex => {
      const tr = document.createElement('tr');

      // Agent name cell (sticky)
      const agentNameCell = document.createElement('td');
      agentNameCell.className = 'agent-col';

      const agentNameWrapper = document.createElement('div');
      agentNameWrapper.className = 'agent-row-name';

      // Dropdown nama agent — pilih dari 15 preset nama, atau ketik custom
      const agentNameSelect = document.createElement('select');
      agentNameSelect.className = 'agent-name-select';
      agentNameSelect.dataset.agent = agentIndex;
      // Add a "Custom" option slot + the preset names
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = ' — Pilih nama — ';
      agentNameSelect.appendChild(placeholder);
      if (employees.length) {
        // dikelompokkan per tim; tim agent ini ditaruh paling atas
        const mySec = agentSections[agentIndex];
        const order = SECTION_DEFS.map(x => x.name).sort((x, y) => (x === mySec ? -1 : 0) - (y === mySec ? -1 : 0));
        order.forEach(team => {
          const list = employees.filter(e => e.team === team);
          if (!list.length) return;
          const og = document.createElement('optgroup');
          og.label = team;
          list.forEach(e => {
            const opt = document.createElement('option');
            opt.value = e.name;
            opt.textContent = e.name;
            og.appendChild(opt);
          });
          agentNameSelect.appendChild(og);
        });
      } else {
        PRESET_AGENT_NAMES.forEach(name => {
          const opt = document.createElement('option');
          opt.value = name;
          opt.textContent = name;
          agentNameSelect.appendChild(opt);
        });
      }
      // Set current value if it matches a preset; otherwise show placeholder but allow edit via "other"
      const currentName = currentCalendarAgents[agentIndex] || '';
      if (presetNames().includes(currentName)) {
        agentNameSelect.value = currentName;
      } else if (currentName) {
        // Non-preset name: add as a temporary option so it shows
        const custom = document.createElement('option');
        custom.value = currentName;
        custom.textContent = currentName + ' (custom) —';
        agentNameSelect.insertBefore(custom, agentNameSelect.children[1]);
        agentNameSelect.value = currentName;
      }
      agentNameSelect.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val) {
          currentCalendarAgents[e.target.dataset.agent] = val;
          // pindah ke tim karyawan tsb kalau beda
          const team = employeeTeam(val);
          if (team && agentSections[e.target.dataset.agent] !== team) {
            agentSections[e.target.dataset.agent] = team;
            renderCalendar();
          }
        }
      });
      // Allow manual typing fallback — if user wants a custom name not in list,
      // they can type after double-clicking; for now dropdown is the primary UX.
      agentNameWrapper.appendChild(agentNameSelect);

      const deleteBtn = document.createElement('button');
      deleteBtn.textContent = '✕';
      deleteBtn.title = 'Hapus agent ini';
      deleteBtn.className = 'agent-delete-btn';
      deleteBtn.onclick = (e) => {
        e.stopPropagation();
        if (confirm('Hapus agent ' + agentIndex + '?')) {
          deleteAgent(agentIndex);
        }
      };
      agentNameWrapper.appendChild(agentNameSelect);
      agentNameWrapper.appendChild(deleteBtn);
      agentNameCell.appendChild(agentNameWrapper);
      tr.appendChild(agentNameCell);

      // Shift cells for each day
      for (let d = 1; d <= hariDalamBulan; d++) {
        const shiftCode = (shiftMap[agentIndex] && shiftMap[agentIndex][d]) || '';
        const shiftInfo = SHIFT_CODES[shiftCode] || SHIFT_CODES[''];
        const td = document.createElement('td');
        const dow = (firstDayOfWeek + d - 1) % 7;
        if (dow === 0 || dow === 6) td.classList.add('weekend');
        if (isTodayDay(d)) td.classList.add('today');

        const select = document.createElement('select');
        select.className = 'shift-select shift-' + shiftCode;
        select.dataset.agent = agentIndex;
        select.dataset.tanggal = d;
        select.style.background = shiftInfo.bg;
        select.style.color = shiftInfo.color;

        for (const code in SHIFT_CODES) {
          if (SHIFT_CODES.hasOwnProperty(code)) {
            const inf = SHIFT_CODES[code];
            const option = document.createElement('option');
            option.value = code;
            if (code === shiftCode) option.selected = true;
            option.style.background = inf.bg;
            option.style.color = inf.color;
            if (code === '') option.textContent = '—';
            else option.textContent = code;
            select.appendChild(option);
          }
        }
        td.appendChild(select);
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
    });
  });

  // Attach change listeners
  tbody.querySelectorAll('.shift-select').forEach(sel => {
    sel.addEventListener('change', (e) => {
      const agent = parseInt(e.target.dataset.agent, 10);
      const tanggal = parseInt(e.target.dataset.tanggal, 10);
      const val = e.target.value;
      e.target.className = 'shift-select shift-' + val;
      const info = SHIFT_CODES[val] || SHIFT_CODES[''];
      e.target.style.background = info.bg;
      e.target.style.color = info.color;
      if (!shiftMap[agent]) shiftMap[agent] = {};
      if (val) shiftMap[agent][tanggal] = val;
      else delete shiftMap[agent][tanggal];
    });
  });

  document.getElementById('calendarEmpty').style.display = 'none';
  document.getElementById('calendarTable').style.display = 'table';
  updateCalendarMeta();
  renderCalendarStats();
}

function deleteAgent(agentIndex) {
  const deletedSection = agentSections[agentIndex];
  delete currentCalendarAgents[agentIndex];
  delete shiftMap[agentIndex];
  delete agentSections[agentIndex];
  // Re-index agents > agentIndex (shift down)
  const newAgents = {};
  const newShiftMap = {};
  const newAgentSections = {};
  let newIdx = 1;
  for (let i = 1; i <= currentRoster.jumlah_karyawan; i++) {
    if (i === agentIndex) continue;
    if (currentCalendarAgents[i]) newAgents[newIdx] = currentCalendarAgents[i];
    if (shiftMap[i]) newShiftMap[newIdx] = shiftMap[i];
    if (agentSections[i]) newAgentSections[newIdx] = agentSections[i];
    newIdx++;
  }
  currentCalendarAgents = newAgents;
  shiftMap = newShiftMap;
  agentSections = newAgentSections;
  currentRoster.jumlah_karyawan = newIdx - 1;
  renderCalendar();
}

// Tambah agent with dropdown — pick section
// Moved inside DOMContentLoaded
function addAgentToSection(sectionName) {
  currentRoster.jumlah_karyawan++;
  const newIdx = currentRoster.jumlah_karyawan;
  currentCalendarAgents[newIdx] = 'Agent ' + newIdx;
  agentSections[newIdx] = sectionName;

  // Collect all agents with their section + shifts, then re-sort by section order
  const allAgents = [];
  for (let i = 1; i <= newIdx; i++) {
    allAgents.push({
      name: currentCalendarAgents[i] || ('Agent ' + i),
      section: agentSections[i] || 'Helpdesk',
      shifts: shiftMap[i] || {}
    });
  }

  // Sort by SECTION_DEFS order — Helpdesk (catch-all) goes last
  const sectionOrder = {};
  SECTION_DEFS.forEach((s, i) => { sectionOrder[s.name] = i; });
  allAgents.sort((a, b) => {
    const oa = sectionOrder[a.section] !== undefined ? sectionOrder[a.section] : 99;
    const ob = sectionOrder[b.section] !== undefined ? sectionOrder[b.section] : 99;
    return oa - ob;
  });

  // Re-assign indices
  currentCalendarAgents = {};
  shiftMap = {};
  agentSections = {};
  for (let i = 0; i < allAgents.length; i++) {
    const idx = i + 1;
    currentCalendarAgents[idx] = allAgents[i].name;
    agentSections[idx] = allAgents[i].section;
    shiftMap[idx] = allAgents[i].shifts;
  }

  renderCalendar();
  setTimeout(() => {
    const rows = document.querySelectorAll('#calendarBody tr:not(.section-row)');
    if (rows[rows.length - 1]) rows[rows.length - 1].scrollIntoView({behavior:'smooth', block:'center'});
  }, 0);
}

// Default "+ Tambah Agent" (without dropdown) behavior when clicking the button directly
// Falls back to Helpdesk section
function addAgentDefault() {
  addAgentToSection('Helpdesk');
}

// Export to Excel — with sub-section headers (SPV, EOS, Helpdesk)
async function exportToExcel() {
  if (!currentRoster || !currentRosterId) {
    alert('Simpan roster dulu sebelum export');
    return;
  }
  try {
    const roster = await getRostering(currentRosterId);
    const shiftData = await getShifts(currentRosterId);
    const shifts = shiftData.shifts;

    const hariDalamBulan = new Date(roster.tahun, roster.bulan, 0).getDate();
    const firstDay = new Date(roster.tahun, roster.bulan - 1, 1).getDay();

    // Load agent names from DB into currentCalendarAgents for export
    if (shiftData.agentNames) {
      Object.keys(shiftData.agentNames).forEach(k => {
        currentCalendarAgents[parseInt(k)] = shiftData.agentNames[k];
      });
    }

    // Build shift lookup
    const dbShiftMap = {};
    shifts.forEach(s => {
      if (!dbShiftMap[s.agent_index]) dbShiftMap[s.agent_index] = {};
      dbShiftMap[s.agent_index][s.tanggal] = s.shift_code;
    });

    // Build agent list in section order (same as renderCalendar)
    const agentOrder = [];
    for (let i = 1; i <= roster.jumlah_karyawan; i++) {
      agentOrder.push({idx: i, section: agentSections[i] || 'Helpdesk'});
    }
    // Group by section preserving SECTION_DEFS order
    const sectionOrder = {};
    SECTION_DEFS.forEach((s, i) => { sectionOrder[s.name] = i; });
    agentOrder.sort((a, b) => {
      const oa = sectionOrder[a.section] !== undefined ? sectionOrder[a.section] : 99;
      const ob = sectionOrder[b.section] !== undefined ? sectionOrder[b.section] : 99;
      return oa - ob;
    });
    const sectionGroups = [];
    let currentGroup = null;
    agentOrder.forEach(a => {
      if (currentGroup && currentGroup.section === a.section) {
        currentGroup.agents.push(a.idx);
      } else {
        currentGroup = {section: a.section, agents: [a.idx]};
        sectionGroups.push(currentGroup);
      }
    });

    // Build worksheet data — match JIDWIL 2026 sheet pattern
    const wsData = [];

    // Header row: Tanggal, then dates formatted "1-Oct-26", then stats columns
    const statsCols = ['NS', 'LS', 'OFF', 'CT', 'TOTAL HL', 'TOTAL HK'];
    const headerRow = ['Tanggal'];
    for (let d = 1; d <= hariDalamBulan; d++) {
      const date = new Date(roster.tahun, roster.bulan - 1, d);
      headerRow.push(formatDateShort(date));
    }
    // Add stats column headers
    headerRow.push(...statsCols);
    wsData.push(headerRow);

    // Day name row: Hari, then Mon/Tue/etc, then empty for stats cols
    const dayNameRow = ['Hari'];
    for (let d = 1; d <= hariDalamBulan; d++) {
      const date = new Date(roster.tahun, roster.bulan - 1, d);
      dayNameRow.push(DAY_NAMES[date.getDay()]);
    }
    // Add empty cells for stats columns
    dayNameRow.push(...Array(statsCols.length).fill(''));
    wsData.push(dayNameRow);

    // Section rows with agents — dedup section header (1x, not per line)
    const statOffset = hariDalamBulan + 1; // column after last date

    sectionGroups.forEach((group) => {
      const secDef = SECTION_DEFS.find(s => s.name === group.section) || {name: group.section};

      // Section header row (merged — fill all cells)
      const sectionRow = Array(hariDalamBulan + 1 + statsCols.length).fill('');
      sectionRow[0] = group.section;
      wsData.push(sectionRow);

      // Agent rows for this section
      group.agents.forEach(agentIdx => {
        const agentName = currentCalendarAgents[agentIdx] || ('Agent ' + agentIdx);
        const row = new Array(hariDalamBulan + 1 + statsCols.length).fill('');
        row[0] = agentName;

        // Fill shift codes per day
        const shiftsForAgent = dbShiftMap[agentIdx] || {};
        for (let d = 1; d <= hariDalamBulan; d++) {
          const code = shiftsForAgent[d] || '';
          row[d] = code;
        }

        // Compute stats per JIDWIL 2026 sheet formulas:
        // NS = COUNTIF(H*,I*,J*,K*,L,M)  // codes starting with H/I/J/K + L + M
        // LS = COUNTIF(L,M)  // L and M only
        // OFF = COUNTIF(OFF)
        // CT = COUNTIF(CT)
        // TOTAL HL = OFF + CT
        // TOTAL HK = hariDalamBulan - TOTAL HL
        const stats = computeAgentStatsForRow(shiftsForAgent, hariDalamBulan);
        row[statOffset + 0] = stats.NS;        // NS
        row[statOffset + 1] = stats.LS;        // LS
        row[statOffset + 2] = stats.OFF;       // OFF
        row[statOffset + 3] = stats.CT;        // CT
        row[statOffset + 4] = stats.TOTAL_HL;  // TOTAL HL
        row[statOffset + 5] = stats.TOTAL_HK;  // TOTAL HK

        wsData.push(row);
      });
    });

    // Create workbook with styling
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    // Styling colors (RGB hex for excel)
    const colorMap = {
      'OFF': 'ffcdd2',   // hijau light-ish? sheet: OFF green -> use light green
      'CT': 'bbd8f0',    // biru
      'TR': 'ffe0b2',    // oranye
      '-': 'f8d7da',    // merah
      '': 'ffffff'
    };
    // Use proper per requirement: OFF=green, CT=blue, TR=orange, -=red
    const excelColor = {
      'OFF': 'd4edda',  // light green
      'CT': 'cce5ff',   // light blue
      'TR': 'ffe5cc',   // light orange
      '-': 'f8d7da',    // light red
      '': 'ffffff'
    };
    // XLSX expects 8-char ARGB (FF = opaque)
    const toArgb = (hex) => {
      hex = hex.replace('#', '');
      return hex.length === 6 ? 'FF' + hex.toUpperCase() : hex.toUpperCase();
    };

    const range = XLSX.utils.decode_range(ws['!ref'] || '');
    let rowIdx = 0;
    sectionGroups.forEach((group) => {
      // Find section header row (first row where col0 === group.section)
      let sectionHeaderRow = -1;
      for (let r = rowIdx; r <= range.e.r; r++) {
        const cell = ws[XLSX.utils.encode_cell({r, c: 0})];
        if (cell && cell.v === group.section) { sectionHeaderRow = r; break; }
      }
      if (sectionHeaderRow < 0) sectionHeaderRow = rowIdx;
      rowIdx = sectionHeaderRow + 1;

      // Style section header row — hijau muda background, bold font
      const secDef = SECTION_DEFS.find(s => s.name === group.section) || {name: group.section, color: '#E8F5E9'};
      const sectionHeaderColor = secDef.color || '#E8F5E9'; // light green from SECTION_DEFS
      for (let c = 0; c <= range.e.c; c++) {
        const cellAddress = XLSX.utils.encode_cell({r: sectionHeaderRow, c: c});
        if (ws[cellAddress]) {
          ws[cellAddress].s = {
            fill: {fgColor: {rgb: toArgb(sectionHeaderColor)}},
            font: {bold: true},
            alignment: {horizontal: 'center'}
          };
        }
      }

      // Style header row (row 0) and day-name row (row 1) — hijau muda background
      const headerColor = '#E8F5E9'; // light green
      for (let r = 0; r <= 1; r++) {
        for (let c = 0; c <= range.e.c; c++) {
          const cellAddress = XLSX.utils.encode_cell({r, c});
          if (ws[cellAddress]) {
            ws[cellAddress].s = Object.assign(ws[cellAddress].s || {}, {
              fill: {fgColor: {rgb: toArgb(headerColor)}},
              font: {bold: r === 0 ? true : false}
            });
          }
        }
      }

      // Style shift cells (agent rows after this section header)
      const agentRowCount = group.agents.length;
      for (let r = sectionHeaderRow + 1; r <= sectionHeaderRow + agentRowCount; r++) {
        const agentRow = ws[XLSX.utils.encode_cell({r, c: 0})];
        // name cell bold
        if (agentRow) agentRow.s = Object.assign(agentRow.s || {}, {font: {bold: false}});
        for (let c = 1; c <= hariDalamBulan; c++) {
          const cellAddress = XLSX.utils.encode_cell({r, c});
          const cell = ws[cellAddress];
          if (cell && cell.v) {
            const col = toArgb(excelColor[cell.v] || 'ffffff');
            cell.s = Object.assign(cell.s || {}, {fill: {fgColor: {rgb: col}}, font: {bold: true}});
          }
        }
      }

      rowIdx = sectionHeaderRow + 1 + agentRowCount;
    });

    XLSX.utils.book_append_sheet(wb, ws, MONTHS[roster.bulan] + ' ' + roster.tahun);
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = MONTHS[roster.bulan] + '_' + roster.tahun + '_Rostering.xlsx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    alert('Gagal export: ' + err.message);
  }
}

// ============ MANAGE ROSTER SECTION ============
async function loadManageList() {
  const container = document.getElementById('manageList');
  const empty = document.getElementById('manageEmptyList');
  try {
    const rosters = await apiFetch('/api/rostering');
    if (!rosters.length) {
      document.getElementById('manageCount').textContent = '';
      empty.textContent = 'Belum ada roster tersimpan.';
      empty.style.display = 'block';
      container.style.display = 'none';
      return;
    }
    empty.style.display = 'none';
    container.style.display = 'block';
    document.getElementById('manageCount').textContent = rosters.length + ' roster tersimpan';
    container.innerHTML = rosters.map(r => {
      const tgl = new Date(String(r.created_at).replace(' ', 'T') + 'Z');
      const tglStr = isNaN(tgl) ? '-' : tgl.toLocaleDateString('id-ID', {day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'});
      const shiftTxt = (r.shift_count != null) ? (r.shift_count + ' shift terisi') : '';
      return '<div class="saved-roster">' +
        '<div class="saved-roster-info">' +
          '<span class="saved-roster-title">' + escH(MONTHS[r.bulan]) + ' ' + escH(r.tahun) + '</span>' +
          '<span class="saved-roster-meta">' + escH(r.jumlah_karyawan) + ' karyawan' + (shiftTxt ? ' &bull; ' + shiftTxt : '') + '<br>Dibuat: ' + tglStr + '</span>' +
        '</div>' +
        '<div class="saved-roster-actions">' +
          '<button class="btn-primary edit-roster" data-id="' + escH(r.id) + '">Buka</button>' +
          '<button class="btn-ghost btn-sm delete-roster" data-id="' + escH(r.id) + '" style="color:var(--red);">Hapus</button>' +
        '</div>' +
      '</div>';
    }).join('');

    container.querySelectorAll('.edit-roster').forEach(btn => {
      btn.addEventListener('click', () => editManageRoster(btn.dataset.id));
    });
    container.querySelectorAll('.delete-roster').forEach(btn => {
      btn.addEventListener('click', () => deleteManageRoster(btn.dataset.id));
    });
  } catch (err) {
    empty.textContent = 'Gagal memuat: ' + err.message;
  }
}

let manageMode = false;

async function saveCurrentShifts() {
  if (!currentRoster) return;
  const shifts = [];
  document.querySelectorAll('#calendarBody .shift-select').forEach(sel => {
    const agent = parseInt(sel.dataset.agent, 10);
    const tanggal = parseInt(sel.dataset.tanggal, 10);
    const code = sel.value;
    if (code) shifts.push({ agent_index: agent, tanggal, shift_code: code });
  });
  try {
    if (!currentRosterId) {
      const result = await upsertRostering(currentRoster.bulan, currentRoster.tahun, currentRoster.jumlah_karyawan, currentRoster.hari_libur_nasional, currentRoster.cuti_bersama);
      currentRosterId = result.id;
      currentRoster.id = result.id;
    }
    await saveShifts(currentRosterId, shifts);
  } catch (err) {
    console.error('Save failed:', err);
  }
}

async function editManageRoster(id) {
  // Load roster ke calendar view
  const roster = await getRostering(id);
  currentRoster = roster;
  currentRosterId = roster.id;
  currentCalendarAgents = {};
  shiftMap = {};
  agentSections = {};
  showCalendarView();
  // Show calendar card
  document.getElementById('manageCard').style.display = 'none';
  document.getElementById('calendarCard').style.display = 'block';
  manageMode = false;
  // Assign sections + load shifts
  for (let i = 1; i <= roster.jumlah_karyawan; i++) {
    currentCalendarAgents[i] = DEFAULT_AGENT_NAMES[i - 1] || ('Agent ' + i);
  }
  try {
    const result = await getShifts(roster.id);
    const shifts = result.shifts;
    // Load saved agent names
    if (result.agentNames) {
      Object.keys(result.agentNames).forEach(k => {
        currentCalendarAgents[parseInt(k)] = result.agentNames[k];
      });
    }
    buildShiftMap(shifts);
    shifts.forEach(s => {
      if (!currentCalendarAgents[s.agent_index]) currentCalendarAgents[s.agent_index] = 'Agent ' + s.agent_index;
    });
    for (let i = 1; i <= roster.jumlah_karyawan; i++) agentSections[i] = defaultSection(i, currentCalendarAgents[i]);
    renderCalendar();
  } catch (err) {
    for (let i = 1; i <= roster.jumlah_karyawan; i++) agentSections[i] = defaultSection(i, currentCalendarAgents[i]);
    renderCalendar();
  }
}

async function deleteManageRoster(id) {
  const roster = await getRostering(id);
  if (!confirm('Hapus roster ' + MONTHS[roster.bulan] + ' ' + roster.tahun + '? Semua shift juga akan terhapus.')) return;
  try {
    await apiFetch('/api/rostering/' + id, { method: 'DELETE' });
    if (String(currentRosterId) === String(id)) { currentRoster = null; currentRosterId = null; currentCalendarAgents = {}; shiftMap = {}; agentSections = {}; }
    alert('Roster dihapus');
    await loadManageList();
  } catch (err) {
    alert('Gagal hapus: ' + err.message);
  }
}

// Initial: set default tahun to current year
  document.getElementById('rosterTahun').value = new Date().getFullYear();

  // ============ PICKER HANDLERS (inside DOMContentLoaded) ============
  document.getElementById('openCalendarBtn').addEventListener('click', async () => {
    const bulan = parseInt(document.getElementById('rosterBulan').value, 10);
    const tahun = parseInt(document.getElementById('rosterTahun').value, 10);
    if (!bulan || !tahun) { alert('Pilih bulan dan tahun terlebih dahulu'); return; }
    await openCalendar(bulan, tahun);
  });

  document.getElementById('loadExistingBtn').addEventListener('click', async () => {
    const bulan = parseInt(document.getElementById('rosterBulan').value, 10);
    const tahun = parseInt(document.getElementById('rosterTahun').value, 10);
    if (!bulan || !tahun) { alert('Pilih bulan dan tahun terlebih dahulu'); return; }
    const existing = await checkExistingRoster(bulan, tahun);
    if (existing) {
      currentRosterId = existing.id;
      currentRoster = existing;
      await openCalendarFromRoster(existing);
    } else {
      alert('Tidak ada roster untuk ' + MONTHS[bulan] + ' ' + tahun);
    }
  });

  document.getElementById('backToPickerBtn').addEventListener('click', backToPicker);

  // Tambah agent dropdown
  const addAgentOptions = document.getElementById('addAgentOptions');
  const addAgentDropdownBtn = document.getElementById('addAgentDropdownBtn');
  addAgentDropdownBtn.addEventListener('click', () => {
    if (addAgentOptions.style.display === 'block') addAgentOptions.style.display = 'none';
    else addAgentOptions.style.display = 'block';
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#addAgentDropdownContainer')) addAgentOptions.style.display = 'none';
  });
  function buildAddAgentOptions() {
    addAgentOptions.innerHTML = '';
    SECTION_DEFS.forEach(sec => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-group', sec.name);
      b.textContent = sec.name;
      addAgentOptions.appendChild(b);
    });
  }
  addAgentOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    addAgentToSection(btn.getAttribute('data-group'));
    addAgentOptions.style.display = 'none';
  });
  buildAddAgentOptions();

  // ============ DATA KARYAWAN: muat + CRUD ============
  async function empApi(path, method, body) {
    const res = await fetch(path, { method: method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let data = {};
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error(data.error || ('Status ' + res.status));
    return data;
  }
  async function loadEmployees() {
    try {
      const d = await empApi('/api/roster-employees', 'GET');
      employees = d.employees || [];
      teamList = d.teams || [];
      syncSectionDefs();
    } catch (err) {
      console.error('Gagal memuat data karyawan, pakai daftar bawaan:', err);
    }
    buildAddAgentOptions();
    renderEmployeePanel();
    if (currentRoster && document.getElementById('calendarCard').style.display !== 'none') renderCalendar();
  }
  function fillTeamSelect(sel, withAll, keep) {
    const prev = keep !== undefined ? keep : sel.value;
    sel.innerHTML = '';
    if (withAll) { const o = document.createElement('option'); o.value = ''; o.textContent = 'Semua tim'; sel.appendChild(o); }
    SECTION_DEFS.forEach(t => { const o = document.createElement('option'); o.value = t.name; o.textContent = t.name; sel.appendChild(o); });
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  }
  function renderEmployeePanel() {
    const teamsEl = document.getElementById('empTeams');
    teamsEl.innerHTML = '';
    const defaults = ['Supervisor', 'Engineer on Site (EOS)', 'Helpdesk'];
    SECTION_DEFS.forEach(t => {
      const n = employees.filter(e => e.team === t.name).length;
      const chip = document.createElement('span');
      chip.className = 'emp-chip';
      chip.style.background = t.color;
      chip.appendChild(document.createTextNode(t.name + ' '));
      const b = document.createElement('b');
      b.textContent = n;
      chip.appendChild(b);
      if (!defaults.includes(t.name) && n === 0) {
        const x = document.createElement('button');
        x.type = 'button';
        x.title = 'Hapus tim kosong ini';
        x.textContent = '✕';
        x.addEventListener('click', async () => {
          if (!confirm('Hapus tim ' + t.name + '?')) return;
          try { await empApi('/api/roster-teams?name=' + encodeURIComponent(t.name), 'DELETE'); await loadEmployees(); } catch (err) { alert(err.message); }
        });
        chip.appendChild(x);
      }
      teamsEl.appendChild(chip);
    });
    fillTeamSelect(document.getElementById('empNewTeamSel'), false);
    fillTeamSelect(document.getElementById('empFilterTeam'), true);
    document.getElementById('empCount').textContent = employees.length + ' karyawan • ' + SECTION_DEFS.length + ' tim';

    const q = document.getElementById('empSearch').value.trim().toLowerCase();
    const ft = document.getElementById('empFilterTeam').value;
    const order = {};
    SECTION_DEFS.forEach((t, i) => { order[t.name] = i; });
    const list = employees.filter(e => (!ft || e.team === ft) && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => (order[a.team] - order[b.team]) || a.name.localeCompare(b.name));
    const body = document.getElementById('empBody');
    body.innerHTML = '';
    if (!list.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.style.color = 'var(--slate-soft)';
      td.textContent = 'Belum ada karyawan.';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }
    list.forEach((e, i) => {
      const tr = document.createElement('tr');
      const tdNo = document.createElement('td'); tdNo.textContent = i + 1; tdNo.style.color = 'var(--slate-soft)';
      const tdName = document.createElement('td'); tdName.textContent = e.name; tdName.style.fontWeight = '600';
      const tdTeam = document.createElement('td');
      const sel = document.createElement('select');
      fillTeamSelect(sel, false, e.team);
      sel.addEventListener('change', async () => {
        try { await empApi('/api/roster-employees/' + e.id, 'PUT', { team: sel.value }); await loadEmployees(); }
        catch (err) { alert(err.message); sel.value = e.team; }
      });
      tdTeam.appendChild(sel);
      const tdAct = document.createElement('td');
      const act = document.createElement('div');
      act.className = 'emp-act';
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'btn-ghost btn-sm'; edit.textContent = 'Ubah nama';
      edit.addEventListener('click', async () => {
        const nn = prompt('Nama baru:', e.name);
        if (nn === null || !nn.trim() || nn.trim() === e.name) return;
        try { await empApi('/api/roster-employees/' + e.id, 'PUT', { name: nn }); await loadEmployees(); } catch (err) { alert(err.message); }
      });
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'btn-ghost btn-sm'; del.style.color = 'var(--red)'; del.textContent = 'Hapus';
      del.addEventListener('click', async () => {
        if (!confirm('Hapus ' + e.name + ' dari data karyawan? Roster yang sudah tersimpan tidak berubah.')) return;
        try { await empApi('/api/roster-employees/' + e.id, 'DELETE'); await loadEmployees(); } catch (err) { alert(err.message); }
      });
      act.appendChild(edit); act.appendChild(del);
      tdAct.appendChild(act);
      tr.appendChild(tdNo); tr.appendChild(tdName); tr.appendChild(tdTeam); tr.appendChild(tdAct);
      body.appendChild(tr);
    });
  }
  document.getElementById('empSearch').addEventListener('input', renderEmployeePanel);
  document.getElementById('empFilterTeam').addEventListener('change', renderEmployeePanel);
  document.getElementById('empAddTeamBtn').addEventListener('click', async () => {
    const inp = document.getElementById('empNewTeam');
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    try { await empApi('/api/roster-teams', 'POST', { name: name }); inp.value = ''; await loadEmployees(); } catch (err) { alert(err.message); }
  });
  document.getElementById('empNewTeam').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('empAddTeamBtn').click(); });
  document.getElementById('empAddBtn').addEventListener('click', async () => {
    const inp = document.getElementById('empNewName');
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    try {
      await empApi('/api/roster-employees', 'POST', { name: name, team: document.getElementById('empNewTeamSel').value });
      inp.value = '';
      await loadEmployees();
      inp.focus();
    } catch (err) { alert(err.message); }
  });
  document.getElementById('empNewName').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('empAddBtn').click(); });
  loadEmployees();


  // Toolbar buttons
  document.getElementById('autoFillWeekendsBtn').addEventListener('click', () => {
    if (!currentRoster) return;
    const firstDay = new Date(currentRoster.tahun, currentRoster.bulan - 1, 1).getDay();
    document.querySelectorAll('#calendarBody .shift-select').forEach(sel => {
      const d = parseInt(sel.dataset.tanggal, 10);
      const dow = (firstDay + d - 1) % 7;
      if ((dow === 0 || dow === 6) && !sel.value) {
        sel.value = 'OFF';
        sel.dispatchEvent(new Event('change'));
      }
    });
  });

  document.getElementById('clearAllBtn').addEventListener('click', () => {
    if (!confirm('Kosongkan SEMUA shift di kalender ini?')) return;
    document.querySelectorAll('#calendarBody .shift-select').forEach(sel => {
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
    });
  });

  document.getElementById('saveAllShiftsBtn').addEventListener('click', async () => {
    if (!currentRoster) return;
    const shifts = [];
    document.querySelectorAll('#calendarBody .shift-select').forEach(sel => {
      const agent = parseInt(sel.dataset.agent, 10);
      const tanggal = parseInt(sel.dataset.tanggal, 10);
      const code = sel.value;
      if (code) shifts.push({ agent_index: agent, tanggal, shift_code: code });
    });
    try {
      if (!currentRosterId) {
        const result = await upsertRostering(currentRoster.bulan, currentRoster.tahun, currentRoster.jumlah_karyawan, currentRoster.hari_libur_nasional, currentRoster.cuti_bersama);
        currentRosterId = result.id;
        currentRoster.id = result.id;
        document.getElementById('calendarMeta').textContent = 'Jumlah agent: ' + currentRoster.jumlah_karyawan + ' • Tersimpan (ID: ' + result.id + ')';
      }
      await saveShifts(currentRosterId, shifts);
      alert('Shift berhasil disimpan! (' + shifts.length + ' entries)');
    } catch (err) {
      alert('Gagal menyimpan: ' + err.message);
    }
  });

  document.getElementById('exportExcelBtn').addEventListener('click', exportToExcel);

  async function openCreatedList() {
    if (currentRoster && currentRosterId && document.getElementById('calendarCard').style.display !== 'none') {
      const saveConfirm = confirm('Simpan shift sebelum pindah ke Created Roster?');
      if (saveConfirm) await saveCurrentShifts();
    }
    document.getElementById('calendarCard').style.display = 'none';
    document.getElementById('pickerCard').style.display = 'none';
    setRosterTab('created');
    document.getElementById('manageCard').style.display = 'block';
    manageMode = true;
    await loadManageList();
  }
  document.getElementById('manageRostersBtn').addEventListener('click', openCreatedList);
  document.getElementById('tabCreated').addEventListener('click', openCreatedList);
  document.getElementById('tabEmployees').addEventListener('click', async () => {
    document.getElementById('manageCard').style.display = 'none';
    document.getElementById('calendarCard').style.display = 'none';
    document.getElementById('pickerCard').style.display = 'none';
    setRosterTab('employees');
    document.getElementById('employeeCard').style.display = 'block';
    manageMode = false;
    await loadEmployees();
  });
  document.getElementById('tabBuat').addEventListener('click', () => {
    document.getElementById('manageCard').style.display = 'none';
    if (currentRoster) document.getElementById('calendarCard').style.display = 'block';
    else document.getElementById('pickerCard').style.display = 'block';
    setRosterTab('buat');
    manageMode = false;
  });
});
</script>
</body>
</html>`;

export async function onRequestGet(context) {
  return new Response(ROSTERING_HTML, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  });
}