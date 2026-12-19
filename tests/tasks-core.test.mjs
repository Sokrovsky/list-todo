import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../assets/tasks-core.js", import.meta.url), "utf8");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(source, sandbox, { filename: "tasks-core.js" });
const core = sandbox.ListTasks;
const plain = (value) => JSON.parse(JSON.stringify(value));

class MemoryStorage {
  constructor(initial = {}) {
    this.data = new Map(Object.entries(initial));
  }

  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }

  setItem(key, value) {
    this.data.set(key, String(value));
  }
}

function makeTasks() {
  return [
    { id: "a", text: "Первая", done: false, createdAt: 1 },
    { id: "b", text: "Вторая", done: true, createdAt: 2 },
    { id: "c", text: "Третья", done: false, createdAt: 3 },
    { id: "d", text: "Четвёртая", done: true, createdAt: 4 },
    { id: "e", text: "Пятая", done: false, createdAt: 5 },
  ];
}

test("normalizeTaskText очищает пробелы, переносы и ограничивает длину", () => {
  assert.equal(core.normalizeTaskText("  Купить   хлеб\nи молоко  "), "Купить хлеб и молоко");
  assert.equal(core.normalizeTaskText(" \n\t "), "");
  assert.equal(core.normalizeTaskText(42), "");
  assert.equal(core.normalizeTaskText("а".repeat(250)).length, core.MAX_TASK_LENGTH);
});

test("addTask добавляет новую задачу в начало и не меняет исходный массив", () => {
  const initial = makeTasks();
  const first = core.addTask(initial, "  Новая   задача  ", { id: "new-1", now: 100 });
  const second = core.addTask(first.tasks, "Ещё одна", { id: "new-2", now: 200 });

  assert.equal(first.error, null);
  assert.equal(first.tasks.length, 6);
  assert.deepEqual(
    { id: first.task.id, text: first.task.text, done: first.task.done, createdAt: first.task.createdAt },
    { id: "new-1", text: "Новая задача", done: false, createdAt: 100 },
  );
  assert.deepEqual(
    plain(second.tasks.map((task) => task.id)),
    ["new-2", "new-1", "a", "b", "c", "d", "e"],
  );
  assert.equal(initial.length, 5);
  assert.equal(initial[0].id, "a");
});

test("addTask отклоняет пустую задачу и возвращает исходный массив", () => {
  const initial = makeTasks();
  const result = core.addTask(initial, "   \n  ");

  assert.equal(result.error, "empty");
  assert.equal(result.task, null);
  assert.equal(result.tasks, initial);
});

test("sanitizeTasks отбрасывает повреждённые и повторяющиеся записи", () => {
  const clean = core.sanitizeTasks([
    { id: "a", text: "  Первая   ", done: false, createdAt: 1, extra: "лишнее" },
    { id: "a", text: "Дубликат", done: true, createdAt: 2 },
    { id: "", text: "Без идентификатора", done: false, createdAt: 3 },
    { id: "b", text: "   ", done: false, createdAt: 4 },
    { id: "c", text: "Без createdAt", done: false },
    { id: "d", text: "done не boolean", done: "false", createdAt: 6 },
    null,
    "строка",
  ]);

  assert.deepEqual(JSON.parse(JSON.stringify(clean)), [
    { id: "a", text: "Первая", done: false, createdAt: 1 },
  ]);
});

test("toggleTask переключает только выбранную задачу и не мутирует массив", () => {
  const initial = makeTasks();
  const done = core.toggleTask(initial, "a");
  const activeAgain = core.toggleTask(done, "a");

  assert.notEqual(done, initial);
  assert.equal(done[0].done, true);
  assert.equal(done[1], initial[1]);
  assert.equal(initial[0].done, false);
  assert.equal(activeAgain[0].done, false);
  assert.equal(core.toggleTask(initial, "missing"), initial);
});

