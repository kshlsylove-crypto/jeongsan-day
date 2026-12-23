/* 정산하는 날 — 화면 동작 v1.2.3 (2026-12-23: 업셀 판매 링크 연결 — 로직 변경 없음) */
(function () {
  'use strict';

  var C = window.SettlementCalc;
  var CFG = window.SITE_CONFIG || {};
  var STORE = {
    info: 'jungsannaneunnal_my_info_v1',
    ledger: 'jungsannaneunnal_ledger_v1',
    invoice: 'jungsannaneunnal_invoice_v1'
  };

  var ledger = [];
  var lastCalc = null;      // { result, mode, date, typeId, client, desc }
  var currentTab = 'calc';

  function $(id) { return document.getElementById(id); }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function storageGet(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  function showToast(id, msg, isError) {
    var el = $(id);
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    el.style.background = isError ? '#fdecec' : '';
    el.style.color = isError ? '#a52e2e' : '';
    el.style.borderColor = isError ? '#f3c4c4' : '';
  }

  function clearToast(id) {
    var el = $(id);
    if (el) { el.hidden = true; el.textContent = ''; }
  }

  function parseAmountInput(str) {
    if (typeof str !== 'string') return null;
    var s = str.replace(/[,\s원₩]/g, '');
    if (s === '') return null;
    if (!/^\d+$/.test(s)) return NaN;
    return Number(s);
  }

  function todayISO() { return C.paymentDateToday(); }

  // ---------- 탭 ----------
  function showTab(name) {
    var names = ['calc', 'ledger', 'invoice', 'guide'];
    if (names.indexOf(name) === -1) name = 'calc';
    currentTab = name;
    names.forEach(function (n) {
      var panel = $('tab-' + n);
      var btn = $('tabbtn-' + n);
      if (panel) panel.hidden = (n !== name);
      if (btn) {
        btn.classList.toggle('is-active', n === name);
        btn.setAttribute('aria-selected', n === name ? 'true' : 'false');
      }
    });
    if (name === 'ledger') renderLedger();
    if (name === 'invoice') renderInvoice();
    try {
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, '', '#' + name);
      }
    } catch (e) { /* 무시 */ }
    clearToast('calc-toast');
    clearToast('ledger-toast');
    clearToast('invoice-toast');
  }

  // ---------- 셀렉트 채우기 ----------
  function fillTypeSelect(select) {
    if (!select) return;
    select.innerHTML = '';
    C.INCOME_TYPES.forEach(function (t) {
      var opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.label;
      select.appendChild(opt);
    });
  }

  var TYPE_HINTS = {
    business_general: '계속·반복적으로 제공하는 인적용역(외주·강의·디자인·개발·배달 등)은 일반 사업소득입니다. 2026-12-20 현재 공포된 현행 세율은 3.3%이며, 2027년 1월 1일 이후 지급분의 2.2% 인하 개정안은 공포 전이어서 아래 체크박스를 켤 때만 예상치로 적용합니다.',
    business_medical: '의료보건용역은 2027년에도 3.3%입니다. 구체적인 범위는 시행령·국세청 안내를 확인하세요.',
    business_insurance: '보험모집인, 방문판매원·후원방문판매원, 음료품 계약배달 판매원은 2027년에도 3.3%입니다.',
    other_income: '일시적인 강연료·원고료·자문료 등 필요경비 60%가 적용되는 기타소득은 8.8%입니다. 기타소득금액(지급액의 40%) 50,000원 이하, 즉 지급액 125,000원 이하이면 과세최저한으로 0원이고 지급액 125,001원부터 과세합니다. (소득세법 제84조 제3호 · 시행령 제87조 제1호의2)',
    other_income_no_expense: '필요경비 60%가 적용되지 않는 기타소득(사례금 등)은 지급액 전액이 기타소득금액입니다. 지급액 50,000원 이하만 과세최저한으로 0원이고, 50,010원부터 소득세 20% + 지방소득세 2% = 22%가 과세됩니다.',
    tax_invoice: '부가가치세 과세사업자가 세금계산서를 발행하는 거래는 원천징수 대상이 아닙니다. 공급가액에 부가세 10%를 더해 청구합니다.',
    foreign_athlete: '프로스포츠구단과 계약한 외국인 직업운동가는 소득세 20% + 지방소득세 2%입니다.'
  };

  // ---------- 계산기 ----------
  function isSimChecked() {
    var el = $('calc-sim');
    return !!(el && el.checked);
  }

  function currentCalcInput() {
    var date = $('calc-date').value;
    var typeId = $('calc-type').value;
    var mode = document.querySelector('input[name="calc-mode"]:checked') ? document.querySelector('input[name="calc-mode"]:checked').value : 'gross';
    var amount = parseAmountInput($('calc-amount').value);
    return { date: date, typeId: typeId, mode: mode, amount: amount, simulate: isSimChecked() };
  }

  function setResultEmpty(msg) {
    lastCalc = null;
    $('result-headline').textContent = msg || '지급일을 선택하고 금액을 입력하세요';
    $('result-note').textContent = '모든 계산은 이 브라우저 안에서만 처리됩니다.';
    $('result-net-label').textContent = '실수령액';
    $('result-net').textContent = '—';
    $('result-gross-label').textContent = '지급액(세전)';
    $('result-gross').textContent = '—';
    $('result-other-income').textContent = '—';
    $('result-other-label').textContent = '기타소득금액 (지급액 × 40% · 필요경비 60% 공제)';
    $('result-income-rate').textContent = '';
    $('result-local-rate').textContent = '';
    $('result-income-tax').textContent = '—';
    $('result-local-tax').textContent = '—';
    $('result-total-tax').textContent = '—';
    $('result-vat').textContent = '—';
    $('result-billed').textContent = '—';
    $('row-other-income').hidden = true;
    $('row-vat').hidden = true;
    $('row-billed').hidden = true;
    $('result-exempt').hidden = true;
    $('result-sim-notice').hidden = true;
    $('compare-box').hidden = true;
  }

  function setCalcError(msg) {
    var el = $('calc-error');
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }

  function updateCalcLabel(mode) {
    $('calc-amount-label').innerHTML = mode === 'net'
      ? '받고 싶은 실수령액(세후, 원) <span class="req">*</span>'
      : '지급액(세전, 원) <span class="req">*</span>';
  }

  function updateCalc() {
    var inp = currentCalcInput();
    var typeHint = $('calc-type-hint');
    if (typeHint) typeHint.textContent = TYPE_HINTS[inp.typeId] || '';
    updateCalcLabel(inp.mode);
    clearToast('calc-toast');
    setCalcError('');

    if (!C.isValidDateString(inp.date)) {
      setCalcError('지급일을 올바르게 입력해 주세요.');
      setResultEmpty();
      return;
    }
    if (inp.amount === null) {
      setResultEmpty();
      return;
    }
    if (isNaN(inp.amount)) {
      setCalcError('금액은 숫자(원 단위 정수)만 입력해 주세요. 예: 1000000');
      setResultEmpty();
      return;
    }

    var result;
    try {
      if (inp.mode === 'net') {
        if (inp.amount <= 0) throw new Error('받고 싶은 실수령액은 1원 이상 입력해 주세요.');
        result = C.reverseGross(inp.amount, inp.typeId, inp.date, inp.simulate).result;
      } else {
        result = C.calculate(inp.amount, inp.typeId, inp.date, inp.simulate);
      }
    } catch (err) {
      setCalcError(err.message || '계산 중 오류가 발생했습니다.');
      setResultEmpty();
      return;
    }

    var r = result;
    var rates = r.rates;

    if (inp.mode === 'net') {
      $('result-headline').textContent = '실수령 ' + C.formatWonUnit(inp.amount) + '을 받으려면 지급액(세전)은 ' + C.formatWonUnit(r.gross) + '입니다';
      $('result-net-label').textContent = '필요한 지급액(세전)';
      $('result-net').textContent = C.formatWonUnit(r.gross);
      $('result-gross-label').textContent = '실제 실수령액(세후)';
      $('result-gross').textContent = C.formatWonUnit(r.netPayment);
    } else {
      $('result-headline').textContent = rates.headline;
      $('result-net-label').textContent = '실수령액';
      $('result-net').textContent = C.formatWonUnit(r.netPayment);
      $('result-gross-label').textContent = '지급액(세전)';
      $('result-gross').textContent = C.formatWonUnit(r.gross);
    }
    $('result-note').textContent = rates.note;

    var isOther = !!rates.other;
    $('row-other-income').hidden = !isOther;
    $('result-other-label').textContent = inp.typeId === 'other_income_no_expense'
      ? '기타소득금액 (지급액 전액 · 필요경비 없음)'
      : '기타소득금액 (지급액 × 40% · 필요경비 60% 공제)';
    $('result-other-income').textContent = isOther ? C.formatWonUnit(r.otherIncomeAmount) : '—';
    $('result-income-rate').textContent = isOther ? '(기타소득금액의 20%)' : '(' + rates.incomeRatePct + '%)';
    $('result-local-rate').textContent = rates.localOfIncomePct ? '(소득세의 10%)' : '';
    $('result-income-tax').textContent = C.formatWonUnit(r.incomeTax);
    $('result-local-tax').textContent = C.formatWonUnit(r.localIncomeTax);
    $('result-total-tax').textContent = C.formatWonUnit(r.withholdingTotal);

    var isTaxInvoice = (r.typeId === 'tax_invoice');
    $('row-vat').hidden = !isTaxInvoice;
    $('row-billed').hidden = !isTaxInvoice;
    $('result-vat').textContent = C.formatWonUnit(r.vat);
    $('result-billed').textContent = C.formatWonUnit(r.totalBilled);

    $('result-exempt').hidden = !r.exempt;
    if (r.exempt) $('result-exempt').textContent = '과세최저한 적용: ' + r.exemptReason;

    // 미공포 세율 안내 (시뮬레이션 여부와 무관하게 명확히 표시)
    var simNotice = $('result-sim-notice');
    if (r.simulated) {
      simNotice.hidden = false;
      simNotice.textContent = '개정안(미공포) 예상 시뮬레이션 결과입니다. 2026-12-20 현재 2.2% 인하 개정안(의안번호 2223414)은 공포 전이어서 법적 효력이 없으며, 실제 원천징수는 현행 확정 3.3%입니다.';
    } else if (inp.typeId === 'business_general' && inp.date >= C.EFFECTIVE_DATE) {
      simNotice.hidden = false;
      simNotice.textContent = '2027-01-01 이후 지급분이지만, 2026-12-20 현재 2.2% 인하 개정안은 공포 전이므로 현행 확정 세율 3.3%로 계산했습니다. 개정안 예상치는 위 체크박스를 켜서 확인할 수 있습니다.';
    } else {
      simNotice.hidden = true;
      simNotice.textContent = '';
    }

    // 현행 확정 3.3% vs 개정안(미공포) 예상 2.2% 비교
    if (r.scenarios) {
      $('compare-box').hidden = false;
      $('cmp33-income').textContent = C.formatWonUnit(r.scenarios.r33.incomeTax);
      $('cmp33-local').textContent = C.formatWonUnit(r.scenarios.r33.localIncomeTax);
      $('cmp33-total').textContent = C.formatWonUnit(r.scenarios.r33.withholdingTotal);
      $('cmp33-net').textContent = C.formatWonUnit(r.scenarios.r33.netPayment);
      $('cmp22-income').textContent = C.formatWonUnit(r.scenarios.r22.incomeTax);
      $('cmp22-local').textContent = C.formatWonUnit(r.scenarios.r22.localIncomeTax);
      $('cmp22-total').textContent = C.formatWonUnit(r.scenarios.r22.withholdingTotal);
      $('cmp22-net').textContent = C.formatWonUnit(r.scenarios.r22.netPayment);
      $('compare-diff').textContent = '개정안(미공포)이 그대로 공포·시행되어 2027-01-01 이후 지급분에 적용되면 원천징수가 ' +
        C.formatWonUnit(r.scenarios.withholdingCutIfPaidIn2027) + ' 줄고, 실수령액은 ' +
        C.formatWonUnit(r.scenarios.gainIfPaidIn2027) + ' 늘어납니다. (연간 세금이 줄어드는 것은 아닙니다)';
    } else {
      $('compare-box').hidden = true;
    }

    lastCalc = {
      result: r, mode: inp.mode, date: inp.date, typeId: inp.typeId,
      client: $('calc-client').value.trim(), desc: $('calc-desc').value.trim()
    };
  }

  // ---------- 정산일지 ----------
  function saveLedger() {
    if (!storageSet(STORE.ledger, ledger)) {
      showToast('ledger-toast', '브라우저 저장소에 저장하지 못했습니다. (시크릿 모드에서는 저장이 제한될 수 있습니다)', true);
    }
  }

  function effectiveSubLabel(r) {
    if (r.typeId === 'tax_invoice') return '부가세 10% · 원천징수 없음';
    if (r.typeId === 'business_general') return r.simulated ? '개정안(미공포) 예상 · 2.2%' : '현행 확정 · 3.3%';
    if (r.typeId === 'other_income') return '기타소득 · 8.8%' + (r.exempt ? ' (0원)' : '');
    if (r.typeId === 'other_income_no_expense') return '기타소득(경비없음) · 22%' + (r.exempt ? ' (0원)' : '');
    if (r.typeId === 'foreign_athlete') return '외국인 선수 · 22%';
    return '현행 확정 · 3.3%';
  }

  function renderLedger() {
    var simulate = isSimChecked();
    var summary = C.summarizeRows(ledger, simulate);
    var t = summary.total;
    var simNotice = $('ledger-sim-notice');
    if (simNotice) {
      simNotice.hidden = !simulate;
      simNotice.textContent = simulate
        ? '지금은 개정안(미공포) 예상 2.2% 시뮬레이션 기준으로 계산한 정산일지입니다. 2027-01-01 이후 일반 인적용역 지급분에만 예상 2.2%가 적용되며, 실제 원천징수는 현행 확정 3.3%입니다.'
        : '';
    }

    $('sum-gross').textContent = C.formatWonUnit(t.totalGross);
    $('sum-count').textContent = t.count + '건';
    $('sum-withholding').textContent = C.formatWonUnit(t.totalWithholding);
    $('sum-withholding-sub').textContent = '소득세 ' + C.formatWonUnit(t.totalIncomeTax) + ' + 지방소득세 ' + C.formatWonUnit(t.totalLocalIncomeTax);
    $('sum-net').textContent = C.formatWonUnit(t.totalNet);
    $('sum-net-sub').textContent = t.totalVat > 0 ? ('부가세 ' + C.formatWonUnit(t.totalVat) + ' 포함 청구액') : '원천징수 후 실수령 합계';
    $('sum-2027').textContent = '2027 지급: ' + C.formatWonUnit(summary.byPeriod['2027'].totalGross);
    $('sum-2026').textContent = '2026 지급: ' + C.formatWonUnit(summary.byPeriod['2026'].totalGross);

    var rows = summary.rows.slice().sort(function (a, b) {
      if (a.date === b.date) return a.id < b.id ? -1 : 1;
      return a.date < b.date ? 1 : -1; // 최신 지급일 먼저
    });

    var body = $('ledger-body');
    body.innerHTML = '';
    $('ledger-empty').hidden = rows.length > 0;
    $('ledger-table').hidden = rows.length === 0;

    rows.forEach(function (r) {
      var tr = document.createElement('tr');
      var withholdSub = r.withholdingTotal > 0
        ? '<span class="sub-cell">소득 ' + C.formatWon(r.incomeTax) + ' · 지방 ' + C.formatWon(r.localIncomeTax) + '</span>'
        : '<span class="sub-cell">' + (r.typeId === 'tax_invoice' ? '부가세 별도' : (r.exempt ? '과세최저한 0원' : '0원')) + '</span>';
      var deadline = r.reportDeadline
        ? C.formatDateDot(r.reportDeadline) + '<span class="sub-cell">간이지급명세서 ' + C.formatDateDot(r.statementDeadline) + '</span>'
        : '—<span class="sub-cell">원천세 대상 아님</span>';
      tr.innerHTML =
        '<td>' + escapeHtml(C.formatDateDot(r.date)) + '<span class="sub-cell">' + escapeHtml(effectiveSubLabel(r)) + '</span></td>' +
        '<td>' + escapeHtml(r.client || '—') + '</td>' +
        '<td>' + escapeHtml(r.desc || '—') + '</td>' +
        '<td>' + escapeHtml(r.typeShort) + '</td>' +
        '<td class="num">' + C.formatWon(r.gross) + '<span class="sub-cell">' + (r.typeId === 'tax_invoice' ? '공급가액' : '세전') + '</span></td>' +
        '<td class="num">' + C.formatWon(r.withholdingTotal) + withholdSub + '</td>' +
        '<td class="num"><strong>' + C.formatWon(r.netPayment) + '</strong>' + (r.typeId === 'tax_invoice' ? '<span class="sub-cell">부가세 포함</span>' : '<span class="sub-cell">입금액</span>') + '</td>' +
        '<td>' + deadline + '</td>' +
        '<td class="no-print"><button type="button" class="btn-mini" data-remove-id="' + escapeHtml(r.id) + '" aria-label="' + escapeHtml((r.client || r.date) + ' 기록 삭제') + '">삭제</button></td>';
      body.appendChild(tr);
    });

    // 월별 합계
    var monthly = summary.byMonth;
    $('monthly-section').hidden = monthly.length === 0;
    var mbody = $('monthly-body');
    mbody.innerHTML = '';
    monthly.forEach(function (m) {
      var tr = document.createElement('tr');
      var my = m.month.slice(0, 4), mm = parseInt(m.month.slice(5, 7), 10);
      tr.innerHTML =
        '<td>' + my + '년 ' + mm + '월</td>' +
        '<td class="num">' + m.summary.count + '건</td>' +
        '<td class="num">' + C.formatWon(m.summary.totalGross) + '</td>' +
        '<td class="num">' + C.formatWon(m.summary.totalWithholding) + '</td>' +
        '<td class="num"><strong>' + C.formatWon(m.summary.totalNet) + '</strong></td>' +
        '<td>' + (m.reportDeadline ? C.formatDateDot(m.reportDeadline) : '—') + '</td>' +
        '<td>' + (m.statementDeadline ? C.formatDateDot(m.statementDeadline) : '—') + '</td>';
      mbody.appendChild(tr);
    });
  }

  function addLedgerEntry(entry) {
    ledger.push(entry);
    saveLedger();
    renderLedger();
  }

  function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function sampleRows() {
    return [
      { id: 'sample-1', date: '2026-12-20', client: '(가상) 한결소프트', desc: '2026년 12월 유지보수', typeId: 'business_general', gross: 3000000 },
      { id: 'sample-2', date: '2026-12-28', client: '(가상) 별빛출판', desc: '일시 원고료', typeId: 'other_income', gross: 1000000 },
      { id: 'sample-3', date: '2027-01-10', client: '(가상) 한결소프트', desc: '2026년 12월분 디자인', typeId: 'business_general', gross: 3000000 }
    ];
  }

  // ---------- 청구서 ----------
  var INFO_FIELDS = ['my-name', 'my-bizno', 'my-contact', 'my-email', 'my-address', 'my-bank'];
  var INV_DRAFT_FIELDS = ['inv-no', 'inv-issue', 'inv-due', 'inv-paydate', 'inv-client', 'inv-client-person', 'inv-type', 'inv-desc', 'inv-qty', 'inv-price', 'inv-memo'];

  function collectInfo() {
    var o = {};
    INFO_FIELDS.forEach(function (id) { o[id] = $(id).value.trim(); });
    return o;
  }

  function loadInfo() {
    var saved = storageGet(STORE.info, null);
    if (!saved) return;
    INFO_FIELDS.forEach(function (id) {
      if (typeof saved[id] === 'string') $(id).value = saved[id];
    });
  }

  function saveInfo() { storageSet(STORE.info, collectInfo()); }

  function removeStored(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* 무시 */ }
  }

  // 브라우저에 저장된 정산일지·내 정보·청구서 초안을 모두 삭제합니다 (개인정보 잔존 0건).
  function clearAllStoredData() {
    removeStored(STORE.info);
    removeStored(STORE.ledger);
    removeStored(STORE.invoice);
    ledger = [];
    INFO_FIELDS.forEach(function (id) { $(id).value = ''; });
    $('inv-client').value = '';
    $('inv-client-person').value = '';
    $('inv-desc').value = '';
    $('inv-qty').value = '1';
    $('inv-price').value = '';
    $('inv-memo').value = '';
    $('inv-type').value = 'business_general';
    var today = todayISO();
    $('inv-issue').value = today;
    $('inv-due').value = C.defaultDueDate(today, 30);
    $('inv-paydate').value = today;
    $('inv-no').value = C.invoiceNumber(today, 1);
    // 계산기 입력칸까지 비워 개인정보가 화면에 남지 않게 합니다.
    $('calc-client').value = '';
    $('calc-desc').value = '';
    $('calc-amount').value = '';
    updateCalc();
    renderLedger();
    renderInvoice();
  }

  function saveInvoiceDraft() {
    var o = {};
    INV_DRAFT_FIELDS.forEach(function (id) { o[id] = $(id).value; });
    storageSet(STORE.invoice, o);
  }

  function loadInvoiceDraft() {
    var saved = storageGet(STORE.invoice, null);
    if (!saved) return false;
    INV_DRAFT_FIELDS.forEach(function (id) {
      if (typeof saved[id] === 'string' && saved[id] !== '') $(id).value = saved[id];
    });
    // 레거시 값 보정
    if (!C.isValidDateString($('inv-issue').value)) $('inv-issue').value = todayISO();
    if (!C.isValidDateString($('inv-due').value)) $('inv-due').value = C.defaultDueDate($('inv-issue').value, 30);
    if (!C.isValidDateString($('inv-paydate').value)) $('inv-paydate').value = $('inv-issue').value;
    return true;
  }

  function renderInvoice() {
    var issue = $('inv-issue').value;
    var due = $('inv-due').value;
    var paydate = $('inv-paydate').value;
    if (!C.isValidDateString(issue)) issue = todayISO();
    if (!C.isValidDateString(paydate)) paydate = issue;

    var qtyRaw = Number($('inv-qty').value);
    var qty = (isFinite(qtyRaw) && qtyRaw >= 1 && Math.floor(qtyRaw) === qtyRaw) ? qtyRaw : 1;
    var price = parseAmountInput($('inv-price').value);
    if (price === null || isNaN(price) || price < 0) price = 0;
    var gross = qty * price;
    if (gross > 10000000000000) gross = 10000000000000;

    var typeId = $('inv-type').value || 'business_general';
    var client = $('inv-client').value.trim();
    var clientPerson = $('inv-client-person').value.trim();
    var desc = $('inv-desc').value.trim();
    var memo = $('inv-memo').value.trim();
    var info = collectInfo();

    var no = $('inv-no').value.trim() || C.invoiceNumber(issue, ledger.length + 1);
    $('sheet-no').textContent = no;
    $('sheet-issue').textContent = C.isValidDateString(issue) ? C.formatDateKo(issue) : '—';
    $('sheet-due').textContent = C.isValidDateString(due) ? C.formatDateKo(due) : '—';

    $('sheet-from-name').textContent = info['my-name'] || '—';
    $('sheet-from-bizno').textContent = info['my-bizno'] ? '사업자등록번호 ' + info['my-bizno'] : '';
    $('sheet-from-bizno').hidden = !info['my-bizno'];
    $('sheet-from-contact').textContent = info['my-contact'] ? 'Tel. ' + info['my-contact'] : '';
    $('sheet-from-email').textContent = info['my-email'] ? 'E-mail. ' + info['my-email'] : '';
    $('sheet-from-address').textContent = info['my-address'];
    $('sheet-to-name').textContent = client || '—';
    $('sheet-to-person').textContent = clientPerson;

    $('sheet-desc').textContent = desc || '—';
    $('sheet-qty').textContent = String(qty);
    $('sheet-price').textContent = C.formatWon(price) + '원';
    $('sheet-amount').textContent = C.formatWon(gross) + '원';
    $('sheet-supply').textContent = C.formatWonUnit(gross);

    var calc;
    try {
      calc = C.calculate(gross, typeId, paydate, isSimChecked());
    } catch (e) {
      calc = C.calculate(gross, 'business_general', issue, false);
    }

    var isTaxInvoice = (typeId === 'tax_invoice');
    $('sheet-vat-row').hidden = !isTaxInvoice;
    $('sheet-vat').textContent = C.formatWonUnit(calc.vat);
    $('sheet-withhold-block').hidden = isTaxInvoice;

    var isOther = !!calc.rates.other;
    $('sheet-income-rate').textContent = isOther
      ? '(기타소득금액의 ' + calc.rates.incomeRatePct + '%)'
      : '(' + calc.rates.incomeRatePct + '%)';
    $('sheet-income-tax').textContent = C.formatWonUnit(calc.incomeTax);
    $('sheet-local-tax').textContent = C.formatWonUnit(calc.localIncomeTax);
    $('sheet-withholding').textContent = C.formatWonUnit(calc.withholdingTotal);

    if (isTaxInvoice) {
      $('sheet-final-label').textContent = '청구 총액 (부가세 포함)';
      $('sheet-final').textContent = C.formatWonUnit(calc.totalBilled);
      $('sheet-rate-note').textContent = '세금계산서 발행 거래 · 원천징수 없음 · 부가가치세 10% 별도 (세법 확인 2026-12-20)';
    } else {
      $('sheet-final-label').textContent = '입금하실 금액 (실지급액)';
      $('sheet-final').textContent = C.formatWonUnit(calc.netPayment);
      var rateLine = '지급 예정일 ' + C.formatDateDot(paydate) + ' 지급분 기준 · ' + calc.rates.headline +
        ' (적용 세율 ' + calc.effectivePct + '%) · 소득세·지방소득세 10원 미만 절사';
      if (calc.exempt) rateLine += ' · 과세최저한으로 원천징수 0원';
      if (calc.simulated) rateLine += ' · 공포 전 개정안을 전제한 예상치(법적 효력 없음)';
      $('sheet-rate-note').textContent = rateLine + ' (세법 확인 2026-12-20)'; 
    }

    $('sheet-bank').hidden = !info['my-bank'];
    $('sheet-bank').textContent = info['my-bank'] ? '입금 계좌: ' + info['my-bank'] : '';
    $('sheet-memo').hidden = !memo;
    $('sheet-memo').textContent = memo ? '비고: ' + memo : '';

    $('sheet-issued-by').textContent = (info['my-name'] || '공급자') + ' · 정산하는 날로 작성';
  }

  function showInvoiceError(msg) {
    var el = $('invoice-error');
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }

  function validateInvoiceForPrint() {
    var missing = [];
    if (!$('my-name').value.trim()) missing.push('상호/성명');
    if (!$('inv-client').value.trim()) missing.push('거래처명');
    if (!$('inv-desc').value.trim()) missing.push('품목/내용');
    var price = parseAmountInput($('inv-price').value);
    if (price === null || isNaN(price) || price <= 0) missing.push('단가');
    if (missing.length) {
      showInvoiceError('인쇄 전에 입력해 주세요: ' + missing.join(', '));
      return false;
    }
    showInvoiceError('');
    return true;
  }

  // ---------- 전환 측정: 업셀 링크 UTM + 선택형 방문통계 ----------
  // 업셀 카드 URL에 utm_source=jeongsan-day&utm_medium=upsell&utm_campaign=upsell_<카드>&utm_content=<카드>를 붙입니다.
  // 이미 utm_ 파라미터가 들어 있는 URL은 그대로 둡니다. (URL/URLSearchParams 미사용 — 구형 브라우저·테스트 환경 호환)
  function withUtm(baseUrl, key) {
    var s = String(baseUrl == null ? '' : baseUrl);
    if (!s || s.indexOf('utm_') !== -1) return s;
    var utm = (CFG && CFG.utm) || {};
    var params = {
      utm_source: utm.source || 'jeongsan-day',
      utm_medium: utm.medium || 'upsell',
      utm_campaign: (utm.campaignPrefix || 'upsell_') + key,
      utm_content: key
    };
    var hash = '';
    var hi = s.indexOf('#');
    if (hi !== -1) { hash = s.slice(hi); s = s.slice(0, hi); }
    var parts = [];
    for (var k in params) {
      if (Object.prototype.hasOwnProperty.call(params, k) && params[k]) {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
      }
    }
    return s + (s.indexOf('?') === -1 ? '?' : '&') + parts.join('&') + hash;
  }

  // 방문통계 이벤트(GoatCounter를 켰을 때만 동작 — 꺼져 있으면 아무 것도 하지 않음)
  function trackEvent(name) {
    try {
      if (window.goatcounter && typeof window.goatcounter.count === 'function') {
        window.goatcounter.count({ path: name, title: name, event: true });
      }
    } catch (e) { /* 통계 실패가 화면 동작을 막지 않도록 무시 */ }
  }

  // config.js의 measurement.provider·siteCode가 둘 다 있을 때만 스크립트를 붙입니다. 기본(빈 값)은 아무 것도 로드·전송하지 않습니다.
  function initMeasurement() {
    var m = (CFG && CFG.measurement) || {};
    var provider = String(m.provider || '');
    var code = String(m.siteCode || '');
    if (!provider || !code) return;
    if (!document.head || typeof document.head.appendChild !== 'function') return;
    var s = document.createElement('script');
    if (provider === 'goatcounter') {
      s.async = true;
      s.src = 'https://gc.zgo.at/count.js';
      s.setAttribute('data-goatcounter', 'https://' + encodeURIComponent(code) + '.goatcounter.com/count');
      document.head.appendChild(s);
    } else if (provider === 'cloudflare') {
      s.defer = true;
      s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
      s.setAttribute('data-cf-beacon', '{"token":"' + code.replace(/"/g, '') + '"}');
      document.head.appendChild(s);
    }
  }

  // ---------- 노르미브 (Normiv) 브랜드 링크 ----------
  // 헤더 N 로고·푸터 공식 홈페이지 링크의 주소는 config.js의 brandHome 한 곳에서 관리합니다.
  function renderBrand() {
    var home = CFG && CFG.brandHome;
    if (!home) return;
    ['brand-home', 'brand-footer'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.href = home;
      el.target = '_blank';
      el.setAttribute('rel', 'noopener noreferrer');
    });
  }

  // ---------- 업셀 카드 ----------
  function renderUpsell() {
    var up = (CFG && CFG.upsell) || {};
    ['asset1', 'asset2', 'asset4'].forEach(function (key) {
      var el = $('upsell-' + key);
      if (!el) return;
      var c = up[key] || {};
      var badge = el.querySelector('[data-upsell-badge]');
      var title = el.querySelector('[data-upsell-title]');
      var desc = el.querySelector('[data-upsell-desc]');
      if (badge) { badge.textContent = c.badge || '출시 준비 중'; badge.hidden = !c.badge; }
      if (title) title.textContent = c.title || '';
      if (desc) desc.textContent = c.desc || '';
      if (c.url) {
        el.href = withUtm(c.url, key);
        el.target = '_blank';
        el.setAttribute('rel', 'noopener noreferrer');
        el.removeAttribute('aria-disabled');
        if (el.getAttribute('data-utm-bound') !== '1') {
          el.setAttribute('data-utm-bound', '1');
          el.addEventListener('click', function () { trackEvent('upsell_click_' + key); });
        }
      } else {
        el.href = '#';
        el.setAttribute('aria-disabled', 'true');
        el.removeAttribute('target');
        el.addEventListener('click', function (e) { e.preventDefault(); });
      }
    });
  }

  // ---------- 이벤트 연결 ----------
  function bindEvents() {
    // 탭
    document.querySelectorAll('.tab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { showTab(btn.getAttribute('data-tab')); });
    });

    // 계산기 입력
    ['calc-date', 'calc-type', 'calc-amount'].forEach(function (id) {
      $(id).addEventListener('input', updateCalc);
      $(id).addEventListener('change', updateCalc);
    });
    // 개정안(미공포) 예상 시뮬레이션 체크박스: 계산기·정산일지·청구서 모두에 반영
    $('calc-sim').addEventListener('change', function () {
      updateCalc();
      renderLedger();
      renderInvoice();
    });
    document.querySelectorAll('input[name="calc-mode"]').forEach(function (r) {
      r.addEventListener('change', function () {
        // 모드 전환 시 금액 의미가 달라지므로 비워 결과 혼동을 막음
        $('calc-amount').value = '';
        updateCalcLabel(r.value === 'net' && r.checked ? 'net' : 'gross');
        updateCalc();
      });
    });
    document.querySelectorAll('.quick-amount').forEach(function (b) {
      b.addEventListener('click', function () {
        $('calc-amount').value = C.formatWon(Number(b.getAttribute('data-amount')));
        updateCalc();
      });
    });
    $('calc-amount').addEventListener('blur', function () {
      var v = parseAmountInput($('calc-amount').value);
      if (typeof v === 'number' && !isNaN(v)) $('calc-amount').value = C.formatWon(v);
    });

    $('btn-add-ledger').addEventListener('click', function () {
      updateCalc();
      if (!lastCalc) {
        setCalcError('금액을 올바르게 입력하면 정산일지에 추가할 수 있습니다.');
        return;
      }
      var r = lastCalc.result;
      var entry = {
        id: 'r' + Date.now() + '-' + Math.floor(Math.random() * 100000),
        date: lastCalc.date,
        client: lastCalc.client,
        desc: lastCalc.desc,
        typeId: lastCalc.typeId,
        gross: r.gross
      };
      addLedgerEntry(entry);
      showToast('calc-toast', '정산일지에 추가했습니다. (총 ' + ledger.length + '건 — ② 정산일지에서 확인하세요)', false);
    });

    $('btn-to-invoice').addEventListener('click', function () {
      updateCalc();
      if (!lastCalc) {
        setCalcError('금액을 올바르게 입력하면 청구서로 만들 수 있습니다.');
        return;
      }
      var r = lastCalc.result;
      var today = todayISO();
      $('inv-client').value = lastCalc.client;
      $('inv-type').value = lastCalc.typeId;
      $('inv-desc').value = lastCalc.desc || '용역 대금';
      $('inv-qty').value = '1';
      $('inv-price').value = C.formatWon(r.gross);
      $('inv-issue').value = today;
      $('inv-due').value = C.defaultDueDate(today, 30);
      $('inv-paydate').value = lastCalc.date;
      $('inv-no').value = C.invoiceNumber(today, ledger.length + 1);
      saveInvoiceDraft();
      showTab('invoice');
      renderInvoice();
      showInvoiceError('');
    });

    // 정산일지
    $('ledger-body').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-remove-id]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-remove-id');
      ledger = ledger.filter(function (r) { return r.id !== id; });
      saveLedger();
      renderLedger();
      showToast('ledger-toast', '기록 1건을 삭제했습니다. (남은 ' + ledger.length + '건)', false);
    });

    $('btn-csv').addEventListener('click', function () {
      if (!ledger.length) { showToast('ledger-toast', '내보낼 기록이 없습니다.', true); return; }
      try {
        var csv = C.toCsv(ledger, isSimChecked());
        downloadFile('정산일지_' + todayISO() + '.csv', csv, 'text/csv;charset=utf-8');
        showToast('ledger-toast', 'CSV 파일을 내려받았습니다. (엑셀에서 바로 열 수 있습니다)', false);
      } catch (err) { showToast('ledger-toast', err.message || 'CSV 생성 오류', true); }
    });

    $('btn-json').addEventListener('click', function () {
      if (!ledger.length) { showToast('ledger-toast', '저장할 기록이 없습니다.', true); return; }
      var payload = JSON.stringify({ app: '정산하는 날', version: 1, savedAt: new Date().toISOString(), rows: ledger }, null, 2);
      downloadFile('정산일지_' + todayISO() + '.json', payload, 'application/json;charset=utf-8');
      showToast('ledger-toast', 'JSON 파일을 내려받았습니다. 다른 기기에서 불러올 수 있습니다.', false);
    });

    $('file-import').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = C.parseLedger(String(reader.result));
          if (ledger.length && !window.confirm('현재 정산일지 ' + ledger.length + '건을 불러온 ' + imported.length + '건으로 바꿀까요?')) {
            return;
          }
          ledger = imported;
          saveLedger();
          renderLedger();
          showToast('ledger-toast', imported.length + '건을 불러왔습니다.', false);
        } catch (err) {
          showToast('ledger-toast', err.message || 'JSON을 불러오지 못했습니다.', true);
        } finally {
          e.target.value = '';
        }
      };
      reader.onerror = function () { showToast('ledger-toast', '파일을 읽지 못했습니다.', true); e.target.value = ''; };
      reader.readAsText(file, 'utf-8');
    });

    $('btn-sample').addEventListener('click', function () {
      var samples = sampleRows();
      var added = 0;
      samples.forEach(function (s) {
        var exists = ledger.some(function (r) { return r.id === s.id; });
        if (!exists) { ledger.push(s); added++; }
      });
      saveLedger();
      renderLedger();
      showToast('ledger-toast', added > 0 ? ('예시 ' + added + '건을 넣었습니다. (실제 기록 전에 전체 삭제로 지우세요)') : '예시 데이터가 이미 들어 있습니다.', false);
    });

    $('btn-clear').addEventListener('click', function () {
      if (!ledger.length) { showToast('ledger-toast', '삭제할 기록이 없습니다.', false); return; }
      if (!window.confirm('정산일지 ' + ledger.length + '건을 모두 삭제할까요? 되돌릴 수 없습니다.')) return;
      ledger = [];
      saveLedger();
      renderLedger();
      showToast('ledger-toast', '정산일지를 비웠습니다. (내 정보·청구서 초안까지 지우려면 청구서 탭의 “저장 데이터 전체 삭제”를 누르세요)', false);
    });

    // 청구서 입력
    INFO_FIELDS.forEach(function (id) {
      $(id).addEventListener('input', function () { saveInfo(); renderInvoice(); });
    });
    INV_DRAFT_FIELDS.forEach(function (id) {
      $(id).addEventListener('input', function () { saveInvoiceDraft(); renderInvoice(); });
      $(id).addEventListener('change', function () { saveInvoiceDraft(); renderInvoice(); });
    });
    $('inv-issue').addEventListener('change', function () {
      var issue = $('inv-issue').value;
      if (C.isValidDateString(issue)) {
        $('inv-due').value = C.defaultDueDate(issue, 30);
        if (!$('inv-paydate').value) $('inv-paydate').value = issue;
        saveInvoiceDraft();
        renderInvoice();
      }
    });
    $('inv-price').addEventListener('blur', function () {
      var v = parseAmountInput($('inv-price').value);
      if (typeof v === 'number' && !isNaN(v)) $('inv-price').value = C.formatWon(v);
      renderInvoice();
    });

    $('btn-inv-save').addEventListener('click', function () {
      saveInfo();
      saveInvoiceDraft();
      showToast('invoice-toast', '내 정보를 이 브라우저에 저장했습니다.', false);
    });

    $('btn-inv-print').addEventListener('click', function () {
      renderInvoice();
      if (!validateInvoiceForPrint()) return;
      showToast('invoice-toast', '인쇄 창에서 대상(프린터)을 "PDF로 저장"으로 고르면 PDF 파일로 받을 수 있습니다.', false);
      window.print();
    });

    $('btn-clear-all').addEventListener('click', function () {
      if (!window.confirm('이 브라우저에 저장된 정산일지·내 정보·청구서 초안을 모두 삭제할까요? 되돌릴 수 없습니다.')) return;
      clearAllStoredData();
      showToast('invoice-toast', '이 브라우저에 저장된 모든 데이터를 삭제했습니다.', false);
      showToast('ledger-toast', '저장된 정산일지·내 정보·청구서 초안을 모두 삭제했습니다.', false);
    });
  }

  function init() {
    fillTypeSelect($('calc-type'));
    fillTypeSelect($('inv-type'));

    var today = todayISO();
    if (!$('calc-date').value) $('calc-date').value = today;
    $('calc-date').max = '2099-12-31';
    $('calc-date').min = '2000-01-01';
    if (!$('inv-issue').value) $('inv-issue').value = today;
    if (!$('inv-due').value) $('inv-due').value = C.defaultDueDate(today, 30);
    if (!$('inv-paydate').value) $('inv-paydate').value = today;

    loadInfo();
    var draftLoaded = loadInvoiceDraft();
    if (!draftLoaded || !$('inv-no').value) {
      $('inv-no').value = C.invoiceNumber(today, 1);
    }

    // 저장된 정산일지 불러오기 (손상된 데이터는 비우고 경고)
    var savedLedger = storageGet(STORE.ledger, null);
    if (Array.isArray(savedLedger)) {
      try {
        ledger = C.parseLedger(JSON.stringify(savedLedger));
      } catch (e) { ledger = []; }
    }

    renderBrand();
    renderUpsell();
    initMeasurement();
    bindEvents();
    updateCalc();
    renderLedger();
    renderInvoice();

    var hash = (window.location.hash || '').replace('#', '');
    showTab(['calc', 'ledger', 'invoice', 'guide'].indexOf(hash) !== -1 ? hash : 'calc');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
