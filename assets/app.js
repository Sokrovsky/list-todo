(function startListApp() {
  "use strict";

  var core = globalThis.ListTasks;

  if (!core) {
    throw new Error("Не загружен модуль списка задач.");
  }

  var CHECK_ICON =
    '<svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true" focusable="false">' +
    '<path d="m3 9.5 3.8 3.7L15 4.8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />' +
    "</svg>";
  var DELETE_ICON =
    '<svg viewBox="0 0 18 18" width="17" height="17" aria-hidden="true" focusable="false">' +
    '<path d="M3.5 3.5 14.5 14.5M14.5 3.5 3.5 14.5" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" />' +
    "</svg>";
  var TOAST_DURATION = 9000;

  function byId(id) {
    return document.getElementById(id);
  }

  var elements = {
    date: byId("current-date"),
    issue: byId("issue-number"),
    colophonMeta: byId("colophon-meta"),
    storageWarning: byId("storage-warning"),
    totalLabel: byId("task-total-label"),
    form: byId("task-form"),
    input: byId("new-task"),
    field: byId("composer-field"),
    formError: byId("form-error"),
    filterGroup: byId("filter-group"),
    filterButtons: Array.from(document.querySelectorAll("[data-filter]")),
    countAll: byId("count-all"),
    countActive: byId("count-active"),
    countDone: byId("count-done"),
    taskList: byId("task-list"),
    emptyState: byId("empty-state"),
    emptyTitle: byId("empty-title"),
    emptyCopy: byId("empty-copy"),
    visibleCount: byId("visible-count"),
    clearDone: byId("clear-done"),
    progressPanel: byId("progress-panel"),
    progressSentence: byId("progress-sentence"),
    progressFill: byId("progress-fill"),
    progressDone: byId("progress-done"),
    progressLeft: byId("progress-left"),
    announcer: byId("announcer"),
    toast: byId("toast"),
    toastMessage: byId("toast-message"),
    toastAction: byId("toast-action"),
  };

  var tasks = [];
  var currentFilter = "all";
  var storage = null;
  var pendingRemoval = null;
  var toastTimer = 0;
  var announceTimer = 0;

  var STORAGE_MESSAGES = {
    unavailable:
      "Браузер не разрешает сохранять задачи. После перезагрузки список будет пуст.",
    corrupt:
      "Не удалось прочитать сохранённый список — он повреждён. Новые задачи будут сохраняться заново.",
    partial:
      "Часть сохранённых записей была повреждена и пропущена. Остальные загружены.",
    quota:
      "Не удалось сохранить список: в браузере закончилось место. Освободите место для сайта и попробуйте снова.",
    generic:
      "Не удалось сохранить список в этом браузере. Изменения останутся до перезагрузки страницы.",
  };

  function getStorageMessages(code) {
    return STORAGE_MESSAGES[code] || STORAGE_MESSAGES.generic;
  }

  function setDateHeader() {
    var now = new Date();
    var longDate;

    try {
      longDate = new Intl.DateTimeFormat("ru-RU", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }).format(now);
    } catch (error) {
      longDate = core.formatDateStamp(now);
    }

    var niceDate = longDate.charAt(0).toUpperCase() + longDate.slice(1);
    var issueNumber = core.getDayOfYear(now);
    var year = now.getFullYear();
    var month = String(now.getMonth() + 1).padStart(2, "0");
    var day = String(now.getDate()).padStart(2, "0");

    elements.date.textContent = niceDate;
    elements.date.setAttribute("datetime", year + "-" + month + "-" + day);
    elements.issue.textContent = "Выпуск № " + issueNumber;
    elements.colophonMeta.textContent = "№ " + issueNumber + " · " + core.formatDateStamp(now);
  }

  function openStorage() {
    try {
      storage = window.localStorage;
    } catch (error) {
      storage = null;
    }
  }

  function showStorageWarning(message) {
    elements.storageWarning.textContent = message;
    elements.storageWarning.hidden = false;
  }

  function hideStorageWarning() {
    elements.storageWarning.hidden = true;
    elements.storageWarning.textContent = "";
  }

  function persist() {
    if (!storage) {
      showStorageWarning(STORAGE_MESSAGES.unavailable);
      return false;
    }

    var result = core.writeTasksToStorage(storage, tasks);

    if (result.ok) {
      hideStorageWarning();
      return true;
    }

    var error = result.error;
    var isQuota =
      error &&
      (error.name === "QuotaExceededError" ||
        error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
        error.code === 22 ||
        error.code === 1014);

    showStorageWarning(isQuota ? STORAGE_MESSAGES.quota : STORAGE_MESSAGES.generic);
    return false;
  }

  function announce(message) {
    window.clearTimeout(announceTimer);
    elements.announcer.textContent = "";
    announceTimer = window.setTimeout(function deliver() {
      elements.announcer.textContent = message;
    }, 40);
  }

  function showFormError(message) {
    elements.formError.textContent = message;
    elements.formError.hidden = false;
    elements.input.setAttribute("aria-invalid", "true");
    elements.field.classList.add("is-invalid");
  }

  function clearFormError() {
    elements.formError.textContent = "";
    elements.formError.hidden = true;
    elements.input.removeAttribute("aria-invalid");
    elements.field.classList.remove("is-invalid");
  }

  function getEmptyContent(filter) {
    if (filter === "active") {
      return {
        title: "Всё вычеркнуто.",
        copy: "На сегодня — всё. Можно выдохнуть.",
      };
    }

    if (filter === "done") {
      return {
        title: "Пока ничего не вычеркнуто.",
        copy: "Отметьте выполненное — оно появится здесь.",
      };
    }

    return {
      title: "Чистый лист.",
      copy: "Запишите первое дело — оно появится здесь.",
    };
  }

  function createTaskElement(task, number, options) {
    var settings = options || {};
    var item = document.createElement("li");
    item.className = "task";
    item.dataset.taskId = task.id;

    if (task.done) {
      item.classList.add("task--done");
    }

    if (settings.newTaskId === task.id) {
      item.classList.add("task--new");
    }

    if (settings.toggledTaskId === task.id) {
      item.classList.add("task--just-toggled");
    }

    var numberLabel = document.createElement("span");
    numberLabel.className = "task__number";
    numberLabel.setAttribute("aria-hidden", "true");
    numberLabel.textContent = number;

    var check = document.createElement("button");
    check.className = "check";
    check.type = "button";
    check.dataset.action = "toggle";
    check.dataset.taskId = task.id;
    check.setAttribute("aria-pressed", String(task.done));
    check.setAttribute(
      "aria-label",
      task.done
        ? "Вернуть задачу «" + task.text + "» в работу"
        : "Отметить задачу «" + task.text + "» выполненной",
    );
    check.innerHTML = CHECK_ICON;

    var text = document.createElement("span");
    text.className = "task__text";
    text.textContent = task.text;

    var doneLabel = document.createElement("span");
    doneLabel.className = "task__done";
    doneLabel.setAttribute("aria-hidden", "true");
    doneLabel.textContent = "Сделано";

    var remove = document.createElement("button");
    remove.className = "delete";
    remove.type = "button";
    remove.dataset.action = "delete";
    remove.dataset.taskId = task.id;
    remove.title = "Удалить задачу";
    remove.setAttribute("aria-label", "Удалить задачу «" + task.text + "»");
    remove.innerHTML = DELETE_ICON;

    item.append(numberLabel, check, text, doneLabel, remove);
    return item;
  }

  function render(options) {
    var settings = options || {};
    var counts = core.getCounts(tasks);
    var visible = core.filterTasks(tasks, currentFilter);
    var orderByTaskId = new Map();
    var fragment = document.createDocumentFragment();

    tasks.forEach(function mapNumber(task, index) {
      orderByTaskId.set(task.id, String(index + 1).padStart(2, "0"));
    });

    elements.filterButtons.forEach(function updateFilter(button) {
      var selected = button.dataset.filter === currentFilter;
      button.classList.toggle("filter--active", selected);
      button.setAttribute("aria-pressed", String(selected));
    });

    elements.countAll.textContent = String(counts.all);
    elements.countActive.textContent = String(counts.active);
    elements.countDone.textContent = String(counts.done);
    elements.totalLabel.textContent =
      counts.all + " " + core.pluralize(counts.all, "запись", "записи", "записей");

    visible.forEach(function appendTask(task) {
      fragment.appendChild(createTaskElement(task, orderByTaskId.get(task.id), settings));
    });

    elements.taskList.replaceChildren(fragment);
    elements.taskList.hidden = visible.length === 0;
    elements.emptyState.hidden = visible.length !== 0;

    if (visible.length === 0) {
      var emptyContent = getEmptyContent(currentFilter);
      elements.emptyTitle.textContent = emptyContent.title;
      elements.emptyCopy.textContent = emptyContent.copy;
    }

    elements.visibleCount.textContent = "Показано " + visible.length + " из " + counts.all;
    elements.clearDone.hidden = counts.done === 0;

    var percentage = counts.all ? Math.round((counts.done / counts.all) * 100) : 0;
    elements.progressSentence.textContent = core.getProgressSentence(tasks);
    elements.progressFill.style.width = percentage + "%";
    elements.progressDone.textContent = "Сделано " + counts.done + " / " + counts.all;
    elements.progressLeft.textContent = "Осталось " + counts.active;
    elements.progressPanel.setAttribute(
      "aria-label",
      counts.all ? "Выполнено " + counts.done + " из " + counts.all : "Прогресс: задач пока нет",
    );
  }

  function findTaskButton(taskId, action) {
    var buttons = elements.taskList.querySelectorAll('button[data-action="' + action + '"]');

    for (var i = 0; i < buttons.length; i += 1) {
      if (buttons[i].dataset.taskId === taskId) {
        return buttons[i];
      }
    }

    return null;
  }

  function focusTaskActionAt(index, action) {
    var visible = core.filterTasks(tasks, currentFilter);

    if (!visible.length) {
      return false;
    }

    var safeIndex = Math.max(0, Math.min(index, visible.length - 1));
    var button = findTaskButton(visible[safeIndex].id, action);

    if (button) {
      button.focus({ preventScroll: true });
      return true;
    }

    return false;
  }

  function focusCurrentFilter() {
    var activeFilter = elements.filterGroup.querySelector(".filter--active");

    if (activeFilter) {
      activeFilter.focus({ preventScroll: true });
      return;
    }

    elements.input.focus({ preventScroll: true });
  }

  function handleSubmit(event) {
    event.preventDefault();
    var normalized = core.normalizeTaskText(elements.input.value);

    if (!normalized) {
      showFormError("Напишите, что нужно сделать, — хотя бы несколько слов.");
      elements.input.focus({ preventScroll: true });
      announce("Пустую задачу добавить нельзя.");
      return;
    }

    var result = core.addTask(tasks, normalized);
    tasks = result.tasks;
    clearFormError();
    elements.input.value = "";
    persist();

    if (currentFilter === "done") {
      currentFilter = "all";
    }

    render({ newTaskId: result.task.id });
    elements.input.focus({ preventScroll: true });
    announce("Добавлена задача: " + result.task.text);
  }

  function handleToggle(taskId, visibleIndex) {
    var next = core.toggleTask(tasks, taskId);

    if (next === tasks) {
      return;
    }

    var toggled = next.find(function find(task) {
      return task.id === taskId;
    });

    tasks = next;
    persist();
    render({ toggledTaskId: taskId });

    var sameButton = findTaskButton(taskId, "toggle");

    if (sameButton) {
      sameButton.focus({ preventScroll: true });
    } else if (!focusTaskActionAt(visibleIndex, "toggle")) {
      focusCurrentFilter();
    }

    announce(
      toggled && toggled.done
        ? "Готово: " + toggled.text
        : "Задача возвращена в работу: " + (toggled ? toggled.text : ""),
    );
  }

  function handleDelete(taskId, visibleIndex) {
    var result = core.removeTask(tasks, taskId);

    if (!result.removal) {
      return;
    }

    tasks = result.tasks;
    persist();
    pendingRemoval = result.removal;
    render();
    showUndoToast("Задача удалена.");

    if (!focusTaskActionAt(visibleIndex, "delete")) {
      focusCurrentFilter();
    }
  }

  function handleListClick(event) {
    var button = event.target.closest("button[data-action]");

    if (!button || !elements.taskList.contains(button)) {
      return;
    }

    var taskId = button.dataset.taskId;

    if (!taskId) {
      return;
    }

    var visible = core.filterTasks(tasks, currentFilter);
    var visibleIndex = visible.findIndex(function find(task) {
      return task.id === taskId;
    });

    if (button.dataset.action === "toggle") {
      handleToggle(taskId, visibleIndex);
    } else if (button.dataset.action === "delete") {
      handleDelete(taskId, visibleIndex);
    }
  }

  function handleFilterClick(event) {
    var button = event.target.closest("button[data-filter]");

    if (!button || !core.FILTERS.includes(button.dataset.filter)) {
      return;
    }

    if (button.dataset.filter === currentFilter) {
      return;
    }

    currentFilter = button.dataset.filter;
    render();

    var counts = core.getCounts(tasks);
    var count = counts[currentFilter];
    var label =
      currentFilter === "active" ? "активных" : currentFilter === "done" ? "выполненных" : "всего";
    announce("Показано " + count + " " + label + ".");
  }

  function handleClearDone() {
    var counts = core.getCounts(tasks);

    if (!counts.done) {
      return;
    }

    var result = core.clearDoneTasks(tasks);
    tasks = result.tasks;
    persist();
    pendingRemoval = result.removal;
    render();
    showUndoToast(
      counts.done === 1
        ? "Удалена одна выполненная задача."
        : "Удалены выполненные задачи: " + counts.done + ".",
    );
    focusCurrentFilter();
  }

  function clearToastTimer() {
    window.clearTimeout(toastTimer);
    toastTimer = 0;
  }

  function scheduleToastDismiss() {
    clearToastTimer();

    if (!pendingRemoval) {
      return;
    }

    toastTimer = window.setTimeout(function dismiss() {
      if (elements.toast.contains(document.activeElement) || elements.toast.matches(":hover")) {
        scheduleToastDismiss();
        return;
      }

      hideToast();
    }, TOAST_DURATION);
  }

  function showUndoToast(message) {
    elements.toastMessage.textContent = message;
    elements.toast.hidden = false;
    scheduleToastDismiss();
  }

  function hideToast() {
    clearToastTimer();
    pendingRemoval = null;
    elements.toast.hidden = true;
  }

  function handleUndo() {
    if (!pendingRemoval) {
      return;
    }

    var removal = pendingRemoval;
    var before = tasks;
    tasks = core.restoreTasks(tasks, removal);

    if (tasks === before) {
      hideToast();
      return;
    }

    var restoredCount = removal.entries.length;
    var firstId = removal.entries.slice().sort(function byIndex(a, b) {
      return a.index - b.index;
    })[0].task.id;

    persist();
    currentFilter = "all";
    hideToast();
    render();

    var restoredButton = findTaskButton(firstId, "toggle");

    if (restoredButton) {
      restoredButton.focus({ preventScroll: true });
    }

    announce(
      restoredCount === 1
        ? "Задача возвращена в список."
        : "Возвращено задач: " + restoredCount + ".",
    );
  }

  function handleStorageChange(event) {
    if (!storage || event.storageArea !== storage || event.key !== core.STORAGE_KEY) {
      return;
    }

    var result = core.parseStoredTasks(event.newValue);
    tasks = result.tasks;
    hideToast();

    if (!result.ok) {
      showStorageWarning(getStorageMessages(result.error));
    } else {
      hideStorageWarning();
    }

    render();
    announce("Список обновлён в другой вкладке.");
  }

  function bindEvents() {
    elements.form.addEventListener("submit", handleSubmit);
    elements.input.addEventListener("input", function clearOnInput() {
      if (elements.input.getAttribute("aria-invalid") === "true") {
        clearFormError();
      }
    });
    elements.taskList.addEventListener("click", handleListClick);
    elements.filterGroup.addEventListener("click", handleFilterClick);
    elements.clearDone.addEventListener("click", handleClearDone);
    elements.toastAction.addEventListener("click", handleUndo);
    elements.toast.addEventListener("mouseenter", clearToastTimer);
    elements.toast.addEventListener("mouseleave", scheduleToastDismiss);
    elements.toast.addEventListener("focusin", clearToastTimer);
    elements.toast.addEventListener("focusout", scheduleToastDismiss);
    window.addEventListener("storage", handleStorageChange);
  }

  function init() {
    setDateHeader();
    openStorage();

    var loaded = storage
      ? core.readTasksFromStorage(storage)
      : { tasks: [], ok: false, error: "unavailable" };

    tasks = loaded.tasks;

    if (!loaded.ok) {
      showStorageWarning(getStorageMessages(loaded.error));
    }

    bindEvents();
    render();
  }

  init();
})();
