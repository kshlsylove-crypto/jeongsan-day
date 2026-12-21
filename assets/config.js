/* 정산하는 날 — 사이트 설정 (배포 전 링크·문구를 여기서 바꿉니다) */
window.SITE_CONFIG = {
  brand: '정산하는 날',
  version: '1.2.2',
  updatedAt: '2026-12-21',
  // 2026-12-20 법적 상태: 소득세법 일부개정법률안(의안번호 2223414)은 국회 의결·정부 이송 후 공포 전.
  // 기본 계산은 현행 확정 세율(일반 인적용역 3.3%)이며, 2.2%는 사용자가 체크박스로 켜는 예상 시뮬레이션에서만 적용합니다.
  legalStatus: 'unpromulgated',
  // 판매 링크가 준비되면 url에 판매 페이지 주소를 넣으세요. 비어 있으면 "출시 준비 중"으로 표시됩니다.
  // 2026-12-21 현재: 판매 페이지 준비 중이라 url 비움(비어 있으면 "출시 준비 중"으로 표시).
  // url을 채우면 app.js가 카드별 UTM 파라미터(utm_source=jeongsan-day&utm_medium=upsell&utm_campaign=upsell_<카드>&utm_content=<카드>)를 자동으로 붙입니다.
  upsell: {
    asset1: {
      title: '엑셀 자동화 인보이스 템플릿',
      desc: '거래처·품목 관리, 인보이스 번호 자동, 미수금 요약까지 한 파일에 (자산 1호)',
      badge: '출시 준비 중',
      url: ''
    },
    asset2: {
      title: '매출·미수금·현금흐름 대시보드',
      desc: '거래처별 미수금·연체 경고·월별 현금흐름을 자동 집계 (자산 2호)',
      badge: '출시 준비 중',
      url: ''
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
