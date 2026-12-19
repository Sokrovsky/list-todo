import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(root, "index.html"), "utf8");
const app = readFileSync(resolve(root, "assets/app.js"), "utf8");
const css = readFileSync(resolve(root, "assets/styles.css"), "utf8");

test("обязательные элементы интерфейса и связанные с ними id существуют", () => {
  const idsUsedByApp = [...app.matchAll(/byId\("([^"]+)"\)/g)].map((match) => match[1]);

  assert.ok(idsUsedByApp.length > 25);

  for (const id of idsUsedByApp) {
    assert.match(html, new RegExp(`id="${id}"`), `В index.html отсутствует id="${id}"`);
  }

  for (const filter of ["all", "active", "done"]) {
    assert.match(html, new RegExp(`data-filter="${filter}"`));
  }

  assert.match(html, /<html lang="ru">/);
  assert.match(html, /<label for="new-task">/);
  assert.match(html, /id="new-task"[^>]*aria-required="true"/);
  assert.match(html, /role="status"/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /<main[^>]*id="main-content"/);
});

test("локальные ресурсы подключены и существуют", () => {
  const references = [...html.matchAll(/(?:href|src)="(\.\/[^"#]+)"/g)].map((match) => match[1]);

  for (const reference of references) {
    if (reference === "./") {
      continue;
    }

    assert.ok(existsSync(resolve(root, reference)), `Не найден ресурс ${reference}`);
  }

  const fontUrls = [...css.matchAll(/url\("\.\/(fonts\/[^"]+)"\)/g)].map((match) => match[1]);
  assert.ok(fontUrls.length >= 10);

  for (const fontUrl of fontUrls) {
    assert.ok(existsSync(resolve(root, "assets", fontUrl)), `Не найден шрифт ${fontUrl}`);
  }
});

test("сайт не зависит от внешних CDN, шрифтов и аналитики", () => {
  assert.doesNotMatch(html, /(?:src|href)="https?:\/\//);
  assert.doesNotMatch(css, /@import|url\(["']?https?:\/\//);
  assert.doesNotMatch(app, /fetch\(|XMLHttpRequest|sendBeacon\(/);
  assert.doesNotMatch(html, /<script[^>]+(?:src)="https?:\/\//);
});

test("пользовательский текст выводится через textContent, а не через HTML-шаблон", () => {
  assert.match(app, /text\.textContent = task\.text/);
  assert.doesNotMatch(app, /innerHTML\s*=.*task\.text/);
});
