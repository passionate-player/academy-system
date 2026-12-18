(function () {
  "use strict";

  const STORAGE_KEY = "academy_system_state_v1";

  const WEEKDAYS = [
    { id: 1, short: "一", label: "周一" },
    { id: 2, short: "二", label: "周二" },
    { id: 3, short: "三", label: "周三" },
    { id: 4, short: "四", label: "周四" },
    { id: 5, short: "五", label: "周五" },
    { id: 6, short: "六", label: "周六" },
    { id: 7, short: "日", label: "周日" }
  ];

  function getTodayWeekdayId() {
    const d = new Date().getDay();
    return d === 0 ? 7 : d;
  }

  function getMaxScheduleDays(course) {
    return Math.min(7, Math.max(1, Number(course && course.durationDays) || 1));
  }

  function formatScheduleSummary(course) {
    const days = Array.isArray(course.scheduleDays) ? course.scheduleDays : [];
    const dayLabels = days
      .map((id) => {
        const found = WEEKDAYS.find((w) => w.id === id);
        return found ? found.label : "";
      })
      .filter(Boolean);
    const timeStr = (course.scheduleTime || "").trim();
    if (dayLabels.length === 0 && !timeStr) return "未安排上课时间";
    if (dayLabels.length === 0) return `未选星期 · ${timeStr}`;
    return timeStr ? `${dayLabels.join("、")} · ${timeStr}` : dayLabels.join("、");
  }

  const DEFAULT_LOCKBOX_TEXTS = {
    navName: "学习锁盒",
    subtitle: "上传或拍摄图片并设定封存倒计时，倒计时结束前图片将被隐藏；系统自动统计每次封存时长与累计总封存时长。",
    createTitle: "📦 新建图片封存",
    sealedTitleDefault: "学习锁盒已封存",
    sealedHint: "图片已安全封存隐藏，倒计时归零后自动展示",
    sealButtonText: "🔒 立即封存图片",
    unlockedPrefix: "🔓 已解锁展示",
    finishButtonText: "收起并开启新的封存"
  };

  function normalizeConfig(config) {
    if (!config) return config;
    if (config.settings) {
      config.settings.lockbox = Object.assign({}, DEFAULT_LOCKBOX_TEXTS, config.settings.lockbox || {});
    }
    if (!Array.isArray(config.courses)) return config;
    config.courses.forEach((c) => {
      const maxDays = getMaxScheduleDays(c);
      if (!Array.isArray(c.scheduleDays)) {
        c.scheduleDays = [];
      } else {
        c.scheduleDays = Array.from(
          new Set(c.scheduleDays.map((n) => Number(n)).filter((n) => n >= 1 && n <= 7))
        )
          .sort((a, b) => a - b)
          .slice(0, maxDays);
      }
      if (typeof c.scheduleTime !== "string") c.scheduleTime = "";
      if (typeof c.image !== "string") c.image = "";
    });
    return config;
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function uid(prefix) {
    return prefix + "-" + Math.random().toString(36).slice(2, 9);
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function createInitialLockbox() {
    return {
      activeLock: null,
      unlockedBox: null,
      history: [],
      totalLockedSeconds: 0
    };
  }

  function createInitialProgress() {
    return {
      enrolledCourses: {},
      passedCourseIds: [],
      pendingPenalties: [],
      completedPenalties: [],
      lastRouletteDate: null,
      rouletteHistory: [],
      graduationCheckedIds: [],
      graduated: false,
      graduatedAt: null,
      certificateNote: "",
      lockbox: createInitialLockbox()
    };
  }

  function normalizeProgress(progress) {
    if (!progress) return createInitialProgress();
    if (!progress.lockbox || typeof progress.lockbox !== "object") {
      progress.lockbox = createInitialLockbox();
    } else {
      if (!Array.isArray(progress.lockbox.history)) progress.lockbox.history = [];
      if (typeof progress.lockbox.totalLockedSeconds !== "number") {
        progress.lockbox.totalLockedSeconds = progress.lockbox.history.reduce(
          (sum, item) => sum + (Number(item.durationSeconds) || 0),
          0
        );
      }
    }
    return progress;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.config && parsed.progress) {
          normalizeConfig(parsed.config);
          normalizeProgress(parsed.progress);
          return parsed;
        }
      }
    } catch (err) {
      console.warn("读取本地存档失败，将使用默认数据:", err);
    }
    return {
      config: normalizeConfig(deepClone(window.DEFAULT_ACADEMY_DATA)),
      progress: createInitialProgress()
    };
  }

  let state = loadState();
  let currentView = "dashboard";
  let currentEditorTab = "general";
  let courseFilter = { tier: "all", major: "all", status: "all", search: "" };
  let scheduleFilter = "all"; // "all" | "enrolled" | "active"
  let pendingImageCourseId = null;
  let lockboxDraft = { title: "", image: "", mosaicPreview: "", days: 0, hours: 1, minutes: 0, seconds: 0 };
  let activeCameraStream = null;
  let activeCameraRaf = null;
  let wheelRotation = 0;
  let isSpinning = false;

  function stopCameraStream() {
    if (activeCameraRaf) {
      cancelAnimationFrame(activeCameraRaf);
      activeCameraRaf = null;
    }
    if (activeCameraStream) {
      activeCameraStream.getTracks().forEach((t) => t.stop());
      activeCameraStream = null;
    }
  }

  function formatDuration(totalSeconds) {
    const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const parts = [];
    if (d > 0) parts.push(`${d}天`);
    if (h > 0 || d > 0) parts.push(`${h}小时`);
    if (m > 0 || h > 0 || d > 0) parts.push(`${m}分`);
    parts.push(`${s}秒`);
    return parts.join(" ");
  }

  function formatCountdown(remainingMs) {
    const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
    const d = Math.floor(totalSec / 86400);
    const h = String(Math.floor((totalSec % 86400) / 3600)).padStart(2, "0");
    const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    return d > 0 ? `${d}天 ${h}:${m}:${s}` : `${h}:${m}:${s}`;
  }

  function checkLockboxCompletion() {
    const lb = state.progress.lockbox;
    if (!lb || !lb.activeLock) return false;
    const now = Date.now();
    if (now >= lb.activeLock.unlockAt) {
      const done = lb.activeLock;
      const record = {
        id: done.id,
        title: done.title || "未命名封存",
        image: done.image,
        durationSeconds: done.durationSeconds,
        startedAt: done.startedAt,
        unlockedAt: now
      };
      lb.activeLock = null;
      lb.unlockedBox = record;
      lb.history.unshift(record);
      lb.totalLockedSeconds = (Number(lb.totalLockedSeconds) || 0) + (Number(done.durationSeconds) || 0);
      saveState();
      showToast(`🔓 学习锁盒《${record.title}》倒计时结束，已自动解锁！`, "success");
      return true;
    }
    return false;
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      showToast("本地保存失败（可能是图片总容量超出浏览器限制，建议改用图片链接或删除部分图片）", "danger");
    }
    updateGlobalChrome();
  }

  function compressImageFile(file, maxWidth, quality, callback) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        try {
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          callback(null, dataUrl);
        } catch (err) {
          callback(err);
        }
      };
      img.onerror = () => callback(new Error("无法读取该图片文件"));
      img.src = reader.result;
    };
    reader.onerror = () => callback(new Error("文件读取失败"));
    reader.readAsDataURL(file);
  }

  function triggerImageUpload(courseId) {
    pendingImageCourseId = courseId;
    const input = document.getElementById("courseImageInput");
    if (input) {
      input.value = "";
      input.click();
    }
  }

  function openImageUrlModal(courseId, onSaved) {
    const course = state.config.courses.find((c) => c.id === courseId);
    if (!course) return;
    openModal({
      title: `🖼️ 设置《${course.name}》图片链接`,
      bodyHtml: `
        <div class="form-group">
          <label>粘贴图片网址 (https://...)</label>
          <input type="url" class="text-input" id="modalImageUrlInput" placeholder="https://example.com/image.jpg" value="${escapeHtml(course.image && !course.image.startsWith("data:") ? course.image : "")}" />
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin:8px 0 0;">提示：使用图片链接几乎不占用本地存储空间。</p>
      `,
      footerButtons: [
        { label: "取消", className: "btn-outline", onClick: closeModal },
        {
          label: "保存图片",
          className: "btn-primary",
          onClick: () => {
            const val = (document.getElementById("modalImageUrlInput").value || "").trim();
            if (!val) {
              showToast("请输入有效的图片链接", "warning");
              return;
            }
            course.image = val;
            saveState();
            closeModal();
            showToast("课程图片已更新", "success");
            if (onSaved) onSaved();
            else renderCurrentView();
          }
        }
      ]
    });
  }

  function removeCourseImage(courseId, onSaved) {
    const course = state.config.courses.find((c) => c.id === courseId);
    if (!course) return;
    course.image = "";
    saveState();
    showToast("已删除课程图片", "warning");
    if (onSaved) onSaved();
    else renderCurrentView();
  }

  function toggleCourseDay(course, dayId) {
    if (!Array.isArray(course.scheduleDays)) course.scheduleDays = [];
    if (course.scheduleDays.includes(dayId)) {
      course.scheduleDays = course.scheduleDays.filter((d) => d !== dayId);
      saveState();
      return true;
    }
    const maxDays = getMaxScheduleDays(course);
    if (course.scheduleDays.length >= maxDays) {
      showToast(`该课程周期为 ${course.durationDays} 天，最多只能选择 ${maxDays} 个上课星期`, "warning");
      return false;
    }
    course.scheduleDays.push(dayId);
    course.scheduleDays.sort((a, b) => a - b);
    saveState();
    return true;
  }

  // ==================== 核心业务计算 ====================

  function getTierMap() {
    const map = {};
    for (const t of state.config.settings.tiers) {
      map[t.id] = t;
    }
    return map;
  }

  function getCourseMap() {
    const map = {};
    for (const c of state.config.courses) {
      map[c.id] = c;
    }
    return map;
  }

  function getTotalCredits() {
    const tierMap = getTierMap();
    const courseMap = getCourseMap();
    let total = 0;
    for (const cid of state.progress.passedCourseIds) {
      const c = courseMap[cid];
      if (c && tierMap[c.tierId]) {
        total += Number(tierMap[c.tierId].credits) || 0;
      }
    }
    return total;
  }

  function isTierUnlocked(tierId) {
    const tierMap = getTierMap();
    const tier = tierMap[tierId];
    if (!tier) return true;
    return getTotalCredits() >= (Number(tier.unlockCredits) || 0);
  }

  function getCourseStatus(course) {
    if (state.progress.passedCourseIds.includes(course.id)) return "passed";
    if (state.progress.enrolledCourses[course.id]) return "enrolled";
    if (!isTierUnlocked(course.tierId)) return "locked";
    return "available";
  }

  function getMajorsForCourse(courseId) {
    return state.config.majors.filter((m) => m.requiredCourseIds.includes(courseId));
  }

  function getAllRequiredCourseIds() {
    const courseMap = getCourseMap();
    const set = new Set();
    for (const m of state.config.majors) {
      for (const cid of m.requiredCourseIds) {
        if (courseMap[cid]) set.add(cid);
      }
    }
    return Array.from(set);
  }

  function getGraduationStatus() {
    const credits = getTotalCredits();
    const targetCredits = Number(state.config.settings.graduationCredits) || 210;
    const reqIds = getAllRequiredCourseIds();
    const passedReq = reqIds.filter((id) => state.progress.passedCourseIds.includes(id));
    const creditsOk = credits >= targetCredits;
    const majorsOk = passedReq.length === reqIds.length;
    return {
      credits,
      targetCredits,
      creditsOk,
      reqTotal: reqIds.length,
      reqPassed: passedReq.length,
      majorsOk,
      eligible: creditsOk && majorsOk
    };
  }

  function assignPenalties(count, sourceLabel) {
    const pool = state.config.penalties;
    if (!pool || pool.length === 0 || count <= 0) return [];
    const drawn = [];
    for (let i = 0; i < count; i++) {
      const item = pool[Math.floor(Math.random() * pool.length)];
      const entry = {
        uid: uid("pen"),
        text: item.text,
        source: sourceLabel,
        createdAt: new Date().toLocaleString()
      };
      state.progress.pendingPenalties.unshift(entry);
      drawn.push(entry);
    }
    saveState();
    return drawn;
  }

  // ==================== 通知与弹窗 ====================

  function showToast(message, type = "") {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast " + type;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3000);
  }

  function openModal({ title, bodyHtml, footerButtons }) {
    const backdrop = document.getElementById("modalBackdrop");
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = bodyHtml;
    const footer = document.getElementById("modalFooter");
    footer.innerHTML = "";
    (footerButtons || [{ label: "确定", className: "btn-primary", onClick: closeModal }]).forEach((btnCfg) => {
      const btn = document.createElement("button");
      btn.className = "btn " + (btnCfg.className || "btn-outline");
      btn.textContent = btnCfg.label;
      btn.addEventListener("click", () => {
        if (btnCfg.onClick) btnCfg.onClick();
      });
      footer.appendChild(btn);
    });
    backdrop.classList.remove("hidden");
  }

  function closeModal() {
    stopCameraStream();
    document.getElementById("modalBackdrop").classList.add("hidden");
  }

  // ==================== 全局顶部/侧栏更新 ====================

  function updateGlobalChrome() {
    const { academyName, academySubtitle, graduationCredits } = state.config.settings;
    const credits = getTotalCredits();
    const pct = Math.min(100, Math.round((credits / (graduationCredits || 1)) * 100));
    const pendingCount = state.progress.pendingPenalties.length;

    document.title = `${academyName} - 课程与学分管理系统`;
    document.getElementById("sidebarAcademyName").textContent = academyName;
    document.getElementById("sidebarAcademySubtitle").textContent = academySubtitle || "";
    document.getElementById("mobileAcademyName").textContent = academyName;
    document.getElementById("navCredits").textContent = credits;
    document.getElementById("navMaxCredits").textContent = graduationCredits;
    document.getElementById("mobileCredits").textContent = `${credits} / ${graduationCredits}`;
    document.getElementById("navProgressFill").style.width = pct + "%";

    const navPenaltyBadge = document.getElementById("navPenaltyBadge");
    navPenaltyBadge.textContent = `待办处分: ${pendingCount}`;
    navPenaltyBadge.classList.toggle("danger", pendingCount > 0);

    const menuPenaltyCount = document.getElementById("menuPenaltyCount");
    menuPenaltyCount.textContent = pendingCount;
    menuPenaltyCount.classList.toggle("hidden", pendingCount === 0);

    const lockboxLabel = document.getElementById("navLockboxLabel");
    if (lockboxLabel && state.config.settings.lockbox) {
      lockboxLabel.textContent = state.config.settings.lockbox.navName || "学习锁盒";
    }

    const lockboxBadge = document.getElementById("menuLockboxBadge");
    if (lockboxBadge && state.progress.lockbox) {
      const lb = state.progress.lockbox;
      if (lb.activeLock) {
        lockboxBadge.textContent = "🔒";
        lockboxBadge.style.background = "var(--primary)";
        lockboxBadge.classList.remove("hidden");
      } else if (lb.unlockedBox) {
        lockboxBadge.textContent = "🔓";
        lockboxBadge.style.background = "var(--success)";
        lockboxBadge.classList.remove("hidden");
      } else {
        lockboxBadge.classList.add("hidden");
      }
    }
  }

  function switchView(viewName) {
    currentView = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById("view-" + viewName);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    document.getElementById("sidebar").classList.remove("open");
    renderCurrentView();
  }

  function renderCurrentView() {
    updateGlobalChrome();
    if (currentView === "dashboard") renderDashboard();
    else if (currentView === "courses") renderCourses();
    else if (currentView === "schedule") renderSchedule();
    else if (currentView === "lockbox") renderLockbox();
    else if (currentView === "roulette") renderRoulette();
    else if (currentView === "penalties") renderPenalties();
    else if (currentView === "graduation") renderGraduation();
    else if (currentView === "editor") renderEditor();
  }

  // ==================== 视图 1：学院总览 ====================

  function renderDashboard() {
    const container = document.getElementById("view-dashboard");
    const grad = getGraduationStatus();
    const enrolledCount = Object.keys(state.progress.enrolledCourses).length;
    const passedCount = state.progress.passedCourseIds.length;
    const pendingPenalties = state.progress.pendingPenalties.length;
    const spunToday = state.progress.lastRouletteDate === todayStr();
    const courseMap = getCourseMap();

    const pct = Math.min(100, Math.round((grad.credits / (grad.targetCredits || 1)) * 100));

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>${escapeHtml(state.config.settings.academyName)}</h2>
          <p>${escapeHtml(state.config.settings.academySubtitle || "修满学分并完成所有专业必修课即可申请毕业")}</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" id="dashGoEditorBtn">✏️ 编辑学院内容</button>
          <button class="btn btn-primary btn-sm" id="dashGoCoursesBtn">📚 前往选课</button>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom: 18px;">
        <div class="stat-card">
          <div class="stat-label">已获得学分</div>
          <div class="stat-value" style="color: var(--primary);">${grad.credits} <span style="font-size:14px;color:var(--text-muted);font-weight:600;">/ ${grad.targetCredits}</span></div>
          <div class="stat-sub">完成度 ${pct}%</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">课程进度</div>
          <div class="stat-value">${passedCount} <span style="font-size:14px;color:var(--text-muted);font-weight:600;">已通过</span></div>
          <div class="stat-sub">当前修读中：${enrolledCount} 门</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">待执行处分</div>
          <div class="stat-value" style="color: ${pendingPenalties > 0 ? "var(--danger)" : "var(--success)"};">${pendingPenalties}</div>
          <div class="stat-sub">累计已完成：${state.progress.completedPenalties.length} 项</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">今日轮盘状态</div>
          <div class="stat-value" style="font-size:20px;margin-top:4px;">${spunToday ? "✅ 今日已抽取" : "🎡 今日可抽取"}</div>
          <div class="stat-sub">每天限 1 次机会</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">
          <span>📈 学分阶梯与解锁进度</span>
          <span class="badge ${grad.eligible ? "badge-success" : "badge-primary"}">
            ${grad.eligible ? "已满足毕业申请条件" : `距离毕业还差 ${Math.max(0, grad.targetCredits - grad.credits)} 学分`}
          </span>
        </div>
        <div class="progress-bar" style="height: 12px;">
          <div class="progress-fill" style="width: ${pct}%;"></div>
        </div>
        <div class="milestones">
          ${state.config.settings.tiers
            .map((t) => {
              const unlocked = grad.credits >= (Number(t.unlockCredits) || 0);
              return `
                <div class="milestone-chip ${unlocked ? "unlocked" : ""}">
                  <strong>${escapeHtml(t.name)}</strong> (${t.credits}学分/门)<br/>
                  <span>${unlocked ? "已解锁" : `需 ${t.unlockCredits} 学分解锁`}</span>
                </div>
              `;
            })
            .join("")}
          <div class="milestone-chip ${grad.eligible ? "unlocked" : ""}">
            <strong>终极毕业考核</strong><br/>
            <span>需 ${grad.targetCredits} 学分 + 全部必修</span>
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-top: 18px;">
        <div class="card">
          <div class="card-title">
            <span>🪪 学生个人信息</span>
            <button class="btn btn-ghost btn-sm" id="dashEditProfileBtn">修改档案</button>
          </div>
          <div class="profile-grid">
            ${state.config.profile.fields
              .map(
                (f) => `
                <div class="profile-item">
                  <div class="profile-item-label">${escapeHtml(f.label)}</div>
                  <div class="profile-item-value">${escapeHtml(f.value || "未填写")}</div>
                </div>
              `
              )
              .join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-title">
            <span>🎯 专业与必修课进度</span>
            <span class="badge badge-neutral">${grad.reqPassed} / ${grad.reqTotal} 必修已过</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;">
            ${state.config.majors
              .map((m) => {
                const validReq = m.requiredCourseIds.filter((id) => courseMap[id]);
                const doneCount = validReq.filter((id) => state.progress.passedCourseIds.includes(id)).length;
                const allDone = validReq.length > 0 && doneCount === validReq.length;
                return `
                  <div class="major-card">
                    <div class="major-card-head">
                      <strong>${escapeHtml(m.name)}</strong>
                      <span class="badge ${allDone ? "badge-success" : "badge-primary"}">${doneCount} / ${validReq.length}</span>
                    </div>
                    <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(m.description || "")}</div>
                    <div class="major-courses-list">
                      ${validReq
                        .map((cid) => {
                          const c = courseMap[cid];
                          const passed = state.progress.passedCourseIds.includes(cid);
                          const enrolled = !!state.progress.enrolledCourses[cid];
                          const cls = passed ? "badge-success" : enrolled ? "badge-primary" : "badge-neutral";
                          return `<span class="badge ${cls}">${passed ? "✓ " : ""}${escapeHtml(c.name)}</span>`;
                        })
                        .join("")}
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>
      </div>
    `;

    document.getElementById("dashGoEditorBtn").addEventListener("click", () => switchView("editor"));
    document.getElementById("dashGoCoursesBtn").addEventListener("click", () => switchView("courses"));
    document.getElementById("dashEditProfileBtn").addEventListener("click", () => {
      currentEditorTab = "profile";
      switchView("editor");
    });
  }

  // ==================== 视图 2：课程与考核 ====================

  function renderCourses() {
    const container = document.getElementById("view-courses");
    const tierMap = getTierMap();
    const credits = getTotalCredits();

    const filtered = state.config.courses.filter((c) => {
      if (courseFilter.tier !== "all" && c.tierId !== courseFilter.tier) return false;
      if (courseFilter.major !== "all") {
        const major = state.config.majors.find((m) => m.id === courseFilter.major);
        if (!major || !major.requiredCourseIds.includes(c.id)) return false;
      }
      const status = getCourseStatus(c);
      if (courseFilter.status !== "all" && status !== courseFilter.status) return false;
      if (courseFilter.search.trim()) {
        const q = courseFilter.search.trim().toLowerCase();
        const hay = `${c.name} ${c.content} ${c.exam}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>课程与考核</h2>
          <p>选修课程后即可解锁考核内容；每门课程每天限打卡 1 次，如需修改课程内容、排课或图片请前往内容编辑器。</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-primary btn-sm" id="coursesGoScheduleBtn">📅 查看课程表</button>
          <button class="btn btn-outline btn-sm" id="coursesGoEditorBtn">✏️ 前往内容编辑器</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="filter-tabs" id="tierFilterTabs">
          <button class="filter-tab ${courseFilter.tier === "all" ? "active" : ""}" data-tier="all">全部等级</button>
          ${state.config.settings.tiers
            .map(
              (t) =>
                `<button class="filter-tab ${courseFilter.tier === t.id ? "active" : ""}" data-tier="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${t.credits}分)</button>`
            )
            .join("")}
        </div>
        <select class="select-input" id="majorFilterSelect">
          <option value="all">全部专业</option>
          ${state.config.majors
            .map(
              (m) =>
                `<option value="${escapeHtml(m.id)}" ${courseFilter.major === m.id ? "selected" : ""}>必修：${escapeHtml(m.name)}</option>`
            )
            .join("")}
        </select>
        <select class="select-input" id="statusFilterSelect">
          <option value="all" ${courseFilter.status === "all" ? "selected" : ""}>全部状态</option>
          <option value="enrolled" ${courseFilter.status === "enrolled" ? "selected" : ""}>修读中</option>
          <option value="available" ${courseFilter.status === "available" ? "selected" : ""}>可选修</option>
          <option value="passed" ${courseFilter.status === "passed" ? "selected" : ""}>已通过</option>
          <option value="locked" ${courseFilter.status === "locked" ? "selected" : ""}>未解锁</option>
        </select>
        <input type="search" class="text-input" id="courseSearchInput" placeholder="搜索课程名或内容..." value="${escapeHtml(courseFilter.search)}" style="min-width:190px;" />
      </div>

      ${
        filtered.length === 0
          ? `<div class="card" style="text-align:center;color:var(--text-muted);padding:40px;">没有符合当前筛选条件的课程。</div>`
          : `<div class="course-grid">
              ${filtered
                .map((c) => {
                  const tier = tierMap[c.tierId] || { name: "课程", credits: 0, unlockCredits: 0, color: "#64748b" };
                  const status = getCourseStatus(c);
                  const majors = getMajorsForCourse(c.id);
                  const enrollData = state.progress.enrolledCourses[c.id];
                  const daysDone = enrollData ? enrollData.daysCompleted : 0;
                  const checkedInToday = enrollData && enrollData.lastCheckinDate === todayStr();
                  const daysCompletedAll = daysDone >= c.durationDays;
                  const examUnlocked = status === "enrolled" || status === "passed";

                  let statusBadge = `<span class="badge badge-neutral">可选修</span>`;
                  if (status === "locked") statusBadge = `<span class="badge badge-warning">🔒 需 ${tier.unlockCredits} 学分</span>`;
                  else if (status === "enrolled") statusBadge = `<span class="badge badge-primary">修读中 (${daysDone}/${c.durationDays}天)</span>`;
                  else if (status === "passed") statusBadge = `<span class="badge badge-success">✓ 已通过 (+${tier.credits}分)</span>`;

                  return `
                    <article class="course-card ${status}" data-course-id="${escapeHtml(c.id)}">
                      <div class="course-top">
                        <h3 class="course-title">${escapeHtml(c.name)}</h3>
                        ${statusBadge}
                      </div>

                      <div class="course-meta">
                        <span class="badge" style="background:${tier.color}18;color:${tier.color};">${escapeHtml(tier.name)} · ${tier.credits}学分</span>
                        <span class="badge badge-neutral">⏱ ${c.durationDays} 天</span>
                        ${majors.map((m) => `<span class="badge badge-primary">必修: ${escapeHtml(m.name)}</span>`).join("")}
                      </div>

                      <div class="course-box">
                        <div class="course-box-label">📅 上课时间</div>
                        <div>${escapeHtml(formatScheduleSummary(c))}</div>
                      </div>

                      <div class="course-box">
                        <div class="course-box-label">课程内容</div>
                        <div>${escapeHtml(c.content)}</div>
                      </div>

                      <div class="course-box ${examUnlocked ? "" : "exam-locked"}">
                        <div class="course-box-label">课程考核 ${examUnlocked ? "" : "（选修后解锁）"}</div>
                        <div>${examUnlocked ? escapeHtml(c.exam) : "选修本课程后查看考核要求"}</div>
                      </div>

                      <div class="course-actions">
                        ${
                          status === "locked"
                            ? `<button class="btn btn-outline btn-sm btn-block" disabled>当前 ${credits} 学分，需达到 ${tier.unlockCredits} 学分解锁</button>`
                            : status === "available"
                            ? `<button class="btn btn-primary btn-sm btn-block" data-action="enroll">选修此课程</button>`
                            : status === "enrolled"
                            ? `
                              <button class="btn btn-outline btn-sm" data-action="checkin" ${checkedInToday || daysCompletedAll ? "disabled" : ""}>
                                ${daysCompletedAll ? `✓ 已完成打卡 (${daysDone}/${c.durationDays})` : checkedInToday ? `✓ 今日已打卡 (${daysDone}/${c.durationDays})` : `+1 天打卡 (${daysDone}/${c.durationDays})`}
                              </button>
                              <button class="btn btn-ghost btn-sm" style="color:var(--danger);" data-action="skip">记翘课 (+处分)</button>
                              <div style="width:100%;display:flex;gap:8px;margin-top:4px;">
                                <button class="btn btn-success btn-sm" style="flex:1;" data-action="pass" ${daysCompletedAll ? "" : "disabled"} title="${daysCompletedAll ? "通过考核获得学分" : `需先完成全部 ${c.durationDays} 天打卡`}">
                                  ${daysCompletedAll ? `考核通过 (+${tier.credits}分)` : `考核通过 (需先打卡 ${daysDone}/${c.durationDays})`}
                                </button>
                                <button class="btn btn-danger btn-sm" data-action="fail">考核失败</button>
                              </div>
                            `
                            : `
                              <button class="btn btn-outline btn-sm" data-action="reset-course">重新修读</button>
                            `
                        }
                      </div>

                      ${
                        c.image
                          ? `
                            <div class="course-image-section">
                              <div class="course-image-preview">
                                <img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" />
                              </div>
                            </div>
                          `
                          : ""
                      }
                    </article>
                  `;
                })
                .join("")}
            </div>`
      }
    `;

    document.getElementById("coursesGoScheduleBtn").addEventListener("click", () => switchView("schedule"));
    document.getElementById("coursesGoEditorBtn").addEventListener("click", () => {
      currentEditorTab = "courses";
      switchView("editor");
    });

    document.querySelectorAll("#tierFilterTabs .filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        courseFilter.tier = btn.dataset.tier;
        renderCourses();
      });
    });

    document.getElementById("majorFilterSelect").addEventListener("change", (e) => {
      courseFilter.major = e.target.value;
      renderCourses();
    });

    document.getElementById("statusFilterSelect").addEventListener("change", (e) => {
      courseFilter.status = e.target.value;
      renderCourses();
    });

    document.getElementById("courseSearchInput").addEventListener("input", (e) => {
      courseFilter.search = e.target.value;
      renderCourses();
    });

    container.querySelectorAll(".course-card").forEach((card) => {
      const cid = card.dataset.courseId;
      const course = state.config.courses.find((x) => x.id === cid);
      if (!course) return;

      card.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-action]");
        if (!btn) return;
        const action = btn.dataset.action;

        if (action === "enroll") {
          state.progress.enrolledCourses[cid] = { daysCompleted: 0, lastCheckinDate: null, enrolledAt: new Date().toISOString() };
          saveState();
          showToast(`已选修《${course.name}》，考核内容已解锁！`, "success");
          renderCourses();
        } else if (action === "checkin") {
          const rec = state.progress.enrolledCourses[cid];
          if (rec) {
            if ((rec.daysCompleted || 0) >= course.durationDays) {
              showToast(`《${course.name}》已完成全部天数打卡，可以直接参加考核`, "warning");
              return;
            }
            if (rec.lastCheckinDate === todayStr()) {
              showToast(`《${course.name}》今天已经打过卡了，明天再来吧`, "warning");
              return;
            }
            rec.daysCompleted = Math.min(course.durationDays, (rec.daysCompleted || 0) + 1);
            rec.lastCheckinDate = todayStr();
            saveState();
            showToast(`《${course.name}》打卡成功 (${rec.daysCompleted}/${course.durationDays}天)`, "success");
            renderCourses();
          }
        } else if (action === "skip") {
          const count = Number(state.config.settings.skipClassPenalties) || 1;
          const drawn = assignPenalties(count, `翘课：《${course.name}》`);
          openModal({
            title: "⚠️ 翘课处分",
            bodyHtml: `<p>因《${escapeHtml(course.name)}》缺勤/翘课，已随机分配 <strong>${drawn.length}</strong> 项处分：</p>
              <ul>${drawn.map((p) => `<li>${escapeHtml(p.text)}</li>`).join("")}</ul>`,
            footerButtons: [
              { label: "前往处分列表", className: "btn-danger", onClick: () => { closeModal(); switchView("penalties"); } },
              { label: "知道了", className: "btn-outline", onClick: closeModal }
            ]
          });
          renderCourses();
        } else if (action === "pass") {
          const rec = state.progress.enrolledCourses[cid];
          const doneDays = rec ? rec.daysCompleted || 0 : 0;
          if (doneDays < course.durationDays) {
            showToast(`请先完成《${course.name}》的全部 ${course.durationDays} 天打卡（当前 ${doneDays}/${course.durationDays} 天）`, "warning");
            return;
          }
          delete state.progress.enrolledCourses[cid];
          if (!state.progress.passedCourseIds.includes(cid)) {
            state.progress.passedCourseIds.push(cid);
          }
          const tier = tierMap[course.tierId];
          saveState();
          showToast(`恭喜通过《${course.name}》，获得 ${tier ? tier.credits : 0} 学分！`, "success");
          renderCourses();
        } else if (action === "fail") {
          const count = Number(state.config.settings.examFailPenalties) || 1;
          const drawn = assignPenalties(count, `考核失败：《${course.name}》`);
          openModal({
            title: "❌ 课程考核失败",
            bodyHtml: `<p>《${escapeHtml(course.name)}》考核未通过，获得 <strong>${drawn.length}</strong> 项处分（课程仍保持修读状态，可继续重考）：</p>
              <ul>${drawn.map((p) => `<li>${escapeHtml(p.text)}</li>`).join("")}</ul>`,
            footerButtons: [
              { label: "查看待办处分", className: "btn-danger", onClick: () => { closeModal(); switchView("penalties"); } },
              { label: "继续努力", className: "btn-outline", onClick: closeModal }
            ]
          });
          renderCourses();
        } else if (action === "reset-course") {
          state.progress.passedCourseIds = state.progress.passedCourseIds.filter((id) => id !== cid);
          state.progress.enrolledCourses[cid] = { daysCompleted: 0, lastCheckinDate: null, enrolledAt: new Date().toISOString() };
          saveState();
          showToast(`已将《${course.name}》重置为修读中`, "warning");
          renderCourses();
        }
      });
    });
  }

  // ==================== 视图 2.5：动态课程表 ====================

  function renderSchedule() {
    const container = document.getElementById("view-schedule");
    const tierMap = getTierMap();
    const todayId = getTodayWeekdayId();

    const visibleCourses = state.config.courses.filter((c) => {
      const status = getCourseStatus(c);
      if (scheduleFilter === "enrolled") return status === "enrolled";
      if (scheduleFilter === "active") return status === "enrolled" || status === "available";
      return true;
    });

    const unscheduled = visibleCourses.filter((c) => !c.scheduleDays || c.scheduleDays.length === 0);

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>动态课程表</h2>
          <p>按周一至周日自动聚合课程安排，点击课程可查看详情；如需调整上课星期或时间，请前往内容编辑器。</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-outline btn-sm" id="scheduleGoCoursesBtn">📚 返回课程列表</button>
          <button class="btn btn-primary btn-sm" id="scheduleGoEditorBtn">✏️ 在编辑器中排课</button>
        </div>
      </div>

      <div class="filter-bar">
        <div class="filter-tabs" id="scheduleFilterTabs">
          <button class="filter-tab ${scheduleFilter === "all" ? "active" : ""}" data-sf="all">全部课程</button>
          <button class="filter-tab ${scheduleFilter === "enrolled" ? "active" : ""}" data-sf="enrolled">仅看修读中</button>
          <button class="filter-tab ${scheduleFilter === "active" ? "active" : ""}" data-sf="active">修读中 + 可选修</button>
        </div>
      </div>

      <div class="timetable-scroll">
        <div class="timetable-grid">
          ${WEEKDAYS.map((w) => {
            const isToday = w.id === todayId;
            const dayCourses = visibleCourses
              .filter((c) => (c.scheduleDays || []).includes(w.id))
              .sort((a, b) => {
                const ta = (a.scheduleTime || "").trim();
                const tb = (b.scheduleTime || "").trim();
                if (!ta && !tb) return 0;
                if (!ta) return 1;
                if (!tb) return -1;
                return ta.localeCompare(tb);
              });

            return `
              <div class="timetable-col ${isToday ? "is-today" : ""}">
                <div class="timetable-col-header">
                  <span>${w.label}${isToday ? " · 今天" : ""}</span>
                  <span class="badge ${dayCourses.length > 0 ? "badge-primary" : "badge-neutral"}">${dayCourses.length}</span>
                </div>
                <div class="timetable-col-body">
                  ${
                    dayCourses.length === 0
                      ? `<div class="timetable-empty">当日暂无排课</div>`
                      : dayCourses
                          .map((c) => {
                            const tier = tierMap[c.tierId] || { name: "课程", credits: 0, color: "#4f46e5" };
                            const status = getCourseStatus(c);
                            let statusLabel = "可选修";
                            let statusCls = "badge-neutral";
                            if (status === "enrolled") { statusLabel = "修读中"; statusCls = "badge-primary"; }
                            else if (status === "passed") { statusLabel = "已通过"; statusCls = "badge-success"; }
                            else if (status === "locked") { statusLabel = "未解锁"; statusCls = "badge-warning"; }

                            return `
                              <div class="timetable-card" style="border-left-color:${escapeHtml(tier.color || "#4f46e5")};" data-open-course="${escapeHtml(c.id)}">
                                ${c.image ? `<img class="timetable-card-thumb" src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" />` : ""}
                                <div class="timetable-card-time">⏰ ${escapeHtml(c.scheduleTime || "时间待定")}</div>
                                <div class="timetable-card-title">${escapeHtml(c.name)}</div>
                                <div class="timetable-card-meta">
                                  <span class="badge ${statusCls}" style="font-size:11px;padding:2px 7px;">${statusLabel}</span>
                                  <span class="badge" style="font-size:11px;padding:2px 7px;background:${tier.color}18;color:${tier.color};">${tier.credits}分</span>
                                </div>
                              </div>
                            `;
                          })
                          .join("")
                  }
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>

      <div class="card" style="margin-top:18px;">
        <div class="card-title">
          <span>📌 尚未安排上课时间的课程</span>
          <span class="badge badge-neutral">${unscheduled.length} 门</span>
        </div>
        ${
          unscheduled.length === 0
            ? `<div style="font-size:13px;color:var(--text-muted);">当前筛选范围内的所有课程都已安排到课程表中。</div>`
            : `<div style="display:flex;flex-wrap:wrap;gap:8px;">
                ${unscheduled
                  .map(
                    (c) => `
                    <span class="badge badge-neutral" style="cursor:pointer;padding:6px 10px;" data-open-course="${escapeHtml(c.id)}">
                      ${escapeHtml(c.name)}
                    </span>
                  `
                  )
                  .join("")}
              </div>`
        }
      </div>
    `;

    document.getElementById("scheduleGoCoursesBtn").addEventListener("click", () => switchView("courses"));
    document.getElementById("scheduleGoEditorBtn").addEventListener("click", () => {
      currentEditorTab = "courses";
      switchView("editor");
    });

    container.querySelectorAll("#scheduleFilterTabs .filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        scheduleFilter = btn.dataset.sf;
        renderSchedule();
      });
    });

    container.querySelectorAll("[data-open-course]").forEach((el) => {
      el.addEventListener("click", () => openScheduleCourseModal(el.dataset.openCourse));
    });
  }

  function openScheduleCourseModal(courseId) {
    const course = state.config.courses.find((c) => c.id === courseId);
    if (!course) return;
    const tierMap = getTierMap();
    const tier = tierMap[course.tierId] || { name: "课程", credits: 0 };
    const status = getCourseStatus(course);
    const examUnlocked = status === "enrolled" || status === "passed";

    openModal({
      title: `📚 课程详情：${course.name}`,
      bodyHtml: `
        ${
          course.image
            ? `<div class="course-image-preview" style="margin-bottom:12px;"><img src="${escapeHtml(course.image)}" alt="${escapeHtml(course.name)}" /></div>`
            : ""
        }
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
          <span class="badge badge-primary">${escapeHtml(tier.name)} · ${tier.credits} 学分</span>
          <span class="badge badge-neutral">⏱ ${course.durationDays} 天</span>
        </div>
        <div class="course-box" style="margin-bottom:10px;">
          <div class="course-box-label">📅 上课时间</div>
          <div>${escapeHtml(formatScheduleSummary(course))}</div>
        </div>
        <div class="course-box" style="margin-bottom:10px;">
          <div class="course-box-label">课程内容</div>
          <div>${escapeHtml(course.content)}</div>
        </div>
        <div class="course-box ${examUnlocked ? "" : "exam-locked"}">
          <div class="course-box-label">课程考核 ${examUnlocked ? "" : "（选修后解锁）"}</div>
          <div>${examUnlocked ? escapeHtml(course.exam) : "选修本课程后查看考核要求"}</div>
        </div>
      `,
      footerButtons: [
        {
          label: "前往编辑器修改",
          className: "btn-outline",
          onClick: () => {
            closeModal();
            currentEditorTab = "courses";
            switchView("editor");
          }
        },
        {
          label: "关闭",
          className: "btn-primary",
          onClick: closeModal
        }
      ]
    });
  }

  // ==================== 视图 2.6：学习锁盒 ====================

  function openLockboxCameraModal() {
    stopCameraStream();
    openModal({
      title: "📷 摄像头拍摄（中心 70% 厚马赛克）",
      bodyHtml: `
        <div class="camera-stage" id="lockboxCameraStage">
          <video id="lockboxCameraVideo" playsinline autoplay muted class="hidden"></video>
          <canvas id="lockboxCameraCanvas"></canvas>
          <div class="camera-badge">中心 70% 区域已开启厚马赛克保护</div>
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin:10px 0 0;">
          取景与拍后预览均会对画面中心 70% 区域打厚马赛克；仅在封存倒计时结束后展示无马赛克的清晰原图。
        </p>
      `,
      footerButtons: [
        { label: "取消", className: "btn-outline", onClick: closeModal },
        {
          label: "📸 拍照并暂存",
          className: "btn-primary",
          onClick: () => {
            const video = document.getElementById("lockboxCameraVideo");
            const viewCanvas = document.getElementById("lockboxCameraCanvas");
            if (!video || !video.videoWidth || !video.videoHeight) {
              showToast("摄像头画面尚未就绪，请稍候重试", "warning");
              return;
            }
            // 1. 截取无马赛克的清晰原图（存入封存数据）
            const maxW = 800;
            let cw = video.videoWidth;
            let ch = video.videoHeight;
            if (cw > maxW) {
              ch = Math.round((ch * maxW) / cw);
              cw = maxW;
            }
            const clearCanvas = document.createElement("canvas");
            clearCanvas.width = cw;
            clearCanvas.height = ch;
            clearCanvas.getContext("2d").drawImage(video, 0, 0, cw, ch);
            const clearDataUrl = clearCanvas.toDataURL("image/jpeg", 0.82);

            // 2. 截取带中心70%厚马赛克的预览图（用于封存前确认）
            let mosaicDataUrl = "";
            if (viewCanvas && viewCanvas.width && viewCanvas.height) {
              mosaicDataUrl = viewCanvas.toDataURL("image/jpeg", 0.78);
            }

            lockboxDraft.image = clearDataUrl;
            lockboxDraft.mosaicPreview = mosaicDataUrl;
            closeModal();
            showToast("已拍摄图片（原图已隐藏，封存解锁后展示清晰原图）", "success");
            renderLockbox();
          }
        }
      ]
    });

    const stage = document.getElementById("lockboxCameraStage");
    const video = document.getElementById("lockboxCameraVideo");
    const canvas = document.getElementById("lockboxCameraCanvas");

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      stage.innerHTML = `<div class="camera-error">
        <strong>当前环境不支持调用摄像头</strong><br/>
        请通过本地服务（双击项目目录中的 <code>启动网站.bat</code> 打开 <code>http://localhost:8765</code>）或 HTTPS 访问本页面。
      </div>`;
      return;
    }

    const startStream = (constraints) => navigator.mediaDevices.getUserMedia(constraints);

    startStream({ video: { facingMode: "environment" }, audio: false })
      .catch(() => startStream({ video: true, audio: false }))
      .then((stream) => {
        activeCameraStream = stream;
        video.srcObject = stream;
        video.play().catch(() => {});

        const tinyCanvas = document.createElement("canvas");
        const tinyCtx = tinyCanvas.getContext("2d");

        const renderFrame = () => {
          if (!activeCameraStream) return;
          if (video.readyState >= 2 && video.videoWidth > 0) {
            const w = video.videoWidth;
            const h = video.videoHeight;
            if (canvas.width !== w || canvas.height !== h) {
              canvas.width = w;
              canvas.height = h;
            }
            const ctx = canvas.getContext("2d");
            ctx.imageSmoothingEnabled = true;
            ctx.drawImage(video, 0, 0, w, h);

            // 中心 70% x 70% 区域厚马赛克处理
            const mx = Math.round(w * 0.15);
            const my = Math.round(h * 0.15);
            const mw = Math.round(w * 0.7);
            const mh = Math.round(h * 0.7);

            // 极低分辨率采样形成厚重马赛克块（约 9x9 ~ 12x12 大像素块）
            const blocksX = 10;
            const blocksY = Math.max(8, Math.round((blocksX * mh) / mw));
            tinyCanvas.width = blocksX;
            tinyCanvas.height = blocksY;
            tinyCtx.imageSmoothingEnabled = true;
            tinyCtx.drawImage(video, mx, my, mw, mh, 0, 0, blocksX, blocksY);

            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(tinyCanvas, 0, 0, blocksX, blocksY, mx, my, mw, mh);
            ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
            ctx.lineWidth = Math.max(2, Math.round(w / 240));
            ctx.setLineDash([8, 6]);
            ctx.strokeRect(mx, my, mw, mh);
            ctx.restore();
          }
          activeCameraRaf = requestAnimationFrame(renderFrame);
        };
        activeCameraRaf = requestAnimationFrame(renderFrame);
      })
      .catch((err) => {
        stage.innerHTML = `<div class="camera-error">
          <strong>无法打开摄像头</strong><br/>
          ${escapeHtml(err && err.message ? err.message : "请检查浏览器摄像头权限")}<br/>
          提示：直接双击 index.html（file://）可能被浏览器拦截，建议双击目录中的 <code>启动网站.bat</code> 通过 localhost 打开。
        </div>`;
      });
  }

  function renderLockbox() {
    checkLockboxCompletion();
    const container = document.getElementById("view-lockbox");
    const lb = state.progress.lockbox;
    const lbText = Object.assign({}, DEFAULT_LOCKBOX_TEXTS, state.config.settings.lockbox || {});
    const statusText = lb.activeLock ? "🔒 封存倒计时中" : lb.unlockedBox ? "🔓 已解锁可查看" : "📦 空闲待封存";

    let mainCardHtml = "";
    if (lb.activeLock) {
      const now = Date.now();
      const remaining = Math.max(0, lb.activeLock.unlockAt - now);
      const totalMs = Math.max(1000, lb.activeLock.durationSeconds * 1000);
      const elapsedPct = Math.min(100, Math.max(0, ((totalMs - remaining) / totalMs) * 100));

      mainCardHtml = `
        <div class="lockbox-vault">
          <div class="lockbox-vault-icon">🔐</div>
          <div style="font-size:18px;font-weight:700;">${escapeHtml(lb.activeLock.title || lbText.sealedTitleDefault)}</div>
          <div style="font-size:13px;opacity:0.85;margin-top:4px;">${escapeHtml(lbText.sealedHint)}</div>
          <div class="lockbox-countdown" id="lockboxCountdownText">${formatCountdown(remaining)}</div>
          <div class="lockbox-vault-progress">
            <div class="lockbox-vault-progress-fill" id="lockboxProgressFill" style="width:${elapsedPct.toFixed(1)}%;"></div>
          </div>
          <div style="font-size:12px;opacity:0.8;margin-top:12px;">
            本次封存时长：${formatDuration(lb.activeLock.durationSeconds)} ·
            封存开始：${new Date(lb.activeLock.startedAt).toLocaleString()} ·
            预计解锁：${new Date(lb.activeLock.unlockAt).toLocaleString()}
          </div>
        </div>
      `;
    } else if (lb.unlockedBox) {
      const box = lb.unlockedBox;
      mainCardHtml = `
        <div class="card" style="border-color:var(--success);">
          <div class="card-title">
            <span>${escapeHtml(lbText.unlockedPrefix)}：${escapeHtml(box.title)}</span>
            <span class="badge badge-success">本次封存 ${formatDuration(box.durationSeconds)}</span>
          </div>
          <img class="lockbox-revealed-img" src="${escapeHtml(box.image)}" alt="${escapeHtml(box.title)}" />
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;font-size:12px;color:var(--text-muted);">
            <span>封存时间：${new Date(box.startedAt).toLocaleString()} → 解锁时间：${new Date(box.unlockedAt).toLocaleString()}</span>
            <button class="btn btn-primary btn-sm" id="lockboxFinishRevealBtn">${escapeHtml(lbText.finishButtonText)}</button>
          </div>
        </div>
      `;
    } else {
      const previewSrc = lockboxDraft.mosaicPreview || lockboxDraft.image;
      mainCardHtml = `
        <div class="card">
          <div class="card-title">
            <span>${escapeHtml(lbText.createTitle)}</span>
            <span class="badge badge-neutral">封存后倒计时结束前无法查看清晰原图</span>
          </div>
          <div class="grid-2">
            <div>
              <div class="form-group" style="margin-bottom:12px;">
                <label>封存标题 / 备注（可选）</label>
                <input type="text" class="text-input" id="lockboxTitleInput" value="${escapeHtml(lockboxDraft.title)}" placeholder="如：今日专注目标 / 阶段奖励图片" />
              </div>
              <div class="form-group">
                <label>上传或拍摄要封存的图片</label>
                ${
                  lockboxDraft.image
                    ? `
                      <div class="course-image-preview" style="height:180px;margin-bottom:6px;">
                        <img src="${escapeHtml(previewSrc)}" alt="待封存图片预览" />
                      </div>
                      ${
                        lockboxDraft.mosaicPreview
                          ? `<div style="font-size:12px;color:var(--primary);margin-bottom:8px;">🔒 摄像头拍摄预览已保留中心 70% 厚马赛克，倒计时结束后展示清晰原图</div>`
                          : ""
                      }
                      <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-primary btn-sm" id="lockboxCameraBtn">📷 重新拍摄</button>
                        <button type="button" class="btn btn-outline btn-sm" id="lockboxUploadBtn">更换本地图片</button>
                        <button type="button" class="btn btn-outline btn-sm" id="lockboxUrlBtn">改用图片链接</button>
                        <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger);" id="lockboxClearImgBtn">清除</button>
                      </div>
                    `
                    : `
                      <button type="button" class="course-image-placeholder" style="height:150px;margin-bottom:8px;" id="lockboxCameraBtn">
                        <span class="course-image-placeholder-icon">📷</span>
                        <span class="course-image-placeholder-text">打开摄像头拍摄（中心 70% 厚马赛克）</span>
                        <span class="course-image-placeholder-sub">拍摄时中心打厚码，封存倒计时结束后去除马赛克展示原图</span>
                      </button>
                      <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="btn btn-outline btn-sm" style="flex:1;" id="lockboxUploadBtn">🖼️ 上传本地图片</button>
                        <button type="button" class="btn btn-outline btn-sm" style="flex:1;" id="lockboxUrlBtn">🔗 粘贴图片链接</button>
                      </div>
                    `
                }
              </div>
            </div>

            <div>
              <div class="form-group">
                <label>设定封存倒计时</label>
                <div class="lockbox-duration-grid">
                  <div class="form-group">
                    <label style="font-size:12px;color:var(--text-muted);">天</label>
                    <input type="number" min="0" max="365" class="text-input" id="lockboxDaysInput" value="${lockboxDraft.days}" />
                  </div>
                  <div class="form-group">
                    <label style="font-size:12px;color:var(--text-muted);">小时</label>
                    <input type="number" min="0" max="23" class="text-input" id="lockboxHoursInput" value="${lockboxDraft.hours}" />
                  </div>
                  <div class="form-group">
                    <label style="font-size:12px;color:var(--text-muted);">分钟</label>
                    <input type="number" min="0" max="59" class="text-input" id="lockboxMinutesInput" value="${lockboxDraft.minutes}" />
                  </div>
                  <div class="form-group">
                    <label style="font-size:12px;color:var(--text-muted);">秒</label>
                    <input type="number" min="0" max="59" class="text-input" id="lockboxSecondsInput" value="${lockboxDraft.seconds}" />
                  </div>
                </div>
                <div class="lockbox-preset-row">
                  <button type="button" class="btn btn-outline btn-sm" data-preset="0,0,15,0">15 分钟</button>
                  <button type="button" class="btn btn-outline btn-sm" data-preset="0,1,0,0">1 小时</button>
                  <button type="button" class="btn btn-outline btn-sm" data-preset="0,6,0,0">6 小时</button>
                  <button type="button" class="btn btn-outline btn-sm" data-preset="1,0,0,0">24 小时</button>
                </div>
              </div>

              <div style="margin-top:20px;padding:12px;border-radius:8px;background:var(--surface-alt);font-size:13px;color:var(--text-muted);">
                本次预计封存时长：<strong id="lockboxDraftSummary" style="color:var(--text);">${formatDuration(lockboxDraft.days * 86400 + lockboxDraft.hours * 3600 + lockboxDraft.minutes * 60 + lockboxDraft.seconds)}</strong>
              </div>

              <button type="button" class="btn btn-primary btn-block" id="lockboxStartSealBtn" style="margin-top:16px;padding:12px;font-size:15px;">
                ${escapeHtml(lbText.sealButtonText)}
              </button>
            </div>
          </div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>${escapeHtml(lbText.navName)}</h2>
          <p>${escapeHtml(lbText.subtitle)}</p>
        </div>
        <button class="btn btn-outline btn-sm" id="lockboxEditTextBtn">✏️ 编辑锁盒文案</button>
      </div>

      <div class="grid-3" style="margin-bottom:18px;">
        <div class="stat-card">
          <div class="stat-label">累计总封存时长</div>
          <div class="stat-value" style="color:var(--primary);font-size:22px;">${formatDuration(lb.totalLockedSeconds)}</div>
          <div class="stat-sub">所有已完成封存的累计时间</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">累计封存次数</div>
          <div class="stat-value">${lb.history.length} <span style="font-size:14px;color:var(--text-muted);font-weight:600;">次</span></div>
          <div class="stat-sub">已成功解锁的封存记录</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">当前锁盒状态</div>
          <div class="stat-value" style="font-size:20px;margin-top:4px;">${statusText}</div>
          <div class="stat-sub">${lb.activeLock ? "刷新或关闭页面计时不中断" : "随时可开启新的专注封存"}</div>
        </div>
      </div>

      ${mainCardHtml}

      <div class="card" style="margin-top:18px;">
        <div class="card-title">
          <span>📜 封存历史记录（共 ${lb.history.length} 次）</span>
          ${lb.history.length > 0 ? `<button class="btn btn-ghost btn-sm" id="lockboxClearHistoryBtn">清空历史列表</button>` : ""}
        </div>
        ${
          lb.history.length === 0
            ? `<div style="font-size:13px;color:var(--text-muted);">暂无已完成的封存记录。</div>`
            : lb.history
                .map(
                  (h, idx) => `
                  <div class="task-item">
                    <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                      ${h.image ? `<img class="lockbox-history-thumb" src="${escapeHtml(h.image)}" alt="${escapeHtml(h.title)}" data-preview-lb="${idx}" />` : ""}
                      <div>
                        <div style="font-weight:700;">${escapeHtml(h.title)} <span class="badge badge-primary" style="margin-left:6px;">封存 ${formatDuration(h.durationSeconds)}</span></div>
                        <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">
                          开始：${new Date(h.startedAt).toLocaleString()} · 解锁：${new Date(h.unlockedAt).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    ${h.image ? `<button class="btn btn-outline btn-sm" data-preview-lb="${idx}">查看图片</button>` : ""}
                  </div>
                `
                )
                .join("")
        }
      </div>
    `;

    // 绑定事件
    document.getElementById("lockboxEditTextBtn").addEventListener("click", () => {
      currentEditorTab = "lockbox";
      switchView("editor");
    });

    const finishBtn = document.getElementById("lockboxFinishRevealBtn");
    if (finishBtn) {
      finishBtn.addEventListener("click", () => {
        lb.unlockedBox = null;
        saveState();
        renderLockbox();
      });
    }

    const titleInp = document.getElementById("lockboxTitleInput");
    if (titleInp) {
      titleInp.addEventListener("input", () => { lockboxDraft.title = titleInp.value; });
    }

    const cameraBtn = document.getElementById("lockboxCameraBtn");
    if (cameraBtn) {
      cameraBtn.addEventListener("click", openLockboxCameraModal);
    }

    const uploadBtn = document.getElementById("lockboxUploadBtn");
    if (uploadBtn) {
      uploadBtn.addEventListener("click", () => {
        const inp = document.getElementById("lockboxImageInput");
        if (inp) { inp.value = ""; inp.click(); }
      });
    }

    const urlBtn = document.getElementById("lockboxUrlBtn");
    if (urlBtn) {
      urlBtn.addEventListener("click", () => {
        openModal({
          title: "🖼️ 粘贴要封存的图片链接",
          bodyHtml: `
            <div class="form-group">
              <label>图片网址 (https://...)</label>
              <input type="url" class="text-input" id="modalLockboxUrlInput" placeholder="https://example.com/image.jpg" value="${escapeHtml(lockboxDraft.image && !lockboxDraft.image.startsWith("data:") ? lockboxDraft.image : "")}" />
            </div>
          `,
          footerButtons: [
            { label: "取消", className: "btn-outline", onClick: closeModal },
            {
              label: "确定",
              className: "btn-primary",
              onClick: () => {
                const val = (document.getElementById("modalLockboxUrlInput").value || "").trim();
                if (!val) { showToast("请输入图片链接", "warning"); return; }
                lockboxDraft.image = val;
                lockboxDraft.mosaicPreview = "";
                closeModal();
                renderLockbox();
              }
            }
          ]
        });
      });
    }

    const clearImgBtn = document.getElementById("lockboxClearImgBtn");
    if (clearImgBtn) {
      clearImgBtn.addEventListener("click", () => {
        lockboxDraft.image = "";
        lockboxDraft.mosaicPreview = "";
        renderLockbox();
      });
    }

    const updateDraftDuration = () => {
      lockboxDraft.days = Math.max(0, Number(document.getElementById("lockboxDaysInput").value) || 0);
      lockboxDraft.hours = Math.max(0, Number(document.getElementById("lockboxHoursInput").value) || 0);
      lockboxDraft.minutes = Math.max(0, Number(document.getElementById("lockboxMinutesInput").value) || 0);
      lockboxDraft.seconds = Math.max(0, Number(document.getElementById("lockboxSecondsInput").value) || 0);
      const totalSec = lockboxDraft.days * 86400 + lockboxDraft.hours * 3600 + lockboxDraft.minutes * 60 + lockboxDraft.seconds;
      const sumEl = document.getElementById("lockboxDraftSummary");
      if (sumEl) sumEl.textContent = formatDuration(totalSec);
    };

    ["lockboxDaysInput", "lockboxHoursInput", "lockboxMinutesInput", "lockboxSecondsInput"].forEach((id) => {
      const inp = document.getElementById(id);
      if (inp) inp.addEventListener("input", updateDraftDuration);
    });

    container.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [d, h, m, s] = btn.dataset.preset.split(",").map(Number);
        lockboxDraft.days = d;
        lockboxDraft.hours = h;
        lockboxDraft.minutes = m;
        lockboxDraft.seconds = s;
        renderLockbox();
      });
    });

    const startSealBtn = document.getElementById("lockboxStartSealBtn");
    if (startSealBtn) {
      startSealBtn.addEventListener("click", () => {
        if (!lockboxDraft.image) {
          showToast("请先拍摄、上传或粘贴要封存的图片", "warning");
          return;
        }
        const totalSec =
          (Number(lockboxDraft.days) || 0) * 86400 +
          (Number(lockboxDraft.hours) || 0) * 3600 +
          (Number(lockboxDraft.minutes) || 0) * 60 +
          (Number(lockboxDraft.seconds) || 0);
        if (totalSec <= 0) {
          showToast("请设定大于 0 秒的封存倒计时", "warning");
          return;
        }
        const now = Date.now();
        lb.activeLock = {
          id: uid("lb"),
          title: (lockboxDraft.title || "").trim() || lbText.sealedTitleDefault,
          image: lockboxDraft.image,
          durationSeconds: totalSec,
          startedAt: now,
          unlockAt: now + totalSec * 1000
        };
        lockboxDraft.title = "";
        lockboxDraft.image = "";
        lockboxDraft.mosaicPreview = "";
        saveState();
        showToast(`已封存图片，倒计时 ${formatDuration(totalSec)} 开始！`, "success");
        renderLockbox();
      });
    }

    container.querySelectorAll("[data-preview-lb]").forEach((el) => {
      el.addEventListener("click", () => {
        const item = lb.history[Number(el.dataset.previewLb)];
        if (!item) return;
        openModal({
          title: `🔓 ${item.title}`,
          bodyHtml: `
            <img class="lockbox-revealed-img" style="max-height:360px;" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title)}" />
            <div style="font-size:12px;color:var(--text-muted);text-align:center;">
              封存时长：${formatDuration(item.durationSeconds)}<br/>
              ${new Date(item.startedAt).toLocaleString()} → ${new Date(item.unlockedAt).toLocaleString()}
            </div>
          `,
          footerButtons: [{ label: "关闭", className: "btn-primary", onClick: closeModal }]
        });
      });
    });

    const clearHistoryBtn = document.getElementById("lockboxClearHistoryBtn");
    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener("click", () => {
        openModal({
          title: "清空封存历史列表？",
          bodyHtml: "<p>将清空历史记录列表与历史图片（释放存储空间），但<strong>保留累计总封存时长</strong>。</p>",
          footerButtons: [
            { label: "取消", className: "btn-outline", onClick: closeModal },
            {
              label: "确认清空",
              className: "btn-danger",
              onClick: () => {
                lb.history = [];
                saveState();
                closeModal();
                renderLockbox();
              }
            }
          ]
        });
      });
    }
  }

  // ==================== 视图 3：每日轮盘 ====================

  function renderRoulette() {
    const container = document.getElementById("view-roulette");
    const slices = state.config.roulette;
    const totalWeight = slices.reduce((s, x) => s + (Number(x.weight) || 0), 0);
    const spunToday = state.progress.lastRouletteDate === todayStr();

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>每日随机轮盘</h2>
          <p>每天仅有一次机会转动轮盘，根据自定义概率权重决定今日的额外规则或奖励。</p>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline btn-sm" id="rouletteResetDayBtn">重置今日次数</button>
          <button class="btn btn-outline btn-sm" id="rouletteEditBtn">✏️ 编辑轮盘选项</button>
        </div>
      </div>

      <div class="roulette-layout">
        <div class="card wheel-stage">
          <div class="wheel-wrapper">
            <div class="wheel-pointer"></div>
            <canvas id="wheelCanvas" class="wheel-canvas" width="310" height="310"></canvas>
          </div>
          <button class="btn btn-primary" id="spinWheelBtn" style="min-width:200px;padding:12px 24px;font-size:16px;" ${spunToday || slices.length === 0 ? "disabled" : ""}>
            ${spunToday ? "今日已抽取（明日再来）" : "🎲 开始转动轮盘"}
          </button>
          <div id="rouletteLastResult" style="font-size:13px;color:var(--text-muted);text-align:center;">
            ${
              state.progress.rouletteHistory.length > 0
                ? `最近一次：<strong>${escapeHtml(state.progress.rouletteHistory[0].label)}</strong> (${escapeHtml(state.progress.rouletteHistory[0].date)})`
                : "尚未转动过轮盘"
            }
          </div>
        </div>

        <div>
          <div class="card">
            <div class="card-title">
              <span>🎯 概率分布配置</span>
              <span class="badge ${totalWeight === 100 ? "badge-success" : "badge-warning"}">总权重: ${totalWeight}%</span>
            </div>
            ${slices
              .map((s) => {
                const pct = totalWeight > 0 ? ((Number(s.weight) / totalWeight) * 100).toFixed(1).replace(/\.0$/, "") : 0;
                return `
                  <div class="roulette-option-row">
                    <span class="color-dot" style="background:${escapeHtml(s.color || "#4f46e5")};"></span>
                    <div style="flex:1;">
                      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                        <strong>${escapeHtml(s.label)}</strong>
                        <span class="badge badge-neutral">${pct}%${s.penaltyCount > 0 ? ` · +${s.penaltyCount}处分` : ""}</span>
                      </div>
                      <div style="font-size:13px;color:var(--text-muted);margin-top:2px;">${escapeHtml(s.detail)}</div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>

          <div class="card">
            <div class="card-title"><span>📜 历史记录（最近 10 次）</span></div>
            ${
              state.progress.rouletteHistory.length === 0
                ? `<div style="color:var(--text-muted);font-size:13px;">暂无抽取记录</div>`
                : state.progress.rouletteHistory
                    .slice(0, 10)
                    .map(
                      (h) => `
                      <div class="task-item" style="margin-bottom:8px;">
                        <div>
                          <strong>${escapeHtml(h.label)}</strong>
                          <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(h.detail)}</div>
                        </div>
                        <span class="badge badge-neutral">${escapeHtml(h.date)}</span>
                      </div>
                    `
                    )
                    .join("")
            }
          </div>
        </div>
      </div>
    `;

    drawWheelCanvas();

    document.getElementById("rouletteEditBtn").addEventListener("click", () => {
      currentEditorTab = "roulette";
      switchView("editor");
    });

    document.getElementById("rouletteResetDayBtn").addEventListener("click", () => {
      state.progress.lastRouletteDate = null;
      saveState();
      showToast("已重置今日轮盘次数", "success");
      renderRoulette();
    });

    document.getElementById("spinWheelBtn").addEventListener("click", spinWheel);
  }

  function drawWheelCanvas() {
    const canvas = document.getElementById("wheelCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const slices = state.config.roulette;
    const totalWeight = slices.reduce((s, x) => s + (Number(x.weight) || 0), 0);
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const radius = cx - 4;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.style.transform = `rotate(${wheelRotation}deg)`;

    if (!slices.length || totalWeight <= 0) return;

    let startAngle = 0;
    slices.forEach((slice) => {
      const arc = ((Number(slice.weight) || 0) / totalWeight) * Math.PI * 2;
      const endAngle = startAngle + arc;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = slice.color || "#4f46e5";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();

      // 标签文字
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(startAngle + arc / 2);
      ctx.textAlign = "right";
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 13px sans-serif";
      const label = slice.label.length > 7 ? slice.label.slice(0, 7) + "…" : slice.label;
      ctx.fillText(label, radius - 16, 5);
      ctx.restore();

      startAngle = endAngle;
    });

    // 中心圆
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#0f172a";
    ctx.stroke();
  }

  function spinWheel() {
    if (isSpinning) return;
    const slices = state.config.roulette;
    const totalWeight = slices.reduce((s, x) => s + (Number(x.weight) || 0), 0);
    if (!slices.length || totalWeight <= 0) return;

    isSpinning = true;
    const btn = document.getElementById("spinWheelBtn");
    if (btn) btn.disabled = true;

    // 按权重随机选取
    let rand = Math.random() * totalWeight;
    let chosenIndex = 0;
    let acc = 0;
    for (let i = 0; i < slices.length; i++) {
      acc += Number(slices[i].weight) || 0;
      if (rand <= acc) {
        chosenIndex = i;
        break;
      }
    }

    // 计算该扇区角度范围（度，0度在3点钟，顺时针）
    let startDeg = 0;
    for (let i = 0; i < chosenIndex; i++) {
      startDeg += ((Number(slices[i].weight) || 0) / totalWeight) * 360;
    }
    const sliceDeg = ((Number(slices[chosenIndex].weight) || 0) / totalWeight) * 360;
    const margin = Math.min(sliceDeg * 0.2, 4);
    const targetDeg = startDeg + margin + Math.random() * Math.max(0.5, sliceDeg - margin * 2);

    // 指针位于顶部 (270度)，需满足 (targetDeg + finalRot) % 360 === 270
    const desiredMod = ((270 - targetDeg) % 360 + 360) % 360;
    const currentMod = ((wheelRotation % 360) + 360) % 360;
    const delta = ((desiredMod - currentMod) + 360) % 360;
    wheelRotation += 5 * 360 + delta;

    const canvas = document.getElementById("wheelCanvas");
    if (canvas) {
      canvas.style.transform = `rotate(${wheelRotation}deg)`;
    }

    const chosen = slices[chosenIndex];
    setTimeout(() => {
      isSpinning = false;
      state.progress.lastRouletteDate = todayStr();
      state.progress.rouletteHistory.unshift({
        date: todayStr(),
        label: chosen.label,
        detail: chosen.detail,
        penaltyCount: chosen.penaltyCount || 0
      });

      let drawnPenalties = [];
      if (chosen.penaltyCount > 0) {
        drawnPenalties = assignPenalties(chosen.penaltyCount, `每日轮盘：${chosen.label}`);
      } else {
        saveState();
      }

      openModal({
        title: `🎡 今日轮盘结果：${chosen.label}`,
        bodyHtml: `
          <p style="font-size:15px;">${escapeHtml(chosen.detail)}</p>
          ${
            drawnPenalties.length > 0
              ? `<div style="margin-top:12px;padding:12px;background:var(--danger-soft);border-radius:8px;color:#991b1b;">
                  <strong>已自动触发 ${drawnPenalties.length} 项处分：</strong>
                  <ul style="margin:6px 0 0;padding-left:18px;">
                    ${drawnPenalties.map((p) => `<li>${escapeHtml(p.text)}</li>`).join("")}
                  </ul>
                </div>`
              : ""
          }
        `,
        footerButtons: [
          ...(drawnPenalties.length > 0
            ? [{ label: "前往处分列表", className: "btn-danger", onClick: () => { closeModal(); switchView("penalties"); } }]
            : []),
          { label: "确定", className: "btn-primary", onClick: () => { closeModal(); renderRoulette(); } }
        ]
      });
    }, 4100);
  }

  // ==================== 视图 4：处分与任务 ====================

  function renderPenalties() {
    const container = document.getElementById("view-penalties");
    const pending = state.progress.pendingPenalties;
    const completed = state.progress.completedPenalties;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>处分与加练任务</h2>
          <p>翘课、课程考核失败、毕业考核失败或触发轮盘事件时，系统会从处分库中随机抽取任务。</p>
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-danger btn-sm" id="drawPenaltyBtn">🎲 随机抽取 1 项处分</button>
          <button class="btn btn-outline btn-sm" id="penaltiesEditBtn">✏️ 编辑处分库</button>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-title">
            <span>🔥 待执行处分</span>
            <span class="badge ${pending.length > 0 ? "badge-danger" : "badge-success"}">${pending.length} 项待完成</span>
          </div>
          ${
            pending.length === 0
              ? `<div style="padding:28px 0;text-align:center;color:var(--text-muted);">太棒了！当前没有待执行的处分。</div>`
              : pending
                  .map(
                    (p) => `
                    <div class="task-item pending">
                      <div>
                        <div style="font-weight:600;">${escapeHtml(p.text)}</div>
                        <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">来源：${escapeHtml(p.source)} · ${escapeHtml(p.createdAt)}</div>
                      </div>
                      <button class="btn btn-success btn-sm" data-complete-pen="${escapeHtml(p.uid)}">标记完成</button>
                    </div>
                  `
                  )
                  .join("")
          }
        </div>

        <div class="card">
          <div class="card-title">
            <span>📋 处分库一览（共 ${state.config.penalties.length} 项）</span>
          </div>
          ${state.config.penalties
            .map(
              (p, idx) => `
              <div class="task-item" style="background:var(--surface-alt);">
                <div><strong>${idx + 1}.</strong> ${escapeHtml(p.text)}</div>
              </div>
            `
            )
            .join("")}
        </div>
      </div>

      <div class="card" style="margin-top:18px;">
        <div class="card-title">
          <span>✅ 已完成记录</span>
          ${completed.length > 0 ? `<button class="btn btn-ghost btn-sm" id="clearCompletedPenBtn">清空记录</button>` : ""}
        </div>
        ${
          completed.length === 0
            ? `<div style="color:var(--text-muted);font-size:13px;">暂无已完成处分记录。</div>`
            : completed
                .slice(0, 20)
                .map(
                  (p) => `
                  <div class="task-item done">
                    <div>
                      <div>${escapeHtml(p.text)}</div>
                      <div style="font-size:12px;color:var(--text-muted);">来源：${escapeHtml(p.source)} · 完成于 ${escapeHtml(p.completedAt)}</div>
                    </div>
                  </div>
                `
                )
                .join("")
        }
      </div>
    `;

    document.getElementById("drawPenaltyBtn").addEventListener("click", () => {
      const drawn = assignPenalties(1, "手动随机抽取");
      if (drawn.length) {
        showToast("已抽取处分：" + drawn[0].text, "warning");
        renderPenalties();
      } else {
        showToast("处分库为空，请先在编辑器中添加", "danger");
      }
    });

    document.getElementById("penaltiesEditBtn").addEventListener("click", () => {
      currentEditorTab = "penalties";
      switchView("editor");
    });

    container.querySelectorAll("button[data-complete-pen]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.completePen;
        const idx = state.progress.pendingPenalties.findIndex((x) => x.uid === id);
        if (idx !== -1) {
          const [item] = state.progress.pendingPenalties.splice(idx, 1);
          item.completedAt = new Date().toLocaleString();
          state.progress.completedPenalties.unshift(item);
          saveState();
          showToast("处分已标记为完成", "success");
          renderPenalties();
        }
      });
    });

    const clearBtn = document.getElementById("clearCompletedPenBtn");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.progress.completedPenalties = [];
        saveState();
        renderPenalties();
      });
    }
  }

  // ==================== 视图 5：毕业考核与证书 ====================

  function renderGraduation() {
    const container = document.getElementById("view-graduation");
    const grad = getGraduationStatus();
    const { settings } = state.config;
    const examItems = state.config.graduationExam;
    const allChecked = examItems.length > 0 && examItems.every((i) => state.progress.graduationCheckedIds.includes(i.id));

    container.innerHTML = `
      <div class="page-header no-print">
        <div>
          <h2>终极毕业考核与证书</h2>
          <p>修满 ${grad.targetCredits} 学分并完成全部专业必修课后，即可开启毕业考核并领取毕业证书。</p>
        </div>
        <button class="btn btn-outline btn-sm" id="gradEditBtn">✏️ 编辑毕业考核项</button>
      </div>

      <div class="card no-print">
        <div class="card-title"><span>📋 毕业资格审查</span></div>
        <div class="grid-2">
          <div class="task-item" style="margin:0;">
            <div>
              <strong>学分达标要求</strong>
              <div style="font-size:12px;color:var(--text-muted);">当前 ${grad.credits} / 目标 ${grad.targetCredits} 学分</div>
            </div>
            <span class="badge ${grad.creditsOk ? "badge-success" : "badge-warning"}">${grad.creditsOk ? "✓ 已达标" : "未达标"}</span>
          </div>
          <div class="task-item" style="margin:0;">
            <div>
              <strong>专业必修课全部通过</strong>
              <div style="font-size:12px;color:var(--text-muted);">已完成 ${grad.reqPassed} / ${grad.reqTotal} 门必修课</div>
            </div>
            <span class="badge ${grad.majorsOk ? "badge-success" : "badge-warning"}">${grad.majorsOk ? "✓ 已达标" : "未达标"}</span>
          </div>
        </div>
      </div>

      ${
        !state.progress.graduated
          ? `
            <div class="card no-print">
              <div class="card-title">
                <span>🔥 终极毕业考核清单</span>
                <span class="badge ${grad.eligible ? "badge-primary" : "badge-neutral"}">${grad.eligible ? "可参加考核" : "尚未解锁"}</span>
              </div>
              <p style="color:var(--text-muted);font-size:14px;margin-top:0;">${escapeHtml(settings.certificateGreeting || "")}</p>
              <div style="margin: 14px 0;">
                ${examItems
                  .map((item, idx) => {
                    const checked = state.progress.graduationCheckedIds.includes(item.id);
                    return `
                      <label class="task-item" style="cursor:${grad.eligible ? "pointer" : "not-allowed"};opacity:${grad.eligible ? 1 : 0.65};">
                        <div style="display:flex;align-items:center;gap:10px;">
                          <input type="checkbox" data-grad-item="${escapeHtml(item.id)}" ${checked ? "checked" : ""} ${grad.eligible ? "" : "disabled"} />
                          <span><strong>${idx + 1}.</strong> ${escapeHtml(item.text)}</span>
                        </div>
                      </label>
                    `;
                  })
                  .join("")}
              </div>
              <div style="display:flex;gap:10px;flex-wrap:wrap;">
                <button class="btn btn-success" id="passGradBtn" ${grad.eligible && allChecked ? "" : "disabled"}>
                  🎓 确认通过毕业考核并颁发证书
                </button>
                <button class="btn btn-danger" id="failGradBtn" ${grad.eligible ? "" : "disabled"}>
                  ❌ 考核失败（触发 ${settings.gradFailPenalties || 5} 项处分）
                </button>
              </div>
            </div>
          `
          : `
            <div class="certificate-paper" id="certificatePaper">
              <div class="certificate-seal">🎓</div>
              <h2 class="certificate-title">${escapeHtml(settings.certificateTitle || "荣誉毕业证书")}</h2>
              <div class="certificate-subtitle">${escapeHtml(settings.academyName)} · 官方认证</div>

              <div class="certificate-body">
                <div class="profile-grid">
                  ${state.config.profile.fields
                    .map(
                      (f) => `
                      <div class="profile-item">
                        <div class="profile-item-label">${escapeHtml(f.label)}</div>
                        <div class="profile-item-value">${escapeHtml(f.value || "-")}</div>
                      </div>
                    `
                    )
                    .join("")}
                  <div class="profile-item">
                    <div class="profile-item-label">修得总学分</div>
                    <div class="profile-item-value">${grad.credits} 学分</div>
                  </div>
                  <div class="profile-item">
                    <div class="profile-item-label">毕业日期</div>
                    <div class="profile-item-value">${escapeHtml(state.progress.graduatedAt || todayStr())}</div>
                  </div>
                </div>

                <div style="margin-top:16px;">
                  <div style="font-size:12px;color:var(--text-muted);margin-bottom:4px;">毕业结语 / 个人寄语</div>
                  <textarea class="textarea-input no-print" id="certNoteInput" placeholder="在这里填写你的毕业感言或结语（将自动保存并显示在打印证书中）...">${escapeHtml(state.progress.certificateNote || "")}</textarea>
                  <div class="print-only-note" style="font-size:14px;margin-top:6px;white-space:pre-wrap;">${escapeHtml(state.progress.certificateNote || "")}</div>
                </div>
              </div>

              <p class="certificate-outro">${escapeHtml(settings.certificateOutro || "")}</p>

              <div class="no-print" style="margin-top:24px;display:flex;justify-content:center;gap:10px;flex-wrap:wrap;">
                <button class="btn btn-primary" id="printCertBtn">🖨️ 打印 / 另存为 PDF</button>
                <button class="btn btn-outline" id="revokeGradBtn">返回重新考核</button>
              </div>
            </div>
          `
      }
    `;

    document.getElementById("gradEditBtn").addEventListener("click", () => {
      currentEditorTab = "graduation";
      switchView("editor");
    });

    container.querySelectorAll("input[data-grad-item]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const id = cb.dataset.gradItem;
        if (cb.checked) {
          if (!state.progress.graduationCheckedIds.includes(id)) {
            state.progress.graduationCheckedIds.push(id);
          }
        } else {
          state.progress.graduationCheckedIds = state.progress.graduationCheckedIds.filter((x) => x !== id);
        }
        saveState();
        renderGraduation();
      });
    });

    const passBtn = document.getElementById("passGradBtn");
    if (passBtn) {
      passBtn.addEventListener("click", () => {
        state.progress.graduated = true;
        state.progress.graduatedAt = todayStr();
        saveState();
        showToast("恭喜顺利毕业！毕业证书已生成！", "success");
        renderGraduation();
      });
    }

    const failBtn = document.getElementById("failGradBtn");
    if (failBtn) {
      failBtn.addEventListener("click", () => {
        const count = Number(settings.gradFailPenalties) || 5;
        const drawn = assignPenalties(count, "终极毕业考核失败");
        state.progress.graduationCheckedIds = [];
        saveState();
        openModal({
          title: "❌ 毕业考核失败",
          bodyHtml: `<p>毕业考核未通过，系统已分配 <strong>${drawn.length}</strong> 项处分：</p>
            <ul>${drawn.map((p) => `<li>${escapeHtml(p.text)}</li>`).join("")}</ul>`,
          footerButtons: [
            { label: "查看待办处分", className: "btn-danger", onClick: () => { closeModal(); switchView("penalties"); } },
            { label: "确定", className: "btn-outline", onClick: () => { closeModal(); renderGraduation(); } }
          ]
        });
      });
    }

    const certNoteInput = document.getElementById("certNoteInput");
    if (certNoteInput) {
      certNoteInput.addEventListener("input", () => {
        state.progress.certificateNote = certNoteInput.value;
        saveState();
        const preview = container.querySelector(".print-only-note");
        if (preview) preview.textContent = certNoteInput.value;
      });
    }

    const printBtn = document.getElementById("printCertBtn");
    if (printBtn) {
      printBtn.addEventListener("click", () => window.print());
    }

    const revokeBtn = document.getElementById("revokeGradBtn");
    if (revokeBtn) {
      revokeBtn.addEventListener("click", () => {
        state.progress.graduated = false;
        saveState();
        renderGraduation();
      });
    }
  }

  // ==================== 视图 6：内容编辑器 ====================

  function renderEditor() {
    const container = document.getElementById("view-editor");
    const tabs = [
      { id: "general", label: "基础与学分规则" },
      { id: "profile", label: "学生档案" },
      { id: "majors", label: "专业与必修课" },
      { id: "courses", label: "课程库" },
      { id: "lockbox", label: "学习锁盒文案" },
      { id: "roulette", label: "每日轮盘" },
      { id: "penalties", label: "处分库" },
      { id: "graduation", label: "毕业考核与证书" },
      { id: "data", label: "导入 / 导出 / 重置" }
    ];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h2>内容编辑器</h2>
          <p>在这里自由修改学院名称、档案字段、专业、课程、轮盘概率、处分池与毕业考核，所有修改实时自动保存。</p>
        </div>
        <button class="btn btn-primary btn-sm" id="editorDoneBtn">✓ 完成并返回总览</button>
      </div>

      <div class="card">
        <div class="editor-tabs">
          ${tabs
            .map(
              (t) => `<button class="editor-tab ${currentEditorTab === t.id ? "active" : ""}" data-ed-tab="${t.id}">${t.label}</button>`
            )
            .join("")}
        </div>
        <div id="editorTabContent"></div>
      </div>
    `;

    document.getElementById("editorDoneBtn").addEventListener("click", () => switchView("dashboard"));
    container.querySelectorAll(".editor-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        currentEditorTab = btn.dataset.edTab;
        renderEditor();
      });
    });

    const contentEl = document.getElementById("editorTabContent");
    if (currentEditorTab === "general") renderEditorGeneral(contentEl);
    else if (currentEditorTab === "profile") renderEditorProfile(contentEl);
    else if (currentEditorTab === "majors") renderEditorMajors(contentEl);
    else if (currentEditorTab === "courses") renderEditorCourses(contentEl);
    else if (currentEditorTab === "lockbox") renderEditorLockbox(contentEl);
    else if (currentEditorTab === "roulette") renderEditorRoulette(contentEl);
    else if (currentEditorTab === "penalties") renderEditorPenalties(contentEl);
    else if (currentEditorTab === "graduation") renderEditorGraduation(contentEl);
    else if (currentEditorTab === "data") renderEditorData(contentEl);
  }

  function renderEditorGeneral(el) {
    const s = state.config.settings;
    el.innerHTML = `
      <div class="form-grid">
        <div class="form-group">
          <label>学院 / 网站名称</label>
          <input class="text-input" id="edAcademyName" value="${escapeHtml(s.academyName)}" />
        </div>
        <div class="form-group">
          <label>副标题 / 简介</label>
          <input class="text-input" id="edAcademySub" value="${escapeHtml(s.academySubtitle || "")}" />
        </div>
        <div class="form-group">
          <label>毕业所需学分</label>
          <input type="number" min="1" class="text-input" id="edGradCredits" value="${s.graduationCredits}" />
        </div>
        <div class="form-group">
          <label>课程考核失败处分数</label>
          <input type="number" min="0" class="text-input" id="edExamFailPen" value="${s.examFailPenalties}" />
        </div>
        <div class="form-group">
          <label>毕业考核失败处分数</label>
          <input type="number" min="0" class="text-input" id="edGradFailPen" value="${s.gradFailPenalties}" />
        </div>
        <div class="form-group">
          <label>翘课/缺勤处分数</label>
          <input type="number" min="0" class="text-input" id="edSkipPen" value="${s.skipClassPenalties}" />
        </div>
      </div>

      <h4 style="margin:22px 0 10px;">课程等级与学分解锁门槛</h4>
      ${s.tiers
        .map(
          (t, i) => `
          <div class="editor-row">
            <div class="form-grid">
              <div class="form-group">
                <label>等级名称</label>
                <input class="text-input" data-tier-idx="${i}" data-field="name" value="${escapeHtml(t.name)}" />
              </div>
              <div class="form-group">
                <label>单门学分</label>
                <input type="number" min="1" class="text-input" data-tier-idx="${i}" data-field="credits" value="${t.credits}" />
              </div>
              <div class="form-group">
                <label>解锁所需学分</label>
                <input type="number" min="0" class="text-input" data-tier-idx="${i}" data-field="unlockCredits" value="${t.unlockCredits}" />
              </div>
              <div class="form-group">
                <label>标签颜色</label>
                <input type="color" class="text-input" style="height:38px;padding:4px;" data-tier-idx="${i}" data-field="color" value="${escapeHtml(t.color || "#4f46e5")}" />
              </div>
            </div>
          </div>
        `
        )
        .join("")}
    `;

    const bind = (id, key, isNum) => {
      document.getElementById(id).addEventListener("input", (e) => {
        s[key] = isNum ? Number(e.target.value) || 0 : e.target.value;
        saveState();
      });
    };
    bind("edAcademyName", "academyName", false);
    bind("edAcademySub", "academySubtitle", false);
    bind("edGradCredits", "graduationCredits", true);
    bind("edExamFailPen", "examFailPenalties", true);
    bind("edGradFailPen", "gradFailPenalties", true);
    bind("edSkipPen", "skipClassPenalties", true);

    el.querySelectorAll("[data-tier-idx]").forEach((input) => {
      input.addEventListener("input", () => {
        const idx = Number(input.dataset.tierIdx);
        const field = input.dataset.field;
        s.tiers[idx][field] = field === "credits" || field === "unlockCredits" ? Number(input.value) || 0 : input.value;
        saveState();
      });
    });
  }

  function renderEditorProfile(el) {
    const fields = state.config.profile.fields;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;color:var(--text-muted);">支持自定义任意档案字段（如姓名、性别、出生年月、入学时间、学院、身份、导师等）。</span>
        <button class="btn btn-primary btn-sm" id="addProfileFieldBtn">+ 新增字段</button>
      </div>
      ${fields
        .map(
          (f, idx) => `
          <div class="editor-row">
            <div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;">
              <div class="form-group" style="flex:1;min-width:160px;">
                <label>字段名称</label>
                <input class="text-input" data-pf-idx="${idx}" data-field="label" value="${escapeHtml(f.label)}" />
              </div>
              <div class="form-group" style="flex:2;min-width:200px;">
                <label>字段内容</label>
                <input class="text-input" data-pf-idx="${idx}" data-field="value" value="${escapeHtml(f.value)}" />
              </div>
              <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-pf="${idx}">删除</button>
            </div>
          </div>
        `
        )
        .join("")}
    `;

    document.getElementById("addProfileFieldBtn").addEventListener("click", () => {
      fields.push({ id: uid("pf"), label: "新字段", value: "" });
      saveState();
      renderEditorProfile(el);
    });

    el.querySelectorAll("[data-pf-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        fields[Number(inp.dataset.pfIdx)][inp.dataset.field] = inp.value;
        saveState();
      });
    });

    el.querySelectorAll("[data-del-pf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        fields.splice(Number(btn.dataset.delPf), 1);
        saveState();
        renderEditorProfile(el);
      });
    });
  }

  function renderEditorMajors(el) {
    const majors = state.config.majors;
    const courses = state.config.courses;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;color:var(--text-muted);">为每个专业勾选对应的必修课程。完成所有专业的全部必修课是毕业前提之一。</span>
        <button class="btn btn-primary btn-sm" id="addMajorBtn">+ 新增专业</button>
      </div>
      ${majors
        .map(
          (m, idx) => `
          <div class="editor-row">
            <div class="editor-row-header">
              <strong>专业 #${idx + 1}</strong>
              <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-major="${idx}">删除专业</button>
            </div>
            <div class="form-grid" style="margin-bottom:10px;">
              <div class="form-group">
                <label>专业名称</label>
                <input class="text-input" data-major-idx="${idx}" data-field="name" value="${escapeHtml(m.name)}" />
              </div>
              <div class="form-group">
                <label>专业简介</label>
                <input class="text-input" data-major-idx="${idx}" data-field="description" value="${escapeHtml(m.description || "")}" />
              </div>
            </div>
            <div class="form-group">
              <label>勾选该专业的必修课（已选 ${m.requiredCourseIds.length} 门）</label>
              <div class="checkbox-grid">
                ${courses
                  .map((c) => {
                    const checked = m.requiredCourseIds.includes(c.id);
                    return `
                      <label class="checkbox-pill">
                        <input type="checkbox" data-major-req="${idx}" value="${escapeHtml(c.id)}" ${checked ? "checked" : ""} />
                        <span>${escapeHtml(c.name)}</span>
                      </label>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          </div>
        `
        )
        .join("")}
    `;

    document.getElementById("addMajorBtn").addEventListener("click", () => {
      majors.push({ id: uid("major"), name: "新专业", description: "", requiredCourseIds: [] });
      saveState();
      renderEditorMajors(el);
    });

    el.querySelectorAll("[data-major-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        majors[Number(inp.dataset.majorIdx)][inp.dataset.field] = inp.value;
        saveState();
      });
    });

    el.querySelectorAll("[data-major-req]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const m = majors[Number(cb.dataset.majorReq)];
        if (cb.checked) {
          if (!m.requiredCourseIds.includes(cb.value)) m.requiredCourseIds.push(cb.value);
        } else {
          m.requiredCourseIds = m.requiredCourseIds.filter((id) => id !== cb.value);
        }
        saveState();
      });
    });

    el.querySelectorAll("[data-del-major]").forEach((btn) => {
      btn.addEventListener("click", () => {
        majors.splice(Number(btn.dataset.delMajor), 1);
        saveState();
        renderEditorMajors(el);
      });
    });
  }

  function renderEditorCourses(el) {
    const courses = state.config.courses;
    const tiers = state.config.settings.tiers;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;color:var(--text-muted);">共 ${courses.length} 门课程。修改后立即生效。</span>
        <button class="btn btn-primary btn-sm" id="addCourseBtn">+ 新增课程</button>
      </div>
      ${courses
        .map(
          (c, idx) => `
          <div class="editor-row">
            <div class="editor-row-header">
              <strong>#${idx + 1} ${escapeHtml(c.name)}</strong>
              <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-course="${idx}">删除课程</button>
            </div>
            <div class="form-grid" style="margin-bottom:10px;">
              <div class="form-group">
                <label>课程名称</label>
                <input class="text-input" data-c-idx="${idx}" data-field="name" value="${escapeHtml(c.name)}" />
              </div>
              <div class="form-group">
                <label>课程等级</label>
                <select class="select-input" data-c-idx="${idx}" data-field="tierId">
                  ${tiers.map((t) => `<option value="${escapeHtml(t.id)}" ${c.tierId === t.id ? "selected" : ""}>${escapeHtml(t.name)} (${t.credits}分)</option>`).join("")}
                </select>
              </div>
              <div class="form-group">
                <label>课程时间（天）</label>
                <input type="number" min="1" class="text-input" data-c-idx="${idx}" data-field="durationDays" value="${c.durationDays}" />
              </div>
            </div>
            <div class="form-grid" style="margin-bottom:10px;">
              <div class="form-group">
                <label>课程内容</label>
                <textarea class="textarea-input" data-c-idx="${idx}" data-field="content">${escapeHtml(c.content)}</textarea>
              </div>
              <div class="form-group">
                <label>课程考核</label>
                <textarea class="textarea-input" data-c-idx="${idx}" data-field="exam">${escapeHtml(c.exam)}</textarea>
              </div>
            </div>
            <div class="form-grid">
              <div class="form-group">
                <label>上课星期（<span data-ed-day-count="${idx}">已选 ${(c.scheduleDays || []).length} / 最多 ${getMaxScheduleDays(c)} 天</span>）</label>
                <div class="weekday-pills" data-ed-pills="${idx}">
                  ${WEEKDAYS.map((w) => {
                    const isSelected = (c.scheduleDays || []).includes(w.id);
                    const reachedMax = !isSelected && (c.scheduleDays || []).length >= getMaxScheduleDays(c);
                    return `
                      <button type="button" class="weekday-pill ${isSelected ? "active" : ""} ${reachedMax ? "limit-reached" : ""}" data-ed-c-day="${idx}" data-day-id="${w.id}">
                        ${w.label}
                      </button>
                    `;
                  }).join("")}
                </div>
              </div>
              <div class="form-group">
                <label>上课时间段 / 节次（可选）</label>
                <input class="text-input" data-c-idx="${idx}" data-field="scheduleTime" value="${escapeHtml(c.scheduleTime || "")}" placeholder="如 19:00-20:00 / 第1-2节" />
              </div>
              <div class="form-group">
                <label>课程图片</label>
                ${
                  c.image
                    ? `
                      <div class="course-image-preview" style="height:120px;margin-bottom:6px;">
                        <img src="${escapeHtml(c.image)}" alt="${escapeHtml(c.name)}" />
                      </div>
                      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                        <button type="button" class="btn btn-outline btn-sm" data-ed-upload-img="${escapeHtml(c.id)}">替换图片</button>
                        <button type="button" class="btn btn-outline btn-sm" data-ed-url-img="${escapeHtml(c.id)}">图片链接</button>
                        <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger);" data-ed-del-img="${escapeHtml(c.id)}">删除</button>
                      </div>
                    `
                    : `
                      <button type="button" class="course-image-placeholder" style="height:108px;margin-bottom:6px;" data-ed-upload-img="${escapeHtml(c.id)}">
                        <span class="course-image-placeholder-icon" style="font-size:20px;">🖼️</span>
                        <span class="course-image-placeholder-text">点击上传图片</span>
                      </button>
                      <button type="button" class="btn btn-outline btn-sm" data-ed-url-img="${escapeHtml(c.id)}">🔗 或粘贴图片链接</button>
                    `
                }
              </div>
            </div>
          </div>
        `
        )
        .join("")}
    `;

    function syncEditorDayUI(idx) {
      const course = courses[idx];
      const maxDays = getMaxScheduleDays(course);
      const selected = course.scheduleDays || [];
      const countEl = el.querySelector(`[data-ed-day-count="${idx}"]`);
      if (countEl) {
        countEl.textContent = `已选 ${selected.length} / 最多 ${maxDays} 天`;
      }
      const pillsWrap = el.querySelector(`[data-ed-pills="${idx}"]`);
      if (pillsWrap) {
        pillsWrap.querySelectorAll("[data-ed-c-day]").forEach((btn) => {
          const dayId = Number(btn.dataset.dayId);
          const isSelected = selected.includes(dayId);
          btn.classList.toggle("active", isSelected);
          btn.classList.toggle("limit-reached", !isSelected && selected.length >= maxDays);
        });
      }
    }

    document.getElementById("addCourseBtn").addEventListener("click", () => {
      courses.unshift({
        id: uid("c"),
        name: "新课程",
        tierId: tiers[0] ? tiers[0].id : "intro",
        durationDays: 3,
        content: "填写日常课程任务内容",
        exam: "填写考核达标要求",
        scheduleDays: [],
        scheduleTime: "",
        image: ""
      });
      saveState();
      renderEditorCourses(el);
    });

    el.querySelectorAll("[data-c-idx]").forEach((inp) => {
      const ev = inp.tagName === "SELECT" ? "change" : "input";
      inp.addEventListener(ev, () => {
        const idx = Number(inp.dataset.cIdx);
        const field = inp.dataset.field;
        if (field === "durationDays") {
          const newDays = Math.max(1, Number(inp.value) || 1);
          courses[idx].durationDays = newDays;
          const maxDays = getMaxScheduleDays(courses[idx]);
          if ((courses[idx].scheduleDays || []).length > maxDays) {
            courses[idx].scheduleDays = courses[idx].scheduleDays.slice(0, maxDays);
            showToast(`课程天数调整为 ${newDays} 天，已自动裁减超出上限的上课星期`, "warning");
          }
          saveState();
          syncEditorDayUI(idx);
        } else {
          courses[idx][field] = inp.value;
          saveState();
        }
      });
    });

    el.querySelectorAll("[data-ed-c-day]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.edCDay);
        const dayId = Number(btn.dataset.dayId);
        toggleCourseDay(courses[idx], dayId);
        syncEditorDayUI(idx);
      });
    });

    el.querySelectorAll("[data-ed-upload-img]").forEach((btn) => {
      btn.addEventListener("click", () => triggerImageUpload(btn.dataset.edUploadImg));
    });

    el.querySelectorAll("[data-ed-url-img]").forEach((btn) => {
      btn.addEventListener("click", () => openImageUrlModal(btn.dataset.edUrlImg, () => renderEditorCourses(el)));
    });

    el.querySelectorAll("[data-ed-del-img]").forEach((btn) => {
      btn.addEventListener("click", () => removeCourseImage(btn.dataset.edDelImg, () => renderEditorCourses(el)));
    });

    el.querySelectorAll("[data-del-course]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.delCourse);
        const removed = courses.splice(idx, 1)[0];
        if (removed) {
          state.config.majors.forEach((m) => {
            m.requiredCourseIds = m.requiredCourseIds.filter((id) => id !== removed.id);
          });
        }
        saveState();
        renderEditorCourses(el);
      });
    });
  }

  function renderEditorLockbox(el) {
    if (!state.config.settings.lockbox) {
      state.config.settings.lockbox = Object.assign({}, DEFAULT_LOCKBOX_TEXTS);
    }
    const lbText = state.config.settings.lockbox;
    el.innerHTML = `
      <div class="form-grid" style="margin-bottom:14px;">
        <div class="form-group">
          <label>锁盒模块名称（侧栏与页头标题）</label>
          <input class="text-input" data-lb-key="navName" value="${escapeHtml(lbText.navName)}" />
        </div>
        <div class="form-group">
          <label>新建封存卡片标题</label>
          <input class="text-input" data-lb-key="createTitle" value="${escapeHtml(lbText.createTitle)}" />
        </div>
        <div class="form-group">
          <label>默认封存标题</label>
          <input class="text-input" data-lb-key="sealedTitleDefault" value="${escapeHtml(lbText.sealedTitleDefault)}" />
        </div>
        <div class="form-group">
          <label>封存按钮文字</label>
          <input class="text-input" data-lb-key="sealButtonText" value="${escapeHtml(lbText.sealButtonText)}" />
        </div>
        <div class="form-group">
          <label>解锁展示标题前缀</label>
          <input class="text-input" data-lb-key="unlockedPrefix" value="${escapeHtml(lbText.unlockedPrefix)}" />
        </div>
        <div class="form-group">
          <label>解锁后收起按钮文字</label>
          <input class="text-input" data-lb-key="finishButtonText" value="${escapeHtml(lbText.finishButtonText)}" />
        </div>
      </div>
      <div class="form-group" style="margin-bottom:12px;">
        <label>锁盒页面简介说明</label>
        <textarea class="textarea-input" data-lb-key="subtitle">${escapeHtml(lbText.subtitle)}</textarea>
      </div>
      <div class="form-group">
        <label>封存倒计时中的提示文案</label>
        <textarea class="textarea-input" data-lb-key="sealedHint">${escapeHtml(lbText.sealedHint)}</textarea>
      </div>
    `;

    el.querySelectorAll("[data-lb-key]").forEach((inp) => {
      inp.addEventListener("input", () => {
        lbText[inp.dataset.lbKey] = inp.value;
        saveState();
      });
    });
  }

  function renderEditorRoulette(el) {
    const slices = state.config.roulette;
    const totalWeight = slices.reduce((s, x) => s + (Number(x.weight) || 0), 0);
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
        <span style="font-size:13px;color:var(--text-muted);">
          当前总权重：<strong id="edRouletteWeightSum" style="color:${totalWeight === 100 ? "var(--success)" : "var(--warning)"};">${totalWeight}%</strong>（建议总和为 100%，也可按任意比例自动换算）
        </span>
        <button class="btn btn-primary btn-sm" id="addRouletteBtn">+ 新增轮盘选项</button>
      </div>
      ${slices
        .map(
          (s, idx) => `
          <div class="editor-row">
            <div class="editor-row-header">
              <strong>选项 #${idx + 1}</strong>
              <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-r="${idx}">删除</button>
            </div>
            <div class="form-grid" style="margin-bottom:8px;">
              <div class="form-group">
                <label>轮盘显示短标题</label>
                <input class="text-input" data-r-idx="${idx}" data-field="label" value="${escapeHtml(s.label)}" />
              </div>
              <div class="form-group">
                <label>概率权重 (%)</label>
                <input type="number" min="1" class="text-input" data-r-idx="${idx}" data-field="weight" value="${s.weight}" />
              </div>
              <div class="form-group">
                <label>自动触发处分数</label>
                <input type="number" min="0" class="text-input" data-r-idx="${idx}" data-field="penaltyCount" value="${s.penaltyCount || 0}" />
              </div>
              <div class="form-group">
                <label>扇区颜色</label>
                <input type="color" class="text-input" style="height:38px;padding:4px;" data-r-idx="${idx}" data-field="color" value="${escapeHtml(s.color || "#4f46e5")}" />
              </div>
            </div>
            <div class="form-group">
              <label>详细规则说明</label>
              <input class="text-input" data-r-idx="${idx}" data-field="detail" value="${escapeHtml(s.detail)}" />
            </div>
          </div>
        `
        )
        .join("")}
    `;

    document.getElementById("addRouletteBtn").addEventListener("click", () => {
      slices.push({
        id: uid("r"),
        label: "新选项",
        detail: "填写抽中此项后的规则说明",
        weight: 10,
        color: "#6366f1",
        penaltyCount: 0
      });
      saveState();
      renderEditorRoulette(el);
    });

    el.querySelectorAll("[data-r-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.dataset.rIdx);
        const field = inp.dataset.field;
        slices[idx][field] = field === "weight" || field === "penaltyCount" ? Number(inp.value) || 0 : inp.value;
        saveState();
        const sum = slices.reduce((a, b) => a + (Number(b.weight) || 0), 0);
        const sumEl = document.getElementById("edRouletteWeightSum");
        if (sumEl) {
          sumEl.textContent = sum + "%";
          sumEl.style.color = sum === 100 ? "var(--success)" : "var(--warning)";
        }
      });
    });

    el.querySelectorAll("[data-del-r]").forEach((btn) => {
      btn.addEventListener("click", () => {
        slices.splice(Number(btn.dataset.delR), 1);
        saveState();
        renderEditorRoulette(el);
      });
    });
  }

  function renderEditorPenalties(el) {
    const list = state.config.penalties;
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <span style="font-size:13px;color:var(--text-muted);">共 ${list.length} 条处分/加练任务，将等概率随机抽取。</span>
        <button class="btn btn-primary btn-sm" id="addPenBtn">+ 新增处分项</button>
      </div>
      ${list
        .map(
          (p, idx) => `
          <div class="editor-row" style="display:flex;gap:10px;align-items:center;">
            <strong>${idx + 1}.</strong>
            <input class="text-input" style="flex:1;" data-p-idx="${idx}" value="${escapeHtml(p.text)}" />
            <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-p="${idx}">删除</button>
          </div>
        `
        )
        .join("")}
    `;

    document.getElementById("addPenBtn").addEventListener("click", () => {
      list.push({ id: uid("p"), text: "填写新的处分或加练任务内容" });
      saveState();
      renderEditorPenalties(el);
    });

    el.querySelectorAll("[data-p-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        list[Number(inp.dataset.pIdx)].text = inp.value;
        saveState();
      });
    });

    el.querySelectorAll("[data-del-p]").forEach((btn) => {
      btn.addEventListener("click", () => {
        list.splice(Number(btn.dataset.delP), 1);
        saveState();
        renderEditorPenalties(el);
      });
    });
  }

  function renderEditorGraduation(el) {
    const s = state.config.settings;
    const items = state.config.graduationExam;
    el.innerHTML = `
      <div class="form-grid" style="margin-bottom:14px;">
        <div class="form-group">
          <label>毕业证书标题</label>
          <input class="text-input" id="edCertTitle" value="${escapeHtml(s.certificateTitle || "")}" />
        </div>
        <div class="form-group">
          <label>考核前提示语</label>
          <input class="text-input" id="edCertGreet" value="${escapeHtml(s.certificateGreeting || "")}" />
        </div>
      </div>
      <div class="form-group" style="margin-bottom:20px;">
        <label>毕业证书底部祝贺语</label>
        <textarea class="textarea-input" id="edCertOutro">${escapeHtml(s.certificateOutro || "")}</textarea>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <strong>终极毕业考核条目（共 ${items.length} 项）</strong>
        <button class="btn btn-primary btn-sm" id="addGradItemBtn">+ 新增考核条目</button>
      </div>
      ${items
        .map(
          (item, idx) => `
          <div class="editor-row" style="display:flex;gap:10px;align-items:center;">
            <strong>${idx + 1}.</strong>
            <input class="text-input" style="flex:1;" data-g-idx="${idx}" value="${escapeHtml(item.text)}" />
            <button class="btn btn-outline btn-sm" style="color:var(--danger);" data-del-g="${idx}">删除</button>
          </div>
        `
        )
        .join("")}
    `;

    document.getElementById("edCertTitle").addEventListener("input", (e) => { s.certificateTitle = e.target.value; saveState(); });
    document.getElementById("edCertGreet").addEventListener("input", (e) => { s.certificateGreeting = e.target.value; saveState(); });
    document.getElementById("edCertOutro").addEventListener("input", (e) => { s.certificateOutro = e.target.value; saveState(); });

    document.getElementById("addGradItemBtn").addEventListener("click", () => {
      items.push({ id: uid("g"), text: "填写新的毕业考核要求" });
      saveState();
      renderEditorGraduation(el);
    });

    el.querySelectorAll("[data-g-idx]").forEach((inp) => {
      inp.addEventListener("input", () => {
        items[Number(inp.dataset.gIdx)].text = inp.value;
        saveState();
      });
    });

    el.querySelectorAll("[data-del-g]").forEach((btn) => {
      btn.addEventListener("click", () => {
        items.splice(Number(btn.dataset.delG), 1);
        saveState();
        renderEditorGraduation(el);
      });
    });
  }

  function renderEditorData(el) {
    el.innerHTML = `
      <div class="grid-2">
        <div class="editor-row">
          <h4 style="margin:0 0 8px;">📤 导出配置与存档</h4>
          <p style="font-size:13px;color:var(--text-muted);margin:0 0 14px;">你可以导出纯“蓝图配置”（方便分享或新建周期），也可以导出包含所有学分与打卡进度的“完整备份”。</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-primary btn-sm" id="exportBlueprintBtn">导出蓝图配置 (.json)</button>
            <button class="btn btn-outline btn-sm" id="exportFullBtn">导出完整存档 (.json)</button>
          </div>
        </div>

        <div class="editor-row">
          <h4 style="margin:0 0 8px;">📥 导入 JSON 文件</h4>
          <p style="font-size:13px;color:var(--text-muted);margin:0 0 14px;">自动识别“蓝图配置”或“完整存档”文件并加载。</p>
          <button class="btn btn-outline btn-sm" id="importJsonBtn">选择 JSON 文件导入</button>
        </div>
      </div>

      <div class="editor-row" style="margin-top:14px;border-color:#fecaca;background:#fffafa;">
        <h4 style="margin:0 0 8px;color:#991b1b;">⚠️ 重置选项</h4>
        <p style="font-size:13px;color:var(--text-muted);margin:0 0 14px;">清空进度会保留你编辑好的课程与规则；恢复默认则会覆盖所有自定义内容。</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-warning btn-sm" id="resetProgressBtn">仅清空学习进度</button>
          <button class="btn btn-danger btn-sm" id="resetAllBtn">恢复初始默认模板</button>
        </div>
      </div>
    `;

    document.getElementById("exportBlueprintBtn").addEventListener("click", () => {
      downloadJson({ type: "blueprint", exportedAt: new Date().toISOString(), config: state.config }, "academy-blueprint.json");
    });

    document.getElementById("exportFullBtn").addEventListener("click", () => {
      downloadJson({ type: "full-backup", exportedAt: new Date().toISOString(), config: state.config, progress: state.progress }, "academy-backup.json");
    });

    document.getElementById("importJsonBtn").addEventListener("click", () => {
      document.getElementById("importFileInput").click();
    });

    document.getElementById("resetProgressBtn").addEventListener("click", () => {
      openModal({
        title: "确认清空学习进度？",
        bodyHtml: "<p>这会清除所有已选课程、已获学分、处分记录与轮盘历史，但<strong>保留</strong>你在编辑器中修改的全部课程与规则。</p>",
        footerButtons: [
          { label: "取消", className: "btn-outline", onClick: closeModal },
          {
            label: "确认清空",
            className: "btn-warning",
            onClick: () => {
              state.progress = createInitialProgress();
              saveState();
              closeModal();
              showToast("学习进度已清空", "warning");
              renderCurrentView();
            }
          }
        ]
      });
    });

    document.getElementById("resetAllBtn").addEventListener("click", () => {
      openModal({
        title: "确认恢复初始默认模板？",
        bodyHtml: "<p>这将清除所有自定义内容和学习进度，恢复为最初的默认示例模板。</p>",
        footerButtons: [
          { label: "取消", className: "btn-outline", onClick: closeModal },
          {
            label: "确认恢复",
            className: "btn-danger",
            onClick: () => {
              state = {
                config: deepClone(window.DEFAULT_ACADEMY_DATA),
                progress: createInitialProgress()
              };
              saveState();
              closeModal();
              showToast("已恢复初始默认模板", "success");
              renderCurrentView();
            }
          }
        ]
      });
    });
  }

  function downloadJson(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("已导出 " + filename, "success");
  }

  // ==================== 全局事件初始化 ====================

  function init() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.view));
    });

    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.toggle("open");
    });

    document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
    document.getElementById("modalBackdrop").addEventListener("click", (e) => {
      if (e.target.id === "modalBackdrop") closeModal();
    });

    document.getElementById("quickExportBtn").addEventListener("click", () => {
      currentEditorTab = "data";
      switchView("editor");
    });

    document.getElementById("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (parsed && parsed.config && parsed.config.settings && Array.isArray(parsed.config.courses)) {
            state.config = normalizeConfig(parsed.config);
            if (parsed.progress) {
              state.progress = normalizeProgress(Object.assign(createInitialProgress(), parsed.progress));
            }
            saveState();
            showToast(parsed.progress ? "完整存档导入成功！" : "蓝图配置导入成功！", "success");
            renderCurrentView();
          } else {
            showToast("JSON 格式不正确，缺少必要配置字段", "danger");
          }
        } catch (err) {
          showToast("解析 JSON 文件失败：" + err.message, "danger");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    document.getElementById("courseImageInput").addEventListener("change", (e) => {
      const file = e.target.files[0];
      const cid = pendingImageCourseId;
      e.target.value = "";
      if (!file || !cid) return;
      const course = state.config.courses.find((c) => c.id === cid);
      if (!course) return;

      compressImageFile(file, 640, 0.8, (err, dataUrl) => {
        if (err) {
          showToast("图片处理失败：" + err.message, "danger");
          return;
        }
        course.image = dataUrl;
        saveState();
        showToast(`《${course.name}》图片已保存`, "success");
        renderCurrentView();
      });
    });

    document.getElementById("lockboxImageInput").addEventListener("change", (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      compressImageFile(file, 800, 0.82, (err, dataUrl) => {
        if (err) {
          showToast("图片处理失败：" + err.message, "danger");
          return;
        }
        lockboxDraft.image = dataUrl;
        lockboxDraft.mosaicPreview = "";
        if (currentView === "lockbox") renderLockbox();
      });
    });

    checkLockboxCompletion();
    setInterval(() => {
      const lb = state.progress.lockbox;
      if (!lb || !lb.activeLock) return;
      const justUnlocked = checkLockboxCompletion();
      if (justUnlocked) {
        if (currentView === "lockbox") renderLockbox();
        return;
      }
      if (currentView === "lockbox") {
        const remaining = Math.max(0, lb.activeLock.unlockAt - Date.now());
        const totalMs = Math.max(1000, lb.activeLock.durationSeconds * 1000);
        const pct = Math.min(100, Math.max(0, ((totalMs - remaining) / totalMs) * 100));
        const textEl = document.getElementById("lockboxCountdownText");
        const barEl = document.getElementById("lockboxProgressFill");
        if (textEl) textEl.textContent = formatCountdown(remaining);
        if (barEl) barEl.style.width = pct.toFixed(1) + "%";
      }
    }, 1000);

    renderCurrentView();

    // PWA Service Worker 注册与一键安装按钮
    if ("serviceWorker" in navigator && (location.protocol === "http:" || location.protocol === "https:")) {
      navigator.serviceWorker.register("./sw.js").catch((err) => {
        console.warn("Service Worker 注册失败:", err);
      });
    }

    let deferredInstallPrompt = null;
    const pwaInstallBtn = document.getElementById("pwaInstallBtn");

    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (pwaInstallBtn) pwaInstallBtn.classList.remove("hidden");
    });

    window.addEventListener("appinstalled", () => {
      deferredInstallPrompt = null;
      if (pwaInstallBtn) pwaInstallBtn.classList.add("hidden");
      showToast("已成功安装到桌面！", "success");
    });

    if (pwaInstallBtn) {
      pwaInstallBtn.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        pwaInstallBtn.classList.add("hidden");
      });
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
