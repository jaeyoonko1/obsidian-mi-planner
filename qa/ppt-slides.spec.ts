import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "../plugin/node_modules/@playwright/test/index.mjs";
import { repo } from "../tools/vault-fixtures.mjs";
import { openZip } from "../plugin/src/office/ooxml/zip";
import { closeTrustSettings, copyBuiltPlugin, expect, test, withIsolatedVault } from "./harness";

const basic = readFileSync(join(repo, "plugin/test/fixtures/office/basic.pptx"));
const view = (page: Page) => page.locator(".mod-root .pptx-view:visible");
const thumbs = (page: Page) => view(page).locator(".pptx-thumb");
const selected = (page: Page) => view(page).locator(".pptx-thumb.is-selected");
const canvas = (page: Page) => view(page).locator(".pptx-canvas");

async function open(page: Page, name: string) {
	await page.evaluate(async name => {
		const app = window.app!;
		await app.workspace.getLeaf("tab").openFile(app.vault.getFileByPath(name)!, {active:true});
	}, name);
	await expect(thumbs(page)).toHaveCount(5);
}

function slides(label: string, run: (page: Page, root: string) => Promise<void>) {
	test("WP-72 D · " + label, async ({}, info) => {
		let root = "";
		await withIsolatedVault("MI-PptSlides", info, async vault => {
			root = vault;
			await cp(join(repo, "sample-vault"), vault, {recursive:true});
			await copyBuiltPlugin(vault);
			await writeFile(join(vault,".obsidian/plugins/mi-planner/data.json"),
				JSON.stringify({firstRunDone:true,officeEnabled:true,updateCheck:false}));
			for (const name of ["합성.pptx","다음.pptx"]) await writeFile(join(vault,name),basic);
		}, async page => {
			await page.setViewportSize({width:1440,height:900});
			await page.getByRole("button",{name:/작성자를 신뢰하고 플러그인 사용하기|Trust author and enable plugins/}).click();
			await expect(page.locator("[data-type=mi-nav]:visible [data-nav=today]")).toBeAttached();
			await closeTrustSettings(page);
			await open(page,"합성.pptx");
			await run(page,root);
		});
	});
}

slides("축소판 포커스, 범위와 비연속 선택, 이동과 한 번 실행 취소", async page => {
	const rail = thumbs(page);
	await rail.nth(1).click();
	await expect(rail.nth(1)).toBeFocused();
	for (const key of ["j","n","ArrowDown","Delete"]) {
		await rail.nth(1).evaluate((el,key) => el.dispatchEvent(new KeyboardEvent("keydown",
			{key,bubbles:true,ctrlKey:key === "j",altKey:key === "ArrowDown" || key === "n",isComposing:key === "Delete",keyCode:key === "Delete" ? 229 : 0})), key);
	}
	await expect(rail.nth(1)).toHaveAttribute("aria-current","page");
	await expect(rail).toHaveCount(5);
	await rail.nth(3).click({modifiers:["Shift"]});
	await expect(selected(page)).toHaveCount(3);
	await page.keyboard.press("Shift+ArrowUp");
	await expect(selected(page)).toHaveCount(2);
	await rail.nth(0).click({modifiers:["Control"]});
	await expect(selected(page)).toHaveCount(3);
	await page.keyboard.press("Control+Shift+ArrowDown");
	await expect(rail.nth(2)).toBeFocused();
	await expect(canvas(page)).toContainText("합성 공정 보고");
	await page.keyboard.press("Control+z");
	await expect(rail.nth(0)).toBeFocused();
	await rail.nth(0).click();
	await rail.nth(3).click({modifiers:["Control"]});
	await rail.nth(0).dragTo(rail.nth(4), {targetPosition:{x:40,y:60}});
	await expect(selected(page)).toHaveCount(2);
	await expect(rail.nth(3)).toContainText("합성 공정 보고");
	await page.keyboard.press("Control+z");
	await expect(rail.nth(0)).toContainText("합성 공정 보고");
	await page.keyboard.press("Control+d");
	await expect(rail).toHaveCount(7);
	await expect(selected(page)).toHaveCount(2);
	await page.keyboard.press("Delete");
	await expect(rail).toHaveCount(5);
	await page.keyboard.press("Control+z");
	await expect(rail).toHaveCount(7);
	await page.keyboard.press("Control+a");
	await expect(selected(page)).toHaveCount(7);
	await page.keyboard.press("Delete");
	await expect(rail).toHaveCount(7);
	await rail.nth(0).click();
	await page.keyboard.press("Enter");
	await expect(rail).toHaveCount(8);
	await page.keyboard.press("Control+z");
	await expect(rail).toHaveCount(7);
});

