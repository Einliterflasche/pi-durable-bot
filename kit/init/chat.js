import { follow, requests } from "./api.js";
import { composer } from "./composer.js";
import { mount } from "./creature.js";
import { markdown } from "./markdown.js";
import { thread } from "./thread.js";
import { W, alertBox, app, button, ended, end, facts, fill, h, icon, plain, reason, say, show, spinner, time } from "./ui.js";

const api = requests();
const { signal } = api;
const title = document.title;
const name = facts.name;

function close(done = false, elsewhere = false) {
  api.dispose();
  document.title = title;
  app.classList.remove("chat");
  app.removeAttribute("style");
  if (elsewhere) end(W.elsewhere, W.otherBrowser);
  else end(done ? W.chatDone : W.ended, facts.local ? W.newChatHere : W.newChat);
}

function stopped(result) {
  if (!result || signal.aborted) return true;
  if (result.code === "elsewhere") close(false, true);
  else if (ended(result)) close(result.code === "done");
  else return false;
  return true;
}

function start() {
  const go = app.querySelector("#go");
  const issue = app.querySelector("[role=alert]");
  app.querySelector("h1")?.focus();
  go.append(icon("arrow"));
  go.onclick = async () => {
    go.disabled = true;
    issue.replaceChildren();
    const result = await api.start();
    if (stopped(result)) return;
    if (result.ok) chat();
    else {
      go.disabled = false;
      issue.textContent = reason(result);
    }
  };
}

const isWorking = (task) => task.since != null && task.stoppedAt == null;

function taskStatus(task) {
  if (isWorking(task)) return "running";
  if (task.failed) return "failed";
  if (task.stoppedAt != null) return "stopped";
  return "done";
}

function shortModel(model) {
  if (!model) return "";
  const id = model.includes("/") ? model.split("/").slice(1).join("/") : model;
  return id.replace(/\s+E2E$/i, "");
}

function formatDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const hr = Math.floor(m / 60);
  return `${hr}h ${m % 60}m`;
}

