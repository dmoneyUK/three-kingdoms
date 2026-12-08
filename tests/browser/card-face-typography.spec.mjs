import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

const globalsCss = new URL("../../app/globals.css", import.meta.url);
const sequenceCss = new URL("../../app/sequence-overrides.css", import.meta.url);

function face(name, category = "Stratagem", className = "") {
  return `<div class="played-card ${className}" ${name.length > 20 ? 'data-card-title-fit="long"' : ""}><i class="card-rank-suit">Q<small class="card-rank-suit-glyph">♥</small></i><b class="card-name-mark">${name}</b><strong>${category} card</strong></div>`;
}

function miniatureFace(name, rank, suit, className = "") {
  const suitColor = suit === "♥" || suit === "♦" ? "red-suit" : "black-suit";
  return `<div class="played-card ${className} ${suitColor}" data-card-face-density="miniature" style="width:100%;height:100%"><i class="card-rank-suit">${rank}<small class="card-rank-suit-glyph">${suit}</small></i><b class="card-name-mark">${name}</b></div>`;
}

async function nameMetrics(locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const clone = element.cloneNode(true);
    const style = getComputedStyle(element);
    Object.assign(clone.style, {
      position: "fixed",
      left: "-10000px",
      top: "0",
      display: "block",
      width: `${element.clientWidth}px`,
      height: "auto",
      maxWidth: "none",
      maxHeight: "none",
      overflow: "visible",
      webkitBoxOrient: "initial",
      webkitLineClamp: "unset",
      lineHeight: style.lineHeight,
      fontSize: style.fontSize,
      letterSpacing: style.letterSpacing,
      whiteSpace: "normal",
      overflowWrap: style.overflowWrap,
      wordBreak: style.wordBreak,
      hyphens: style.hyphens,
    });
    document.body.append(clone);
    const cloneStyle = getComputedStyle(clone);
    const height = clone.getBoundingClientRect().height;
    const lineHeight = Number.parseFloat(cloneStyle.lineHeight) || 1;
    clone.remove();
    return {
      fontSize: Number.parseFloat(style.fontSize),
      width: rect.width,
      lines: Math.max(1, Math.round(height / lineHeight)),
      clipped: element.scrollHeight > element.clientHeight + 1,
    };
  });
}

async function expectCanonicalCardMarkAnchor(cardFace, label) {
  const geometry = await cardFace.evaluate((face) => {
    const badge = face.querySelector(":scope > .card-rank-suit");
    if (!(badge instanceof HTMLElement)) return null;
    const faceStyle = getComputedStyle(face);
    const badgeStyle = getComputedStyle(badge);
    const faceRect = face.getBoundingClientRect();
    const badgeRect = badge.getBoundingClientRect();
    const scaleX = face.offsetWidth > 0 ? faceRect.width / face.offsetWidth : 1;
    const scaleY = face.offsetHeight > 0 ? faceRect.height / face.offsetHeight : 1;
    return {
      facePosition: faceStyle.position,
      badgePosition: badgeStyle.position,
      left: badgeStyle.left,
      top: badgeStyle.top,
      right: badgeStyle.right,
      bottom: badgeStyle.bottom,
      margin: badgeStyle.margin,
      transform: badgeStyle.transform,
      translate: badgeStyle.translate,
      containingBlockIsFace: badge.offsetParent === face,
      localLeft: (badgeRect.left - faceRect.left) / scaleX - Number.parseFloat(faceStyle.borderLeftWidth || "0"),
      localTop: (badgeRect.top - faceRect.top) / scaleY - Number.parseFloat(faceStyle.borderTopWidth || "0"),
    };
  });
  expect(geometry, `${label} renders the shared direct-child badge`).toBeTruthy();
  expect(geometry.facePosition).not.toBe("static");
  expect(geometry.badgePosition).toBe("absolute");
  expect(geometry.left).toBe("0px");
  expect(geometry.top).toBe("0px");
  expect(geometry.right).toBe("auto");
  expect(geometry.bottom).toBe("auto");
  expect(geometry.margin).toBe("0px");
  expect(geometry.transform).toBe("none");
  expect(geometry.translate).toBe("none");
  expect(geometry.containingBlockIsFace).toBe(true);
  expect(Math.abs(geometry.localLeft), `${label} aligns to the inner left border`).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.localTop), `${label} aligns to the inner top border`).toBeLessThanOrEqual(1);
}