slides("시스템 클립보드로 다른 문서에 여러 장 복사와 잘라내기", async page => {
	await thumbs(page).nth(3).click();
	await thumbs(page).nth(0).click({modifiers:["Control"]});
	await page.keyboard.press("Control+c");
	await open(page,"다음.pptx");
	await thumbs(page).first().click();
	await page.keyboard.press("Control+v");
	await expect(thumbs(page)).toHaveCount(7);
	await expect(thumbs(page).nth(1)).toContainText("합성 공정 보고");
	await expect(thumbs(page).nth(2)).toContainText("1-1");
	await page.keyboard.press("Control+x");
	await expect(thumbs(page)).toHaveCount(5);
	await page.keyboard.press("Control+z");
	await expect(thumbs(page)).toHaveCount(7);
});

slides("리본, 레이아웃, 소수 크기와 발표자 노트 저장", async (page,root) => {
	const tab = view(page);
	const body = tab.locator(".pptx-ribbon-body");
	await expect(body.getByRole("button",{name:/양쪽 맞춤/})).toBeVisible();
	await expect(body.locator('[title="굵게 (Ctrl+B)"]')).toBeVisible();
	await canvas(page).locator("[data-run]").first().click();
	await page.keyboard.press("Escape");
	const size = body.locator('input[aria-label="글꼴 크기"]');
	await size.fill("10.5");
	await size.press("Enter");
	await expect(size).toHaveValue("10.5");
	await body.getByRole("button",{name:"레이아웃",exact:true}).click();
	const choice = page.locator(".pptx-layout-choice").filter({hasText:"제목 및 내용"}).first();
	await expect(choice.locator(".pptx-layout-preview span").first()).toBeVisible();
	await choice.getByRole("button",{name:"현재 장에 적용"}).click();
	await expect(thumbs(page)).toHaveCount(5);
	await expect(canvas(page)).toContainText("합성 공정 보고");
	await thumbs(page).first().click();
	await page.keyboard.press("n");
	const notes = tab.locator("textarea.pptx-notes-body");
	await notes.fill("발표자 메모\n두 번째 줄");
	await page.keyboard.press("Control+s");
	await expect(async () => {
		const zip = openZip(await readFile(join(root,"합성.pptx")));
		const file = zip.names().find(name => /^ppt\/notesSlides\/notesSlide\d+.xml$/.test(name));
		expect(file).toBeTruthy();
		// PowerPoint rejects a notes master that shares the slide master's theme part.
		expect(new TextDecoder().decode(zip.read("ppt/notesMasters/_rels/notesMaster1.xml.rels")!)).toContain("theme2.xml");
		expect(new TextDecoder().decode(zip.read(file!)!)).toContain("두 번째 줄");
		expect(new TextDecoder().decode(zip.read("ppt/slides/slide1.xml")!)).toContain('sz="1050"');
		expect(zip.read("ppt/slides/slide4.xml")).toEqual(openZip(basic).read("ppt/slides/slide4.xml"));
	}).toPass({timeout:5000});
});

slides("배율과 축소판 너비, 두 화면 폭의 밝은 테마와 어두운 테마", async page => {
	const tab = view(page);
	const zoom = tab.locator("input.pptx-zoom-label");
	await zoom.fill("150");
	await zoom.press("Enter");
	await expect(zoom).toHaveValue("150%");
	const stage = tab.locator(".pptx-stage");
	await expect(stage).toHaveCSS("overflow","auto");
	const rail = tab.locator(".pptx-rail");
	const before = (await rail.boundingBox())!.width;
	const handle = (await tab.locator(".pptx-rail-resizer").boundingBox())!;
	await page.mouse.move(handle.x+2,handle.y+60);
	await page.mouse.down();
	await page.mouse.move(handle.x+42,handle.y+60);
	await page.mouse.up();
	await expect.poll(async () => (await rail.boundingBox())!.width).toBeGreaterThan(before+30);
	await open(page,"다음.pptx");
	await expect.poll(async () => (await rail.boundingBox())!.width).toBeGreaterThan(before+30);
	const shots = join(repo,"qa/screens/WP-72");
	await mkdir(shots,{recursive:true});
	for (const width of [1440,1000]) {
		await page.setViewportSize({width,height:width === 1440 ? 900 : 700});
		if (width === 1000) {
			const fold = tab.locator(".pptx-ribbon-fold:visible").first();
			await expect(fold).not.toHaveText("더 보기");
			await fold.click();
			await expect(tab.locator(".pptx-ribbon-overflow .pptx-ribbon-group:visible")).toHaveCount(1);
			await page.keyboard.press("Escape");
		}
		await thumbs(page).first().click();
		await thumbs(page).nth(1).click({modifiers:["Control"]});
		for (const theme of ["light","dark"]) {
			await page.evaluate(theme => {
				document.body.classList.toggle("theme-dark",theme === "dark");
				document.body.classList.toggle("theme-light",theme === "light");
			},theme);
			await page.screenshot({path:join(shots,"obsidian-ppt-slides-"+width+"-"+theme+".png")});
		}
	}
});
