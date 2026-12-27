// 엽쌤 앱 기본 점검: 첫 화면·설치/QR 버튼·겹침/가로 넘침·경기 진행·결과 화면까지 확인한다.
// GitHub Actions(.github/workflows/smoke.yml)에서 돌아간다.
// 사용: SMOKE_URL=http://localhost:8080/<저장소>/ node tests/smoke.mjs
import { chromium } from 'playwright';

const url = process.env.SMOKE_URL;
if (!url) throw new Error('SMOKE_URL 이 필요합니다');
const browser = await chromium.launch();
const problems = [];

for (const width of [390, 1280]) {
  const page = await browser.newPage({ viewport: { width, height: 800 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const res = await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(800);
  if (!res || !res.ok()) problems.push(`${width}px: 첫 화면 응답 ${res && res.status()}`);

  const check = await page.evaluate(() => {
    const top = document.querySelector('.ys-top')?.getBoundingClientRect();
    const card = document.querySelector('#setup .card')?.getBoundingClientRect();
    const topOverlap = !!(top && card && top.bottom > card.top + 1 && top.left < card.right && top.right > card.left);
    const setupClipped = [...document.querySelectorAll('.mode .btn, #startBtn, #darkModeBtn, #settingsBtn')].some(
      el => el.getBoundingClientRect().right > innerWidth + 1
    );
    return {
      title: document.title.trim(),
      install: !!document.querySelector('[data-ys-install],.install-btn,#installApp,.install-button')
        || [...document.querySelectorAll('button,a')].some(b => /앱\s?설치|📲/.test(b.textContent)),
      qr: !!document.querySelector('[data-qr],[data-qr-btn],#qrApp,.qr-button')
        || [...document.querySelectorAll('button,a')].some(b => /\bQR\b/i.test(b.textContent)),
      overflow: document.documentElement.scrollWidth - innerWidth,
      topOverlap,
      setupClipped,
    };
  });
  if (!check.title) problems.push(`${width}px: 제목(<title>)이 비어 있음`);
  if (!check.install || !check.qr) problems.push(`${width}px: 📲 설치·📱 QR 버튼이 없음`);
  if (width === 390 && check.overflow > 1) problems.push(`390px: 설정 화면이 옆으로 ${check.overflow}px 넘침`);
  if (width === 390 && check.setupClipped) problems.push('390px: 설정 화면 탭·버튼이 화면 오른쪽 밖으로 잘림');
  if (check.topOverlap) problems.push(`${width}px: 상단 설치/QR 버튼이 설정 카드와 겹침`);

  // 경기 시작 → 세부 설정 시트 · HUD/컨트롤 · 결과 화면 점검
  await page.fill('#raceTitle', '테스트 추첨');
  await page.click('.num-chip[data-num="10"]');
  await page.click('#settingsBtn');
  await page.click('.len[data-len="short"]');
  await page.click('.amt[data-amt="none"]');
  await page.check('#fastFinish');
  await page.click('#settingsDoneBtn');
  await page.click('#startBtn');
  await page.waitForTimeout(400);

  const raceCheck = await page.evaluate(() => {
    const hud = document.querySelector('#hud');
    const btns = [...document.querySelectorAll('#hud .hud-btn')].filter(b => getComputedStyle(b).display !== 'none');
    const clippedBtn = btns.some(b => b.getBoundingClientRect().right > innerWidth + 1);
    const liveCollapsed = document.querySelector('#live')?.classList.contains('collapsed');
    return {
      visible: getComputedStyle(document.querySelector('#game')).display === 'block',
      overflow: document.documentElement.scrollWidth - innerWidth,
      clippedBtn,
      liveCollapsed,
      hasHud: !!hud,
    };
  });
  if (!raceCheck.visible) problems.push(`${width}px: 경기 화면이 열리지 않음`);
  if (raceCheck.overflow > 1) problems.push(`${width}px: 경기 화면이 옆으로 ${raceCheck.overflow}px 넘침`);
  if (raceCheck.clippedBtn) problems.push(`${width}px: 경기 HUD 버튼이 화면 밖으로 잘림`);
  if (width === 390 && !raceCheck.liveCollapsed) problems.push('390px: 모바일에서 실시간 순위표가 기본 접힘 상태가 아님');

  // 볼륨 팝오버 열기/닫기 점검 (화면 밖 잘림 없음)
  await page.click('#volBtn');
  const volBox = await page.locator('#volPop.show').boundingBox();
  if (!volBox || volBox.x < 0 || volBox.x + volBox.width > width + 1) {
    problems.push(`${width}px: 볼륨 팝오버가 화면 밖으로 벗어남`);
  }
  await page.click('#volBtn');

  // 배속 3배 전환 후 일시정지/재개 점검
  await page.click('#speedBtn'); // 2x
  await page.click('#speedBtn'); // 3x
  await page.click('#pauseBtn');
  const pausedOpen = await page.locator('#pauseOverlay.show').isVisible();
  if (!pausedOpen) problems.push(`${width}px: 일시정지 오버레이가 열리지 않음`);
  await page.click('#resumeBtn');

  // 빠른 종료로 결과 화면 도달 확인 (최대 15초 대기)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#result')).display === 'flex', null, { timeout: 15000 });
  if (await page.locator('#skipRevealBtn').isVisible()) await page.click('#skipRevealBtn');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#resultBtns')).display === 'flex', null, { timeout: 5000 });

  const resultCheck = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - innerWidth,
    rows: document.querySelectorAll('#rankTable .ri').length,
    rerunVisible: getComputedStyle(document.querySelector('#rerunRemainingBtn')).display !== 'none',
    titleHasCustom: document.querySelector('#resultTitle')?.textContent.includes('테스트 추첨'),
    photoShown: document.querySelector('#photoFinishBox')?.classList.contains('show'),
    photoSrcOk: (document.querySelector('#photoFinishImg')?.getAttribute('src') || '').startsWith('data:image/jpeg'),
  }));
  if (resultCheck.overflow > 1) problems.push(`${width}px: 결과 화면이 옆으로 ${resultCheck.overflow}px 넘침`);
  if (resultCheck.rows !== 10) problems.push(`${width}px: 결과 순위 행 수 오류 (${resultCheck.rows})`);
  if (!resultCheck.rerunVisible) problems.push(`${width}px: 당첨자 제외 다시하기 버튼이 표시되지 않음`);
  if (!resultCheck.titleHasCustom) problems.push(`${width}px: 사용자 추첨 제목이 결과에 반영되지 않음`);
  if (!resultCheck.photoShown || !resultCheck.photoSrcOk) problems.push(`${width}px: 1위 골인 순간 스냅샷이 표시되지 않음`);

  // 크게 보기(발표 모드) 토글 점검
  await page.click('#presentBtn');
  const presentOn = await page.locator('#result.present').isVisible();
  if (!presentOn) problems.push(`${width}px: 결과 크게 보기(발표 모드)가 활성화되지 않음`);
  await page.click('#presentBtn');

  if (errors.length) problems.push(`${width}px: 화면 오류 ${errors.slice(0, 3).join(' | ')}`);
  await page.close();
}