test("CardFace names and type labels fit their existing phone card sizes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>
    <main class="game-shell" style="--hand-card-height:102px;--hand-card-face-width:68px">
      <section class="play-table" style="position:relative;width:390px;height:844px">
        <div class="public-result-card" data-case="result-medium" style="position:relative;left:auto;top:auto;translate:none;width:140px;height:210px">
          ${face("Something Out of Nothing")}
        </div>
        <div class="public-result-card" data-case="result-compact" style="position:relative;left:auto;top:auto;translate:none;width:90px;height:135px">
          ${face("Overindulgence")}
        </div>
        <div class="public-result-card" data-case="result-long" style="position:relative;left:auto;top:auto;translate:none;width:90px;height:135px">
          ${face("Yellow-Hoofed Flying-Lightning", "Equipment")}
        </div>
        <div class="active-table-reveal" style="position:relative;left:auto;top:auto;translate:none">
          <div>${face("Eight Trigrams Formation", "Equipment", "eighttrigrams")}</div>
        </div>
        <div class="private-draw-row" style="position:relative;left:auto;top:auto;transform:none;width:390px">${face("Borrowed Sword", "Stratagem", "borrowedsword")}${face("Yellow-Hoofed Flying-Lightning", "Equipment", "yellowhoofed")}</div>
        <div class="local-hand-rail" style="position:relative;top:auto;left:auto;right:auto;width:390px;height:130px;overflow:visible">
          <div class="card-slot" style="width:68px;height:102px;flex-basis:68px">
            <button type="button" class="game-card overindulgence red-suit" aria-pressed="false" style="position:relative;width:100%;height:102px">
              <span class="corner card-rank-suit">Q<i class="card-rank-suit-glyph">♥</i></span><span class="card-name-mark">Overindulgence</span><strong>Stratagem card</strong>
            </button>
          </div>
          <div class="card-slot" style="width:68px;height:102px;flex-basis:68px">
            <button type="button" class="game-card borrowedsword black-suit" aria-pressed="false" style="position:relative;width:100%;height:102px">
              <span class="corner card-rank-suit">K<i class="card-rank-suit-glyph">♠</i></span><span class="card-name-mark">Borrowed Sword</span><strong>Stratagem card</strong>
            </button>
          </div>
          <div class="card-slot" style="width:68px;height:102px;flex-basis:68px">
            <button type="button" class="game-card yellowhoofed black-suit" aria-pressed="false" style="position:relative;width:100%;height:102px">
              <span class="corner card-rank-suit">K<i class="card-rank-suit-glyph">♠</i></span><span class="card-name-mark">Yellow-Hoofed Flying-Lightning</span><strong>Equipment card</strong>
            </button>
          </div>
        </div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="24" style="position:relative;width:24px;height:36px">${miniatureFace("Attack", "10", "♥", "attack")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="28" style="position:relative;width:28px;height:42px">${miniatureFace("Dodge", "9", "♣", "dodge")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="34" style="position:relative;width:34px;height:51px">${miniatureFace("Peach", "7", "♥", "peach")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="48" style="position:relative;width:48px;height:72px">${miniatureFace("Kirin Bow", "A", "♣", "kirinbow")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="68" style="position:relative;width:68px;height:102px">${miniatureFace("Eight Trigrams", "10", "♠", "eighttrigrams")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="90" style="position:relative;width:90px;height:135px">${miniatureFace("Attack", "10", "♥", "attack")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="24" data-mini-case="drawtwo" style="position:relative;width:24px;height:36px">${miniatureFace("Some&#173;thing Out of Nothing", "8", "♦", "drawtwo")}</div>
        <div class="local-zone-card miniature-size-fixture" data-mini-width="24" data-mini-case="borrowed" style="position:relative;width:24px;height:36px">${miniatureFace("Borrowed Sword", "4", "♠", "borrowedsword")}</div>
      </section>
    </main>
  </body></html>`);
  const [globalStyles, sequenceStyles] = await Promise.all([
    readFile(globalsCss, "utf8"),
    readFile(sequenceCss, "utf8"),
  ]);
  await page.addStyleTag({ content: globalStyles });
  await page.addStyleTag({ content: sequenceStyles });

  const faces = ["result-medium", "result-compact"];
  for (const faceCase of faces) {
    const card = page.locator(`[data-case="${faceCase}"] > .played-card`);
    await expectCanonicalCardMarkAnchor(card, `${faceCase} full face`);
    const name = card.locator(".card-name-mark");
    const category = card.locator("strong");
    const metrics = await nameMetrics(name);
    expect(metrics.lines, `${faceCase} full name should fit within two lines: ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(2);
    expect(metrics.clipped, `${faceCase} name should not be hidden by line clamping`).toBe(false);
    await expect(category).toHaveCSS("white-space", "nowrap");
    expect(await category.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${faceCase} category should fit one line`).toBe(true);
  }

  const handName = await nameMetrics(page.locator(".local-hand-rail .game-card.overindulgence .card-name-mark"));
  await expectCanonicalCardMarkAnchor(page.locator(".local-hand-rail .game-card.overindulgence"), "Hand face");
  expect(handName.fontSize).toBeGreaterThanOrEqual(11);
  expect(handName.fontSize).toBeLessThanOrEqual(12);
  expect(handName.lines).toBeLessThanOrEqual(2);
  expect(handName.clipped).toBe(false);
  const handCategory = page.locator(".local-hand-rail .game-card.overindulgence > strong");
  const handCategoryFontSize = await handCategory.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(handCategoryFontSize).toBeGreaterThanOrEqual(6.1);
  expect(handCategoryFontSize).toBeLessThanOrEqual(7);
  await expect(handCategory).toHaveCSS("white-space", "nowrap");
  expect(await handCategory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  for (const selector of [".private-draw-row .played-card.borrowedsword .card-name-mark", ".local-hand-rail .game-card.borrowedsword .card-name-mark"]) {
    const name = page.locator(selector);
    const metrics = await nameMetrics(name);
    expect(metrics.fontSize).toBeGreaterThanOrEqual(selector.startsWith(".private") ? 12 : 11);
    expect(metrics.clipped).toBe(false);
    expect(metrics.lines).toBeLessThanOrEqual(2);
    expect(await name.evaluate((element) => {
      const range = document.createRange();
      range.setStart(element.firstChild, 0);
      range.setEnd(element.firstChild, "Borrowed".length);
      return range.getClientRects().length;
    })).toBe(1);
  }
  const longDrawName = await nameMetrics(page.locator(".private-draw-row .played-card.yellowhoofed .card-name-mark"));
  expect(longDrawName.lines).toBeLessThanOrEqual(4);
  expect(longDrawName.clipped).toBe(false);
  const longHand = page.locator(".local-hand-rail .game-card.yellowhoofed");
  const longHandName = await nameMetrics(longHand.locator(".card-name-mark"));
  expect(longHandName.lines).toBeLessThanOrEqual(4);
  expect(longHandName.clipped).toBe(false);
  expect(await longHand.evaluate((card) => card.querySelector(".card-name-mark").getBoundingClientRect().bottom <= card.querySelector("strong").getBoundingClientRect().top)).toBe(true);
  const longResult = page.locator('[data-case="result-long"] .played-card');
  const longResultName = await nameMetrics(longResult.locator(".card-name-mark"));
  expect(longResultName.lines).toBeLessThanOrEqual(4);
  expect(longResultName.clipped).toBe(false);
  expect(await longResult.evaluate((card) => card.querySelector(".card-name-mark").getBoundingClientRect().bottom <= card.querySelector("strong").getBoundingClientRect().top)).toBe(true);
  const drawCategory = page.locator(".private-draw-row .played-card.borrowedsword > strong");
  expect(await drawCategory.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(6);
  expect(await drawCategory.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  const revealName = await nameMetrics(page.locator(".active-table-reveal .played-card .card-name-mark"));
  expect(revealName.lines).toBeLessThanOrEqual(2);
  expect(revealName.clipped).toBe(false);
  const revealCategory = page.locator(".active-table-reveal .played-card > strong");
  await expect(revealCategory).toHaveCSS("white-space", "nowrap");
  expect(await revealCategory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  for (const width of [24, 28, 34, 48, 68, 90]) {
    const fixture = page.locator(`.miniature-size-fixture[data-mini-width="${width}"]:not([data-mini-case])`);
    const cardFace = fixture.locator('.played-card[data-card-face-density="miniature"]');
    const name = cardFace.locator(".card-name-mark");
    const badge = cardFace.locator(".card-rank-suit");
    await expectCanonicalCardMarkAnchor(cardFace, `${width}px miniature`);
    const metrics = await cardFace.evaluate((face) => {
      const nameNode = face.querySelector(".card-name-mark");
      const badgeNode = face.querySelector(".card-rank-suit");
      const suitNode = badgeNode.querySelector(".card-rank-suit-glyph");
      const range = document.createRange();
      range.selectNodeContents(nameNode);
      const rankRange = document.createRange();
      rankRange.selectNodeContents(badgeNode.firstChild);
      const faceRect = face.getBoundingClientRect();
      const nameRect = nameNode.getBoundingClientRect();
      const badgeRect = badgeNode.getBoundingClientRect();
      const rankRect = rankRange.getBoundingClientRect();
      const suitRect = suitNode.getBoundingClientRect();
      const faceStyle = getComputedStyle(face);
      const badgeStyle = getComputedStyle(badgeNode);
      const contentWidth = face.clientWidth
        - Number.parseFloat(faceStyle.paddingLeft) - Number.parseFloat(faceStyle.paddingRight);
      return {
        width: faceRect.width,
        contentWidth,
        badgeWidth: badgeRect.width,
        badgeHeight: badgeRect.height,
        badgeDirection: badgeStyle.flexDirection,
        rankBelowSuit: rankRect.bottom <= suitRect.top + 1,
        fontSize: Number.parseFloat(getComputedStyle(nameNode).fontSize),
        rankFontSize: Number.parseFloat(getComputedStyle(badgeNode).fontSize),
        suitFontSize: Number.parseFloat(getComputedStyle(suitNode).fontSize),
        badgeText: badgeNode.textContent.replace(/\s+/g, "").trim(),
        rankClipped: badgeNode.scrollWidth > badgeNode.clientWidth + 1,
        lineRects: range.getClientRects().length,
        clipped: nameNode.scrollWidth > nameNode.clientWidth + 1 || nameNode.scrollHeight > nameNode.clientHeight + 1,
        badgeBelow: nameRect.top >= badgeRect.bottom - 0.5,
        insideFace: nameRect.left >= faceRect.left - 0.5 && nameRect.right <= faceRect.right + 0.5
          && nameRect.top >= faceRect.top - 0.5 && nameRect.bottom <= faceRect.bottom + 0.5,
        categoryCount: face.querySelectorAll(":scope > strong").length,
      };
    });
    expect(metrics.width).toBe(width);
    expect(metrics.fontSize).toBeGreaterThanOrEqual(width === 24 ? 5 : 5.5);
    expect(metrics.fontSize).toBeLessThanOrEqual(8);
    expect(Math.abs(metrics.badgeWidth - metrics.contentWidth * 0.25), `${width}px badge width follows its face content width`).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.badgeHeight - metrics.contentWidth / 3), `${width}px badge height follows its face content width`).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.rankFontSize - metrics.contentWidth * 10.5 / 90), `${width}px rank follows the reference ratio`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(metrics.suitFontSize - metrics.contentWidth * 9 / 90), `${width}px suit follows the reference ratio`).toBeLessThanOrEqual(0.5);
    expect(metrics.badgeDirection).toBe("column");
    expect(metrics.rankBelowSuit).toBe(true);
    expect(metrics.lineRects, `${width}px short-name miniature remains one line`).toBe(1);
    expect(metrics.clipped).toBe(false);
    expect(metrics.badgeBelow).toBe(true);
    expect(metrics.insideFace).toBe(true);
    expect(metrics.rankClipped).toBe(false);
    const expectedMarks = { 24: "10♥", 28: "9♣", 34: "7♥", 48: "A♣", 68: "10♠", 90: "10♥" };
    expect(metrics.badgeText).toBe(expectedMarks[width]);
    expect(metrics.categoryCount).toBe(0);
    await expect(name).toBeVisible();
    await expect(badge).toBeVisible();
  }
  for (const miniCase of ["drawtwo", "borrowed"]) {
    const name = page.locator(`.miniature-size-fixture[data-mini-case="${miniCase}"] .card-name-mark`);
    const metrics = await name.evaluate((element) => ({
      text: element.textContent.replace(/\u00ad/g, ""),
      clipped: element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1,
      lineCount: (() => { const range = document.createRange(); range.selectNodeContents(element); return range.getClientRects().length; })(),
    }));
    expect(metrics.clipped, `${miniCase} miniature wraps instead of clipping`).toBe(false);
    expect(metrics.lineCount).toBeGreaterThan(1);
    expect(metrics.text).toBe(miniCase === "drawtwo" ? "Something Out of Nothing" : "Borrowed Sword");
  }

  await page.locator(".local-hand-rail .game-card.overindulgence").evaluate((el) => el.addEventListener("click", () => { el.dataset.clicked = "true"; }, { once: true }));
  await page.locator(".local-hand-rail .game-card.overindulgence").click();
  await expect(page.locator(".local-hand-rail .game-card.overindulgence")).toHaveAttribute("data-clicked", "true");
  await expect(page.locator('.public-result-card[data-case="result-medium"]')).toHaveCSS("width", "140px");
  await expect(page.locator('.public-result-card[data-case="result-compact"]')).toHaveCSS("width", "90px");
});
