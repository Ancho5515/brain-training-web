import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';

const base = process.env.BRAIN_BROWSER_TEST_URL;
assert.ok(base, '请设置隔离测试实例的 BRAIN_BROWSER_TEST_URL');

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
});
after(async () => { await browser?.close(); });

const gameUrl = `${base}/#/game/4?level=1`;
const difficulty = page => page.getByLabel('训练难度');
const roundTrack = page => page.locator('.round-track');
const chooseShape = page => page.locator('.answer-grid .choice').first().click();
const nextRound = page => page.getByRole('button', { name: '下一回合 →' }).click();
const records = page => page.getByRole('button', { name: '训练记录', exact: true }).click();
const savedCount = page => page.evaluate(async () => (await (await fetch('/api/records')).json()).records.length);

async function createAccount(page, name = '训练回归') {
  await page.locator('.account-button').click();
  await page.getByRole('button', { name: '创建新账号' }).click();
  await page.getByLabel('账号名称').fill(name);
  await page.getByLabel('密码', { exact: true }).fill('Training-Test-2548');
  await page.getByRole('button', { name: '创建并登录' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function withAccount(run, options, name) {
  const context = await browser.newContext(options);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(base);
    await createAccount(page, name);
    await run(page, context);
  } finally {
    await context.close();
  }
}

async function finishExercise(page) {
  for (let round = 0; round < 3; round++) {
    await chooseShape(page);
    if (round < 2) await nextRound(page);
  }
}

async function activate(page) {
  await page.bringToFront();
  const resume = page.getByRole('button', { name: '重新开始当前回合' });
  if (await resume.isVisible()) await resume.click();
}

const saveExercise = page => page.getByRole('button', { name: '保存本局训练', exact: true }).click();
const phone = { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true };

test('从目录回到同一局时保留未提交难度和已完成回合', async () => withAccount(async (page, context) => {
  await page.goto(gameUrl);
  await difficulty(page).selectOption('5');
  await chooseShape(page);
  await nextRound(page);
  await expect(roundTrack(page)).toHaveAttribute('aria-label', '第2回合');
  await page.getByRole('button', { name: '返回全部游戏' }).click();
  await page.locator('[data-game-id="4"] a').click();
  await expect(difficulty(page)).toHaveValue('5');
  await expect(roundTrack(page)).toHaveAttribute('aria-label', '第2回合');
  await page.reload();
  await expect(roundTrack(page)).toHaveAttribute('aria-label', '第2回合');

  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(base);
  await reopened.locator('[data-game-id="4"] a').click();
  await expect(difficulty(reopened)).toHaveValue('5');
  await expect(roundTrack(reopened)).toHaveAttribute('aria-label', '第2回合');
}));

test('取消切换难度后仍能保存已完成的整局', async () => withAccount(async page => {
  await page.goto(gameUrl);
  await finishExercise(page);
  page.once('dialog', dialog => dialog.dismiss());
  await difficulty(page).selectOption('2');
  await expect(difficulty(page)).toHaveValue('1');

  await page.reload();
  await expect(roundTrack(page)).toHaveAttribute('aria-label', '第3回合');
  await saveExercise(page);
  await expect(page.getByText('已保存到主机', { exact: true })).toBeVisible();
  assert.equal(await savedCount(page), 1);

  await page.getByRole('button', { name: '再练一局', exact: true }).click();
  await chooseShape(page);
  await nextRound(page);
  page.once('dialog', dialog => dialog.accept());
  await difficulty(page).selectOption('2');
  await expect(difficulty(page)).toHaveValue('2');
  await expect(roundTrack(page)).toHaveAttribute('aria-label', '第1回合');
}));

test('旧难度链接打开时保留已完成的草稿', async () => withAccount(async page => {
  await page.goto(gameUrl);
  await difficulty(page).selectOption('5');
  await finishExercise(page);
  await page.getByRole('button', { name: '返回全部游戏' }).click();
  await page.goto(gameUrl);
  await expect(difficulty(page)).toHaveValue('5');
  await expect(page).toHaveURL(/level=5$/);
  await saveExercise(page);
  await expect(page.getByText('已保存到主机', { exact: true })).toBeVisible();
}));

test('已经打开的目录可以续练另一标签页留下的草稿', async () => withAccount(async (catalog, context) => {
  const card = catalog.locator('[data-game-id="4"] a');
  await expect(card).toHaveAttribute('href', /level=1$/);
  const player = await context.newPage();
  await player.goto(gameUrl);
  await difficulty(player).selectOption('5');
  await chooseShape(player);
  await nextRound(player);
  await expect(roundTrack(player)).toHaveAttribute('aria-label', '第2回合');
  await player.close();

  await expect(card).toHaveAttribute('href', /level=5$/);
  await card.click();
  await expect(roundTrack(catalog)).toHaveAttribute('aria-label', '第2回合');
}));

test('同一账号在两个标签页分别完成的局都能保存', async () => withAccount(async (first, context) => {
  await first.goto(gameUrl);
  await difficulty(first).waitFor();
  const second = await context.newPage();
  await second.goto(gameUrl);
  await difficulty(second).waitFor();

  for (const tab of [first, second]) {
    await activate(tab);
    await finishExercise(tab);
  }
  for (const tab of [first, second]) {
    await activate(tab);
    await saveExercise(tab);
    await expect(tab.getByText('已保存到主机', { exact: true })).toBeVisible();
  }
  assert.equal(await savedCount(first), 2);
}));

test('主机短暂返回 503 后，在同一页面补存训练', async () => withAccount(async page => {
  let available = false;
  await page.route('**/api/records', route => {
    if (route.request().method() === 'POST' && !available) return route.fulfill({ status: 503 });
    return route.continue();
  });
  await page.goto(gameUrl);
  await finishExercise(page);
  await saveExercise(page);
  await expect(page.getByText(/已暂存到此浏览器/)).toBeVisible();
  await records(page);
  assert.equal(await savedCount(page), 0);

  available = true;
  await expect.poll(() => savedCount(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator('.record-row')).toHaveCount(1);
}));

test('保存页都关闭后，已打开的记录页能补存两局', async () => withAccount(async (history, context) => {
  let available = false;
  await context.route('**/api/records', route => {
    if (route.request().method() === 'POST' && !available) return route.fulfill({ status: 503 });
    return route.continue();
  });
  await records(history);
  await expect(history.getByText('从第一局开始')).toBeVisible();
  const players = [];
  for (let i = 0; i < 2; i++) {
    const tab = await context.newPage();
    tab.setDefaultTimeout(5000);
    await tab.goto(gameUrl);
    await difficulty(tab).waitFor();
    players.push(tab);
  }
  for (const tab of players) {
    await activate(tab);
    await finishExercise(tab);
  }
  await Promise.all(players.map(tab => saveExercise(tab)));
  for (const tab of players) {
    await expect(tab.getByText(/已暂存到此浏览器/)).toBeVisible();
    await tab.close();
  }
  await expect(history.getByText('待同步 2 局', { exact: true })).toBeVisible();
  available = true;
  await expect(history.locator('.record-row')).toHaveCount(2, { timeout: 12_000 });
  await expect(history.getByText('待同步 2 局', { exact: true })).toHaveCount(0);
}));

test('训练记录可以手动补存且不会因响应丢失重复记账', async () => withAccount(async page => {
  let retries = 0;
  let available = false;
  await page.route('**/api/records', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    if (retries++ === 0) {
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      return route.abort();
    }
    if (!available) return route.fulfill({ status: 503, headers: { 'Retry-After': '60' } });
    return route.continue();
  });
  await page.goto(gameUrl);
  await finishExercise(page);
  await saveExercise(page);
  await expect(page.getByText(/已暂存到此浏览器/)).toBeVisible();
  await records(page);
  await expect(page.getByText('待同步 1 局', { exact: true })).toBeVisible();
  available = true;
  await page.getByRole('button', { name: '立即同步' }).click();
  await expect(page.getByText('待同步 1 局', { exact: true })).toHaveCount(0);
  assert.equal(await savedCount(page), 1);
}));

test('另一标签页换了账号后，记录页先更新为实际登录账号', async () => withAccount(async (first, context) => {
  const second = await context.newPage();
  await second.goto(base);
  await createAccount(second, '训练复核乙');
  await second.goto(gameUrl);
  await finishExercise(second);
  await saveExercise(second);
  await expect(second.getByText('已保存到主机', { exact: true })).toBeVisible();

  await records(first);
  await expect(first.locator('.account-button')).toContainText('训练复核乙');
  await expect(first.locator('.record-row')).toHaveCount(1);
}));

test('手机开始观察时，路径记忆棋盘完整进入视口', async () => withAccount(async page => {
  await page.goto(`${base}/#/game/6?level=30`);
  await page.getByRole('button', { name: '开始观察', exact: true }).tap();
  const board = page.getByLabel('路径展示');
  await expect(board).toBeVisible();
  const bounds = await board.evaluate(el => {
    const { top, bottom } = el.getBoundingClientRect();
    return { top, bottom, viewport: innerHeight };
  });
  assert.ok(bounds.top >= 0 && bounds.bottom <= bounds.viewport, JSON.stringify(bounds));
}, phone));

for (const [gameId, title, label, width, height] of [
  [7, '数字闪记', '字符记忆画面', 320, 568],
  [7, '数字闪记', '字符记忆画面', 360, 640],
  [8, '位置复原', '位置展示', 320, 568],
  [8, '位置复原', '位置展示', 360, 640],
]) {
  test(`窄屏 ${width}×${height} 开始${title}时完整显示题面`, async () => withAccount(async page => {
    await page.goto(`${base}/#/game/${gameId}?level=30`);
    await page.getByRole('button', { name: '开始观察', exact: true }).tap();
    const board = page.getByLabel(label, { exact: true });
    await expect(board).toBeVisible();
    const bounds = await board.evaluate(element => {
      const scene = element.closest('.game-scene');
      const frame = scene.getBoundingClientRect();
      const viewport = window.visualViewport;
      const tiles = [...element.querySelectorAll('.tile')].map(tile => tile.getBoundingClientRect());
      return {
        tiles: tiles.length,
        visible: tiles.filter(tile => tile.top >= viewport.offsetTop - 1
          && tile.bottom <= viewport.offsetTop + viewport.height + 1
          && tile.left >= frame.left - 1
          && tile.right <= frame.left + scene.clientWidth + 1).length,
      };
    });
    assert.equal(bounds.tiles, gameId === 7 ? 24 : 25);
    assert.equal(bounds.visible, bounds.tiles, JSON.stringify(bounds));
  }, { ...phone, viewport: { width, height } }));
}

for (const [gameId, title, startLabel, inputLabel, activeMs] of [
  [1, '瞬时记忆', '开始闪现', '刚才有几个圆点？', 4000],
  [19, '多目标计数', '开始观察', '目标有几个？', 7000],
  [29, '轨道护航', '开始护航', null, 8500],
]) {
  test(`${title}的回合用时从按下开始起算`, async () => withAccount(async page => {
    await page.clock.install();
    await page.goto(`${base}/#/game/${gameId}?level=1`);
    const start = page.getByRole('button', { name: startLabel, exact: true });
    await expect(start).toBeVisible();
    await page.clock.fastForward(60_000);
    await start.click();
    await page.clock.fastForward(activeMs);
    if (inputLabel) {
      await page.getByLabel(inputLabel, { exact: true }).fill('1');
      await page.getByRole('button', { name: '提交答案', exact: true }).click();
    }
    const summary = await page.locator('.result-panel').getByText(/用时 .* 秒/).innerText();
    const seconds = Number(/用时 ([\d.]+) 秒/.exec(summary)?.[1]);
    assert.ok(seconds >= activeMs / 1000 && seconds < activeMs / 1000 + 4, summary);
  }));
}

test('登录弹窗内循环键盘焦点，关闭后回到入口', async () => withAccount(async page => {
  const entry = page.locator('.account-button');
  await entry.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab']) {
    await page.keyboard.press(key);
    assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(entry).toBeFocused();
}));

test('登录后入口消失时，键盘焦点回到顶部账号按钮', async () => withAccount(async page => {
  await page.getByRole('button', { name: '我的设备', exact: true }).click();
  await page.getByRole('button', { name: '退出当前账号' }).click();
  await expect(page.locator('.account-button')).toContainText('选择账号');
  await records(page);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('main').getByRole('button', { name: '选择账号', exact: true }).press('Enter');
  const password = page.getByLabel('密码', { exact: true });
  await password.fill('Training-Test-2548');
  await password.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.account-button')).toBeFocused();
}));

test('空记录页每次都能返回目录', async () => withAccount(async page => {
  for (let visit = 0; visit < 2; visit++) {
    await records(page);
    await page.getByText('去挑一款游戏', { exact: true }).click();
    await expect(page.locator('.game-card')).toHaveCount(40);
  }
}));

test('训练记录读取失败可在原页重试', async () => withAccount(async page => {
  let available = false;
  await page.route(url => url.pathname === '/api/records' && url.searchParams.has('accountId'), route =>
    available ? route.continue() : route.fulfill({ status: 503, json: { error: '主机暂时不可用' } }));
  await records(page);
  await expect(page.getByRole('alert')).toContainText('主机暂时不可用');
  await expect(page.getByText('正在读取训练记录…')).toHaveCount(0);

  available = true;
  await page.getByRole('button', { name: '重试读取', exact: true }).click();
  await expect(page.getByText('从第一局开始', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
}));

test('刷新后仍为同一账号时，训练记录的账号错误可手动重试', async () => withAccount(async page => {
  let bootstraps = 0;
  let available = false;
  await page.route('**/api/bootstrap', route => {
    bootstraps++;
    return route.continue();
  });
  await page.route(url => url.pathname === '/api/records' && url.searchParams.has('accountId'), route =>
    available ? route.continue() : route.fulfill({ status: 409, json: { code: 'session_changed', error: '账号状态暂时无法确认' } }));
  await records(page);
  await expect(page.getByRole('alert')).toContainText('账号状态暂时无法确认');
  assert.equal(bootstraps, 1);

  available = true;
  await page.getByRole('button', { name: '重试读取', exact: true }).click();
  await expect(page.getByText('从第一局开始', { exact: true })).toBeVisible();
}));

test('训练记录刷新后留在原页，浏览器可往返设备页', async () => withAccount(async page => {
  const recordHeading = page.getByRole('heading', { name: '一点一点，看见进步' });
  const deviceHeading = page.getByRole('heading', { name: '一个设备，多个小空间' });
  await records(page);
  await expect(recordHeading).toBeVisible();
  await page.reload();
  await expect(recordHeading).toBeVisible();
  await page.getByRole('button', { name: '我的设备', exact: true }).click();
  await expect(deviceHeading).toBeVisible();
  await page.goBack();
  await expect(recordHeading).toBeVisible();
  await page.goForward();
  await expect(deviceHeading).toBeVisible();
}));

for (const reloadGame of [false, true]) {
  test(`从目录末尾的游戏${reloadGame ? '刷新后' : '直接'}返回时保留浏览位置`, async () => withAccount(async page => {
    const card = page.locator('[data-game-id="40"] a');
    await card.scrollIntoViewIfNeeded();
    await card.tap();
    await expect(difficulty(page)).toBeVisible();
    if (reloadGame) {
      await difficulty(page).selectOption('2');
      await page.reload();
      await expect(difficulty(page)).toHaveValue('2');
    }
    await page.getByRole('button', { name: '返回全部游戏' }).tap();
    await expect(card).toBeInViewport({ ratio: 0.5 });
  }, phone));
}

test('手机顶部的长昵称不会撑出横向滚动', async () => withAccount(async page => {
  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  assert.ok(widths.content <= widths.viewport, JSON.stringify(widths));
}, phone, '这是一个用于复核手机界面长昵称显示问题的临时练习账号'));
