(function attachTaskCore(root, factory) {
  "use strict";

  var api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.ListTasks = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createTaskCore() {
  "use strict";

  var STORAGE_KEY = "list.todo.tasks.v1";
  var MAX_TASK_LENGTH = 180;
  var FILTERS = Object.freeze(["all", "active", "done"]);

  function normalizeTaskText(value) {
    if (typeof value !== "string") {
      return "";
    }

    return value.replace(/\s+/g, " ").trim().slice(0, MAX_TASK_LENGTH).trim();
  }

  function createId() {
    if (
      typeof globalThis !== "undefined" &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === "function"
    ) {
      return globalThis.crypto.randomUUID();
    }

    return "task-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function createTask(text, options) {
    var settings = options || {};
    var normalized = normalizeTaskText(text);

    if (!normalized) {
      return null;
    }

    var createdAt = Number.isFinite(settings.now) ? settings.now : Date.now();
    var id = typeof settings.id === "string" && settings.id.trim() ? settings.id.trim() : createId();

    return {
      id: id,
      text: normalized,
      done: false,
      createdAt: createdAt,
    };
  }

  function addTask(tasks, text, options) {
    var task = createTask(text, options);

    if (!task) {
      return { tasks: tasks, task: null, error: "empty" };
    }

    return {
      tasks: [task].concat(tasks),
      task: task,
      error: null,
    };
  }

  function sanitizeTasks(input) {
    if (!Array.isArray(input)) {
      return [];
    }

    var seenIds = new Set();
    var clean = [];

    input.forEach(function inspectTask(raw) {
      if (!raw || typeof raw !== "object") {
        return;
      }

      var id = typeof raw.id === "string" ? raw.id.trim() : "";
      var text = normalizeTaskText(raw.text);
      var valid =
        id &&
        text &&
        typeof raw.done === "boolean" &&
        typeof raw.createdAt === "number" &&
        Number.isFinite(raw.createdAt) &&
        !seenIds.has(id);

      if (!valid) {
        return;
      }

      seenIds.add(id);
      clean.push({
        id: id,
        text: text,
        done: raw.done,
        createdAt: raw.createdAt,
      });
    });

    return clean;
  }

  function parseStoredTasks(raw) {
    if (raw === null) {
      return { tasks: [], ok: true, error: null };
    }

    if (typeof raw !== "string") {
      return { tasks: [], ok: false, error: "corrupt" };
    }

    var parsed;

    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return { tasks: [], ok: false, error: "corrupt" };
    }

    if (!Array.isArray(parsed)) {
      return { tasks: [], ok: false, error: "corrupt" };
    }

    var tasks = sanitizeTasks(parsed);

    if (tasks.length !== parsed.length) {
      return { tasks: tasks, ok: false, error: "partial" };
    }

    return { tasks: tasks, ok: true, error: null };
  }

  function readTasksFromStorage(storage, key) {
    var storageKey = key || STORAGE_KEY;

    if (!storage || typeof storage.getItem !== "function") {
      return { tasks: [], ok: false, error: "unavailable" };
    }

    try {
      return parseStoredTasks(storage.getItem(storageKey));
    } catch (error) {
      return { tasks: [], ok: false, error: "unavailable" };
    }
  }

  function writeTasksToStorage(storage, tasks, key) {
    var storageKey = key || STORAGE_KEY;

    if (!storage || typeof storage.setItem !== "function") {
      return { ok: false, error: "unavailable" };
    }

    try {
      storage.setItem(storageKey, JSON.stringify(sanitizeTasks(tasks)));
      return { ok: true, error: null };
    } catch (error) {
      return { ok: false, error: error };
    }
  }

  function toggleTask(tasks, id) {
    var found = false;
    var next = tasks.map(function toggleOne(task) {
      if (task.id !== id) {
        return task;
      }

      found = true;
      return {
        id: task.id,
        text: task.text,
        done: !task.done,
        createdAt: task.createdAt,
      };
    });

    return found ? next : tasks;
  }

  function removeTask(tasks, id) {
    var index = tasks.findIndex(function find(task) {
      return task.id === id;
    });

    if (index === -1) {
      return { tasks: tasks, removal: null };
    }

    var next = tasks.slice();
    var removed = next.splice(index, 1)[0];

    return {
      tasks: next,
      removal: {
        entries: [{ task: removed, index: index }],
      },
    };
  }

  function clearDoneTasks(tasks) {
    var entries = [];
    var remaining = [];

    tasks.forEach(function collect(task, index) {
      if (task.done) {
        entries.push({ task: task, index: index });
      } else {
        remaining.push(task);
      }
    });

    return {
      tasks: entries.length ? remaining : tasks,
      removal: entries.length ? { entries: entries } : null,
    };
  }

  function restoreTasks(tasks, removal) {
    if (!removal || !Array.isArray(removal.entries) || !removal.entries.length) {
      return tasks;
    }

    var next = tasks.slice();
    var existingIds = new Set(next.map(function idOf(task) {
      return task.id;
    }));

    var entries = removal.entries.slice().sort(function byIndex(a, b) {
      return a.index - b.index;
    });

    entries.forEach(function restore(entry) {
      if (!entry || !entry.task || existingIds.has(entry.task.id)) {
        return;
      }

      var requestedIndex = Number.isInteger(entry.index) ? entry.index : next.length;
      var index = Math.max(0, Math.min(requestedIndex, next.length));

      next.splice(index, 0, entry.task);
      existingIds.add(entry.task.id);
    });

    return next;
  }

  function filterTasks(tasks, filter) {
    if (filter === "active") {
      return tasks.filter(function isActive(task) {
        return !task.done;
      });
    }

    if (filter === "done") {
      return tasks.filter(function isDone(task) {
        return task.done;
      });
    }

    return tasks.slice();
  }

  function getCounts(tasks) {
    var done = 0;

    tasks.forEach(function countDone(task) {
      if (task.done) {
        done += 1;
      }
    });

    return {
      all: tasks.length,
      active: tasks.length - done,
      done: done,
    };
  }

  function pluralize(number, one, few, many) {
    var mod10 = Math.abs(number) % 10;
    var mod100 = Math.abs(number) % 100;

    if (mod10 === 1 && mod100 !== 11) {
      return one;
    }

    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return few;
    }

    return many;
  }

  function numberToWordsRuBelowThousand(number, gender) {
    var unitsMale = ["ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
    var unitsFemale = ["ноль", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
    var unitsNeuter = ["ноль", "одно", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
    var units = gender === "f" ? unitsFemale : gender === "n" ? unitsNeuter : unitsMale;
    var teens = [
      "десять",
      "одиннадцать",
      "двенадцать",
      "тринадцать",
      "четырнадцать",
      "пятнадцать",
      "шестнадцать",
      "семнадцать",
      "восемнадцать",
      "девятнадцать",
    ];
    var tens = [
      "",
      "",
      "двадцать",
      "тридцать",
      "сорок",
      "пятьдесят",
      "шестьдесят",
      "семьдесят",
      "восемьдесят",
      "девяносто",
    ];
    var hundreds = [
      "",
      "сто",
      "двести",
      "триста",
      "четыреста",
      "пятьсот",
      "шестьсот",
      "семьсот",
      "восемьсот",
      "девятьсот",
    ];

    if (number < 10) {
      return units[number];
    }

    if (number < 20) {
      return teens[number - 10];
    }

    if (number < 100) {
      var lastDigit = number % 10;
      return tens[Math.floor(number / 10)] + (lastDigit ? " " + units[lastDigit] : "");
    }

    var remainder = number % 100;
    var head = hundreds[Math.floor(number / 100)];
    return head + (remainder ? " " + numberToWordsRuBelowThousand(remainder, gender) : "");
  }

  function numberToWordsRu(number, gender) {
    var rounded = Math.trunc(number);

    if (!Number.isFinite(rounded) || rounded < 0 || rounded > 999) {
      return String(number);
    }

    return numberToWordsRuBelowThousand(
      rounded,
      gender === "f" ? "f" : gender === "n" ? "n" : "m",
    );
  }

  function capitalize(value) {
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
  }

  function getProgressSentence(tasks) {
    var counts = getCounts(tasks);

    if (counts.all === 0) {
      return "Чистый лист — можно начинать.";
    }

    if (counts.done === 0) {
      return "Пока ни одно дело не вычеркнуто.";
    }

    if (counts.done === counts.all) {
      return "Все дела вычеркнуты. На сегодня — всё.";
    }

    var doneLabel = capitalize(numberToWordsRu(counts.done, "n"));
    var doneNoun = pluralize(counts.done, "дело", "дела", "дел");
    var doneVerb = pluralize(counts.done, "вычеркнуто", "вычеркнуты", "вычеркнуто");
    var remainingLabel = numberToWordsRu(counts.active, "n");

    return doneLabel + " " + doneNoun + " уже " + doneVerb + ". Осталось " + remainingLabel + ".";
  }

  function isDate(value) {
    return Object.prototype.toString.call(value) === "[object Date]";
  }

  function getDayOfYear(date) {
    if (!isDate(date) || Number.isNaN(date.getTime())) {
      return 1;
    }

    var utcDay = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var utcStart = Date.UTC(date.getFullYear(), 0, 1);
    return Math.floor((utcDay - utcStart) / 86400000) + 1;
  }

  function formatDateStamp(date) {
    if (!isDate(date) || Number.isNaN(date.getTime())) {
      return "";
    }

    var day = String(date.getDate()).padStart(2, "0");
    var month = String(date.getMonth() + 1).padStart(2, "0");
    return day + "." + month + "." + date.getFullYear();
  }

  return Object.freeze({
    STORAGE_KEY: STORAGE_KEY,
    MAX_TASK_LENGTH: MAX_TASK_LENGTH,
    FILTERS: FILTERS,
    normalizeTaskText: normalizeTaskText,
    createTask: createTask,
    addTask: addTask,
    sanitizeTasks: sanitizeTasks,
    parseStoredTasks: parseStoredTasks,
    readTasksFromStorage: readTasksFromStorage,
    writeTasksToStorage: writeTasksToStorage,
    toggleTask: toggleTask,
    removeTask: removeTask,
    clearDoneTasks: clearDoneTasks,
    restoreTasks: restoreTasks,
    filterTasks: filterTasks,
    getCounts: getCounts,
    pluralize: pluralize,
    numberToWordsRu: numberToWordsRu,
    getProgressSentence: getProgressSentence,
    getDayOfYear: getDayOfYear,
    formatDateStamp: formatDateStamp,
  });
});
