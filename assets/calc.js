/*!
 * 정산하는 날 — 원천징수·정산 계산 엔진 v1.2.1 (2026-12-20, v1.2 + settlement_rev1 병합)
 * 순수 함수만 모아 둔 파일입니다. 브라우저와 QuickJS 테스트에서 함께 씁니다.
 *
 * 법적 기준(2026-12-20 공식 자료 확인):
 *  - 현행 소득세법(법률 제21221호, 2025-12-23 공포, 2026-07-01 시행) 제129조 제1항 제3호:
 *      원천징수대상 사업소득 소득세율 3% (+ 지방소득세 10% = 3.3%)
 *  - 2026-12-02 국회 본회의 의결 소득세법 일부개정법률안(대안, 의안번호 2223414):
 *      2027-01-01 이후 지급분부터 3% → 2% (지방소득세 포함 2.2%) 예정.
 *      2026-12-11 정부 이송, 2026-12-20 현재 공포 전
 *      (국회 의안정보시스템 '정부이송 진행중' · 국가법령정보센터 현행 제129조 3% · 전자관보 12월 공포 없음).
 *  - 핵심 규칙: 확정되지 않은 세율은 자동 적용하지 않는다.
 *      → simulate를 넘기지 않으면 지급일과 관계없이 현행 확정 세율(일반 인적용역 3.3%)을 적용한다.
 *      → 2.2%는 simulate=true(사용자가 체크박스로 선택)일 때만 2027-01-01 이후 지급분에
 *        적용하는 '개정안(미공포) 예상 시뮬레이션'이다.
 *  - 의료보건용역·보험모집인·방문판매원(후원 포함)·음료품 계약배달 판매원은 현행 3.3%이며,
 *    의결된 개정안에서도 3%(+지방 0.3%) 유지
 *  - 기타소득(소득세법 제129조 제1항 제6호 라목): 기타소득금액의 20% (+ 지방소득세 10% = 지급액 기준 8.8%)
 *    · 필요경비 60% 적용 대상(시행령 제87조 제1호의2 — 원고료, 일시적 강연료·인적용역 대가 등):
 *      기타소득금액 = 지급액 × 40%. 기타소득금액이 건별 50,000원 이하(지급액 125,000원 이하)이면
 *      과세최저한으로 0원 (소득세법 제84조 제3호). 지급액 125,001원부터 과세.
 *    · 필요경비 60% 미적용 기타소득: 기타소득금액 = 지급액. 지급액 50,000원 이하 0원,
 *      지급액 50,010원부터 22%(소득세 20% + 지방소득세 2%) 과세.
 *  - 세액은 소득세·지방소득세를 각각 10원 미만 절사 (국고금 관리법 제47조, 지방세법 제103조의13)
 *  - 세금계산서 부가가치세는 공급가액의 10%를 원 미만 절사해 청구 (부가가치세법 제30조, 실무 관행)
 *  - 인적용역 사업소득은 소득세법 제86조 제1호·시행령 제149조의3에 따라 소액부징수(1,000원 미만)
 *    대상에서 제외(2024-07-01 지급분부터) → 1,000원 미만도 원천징수
 *  - 신고기한 보정: 국세기본법 제5조(토·일, 공휴일·대체공휴일, 노동절 → 다음 날) — 2026·2027년
 *    월력요항 공휴일·대체공휴일을 반영하고, 임시공휴일은 반영하지 않았다.
 *  - v1.2.1: settlement_rev1의 과세최저한 0원 구간 역산 바로 처리(reverseGross)를 병합.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SettlementCalc = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 국회 의결 개정안(미공포)의 예정 시행일. 기본 계산에는 적용하지 않는다.
  var EFFECTIVE_DATE = '2027-01-01';
  // 소득세법 제84조 제3호(기타소득의 과세최저한): 그 밖의 기타소득금액이 건별로 5만원 이하이면 과세하지 않는다.
  var OTHER_INCOME_EXEMPT_LIMIT = 50000;   // 기타소득금액 기준 (건별 50,000원 이하)
  var OTHER_INCOME_EXPENSE_PCT = 40;       // 필요경비 60% 공제 후 기타소득금액 비율 (시행령 제87조 제1호의2)
  var OTHER_INCOME_EXEMPT_GROSS = 125000;  // 위 기준의 지급액 환산 (50,000 ÷ 40%)
  var MAX_AMOUNT = 10000000000000;         // 10조 원 (안전 한도)

  var INCOME_TYPES = [
    { id: 'business_general', short: '일반 사업소득', label: '일반 인적용역 사업소득 (프리랜서·강사·작가·디자이너·개발자·배달 등)' },
    { id: 'business_medical', short: '의료보건용역', label: '의료보건용역 (2027년에도 3.3% 유지)' },
    { id: 'business_insurance', short: '3.3% 유지 직종', label: '보험모집인·방문판매원·음료품 계약배달 (2027년에도 3.3% 유지)' },
    { id: 'other_income', short: '기타소득', label: '기타소득 · 일시 강연료·원고료 등 필요경비 60% 적용 (8.8%, 지급액 125,000원 이하 0원)' },
    { id: 'other_income_no_expense', short: '기타소득(경비없음)', label: '기타소득 · 필요경비 미적용 사례금 등 (22%, 지급액 50,000원 이하 0원)' },
    { id: 'tax_invoice', short: '세금계산서', label: '세금계산서 발행 과세사업자 (원천징수 없음, 부가세 10%)' },
    { id: 'foreign_athlete', short: '외국인 선수', label: '외국인 직업운동가 (프로스포츠구단 계약, 22%)' }
  ];

  // 국세기본법 제5조: 토·일, 공휴일·대체공휴일, 노동절(05-01)이면 다음 날을 기한으로 한다.
  var FIXED_HOLIDAYS = ['01-01', '03-01', '05-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25'];
  // 2026·2027년 월력요항(공휴일·대체공휴일·설/추석/부처님오신날·제헌절·지방선거일) 추가분
  var YEAR_HOLIDAYS = {
    '2026': ['02-16', '02-17', '02-18', '03-02', '05-24', '05-25', '06-03', '07-17', '08-17', '09-24', '09-25', '09-26', '10-05'],
    '2027': ['02-06', '02-07', '02-08', '02-09', '05-03', '05-13', '07-17', '07-19', '08-16', '09-14', '09-15', '09-16', '10-04', '10-11', '12-27']
  };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function isValidDateString(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = parseInt(s.slice(0, 4), 10);
    var m = parseInt(s.slice(5, 7), 10);
    var d = parseInt(s.slice(8, 10), 10);
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  function typeInfo(typeId) {
    for (var i = 0; i < INCOME_TYPES.length; i++) {
      if (INCOME_TYPES[i].id === typeId) return INCOME_TYPES[i];
    }
    return null;
  }

  // 의결된 개정안(미공포)의 예정 시행일(2027-01-01) 이후인지. 시뮬레이션에서만 쓴다.
  function is2027Rate(dateStr) {
    return isValidDateString(dateStr) && dateStr >= EFFECTIVE_DATE;
  }

  /**
   * 지급일과 소득구분으로 적용 세율을 돌려줍니다.
   * simulate가 참일 때만 2027-01-01 이후 일반 인적용역에 개정안(미공포) 예상 2.2%를 적용합니다.
   * 기본값(simulate 없음/거짓)은 2026-12-20 현재 공포된 현행 세율(3.3%)입니다.
   */
  function ratesFor(typeId, dateStr, simulate) {
    if (!typeInfo(typeId)) throw new Error('알 수 없는 소득구분입니다: ' + typeId);
    if (!isValidDateString(dateStr)) throw new Error('지급일 형식이 올바르지 않습니다: ' + dateStr);
    var sim = !!simulate;
    var after = dateStr >= EFFECTIVE_DATE;

    if (typeId === 'business_general') {
      if (sim && after) {
        return {
          incomeRatePct: 2, localOfIncomePct: 10, effectivePct: 2.2, band: '2027-sim', simulated: true,
          headline: '개정안(미공포) 예상 시뮬레이션 · 소득세 2% + 지방소득세 0.2%',
          note: '2026-12-02 국회 본회의를 통과한 개정안(의안번호 2223414)을 전제로 한 예상치입니다. 2026-12-20 현재 공포 전이어서 법적 효력이 없으며, 실제 원천징수는 현행 확정 3.3%입니다.'
        };
      }
      return {
        incomeRatePct: 3, localOfIncomePct: 10, effectivePct: 3.3, band: 'current', simulated: false,
        headline: '현행 확정 세율 · 소득세 3% + 지방소득세 0.3%',
        note: after
          ? '2027-01-01 이후 지급분의 2.2% 인하 개정안은 2026-12-20 현재 공포 전이므로 자동 적용하지 않고 현행 확정 세율 3.3%로 계산합니다. 개정안 예상치는 체크박스로 켜서 비교할 수 있습니다.'
          : '2026-12-20 현재 공포된 소득세법(제129조 제1항 제3호) 기준 3.3%입니다. 2027년 1월 1일 이후 지급분의 2.2% 인하 개정안은 아직 공포 전입니다.'
      };
    }

    if (typeId === 'business_medical' || typeId === 'business_insurance') {
      return {
        incomeRatePct: 3, localOfIncomePct: 10, effectivePct: 3.3, band: after ? '2027-keep' : 'current', simulated: false,
        headline: '3.3% 유지 직종 · 소득세 3% + 지방소득세 0.3%',
        note: '의료보건용역, 보험모집인, 방문판매원·후원방문판매원, 음료품 계약배달 판매원은 현행 3.3%이며, 국회를 통과한 개정안(미공포)에서도 3% 유지로 되어 있습니다.'
      };
    }

    if (typeId === 'other_income') {
      return {
        incomeRatePct: 20, localOfIncomePct: 10, effectivePct: 8.8, band: 'always', other: true, expensePct: 40, simulated: false,
        headline: '기타소득 · 필요경비 60% 공제 후 소득세 20% + 지방소득세 2%',
        note: '기타소득금액(지급액의 40%)이 50,000원 이하, 즉 지급액 125,000원 이하이면 과세최저한(소득세법 제84조 제3호)으로 소득세를 떼지 않습니다. 지급액 125,001원부터 과세합니다. (필요경비 60%: 시행령 제87조 제1호의2)'
      };
    }

    if (typeId === 'other_income_no_expense') {
      return {
        incomeRatePct: 20, localOfIncomePct: 10, effectivePct: 22, band: 'always', other: true, expensePct: 100, simulated: false,
        headline: '기타소득(필요경비 미적용) · 소득세 20% + 지방소득세 2%',
        note: '필요경비 60%가 적용되지 않는 기타소득은 지급액 전액이 기타소득금액입니다. 기타소득금액 50,000원 이하(지급액 50,000원 이하)이면 과세최저한(소득세법 제84조 제3호)으로 0원, 지급액 50,010원부터 과세합니다.'
      };
    }

    if (typeId === 'tax_invoice') {
      return {
        incomeRatePct: 0, localOfIncomePct: 0, effectivePct: 0, band: 'always', vatPct: 10, simulated: false,
        headline: '세금계산서 발행 · 원천징수 없음 · 부가세 10%',
        note: '부가가치세 과세사업자가 세금계산서를 발행하는 거래는 원천징수 대상이 아닙니다.'
      };
    }

    // foreign_athlete
    return {
      incomeRatePct: 20, localOfIncomePct: 10, effectivePct: 22, band: 'always', simulated: false,
      headline: '외국인 직업운동가 · 소득세 20% + 지방소득세 2%',
      note: '프로스포츠구단과 계약한 외국인 직업운동가 소득입니다.'
    };
  }

  /**
   * amount(원) × pct(%)를 10원 미만 절사해 돌려줍니다. 정수 연산으로 부동소수 오차를 피합니다.
   * floor(amount * pct / 100 / 10) * 10  ==  floor(amount * pct / 1000) * 10
   */
  function taxFloor10(amount, pct) {
    return Math.floor(amount * pct / 1000) * 10;
  }

  function validateGross(gross) {
    var n = Number(gross);
    if (typeof gross === 'string' && gross.trim() === '') throw new Error('지급액을 입력해 주세요.');
    if (!isFinite(n) || Math.floor(n) !== n) throw new Error('지급액은 원 단위 정수로 입력해 주세요.');
    if (n < 0) throw new Error('지급액은 0원 이상이어야 합니다.');
    if (n > MAX_AMOUNT) throw new Error('지급액이 너무 큽니다. (최대 10조 원)');
    return n;
  }

  /**
   * 핵심 계산. compare/scenarios는 넣지 않습니다.
   */
  function coreCalc(gross, typeId, dateStr, simulate) {
    var g = validateGross(gross);
    var rates = ratesFor(typeId, dateStr, simulate);
    var meta = typeInfo(typeId);
    var result = {
      gross: g,
      typeId: typeId,
      typeShort: meta.short,
      typeLabel: meta.label,
      date: dateStr,
      rates: rates,
      effectivePct: rates.effectivePct,
      simulated: !!rates.simulated,
      otherIncomeAmount: null,
      exempt: false,
      exemptReason: '',
      incomeTax: 0,
      localIncomeTax: 0,
      withholdingTotal: 0,
      vat: 0,
      totalBilled: g,
      netPayment: g
    };

    if (typeId === 'tax_invoice') {
      result.vat = Math.floor(g * (rates.vatPct || 10) / 100);
      result.totalBilled = g + result.vat;
      result.netPayment = result.totalBilled;
      return result;
    }

    if (typeId === 'other_income' || typeId === 'other_income_no_expense') {
      var isExpense60 = (typeId === 'other_income');
      result.otherIncomeAmount = isExpense60 ? Math.floor(g * OTHER_INCOME_EXPENSE_PCT / 100) : g;
      result.otherIncomeExemptGrossLimit = isExpense60 ? OTHER_INCOME_EXEMPT_GROSS : OTHER_INCOME_EXEMPT_LIMIT;
      // 과세최저한(제84조 제3호): 기타소득금액이 건별 50,000원 이하이면 과세하지 않는다.
      // 60% 필요경비 대상은 지급액×40%(원 미만 절사 전)이 50,000원을 넘는지로 판단 → 지급액 125,000원까지 0원, 125,001원부터 과세.
      var isExempt = isExpense60
        ? (g * OTHER_INCOME_EXPENSE_PCT <= OTHER_INCOME_EXEMPT_LIMIT * 100)
        : (g <= OTHER_INCOME_EXEMPT_LIMIT);
      if (isExempt) {
        result.exempt = true;
        result.exemptReason = '기타소득금액 ' + formatWon(result.otherIncomeAmount) + '원(50,000원 이하)으로 과세최저한(소득세법 제84조 제3호)에 해당해 소득세를 떼지 않습니다.';
        return result;
      }
      result.incomeTax = taxFloor10(result.otherIncomeAmount, rates.incomeRatePct);
      result.localIncomeTax = taxFloor10(result.incomeTax, rates.localOfIncomePct);
      result.withholdingTotal = result.incomeTax + result.localIncomeTax;
      result.netPayment = g - result.withholdingTotal;
      return result;
    }

    result.incomeTax = taxFloor10(g, rates.incomeRatePct);
    result.localIncomeTax = taxFloor10(result.incomeTax, rates.localOfIncomePct);
    result.withholdingTotal = result.incomeTax + result.localIncomeTax;
    result.netPayment = g - result.withholdingTotal;
    return result;
  }

  /**
   * 대외용 계산 함수. 일반 사업소득이면
   * '현행 확정 3.3%'와 '개정안(미공포) 예상 2.2%' 비교 시나리오를 함께 돌려줍니다.
   */
  function calculate(gross, typeId, dateStr, simulate) {
    var out = coreCalc(gross, typeId, dateStr, simulate);
    if (typeId === 'business_general') {
      var r33 = coreCalc(out.gross, typeId, '2026-12-31', false); // 현행 확정 3.3%
      var r22 = coreCalc(out.gross, typeId, '2027-01-01', true);  // 개정안(미공포) 예상 2.2%
      out.scenarios = {
        r33: { incomeTax: r33.incomeTax, localIncomeTax: r33.localIncomeTax, withholdingTotal: r33.withholdingTotal, netPayment: r33.netPayment },
        r22: { incomeTax: r22.incomeTax, localIncomeTax: r22.localIncomeTax, withholdingTotal: r22.withholdingTotal, netPayment: r22.netPayment },
        gainIfPaidIn2027: r22.netPayment - r33.netPayment,
        withholdingCutIfPaidIn2027: r33.withholdingTotal - r22.withholdingTotal,
        r33Label: '현행 확정 3.3%',
        r22Label: '개정안(미공포) 예상 2.2%'
      };
    }
    return out;
  }

  /**
   * 목표 실수령액(세후)을 받기 위한 최소 지급액(세전)을 이분 탐색으로 찾습니다.
   * 10원 절사가 반영된 실제 함수 netPayment(gross) 기준으로 "이상"이 되는 가장 작은 금액입니다.
   */
  function reverseGross(targetNet, typeId, dateStr, simulate) {
    var t = Number(targetNet);
    if (typeof targetNet === 'string' && targetNet.trim() === '') throw new Error('받고 싶은 실수령액을 입력해 주세요.');
    if (!isFinite(t) || Math.floor(t) !== t || t <= 0) throw new Error('목표 실수령액은 1원 이상의 정수로 입력해 주세요.');
    if (t > MAX_AMOUNT) throw new Error('금액이 너무 큽니다.');
    ratesFor(typeId, dateStr, simulate); // 검증

    // 과세최저한으로 세금이 0원인 구간(목표 실수령액이 과세최저한 이하)이면 지급액 = 목표 실수령액이 최소 해입니다.
    // (settlement_rev1 반영: 과세최저한 경계 아래에서 이분 탐색을 생략)
    if (typeId === 'other_income' && t * OTHER_INCOME_EXPENSE_PCT <= OTHER_INCOME_EXEMPT_LIMIT * 100) {
      return { gross: t, result: calculate(t, typeId, dateStr, simulate), targetNet: t };
    }
    if (typeId === 'other_income_no_expense' && t <= OTHER_INCOME_EXEMPT_LIMIT) {
      return { gross: t, result: calculate(t, typeId, dateStr, simulate), targetNet: t };
    }

    // 세금계산서 거래는 부가세가 더해져 실수령(청구 총액)이 공급가액보다 크므로 탐색 하한을 낮춥니다.
    var lo = (typeId === 'tax_invoice') ? Math.max(1, Math.floor(t / 1.2)) : t;
    var hi = Math.ceil(t * 1.5) + 1000;
    var guard = 0;
    while (coreCalc(hi, typeId, dateStr, simulate).netPayment < t && guard < 60) {
      hi = Math.ceil(hi * 1.2) + 1000;
      guard++;
    }
    while (lo < hi) {
      var mid = Math.floor((lo + hi) / 2);
      if (coreCalc(mid, typeId, dateStr, simulate).netPayment >= t) hi = mid;
      else lo = mid + 1;
    }
    var res = calculate(lo, typeId, dateStr, simulate);
    return { gross: lo, result: res, targetNet: t };
  }

  // ---------- 날짜·기한 ----------

  function parseISO(dateStr) {
    if (!isValidDateString(dateStr)) throw new Error('날짜 형식이 올바르지 않습니다: ' + dateStr);
    return {
      y: parseInt(dateStr.slice(0, 4), 10),
      m: parseInt(dateStr.slice(5, 7), 10),
      d: parseInt(dateStr.slice(8, 10), 10)
    };
  }

  function toISO(y, m, d) { return y + '-' + pad2(m) + '-' + pad2(d); }

  function isNonBusinessDay(dt) {
    var day = dt.getUTCDay();
    if (day === 0 || day === 6) return true;
    var md = pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
    if (FIXED_HOLIDAYS.indexOf(md) !== -1) return true;
    var extra = YEAR_HOLIDAYS[String(dt.getUTCFullYear())] || [];
    return extra.indexOf(md) !== -1;
  }

  function shiftToBusinessDay(y, m, d) {
    var dt = new Date(Date.UTC(y, m - 1, d));
    var guard = 0;
    while (isNonBusinessDay(dt) && guard < 20) {
      dt.setUTCDate(dt.getUTCDate() + 1);
      guard++;
    }
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
  }

  function addDaysISO(dateStr, days) {
    var p = parseISO(dateStr);
    var dt = new Date(Date.UTC(p.y, p.m - 1, p.d + days));
    return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }

  /**
   * 원천세 신고·납부 기한(지급한 달의 다음 달 10일)과
   * 간이지급명세서(사업소득) 제출 기한(다음 달 말일)을 돌려줍니다.
   * 토·일, 공휴일·대체공휴일, 노동절이면 다음 평일로 보정합니다.
   * (2026·2027년 월력요항 반영, 임시공휴일 미반영)
   */
  function settlementDeadlines(paymentDate) {
    var p = parseISO(paymentDate);
    var ny = p.y, nm = p.m + 1;
    if (nm > 12) { nm = 1; ny++; }
    var report = shiftToBusinessDay(ny, nm, 10);
    var lastDay = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
    var statement = shiftToBusinessDay(ny, nm, lastDay);
    return {
      reportDeadline: toISO(report.y, report.m, report.d),
      statementDeadline: toISO(statement.y, statement.m, statement.d),
      note: '원천세 신고·납부는 다음 달 10일, 간이지급명세서(사업소득)는 다음 달 말일이 법정 기한입니다. 주말·공휴일·대체공휴일·노동절(2026·2027년 월력요항 기준)은 다음 평일로 보정했으며, 임시공휴일은 반영하지 않았습니다. 기타소득 중 간이지급명세서(기타소득) 대상은 소득세법 제21조 제1항 제19호(일시적 강연료·자문료 등)이고, 원고료·사례금 등은 지급명세서 대상입니다. 홈택스 안내를 확인하세요.'
    };
  }

  function dueDateFor(gross, typeId, paymentDate) {
    if (typeId === 'tax_invoice') {
      return { reportDeadline: '', statementDeadline: '', note: '세금계산서 발행 거래는 원천세 신고 대상이 아닙니다.' };
    }
    return settlementDeadlines(paymentDate);
  }

  // ---------- 정산일지 ----------

  function normalizeRow(row) {
    if (!row || typeof row !== 'object') throw new Error('행 데이터가 올바르지 않습니다.');
    var date = row.date;
    if (!isValidDateString(date)) throw new Error('지급일 형식이 올바르지 않습니다: ' + date);
    var typeId = row.typeId;
    if (!typeInfo(typeId)) throw new Error('알 수 없는 소득구분입니다: ' + typeId);
    var gross = validateGross(row.gross);
    var client = String(row.client == null ? '' : row.client).slice(0, 80);
    var desc = String(row.desc == null ? '' : row.desc).slice(0, 120);
    return {
      id: String(row.id == null ? '' : row.id).slice(0, 64) || ('row-' + date + '-' + gross),
      date: date,
      client: client,
      desc: desc,
      typeId: typeId,
      gross: gross
    };
  }

  // 이 행에 적용된 세율의 근거를 짧은 말로 돌려줍니다.
  function basisLabel(r) {
    if (r.typeId === 'business_general') return r.simulated ? '개정안(미공포) 예상 2.2%' : '현행 확정 3.3%';
    if (r.typeId === 'business_medical' || r.typeId === 'business_insurance') return '현행 확정 3.3%';
    if (r.typeId === 'other_income') return '현행 8.8%';
    if (r.typeId === 'other_income_no_expense') return '현행 22%(경비없음)';
    if (r.typeId === 'tax_invoice') return '세금계산서(원천징수 없음)';
    return '현행 22%';
  }

  function ledgerRow(row, simulate) {
    var r = normalizeRow(row);
    var c = calculate(r.gross, r.typeId, r.date, simulate);
    var dl = dueDateFor(r.gross, r.typeId, r.date);
    return {
      id: r.id, date: r.date, client: r.client, desc: r.desc, typeId: r.typeId,
      typeShort: typeInfo(r.typeId).short, gross: r.gross,
      effectivePct: c.effectivePct,
      simulated: c.simulated,
      incomeTax: c.incomeTax,
      localIncomeTax: c.localIncomeTax,
      withholdingTotal: c.withholdingTotal,
      vat: c.vat,
      totalBilled: c.totalBilled,
      netPayment: c.netPayment,
      band: c.rates.band,
      exempt: c.exempt,
      rateBasis: basisLabel(c),
      reportDeadline: dl.reportDeadline,
      statementDeadline: dl.statementDeadline
    };
  }

  function emptySummary() {
    return {
      count: 0, totalGross: 0, totalIncomeTax: 0, totalLocalIncomeTax: 0,
      totalWithholding: 0, totalVat: 0, totalNet: 0, totalBilled: 0
    };
  }

  function addToSummary(s, r) {
    s.count += 1;
    s.totalGross += r.gross;
    s.totalIncomeTax += r.incomeTax;
    s.totalLocalIncomeTax += r.localIncomeTax;
    s.totalWithholding += r.withholdingTotal;
    s.totalVat += r.vat;
    s.totalNet += r.netPayment;
    s.totalBilled += r.totalBilled;
  }

  /**
   * 정산일지 요약: 전체 / 지급연도(2026·2027) / 소득구분 / 지급월(신고기한 포함)
   */
  function summarizeRows(rows, simulate) {
    if (!Array.isArray(rows)) rows = [];
    var total = emptySummary();
    var byPeriod = { '2026': emptySummary(), '2027': emptySummary(), 'always': emptySummary() };
    var byType = {};
    var byMonthMap = {};
    var computed = [];

    for (var i = 0; i < rows.length; i++) {
      var r = ledgerRow(rows[i], simulate);
      computed.push(r);
      addToSummary(total, r);

      var periodKey = (r.date >= EFFECTIVE_DATE) ? '2027' : '2026';
      addToSummary(byPeriod[periodKey], r);
      if (r.band === 'always' || r.band === '2027-keep') addToSummary(byPeriod.always, r);

      if (!byType[r.typeId]) byType[r.typeId] = { typeId: r.typeId, typeShort: r.typeShort, summary: emptySummary() };
      addToSummary(byType[r.typeId].summary, r);

      var ym = r.date.slice(0, 7);
      if (!byMonthMap[ym]) {
        byMonthMap[ym] = { month: ym, summary: emptySummary(), reportDeadline: '', statementDeadline: '', hasWithholding: false };
      }
      var mrec = byMonthMap[ym];
      addToSummary(mrec.summary, r);
      if (r.typeId !== 'tax_invoice') {
        if (!mrec.hasWithholding) {
          var dl = dueDateFor(0, r.typeId, r.date);
          mrec.reportDeadline = dl.reportDeadline;
          mrec.statementDeadline = dl.statementDeadline;
          mrec.hasWithholding = true;
        }
      }
    }

    var months = Object.keys(byMonthMap).sort().map(function (k) { return byMonthMap[k]; });
    var types = Object.keys(byType).map(function (k) { return byType[k]; });

    return { total: total, byPeriod: byPeriod, byType: types, byMonth: months, rows: computed };
  }

  // ---------- CSV·가져오기 ----------

  function csvEscape(value) {
    var s = String(value == null ? '' : value);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  var CSV_HEADERS = ['지급일', '거래처', '내용', '소득구분', '지급액(원)', '소득세(원)', '지방소득세(원)', '원천징수_합계(원)', '실수령액(원)', '원천세_신고기한', '세율기준'];

  function toCsv(rows, simulate) {
    var lines = [CSV_HEADERS.map(csvEscape).join(',')];
    var list = Array.isArray(rows) ? rows : [];
    for (var i = 0; i < list.length; i++) {
      var r = ledgerRow(list[i], simulate);
      lines.push([
        r.date, r.client, r.desc, r.typeShort, r.gross, r.incomeTax, r.localIncomeTax,
        r.withholdingTotal, r.netPayment, r.reportDeadline, r.rateBasis
      ].map(csvEscape).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  function parseLedger(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('JSON 파일을 읽을 수 없습니다.'); }
    var arr = Array.isArray(data) ? data : (data && Array.isArray(data.rows) ? data.rows : null);
    if (!arr) throw new Error('정산일지 JSON 형식이 아닙니다. (배열 또는 {rows:[...]})');
    if (arr.length > 5000) throw new Error('한 번에 불러올 수 있는 행은 5,000건까지입니다.');
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      var r = normalizeRow(arr[i]);
      out.push(r);
    }
    return out;
  }

  // ---------- 표시 도우미 ----------

  function formatWon(n) {
    var x = Number(n);
    if (!isFinite(x)) return '0';
    var neg = x < 0;
    var s = String(Math.round(Math.abs(x)));
    var out = '';
    while (s.length > 3) {
      out = ',' + s.slice(-3) + out;
      s = s.slice(0, -3);
    }
    out = s + out;
    return (neg ? '-' : '') + out;
  }

  function formatWonUnit(n) { return formatWon(n) + '원'; }

  function formatDateKo(dateStr) {
    if (!isValidDateString(dateStr)) return dateStr;
    return dateStr.slice(0, 4) + '년 ' + parseInt(dateStr.slice(5, 7), 10) + '월 ' + parseInt(dateStr.slice(8, 10), 10) + '일';
  }

  function formatDateDot(dateStr) {
    if (!isValidDateString(dateStr)) return dateStr;
    return dateStr.replace(/-/g, '.');
  }

  function invoiceNumber(dateStr, seq) {
    var y = isValidDateString(dateStr) ? dateStr.slice(0, 4) : '2026';
    var n = Math.max(1, Math.floor(Number(seq) || 1));
    var s = String(n);
    while (s.length < 3) s = '0' + s;
    return 'INV-' + y + '-' + s;
  }

  function defaultDueDate(issueDate, netDays) {
    var days = Number(netDays);
    if (!isFinite(days) || days < 0) days = 30;
    return addDaysISO(issueDate, Math.floor(days));
  }

  function paymentDateToday(now) {
    var d = now ? new Date(now) : new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  return {
    EFFECTIVE_DATE: EFFECTIVE_DATE,
    OTHER_INCOME_EXEMPT_LIMIT: OTHER_INCOME_EXEMPT_LIMIT,
    OTHER_INCOME_EXPENSE_PCT: OTHER_INCOME_EXPENSE_PCT,
    OTHER_INCOME_EXEMPT_GROSS: OTHER_INCOME_EXEMPT_GROSS,
    INCOME_TYPES: INCOME_TYPES,
    CSV_HEADERS: CSV_HEADERS,
    isValidDateString: isValidDateString,
    typeInfo: typeInfo,
    is2027Rate: is2027Rate,
    basisLabel: basisLabel,
    ratesFor: ratesFor,
    taxFloor10: taxFloor10,
    calculate: calculate,
    reverseGross: reverseGross,
    parseISO: parseISO,
    addDaysISO: addDaysISO,
    settlementDeadlines: settlementDeadlines,
    dueDateFor: dueDateFor,
    ledgerRow: ledgerRow,
    summarizeRows: summarizeRows,
    toCsv: toCsv,
    parseLedger: parseLedger,
    formatWon: formatWon,
    formatWonUnit: formatWonUnit,
    formatDateKo: formatDateKo,
    formatDateDot: formatDateDot,
    invoiceNumber: invoiceNumber,
    defaultDueDate: defaultDueDate,
    paymentDateToday: paymentDateToday
  };
}));
