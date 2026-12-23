/* 정산하는 날 — 사이트 설정 (배포 전 링크·문구를 여기서 바꿉니다) */
window.SITE_CONFIG = {
  brand: '정산하는 날',
  // 2026-12-23: 노르미브 (Normiv) 브랜드 통일 — 상단 로고·푸터에서 공식 홈페이지로 연결합니다.
  brandFamily: '노르미브 (Normiv)',
  brandHome: 'https://kshlsylove-crypto.github.io/normiv/',
  version: '1.2.3',
  updatedAt: '2026-12-23',
  // 2026-12-20 법적 상태: 소득세법 일부개정법률안(의안번호 2223414)은 국회 의결·정부 이송 후 공포 전.
  // 기본 계산은 현행 확정 세율(일반 인적용역 3.3%)이며, 2.2%는 사용자가 체크박스로 켜는 예상 시뮬레이션에서만 적용합니다.
  legalStatus: 'unpromulgated',
  // 2026-12-23(v1.2.3) 판매 링크 연결 — 공개 확인된 판매 URL만 연결했습니다.
  //   asset1 → 크몽 판매중 #958395 「엑셀 인보이스/관리대장 자동화 템플릿 제작」(맞춤 제작 59,000원~)
  //   asset2 → Gumroad 판매중 Revenue, Receivables & Cash Flow Dashboard (영문·US/Global판·USD, $12)
  //   asset4 → 크몽 #962504 심사 중(공개 URL 없음) → url 비움(출시 준비 중)
  // url을 채우면 app.js가 카드별 UTM 파라미터(utm_source=jeongsan-day&utm_medium=upsell&utm_campaign=upsell_<카드>&utm_content=<카드>)를 자동으로 붙입니다.
  upsell: {
    asset1: {
      title: '엑셀 인보이스·관리대장 자동화 템플릿 제작',
      desc: '거래처·품목 관리, 인보이스 번호 자동, 미수금 요약까지 내 업무에 맞춰 제작 (크몽 · 59,000원~)',
      badge: '크몽 판매중',
      url: 'https://kmong.com/gig/958395'
    },
    asset2: {
      title: '매출·미수금·현금흐름 대시보드 (영문·US/Global판)',
      desc: '거래처별 미수금·연체 경고·월별 현금흐름 자동 집계 — 영문·USD 엑셀 템플릿 (Gumroad · $12)',
      badge: 'Gumroad 판매중',
      url: 'https://kshlsylove.gumroad.com/l/revenue-receivables-cashflow-dashboard-us-global'
    },
    asset4: {
      title: '2027 원천징수 2.2% 대응 프리랜서 정산 엑셀 키트',
      desc: '지급 건별 원천징수·월별 신고일정·A4 청구서·종합소득세 참고까지 한 파일에 (자산 4호)',
      badge: '출시 준비 중',
      url: ''
    }
  },
  // 업셀 링크에 붙는 UTM 기본값 (utm_campaign = campaignPrefix + 카드 키, utm_content = 카드 키)
  utm: {
    source: 'jeongsan-day',
    medium: 'upsell',
    campaignPrefix: 'upsell_'
  },
  // ── 방문 통계(선택) ────────────────────────────────────────────────
  // provider와 siteCode를 채우면 그때부터 방문 통계가 켜집니다. 둘 중 하나라도 비면(기본)
  // 어떤 스크립트도 불러오지 않고 어떤 데이터도 전송하지 않습니다.
  //   provider: 'goatcounter' — siteCode = GoatCounter 사이트 코드(예: 사이트 주소 jeongsan-day.goatcounter.com 이면 'jeongsan-day')
  //   provider: 'cloudflare'  — siteCode = Cloudflare Web Analytics 사이트 토큰(beacon token)
  // ※ Cloudflare Pages의 _headers CSP를 적용할 때는, 통계를 켜는 순간 _headers의 script-src·connect-src에 해당 도메인을 추가해야 합니다.
  measurement: {
    provider: '',
    siteCode: ''
  }
};