// 자리뽑기 회귀 점검: 8석(2×4) 2명 거리두기 + 수동 이동 시 직전 자리 자동 갱신 + 실행취소 + 가로 인쇄
{
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { window.__printCalled = 0; window.print = () => { window.__printCalled++; }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.click('.mode .btn[data-mode="seat"]');
  await page.fill('#names', '학생A\n학생B');
  await page.click('#seatEditBtn');
  for (let i = 0; i < 3; i++) await page.click('#seatRowMinus');
  await page.click('#seatColMinus');
  await page.click('#seatSecretRules summary');
  await page.selectOption('#avoidA', '학생A');
  await page.selectOption('#avoidB', '학생B');
  await page.click('#avoidAddBtn');
  await page.click('#seatDoneBtn');
  await page.click('#settingsBtn');
  await page.click('.len[data-len="short"]');
  await page.click('.amt[data-amt="none"]');
  await page.click('#settingsDoneBtn');
  await page.click('#startBtn');
  await page.click('#speedBtn');
  await page.click('#speedBtn');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#result')).display === 'flex', null, { timeout: 20000 });
  if (await page.locator('#skipRevealBtn').isVisible()) await page.click('#skipRevealBtn');
  await page.waitForFunction(() => document.querySelectorAll('#seatResultGrid .seat-desk:not(.empty):not(.void)').length === 2, null, { timeout: 5000 });
  const keys = await page.evaluate(() => [...document.querySelectorAll('#seatResultGrid .seat-desk:not(.empty):not(.void)')].map(el => el.dataset.seatKey));
  const [[r1, c1], [r2, c2]] = keys.map(k => k.split('-').map(Number));
  const areBuddies = r1 === r2 && Math.floor(c1 / 2) === Math.floor(c2 / 2);
  const areAdjacent = Math.abs(r1 - r2) <= 1 && Math.abs(c1 - c2) <= 1;
  if (areBuddies || areAdjacent) {
    problems.push(`자리뽑기 떨어뜨려 앉히기 실패 (8석 2명): ${keys.join(', ')}`);
  }

  // 수동 자리 이동 → 직전 자리 기록 자동 동기화 + 실행 취소(↩ 되돌리기) 점검
  const beforeMove = await page.evaluate(() => {
    const occ = document.querySelector('#seatResultGrid .seat-desk:not(.empty):not(.void)');
    const emp = document.querySelector('#seatResultGrid .seat-desk.empty');
    return { fromKey: occ?.dataset.seatKey, name: occ?.querySelector('.nm')?.textContent.trim(), toKey: emp?.dataset.seatKey };
  });
  await page.click(`#seatResultGrid .seat-desk[data-seat-key="${beforeMove.fromKey}"]`);
  await page.click(`#seatResultGrid .seat-desk[data-seat-key="${beforeMove.toKey}"]`);
  const afterMoveHist = await page.evaluate(() => JSON.parse(localStorage.getItem('runrun_seat_prev_v1') || '{}').seatByName || {});
  if (afterMoveHist[beforeMove.name] !== beforeMove.toKey) {
    problems.push(`자리 수동 이동 후 직전 자리 기록 자동 갱신 실패 (${afterMoveHist[beforeMove.name]} !== ${beforeMove.toKey})`);
  }
  await page.click('#seatSwapUndoBtn');
  const afterUndoHist = await page.evaluate(() => JSON.parse(localStorage.getItem('runrun_seat_prev_v1') || '{}').seatByName || {});
  if (afterUndoHist[beforeMove.name] !== beforeMove.fromKey) {
    problems.push(`자리 이동 되돌리기 후 직전 자리 기록 복구 실패 (${afterUndoHist[beforeMove.name]} !== ${beforeMove.fromKey})`);
  }

  // 자리표 인쇄 가로 방향(@page landscape) 자동 적용 점검
  await page.click('#printBtn');
  const printLandOk = await page.evaluate(() => (document.getElementById('printPageStyle')?.textContent || '').includes('landscape'));
  if (!printLandOk) problems.push('자리표 인쇄 시 가로(@page landscape) 방향 스타일이 적용되지 않음');

  if (errors.length) problems.push(`자리뽑기 회귀 점검 오류: ${errors.slice(0, 3).join(' | ')}`);
  await context.close();
}

// 교실 핵심 기능 회귀 점검: 다크모드 · 동명이인 번호 · 공유 링크 비공개 규칙 보호 · 반별 프리셋 · 백업 영속화 · 모둠/역할 편집 & 접근성
{
  const fs = await import('fs');
  const os = await import('os');
  const path = await import('path');
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.__lastClipText = '';
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (t) => { window.__lastClipText = t; } },
      });
    } catch {}
  });
  await page.goto(url, { waitUntil: 'load' });

  // 1) 다크모드 전환 및 새로고침 유지
  await page.click('#darkModeBtn');
  await page.reload({ waitUntil: 'load' });
  if ((await page.evaluate(() => document.documentElement.getAttribute('data-ui-theme'))) !== 'dark') {
    problems.push('칠판 다크 모드가 새로고침 후 유지되지 않음');
  }

  // 2) 동명이인 자동 번호 붙이기
  await page.fill('#names', '김민준\n이서연\n김민준\n박지후');
  await page.click('#rosterToolsBtn');
  await page.click('#numberDupsBtn');
  const numbered = await page.inputValue('#names');
  if (!numbered.includes('김민준1') || !numbered.includes('김민준2')) {
    problems.push(`동명이인 번호 붙이기 실패: ${numbered}`);
  }

  // 3) 공유 링크 비공개 규칙 보호 (기본 링크 제외 vs 규칙 포함 링크 포함)
  await page.click('.mode .btn[data-mode="team"]');
  await page.fill('#names', '민수\n지영\n철수\n유진');
  await page.fill('#teamCount', '2');
  await page.dispatchEvent('#teamCount', 'change');
  await page.click('#teamRulesDetails summary');
  await page.selectOption('#teamAvoidA', '민수');
  await page.selectOption('#teamAvoidB', '지영');
  await page.click('#teamAvoidAddBtn');
  await page.click('#shareLinkBtn');
  await page.waitForTimeout(100);
  const pubUrl = await page.evaluate(() => window.__lastClipText);
  const decodeHash = u => {
    const h = u.split('#r=')[1] || '';
    const bin = atob(h.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder('utf-8').decode(bytes));
  };
  const pubPayload = decodeHash(pubUrl);
  if (pubPayload.tav) problems.push('기본 공유 링크에 교사용 비공개 모둠 기피 규칙(tav)이 노출됨');

  await page.click('#shareWithRulesBtn');
  await page.waitForTimeout(100);
  const secUrl = await page.evaluate(() => window.__lastClipText);
  const secPayload = decodeHash(secUrl);
  if (!Array.isArray(secPayload.tav) || secPayload.tav.length !== 1) {
    problems.push('규칙 포함 교사 전용 링크에 모둠 기피 규칙(tav)이 포함되지 않음');
  }

  // 4) 반별 프리셋 규칙 분리 + 예측 초기화 + JSON 백업/복원 새로고침 영속화
  await page.click('.mode .btn[data-mode="role"]');
  await page.click('.role-tpl[data-tpl="clean"]');
  await page.click('#predictToggleBtn');
  await page.click('#predictChips .absent-chip:first-child');
  await page.click('#presetAddBtn');
  await page.fill('#presetNameInput', '3학년 1반');
  await page.click('#presetSaveConfirm');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBackupBtn')]);
  const dlPath = await dl.path();
  const backupData = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
  if (backupData.version !== 2 || !backupData.seatConfig || !Array.isArray(backupData.teamAvoids)) {
    problems.push('JSON 백업 v2 스키마(seatConfig/teamAvoids) 누락');
  }
  const tmpBackup = path.join(os.tmpdir(), `runrun_backup_${Date.now()}.json`);
  fs.writeFileSync(tmpBackup, JSON.stringify(backupData), 'utf8');
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load' });
  await page.click('#rosterToolsBtn');
  await page.setInputFiles('#importBackupInput', tmpBackup);
  await page.waitForTimeout(250);
  await page.reload({ waitUntil: 'load' });
  const afterRestore = await page.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('runrun_state_v1') || '{}');
    return { avoids: (st.teamAvoids || []).length, roleHasClean: (st.roleText || '').includes('칠판 닦기') };
  });
  try { fs.unlinkSync(tmpBackup); } catch {}
  if (afterRestore.avoids !== 1 || !afterRestore.roleHasClean) {
    problems.push(`JSON 백업 복원 후 새로고침 영속화 실패: ${JSON.stringify(afterRestore)}`);
  }

  // 5) 모둠 모드: 중첩 버튼 없는 접근성 + 스왑 + 실행취소 + 통계 모달 포커스 복귀
  await page.click('.mode .btn[data-mode="team"]');
  await page.fill('#names', '민수\n지영\n철수\n유진');
  await page.click('#settingsBtn');
  await page.click('.len[data-len="short"]');
  await page.click('.amt[data-amt="none"]');
  await page.click('#settingsDoneBtn');
  await page.click('#startBtn');
  await page.click('#speedBtn');
  await page.click('#speedBtn');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#result')).display === 'flex', null, { timeout: 15000 });
  if (await page.locator('#skipRevealBtn').isVisible()) await page.click('#skipRevealBtn');
  await page.waitForFunction(() => document.querySelectorAll('#teamGrid .team-member').length === 4, null, { timeout: 5000 });
  const a11yCrownOk = await page.evaluate(() => {
    const crown = document.querySelector('#teamGrid .tm-crown');
    return !!crown && crown.tagName === 'BUTTON' && !crown.parentElement.closest('button');
  });
  if (!a11yCrownOk) problems.push('모둠장 👑 버튼이 중첩 없는 독립 <button> 요소가 아님');
  await page.click('#teamGrid .team-box:nth-child(1) .team-member:first-child .tm-pick');
  await page.click('#teamGrid .team-box:nth-child(2) .team-member:first-child .tm-pick');
  const teamUndoShown = await page.locator('#teamUndoBtn').isVisible();
  if (!teamUndoShown) problems.push('모둠 맞교환 후 되돌리기 버튼(#teamUndoBtn)이 표시되지 않음');
  await page.click('#teamUndoBtn');

  // 통계 시트 포커스 이동 및 Esc 복귀 점검
  await page.focus('#openStatsResultBtn');
  await page.click('#openStatsResultBtn');
  const focusInStats = await page.evaluate(() => document.querySelector('#statsSheet').contains(document.activeElement));
  await page.keyboard.press('Escape');
  const focusReturned = await page.evaluate(() => document.activeElement?.id === 'openStatsResultBtn');
  if (!focusInStats || !focusReturned) {
    problems.push(`통계 시트 키보드 포커스 관리 실패 (in:${focusInStats}, ret:${focusReturned})`);
  }

  // 6) 역할 모드: 맞교환 + 실행취소 점검
  await page.click('#backBtn');
  await page.click('.mode .btn[data-mode="role"]');
  await page.click('.role-tpl[data-tpl="clean"]');
  await page.click('#startBtn');
  await page.click('#speedBtn');
  await page.click('#speedBtn');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#result')).display === 'flex', null, { timeout: 15000 });
  if (await page.locator('#skipRevealBtn').isVisible()) await page.click('#skipRevealBtn');
  await page.waitForFunction(() => document.querySelectorAll('#roleResultGrid .role-card').length === 4, null, { timeout: 5000 });
  const rBefore = await page.locator('#roleResultGrid .role-card:first-child .rc-who').textContent();
  await page.click('#roleResultGrid .role-card:nth-child(1)');
  await page.click('#roleResultGrid .role-card:nth-child(2)');
  await page.click('#roleUndoBtn');
  const rAfterUndo = await page.locator('#roleResultGrid .role-card:first-child .rc-who').textContent();
  if (rBefore !== rAfterUndo) problems.push(`역할 맞바꾸기 되돌리기 실패 (${rBefore} !== ${rAfterUndo})`);

  if (errors.length) problems.push(`교실 기능 회귀 점검 오류: ${errors.slice(0, 3).join(' | ')}`);
  await context.close();
}

await browser.close();
if (problems.length) { console.error('점검 실패\n- ' + problems.join('\n- ')); process.exit(1); }
console.log('점검 통과: 설정·경기·결과, 자리/모둠/역할 회귀, 공유 보안, 백업 영속화, 다크모드·접근성, 반응형 레이아웃 확인');

