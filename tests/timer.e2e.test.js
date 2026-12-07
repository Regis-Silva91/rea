import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

let server, browser, base = "http://127.0.0.1:4173";

before(async () => {
  server = spawn("python3", ["-m", "http.server", "4173", "--bind", "127.0.0.1"], { stdio: "ignore" });
  let ready = false;
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(base); if (r.ok) { ready = true; break; } } catch {}
    await delay(250);
  }
  assert.equal(ready, true, "servidor local iniciou");
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
});

after(async () => {
  if (browser) await browser.close();
  if (server) server.kill();
});

async function openPage() {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(base, { waitUntil: "domcontentloaded" });
  await page.locator("#clock").waitFor();
  return { page, errors };
}

test("inicia, pausa e retoma a contagem", async () => {
  const { page, errors } = await openPage();
  await page.locator("#preset").selectOption("5");
  assert.equal(await page.locator("#clock").textContent(), "05:00");
  await page.locator("#start").click();
  await delay(1200);
  await page.locator("#start").click();
  const paused = await page.locator("#clock").textContent();
  assert.notEqual(paused, "05:00");
  assert.match(await page.locator("#status").textContent(), /Pronto/);
  await page.locator("#start").click();
  await delay(300);
  assert.match(await page.locator("#status").textContent(), /andamento/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("aceita duração personalizada e mostra o alerta visual", async () => {
  const { page, errors } = await openPage();
  await page.locator("#preset").selectOption("custom");
  await page.locator("#customMinutes").fill("1");
  assert.equal(await page.locator("#clock").textContent(), "01:00");
  await page.locator("#alertMinutes").fill("1");
  await page.locator("#start").click();
  await delay(350);
  assert.match(await page.locator("#clock").getAttribute("class"), /warn/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("salva, carrega e exclui uma sessão", async () => {
  const { page, errors } = await openPage();
  await page.locator("#sessionName").fill("Teste automatizado");
  await page.locator("#speaker").fill("Palestrante QA");
  await page.locator("#preset").selectOption("10");
  await page.getByRole("button", { name: "Salvar sessão" }).click();
  await page.locator("#sessionName").fill("Outra sessão");
  await page.locator("#sessions").selectOption({ label: "Teste automatizado — Palestrante QA" });
  await page.getByRole("button", { name: "Carregar" }).click();
  assert.equal(await page.locator("#sessionName").inputValue(), "Teste automatizado");
  assert.equal(await page.locator("#speaker").inputValue(), "Palestrante QA");
  await page.getByRole("button", { name: "Excluir" }).click();
  assert.equal(await page.locator("#sessions option").count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test("o monitor em outra aba recebe as atualizações locais", async () => {
  const context = await browser.newContext();
  const control = await context.newPage();
  await control.goto(base, { waitUntil: "domcontentloaded" });
  await control.locator("#clock").waitFor();
  const monitor = await context.newPage();
  await monitor.goto(base + "/?monitor=1", { waitUntil: "domcontentloaded" });
  await monitor.locator("#displayClock").waitFor();
  await control.locator("#preset").selectOption("5");
  await control.locator("#start").click();
  await delay(1200);
  const controlTime = await control.locator("#clock").textContent();
  const monitorTime = await monitor.locator("#displayClock").textContent();
  assert.equal(monitorTime, controlTime);
  await context.close();
});

test("encerra a contagem ao atingir zero", async () => {
  const { page, errors } = await openPage();
  await page.locator("#preset").selectOption("custom");
  await page.locator("#customMinutes").fill("1");
  await page.evaluate(() => {
    let now = Date.now();
    Date.now = () => now;
    window.advanceTestClock = ms => { now += ms; };
  });
  await page.locator("#start").click();
  await page.evaluate(() => { window.advanceTestClock(61000); window.render(); });
  assert.equal(await page.locator("#clock").textContent(), "00:00");
  assert.match(await page.locator("#status").textContent(), /ENCERRADO/);
  assert.deepEqual(errors, []);
  await page.close();
});