function formatAgo(at, now) {
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function activityLine(task) {
  const act = task.activity;
  if (!act) return isWorking(task) ? "Running…" : "";
  if (act.calls?.length) {
    const c = act.calls[act.calls.length - 1];
    const target = c.inner || c;
    const head = target.command ? `${target.tool}: ${target.command}` : target.tool;
    return target.output?.line ? `${head} — ${target.output.line}` : head;
  }
  if (act.compacting) return "Compacting context…";
  if (act.model?.retry) return `Retrying… (${plain(act.model.retry.error, "error")})`;
  if (act.model) return "Thinking…";
  return isWorking(task) ? "Running…" : "";
}

function taskIconName(task) {
  const calls = task.activity?.calls;
  const last = calls?.length ? calls[calls.length - 1] : null;
  const tool = (last?.inner?.tool || last?.tool || "").toLowerCase();
  if (tool.includes("bash") || tool.includes("exec") || tool.includes("shell") || tool.includes("codemode")) return "terminal";
  if (tool.includes("public") || tool.includes("web") || tool.includes("search") || tool.includes("fetch") || tool.includes("mcp")) return "globe";
  if (tool.includes("read") || tool.includes("write") || tool.includes("edit") || tool.includes("file")) return "file";
  if (task.routine) return "clock";
  return "spark";
}

function chat() {
  const tasksStack = h("span.tasks-stack", { hidden: true });
  const tasksIdleIcon = h("span.tasks-idle-icon", {}, icon("tasks"));
  const tasksLabel = h("span.tasks-label", {}, "Tasks");
  const tasksBtn = h(
    "button.tasks-pill",
    {
      type: "button",
      "aria-expanded": "false",
      "aria-label": "Tasks",
      onclick: () => toggleDrawer(),
    },
    tasksIdleIcon,
    tasksStack,
    tasksLabel,
  );

  const info = h("div.info");
  const trouble = alertBox();
  const alerts = h("div.alerts", {}, info, trouble);

  // Quiet while the first history goes in; then new messages are announced.
  const log = h("div.log", { role: "log", "aria-label": title, "aria-relevant": "additions text", "aria-live": "off" });
  const sync = thread(api, log, stopped);
  const typing = h(
    "div.typing",
    { hidden: true, "aria-label": "Responding" },
    h("span"),
    h("span"),
    h("span"),
  );
  const blank = h("p.blank", {}, fill(W.emptyThread, { name }));
  const area = h("div.history", { tabindex: 0 }, h("div.column", {}, blank, log, typing));
  const jump = button(W.newMessages, scroll, "jump-pill");
  jump.hidden = true;
  const composeForm = composer(api, stopped, scroll);
  const footer = h("footer", {}, jump, composeForm);

  // Cute character perched in the horizontal center at the top of the chat (no top bar).
  const mascotSlot = h("div.mascot", { "aria-hidden": "true" });
  const mascotStage = h("div.mascot-stage", {}, mascotSlot);

  // Floating left-centered Tasks button that expands in-place into a card widget.
  const drawerBackdrop = h("div.drawer-backdrop", { hidden: true, onclick: () => closeDrawer() });
  const drawerTitle = h("h2.drawer-title", {}, "Tasks");
  const drawerBack = button(icon("back"), () => showTaskList(), "icon-btn");
  drawerBack.hidden = true;
  drawerBack.setAttribute("aria-label", "Back to tasks");
  const drawerBusy = h("span.drawer-busy", { hidden: true }, spinner());
  const drawerStop = button("Stop", () => stopSelectedTask(), "stop-btn");
  drawerStop.hidden = true;
  const drawerClose = button(icon("close"), () => closeDrawer(), "icon-btn");
  drawerClose.setAttribute("aria-label", "Close tasks");
  const drawerHead = h("div.drawer-head", {}, drawerBack, drawerTitle, drawerBusy, drawerStop, drawerClose);
  const drawerBody = h("div.drawer-body");
  const drawer = h("aside.drawer", { hidden: true, role: "dialog", "aria-label": "Tasks" }, drawerHead, drawerBody);
  const tasksDock = h("div.tasks-dock", {}, tasksBtn, drawer);

  app.classList.add("chat");
  show(mascotStage, alerts, area, footer, drawerBackdrop, tasksDock);
  const composeInput = composeForm.querySelector("textarea");
  const creature = mount(mascotSlot, { input: composeInput, signal });
  // Gentle periodic blinking (creature.js only blinks once on mount).
  let blinkTimer = null;
  let blinkOffTimer = null;
  function scheduleBlink() {
    if (signal.aborted || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    blinkTimer = setTimeout(() => {
      creature.flag("blink", true);
      blinkOffTimer = setTimeout(() => {
        creature.flag("blink", false);
        scheduleBlink();
      }, 130);
    }, 4200 + Math.random() * 3400);
  }
  scheduleBlink();
  signal.addEventListener("abort", () => {
    clearTimeout(blinkTimer);
    clearTimeout(blinkOffTimer);
  });

  let pokeTimer = null;
  mascotSlot.addEventListener(
    "click",
    () => {
      if (current?.busy) return;
      creature.flag("powered", false);
      void mascotSlot.offsetWidth;
      creature.flag("powered", true);
      creature.eyes("happy");
      clearTimeout(pokeTimer);
      pokeTimer = setTimeout(() => {
        creature.eyes(composeInput?.value ? "shine" : "");
      }, 750);
    },
    { signal },
  );
  signal.addEventListener("abort", () => clearTimeout(pokeTimer));

  let drawerOpen = false;
  let selectedTaskId = null;
  let tasks = [];
  let detailTimer = null;
  let detailSeq = 0;
  let lastDetailKey = null;
  let morphTimer = null;
  let closeTimer = null;
  let skew = 0;
  let openDetailTask = null;

  function clearDrawerMorph() {
    if (morphTimer !== null) {
      clearTimeout(morphTimer);
      morphTimer = null;
    }
    drawer.style.transition = "";
    drawer.style.height = "";
  }

  function lockDrawerHeight() {
    if (drawer.hidden) return;
    if (morphTimer !== null) {
      clearTimeout(morphTimer);
      morphTimer = null;
    }
    const hNow = drawer.getBoundingClientRect().height;
    if (hNow > 0) {
      drawer.style.transition = "";
      drawer.style.height = `${hNow}px`;
    }
  }

  function morphDrawerContent(updateFn, resetScroll = false) {
    if (drawer.hidden) {
      updateFn();
      if (resetScroll) drawerBody.scrollTop = 0;
      return;
    }
    if (morphTimer !== null) {
      clearTimeout(morphTimer);
      morphTimer = null;
    }
    const startH = drawer.getBoundingClientRect().height;
    updateFn();
    if (resetScroll) drawerBody.scrollTop = 0;
    if (startH <= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      clearDrawerMorph();
      return;
    }
    drawer.style.transition = "none";
    drawer.style.height = "auto";
    const targetH = drawer.getBoundingClientRect().height;
    if (Math.abs(targetH - startH) < 1) {
      clearDrawerMorph();
      return;
    }
    drawer.style.height = `${startH}px`;
    void drawer.offsetHeight;
    drawer.style.transition = "height 220ms cubic-bezier(0.2, 0.85, 0.3, 1)";
    drawer.style.height = `${targetH}px`;
    morphTimer = setTimeout(() => {
      morphTimer = null;
      drawer.style.transition = "";
      drawer.style.height = "";
    }, 235);
  }

  function openDrawer(taskId = null) {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    clearDrawerMorph();
    drawer.classList.remove("closing");
    drawerBackdrop.classList.remove("closing");
    tasksBtn.classList.remove("returning");
    drawerOpen = true;
    drawerBackdrop.hidden = false;
    tasksBtn.hidden = true;
    drawer.hidden = false;
    tasksBtn.setAttribute("aria-expanded", "true");
    if (taskId) openTask(taskId);
    else showTaskList(false);
  }

  function closeDrawer() {
    if (!drawerOpen) return;
    drawerOpen = false;
    selectedTaskId = null;
    openDetailTask = null;
    detailSeq++;
    stopDetailPolling();
    drawerBusy.hidden = true;
    drawerBody.classList.remove("loading");
    tasksBtn.setAttribute("aria-expanded", "false");

    const finishClose = () => {
      closeTimer = null;
      clearDrawerMorph();
      drawer.classList.remove("closing");
      drawerBackdrop.classList.remove("closing");
      drawerBackdrop.hidden = true;
      drawer.hidden = true;
      tasksBtn.hidden = false;
      tasksBtn.classList.remove("returning");
      void tasksBtn.offsetWidth;
      tasksBtn.classList.add("returning");
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finishClose();
      return;
    }
    drawer.classList.add("closing");
    drawerBackdrop.classList.add("closing");
    closeTimer = setTimeout(finishClose, 180);
  }

  function toggleDrawer() {
    if (drawerOpen) closeDrawer();
    else openDrawer();
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && drawerOpen && !e.isComposing) {
        e.preventDefault();
        if (selectedTaskId) showTaskList();
        else closeDrawer();
      }
    },
    { signal },
  );

  function stopDetailPolling() {
    if (detailTimer !== null) {
      clearInterval(detailTimer);
      detailTimer = null;
    }
  }

  function showTaskList(animate = true) {
    selectedTaskId = null;
    openDetailTask = null;
    lastDetailKey = null;
    detailSeq++;
    stopDetailPolling();
    drawerBusy.hidden = true;
    drawerBody.classList.remove("loading");
    drawerBack.hidden = true;
    drawerStop.hidden = true;
    drawerTitle.textContent = "Tasks";
    if (animate) morphDrawerContent(renderTaskList, true);
    else {
      renderTaskList();
      drawerBody.scrollTop = 0;
    }
  }

  function openTask(id) {
    selectedTaskId = id;
    openDetailTask = null;
    lastDetailKey = null;
    stopDetailPolling();
    lockDrawerHeight();
    drawerBack.hidden = false;
    drawerStop.hidden = true;
    drawerTitle.textContent = "Task";
    drawerBusy.hidden = false;
    drawerBody.classList.add("loading");
    void fetchTaskDetail(id, true);
    detailTimer = setInterval(() => {
      if (!drawerOpen || selectedTaskId !== id) return stopDetailPolling();
      const summary = tasks.find((t) => t.id === id);
      if (summary && !isWorking(summary)) return stopDetailPolling();
      void fetchTaskDetail(id, false);
    }, 1500);
  }

  async function stopSelectedTask() {
    if (!selectedTaskId) return;
    const id = selectedTaskId;
    drawerStop.disabled = true;
    drawerStop.textContent = "Stopping…";
    const result = await api.stopTask(id);
    if (stopped(result)) return;
    drawerStop.disabled = false;
    drawerStop.textContent = "Stop";
    if (selectedTaskId === id) void fetchTaskDetail(id, false);
  }

  async function fetchTaskDetail(id, initial = false) {
    const seq = ++detailSeq;
    const result = await api.task(id);
    if (stopped(result) || seq !== detailSeq || !drawerOpen || selectedTaskId !== id) return;
    drawerBusy.hidden = true;
    drawerBody.classList.remove("loading");
    if (!result.ok) {
      morphDrawerContent(() => {
        drawerBody.replaceChildren(h("p.drawer-empty", {}, reason(result, "Could not load task.")));
      }, initial);
      return;
    }
    const key = JSON.stringify({ task: result.task, steps: result.steps });
    if (key === lastDetailKey) {
      if (initial) clearDrawerMorph();
      return;
    }
    lastDetailKey = key;
    if (initial) {
      morphDrawerContent(() => renderTaskDetail(result.task, result.steps || []), true);
    } else {
      renderTaskDetail(result.task, result.steps || []);
    }
  }

  // Keep running task durations fresh while the widget is open (text-only update, no redraw).
  const durationTick = setInterval(() => {
    if (!drawerOpen) return;
    const now = Date.now() - skew;
    if (selectedTaskId && openDetailTask && isWorking(openDetailTask)) {
      const el = drawerBody.querySelector(".task-detail-dur");
      if (el) el.textContent = formatDuration(now - (openDetailTask.since ?? openDetailTask.startedAt));
    } else if (!selectedTaskId) {
      for (const el of drawerBody.querySelectorAll("[data-running-since]")) {
        const since = Number(el.dataset.runningSince);
        if (Number.isFinite(since)) el.textContent = formatDuration(now - since);
      }
    }
  }, 1000);
  signal.addEventListener("abort", () => clearInterval(durationTick));

  function renderTaskList() {
    if (!drawerOpen || selectedTaskId !== null) return;
    const now = Date.now() - skew;
    const running = tasks.filter(isWorking);
    const recent = tasks.filter((t) => !isWorking(t));
    if (running.length === 0 && recent.length === 0) {
      drawerBody.replaceChildren(h("p.drawer-empty", {}, "No tasks yet."));
      return;
    }
    const frag = document.createDocumentFragment();
    const makeRow = (task) => {
      const st = taskStatus(task);
      const model = shortModel(task.model);
      const working = isWorking(task);
      const sinceAt = task.since ?? task.startedAt;
      const metaNodes = [];
      if (model) metaNodes.push(model);
      if (task.routine) metaNodes.push("routine");
      const metaEl = h("div.task-row-meta");
      if (metaNodes.length) metaEl.append(metaNodes.join(" · ") + " · ");
      if (working) {
        metaEl.append(h("span", { "data-running-since": String(sinceAt) }, formatDuration(now - sinceAt)));
      } else {
        const when = task.endedAt
          ? `${formatDuration(task.endedAt - task.startedAt)} · ${formatAgo(task.endedAt, now)}`
          : formatAgo(task.startedAt, now);
        metaEl.append(when);
      }
      const live = working ? activityLine(task) : task.failed ? plain(task.failed, "Failed") : "";
      return h(
        "button.task-row",
        { type: "button", onclick: () => openTask(task.id) },
        h("span.task-dot", { "data-status": st }),
        h(
          "div.task-row-main",
          {},
          h("div.task-row-title", {}, task.title || task.id),
          metaEl,
          live && h("div.task-row-live", { "data-error": task.failed ? "true" : undefined }, live),
        ),
        icon("next"),
      );
    };
    if (running.length) {
      frag.append(h("div.drawer-section", {}, "Running"));
      for (const task of running) frag.append(makeRow(task));
    }
    if (recent.length) {
      frag.append(h("div.drawer-section", {}, "Recent"));
      for (const task of recent) frag.append(makeRow(task));
    }
    drawerBody.replaceChildren(frag);
  }

  function renderTaskDetail(task, steps) {
    openDetailTask = task;
    const now = Date.now() - skew;
    const working = isWorking(task);
    const st = taskStatus(task);
    drawerTitle.textContent = "Task";
    drawerStop.hidden = !working;
    if (!working) stopDetailPolling();

    const model = shortModel(task.model);
    const dur = working
      ? formatDuration(now - (task.since ?? task.startedAt))
      : task.endedAt
        ? formatDuration(task.endedAt - task.startedAt)
        : "";
    const metaBase = [st, model, task.thinking && task.thinking !== "low" ? task.thinking : ""].filter(Boolean).join(" · ");
    const metaEl = h("div.task-detail-meta", {}, h("span.task-dot", { "data-status": st }), h("span", {}, metaBase));
    if (dur) metaEl.append(" · ", h("span.task-detail-dur", {}, dur));

    const wrap = h("div.task-detail");
    wrap.append(
      h(
        "div.task-detail-head",
        {},
        h("div.task-detail-title", {}, task.title || task.id),
        metaEl,
      ),
    );

    if (task.failed) {
      wrap.append(h("div.task-error", {}, plain(task.failed, "Task failed.")));
    }

    if (steps.length === 0 && !working) {
      wrap.append(h("p.drawer-empty", {}, "No recorded steps."));
    }

    const timeline = h("div.task-timeline");
    let firstBrief = true;
    for (const step of steps) {
      if (step.kind === "brief") {
        const label = firstBrief ? "Prompt" : "Update";
        firstBrief = false;
        const short = step.text.length <= 260;
        const det = h(
          "details.task-brief",
          { open: short ? true : undefined },
          h("summary", {}, h("span.step-label", {}, label), step.at && h("small", {}, time(step.at))),
          h("div.step-prose", {}, step.text),
        );
        timeline.append(det);
      } else if (step.kind === "tool") {
        const det = h(
          "details.task-tool",
          { "data-error": step.error ? "true" : undefined },
          h(
            "summary",
            {},
            h("span.tool-badge", {}, step.tool),
            step.command && h("span.tool-cmd", {}, step.command),
            step.error && h("span.tool-err", {}, "error"),
          ),
        );
        if (step.command) det.append(h("pre.tool-pre.tool-in", {}, step.command));
        if (step.output) det.append(h("pre.tool-pre.tool-out", {}, step.output));
        else det.append(h("div.tool-empty", {}, working ? "Running…" : "No output."));
        timeline.append(det);
      } else if (step.kind === "note") {
        const body = h("div.body");
        body.append(markdown(step.text));
        timeline.append(h("div.task-note", {}, body));
      }
    }

    if (working) {
      const liveText = activityLine(task);
      const calls = task.activity?.calls || [];
      const liveCard = h(
        "div.task-live-card",
        {},
        h(
          "div.task-live-row",
          {},
          h("span.task-dot", { "data-status": "running" }),
          h("div.task-live-text", {}, liveText || "Running…"),
        ),
      );
      if (calls.length) {
        const last = calls[calls.length - 1];
        const target = last.inner || last;
        if (target.output?.line) {
          liveCard.append(h("pre.tool-pre.tool-out", {}, target.output.line));
        }
      }
      timeline.append(liveCard);
    }

    wrap.append(timeline);
    const keepBottom = drawerBody.scrollHeight - drawerBody.clientHeight - drawerBody.scrollTop < 40;
    drawerBody.replaceChildren(wrap);
    if (keepBottom && working) drawerBody.scrollTop = drawerBody.scrollHeight;
  }

  function updateTasks(next) {
    if (!Array.isArray(next)) return;
    tasks = next;
    const running = tasks.filter(isWorking);
    const hasRunning = running.length > 0;
    tasksBtn.classList.toggle("active", hasRunning);
    tasksIdleIcon.hidden = hasRunning;
    tasksStack.hidden = !hasRunning;
    if (hasRunning) {
      const shown = running.slice(0, 4);
      const chips = shown.map((task) => {
        const tip = `${task.title || task.id}${activityLine(task) ? ` — ${activityLine(task)}` : ""}`;
        return h("span.task-avatar", { title: tip }, icon(taskIconName(task)));
      });
      if (running.length > 4) {
        chips.push(h("span.task-avatar.more", { title: `${running.length} running tasks` }, `+${running.length - 4}`));
      }
      tasksStack.replaceChildren(...chips);
      tasksLabel.textContent = running.length === 1 ? "1 running" : `${running.length} running`;
    } else {
      tasksStack.replaceChildren();
      tasksLabel.textContent = "Tasks";
    }
    if (drawerOpen) {
      if (selectedTaskId && drawerBusy.hidden) void fetchTaskDetail(selectedTaskId, false);
      else if (!selectedTaskId) renderTaskList();
    }
  }

  let pinned = true;
  let unread = 0;
  function scroll() {
    area.scrollTop = area.scrollHeight;
    jump.hidden = pinned = true;
  }
  area.onscroll = () => {
    pinned = area.scrollHeight - area.clientHeight - area.scrollTop < 45;
    if (pinned) jump.hidden = true;
  };
  const size = new ResizeObserver(() => {
    if (pinned) scroll();
  });
  size.observe(area);
  size.observe(log);
  signal.addEventListener("abort", () => size.disconnect());
  if (window.visualViewport) {
    function sizeToKeyboard() {
      app.style.height = visualViewport.height + "px";
      app.style.top = visualViewport.offsetTop + "px";
    }
    sizeToKeyboard();
    visualViewport.addEventListener("resize", sizeToKeyboard, { signal });
    visualViewport.addEventListener("scroll", sizeToKeyboard, { signal });
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) {
        unread = 0;
        document.title = title;
      }
    },
    { signal },
  );

  let current;
  let lastStatus;
  function status(value) {
    const key = JSON.stringify(value);
    if (key === lastStatus) return;
    lastStatus = key;
    current = value;
    const { running, busy, waiting, holds, lastError, definitionError, notRunning } = value;
    const kind = !running
      ? "off"
      : waiting
        ? "waiting"
        : busy
          ? "working"
          : lastError
            ? "stopped"
            : holds?.length
              ? "held"
              : "online";
    typing.hidden = kind !== "working";
    creature.flag("thinking", kind === "working");
    if (kind === "working" && pinned) scroll();
    say(kind === "working" ? "" : W[kind] || "");
    info.replaceChildren();
    const banner = (...parts) => info.append(h("p.banner", {}, parts.filter(Boolean).join(" ")));
    if (!running) banner(notRunning && plain(notRunning, W.off), fill(W.queued, facts));
    else if (waiting) {
      const until = waiting.until && time(waiting.until);
      const next = waiting.next && time(waiting.next);
      banner(
        plain(waiting.cause, W.waiting),
        until && until !== next && fill(W.until, { time: until }),
        next ? fill(W.next, { name, time: next }) : fill(W.waitingNote, facts),
        W.kept,
      );
    } else if (kind === "stopped") banner(plain(lastError.error, W.noAnswer));
    if (running && definitionError) banner(fill(W.brokenDefinition, { name, error: plain(definitionError) }));
    for (const hold of holds || []) banner(W.held, "·", hold.model, "·", plain(hold.why));
  }

  function receive(data) {
    if (stopped(data)) return false;
    if (!data.status || !Array.isArray(data.lines) || !Array.isArray(data.open)) return offline({ code: "offline" });
    const first = !current;
    if (typeof data.now === "number") skew = Date.now() - data.now;
    trouble.replaceChildren();
    status(data.status);
    updateTasks(data.tasks || []);
    const count = sync(data.lines, data.open);
    blank.hidden = !!log.childElementCount;
    if (first) log.setAttribute("aria-live", "polite");
    if (first || pinned) scroll();
    else if (count) jump.hidden = false;
    if (!first && document.hidden && count) {
      unread += count;
      document.title = `(${unread}) ${title}`;
    }
  }

  function offline(result, failures) {
    if (stopped(result)) return false;
    if (result.code === "not-running") {
      trouble.replaceChildren();
      return status({ running: false });
    }
    lastStatus = null;
    typing.hidden = true;
    creature.flag("thinking", false);
    info.replaceChildren();
    const text = facts.quickTunnel && failures > 1 ? W.disconnected + " " + W.tunnelRestart : W.disconnected;
    if (trouble.textContent !== text) trouble.textContent = text;
  }

  follow(api, undefined, receive, offline);
}

if (facts.mine) chat();
else start();