test("removeTask удаляет задачу и позволяет вернуть её на прежнее место", () => {
  const initial = makeTasks();
  const result = core.removeTask(initial, "b");

  assert.deepEqual(result.tasks.map((task) => task.id), ["a", "c", "d", "e"]);
  assert.equal(result.removal.entries.length, 1);
  assert.equal(result.removal.entries[0].index, 1);
  assert.equal(result.removal.entries[0].task.id, "b");
  assert.equal(initial.length, 5);

  const restored = core.restoreTasks(result.tasks, result.removal);
  assert.deepEqual(plain(restored.map((task) => task.id)), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(plain(restored), plain(initial));
});

test("removeTask для несуществующей задачи ничего не меняет", () => {
  const initial = makeTasks();
  const result = core.removeTask(initial, "missing");

  assert.equal(result.tasks, initial);
  assert.equal(result.removal, null);
});

test("clearDoneTasks удаляет все выполненные и точно восстанавливает их порядок", () => {
  const initial = makeTasks();
  const result = core.clearDoneTasks(initial);

  assert.deepEqual(plain(result.tasks.map((task) => task.id)), ["a", "c", "e"]);
  assert.deepEqual(plain(result.removal.entries.map((entry) => entry.index)), [1, 3]);

  const restored = core.restoreTasks(result.tasks, result.removal);
  assert.deepEqual(plain(restored.map((task) => task.id)), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(plain(restored), plain(initial));
});

test("clearDoneTasks без выполненных задач возвращает исходный массив", () => {
  const activeOnly = makeTasks().filter((task) => !task.done);
  const result = core.clearDoneTasks(activeOnly);

  assert.equal(result.tasks, activeOnly);
  assert.equal(result.removal, null);
});

test("restoreTasks не создаёт дубликат уже существующей задачи", () => {
  const initial = makeTasks();
  const removed = core.removeTask(initial, "b");
  const restoredTwice = core.restoreTasks(removed.tasks, {
    entries: [
      { task: removed.removal.entries[0].task, index: 1 },
      { task: removed.removal.entries[0].task, index: 3 },
    ],
  });

  assert.deepEqual(restoredTwice.map((task) => task.id), ["a", "b", "c", "d", "e"]);
});

test("filterTasks и getCounts возвращают согласованные результаты", () => {
  const tasks = makeTasks();

  assert.deepEqual(plain(core.getCounts(tasks)), { all: 5, active: 3, done: 2 });
  assert.deepEqual(plain(core.filterTasks(tasks, "all").map((task) => task.id)), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(plain(core.filterTasks(tasks, "active").map((task) => task.id)), ["a", "c", "e"]);
  assert.deepEqual(plain(core.filterTasks(tasks, "done").map((task) => task.id)), ["b", "d"]);
  assert.deepEqual(plain(core.filterTasks(tasks, "unknown").map((task) => task.id)), ["a", "b", "c", "d", "e"]);
  assert.notEqual(core.filterTasks(tasks, "all"), tasks);
});

test("русские формы множественного числа обрабатывают исключения", () => {
  const forms = ["запись", "записи", "записей"];

  assert.equal(core.pluralize(1, ...forms), "запись");
  assert.equal(core.pluralize(2, ...forms), "записи");
  assert.equal(core.pluralize(5, ...forms), "записей");
  assert.equal(core.pluralize(11, ...forms), "записей");
  assert.equal(core.pluralize(21, ...forms), "запись");
  assert.equal(core.pluralize(22, ...forms), "записи");
  assert.equal(core.pluralize(25, ...forms), "записей");
});

test("числа прописью корректно согласуются с родом", () => {
  assert.equal(core.numberToWordsRu(0, "n"), "ноль");
  assert.equal(core.numberToWordsRu(1, "n"), "одно");
  assert.equal(core.numberToWordsRu(1, "f"), "одна");
  assert.equal(core.numberToWordsRu(2, "n"), "два");
  assert.equal(core.numberToWordsRu(2, "f"), "две");
  assert.equal(core.numberToWordsRu(21, "n"), "двадцать одно");
  assert.equal(core.numberToWordsRu(100, "n"), "сто");
  assert.equal(core.numberToWordsRu(246, "n"), "двести сорок шесть");
});

test("фраза прогресса меняется по состоянию списка", () => {
  assert.equal(core.getProgressSentence([]), "Чистый лист — можно начинать.");
  assert.equal(
    core.getProgressSentence(makeTasks().map((task) => ({ ...task, done: false }))),
    "Пока ни одно дело не вычеркнуто.",
  );
  assert.equal(core.getProgressSentence(makeTasks()), "Два дела уже вычеркнуты. Осталось три.");

  const oneDone = makeTasks().map((task, index) => ({ ...task, done: index === 0 }));
  assert.equal(core.getProgressSentence(oneDone), "Одно дело уже вычеркнуто. Осталось четыре.");

  assert.equal(
    core.getProgressSentence(makeTasks().map((task) => ({ ...task, done: true }))),
    "Все дела вычеркнуты. На сегодня — всё.",
  );
});

test("localStorage-обёртки сохраняют, читают и распознают повреждённые данные", () => {
  const storage = new MemoryStorage();
  const tasks = makeTasks();

  assert.deepEqual(JSON.parse(JSON.stringify(core.readTasksFromStorage(storage))), {
    tasks: [],
    ok: true,
    error: null,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(core.writeTasksToStorage(storage, tasks))), {
    ok: true,
    error: null,
  });

  const loaded = core.readTasksFromStorage(storage);
  assert.equal(loaded.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(loaded.tasks)), tasks);
  assert.deepEqual(JSON.parse(storage.getItem(core.STORAGE_KEY)), tasks);

  assert.deepEqual(JSON.parse(JSON.stringify(core.parseStoredTasks("{не json"))), {
    tasks: [],
    ok: false,
    error: "corrupt",
  });
  assert.equal(core.parseStoredTasks('{"tasks":[]}').error, "corrupt");

  const partial = core.parseStoredTasks(
    JSON.stringify([tasks[0], { id: "broken", text: "", done: false, createdAt: 1 }]),
  );
  assert.equal(partial.ok, false);
  assert.equal(partial.error, "partial");
  assert.deepEqual(JSON.parse(JSON.stringify(partial.tasks)), [tasks[0]]);
});

test("ошибки доступа к хранилищу обрабатываются без исключений", () => {
  const brokenReader = {
    getItem() {
      throw new Error("denied");
    },
  };
  const brokenWriter = {
    setItem() {
      throw new Error("quota");
    },
  };

  assert.deepEqual(JSON.parse(JSON.stringify(core.readTasksFromStorage(null))), {
    tasks: [],
    ok: false,
    error: "unavailable",
  });
  assert.equal(core.readTasksFromStorage(brokenReader).error, "unavailable");
  assert.equal(core.writeTasksToStorage(brokenWriter, makeTasks()).ok, false);
});

test("номер выпуска и дата считаются по локальному календарю", () => {
  assert.equal(core.getDayOfYear(new Date(2026, 11, 18)), 352);
  assert.equal(core.getDayOfYear(new Date(2024, 2, 1)), 61);
  assert.equal(core.getDayOfYear(new Date(2024, 11, 31)), 366);
  assert.equal(core.formatDateStamp(new Date(2026, 11, 18)), "18.12.2026");
  assert.equal(core.formatDateStamp(new Date("invalid")), "");
});
