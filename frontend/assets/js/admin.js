(() => {
  document.addEventListener("submit", (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form) return;
    let invalidField = null;
    form.querySelectorAll("input, select, textarea").forEach((field) => {
      if (field.type === "hidden" || field.disabled) return;
      field.setCustomValidity("");
      if (field.required && field.type !== "checkbox" && field.type !== "radio"
        && typeof field.value === "string" && field.value.trim() === "") {
        field.setCustomValidity("यो फाँट अनिवार्य छ।");
      } else if (field.type === "url" && field.value.trim() && !/^https?:\/\//i.test(field.value.trim())) {
        field.setCustomValidity("http:// वा https:// बाट सुरु हुने URL मात्र मान्य छ।");
      }
      if (field.validity.valid) {
        field.removeAttribute("aria-invalid");
      } else {
        field.setAttribute("aria-invalid", "true");
        invalidField ||= field;
      }
    });
    if (form.matches("[data-require-one-contact]")) {
      const email = form.querySelector('input[type="email"]');
      const phone = form.querySelector('input[type="tel"]');
      if (email && phone && !email.value.trim() && !phone.value.trim()) {
        const message = "कम्तीमा फोन नम्बर वा इमेलमध्ये एउटा दिनुहोस्।";
        email.setCustomValidity(message);
        phone.setCustomValidity(message);
      }
    }
    if (!invalidField && !form.checkValidity()) invalidField = form.querySelector(":invalid");
    if (invalidField) {
      event.preventDefault();
      event.stopImmediatePropagation();
      // Also announce the error through the form's live status region and link it to the field.
      const notice = form.querySelector(".notice[id]") || form.parentElement?.querySelector(".notice[id]");
      if (notice) {
        const fieldName = invalidField.labels?.[0]?.textContent.replace("*", "").trim();
        notice.classList.remove("success");
        notice.textContent = `${fieldName ? `${fieldName}: ` : ""}${invalidField.validationMessage}`;
        invalidField.setAttribute("aria-describedby", notice.id);
      }
      invalidField.reportValidity();
      invalidField.focus();
    }
  }, true);
  document.addEventListener("input", (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
    field.setCustomValidity("");
    field.removeAttribute("aria-invalid");
    const form = field.form;
    if (form?.matches("[data-require-one-contact]")) {
      form.querySelectorAll('input[type="email"], input[type="tel"]').forEach((contactField) => {
        contactField.setCustomValidity("");
        contactField.removeAttribute("aria-invalid");
      });
    }
  });

  const resolveApiBase = () => {
    const configured = String(window.FOURP_API_BASE || document.body.dataset.apiBase || "").replace(/\/$/, "");
    if (configured) return configured;
    const { protocol, hostname, port } = window.location;
    const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1"
      || hostname === "::1" || hostname === "[::1]";
    if (protocol === "file:" || (isLocalHost && port && port !== "4000")) {
      return "http://localhost:4000/api/v1";
    }
    return "/api/v1";
  };
  const apiBase = resolveApiBase();
  const parseJsonResponse = async (response) => {
    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch (error) {
      const preview = text.trim().slice(0, 40).replace(/\s+/g, " ");
      console.error("The API did not return JSON.", {
        status: response.status,
        url: response.url || apiBase,
        bodyStart: preview,
      });
      if (preview.startsWith("<")) {
        throw new Error("सर्भरबाट अपेक्षित जवाफ प्राप्त भएन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।");
      }
      throw new Error("सर्भरको जवाफ बुझ्न सकिएन। कृपया पुनः प्रयास गर्नुहोस्।");
    }
  };
  const isNetworkError = (error) => error instanceof TypeError
    || /failed to fetch|network ?error|load failed|network request failed/i.test(String(error?.message || ""));
  const networkErrorMessage = "सर्भरसँग जडान हुन सकेन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।";
  const readableError = (error, fallback = "केही गडबड भयो। कृपया पुनः प्रयास गर्नुहोस्।") => {
    const message = String(error?.message || error || "").trim();
    if (!message || isNetworkError(error) || /failed to fetch|network ?error|load failed/i.test(message)) {
      return networkErrorMessage;
    }
    if (/please sign in to continue|authentication required/i.test(message)) {
      return "कृपया जारी राख्न लगइन गर्नुहोस्।";
    }
    if (/permission|staff access required|staff accounts only|super admin access/i.test(message)) {
      return "तपाईंको खातालाई यो काम गर्ने अनुमति छैन।";
    }
    if (/requested endpoint was not found|no route for/i.test(message)
      || /^(request failed|unknown|internal|unexpected|json)/i.test(message)
      || /\(HTTP \d+\)/.test(message)) {
      return fallback;
    }
    return message;
  };
  const authScreen = document.getElementById("auth-screen");
  const adminApp = document.getElementById("admin-app");
  const loginForm = document.getElementById("login-form");
  const passwordResetRequestForm = document.getElementById("password-reset-request-form");
  const passwordResetForm = document.getElementById("password-reset-form");
  const passwordResetToken = new URLSearchParams(window.location.hash.slice(1)).get("reset");
  const loginMessage = document.getElementById("login-message");
  // The access token lives in memory only. On page load the session is restored from the
  // httpOnly refresh cookie (POST /auth/refresh), so nothing token-like is kept in Web Storage.
  let accessToken = "";
  let currentUser = null;
  // Permission keys from /auth/me. null means the API did not send them: fall back to role checks
  // and rely on the server's 403s, exactly as before.
  let currentPermissions = null;
  try {
    // Builds before this change kept the token in sessionStorage; drop any leftover copy.
    sessionStorage.removeItem("4p-admin-access-token");
  } catch {
    // Storage can be unavailable (privacy mode); nothing to clean up then.
  }
  let newsItems = [];
  let jobItems = [];
  let directoryItems = [];
  let marketplaceItems = [];
  let enquiryItems = [];
  let callCenterItems = [];
  let enquiryAssignees = [];
  let enquiryAssigneesAvailable = false;
  let paymentItems = [];
  let subscriptionItems = [];
  let premiumExpiryNotificationItems = [];
  let premiumEmailDeliveryConfigured = false;
  let adItems = [];
  let mediaItems = [];
  let roleItems = [];
  let staffItems = [];
  let accountItems = [];
  let editingNewsId = null;
  let editingRecord = null;
  let editingAdId = null;
  let refundPaymentId = null;
  let renewalSubscriptionId = null;
  let replacingMediaId = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  document.querySelectorAll('input[type="tel"]').forEach((input) => {
    input.pattern = "(?=.{7,30}$)(?=\\+?[0-9()\\s.-]+$)(?=(?:\\D*\\d){7,15}\\D*$)\\+?[0-9()\\s.-]+";
    input.title = "Use 7 to 15 digits, with an optional +, spaces, parentheses, periods or hyphens.";
  });
  const escapeText = (value) => String(value ?? "");
  // Only http(s)/blob URLs from API data may be used as href/src; anything else (javascript:, data:) is dropped.
  const safeUrl = (value) => {
    const raw = String(value ?? "").trim();
    if (!raw) return "";
    try {
      const parsed = new URL(raw, window.location.href);
      return ["http:", "https:", "blob:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
      return "";
    }
  };
  const busyControls = new WeakSet();
  // Disables a button/select (or a form's submit buttons) while an async action runs to prevent double submits.
  async function runBusy(control, task) {
    if (!control) return task();
    if (busyControls.has(control)) return undefined;
    busyControls.add(control);
    const targets = control instanceof HTMLFormElement
      ? [...control.querySelectorAll('button[type="submit"], button:not([type]), button[data-form-action]')]
      : [control];
    const previous = targets.map((target) => target.disabled);
    targets.forEach((target) => { target.disabled = true; });
    control.setAttribute("aria-busy", "true");
    try {
      return await task();
    } finally {
      busyControls.delete(control);
      control.removeAttribute("aria-busy");
      targets.forEach((target, index) => { target.disabled = previous[index]; });
    }
  }
  // Lists are paginated, so the summary is the server total; the pager shows which page is on screen.
  const countLabel = (result, noun) => {
    const total = Number(result?.pagination?.total ?? result?.items?.length ?? 0);
    return `${total.toLocaleString()} ${noun}`;
  };
  // Text search on these lists is client-side, so it only covers the page that is loaded.
  const searchScopeNote = " खोज हालको पेजका रेकर्डमा मात्र लागू हुन्छ; अरू पेज पनि हेर्नुहोस्।";

  // ---- Theme: follows prefers-color-scheme until the user picks one with the toggle ----
  const themeStorageKey = "4p-admin-theme";
  const darkSchemeQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
  const storedTheme = () => {
    try {
      const value = localStorage.getItem(themeStorageKey);
      return value === "dark" || value === "light" ? value : null;
    } catch {
      return null;
    }
  };
  function applyTheme() {
    const theme = storedTheme() || (darkSchemeQuery?.matches ? "dark" : "light");
    document.documentElement.dataset.theme = theme;
    const themeToggle = document.getElementById("theme-toggle");
    themeToggle?.setAttribute("aria-pressed", String(theme === "dark"));
    const themeLabel = themeToggle?.querySelector(".theme-toggle-label");
    if (themeLabel) themeLabel.textContent = theme === "dark" ? "Light mode" : "Dark mode";
  }
  applyTheme();
  darkSchemeQuery?.addEventListener?.("change", applyTheme);
  document.getElementById("theme-toggle")?.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(themeStorageKey, next);
    } catch {
      // Not persisted (storage blocked); the choice still applies to this page.
    }
    applyTheme();
  });

  // ---- Permissions (from /auth/me). Unknown permissions never hide anything: the server still decides. ----
  const can = (...keys) => !Array.isArray(currentPermissions) || keys.some((key) => currentPermissions.includes(key));
  const isSuperAdmin = () => Boolean(currentUser?.roles?.includes("super_admin"));

  // ---- Accessible in-page dialog that replaces window.prompt / confirm / alert ----
  const appDialog = document.getElementById("app-dialog");
  const appDialogForm = document.getElementById("app-dialog-form");
  const appDialogTitle = document.getElementById("app-dialog-title");
  const appDialogMessage = document.getElementById("app-dialog-message");
  const appDialogField = document.getElementById("app-dialog-field");
  const appDialogLabel = document.getElementById("app-dialog-label");
  const appDialogInput = document.getElementById("app-dialog-input");
  const appDialogToggle = document.getElementById("app-dialog-toggle");
  const appDialogHint = document.getElementById("app-dialog-hint");
  const appDialogError = document.getElementById("app-dialog-error");
  const appDialogConfirm = document.getElementById("app-dialog-confirm");
  const appDialogCancel = document.getElementById("app-dialog-cancel");
  let appDialogState = null;

  function setAppDialogPasswordVisible(visible) {
    appDialogInput.type = visible ? "text" : "password";
    appDialogToggle.textContent = visible ? "लुकाउनुहोस्" : "देखाउनुहोस्";
    appDialogToggle.setAttribute("aria-pressed", String(visible));
  }

  function settleAppDialog(value) {
    const state = appDialogState;
    if (!state) return;
    appDialogState = null;
    if (appDialog.open) appDialog.close();
    // Clear typed secrets (temporary passwords) from the DOM as soon as the dialog is done.
    appDialogInput.value = "";
    state.resolve(value);
  }

  /**
   * Opens the shared dialog. Resolves to true (confirm), the trimmed-or-raw input value (when
   * `input` is given) or null when cancelled (Cancel button, close button or Escape).
   * input: { label, value, type: "text"|"password", hint, inputMode, autocomplete, maxLength,
   *          readOnly, trim, validate(value) => error message or "" }
   */
  function askDialog({ title, message = "", confirmLabel = "ठीक छ", cancelLabel = "रद्द गर्नुहोस्", tone = "default", input = null }) {
    settleAppDialog(null);
    appDialogTitle.textContent = title;
    appDialogMessage.textContent = message;
    appDialogMessage.hidden = !message;
    appDialogConfirm.textContent = confirmLabel;
    appDialogConfirm.classList.toggle("danger", tone === "danger");
    appDialogCancel.hidden = cancelLabel === null;
    appDialogCancel.textContent = cancelLabel || "";
    appDialogError.textContent = "";
    appDialogInput.removeAttribute("aria-invalid");
    appDialogField.hidden = !input;
    if (input) {
      appDialogLabel.textContent = input.label;
      appDialogInput.value = input.value ?? "";
      appDialogInput.readOnly = Boolean(input.readOnly);
      appDialogInput.inputMode = input.inputMode || "text";
      appDialogInput.autocomplete = input.autocomplete || "off";
      if (input.maxLength) appDialogInput.maxLength = input.maxLength;
      else appDialogInput.removeAttribute("maxlength");
      if (input.minLength) appDialogInput.minLength = input.minLength;
      else appDialogInput.removeAttribute("minlength");
      appDialogToggle.hidden = input.type !== "password";
      setAppDialogPasswordVisible(input.type !== "password");
      appDialogHint.textContent = input.hint || "";
      appDialogHint.hidden = !input.hint;
      const describedBy = ["app-dialog-error", input.hint ? "app-dialog-hint" : ""].filter(Boolean).join(" ");
      appDialogInput.setAttribute("aria-describedby", describedBy);
    }
    appDialog.setAttribute("aria-describedby", message ? "app-dialog-message" : "");
    return new Promise((resolve) => {
      appDialogState = { resolve, input };
      appDialog.showModal();
      requestAnimationFrame(() => {
        if (input) {
          appDialogInput.focus();
          if (input.readOnly || input.value) appDialogInput.select();
        } else if (tone === "danger" && !appDialogCancel.hidden) {
          // Destructive actions start on the safe choice.
          appDialogCancel.focus();
        } else {
          appDialogConfirm.focus();
        }
      });
    });
  }
  const confirmAction = async (options) => (await askDialog({ confirmLabel: "पुष्टि गर्नुहोस्", ...options })) === true;
  const showInfoDialog = (options) => askDialog({ confirmLabel: "बन्द गर्नुहोस्", cancelLabel: null, ...options });

  appDialogForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const state = appDialogState;
    if (!state) return;
    if (!state.input || state.input.readOnly) {
      settleAppDialog(state.input?.readOnly ? appDialogInput.value : true);
      return;
    }
    const raw = appDialogInput.value;
    const value = state.input.trim === false ? raw : raw.trim();
    const error = state.input.validate ? state.input.validate(value) : "";
    if (error) {
      appDialogError.textContent = error;
      appDialogInput.setAttribute("aria-invalid", "true");
      appDialogInput.focus();
      return;
    }
    settleAppDialog(value);
  });
  appDialogCancel.addEventListener("click", () => settleAppDialog(null));
  document.getElementById("app-dialog-close").addEventListener("click", () => settleAppDialog(null));
  // Escape closes a modal <dialog> natively; treat that (and any other close) as Cancel.
  // The close event is queued, so ignore one that arrives after the dialog was already reopened.
  appDialog.addEventListener("close", () => {
    if (!appDialog.open) settleAppDialog(null);
  });
  appDialogToggle.addEventListener("click", () => {
    setAppDialogPasswordVisible(appDialogInput.type === "password");
    appDialogInput.focus();
  });
  appDialogInput.addEventListener("input", () => {
    appDialogError.textContent = "";
    appDialogInput.removeAttribute("aria-invalid");
  });
  // Keep Tab / Shift+Tab inside the dialog (browsers otherwise let focus leave to the address bar).
  appDialog.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const focusable = [...appDialog.querySelectorAll("button, input, select, textarea, [tabindex]:not([tabindex='-1'])")]
      .filter((element) => !element.disabled && !element.hidden && element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // ---- Accessible Previous / Next pager for server-paginated lists ----
  const PAGE_SIZE = 50;
  const pagers = [];
  /**
   * Renders a pager after `after` (normally the list's .table-panel). `load` re-fetches the list;
   * loaders call pager.apply(params) and pager.update(result.pagination). The pager stays hidden
   * when the endpoint sends no pagination object or everything fits on one page.
   */
  function createPager({ after, label, load, pageSize = PAGE_SIZE }) {
    const state = { page: 1, pages: 0, total: 0, loading: false };
    const nav = document.createElement("nav");
    nav.className = "pager";
    nav.setAttribute("aria-label", `${label} — पेजहरू`);
    nav.hidden = true;
    const prev = document.createElement("button");
    prev.type = "button";
    prev.className = "button secondary pager-button";
    prev.innerHTML = `${iconMarkup("chevron-left")}<span>अघिल्लो<span class="visually-hidden"> पेज</span></span>`;
    const next = document.createElement("button");
    next.type = "button";
    next.className = "button secondary pager-button";
    next.innerHTML = `<span>अर्को<span class="visually-hidden"> पेज</span></span>${iconMarkup("chevron-right")}`;
    const status = document.createElement("p");
    status.className = "pager-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.setAttribute("aria-atomic", "true");
    nav.append(prev, status, next);
    after.after(nav);

    const render = () => {
      const visible = state.pages > 1 || state.page > 1;
      nav.hidden = !visible;
      status.textContent = visible
        ? `Page ${state.page} of ${Math.max(state.pages, state.page)} · कुल ${state.total.toLocaleString()}`
        : "";
      prev.disabled = state.loading || state.page <= 1;
      next.disabled = state.loading || state.page >= state.pages;
      if (state.loading) nav.setAttribute("aria-busy", "true");
      else nav.removeAttribute("aria-busy");
    };
    async function go(delta, origin) {
      const target = state.page + delta;
      if (state.loading || target < 1 || target > state.pages) return;
      state.page = target;
      state.loading = true;
      render();
      try {
        await load();
      } finally {
        state.loading = false;
        render();
      }
      // Show the top of the new page, but keep keyboard focus in the pager. If this end of the
      // list was reached, move focus to the other button instead of leaving it on a disabled one.
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (after.classList.contains("table-panel")) {
        after.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      } else {
        after.scrollTop = 0;
      }
      const other = origin === prev ? next : prev;
      const focusTarget = nav.hidden ? after.querySelector(".table-scroll") : (!origin.disabled ? origin : other);
      focusTarget?.focus({ preventScroll: true });
    }
    prev.addEventListener("click", () => go(-1, prev));
    next.addEventListener("click", () => go(1, next));

    const pager = {
      get page() { return state.page; },
      // Filters changed: start again from the first page.
      reset() { state.page = 1; },
      apply(params, limit = pageSize) {
        params.set("page", String(state.page));
        params.set("limit", String(Math.min(100, limit)));
        return params;
      },
      // Returns true when the requested page no longer exists (e.g. after a delete) and the caller should reload.
      update(pagination) {
        const pages = Number(pagination?.pages);
        if (!pagination || !Number.isFinite(pages)) {
          state.page = 1;
          state.pages = 0;
          state.total = 0;
          render();
          return false;
        }
        state.pages = Math.max(0, pages);
        state.total = Number(pagination.total) || 0;
        if (state.page > 1 && state.page > state.pages) {
          state.page = Math.max(1, state.pages);
          render();
          return true;
        }
        render();
        return false;
      },
      clear() {
        state.page = 1;
        state.pages = 0;
        state.total = 0;
        state.loading = false;
        render();
      },
    };
    pagers.push(pager);
    return pager;
  }
  const tablePanelOf = (bodySelector) => document.querySelector(bodySelector).closest(".table-panel");

  const toastStack = document.createElement("div");
  toastStack.className = "toast-stack";
  toastStack.setAttribute("aria-live", "polite");
  document.body.append(toastStack);
  const dismissToast = (toast) => {
    toast.classList.add("is-dismissing");
    setTimeout(() => toast.remove(), 350);
  };
  const notify = (message, type = "success", timeout = 5000) => {
    if (!message) return;
    const toast = document.createElement("div");
    toast.className = `toast toast--${type}`;
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    toast.textContent = message;
    toastStack.append(toast);
    requestAnimationFrame(() => toast.classList.add("is-visible"));
    const timer = setTimeout(() => dismissToast(toast), timeout);
    toast.addEventListener("click", () => {
      clearTimeout(timer);
      dismissToast(toast);
    });
  };

  const showNotice = (element, message, success = false) => {
    if (!element) return;
    clearTimeout(element._noticeTimer);
    element.textContent = message;
    element.classList.toggle("success", success);
    element.classList.remove("is-dismissing");
    if (!message) return;
    // Only bring the message into view for the area the user is working in; background loaders
    // used to make the whole page jump between sections on startup.
    const scope = element.closest("dialog, form, .dashboard-section");
    if (scope?.contains(document.activeElement)) {
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      element.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    }
    if (!success) return;
    const isSummary = /^\s*[\d,]+\s/.test(message) || /लोड भए/.test(message);
    if (isSummary) return;
    notify(message, "success");
    const linger = /reference|सन्दर्भ|LST-|PAY-|TRK-|REF-/i.test(message) ? 15000 : 6500;
    element._noticeTimer = setTimeout(() => {
      element.classList.add("is-dismissing");
      setTimeout(() => {
        element.textContent = "";
        element.classList.remove("success", "is-dismissing");
      }, 350);
    }, linger);
  };
  const jsonBody = (response) => parseJsonResponse(response).catch(() => ({}));

  // Exchanges the httpOnly refresh cookie (path /api/v1/auth, SameSite=Strict) for a new in-memory
  // access token. The server rotates the refresh token on every call and rejects a reused one, so
  // concurrent callers (many requests hitting 401 at once) share a single in-flight refresh.
  let refreshInFlight = null;
  function refreshAccessToken() {
    refreshInFlight ||= (async () => {
      try {
        const response = await fetch(`${apiBase}/auth/refresh`, { method: "POST", credentials: "include" });
        const data = await jsonBody(response);
        if (!response.ok || !data.accessToken) {
          accessToken = "";
          return false;
        }
        accessToken = data.accessToken;
        return true;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  // Sends an authenticated request; on 401 tries one silent refresh, otherwise ends the session.
  async function authorizedFetch(path, options = {}, retry = true) {
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
    const response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
    if (response.status === 401 && retry) {
      if (await refreshAccessToken()) return authorizedFetch(path, options, false);
      handleSessionExpired();
    }
    if (!response.ok) {
      const data = await jsonBody(response);
      const error = new Error(data.error || `Request failed (${response.status})`);
      // Callers branch on the status (e.g. 409 "file still in use" offers a forced delete).
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return response;
  }

  async function apiRequest(path, options = {}, retry = true) {
    const response = await authorizedFetch(path, options, retry);
    if (response.status === 204) return null;
    return parseJsonResponse(response);
  }

  async function downloadFile(path, fallbackName) {
    const response = await authorizedFetch(path);
    const disposition = response.headers.get("content-disposition") || "";
    const matched = disposition.match(/filename="?([^";]+)"?/);
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = matched ? matched[1] : fallbackName;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Latest-request-wins loader: aborts the previous in-flight request for the same key.
  const loaderControllers = new Map();
  function startLoad(key) {
    loaderControllers.get(key)?.abort();
    const controller = new AbortController();
    loaderControllers.set(key, controller);
    return controller;
  }
  const isAbort = (error) => error?.name === "AbortError";

  function renderEmptyRow(body, message, colSpan) {
    body.replaceChildren();
    const row = document.createElement("tr");
    const cell = addCell(row, message, "empty-cell");
    cell.colSpan = colSpan;
    body.append(row);
  }

  function debounce(fn, wait = 250) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  }

  function clearSession() {
    accessToken = "";
    currentUser = null;
    currentPermissions = null;
  }

  // Removes every trace of the previous staff session from the DOM and memory.
  function resetDashboardState() {
    loaderControllers.forEach((controller) => controller.abort());
    loaderControllers.clear();
    settleAppDialog(null);
    document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
    pagers.forEach((pager) => pager.clear());
    adminApp.querySelectorAll("tbody").forEach((body) => body.replaceChildren());
    ["#metric-grid", "#analytics-grid", "#security-settings-grid", "#gateway-settings",
      "#premium-wallet-qr-settings", "#role-cards", "#invite-role-select", "#call-center-metrics"].forEach((selector) => $(selector)?.replaceChildren());
    document.querySelectorAll("form").forEach((form) => { if (form !== loginForm) form.reset(); });
    document.querySelectorAll(".notice").forEach((notice) => {
      if (notice !== loginMessage) notice.textContent = "";
    });
    $("#notification-panel").hidden = true;
    $("#notification-list").replaceChildren();
    $("#notification-count").hidden = true;
    $("#user-name").textContent = "Staff";
    $("#user-role").textContent = "Staff account";
    $("#superadmin-identity").textContent = "";
    $("#superadmin-credentials").hidden = true;
    $("#premium-wallet-qr-panel").hidden = true;
    newsItems = []; jobItems = []; directoryItems = []; marketplaceItems = [];
    enquiryItems = []; callCenterItems = []; enquiryAssignees = []; paymentItems = []; subscriptionItems = [];
    premiumExpiryNotificationItems = []; adItems = []; mediaItems = []; roleItems = [];
    staffItems = []; accountItems = [];
    editingNewsId = null; editingRecord = null; editingAdId = null;
    activeNewsCategories = []; managedNewsCategories = []; editingNewsCategoryId = null;
    populateNewsCategorySelects();
    refundPaymentId = null; renewalSubscriptionId = null; replacingMediaId = null;
  }

  function endSession(message) {
    clearSession();
    resetDashboardState();
    showLogin(message);
  }

  function handleSessionExpired() {
    if (!currentUser) return;
    endSession("तपाईंको session सकियो। कृपया पुनः लगइन गर्नुहोस्।");
  }

  function showLogin(message = "") {
    authScreen.hidden = false;
    adminApp.hidden = true;
    showAuthForm(loginForm);
    showNotice(loginMessage, message);
    $("#login-email")?.focus();
  }

  function showAuthForm(form) {
    [loginForm, passwordResetRequestForm, passwordResetForm].forEach((authForm) => {
      authForm.hidden = authForm !== form;
    });
    [loginMessage, $("#password-reset-request-message"), $("#password-reset-message")].forEach((message) => {
      if (message) showNotice(message, "");
    });
    form.querySelector("input")?.focus();
  }

  document.querySelectorAll("[data-auth-form]").forEach((button) => {
    button.addEventListener("click", () => {
      const form = document.getElementById(button.dataset.authForm);
      if (form) {
        if (form === loginForm && passwordResetToken) {
          history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        }
        showAuthForm(form);
      }
    });
  });

  // /auth/me may answer with the user object itself or with { user, permissions }; permissions may sit
  // on the user or at the top level. Older APIs send none, which keeps the previous behaviour.
  function readIdentity(payload) {
    const user = payload?.user && typeof payload.user === "object" ? payload.user : payload;
    const permissions = Array.isArray(user?.permissions) ? user.permissions
      : Array.isArray(payload?.permissions) ? payload.permissions : null;
    return { user, permissions: permissions ? permissions.map(String) : null };
  }

  // Which permission keys unlock each section (any one is enough). Mirrors the backend route guards.
  const sectionAccess = {
    "news-management": ["news.edit"],
    "ai-news-desk": ["sources.manage", "news.review", "news.edit"],
    "users-management": ["users.manage"],
    "directory-management": ["directory.moderate"],
    "jobs-management": ["jobs.moderate"],
    "marketplace-management": ["buysell.moderate"],
    "enquiries-management": ["jobs.moderate", "buysell.moderate", "research.manage", "leads.manage"],
    "call-center-management": ["call_center.manage"],
    "payments-management": ["payments.view", "payments.manage", "premium.view", "premium.manage"],
    "advertising-management": ["ads.manage", "ads.view"],
    "analytics-management": ["analytics.view", "leads.manage"],
    "media-management": ["media.manage"],
    "radio-management": ["radio.manage"],
    "security-management": ["security.manage"],
  };
  // Section.hidden also tracks the active route, so access must be checked separately.
  const sectionAvailable = (sectionId) => {
    const section = document.getElementById(sectionId);
    if (!section?.classList.contains("dashboard-section")) return false;
    if (sectionAccess[sectionId] && !can(...sectionAccess[sectionId])) return false;
    if (sectionId === "call-center-management") return isSuperAdmin() && can("call_center.manage");
    if (sectionId === "news-categories-management") return isSuperAdmin();
    return true;
  };
  const setHidden = (selector, hidden) => {
    const element = typeof selector === "string" ? $(selector) : selector;
    if (element) element.hidden = hidden;
  };

  // Hides sections and controls the signed-in user cannot use. This is a convenience only;
  // every endpoint still enforces its own permission on the server.
  function applyPermissions() {
    Object.entries(sectionAccess).forEach(([sectionId, keys]) => {
      const allowed = sectionAvailable(sectionId);
      setHidden(`#${sectionId}`, !allowed);
      document.querySelectorAll(`.side-link[data-admin-page="${sectionId}"]`).forEach((link) => { link.hidden = !allowed; });
    });
    const canUseCallCenter = sectionAvailable("call-center-management");
    setHidden("#call-center-management", !canUseCallCenter);
    document.querySelectorAll('.side-link[data-admin-page="call-center-management"]').forEach((link) => { link.hidden = !canUseCallCenter; });
    const canManageNewsCategories = sectionAvailable("news-categories-management");
    setHidden("#news-categories-management", !canManageNewsCategories);
    setHidden("#news-categories-nav", !canManageNewsCategories);
    setHidden("#new-directory-button", !isSuperAdmin() || !can("directory.moderate"));
    setHidden("#new-job-button", !isSuperAdmin() || !can("jobs.moderate"));
    setHidden("#new-marketplace-button", !isSuperAdmin() || !can("buysell.moderate"));
    // AI News Desk: sources need sources.manage; drafts need news.edit or sources.manage.
    const manageSources = can("sources.manage");
    const editDrafts = can("news.edit", "sources.manage");
    setHidden("#ai-collect-now", !manageSources);
    setHidden("#new-news-source", !manageSources);
    setHidden("#ai-sources-block", !manageSources);
    setHidden("#new-ai-draft", !editDrafts);
    ["#ai-ingest-save", "#ai-ingest-reanalyze", "#ai-ingest-reject"].forEach((selector) => setHidden(selector, !editDrafts));
    setHidden(aiIngestForm.querySelector('button[type="submit"]'), !editDrafts);
    setHidden("#ai-ingest-approve", !can("news.review"));
    // Roles & Permissions: the "Your account" password panel is for everyone; the rest needs users.manage.
    setHidden("#superadmin-credentials", false);
    setHidden("#roles-admin-tools", !can("users.manage"));
    // Payments & Premium.
    setHidden("#payments-block", !can("payments.view"));
    setHidden("#new-payment-button", !can("payments.manage"));
    setHidden("#premium-block", !can("premium.view"));
    setHidden("#new-subscription-button", !can("premium.manage"));
    setHidden("#premium-wallet-qr-panel", !isSuperAdmin());
    // Advertising: ads.view is read-only.
    setHidden("#new-ad-button", !can("ads.manage"));
    // Analytics summary needs analytics.view; visitor profiles need leads.manage.
    const viewAnalytics = can("analytics.view");
    setHidden("#analytics-summary-block", !viewAnalytics);
    setHidden("#analytics-days", !viewAnalytics);
    setHidden("#download-report", !viewAnalytics);
    setHidden("#visitor-profiles-block", !can("leads.manage"));
    // Enquiry types follow the submission permissions.
    $("#enquiry-type-filter").querySelectorAll("option[value]").forEach((option) => {
      if (!option.value) return;
      option.hidden = !enquiryTypeAllowed(option.value);
      option.disabled = option.hidden;
    });
  }

  function showAdmin(user, permissions = null) {
    currentUser = user;
    currentPermissions = permissions;
    authScreen.hidden = true;
    adminApp.hidden = false;
    $("#user-name").textContent = user.fullName || user.email || "Staff";
    $("#user-role").textContent = (user.roles || []).join(", ") || "Staff account";
    // /auth/change-password is self-service for every signed-in staff user (it re-checks the current password).
    $("#superadmin-identity").textContent = user.fullName
      ? `${user.fullName}${user.email ? ` · ${user.email}` : ""}`
      : user.email || "Staff account";
    applyPermissions();
    const activeSection = activateAdminSection(getAdminPageFromUrl());
    setAdminPageUrl(activeSection, true);
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showNotice(loginMessage, "लगइन हुँदैछ…");
    const formData = new FormData(loginForm);
    await runBusy(loginForm, async () => {
      try {
        const identifier = String(formData.get("email") || "").trim();
        const session = await apiRequest("/auth/login", {
          method: "POST",
          body: JSON.stringify({
            ...(identifier.includes("@") ? { email: identifier } : { phone: identifier }),
            password: formData.get("password"),
          }),
        }, false);
        if (session.user?.accountType !== "staff") {
          // Drop the refresh cookie the server just issued for the non-staff account.
          await fetch(`${apiBase}/auth/logout`, { method: "POST", credentials: "include" }).catch(() => {});
          throw new Error("Admin dashboard staff account का लागि मात्र उपलब्ध छ।");
        }
        accessToken = session.accessToken;
        loginForm.reset();
        showNotice(loginMessage, "");
        // /auth/me carries the permission list; if it fails, continue with the login payload.
        const identity = readIdentity(await apiRequest("/auth/me").catch(() => session));
        showAdmin(identity.user?.id ? identity.user : session.user, identity.permissions);
        await initializeDashboard();
      } catch (error) {
        const offline = error instanceof TypeError;
        showNotice(loginMessage, offline
          ? `सर्भरसँग जडान हुन सकेन (${apiBase})। Backend चलिरहेको छ कि जाँच्नुहोस्।`
          : readableError(error));
      }
    });
  });

  passwordResetRequestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $("#password-reset-request-message");
    showNotice(message, "Sending reset instructions…");
    const formData = new FormData(passwordResetRequestForm);
    await runBusy(passwordResetRequestForm, async () => {
      try {
        const response = await apiRequest("/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: formData.get("email") }),
        }, false);
        showNotice(message, response.message, true);
      } catch (error) {
        showNotice(message, readableError(error, "Password recovery is temporarily unavailable."));
      }
    });
  });

  passwordResetForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $("#password-reset-message");
    const formData = new FormData(passwordResetForm);
    if (!passwordResetToken) {
      showNotice(message, "This password reset link is invalid or expired.");
      return;
    }
    if (formData.get("newPassword") !== formData.get("confirmNewPassword")) {
      showNotice(message, "The new passwords do not match.");
      return;
    }
    showNotice(message, "Resetting password…");
    await runBusy(passwordResetForm, async () => {
      try {
        const response = await apiRequest("/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token: passwordResetToken,
            newPassword: formData.get("newPassword"),
          }),
        }, false);
        passwordResetForm.reset();
        history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
        showLogin(response.message);
      } catch (error) {
        showNotice(message, readableError(error, "This password reset link is invalid or expired."));
      }
    });
  });

  document.querySelectorAll("[data-password-toggle]").forEach((toggle) => {
    const input = $(toggle.dataset.passwordToggle);
    if (!input) return;
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.textContent = show ? "लुकाउनुहोस्" : "देखाउनुहोस्";
      toggle.setAttribute("aria-pressed", String(show));
      toggle.setAttribute("aria-label", show ? "पासवर्ड लुकाउनुहोस्" : "पासवर्ड देखाउनुहोस्");
      input.focus();
    });
  });

  // Page load: the access token is never stored, so always try the refresh cookie first.
  async function openExistingSession() {
    let identity;
    loginForm.setAttribute("aria-busy", "true");
    try {
      if (!await refreshAccessToken()) {
        clearSession();
        showLogin();
        return;
      }
      identity = readIdentity(await apiRequest("/auth/me", {}, false));
      if (identity.user?.accountType !== "staff") throw new Error("Staff access required");
    } catch (error) {
      clearSession();
      showLogin(isNetworkError(error) ? networkErrorMessage : "");
      return;
    } finally {
      loginForm.removeAttribute("aria-busy");
    }
    showAdmin(identity.user, identity.permissions);
    await initializeDashboard();
  }

  $("#logout-button").addEventListener("click", (event) => runBusy(event.currentTarget, async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" }, false);
    } catch (error) {
      console.warn("Server logout could not be completed.", error);
    }
    endSession("तपाईं logout हुनुभयो।");
  }));

  // Permission needed for each overview count, so restricted staff skip calls that would only 403.
  const countPermissions = {
    "/users": ["users.manage"],
    "/content/directory": ["directory.moderate"],
    "/content/jobs": ["jobs.moderate"],
    "/content/marketplace": ["buysell.moderate"],
    "/content/news": ["news.edit"],
    "/ads": ["ads.manage", "ads.view"],
    "/premium": ["premium.view"],
    "/payments": ["payments.view"],
  };
  async function fetchCount(path) {
    const base = path.split("?")[0];
    const submissionType = base.startsWith("/submissions/") ? base.slice("/submissions/".length) : "";
    const required = submissionType ? [enquiryTypePermission[submissionType]] : countPermissions[base];
    if (required && !can(...required)) throw new Error("Permission not granted");
    const response = await apiRequest(path);
    return response.pagination.total;
  }

  const metricDefinitions = [
    { id: "users", label: "Total Accounts", icon: "users", path: "/users?limit=1", note: "Users, businesses and admins" },
    { id: "businesses", label: "Businesses", icon: "building", path: "/content/directory?limit=1", note: "Business directory listings" },
    { id: "jobs", label: "Jobs / Vacancies", icon: "briefcase", path: "/content/jobs?limit=1", note: "Vacancy records" },
    { id: "applications", label: "Job Applications", icon: "mail", path: "/submissions/job_application?limit=1", note: "CV सहित रोजगारी आवेदन" },
    { id: "listings", label: "Buy & Sell Listings", icon: "exchange", path: "/content/marketplace?limit=1", note: "Marketplace listings" },
    { id: "requests", label: "Buy Requests / Enquiries", icon: "message", path: "/submissions/buy_request?limit=1", note: "किनबेचका किनुको अनुरोध" },
    { id: "enquiries", label: "Leads & Enquiries", icon: "mail", note: "सबै आवेदन र अनुरोध" },
    { id: "news", label: "Content", icon: "newspaper", path: "/content/news?limit=1", note: "News articles" },
    { id: "ads", label: "Advertisements", icon: "megaphone", note: "Ad campaigns" },
    { id: "premium", label: "Premium Listings", icon: "star", note: "Premium subscriptions" },
    { id: "payments", label: "Payments", icon: "card", note: "Payment transactions" },
    { id: "pending", label: "Pending Approvals", icon: "clock", pending: true, note: "तपाईंको अनुमति भएका modules" },
    { id: "reports", label: "Reports / Complaints", icon: "flag", note: "Reports module उपलब्ध छैन।" },
    { id: "traffic", label: "Website Visitors", icon: "chart", note: "Last 30 days" },
  ];

  const metricTargets = {
    users: "#users-management",
    businesses: "#directory-management",
    jobs: "#jobs-management",
    applications: "#enquiries-management",
    listings: "#marketplace-management",
    requests: "#enquiries-management",
    enquiries: "#enquiries-management",
    news: "#news-management",
    pending: "#news-management",
    ads: "#advertising-management",
    premium: "#payments-management",
    payments: "#payments-management",
    traffic: "#overview",
  };

  function renderMetricCards(values) {
    const grid = $("#metric-grid");
    grid.replaceChildren();
    metricDefinitions.forEach((metric) => {
      const card = document.createElement("article");
      const value = values[metric.id];
      card.className = `metric-card${metric.id === "pending" ? " pending" : ""}${value === undefined ? " unavailable" : ""}`;
      // Don't link to a section the user cannot open.
      const target = metricTargets[metric.id] && !$(metricTargets[metric.id])?.hidden ? metricTargets[metric.id] : "";
      const wrapper = target ? document.createElement("a") : document.createElement("div");
      if (target) wrapper.href = target;
      const top = document.createElement("div");
      top.className = "metric-top";
      const label = document.createElement("span");
      label.className = "metric-label";
      label.textContent = metric.label;
      const icon = document.createElement("span");
      icon.className = "metric-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = iconMarkup(metric.icon);
      top.append(label, icon);
      const number = document.createElement("strong");
      number.className = "metric-value";
      number.textContent = value === undefined ? "—" : value.toLocaleString();
      if (value === undefined) number.setAttribute("aria-label", "उपलब्ध छैन");
      const note = document.createElement("small");
      note.className = "metric-note";
      note.textContent = metric.note;
      wrapper.append(top, number, note);
      card.append(wrapper);
      grid.append(card);
    });
  }

  async function loadOverview() {
    const values = {};
    const accessiblePendingCounts = [];
    const countPaths = [
      ["users", "/users?limit=1"],
      ["businesses", "/content/directory?limit=1"],
      ["jobs", "/content/jobs?limit=1"],
      ["listings", "/content/marketplace?limit=1"],
      ["news", "/content/news?limit=1"],
      ["ads", "/ads?limit=1"],
      ["premium", "/premium?limit=1"],
      ["payments", "/payments?limit=1"],
    ];
    const pendingPaths = [
      "/content/directory?status=pending&limit=1",
      "/content/jobs?status=pending&limit=1",
      "/content/marketplace?status=pending&limit=1",
      "/content/news?status=pending&limit=1",
      "/ads?status=pending&limit=1",
    ];
    // All count groups are independent, so fetch them in parallel.
    const [requests, enquiryCounts, analyticsCount, pendingResults] = await Promise.all([
      Promise.allSettled(countPaths.map(([, path]) => fetchCount(path))),
      Promise.allSettled([
        fetchCount("/submissions/contact?limit=1"),
        fetchCount("/submissions/research?limit=1"),
        fetchCount("/submissions/business_enquiry?limit=1"),
        fetchCount("/submissions/job_application?limit=1"),
        fetchCount("/submissions/buy_request?limit=1"),
      ]),
      Promise.allSettled([can("analytics.view") ? apiRequest("/analytics/summary?days=30") : Promise.reject(new Error("Permission not granted"))]),
      Promise.allSettled(pendingPaths.map(fetchCount)),
    ]);
    requests.forEach((result, index) => {
      if (result.status === "fulfilled") values[countPaths[index][0]] = result.value;
    });
    const visibleEnquiryCounts = enquiryCounts.filter((result) => result.status === "fulfilled");
    if (visibleEnquiryCounts.length) {
      values.enquiries = visibleEnquiryCounts.reduce((sum, result) => sum + result.value, 0);
    }
    if (enquiryCounts[3].status === "fulfilled") values.applications = enquiryCounts[3].value;
    if (enquiryCounts[4].status === "fulfilled") values.requests = enquiryCounts[4].value;
    if (analyticsCount[0].status === "fulfilled") {
      values.traffic = Number(analyticsCount[0].value.metrics.visitors);
    }
    pendingResults.forEach((result) => {
      if (result.status === "fulfilled") accessiblePendingCounts.push(result.value);
    });
    if (accessiblePendingCounts.length) {
      values.pending = accessiblePendingCounts.reduce((sum, count) => sum + count, 0);
    }
    renderMetricCards(values);
  }

  const statusLabels = {
    draft: "Draft",
    pending: "Review",
    published: "Published",
    scheduled: "Scheduled",
    rejected: "Rejected",
    closed: "Closed",
    sold: "Sold",
    in_progress: "In progress",
    completed: "Completed",
    resolved: "Resolved",
    active: "Active",
    inactive: "Inactive",
    expired: "Expired",
    cancelled: "Cancelled",
    failed: "Failed",
    success: "Success",
    payment: "Payment",
    renewal: "Renewal",
    refund: "Refund",
    unreviewed: "AI review बाँकी",
    approved: "AI reviewed",
    needs_revision: "सुधार आवश्यक",
    new: "Analysis बाँकी",
    analyzing: "Analysis चलिरहेको",
    analyzed: "AI draft तयार",
    duplicate: "Duplicate",
    converted: "Converted",
  };

  function makeBadge(status) {
    const badge = document.createElement("span");
    badge.className = `status-badge ${status || ""}`;
    badge.textContent = statusLabels[status] || status || "—";
    return badge;
  }

  const formatAmount = (amount, currency = "NPR") => new Intl.NumberFormat("ne-NP", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
  const formatBytes = (bytes) => {
    const value = Number(bytes || 0);
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
    return `${(value / 1024 ** 3).toFixed(2)} GB`;
  };
  const pad2 = (number) => String(number).padStart(2, "0");
  const isDateOnly = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));
  // Date-only strings ("2026-01-15") are calendar dates, not UTC instants: parse them as local midnight.
  const toDate = (value) => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(isDateOnly(value) ? `${value}T00:00:00` : value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const formatDate = (value) => toDate(value)?.toLocaleDateString() || "—";
  const formatDateTime = (value) => toDate(value)?.toLocaleString() || "—";
  // Value for <input type="date"> in the viewer's local calendar.
  const toDateInputValue = (value) => {
    if (isDateOnly(value)) return String(value);
    const date = toDate(value);
    return date ? `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}` : "";
  };
  const toDateTimeInputValue = (value) => {
    const date = toDate(value);
    return date ? `${toDateInputValue(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}` : "";
  };
  const getFormValue = (form, name) => String(new FormData(form).get(name) || "").trim();

  const paymentsPager = createPager({
    after: tablePanelOf("#payments-table-body"),
    label: "Payment records",
    load: () => loadPayments(),
  });
  async function loadPayments() {
    if (!can("payments.view")) return;
    showNotice($("#payments-message"), "Payment records लोड हुँदैछ…");
    const params = paymentsPager.apply(new URLSearchParams());
    if ($("#payment-status-filter").value) params.set("status", $("#payment-status-filter").value);
    if ($("#payment-type-filter").value) params.set("transaction_type", $("#payment-type-filter").value);
    const { signal } = startLoad("payments");
    try {
      const result = await apiRequest(`/payments?${params}`, { signal });
      if (paymentsPager.update(result.pagination)) return loadPayments();
      paymentItems = result.items;
      renderPayments();
      showNotice($("#payments-message"), countLabel(result, "transaction records"), true);
    } catch (error) {
      if (isAbort(error)) return;
      paymentItems = [];
      renderPayments();
      showNotice($("#payments-message"), `Payment records लोड भएन: ${readableError(error)}`);
    }
  }

  function renderReceipt(payment) {
    const receipt = window.open("", "_blank");
    if (!receipt) {
      showNotice($("#payments-message"), "Receipt खोल्न popup अनुमति दिनुहोस्।");
      return;
    }
    receipt.opener = null;
    const documentRef = receipt.document;
    documentRef.title = `4P receipt ${payment.invoice_number || payment.payment_ref}`;
    const heading = documentRef.createElement("h1");
    heading.textContent = "4P Media & Research Center";
    documentRef.body.append(heading);
    [
      ["Invoice", payment.invoice_number || "Invoice number छैन"],
      ["Payment reference", payment.payment_ref],
      ["Customer", payment.customer_name],
      ["Email", payment.customer_email || "—"],
      ["Purpose", payment.purpose],
      ["Transaction type", statusLabels[payment.transaction_type] || payment.transaction_type],
      ["Amount", formatAmount(payment.amount, payment.currency)],
      ["Gateway", payment.gateway],
      ["Status", statusLabels[payment.status] || payment.status],
      ["Date", formatDate(payment.created_at)],
    ].forEach(([label, value]) => {
      const line = documentRef.createElement("p");
      const strong = documentRef.createElement("strong");
      strong.textContent = `${label}: `;
      line.append(strong, documentRef.createTextNode(String(value || "—")));
      documentRef.body.append(line);
    });
    const printButton = documentRef.createElement("button");
    printButton.textContent = "Print / Save PDF";
    printButton.addEventListener("click", () => receipt.print());
    documentRef.body.append(printButton);
  }

  function renderPayments() {
    const body = $("#payments-table-body");
    body.replaceChildren();
    if (!paymentItems.length) {
      renderEmptyRow(body, "Payment records भेटिएन।", 7);
      return;
    }
    paymentItems.forEach((payment) => {
      const row = document.createElement("tr");
      const ref = document.createElement("div");
      const paymentRefLabel = document.createElement("strong");
      paymentRefLabel.className = "article-title";
      paymentRefLabel.textContent = payment.payment_ref;
      const invoice = document.createElement("small");
      invoice.className = "article-meta";
      invoice.textContent = payment.gateway_reference
        ? `Wallet ref: ${payment.gateway_reference}`
        : payment.invoice_number || "Invoice छैन";
      ref.append(paymentRefLabel, invoice);
      if (payment.notes) {
        const notes = document.createElement("small");
        notes.className = "article-meta";
        notes.textContent = payment.notes;
        ref.append(notes);
      }
      addCell(row, ref);
      addCell(row, `${payment.customer_name}${payment.customer_email ? ` · ${payment.customer_email}` : ""}`);
      addCell(row, payment.directory_listing_id
        ? `Premium directory${payment.directory_business_name ? ` · ${payment.directory_business_name}` : ""}`
        : payment.purpose);
      addCell(row, Number(payment.amount) > 0
        ? formatAmount(payment.amount, payment.currency)
        : payment.directory_listing_id ? "कार्यालयले शुल्क तोक्न बाँकी" : formatAmount(payment.amount, payment.currency));
      const gatewayLabels = { esewa_wallet: "eSewa Wallet", khalti_wallet: "Khalti Wallet" };
      addCell(row, `${gatewayLabels[payment.gateway] || payment.gateway} · ${statusLabels[payment.transaction_type] || payment.transaction_type}`);
      addCell(row, makeBadge(payment.status));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      const receiptButton = actionButton("Receipt", "print-receipt", payment.id);
      actions.append(receiptButton);
      const manage = can("payments.manage");
      if (manage && payment.status === "pending" && ["esewa", "khalti"].includes(payment.gateway)) {
        actions.append(actionButton("Checkout", "start-checkout", payment.id));
      }
      if (manage && payment.status === "success" && payment.transaction_type !== "refund") {
        actions.append(actionButton("Refund", "record-refund", payment.id, "delete"));
      }
      if (manage && (payment.status === "pending" || payment.status === "failed")) {
        const statusSelect = document.createElement("select");
        statusSelect.className = "status-select";
        statusSelect.dataset.paymentId = payment.id;
        statusSelect.setAttribute("aria-label", `${payment.payment_ref} payment status`);
        ["pending", "success", "failed"].forEach((status) => {
          const option = document.createElement("option");
          option.value = status;
          option.textContent = statusLabels[status];
          option.selected = status === payment.status;
          statusSelect.append(option);
        });
        actions.append(statusSelect);
      }
      addCell(row, actions);
      body.append(row);
    });
  }

  async function loadGatewaySettings() {
    if (!can("payments.view")) return;
    const container = $("#gateway-settings");
    try {
      const result = await apiRequest("/gateways");
      // Clear only after the response arrives so overlapping refreshes cannot render duplicate cards.
      container.replaceChildren();
      result.items.forEach((setting) => {
        const card = document.createElement("form");
        card.className = "gateway-card";
        card.dataset.provider = setting.provider;
        const heading = document.createElement("strong");
        heading.textContent = setting.provider.toUpperCase();
        const state = document.createElement("span");
        state.className = `pill ${setting.is_enabled && setting.configured ? "approved" : "unavailable"}`;
        state.textContent = setting.is_enabled && setting.configured ? "Enabled" : setting.configured ? "Ready to enable" : "Credentials missing";
        const environment = document.createElement("select");
        environment.name = "environment";
        environment.setAttribute("aria-label", `${setting.provider} environment`);
        ["test", "live"].forEach((name) => {
          const option = document.createElement("option");
          option.value = name;
          option.textContent = name === "test" ? "Test" : "Live";
          option.selected = name === setting.environment;
          environment.append(option);
        });
        const enabled = document.createElement("label");
        enabled.className = "checkbox-label";
        const checkbox = document.createElement("input");
        checkbox.name = "is_enabled";
        checkbox.type = "checkbox";
        checkbox.checked = setting.is_enabled;
        checkbox.disabled = !setting.configured || !setting.collection_supported;
        enabled.append(checkbox, document.createTextNode(" Enable"));
        const save = document.createElement("button");
        save.className = "button secondary";
        save.type = "submit";
        save.textContent = "Save";
        card.append(heading, state, environment, enabled, save);
        // Gateway changes need payments.manage; viewers see the settings read-only.
        if (!can("payments.manage")) {
          environment.disabled = true;
          checkbox.disabled = true;
          save.hidden = true;
        }
        card.addEventListener("submit", async (event) => {
          event.preventDefault();
          if (environment.value === "live" && checkbox.checked && setting.environment !== "live"
            && !await confirmAction({
              title: "LIVE payment mode",
              message: `${setting.provider} लाई LIVE mode मा enable गर्ने? वास्तविक भुक्तानी लिइनेछ।`,
              confirmLabel: "LIVE enable गर्नुहोस्",
              tone: "danger",
            })) return;
          return runBusy(card, async () => {
            showNotice($("#payments-message"), `${setting.provider} settings सेभ हुँदैछ…`);
            try {
              await apiRequest(`/gateways/${encodeURIComponent(setting.provider)}`, {
                method: "PUT",
                body: JSON.stringify({
                  environment: environment.value,
                  public_key: setting.public_key || null,
                  is_enabled: checkbox.checked,
                }),
              });
              await loadGatewaySettings();
              showNotice($("#payments-message"), `${setting.provider} settings सेभ भयो।`, true);
            } catch (error) {
              showNotice($("#payments-message"), readableError(error));
            }
          });
        });
        container.append(card);
      });
    } catch (error) {
      showNotice($("#payments-message"), `Gateway settings लोड भएन: ${readableError(error)}`);
    }
  }

  const premiumWalletQrMethods = [
    { key: "esewa_wallet", label: "eSewa Wallet" },
    { key: "khalti_wallet", label: "Khalti Wallet" },
  ];

  async function loadPremiumWalletQrSettings() {
    const panel = $("#premium-wallet-qr-panel");
    const container = $("#premium-wallet-qr-settings");
    if (!isSuperAdmin()) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    try {
      const result = await apiRequest("/directory/premium/payment-qr");
      container.replaceChildren();
      const qrByMethod = new Map(result.items.map((item) => [item.payment_method, item]));
      premiumWalletQrMethods.forEach((method) => {
        const item = qrByMethod.get(method.key);
        const card = document.createElement("form");
        card.className = "premium-wallet-qr-card";
        const heading = document.createElement("strong");
        heading.textContent = method.label;
        card.append(heading);
        if (safeUrl(item?.url)) {
          const image = document.createElement("img");
          image.className = "premium-wallet-qr-preview";
          image.src = safeUrl(item.url);
          image.alt = `${method.label} QR code`;
          image.loading = "lazy";
          card.append(image);
        } else {
          const empty = document.createElement("p");
          empty.className = "muted";
          empty.textContent = "No QR image uploaded yet.";
          card.append(empty);
        }
        const label = document.createElement("label");
        label.textContent = "QR image (JPG, PNG or WebP; maximum 5 MB)";
        const fileInput = document.createElement("input");
        fileInput.type = "file";
        fileInput.name = "file";
        fileInput.accept = "image/jpeg,image/png,image/webp";
        label.append(fileInput);
        const actions = document.createElement("div");
        actions.className = "premium-wallet-qr-actions";
        const save = document.createElement("button");
        save.className = "button primary";
        save.type = "submit";
        save.textContent = item?.url ? "Replace QR" : "Upload QR";
        actions.append(save);
        if (item?.url) {
          const remove = document.createElement("button");
          remove.className = "button secondary";
          remove.type = "button";
          remove.textContent = "Remove QR";
          remove.addEventListener("click", async () => {
            if (!await confirmAction({
              title: "Remove QR code",
              message: `Remove the ${method.label} QR code? Customers will no longer see it for this wallet.`,
              confirmLabel: "Remove QR",
              tone: "danger",
            })) return;
            remove.disabled = true;
            try {
              await apiRequest(`/directory/premium/payment-qr/${method.key}`, { method: "DELETE" });
              await loadPremiumWalletQrSettings();
              showNotice($("#premium-wallet-qr-message"), `${method.label} QR code removed.`, true);
            } catch (error) {
              showNotice($("#premium-wallet-qr-message"), readableError(error));
              remove.disabled = false;
            }
          });
          actions.append(remove);
        }
        card.append(label, actions);
        card.addEventListener("submit", async (event) => {
          event.preventDefault();
          const file = fileInput.files[0];
          if (!file) {
            showNotice($("#premium-wallet-qr-message"), `Choose an image for ${method.label}.`);
            return;
          }
          if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
            showNotice($("#premium-wallet-qr-message"), "Choose a JPG, PNG or WebP image up to 5 MB.");
            return;
          }
          save.disabled = true;
          showNotice($("#premium-wallet-qr-message"), `${method.label} QR image uploading…`);
          try {
            const form = new FormData();
            form.append("file", file);
            await apiRequest(`/directory/premium/payment-qr/${method.key}`, { method: "PUT", body: form });
            await loadPremiumWalletQrSettings();
            showNotice($("#premium-wallet-qr-message"), `${method.label} QR code saved.`, true);
          } catch (error) {
            showNotice($("#premium-wallet-qr-message"), readableError(error));
            save.disabled = false;
          }
        });
        container.append(card);
      });
    } catch (error) {
      showNotice($("#premium-wallet-qr-message"), `QR settings could not be loaded: ${readableError(error)}`);
    }
  }

  const subscriptionsPager = createPager({
    after: tablePanelOf("#premium-table-body"),
    label: "Premium subscriptions",
    load: () => loadSubscriptions(),
  });
  async function loadSubscriptions() {
    if (!can("premium.view")) return;
    try {
      const params = subscriptionsPager.apply(new URLSearchParams());
      if ($("#premium-status-filter").value) params.set("status", $("#premium-status-filter").value);
      const [result, notificationResult] = await Promise.allSettled([
        apiRequest(`/premium?${params}`),
        apiRequest("/premium/notifications"),
      ]);
      if (result.status === "rejected") throw result.reason;
      if (subscriptionsPager.update(result.value.pagination)) return loadSubscriptions();
      subscriptionItems = result.value.items;
      renderSubscriptions();
      if (notificationResult.status === "fulfilled") {
        premiumExpiryNotificationItems = notificationResult.value.items;
        premiumEmailDeliveryConfigured = notificationResult.value.emailDeliveryConfigured;
        renderPremiumExpiryNotifications();
        showNotice(
          $("#premium-notification-message"),
          premiumEmailDeliveryConfigured
            ? `${premiumExpiryNotificationItems.length} expiry notifications · Email delivery configured`
            : `${premiumExpiryNotificationItems.length} expiry notifications · SMTP configure नभएकाले email पठाउन backend .env मा EMAIL_SMTP_* र EMAIL_FROM सेट गर्नुहोस्।`,
          premiumEmailDeliveryConfigured,
        );
      } else {
        premiumExpiryNotificationItems = [];
        renderPremiumExpiryNotifications();
        showNotice($("#premium-notification-message"), `Expiry notifications लोड भएन: ${readableError(notificationResult.reason)}`);
      }
    } catch (error) {
      subscriptionItems = [];
      premiumExpiryNotificationItems = [];
      renderSubscriptions();
      renderPremiumExpiryNotifications();
      showNotice($("#payments-message"), `Premium records लोड भएन: ${readableError(error)}`);
    }
  }

  function renderPremiumExpiryNotifications() {
    const body = $("#premium-notifications-body");
    body.replaceChildren();
    if (!premiumExpiryNotificationItems.length) {
      renderEmptyRow(body, "Expiry reminder अहिले छैन।", 5);
      return;
    }
    premiumExpiryNotificationItems.forEach((notification) => {
      const row = document.createElement("tr");
      addCell(row, `${notification.business_name} · ${notification.recipient_email || "इमेल उपलब्ध छैन"}`);
      addCell(row, ({
        "30_day": "३० दिनअघि",
        "7_day": "७ दिनअघि",
        "1_day": "१ दिनअघि",
        expired: "Expiry / Free मा downgrade",
      })[notification.notification_type] || notification.notification_type);
      addCell(row, formatDate(notification.expires_at));
      const status = makeBadge(notification.email_status);
      status.textContent = ({
        pending: "Email पठाउन बाँकी",
        sending: "Email पठाउँदै",
        sent: "Email पठाइयो",
        failed: `Email असफल (${notification.email_attempts}/5 प्रयास)`,
        unavailable: "इमेल ठेगाना छैन",
        cancelled: "Renewal पछि रद्द",
      })[notification.email_status] || notification.email_status;
      if (notification.email_error) status.title = notification.email_error;
      addCell(row, status);
      addCell(row, formatDate(notification.email_sent_at));
      body.append(row);
    });
  }

  function renderSubscriptions() {
    const body = $("#premium-table-body");
    body.replaceChildren();
    if (!subscriptionItems.length) {
      renderEmptyRow(body, "Premium subscription भेटिएन।", 6);
      return;
    }
    subscriptionItems.forEach((subscription) => {
      const row = document.createElement("tr");
      addCell(row, `${subscription.customer_name} · ${subscription.plan_name}`);
      addCell(row, makeBadge(subscription.status));
      addCell(row, formatDate(subscription.starts_at));
      addCell(row, formatDate(subscription.expires_at));
      addCell(row, subscription.auto_renew ? "Yes" : "No");
      const actions = document.createElement("div");
      actions.className = "row-actions";
      const managePremium = can("premium.manage");
      if (managePremium && subscription.status !== "cancelled") {
        actions.append(actionButton("Renew", "renew-subscription", subscription.id));
        if (can("payments.manage")) actions.append(actionButton("Payment", "create-subscription-payment", subscription.id));
      }
      if (managePremium && subscription.status === "pending") actions.append(actionButton("Activate", "activate-subscription", subscription.id));
      if (managePremium && subscription.status === "active") actions.append(actionButton("Expire", "expire-subscription", subscription.id));
      addCell(row, actions.childElementCount ? actions : "—");
      body.append(row);
    });
  }

  $("#new-payment-button").addEventListener("click", () => {
    $("#payment-form").reset();
    showNotice($("#payment-form-message"), "");
    $("#payment-dialog").showModal();
  });
  $("#payment-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const amount = Number(getFormValue(form, "amount"));
    const subscription = getFormValue(form, "subscription_id");
    const payload = {
      customer_name: getFormValue(form, "customer_name"),
      customer_email: getFormValue(form, "customer_email") || null,
      amount,
      transaction_type: getFormValue(form, "transaction_type"),
      purpose: getFormValue(form, "purpose"),
      gateway: getFormValue(form, "gateway"),
      subscription_id: subscription || null,
      invoice_number: getFormValue(form, "invoice_number") || null,
      notes: getFormValue(form, "notes") || null,
      currency: "NPR",
      status: "pending",
    };
    showNotice($("#payment-form-message"), "Payment record बनाउँदै…");
    await runBusy(form, async () => {
      try {
        await apiRequest("/payments", { method: "POST", body: JSON.stringify(payload) });
        $("#payment-dialog").close();
        notify("Payment record बनाइयो।");
        await Promise.all([loadPayments(), loadOverview()]);
      } catch (error) {
        showNotice($("#payment-form-message"), readableError(error));
      }
    });
  });

  $("#payments-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const payment = paymentItems.find((item) => item.id === button.dataset.id);
    if (!payment) return;
    if (button.dataset.action === "print-receipt") {
      renderReceipt(payment);
      return;
    }
    if (button.dataset.action === "record-refund") {
      refundPaymentId = payment.id;
      $("#refund-form").reset();
      $("#refund-payment-summary").textContent = `${payment.payment_ref} · ${payment.customer_name} · ${formatAmount(payment.amount, payment.currency)}`;
      $("#refund-form").elements.amount.max = payment.amount;
      showNotice($("#refund-form-message"), "");
      $("#refund-dialog").showModal();
      return;
    }
    if (button.dataset.action === "start-checkout") {
      button.disabled = true;
      try {
        const checkout = await apiRequest(`/payments/${payment.id}/checkout`, { method: "POST" });
        if (checkout.provider === "khalti") {
          const paymentUrl = safeUrl(checkout.payment_url);
          if (!paymentUrl) throw new Error("Gateway checkout URL मान्य छैन।");
          window.location.assign(paymentUrl);
          return;
        }
        const form = document.createElement("form");
        form.method = checkout.method;
        form.action = checkout.action;
        Object.entries(checkout.fields).forEach(([name, value]) => {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = name;
          input.value = value;
          form.append(input);
        });
        document.body.append(form);
        form.submit();
      } catch (error) {
        button.disabled = false;
        showNotice($("#payments-message"), readableError(error));
      }
    }
  });

  $("#payments-table-body").addEventListener("change", async (event) => {
    const select = event.target.closest("select[data-payment-id]");
    if (!select) return;
    const payment = paymentItems.find((item) => item.id === select.dataset.paymentId);
    if (!payment) {
      await loadPayments();
      return;
    }
    const patch = { status: select.value };
    if (select.value === "success" && payment.directory_listing_id) {
      // The amount dialog doubles as the confirmation for wallet verification.
      const trimmedAmount = await askDialog({
        title: `Payment ${payment.payment_ref} verify`,
        message: `${payment.customer_name} को wallet transaction verify गरेर status ${statusLabels.success} बनाउनुहोस्।`,
        confirmLabel: "Verify गरेर Success बनाउनुहोस्",
        input: {
          label: "प्राप्त भएको रकम (NPR)",
          value: Number(payment.amount) > 0 ? String(payment.amount) : "",
          inputMode: "decimal",
          hint: "जस्तै 1500 वा 1500.50 — बढीमा २ दशमलव अंक।",
          // Validate the typed text (not the float) so "0.29" passes and "1.005" or "1e3" don't.
          validate: (value) => (/^\d+(\.\d{1,2})?$/.test(value) && Number(value) > 0
            ? ""
            : "भुक्तानी सफल confirm गर्न सही NPR रकम लेख्नुहोस् (० भन्दा बढी, बढीमा २ दशमलव अंक)।"),
        },
      });
      if (trimmedAmount === null) {
        select.value = payment.status;
        return;
      }
      patch.amount = Number(trimmedAmount);
    } else if (!await confirmAction({
      title: "Payment status",
      message: `Payment ${payment.payment_ref} verify गरेर status ${statusLabels[select.value]} बनाउने?`,
      confirmLabel: `${statusLabels[select.value]} बनाउनुहोस्`,
      tone: select.value === "failed" ? "danger" : "default",
    })) {
      select.value = payment.status;
      return;
    }
    await runBusy(select, async () => {
      try {
        await apiRequest(`/payments/${payment.id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        notify(`Payment ${payment.payment_ref} अद्यावधिक भयो।`);
        await Promise.all([loadPayments(), loadOverview(), loadDirectoryListings()]);
      } catch (error) {
        showNotice($("#payments-message"), readableError(error));
        await loadPayments();
      }
    });
  });

  $("#refund-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!refundPaymentId) return;
    const form = event.currentTarget;
    if (!await confirmAction({
      title: "Refund record",
      message: "यो refund record सेभ गर्ने? यो accounting entry पछि हटाउन सकिँदैन।",
      confirmLabel: "Refund सेभ गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(form, async () => {
      try {
        await apiRequest(`/payments/${refundPaymentId}/refunds`, {
          method: "POST",
          body: JSON.stringify({
            amount: Number(getFormValue(form, "amount")),
            payment_ref: getFormValue(form, "payment_ref") || undefined,
            notes: getFormValue(form, "notes") || null,
          }),
        });
        $("#refund-dialog").close();
        notify("Refund record सेभ भयो।");
        await Promise.all([loadPayments(), loadOverview()]);
      } catch (error) {
        showNotice($("#refund-form-message"), readableError(error));
      }
    });
  });

  $("#new-subscription-button").addEventListener("click", () => {
    $("#subscription-form").reset();
    showNotice($("#subscription-form-message"), "");
    $("#subscription-dialog").showModal();
  });
  $("#subscription-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const expiry = getFormValue(form, "expires_at");
    const period = getFormValue(form, "renewal_period");
    let initialExpiry = expiry ? new Date(expiry) : null;
    if (getFormValue(form, "status") === "active" && !initialExpiry && period !== "custom") {
      initialExpiry = new Date();
      if (period === "monthly") initialExpiry.setMonth(initialExpiry.getMonth() + 1);
      else if (period === "quarterly") initialExpiry.setMonth(initialExpiry.getMonth() + 3);
      else if (period === "yearly") initialExpiry.setFullYear(initialExpiry.getFullYear() + 1);
    }
    const payload = {
      customer_type: getFormValue(form, "customer_type"),
      customer_name: getFormValue(form, "customer_name"),
      customer_email: getFormValue(form, "customer_email") || null,
      plan_name: getFormValue(form, "plan_name"),
      status: getFormValue(form, "status"),
      starts_at: getFormValue(form, "status") === "active" ? new Date().toISOString() : null,
      expires_at: initialExpiry ? initialExpiry.toISOString() : null,
      renewal_period: period,
      auto_renew: form.elements.auto_renew.checked,
    };
    await runBusy(form, async () => {
      try {
        await apiRequest("/premium", { method: "POST", body: JSON.stringify(payload) });
        $("#subscription-dialog").close();
        notify("Premium subscription सेभ भयो।");
        await Promise.all([loadSubscriptions(), loadOverview()]);
      } catch (error) {
        showNotice($("#subscription-form-message"), readableError(error));
      }
    });
  });
  $("#premium-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const subscription = subscriptionItems.find((item) => item.id === button.dataset.id);
    if (!subscription) return;
    if (button.dataset.action === "renew-subscription") {
      renewalSubscriptionId = subscription.id;
      $("#renewal-form").reset();
      $("#renewal-summary").textContent = `${subscription.customer_name} · ${subscription.plan_name} · ${subscription.renewal_period}`;
      showNotice($("#renewal-form-message"), "");
      $("#renewal-dialog").showModal();
      return;
    }
    if (button.dataset.action === "create-subscription-payment") {
      const form = $("#payment-form");
      form.reset();
      form.elements.customer_name.value = subscription.customer_name;
      form.elements.customer_email.value = subscription.customer_email || "";
      form.elements.purpose.value = "premium";
      form.elements.subscription_id.value = subscription.id;
      form.elements.transaction_type.value = subscription.status === "active" || subscription.status === "expired"
        ? "renewal"
        : "payment";
      showNotice($("#payment-form-message"), "");
      $("#payment-dialog").showModal();
      return;
    }
    const now = new Date();
    const expiry = new Date(now);
    if (subscription.renewal_period === "monthly") expiry.setMonth(expiry.getMonth() + 1);
    else if (subscription.renewal_period === "quarterly") expiry.setMonth(expiry.getMonth() + 3);
    else if (subscription.renewal_period === "yearly") expiry.setFullYear(expiry.getFullYear() + 1);
    const existingExpiry = toDate(subscription.expires_at);
    // Reuse the stored expiry only when it is still in the future; otherwise the API rejects expires_at <= starts_at.
    const patch = button.dataset.action === "activate-subscription"
      ? { status: "active", starts_at: now.toISOString(), expires_at: existingExpiry && existingExpiry > now ? existingExpiry.toISOString() : expiry.toISOString() }
      : { status: "expired" };
    if (patch.status === "expired" && !await confirmAction({
      title: "Subscription expire",
      message: `${subscription.customer_name} को premium subscription expire गर्ने?`,
      confirmLabel: "Expire गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/premium/${subscription.id}`, { method: "PATCH", body: JSON.stringify(patch) });
        notify(patch.status === "active" ? "Subscription सक्रिय गरियो।" : "Subscription expire गरियो।");
        await Promise.all([loadSubscriptions(), loadOverview()]);
      } catch (error) {
        showNotice($("#payments-message"), readableError(error));
      }
    });
  });
  $("#renewal-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!renewalSubscriptionId) return;
    const form = event.currentTarget;
    await runBusy(form, async () => {
      try {
        await apiRequest(`/premium/${renewalSubscriptionId}/renewals`, {
          method: "POST",
          body: JSON.stringify({
            amount: Number(getFormValue(form, "amount")),
            payment_ref: getFormValue(form, "payment_ref") || undefined,
            gateway: getFormValue(form, "gateway"),
            invoice_number: getFormValue(form, "invoice_number") || undefined,
            notes: getFormValue(form, "notes") || null,
            currency: "NPR",
          }),
        });
        $("#renewal-dialog").close();
        notify("Subscription renew भयो।");
        await Promise.all([loadSubscriptions(), loadPayments(), loadOverview()]);
      } catch (error) {
        showNotice($("#renewal-form-message"), readableError(error));
      }
    });
  });

  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => {
    document.getElementById(button.dataset.closeDialog).close();
  }));

  ["#payment-status-filter", "#payment-type-filter"].forEach((selector) => $(selector).addEventListener("change", () => {
    paymentsPager.reset();
    loadPayments();
  }));
  $("#premium-status-filter").addEventListener("change", () => {
    subscriptionsPager.reset();
    loadSubscriptions();
  });

  const adsPager = createPager({
    after: tablePanelOf("#ads-table-body"),
    label: "Ad campaigns",
    load: () => loadAds(),
  });
  async function loadAds() {
    if (!can("ads.manage", "ads.view")) return;
    showNotice($("#ads-message"), "Ad campaigns लोड हुँदैछ…");
    const params = adsPager.apply(new URLSearchParams());
    if ($("#ads-status-filter").value) params.set("status", $("#ads-status-filter").value);
    const { signal } = startLoad("ads");
    try {
      const result = await apiRequest(`/ads?${params}`, { signal });
      if (adsPager.update(result.pagination)) return loadAds();
      adItems = result.items;
      renderAds();
      showNotice($("#ads-message"), countLabel(result, "campaigns"), true);
    } catch (error) {
      if (isAbort(error)) return;
      adItems = [];
      renderAds();
      showNotice($("#ads-message"), `Campaign लोड भएन: ${readableError(error)}`);
    }
  }

  function renderAds() {
    const body = $("#ads-table-body");
    const search = $("#ads-search").value.trim().toLocaleLowerCase();
    const status = $("#ads-status-filter").value;
    const filtered = adItems.filter((ad) =>
      [ad.title, ad.advertiser_name, ad.advertiser_email, ad.advertiser_phone]
        .some((value) => String(value || "").toLocaleLowerCase().includes(search))
      && (!status || ad.status === status));
    body.replaceChildren();
    if (!filtered.length) {
      renderEmptyRow(body, `Campaign भेटिएन।${search ? searchScopeNote : ""}`, 7);
      return;
    }
    filtered.forEach((ad) => {
      const row = document.createElement("tr");
      const title = document.createElement("div");
      const name = document.createElement("strong");
      name.className = "article-title";
      name.textContent = ad.title;
      title.append(name);
      if (safeUrl(ad.banner_url)) {
        const banner = document.createElement("img");
        banner.className = "banner-thumb";
        banner.src = safeUrl(ad.banner_url);
        banner.alt = "";
        title.append(banner);
      } else {
        const placeholder = document.createElement("small");
        placeholder.className = "article-meta";
        placeholder.textContent = "Banner छैन";
        title.append(placeholder);
      }
      addCell(row, title);
      addCell(row, `${ad.advertiser_name}${ad.advertiser_email ? ` · ${ad.advertiser_email}` : ""}`);
      addCell(row, ad.ad_space.replaceAll("_", " "));
      addCell(row, `${formatDate(ad.start_date)} – ${formatDate(ad.end_date)}`);
      addCell(row, ad.target_device === "all" ? "Mobile + Desktop" : ad.target_device);
      const impressions = Number(ad.impressions);
      const clicks = Number(ad.clicks);
      addCell(row, `${impressions.toLocaleString()} / ${clicks.toLocaleString()} · CTR ${impressions ? (100 * clicks / impressions).toFixed(2) : "0.00"}%`);
      const cell = document.createElement("td");
      cell.append(makeBadge(ad.status));
      if (ad.approval_status) cell.append(makeBadge(ad.approval_status));
      const payment = document.createElement("small");
      payment.className = "article-meta";
      payment.textContent = `Payment: ${ad.payment_status || "N/A"} · ${formatAmount(ad.quoted_amount)}`;
      cell.append(payment);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      if (can("ads.manage")) {
        actions.append(actionButton("Edit", "edit-ad", ad.id));
        if (ad.status !== "expired" && ad.status !== "rejected") {
          actions.append(actionButton(ad.status === "active" ? "Pause" : "Approve / Activate", ad.status === "active" ? "deactivate-ad" : "activate-ad", ad.id));
        }
        actions.append(actionButton("Delete", "delete-ad", ad.id, "delete"));
        cell.append(actions);
      }
      row.append(cell);
      body.append(row);
    });
  }

  const adPlacementLabels = {
    top_header_banner: "Top Header Banner",
    homepage_main_banner: "Homepage Main Banner",
    homepage_standard_banner: "Homepage Standard Banner",
    sidebar_premium_banner: "Sidebar Premium Banner",
    sidebar_standard_banner: "Sidebar Standard Banner",
    news_article_banner: "News Article Banner",
    in_content_ad: "In-Content / Mid-Article",
    sticky_floating_ad: "Sticky / Floating",
    popup_ad: "Popup",
    full_screen_interstitial: "Full-Screen Interstitial",
    native_in_feed: "Native / In-Feed",
    sponsored_business_article: "Sponsored Business Article",
    featured_business_ad: "Featured Business",
    category_sponsorship: "Category Sponsorship",
  };
  const adPlacementGroups = [
    {
      label: "Display banners",
      keys: ["top_header_banner", "homepage_main_banner", "homepage_standard_banner", "sidebar_premium_banner", "sidebar_standard_banner", "news_article_banner"],
    },
    {
      label: "Responsive & interruptive",
      keys: ["in_content_ad", "sticky_floating_ad", "popup_ad", "full_screen_interstitial"],
    },
    {
      label: "Native & sponsored",
      keys: ["native_in_feed", "sponsored_business_article", "featured_business_ad", "category_sponsorship"],
    },
  ];
  const adContentPlacements = new Set(["native_in_feed", "sponsored_business_article", "featured_business_ad"]);
  let adSpaceItems = [];
  let adSpacesLoaded = false;

  function populateAdSpaceOptions(selectedPlacement = "") {
    const select = $("#ad-space-select");
    const help = $("#ad-space-help");
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose an ad space";
    select.replaceChildren(placeholder);
    const known = new Set();
    const appendPlacement = (group, space) => {
      known.add(space.placement_key);
      const option = document.createElement("option");
      option.value = space.placement_key;
      const size = space.responsive
        ? "Responsive"
        : `${space.width_px} × ${space.height_px} px`;
      option.textContent = `${adPlacementLabels[space.placement_key] || space.label} (${size})${space.is_active ? "" : " — Inactive"}`;
      option.disabled = !space.is_active && !(editingAdId && selectedPlacement === space.placement_key);
      group.append(option);
    };
    adPlacementGroups.forEach(({ label, keys }) => {
      const group = document.createElement("optgroup");
      group.label = label;
      keys.forEach((key) => {
        const space = adSpaceItems.find((item) => item.placement_key === key);
        if (space) appendPlacement(group, space);
      });
      if (group.children.length) select.append(group);
    });
    const otherPlacements = adSpaceItems.filter((space) => !known.has(space.placement_key));
    if (otherPlacements.length) {
      const group = document.createElement("optgroup");
      group.label = "Other placements";
      otherPlacements.forEach((space) => appendPlacement(group, space));
      select.append(group);
    }
    select.value = selectedPlacement;
    renderAdSpacePicker(selectedPlacement);
    const activeCount = adSpaceItems.filter((space) => space.is_active).length;
    help.textContent = adSpaceItems.length
      ? `${adSpaceItems.length} placements across ${adPlacementGroups.length} formats; ${activeCount} currently active. Inactive placements remain listed but cannot be selected for a new campaign.`
      : "Ad-space categories are not available. Refresh the placement settings and try again.";
    syncAdFormContext();
  }

  function renderAdSpacePicker(selectedPlacement = $("#ad-space-select").value) {
    const picker = $("#ad-space-picker");
    const search = $("#ad-space-picker-search");
    const query = (search?.value || "").trim().toLowerCase();
    picker.replaceChildren();
    let visibleCount = 0;

    adPlacementGroups.forEach(({ label, keys }) => {
      const matchingItems = keys
        .map((key) => adSpaceItems.find((item) => item.placement_key === key))
        .filter((space) => {
          if (!space) return false;
          const name = adPlacementLabels[space.placement_key] || space.label;
          return !query || `${name} ${space.width_px} ${space.height_px} ${label}`.toLowerCase().includes(query);
        });
      if (!matchingItems.length) return;

      matchingItems.forEach((space) => {
        const name = adPlacementLabels[space.placement_key] || space.label;
        const option = document.createElement("button");
        const disabled = !space.is_active && !(editingAdId && selectedPlacement === space.placement_key);
        option.type = "button";
        option.className = "ad-space-option";
        option.disabled = disabled;
        option.setAttribute("role", "radio");
        option.setAttribute("aria-checked", selectedPlacement === space.placement_key ? "true" : "false");
        if (selectedPlacement === space.placement_key) option.classList.add("is-selected");

        const title = document.createElement("span");
        title.className = "ad-space-option-title";
        title.textContent = name;
        const meta = document.createElement("span");
        meta.className = "ad-space-option-meta";
        meta.textContent = space.responsive
          ? `${label} · Responsive`
          : `${label} · ${space.width_px} × ${space.height_px} px`;
        const status = document.createElement("span");
        status.className = `ad-space-option-status${space.is_active ? "" : " inactive"}`;
        status.textContent = space.is_active ? "Available" : "Inactive";
        option.append(title, meta, status);
        option.addEventListener("click", () => {
          $("#ad-space-select").value = space.placement_key;
          renderAdSpacePicker(space.placement_key);
          syncAdFormContext();
          updateAdBannerPreview();
        });
        picker.append(option);
        visibleCount++;
      });
    });

    const knownKeys = new Set(adPlacementGroups.flatMap((group) => group.keys));
    adSpaceItems
      .filter((space) => !knownKeys.has(space.placement_key))
      .forEach((space) => {
        const name = adPlacementLabels[space.placement_key] || space.label;
        if (query && !`${name} ${space.label || ""}`.toLowerCase().includes(query)) return;
        const option = document.createElement("button");
        const disabled = !space.is_active && !(editingAdId && selectedPlacement === space.placement_key);
        option.type = "button";
        option.className = "ad-space-option";
        option.disabled = disabled;
        option.setAttribute("role", "radio");
        option.setAttribute("aria-checked", selectedPlacement === space.placement_key ? "true" : "false");
        if (selectedPlacement === space.placement_key) option.classList.add("is-selected");
        const title = document.createElement("span");
        title.className = "ad-space-option-title";
        title.textContent = name;
        const meta = document.createElement("span");
        meta.className = "ad-space-option-meta";
        meta.textContent = space.responsive ? "Other · Responsive" : `Other · ${space.width_px} × ${space.height_px} px`;
        const status = document.createElement("span");
        status.className = `ad-space-option-status${space.is_active ? "" : " inactive"}`;
        status.textContent = space.is_active ? "Available" : "Inactive";
        option.append(title, meta, status);
        option.addEventListener("click", () => {
          $("#ad-space-select").value = space.placement_key;
          renderAdSpacePicker(space.placement_key);
          syncAdFormContext();
          updateAdBannerPreview();
        });
        picker.append(option);
        visibleCount++;
      });

    if (!visibleCount) {
      const empty = document.createElement("p");
      empty.className = "ad-space-picker-empty";
      empty.textContent = "No placements match this search.";
      picker.append(empty);
    }
  }

  function syncAdFormContext() {
    const form = $("#ad-form");
    const placement = form.elements.ad_space.value;
    const contentField = $("#ad-sponsored-content-field");
    const categoryField = $("#ad-category-field");
    const html5Field = $("#ad-html5-url-field");
    const space = adSpaceItems.find((item) => item.placement_key === placement);
    const details = $("#ad-space-details");
    const contentOnlyAllowed = adContentPlacements.has(placement);
    const selectedCount = $("#ad-space-selected-count");

    selectedCount.textContent = placement
      ? adPlacementLabels[placement] || adSpaceItems.find((item) => item.placement_key === placement)?.label || "Placement selected"
      : "Choose a placement";

    contentField.hidden = !contentOnlyAllowed;
    form.elements.sponsored_content.required = placement === "sponsored_business_article";
    categoryField.hidden = placement !== "category_sponsorship";
    form.elements.category.required = placement === "category_sponsorship";
    html5Field.hidden = form.elements.creative_type.value !== "html5";
    form.elements.creative_url.required = form.elements.creative_type.value === "html5";
    form.elements.sponsored_url.required = form.elements.status.value === "active";

    if (form.elements.status.value === "active") {
      form.elements.approval_status.value = "approved";
    } else if (form.elements.status.value === "rejected") {
      form.elements.approval_status.value = "rejected";
    } else if (form.elements.approval_status.value === "rejected") {
      form.elements.status.value = "rejected";
    }

    if (!space) {
      details.hidden = true;
      details.replaceChildren();
      return;
    }
    const title = document.createElement("strong");
    title.textContent = adPlacementLabels[space.placement_key] || space.label;
    const summary = document.createElement("p");
    const dimensions = space.responsive ? "Responsive format" : `${space.width_px} × ${space.height_px} px`;
    const price = Number(space.daily_price) > 0
      ? `${formatAmount(space.daily_price)} per day`
      : "No daily rate set — confirm a quote before activation";
    const availability = space.is_active
      ? "Available for booking"
      : "Inactive — enable it in Placement availability & pricing";
    const booking = space.exclusive_booking ? "Exclusive booking" : "Rotating inventory";
    const cooldown = Number(space.cooldown_hours) > 0 ? `${space.cooldown_hours}-hour visitor cooldown` : "";
    summary.textContent = [dimensions, availability, booking, price, cooldown].filter(Boolean).join(" · ");
    details.classList.toggle("is-unavailable", !space.is_active);
    details.replaceChildren(title, summary);
    details.hidden = false;
  }

  async function setAdForm(ad = null) {
    if (!adSpacesLoaded && !await loadAdSpaces()) {
      showNotice($("#ads-message"), "Ad-space सूची लोड भएन। Refresh गरेर फेरि प्रयास गर्नुहोस्।");
      return;
    }
    const form = $("#ad-form");
    form.reset();
    editingAdId = ad?.id || null;
    populateAdSpaceOptions(ad?.ad_space || "");
    $("#ad-dialog-title").textContent = ad ? "Campaign सम्पादन" : "नयाँ campaign";
    if (ad) {
      ["title", "advertiser_name", "advertiser_email", "advertiser_phone", "ad_space", "banner_url", "creative_type", "creative_url", "sponsored_content", "sponsored_url", "cta_label", "category", "approval_status", "start_date", "end_date", "status", "target_device", "impressions", "clicks"]
        .forEach((name) => {
          if (ad[name] == null) return;
          // DATE columns arrive as ISO timestamps; <input type="date"> only accepts YYYY-MM-DD.
          form.elements[name].value = form.elements[name].type === "date" ? toDateInputValue(ad[name]) : ad[name];
        });
    } else {
      form.elements.start_date.value = toDateInputValue(new Date());
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + 1);
      form.elements.end_date.value = toDateInputValue(endDate);
      form.elements.status.value = "inactive";
    }
    syncAdFormContext();
    updateAdBannerPreview();
    showNotice($("#ad-form-message"), "");
    $("#ad-dialog").showModal();
  }

  let adBannerPreviewObjectUrl = null;
  const updateAdBannerPreview = () => {
    if (adBannerPreviewObjectUrl) {
      URL.revokeObjectURL(adBannerPreviewObjectUrl);
      adBannerPreviewObjectUrl = null;
    }
    const form = $("#ad-form");
    const file = form.elements.banner_file.files[0];
    const previewUrl = file
      ? (adBannerPreviewObjectUrl = URL.createObjectURL(file))
      : safeUrl(form.elements.banner_url.value);
    const preview = $("#ad-banner-preview");
    const frame = $("#ad-banner-preview-frame");
    const image = $("#ad-banner-preview-image");
    frame.dataset.placement = form.elements.ad_space.value;
    preview.hidden = !previewUrl;
    if (previewUrl) image.src = previewUrl;
    else image.removeAttribute("src");
  };
  $("#ad-form").elements.banner_file.addEventListener("change", updateAdBannerPreview);
  $("#ad-form").elements.banner_url.addEventListener("input", updateAdBannerPreview);
  $("#ad-space-picker-search").addEventListener("input", () => {
    renderAdSpacePicker($("#ad-space-select").value);
  });
  $("#ad-form").elements.ad_space.addEventListener("change", () => {
    renderAdSpacePicker($("#ad-space-select").value);
    syncAdFormContext();
    updateAdBannerPreview();
  });
  $("#ad-form").elements.creative_type.addEventListener("change", syncAdFormContext);
  $("#ad-form").elements.status.addEventListener("change", syncAdFormContext);
  $("#ad-form").elements.approval_status.addEventListener("change", syncAdFormContext);
  $("#ad-dialog").addEventListener("close", () => {
    if (adBannerPreviewObjectUrl) {
      URL.revokeObjectURL(adBannerPreviewObjectUrl);
      adBannerPreviewObjectUrl = null;
    }
    $("#ad-banner-preview").hidden = true;
    $("#ad-banner-preview-image").removeAttribute("src");
  });

  $("#new-ad-button").addEventListener("click", () => {
    setAdForm().catch((error) => showNotice($("#ads-message"), `Campaign form खोल्न सकिएन: ${readableError(error)}`));
  });
  $("#ad-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.banner_file.files[0];
    const payload = {
      title: getFormValue(form, "title"),
      advertiser_name: getFormValue(form, "advertiser_name"),
      advertiser_email: getFormValue(form, "advertiser_email") || null,
      advertiser_phone: getFormValue(form, "advertiser_phone") || null,
      ad_space: getFormValue(form, "ad_space"),
      banner_url: getFormValue(form, "banner_url") || null,
      creative_type: getFormValue(form, "creative_type"),
      creative_url: getFormValue(form, "creative_url") || null,
      sponsored_content: getFormValue(form, "sponsored_content") || null,
      sponsored_url: getFormValue(form, "sponsored_url") || null,
      cta_label: getFormValue(form, "cta_label") || null,
      category: getFormValue(form, "category") || null,
      approval_status: getFormValue(form, "approval_status"),
      start_date: getFormValue(form, "start_date"),
      end_date: getFormValue(form, "end_date"),
      status: getFormValue(form, "status"),
      target_device: getFormValue(form, "target_device"),
      impressions: Number(getFormValue(form, "impressions") || 0),
      clicks: Number(getFormValue(form, "clicks") || 0),
    };
    if (payload.ad_space === "category_sponsorship" && !payload.category) {
      showNotice($("#ad-form-message"), "Category Sponsorship का लागि News, Business वा Jobs section छान्नुहोस्।");
      return;
    }
    if (payload.ad_space === "sponsored_business_article" && !payload.sponsored_content) {
      showNotice($("#ad-form-message"), "Sponsored Business Article का लागि sponsored content आवश्यक छ।");
      return;
    }
    const hasCreative = payload.creative_type === "html5"
      ? Boolean(payload.creative_url)
      : Boolean(file || payload.banner_url);
    const hasSponsoredContent = adContentPlacements.has(payload.ad_space) && Boolean(payload.sponsored_content);
    if (payload.status === "active" && !hasCreative && !hasSponsoredContent) {
      showNotice($("#ad-form-message"), "Campaign सक्रिय गर्न banner creative वा यो placement ले समर्थन गर्ने sponsored content थप्नुहोस्।");
      return;
    }
    if (payload.end_date && payload.start_date && payload.end_date < payload.start_date) {
      showNotice($("#ad-form-message"), "End date start date भन्दा अघि हुन सक्दैन।");
      return;
    }
    showNotice($("#ad-form-message"), "Campaign सेभ हुँदैछ…");
    await runBusy(form, async () => {
      try {
        const endpoint = editingAdId ? `/ads/${editingAdId}` : "/ads";
        const result = await apiRequest(endpoint, {
          method: editingAdId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        const ad = result.item;
        // If the banner upload below fails, a retry must update this campaign instead of creating a duplicate.
        editingAdId = ad.id;
        if (file) {
          const data = new FormData();
          data.append("file", file);
          await apiRequest(`/ads/${ad.id}/banner`, { method: "POST", body: data });
        }
        $("#ad-dialog").close();
        notify("Campaign सेभ भयो।");
        await Promise.all([loadAds(), loadOverview()]);
      } catch (error) {
        showNotice($("#ad-form-message"), readableError(error));
      }
    });
  });

  $("#ads-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const ad = adItems.find((item) => item.id === button.dataset.id);
    if (!ad) return;
    if (button.dataset.action === "edit-ad") {
      setAdForm(ad).catch((error) => showNotice($("#ads-message"), `Campaign form खोल्न सकिएन: ${readableError(error)}`));
      return;
    }
    if (button.dataset.action === "delete-ad") {
      if (!await confirmAction({
        title: "Campaign हटाउने",
        message: `"${ad.title}" campaign हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`,
        confirmLabel: "हटाउनुहोस्",
        tone: "danger",
      })) return;
      await runBusy(button, async () => {
        try {
          await apiRequest(`/ads/${ad.id}`, { method: "DELETE" });
          notify("Campaign हटाइयो।");
          await Promise.all([loadAds(), loadOverview()]);
        } catch (error) {
          showNotice($("#ads-message"), readableError(error));
        }
      });
      return;
    }
    const nextStatus = button.dataset.action === "activate-ad" ? "active" : "inactive";
    // adUpdateSchema rejects status "active" unless sponsored_url is in the same payload.
    const patch = nextStatus === "active" ? { status: nextStatus, sponsored_url: ad.sponsored_url || null } : { status: nextStatus };
    await runBusy(button, async () => {
      try {
        await apiRequest(`/ads/${ad.id}`, { method: "PATCH", body: JSON.stringify(patch) });
        notify(nextStatus === "active" ? "Campaign सक्रिय गरियो।" : "Campaign pause गरियो।");
        await Promise.all([loadAds(), loadOverview()]);
      } catch (error) {
        showNotice($("#ads-message"), readableError(error));
      }
    });
  });
  $("#ads-search").addEventListener("input", debounce(renderAds, 150));
  $("#ads-status-filter").addEventListener("change", () => {
    adsPager.reset();
    loadAds();
  });

  async function loadAdSpaces() {
    if (!can("ads.manage", "ads.view")) return false;
    const body = $("#ad-spaces-table-body");
    const manage = can("ads.manage");
    try {
      const result = await apiRequest("/ads/admin/spaces");
      adSpaceItems = result.items;
      adSpacesLoaded = true;
      populateAdSpaceOptions($("#ad-space-select").value);
      body.replaceChildren();
      result.items.forEach((space) => {
        const row = document.createElement("tr");
        addCell(row, adPlacementLabels[space.placement_key] || space.label);
        addCell(row, space.responsive ? "Responsive" : `${space.width_px} × ${space.height_px} px`);
        addCell(row, space.exclusive_booking ? "Exclusive booking" : "Rotating inventory");
        const priceCell = document.createElement("td");
        const price = document.createElement("input");
        price.type = "number";
        price.min = "0";
        price.step = "0.01";
        price.value = Number(space.daily_price);
        price.setAttribute("aria-label", `${space.label} daily price in NPR`);
        priceCell.append(price);
        row.append(priceCell);
        const cooldownCell = document.createElement("td");
        const cooldown = document.createElement("input");
        cooldown.type = "number";
        cooldown.min = space.placement_key === "popup_ad" || space.placement_key === "full_screen_interstitial" ? "24" : "0";
        cooldown.max = "8760";
        cooldown.step = "1";
        cooldown.value = Number(space.cooldown_hours || 0);
        cooldown.disabled = !["popup_ad", "full_screen_interstitial"].includes(space.placement_key);
        cooldown.setAttribute("aria-label", `${space.label} cooldown hours`);
        cooldownCell.append(cooldown);
        row.append(cooldownCell);
        const activeCell = document.createElement("td");
        const active = document.createElement("input");
        active.type = "checkbox";
        active.checked = space.is_active;
        active.setAttribute("aria-label", `${space.label} booking enabled`);
        activeCell.append(active);
        row.append(activeCell);
        const actionCell = document.createElement("td");
        if (manage) {
          actionCell.append(actionButton("Save", "save-ad-space", space.placement_key));
        } else {
          // ads.view is read-only.
          [price, cooldown, active].forEach((input) => { input.disabled = true; });
          actionCell.textContent = "—";
        }
        row.append(actionCell);
        body.append(row);
      });
      return true;
    } catch (error) {
      adSpaceItems = [];
      adSpacesLoaded = false;
      populateAdSpaceOptions();
      renderEmptyRow(body, `Placement settings लोड भएन: ${readableError(error)}`, 7);
      return false;
    }
  }

  $("#ad-spaces-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="save-ad-space"]');
    if (!button) return;
    const row = button.closest("tr");
    const [priceInput, cooldownInput] = row.querySelectorAll('input[type="number"]');
    if (!priceInput.reportValidity() || !cooldownInput.reportValidity()) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/ads/admin/spaces/${encodeURIComponent(button.dataset.id)}`, {
          method: "PATCH",
          body: JSON.stringify({
            daily_price: Number(priceInput.value),
            cooldown_hours: Number(cooldownInput.value),
            is_active: row.querySelector('input[type="checkbox"]').checked,
          }),
        });
        showNotice($("#ads-message"), "Placement settings सेभ गरियो।", true);
      } catch (error) {
        showNotice($("#ads-message"), `Placement सेभ भएन: ${readableError(error)}`);
      }
    });
  });

  const advertisersPager = createPager({
    after: tablePanelOf("#ad-advertisers-table-body"),
    label: "Advertiser accounts",
    load: () => loadAdAdvertisers(),
  });
  async function loadAdAdvertisers() {
    if (!can("ads.manage", "ads.view")) return;
    const body = $("#ad-advertisers-table-body");
    try {
      const result = await apiRequest(`/ads/admin/advertisers?${advertisersPager.apply(new URLSearchParams())}`);
      if (advertisersPager.update(result.pagination)) return loadAdAdvertisers();
      body.replaceChildren();
      if (!result.items.length) {
        renderEmptyRow(body, "Advertiser account भेटिएन।", 5);
        return;
      }
      result.items.forEach((advertiser) => {
        const row = document.createElement("tr");
        addCell(row, `${advertiser.full_name}${advertiser.created_at ? ` · ${formatDate(advertiser.created_at)}` : ""}`);
        addCell(row, [advertiser.email, advertiser.phone].filter(Boolean).join(" · ") || "—");
        addCell(row, advertiser.campaign_count);
        addCell(row, makeBadge(advertiser.is_active ? "active" : "inactive"));
        const actions = document.createElement("td");
        if (can("ads.manage")) {
          const toggle = actionButton(advertiser.is_active ? "Deactivate" : "Activate", "toggle-advertiser", advertiser.id);
          toggle.dataset.active = advertiser.is_active ? "true" : "false";
          toggle.dataset.name = advertiser.full_name || "";
          actions.append(toggle);
        } else {
          actions.textContent = "—";
        }
        row.append(actions);
        body.append(row);
      });
    } catch (error) {
      renderEmptyRow(body, `Advertiser accounts लोड भएन: ${readableError(error)}`, 5);
    }
  }

  $("#ad-advertisers-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="toggle-advertiser"]');
    if (!button) return;
    const disabling = button.dataset.active === "true";
    if (disabling && !await confirmAction({
      title: "Advertiser deactivate",
      message: `${button.dataset.name || "यो advertiser"} account deactivate गर्ने?`,
      confirmLabel: "Deactivate",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/ads/admin/advertisers/${button.dataset.id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: !disabling }),
        });
        await loadAdAdvertisers();
        showNotice($("#ads-message"), "Advertiser account स्थिति अद्यावधिक गरियो।", true);
      } catch (error) {
        showNotice($("#ads-message"), `Advertiser account अपडेट भएन: ${readableError(error)}`);
      }
    });
  });

  $("#ads-report-download").addEventListener("click", (event) => {
    event.preventDefault();
    return runBusy(event.currentTarget, () => downloadAdsReport());
  });
  async function downloadAdsReport() {
    try {
      await downloadFile("/ads/report.csv", "4p-advertising-report.csv");
    } catch (error) {
      showNotice($("#ads-message"), `Campaign report डाउनलोड भएन: ${readableError(error)}`);
    }
  }

  function buildMetricCard(label, valueText, icon = "") {
    const card = document.createElement("article");
    card.className = "metric-card";
    const top = document.createElement("div");
    top.className = "metric-top";
    const metricLabel = document.createElement("span");
    metricLabel.className = "metric-label";
    metricLabel.textContent = label;
    top.append(metricLabel);
    if (icon) {
      const metricIcon = document.createElement("span");
      metricIcon.className = "metric-icon";
      metricIcon.setAttribute("aria-hidden", "true");
      metricIcon.innerHTML = iconMarkup(icon);
      top.append(metricIcon);
    }
    const value = document.createElement("strong");
    value.className = "metric-value";
    value.textContent = valueText;
    card.append(top, value);
    return card;
  }

  async function loadAnalytics() {
    if (!can("analytics.view")) return;
    const days = $("#analytics-days").value;
    showNotice($("#analytics-message"), "Analytics report लोड हुँदैछ…");
    const { signal } = startLoad("analytics");
    try {
      const result = await apiRequest(`/analytics/summary?days=${encodeURIComponent(days)}`, { signal });
      const metricLabels = [
        ["visitors", "Visitors", "users"],
        ["page_views", "Page views", "eye"],
        ["clicks", "Clicks", "pointer"],
        ["scroll_50s", "50% scrolls", "arrow-down"],
        ["news_clicks", "News clicks", "newspaper"],
        ["business_profile_views", "Business profile views", "building"],
        ["job_application_clicks", "Job application clicks", "briefcase"],
        ["buysell_enquiries", "Buy & Sell enquiries", "exchange"],
        ["call_clicks", "Call clicks", "phone"],
        ["whatsapp_clicks", "WhatsApp clicks", "message"],
        ["website_clicks", "Website clicks", "globe"],
        ["ad_impressions", "Ad impressions", "megaphone"],
        ["ad_clicks", "Ad clicks", "target"],
        ["premium_conversions", "Premium conversions", "star"],
      ];
      const grid = $("#analytics-grid");
      grid.replaceChildren();
      metricLabels.forEach(([key, label, icon]) => {
        grid.append(buildMetricCard(label, Number(result.metrics[key] || 0).toLocaleString(), icon));
      });
      const topNewsBody = $("#top-news-table");
      topNewsBody.replaceChildren();
      if (!result.top_news?.length) {
        renderEmptyRow(topNewsBody, "यो अवधिमा news clicks छैन।", 2);
      } else {
        result.top_news.forEach((news) => {
          const row = document.createElement("tr");
          addCell(row, news.title);
          addCell(row, Number(news.clicks).toLocaleString());
          topNewsBody.append(row);
        });
      }
      showNotice($("#analytics-message"), `${days} दिनको first-party aggregate report`, true);
    } catch (error) {
      if (isAbort(error)) return;
      showNotice($("#analytics-message"), `Analytics load भएन: ${readableError(error)}`);
      $("#analytics-grid").replaceChildren();
      renderEmptyRow($("#top-news-table"), "Report उपलब्ध छैन।", 2);
    }
  }

  const visitorProfilesPager = createPager({
    after: tablePanelOf("#visitor-profiles-table"),
    label: "Visitor profiles",
    load: () => loadVisitorProfiles(),
  });
  async function loadVisitorProfiles() {
    if (!can("leads.manage")) return;
    const message = $("#visitor-profiles-message");
    const body = $("#visitor-profiles-table");
    try {
      const result = await apiRequest(`/analytics/profiles?${visitorProfilesPager.apply(new URLSearchParams())}`);
      if (visitorProfilesPager.update(result.pagination)) return loadVisitorProfiles();
      body.replaceChildren();
      if (!result.items.length) {
        renderEmptyRow(body, "Visitor profiles छैनन्।", 8);
      } else {
        result.items.forEach((profile) => {
          const row = document.createElement("tr");
          addCell(row, profile.name || "—");
          addCell(row, [profile.email, profile.phone].filter(Boolean).join(" / ") || "—");
          addCell(row, profile.interest || "—");
          addCell(row, profile.behavior_tracking_consent ? "सहमत" : "असहमत");
          addCell(row, Number(profile.page_views).toLocaleString());
          addCell(row, Number(profile.clicks).toLocaleString());
          addCell(row, Number(profile.scroll_50s).toLocaleString());
          addCell(row, formatDateTime(profile.last_activity_at));
          // Rows were previously built but never attached, so the table always looked empty.
          body.append(row);
        });
      }
      showNotice(message, `${countLabel(result, "visitor profile")} भेटिए।`, true);
    } catch (error) {
      renderEmptyRow(body, "Visitor profiles उपलब्ध छैनन्।", 8);
      showNotice(message, `Visitor profiles लोड भएन: ${readableError(error)}`);
    }
  }

  $("#analytics-days").addEventListener("change", loadAnalytics);
  $("#download-report").addEventListener("click", (event) => {
    event.preventDefault();
    const days = $("#analytics-days").value;
    return runBusy(event.currentTarget, async () => {
      try {
        await downloadFile(`/analytics/reports.csv?days=${encodeURIComponent(days)}`, `4p-analytics-${days}-days.csv`);
      } catch (error) {
        showNotice($("#analytics-message"), `CSV report डाउनलोड भएन: ${readableError(error)}`);
      }
    });
  });

  const mediaPager = createPager({
    after: tablePanelOf("#media-table-body"),
    label: "Media files",
    load: () => loadMedia(),
  });
  async function loadMedia() {
    if (!can("media.manage")) return;
    const params = mediaPager.apply(new URLSearchParams());
    const search = $("#media-search").value.trim();
    const module = $("#media-module-filter").value;
    if (search) params.set("query", search);
    if (module) params.set("module", module);
    showNotice($("#media-message"), "Media files खोज्दैछ…");
    const { signal } = startLoad("media");
    try {
      const result = await apiRequest(`/media?${params}`, { signal });
      if (mediaPager.update(result.pagination)) return loadMedia();
      mediaItems = result.items;
      $("#storage-file-count").textContent = Number(result.storage.file_count).toLocaleString();
      $("#storage-used").textContent = formatBytes(result.storage.bytes_used);
      renderMedia();
      showNotice($("#media-message"), countLabel(result, "files"), true);
    } catch (error) {
      if (isAbort(error)) return;
      mediaItems = [];
      renderMedia();
      showNotice($("#media-message"), `Media files लोड भएन: ${readableError(error)}`);
    }
  }

  function renderMedia() {
    const body = $("#media-table-body");
    body.replaceChildren();
    if (!mediaItems.length) {
      renderEmptyRow(body, "Media files भेटिएन।", 5);
      return;
    }
    mediaItems.forEach((file) => {
      const row = document.createElement("tr");
      const fileName = file.storage_key.split(/[\\/]/).pop();
      const fileLabel = document.createElement("div");
      const name = document.createElement("strong");
      name.className = "article-title";
      name.textContent = fileName;
      if (safeUrl(file.public_url)) {
        const link = document.createElement("a");
        link.className = "article-meta file-link";
        link.href = safeUrl(file.public_url);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.innerHTML = `Preview file ${iconMarkup("external")}<span class="visually-hidden"> (नयाँ ट्याबमा खुल्छ)</span>`;
        fileLabel.append(name, link);
      } else {
        fileLabel.append(name);
      }
      addCell(row, fileLabel);
      addCell(row, `${file.module} · ${file.mime_type}`);
      addCell(row, formatBytes(file.size_bytes));
      addCell(row, formatDate(file.created_at));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Replace", "replace-media", file.id));
      actions.append(actionButton("Delete", "delete-media", file.id, "delete"));
      addCell(row, actions);
      body.append(row);
    });
  }

  $("#media-upload").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const data = new FormData();
    data.append("file", file);
    if (file.size > 25 * 1024 * 1024) {
      showNotice($("#media-message"), "File २५ MB भन्दा सानो हुनुपर्छ।");
      return;
    }
    showNotice($("#media-message"), "File upload हुँदैछ…");
    await runBusy(event.target, async () => {
      try {
        await apiRequest("/media", { method: "POST", body: data });
        notify("File upload भयो।");
        await loadMedia();
      } catch (error) {
        showNotice($("#media-message"), readableError(error));
      }
    });
  });
  $("#media-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const file = mediaItems.find((item) => item.id === button.dataset.id);
    if (!file) return;
    if (button.dataset.action === "replace-media") {
      replacingMediaId = file.id;
      $("#media-replace-form").reset();
      $("#media-replace-name").textContent = file.storage_key.split(/[\\/]/).pop();
      showNotice($("#media-replace-message"), "");
      $("#media-replace-dialog").showModal();
      return;
    }
    const fileName = file.storage_key.split(/[\\/]/).pop();
    if (!await confirmAction({
      title: "File delete",
      message: `${fileName} फाइल स्थायी रूपमा delete गर्ने?`,
      confirmLabel: "Delete",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/media/${file.id}`, { method: "DELETE" });
        notify("File delete भयो।");
        await loadMedia();
      } catch (error) {
        if (error?.status !== 409) {
          showNotice($("#media-message"), readableError(error));
          return;
        }
        // 409: the file is still referenced somewhere. Explain where and allow an explicit forced delete.
        const references = (Array.isArray(error.data?.references) ? error.data.references : [])
          .slice(0, 5)
          .map((reference) => (typeof reference === "string" ? reference
            : [reference?.label || reference?.title || reference?.type || reference?.table, reference?.id && `#${String(reference.id).slice(0, 8)}`]
              .filter(Boolean).join(" ")))
          .filter(Boolean);
        const force = await confirmAction({
          title: "File अझै प्रयोगमा छ",
          message: `${readableError(error, "यो file अझै कतै प्रयोग भइरहेको छ।")}${references.length && !String(error.message).includes(references[0]) ? ` (${references.join(", ")})` : ""} Delete गरेमा ती ठाउँमा यो file देखिने छैन। ${fileName} अझै delete गर्ने?`,
          confirmLabel: "Delete anyway",
          tone: "danger",
        });
        if (!force) {
          showNotice($("#media-message"), `${fileName}: delete रद्द गरियो।`);
          return;
        }
        try {
          await apiRequest(`/media/${file.id}?force=true`, { method: "DELETE" });
          notify("File delete भयो।");
          await loadMedia();
        } catch (forceError) {
          showNotice($("#media-message"), readableError(forceError));
        }
      }
    });
  });
  $("#media-replace-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!replacingMediaId) return;
    const form = event.currentTarget;
    const file = form.elements.file.files[0];
    if (!file) return;
    const data = new FormData();
    data.append("file", file);
    await runBusy(form, async () => {
      try {
        await apiRequest(`/media/${replacingMediaId}`, { method: "PUT", body: data });
        $("#media-replace-dialog").close();
        notify("File replace भयो।");
        await loadMedia();
      } catch (error) {
        showNotice($("#media-replace-message"), readableError(error));
      }
    });
  });
  const reloadMediaFromFirstPage = () => {
    mediaPager.reset();
    loadMedia();
  };
  $("#media-search").addEventListener("input", debounce(reloadMediaFromFirstPage, 250));
  $("#media-module-filter").addEventListener("change", reloadMediaFromFirstPage);

  async function loadStaffRoles() {
    // Only the "Your account" panel is shown without users.manage; nothing to load for it.
    if (!can("users.manage")) return;
    showNotice($("#roles-message"), "Roles र staff पहुँच लोड हुँदैछ…");
    try {
      const [rolesResponse, staffResponse] = await Promise.all([
        apiRequest("/users/roles"),
        apiRequest("/users/staff"),
      ]);
      roleItems = rolesResponse.items;
      staffItems = staffResponse.items;
      renderRoleManagement();
      showNotice($("#roles-message"), `${staffItems.length} staff · ${roleItems.length} roles`, true);
    } catch (error) {
      roleItems = [];
      staffItems = [];
      renderRoleManagement();
      showNotice($("#roles-message"), `Role management उपलब्ध भएन: ${readableError(error)}`);
    }
  }

  function renderRoleManagement() {
    const roleSelect = $("#invite-role-select");
    roleSelect.replaceChildren();
    roleItems.forEach((role) => {
      const option = document.createElement("option");
      option.value = role.key;
      option.textContent = role.label;
      roleSelect.append(option);
    });
    const cards = $("#role-cards");
    cards.replaceChildren();
    roleItems.forEach((role) => {
      const card = document.createElement("article");
      card.className = "panel role-card";
      const title = document.createElement("h3");
      title.textContent = role.label;
      const description = document.createElement("p");
      description.textContent = role.description || "";
      const permissions = document.createElement("small");
      permissions.textContent = `Permissions: ${(role.permissions || []).join(", ") || "None"}`;
      card.append(title, description, permissions);
      cards.append(card);
    });
    const body = $("#staff-table-body");
    body.replaceChildren();
    if (!staffItems.length) {
      renderEmptyRow(body, roleItems.length ? "Staff account छैन।" : "Staff roles load गर्न users.manage permission चाहिन्छ।", 3);
      return;
    }
    staffItems.forEach((staff) => {
      const row = document.createElement("tr");
      addCell(row, `${staff.full_name} · ${staff.email || "No email"}`);
      const rolesCell = document.createElement("td");
      (staff.roles || []).forEach((roleKey) => {
        const role = roleItems.find((item) => item.key === roleKey);
        const tag = document.createElement("span");
        tag.className = "role-tag";
        tag.textContent = role?.label || roleKey;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-role";
        remove.innerHTML = iconMarkup("x");
        remove.setAttribute("aria-label", `${roleKey} हटाउनुहोस्`);
        remove.addEventListener("click", async () => {
          if (!await confirmAction({
            title: "Role हटाउने",
            message: `${staff.full_name} बाट "${role?.label || roleKey}" role हटाउने?`,
            confirmLabel: "Role हटाउनुहोस्",
            tone: "danger",
          })) return;
          await runBusy(remove, async () => {
            try {
              await apiRequest(`/users/${staff.id}/roles/${encodeURIComponent(roleKey)}`, { method: "DELETE" });
              notify("Role हटाइयो।");
              await loadStaffRoles();
            } catch (error) {
              showNotice($("#roles-message"), readableError(error));
            }
          });
        });
        tag.append(remove);
        rolesCell.append(tag, document.createTextNode(" "));
      });
      row.append(rolesCell);
      const assignCell = document.createElement("td");
      const select = document.createElement("select");
      select.className = "staff-role-select";
      select.setAttribute("aria-label", `${staff.full_name} लाई role`);
      roleItems.forEach((role) => {
        const option = document.createElement("option");
        option.value = role.key;
        option.textContent = role.label;
        select.append(option);
      });
      const assign = document.createElement("button");
      assign.type = "button";
      assign.className = "row-action";
      assign.textContent = "Assign";
      assign.addEventListener("click", async () => {
        if (select.value === "super_admin" && !await confirmAction({
          title: "Super Admin access",
          message: `${staff.full_name} लाई Super Admin access दिने? यसले सबै अनुमति दिन्छ।`,
          confirmLabel: "Super Admin दिनुहोस्",
          tone: "danger",
        })) return;
        await runBusy(assign, async () => {
          try {
            await apiRequest(`/users/${staff.id}/roles`, {
              method: "POST",
              body: JSON.stringify({ roleKey: select.value }),
            });
            notify("Role assign गरियो।");
            await loadStaffRoles();
          } catch (error) {
            showNotice($("#roles-message"), readableError(error));
          }
        });
      });
      assignCell.append(select, assign);
      row.append(assignCell);
      body.append(row);
    });
  }

  $("#staff-invite-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = {
      fullName: getFormValue(form, "fullName"),
      email: getFormValue(form, "email"),
      temporaryPassword: getFormValue(form, "temporaryPassword"),
      roleKey: getFormValue(form, "roleKey"),
    };
    await runBusy(form, async () => {
      try {
        await apiRequest("/users/invite-staff", { method: "POST", body: JSON.stringify(data) });
        form.reset();
        await loadStaffRoles();
        showNotice($("#roles-message"), "Staff account आमन्त्रण गरियो।", true);
      } catch (error) {
        showNotice($("#roles-message"), readableError(error));
      }
    });
  });
  $("#superadmin-password-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const currentPassword = String(formData.get("currentPassword") || "");
    const newPassword = String(formData.get("newPassword") || "");
    const confirmNewPassword = String(formData.get("confirmNewPassword") || "");
    if (newPassword !== confirmNewPassword) {
      showNotice($("#superadmin-password-message"), "New passwords do not match.");
      form.elements.confirmNewPassword.focus();
      return;
    }
    await runBusy(form, async () => {
      try {
        await apiRequest("/auth/change-password", {
          method: "PATCH",
          body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
        });
        endSession("Password changed. All sessions were signed out. Please log in with your new password.");
      } catch (error) {
        showNotice($("#superadmin-password-message"), readableError(error));
      }
    });
  });

  let securitySessions = [];
  let securityBackups = [];

  async function loadSecurityOverview() {
    try {
      const result = await apiRequest("/security/settings");
      const s = result.settings;
      const metrics = [
        ["Active staff", s.active_staff],
        ["Active accounts", s.active_accounts],
        ["Active sessions", s.active_sessions],
        ["Successful logins (24h)", s.successful_logins_24h],
        ["Failed logins (24h)", s.failed_logins_24h],
        ["Activities (24h)", s.activities_24h],
        ["Access token TTL", `${s.accessTokenTtlMinutes} min`],
        ["Refresh token TTL", `${s.refreshTokenTtlDays} days`],
        ["Password min length", s.passwordMinLength],
        ["Bcrypt cost", s.bcryptCost],
        ["Storage driver", s.storageDriver],
        ["Email configured", s.emailConfigured ? "Yes" : "No"],
      ];
      const grid = $("#security-settings-grid");
      grid.replaceChildren();
      metrics.forEach(([label, value]) => {
        grid.append(buildMetricCard(label, typeof value === "number" ? value.toLocaleString() : String(value ?? "—")));
      });
    } catch (error) {
      $("#security-settings-grid").replaceChildren();
      showNotice($("#security-message"), `Security settings लोड भएन: ${readableError(error)}`);
      return false;
    }
  }

  async function loadSecuritySessions() {
    const body = $("#sessions-table-body");
    try {
      const result = await apiRequest("/security/sessions");
      securitySessions = result.items || [];
      body.replaceChildren();
      if (!securitySessions.length) {
        renderEmptyRow(body, "Active sessions छैनन्।", 6);
        return;
      }
      securitySessions.forEach((session) => {
        const row = document.createElement("tr");
        addCell(row, `${session.full_name || ""}${session.email ? ` · ${session.email}` : ""}`);
        addCell(row, session.ip_address || "—");
        addCell(row, (session.user_agent || "—").slice(0, 60));
        addCell(row, formatDateTime(session.created_at));
        addCell(row, formatDateTime(session.expires_at));
        const actions = document.createElement("td");
        const btn = actionButton("Revoke", "revoke-session", session.id, "delete");
        actions.append(btn);
        row.append(actions);
        body.append(row);
      });
    } catch (error) {
      renderEmptyRow(body, `Sessions लोड भएन: ${readableError(error)}`, 6);
      return false;
    }
  }

  $("#sessions-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="revoke-session"]');
    if (!button) return;
    if (!await confirmAction({
      title: "Session revoke",
      message: "यो session revoke गर्ने? त्यो प्रयोगकर्तालाई पुनः लगइन गर्नुपर्नेछ।",
      confirmLabel: "Revoke",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest("/security/sessions/revoke", { method: "POST", body: JSON.stringify({ sessionId: button.dataset.id }) });
        await loadSecuritySessions();
        showNotice($("#security-message"), "Session revoked।", true);
      } catch (error) {
        showNotice($("#security-message"), `Session revoke भएन: ${readableError(error)}`);
      }
    });
  });

  const loginHistoryPager = createPager({
    after: tablePanelOf("#login-history-table-body"),
    label: "Login history",
    load: () => loadLoginHistory(),
  });
  async function loadLoginHistory() {
    const status = $("#login-status-filter").value;
    const body = $("#login-history-table-body");
    const params = loginHistoryPager.apply(new URLSearchParams());
    if (status) params.set("status", status);
    const { signal } = startLoad("login-history");
    try {
      const result = await apiRequest(`/security/login-history?${params}`, { signal });
      if (loginHistoryPager.update(result.pagination)) return loadLoginHistory();
      body.replaceChildren();
      if (!result.items.length) {
        renderEmptyRow(body, "Login history छैन।", 6);
        return;
      }
      result.items.forEach((entry) => {
        const row = document.createElement("tr");
        addCell(row, `${entry.email || "—"}${entry.full_name ? ` · ${entry.full_name}` : ""}`);
        const statusCell = document.createElement("td");
        statusCell.append(makeBadge(entry.status === "success" ? "active" : "rejected"));
        row.append(statusCell);
        addCell(row, entry.failure_reason || "—");
        addCell(row, entry.ip_address || "—");
        addCell(row, (entry.user_agent || "—").slice(0, 50));
        addCell(row, formatDateTime(entry.created_at));
        body.append(row);
      });
    } catch (error) {
      if (isAbort(error)) return;
      renderEmptyRow(body, `Login history लोड भएन: ${readableError(error)}`, 6);
      return false;
    }
  }
  $("#login-status-filter").addEventListener("change", () => {
    loginHistoryPager.reset();
    loadLoginHistory();
  });

  const activityPager = createPager({
    after: tablePanelOf("#activity-table-body"),
    label: "Admin activity log",
    load: () => loadActivityLog(),
  });
  async function loadActivityLog() {
    const body = $("#activity-table-body");
    try {
      const result = await apiRequest(`/security/activity?${activityPager.apply(new URLSearchParams())}`);
      if (activityPager.update(result.pagination)) return loadActivityLog();
      body.replaceChildren();
      if (!result.items.length) {
        renderEmptyRow(body, "Activity log खाली छ।", 6);
        return;
      }
      result.items.forEach((entry) => {
        const row = document.createElement("tr");
        addCell(row, entry.actor_name || "system");
        addCell(row, entry.action);
        addCell(row, entry.entity_type ? `${entry.entity_type}${entry.entity_id ? ` (${String(entry.entity_id).slice(0, 8)}…)` : ""}` : "—");
        addCell(row, entry.summary || "—");
        addCell(row, entry.ip_address || "—");
        addCell(row, formatDateTime(entry.created_at));
        body.append(row);
      });
    } catch (error) {
      renderEmptyRow(body, `Activity log लोड भएन: ${readableError(error)}`, 6);
      return false;
    }
  }

  async function loadBackups() {
    const body = $("#backups-table-body");
    try {
      const result = await apiRequest("/security/backups");
      securityBackups = result.items || [];
      body.replaceChildren();
      if (!securityBackups.length) {
        renderEmptyRow(body, "Backup छैन। नयाँ backup बनाउन 'Create backup' थिच्नुहोस्।", 4);
        return;
      }
      securityBackups.forEach((backup) => {
        const row = document.createElement("tr");
        addCell(row, backup.file);
        addCell(row, formatBytes(backup.sizeBytes));
        addCell(row, formatDateTime(backup.createdAt));
        const actions = document.createElement("div");
        actions.className = "row-actions";
        const download = actionButton("Download", "download-backup", backup.file);
        const del = actionButton("Delete", "delete-backup", backup.file, "delete");
        actions.append(download);
        // Restore is Super Admin only on the server; don't offer it to other roles.
        if (isSuperAdmin()) {
          actions.append(actionButton("Restore", "restore-backup", backup.file, "delete"));
        }
        actions.append(del);
        addCell(row, actions);
        body.append(row);
      });
    } catch (error) {
      renderEmptyRow(body, `Backups लोड भएन: ${readableError(error)}`, 4);
      return false;
    }
  }

  $("#create-backup").addEventListener("click", (event) => {
    event.preventDefault();
    return runBusy(event.currentTarget, async () => {
      showNotice($("#security-message"), "Backup बनाइँदैछ…");
      try {
        const result = await apiRequest("/security/backups", { method: "POST", body: JSON.stringify({}) });
        await loadBackups();
        showNotice($("#security-message"), `Backup सेभ भयो: ${result.item.file}`, true);
      } catch (error) {
        showNotice($("#security-message"), `Backup बन्न भएन: ${readableError(error)}`);
      }
    });
  });

  $("#backups-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const file = button.dataset.id;
    if (button.dataset.action === "download-backup") {
      await runBusy(button, async () => {
        try {
          await downloadFile(`/security/backups/${encodeURIComponent(file)}`, file);
        } catch (error) {
          showNotice($("#security-message"), `Download भएन: ${readableError(error)}`);
        }
      });
    } else if (button.dataset.action === "restore-backup") {
      // Typed confirmation: restore overwrites the entire live database.
      const typed = await askDialog({
        title: "Database restore",
        message: `"${file}" बाट database restore गर्ने? वर्तमान data मेटिनेछ र फिर्ता गर्न सकिँदैन।`,
        confirmLabel: "Restore गर्नुहोस्",
        tone: "danger",
        input: {
          label: "पुष्टि गर्न backup file को नाम टाइप गर्नुहोस्",
          hint: file,
          autocomplete: "off",
          validate: (value) => (value === file ? "" : "File को नाम ठ्याक्कै मिलेन।"),
        },
      });
      if (typed !== file) {
        showNotice($("#security-message"), "Restore रद्द गरियो।");
        return;
      }
      await runBusy(button, async () => {
        showNotice($("#security-message"), "Restore गरिँदैछ…");
        try {
          await apiRequest("/security/backups/restore", { method: "POST", body: JSON.stringify({ file }) });
          showNotice($("#security-message"), "Database restore भयो।", true);
          // Every module's data may have changed.
          await initializeDashboard();
        } catch (error) {
          showNotice($("#security-message"), /super admin|forbidden|permission/i.test(String(error?.message))
            ? "Restore भएन: Database restore Super Admin ले मात्र गर्न सक्छ।"
            : `Restore भएन: ${readableError(error)}`);
        }
      });
    } else if (button.dataset.action === "delete-backup") {
      if (!await confirmAction({
        title: "Backup मेटाउने",
        message: `"${file}" मेटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`,
        confirmLabel: "मेटाउनुहोस्",
        tone: "danger",
      })) return;
      await runBusy(button, async () => {
        try {
          await apiRequest(`/security/backups/${encodeURIComponent(file)}`, { method: "DELETE" });
          await loadBackups();
          showNotice($("#security-message"), "Backup मेटियो।", true);
        } catch (error) {
          showNotice($("#security-message"), `Backup मेट्न भएन: ${readableError(error)}`);
        }
      });
    }
  });

  async function loadActivitySecurity() {
    if (!can("security.manage")) return;
    showNotice($("#security-message"), "Activity & security लोड हुँदैछ…");
    const results = await Promise.all([
      loadSecurityOverview(),
      loadSecuritySessions(),
      loadLoginHistory(),
      loadActivityLog(),
      loadBackups(),
    ]);
    if (results.includes(false)) {
      showNotice($("#security-message"), "केही security data लोड भएन (अनुमति वा सर्भर त्रुटि)। तलका तालिका हेर्नुहोस्।");
    } else {
      showNotice($("#security-message"), "Activity & security ताजा छ।", true);
    }
  }

  const accountCategoryLabels = {
    public: "User",
    employer: "Employer",
    seller: "Seller",
    business_owner: "Business owner",
    staff: "Admin",
  };

  const accountsPager = createPager({
    after: tablePanelOf("#users-table-body"),
    label: "Accounts",
    load: () => loadAccounts(),
  });
  async function loadAccounts() {
    if (!can("users.manage")) return;
    const params = accountsPager.apply(new URLSearchParams({
      category: $("#users-category-filter").value,
      status: $("#users-status-filter").value,
      search: $("#users-search").value.trim(),
    }));
    showNotice($("#users-message"), "Accounts लोड हुँदैछन्…");
    const { signal } = startLoad("accounts");
    try {
      const response = await apiRequest(`/users?${params}`, { signal });
      // A mutation can empty the last page; step back instead of showing an empty page.
      if (accountsPager.update(response.pagination)) return loadAccounts();
      accountItems = response.items;
      renderAccounts();
      showNotice($("#users-message"), `${countLabel(response, "account")} भेटिए।`, true);
    } catch (error) {
      if (isAbort(error)) return;
      accountItems = [];
      renderAccounts();
      showNotice($("#users-message"), `Account management उपलब्ध भएन: ${readableError(error)}`);
    }
  }

  function renderAccounts() {
    const body = $("#users-table-body");
    body.replaceChildren();
    if (!accountItems.length) {
      renderEmptyRow(body, "यो filter मा account भेटिएन।", 5);
    }

    accountItems.forEach((account) => {
      const row = document.createElement("tr");
      addCell(row, `${account.full_name} · ${account.email || account.phone || "सम्पर्क विवरण छैन"}`);

      const typeCell = document.createElement("td");
      if (account.account_type === "business") {
        const select = document.createElement("select");
        select.className = "account-type-select";
        select.setAttribute("aria-label", `${account.full_name} को account प्रकार`);
        [
          ["employer", "Employer"],
          ["seller", "Seller"],
          ["business_owner", "Business owner"],
        ].forEach(([value, label]) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          option.selected = account.business_type === value;
          select.append(option);
        });
        const saveType = document.createElement("button");
        saveType.type = "button";
        saveType.className = "row-action";
        saveType.textContent = "सेभ";
        saveType.addEventListener("click", () => runBusy(saveType, async () => {
          try {
            await apiRequest(`/users/${account.id}/business-type`, {
              method: "PATCH",
              body: JSON.stringify({ businessType: select.value }),
            });
            notify("Account प्रकार सेभ भयो।");
            await loadAccounts();
          } catch (error) {
            showNotice($("#users-message"), readableError(error));
          }
        }));
        typeCell.append(select, saveType);
      } else {
        typeCell.textContent = accountCategoryLabels[account.account_type] || account.account_type;
      }
      row.append(typeCell);

      const statusCell = document.createElement("td");
      const statusBadge = document.createElement("span");
      statusBadge.className = `status-badge ${account.is_active ? "published" : "rejected"}`;
      statusBadge.textContent = account.is_active ? "Active" : "Blocked / Deactivated";
      statusCell.append(statusBadge);
      row.append(statusCell);

      addCell(row, formatDate(account.created_at));

      const actionsCell = document.createElement("td");
      const actions = document.createElement("div");
      actions.className = "row-actions";
      const resetPassword = document.createElement("button");
      resetPassword.type = "button";
      resetPassword.className = "row-action";
      resetPassword.textContent = "Password reset";
      resetPassword.addEventListener("click", async () => {
        const temporaryPassword = await askDialog({
          title: "Password reset",
          message: `${account.full_name} का लागि नयाँ अस्थायी password राख्नुहोस्। Reset पछि यो account का सबै session बन्द हुन्छन्।`,
          confirmLabel: "Password reset गर्नुहोस्",
          input: {
            label: "नयाँ अस्थायी password",
            type: "password",
            autocomplete: "new-password",
            // Matches the backend validator: 12+ characters and at most 72 UTF-8 bytes (bcrypt limit).
            minLength: 12,
            hint: "कम्तीमा १२ अक्षर; बढीमा ७२ bytes।",
            trim: false,
            validate: (value) => (value.length >= 12 && new TextEncoder().encode(value).length <= 72
              ? ""
              : "Password कम्तीमा १२ अक्षर र ७२ bytes भन्दा कम हुनुपर्छ।"),
          },
        });
        if (temporaryPassword === null) return;
        await runBusy(resetPassword, async () => {
          try {
            await apiRequest(`/users/${account.id}/password`, {
              method: "PATCH",
              body: JSON.stringify({ temporaryPassword }),
            });
            if (account.id === currentUser?.id) {
              endSession("Password reset भयो। नयाँ password प्रयोग गरेर फेरि लगइन गर्नुहोस्।");
              return;
            }
            showNotice($("#users-message"), "Password reset भयो र सबै session बन्द गरिए।", true);
          } catch (error) {
            showNotice($("#users-message"), readableError(error));
          }
        });
      });

      const toggleStatus = document.createElement("button");
      toggleStatus.type = "button";
      toggleStatus.className = `row-action ${account.is_active ? "delete" : ""}`.trim();
      toggleStatus.textContent = account.is_active ? "Block / Deactivate" : "Activate";
      toggleStatus.addEventListener("click", async () => {
        const nextStatus = !account.is_active;
        const isSelf = account.id === currentUser?.id;
        const confirmation = nextStatus
          ? `के ${account.full_name} को account सक्रिय गर्ने?`
          : `के ${account.full_name} को account block/deactivate गर्ने? यसले सबै login session बन्द गर्छ।${isSelf ? " यो तपाईंकै account हो — तपाईं तुरुन्त logout हुनुहुनेछ।" : ""}`;
        if (!await confirmAction({
          title: nextStatus ? "Account सक्रिय गर्ने" : "Account block / deactivate",
          message: confirmation,
          confirmLabel: nextStatus ? "Activate" : "Block / Deactivate",
          tone: nextStatus ? "default" : "danger",
        })) return;
        await runBusy(toggleStatus, async () => {
          try {
            await apiRequest(`/users/${account.id}/status`, {
              method: "PATCH",
              body: JSON.stringify({ isActive: nextStatus }),
            });
            if (isSelf && !nextStatus) {
              endSession("तपाईंको account deactivate गरियो।");
              return;
            }
            notify(nextStatus ? "Account सक्रिय गरियो।" : "Account block गरियो।");
            await loadAccounts();
          } catch (error) {
            showNotice($("#users-message"), readableError(error));
          }
        });
      });
      actions.append(resetPassword, toggleStatus);
      actionsCell.append(actions);
      row.append(actionsCell);
      body.append(row);
    });
  }

  $("#users-search").addEventListener("input", debounce(() => {
    accountsPager.reset();
    loadAccounts();
  }, 250));
  ["users-category-filter", "users-status-filter"].forEach((id) => {
    $(`#${id}`).addEventListener("change", () => {
      accountsPager.reset();
      loadAccounts();
    });
  });

  function addCell(row, value, className = "") {
    const cell = document.createElement("td");
    if (className) cell.className = className;
    if (value instanceof Node) cell.append(value);
    else cell.textContent = escapeText(value);
    row.append(cell);
    return cell;
  }

  function actionButton(label, action, id, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `row-action ${className}`.trim();
    button.textContent = label;
    button.dataset.action = action;
    button.dataset.id = id;
    return button;
  }

  const selectedNewsIds = new Set();
  let visibleNewsItems = [];

  function updateNewsBulkControls() {
    const canBulkDelete = isSuperAdmin();
    const header = $("#news-select-header");
    const buttons = [
      [$("#bulk-publish-news"), "Publish selected"],
      [$("#bulk-unpublish-news"), "Unpublish selected"],
      [$("#bulk-delete-news"), "Delete selected"],
    ];
    buttons.forEach(([button, label]) => {
      button.hidden = !canBulkDelete;
      button.disabled = !canBulkDelete || selectedNewsIds.size === 0;
      button.textContent = `${label} (${selectedNewsIds.size})`;
    });
    header.hidden = !canBulkDelete;
    const visibleIds = visibleNewsItems.map((item) => item.id);
    const selectedVisible = visibleIds.filter((id) => selectedNewsIds.has(id)).length;
    const selectAll = $("#select-all-news");
    selectAll.checked = visibleIds.length > 0 && selectedVisible === visibleIds.length;
    selectAll.indeterminate = selectedVisible > 0 && selectedVisible < visibleIds.length;
  }

  function renderNewsTable() {
    const body = $("#news-table-body");
    const search = $("#news-search").value.trim().toLocaleLowerCase();
    const selectedStatus = $("#news-status-filter").value;
    const filtered = newsItems.filter((item) => {
      const matchesSearch = [item.title, item.author, item.category].some((part) => String(part || "").toLocaleLowerCase().includes(search));
      return matchesSearch && (!selectedStatus || item.status === selectedStatus);
    });
    const canBulkDelete = isSuperAdmin();
    if (!canBulkDelete) selectedNewsIds.clear();
    visibleNewsItems = filtered;
    updateNewsBulkControls();
    body.replaceChildren();
    if (!filtered.length) {
      renderEmptyRow(body, newsItems.length ? `फिल्टरसँग मिल्ने समाचार भेटिएन।${search ? searchScopeNote : ""}` : "समाचार भेटिएन।", canBulkDelete ? 7 : 6);
      return;
    }
    const canPublish = can("news.publish");
    filtered.forEach((item) => {
      const row = document.createElement("tr");
      if (canBulkDelete) {
        const selection = document.createElement("input");
        selection.type = "checkbox";
        selection.dataset.newsSelection = item.id;
        selection.setAttribute("aria-label", `Select ${item.title} for bulk delete`);
        selection.checked = selectedNewsIds.has(item.id);
        addCell(row, selection);
      }
      const title = document.createElement("strong");
      title.className = "article-title";
      title.textContent = item.title;
      const meta = document.createElement("small");
      meta.className = "article-meta";
      meta.textContent = item.summary || "सारांश छैन";
      const titleBox = document.createElement("div");
      titleBox.append(title, meta);
      addCell(row, titleBox);
      addCell(row, `${item.category || "—"} · ${item.author || "लेखक छैन"}`);
      addCell(row, makeBadge(item.status));
      const tags = document.createElement("div");
      tags.className = "editorial-tags";
      [...(Array.isArray(item.tags) ? item.tags.slice(0, 3) : []), item.editorial_track, item.is_featured && "Featured", item.is_breaking && "Breaking", item.ai_generated && statusLabels[item.ai_review_status]].filter(Boolean).forEach((tag) => {
        const pill = document.createElement("span");
        pill.className = "pill";
        pill.textContent = tag;
        tags.append(pill);
      });
      addCell(row, tags);
      addCell(row, formatDate(item.updated_at));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Edit", "edit-news", item.id), actionButton("Delete", "delete-news", item.id, "delete"));
      // Publishing / unpublishing needs news.publish on the server.
      if (canPublish) {
        if (item.status !== "published") actions.append(actionButton("Publish", "publish-news", item.id));
        else actions.append(actionButton("Unpublish", "unpublish-news", item.id));
      }
      addCell(row, actions);
      body.append(row);
    });
  }

  const newsPager = createPager({
    after: tablePanelOf("#news-table-body"),
    label: "समाचार",
    load: () => loadNews(),
  });
  async function loadNews() {
    if (!can("news.edit")) return;
    selectedNewsIds.clear();
    showNotice($("#news-message"), "समाचार लोड हुँदैछ…");
    const params = newsPager.apply(new URLSearchParams());
    if ($("#news-status-filter").value) params.set("status", $("#news-status-filter").value);
    const { signal } = startLoad("news");
    try {
      const result = await apiRequest(`/content/news?${params}`, { signal });
      if (newsPager.update(result.pagination)) return loadNews();
      newsItems = result.items;
      renderNewsTable();
      showNotice($("#news-message"), countLabel(result, "समाचार"), true);
    } catch (error) {
      if (isAbort(error)) return;
      newsItems = [];
      renderNewsTable();
      showNotice($("#news-message"), `समाचार लोड भएन: ${readableError(error)}`);
    }
  }

  const newsForm = $("#article-form");
  const newsDialog = $("#article-dialog");
  let activeNewsCategories = [];
  let managedNewsCategories = [];
  let editingNewsCategoryId = null;
  function populateNewsCategorySelects() {
    document.querySelectorAll(
      '#article-form select[name="category"], #ai-ingest-form select[name="ai_category"]',
    ).forEach((select) => {
      const selected = select.value;
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "श्रेणी छान्नुहोस्";
      select.replaceChildren(placeholder);
      activeNewsCategories.forEach((category) => {
        const option = document.createElement("option");
        option.value = category.name;
        option.textContent = category.name;
        select.append(option);
      });
      select.value = activeNewsCategories.some((category) => category.name === selected) ? selected : "";
    });
    const categoryList = $("#news-categories");
    categoryList.replaceChildren();
    activeNewsCategories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category.name;
      categoryList.append(option);
    });
  }
  async function loadNewsCategories() {
    try {
      const result = await apiRequest("/search/news/categories");
      activeNewsCategories = Array.isArray(result.items) ? result.items : [];
      populateNewsCategorySelects();
    } catch (error) {
      showNotice(
        isSuperAdmin() ? $("#news-categories-message") : $("#news-message"),
        `समाचार श्रेणीहरू लोड भएनन्: ${readableError(error)}`,
      );
    }
  }
  const newsImageFile = newsForm.elements.image_file;
  const newsImageUrl = newsForm.elements.image_url;
  const newsImagePreview = $("#news-image-preview");
  const newsImagePreviewImage = $("#news-image-preview-image");
  let newsImagePreviewObjectUrl = null;
  function showNewsImagePreview(url, isObjectUrl = false) {
    if (newsImagePreviewObjectUrl) {
      URL.revokeObjectURL(newsImagePreviewObjectUrl);
      newsImagePreviewObjectUrl = null;
    }
    newsImagePreviewImage.removeAttribute("src");
    const previewUrl = safeUrl(url);
    newsImagePreview.hidden = !previewUrl;
    if (!previewUrl) return;
    newsImagePreviewImage.src = previewUrl;
    if (isObjectUrl) newsImagePreviewObjectUrl = url;
  }
  newsDialog.addEventListener("close", () => showNewsImagePreview(""));
  function clearNewsForm() {
    newsForm.reset();
    showNewsImagePreview("");
    newsForm.elements.status.value = "draft";
    newsForm.elements.editorial_track.value = "latest";
    newsForm.elements.ai_review_status.value = "unreviewed";
    editingNewsId = null;
    showNotice($("#article-form-message"), "");
  }
  function setNewsForm(item = null) {
    clearNewsForm();
    editingNewsId = item?.id || null;
    $("#article-dialog-title").textContent = item ? "समाचार सम्पादन" : "नयाँ समाचार";
    if (item?.category && !activeNewsCategories.some((category) => category.name === item.category)) {
      const inactiveOption = document.createElement("option");
      inactiveOption.value = item.category;
      inactiveOption.textContent = `${item.category} (inactive)`;
      newsForm.elements.category.append(inactiveOption);
    }
    Object.entries({
      title: item?.title,
      category: item?.category,
      author: item?.author,
      source: item?.source,
      summary: item?.summary,
      body: item?.body,
      image_url: item?.image_url,
      video_url: item?.video_url,
      seo_title: item?.seo_title,
      seo_description: item?.seo_description,
      tags: Array.isArray(item?.tags) ? item.tags.join(", ") : "",
      status: item?.status || "draft",
      editorial_track: item?.editorial_track || "latest",
      ai_review_status: item?.ai_review_status || "unreviewed",
    }).forEach(([name, value]) => {
      if (value != null) newsForm.elements[name].value = value;
    });
    showNewsImagePreview(newsImageUrl.value);
    newsForm.elements.is_featured.checked = Boolean(item?.is_featured);
    newsForm.elements.is_breaking.checked = Boolean(item?.is_breaking);
    newsForm.elements.ai_generated.checked = Boolean(item?.ai_generated);
    if (item?.scheduled_at) newsForm.elements.scheduled_at.value = toDateTimeInputValue(item.scheduled_at);
    // Without news.publish / news.review the server rejects a new live status or review verdict;
    // keep the article's current value selectable so an unchanged save still works.
    const currentStatus = newsForm.elements.status.value;
    [...newsForm.elements.status.options].forEach((option) => {
      option.disabled = !can("news.publish") && !["draft", "pending", currentStatus].includes(option.value);
    });
    const currentReview = newsForm.elements.ai_review_status.value;
    [...newsForm.elements.ai_review_status.options].forEach((option) => {
      option.disabled = !can("news.review") && !["unreviewed", currentReview].includes(option.value);
    });
    newsDialog.showModal();
  }

  $("#new-article-button").addEventListener("click", () => setNewsForm());
  $("#close-article-dialog").addEventListener("click", () => newsDialog.close());
  $("#cancel-article").addEventListener("click", () => newsDialog.close());
  newsImageFile.addEventListener("change", () => {
    const file = newsImageFile.files[0];
    if (!file) {
      showNewsImagePreview(newsImageUrl.value);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      newsImageFile.value = "";
      showNewsImagePreview(newsImageUrl.value);
      showNotice($("#article-form-message"), "JPG, PNG वा WebP तस्बिर मात्र अपलोड गर्न सकिन्छ।");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      newsImageFile.value = "";
      showNewsImagePreview(newsImageUrl.value);
      showNotice($("#article-form-message"), "तस्बिरको आकार १० MB भन्दा कम हुनुपर्छ।");
      return;
    }
    newsImageUrl.value = "";
    showNewsImagePreview(URL.createObjectURL(file), true);
  });
  newsImageUrl.addEventListener("input", () => {
    if (!newsImageFile.files[0]) showNewsImagePreview(newsImageUrl.value.trim());
  });
  $("#remove-news-image").addEventListener("click", () => {
    newsImageFile.value = "";
    newsImageUrl.value = "";
    showNewsImagePreview("");
  });
  newsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(newsForm);
    const blankToNull = (key) => String(form.get(key) || "").trim() || null;
    const scheduledLocal = String(form.get("scheduled_at") || "");
    const payload = {
      title: String(form.get("title") || "").trim(),
      category: String(form.get("category") || "").trim(),
      author: blankToNull("author"),
      source: blankToNull("source"),
      summary: String(form.get("summary") || "").trim(),
      body: String(form.get("body") || "").trim(),
      image_url: blankToNull("image_url"),
      video_url: blankToNull("video_url"),
      seo_title: blankToNull("seo_title"),
      seo_description: blankToNull("seo_description"),
      tags: String(form.get("tags") || "").split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 20),
      status: String(form.get("status")),
      editorial_track: String(form.get("editorial_track")),
      scheduled_at: scheduledLocal ? new Date(scheduledLocal).toISOString() : null,
      is_featured: newsForm.elements.is_featured.checked,
      is_breaking: newsForm.elements.is_breaking.checked,
      ai_generated: newsForm.elements.ai_generated.checked,
      ai_review_status: String(form.get("ai_review_status")),
    };
    const imageFile = newsImageFile.files[0];
    if (payload.status === "scheduled" && !payload.scheduled_at) {
      showNotice($("#article-form-message"), "Scheduled status का लागि प्रकाशन समय छान्नुहोस्।");
      return;
    }
    // The backend demands news.publish / news.review whenever status / an approved review is in the body,
    // so leave unchanged values out on edit; otherwise writers without those permissions can never save.
    const original = editingNewsId ? newsItems.find((news) => news.id === editingNewsId) : null;
    if (original && payload.status === original.status) delete payload.status;
    if (original && payload.ai_review_status === (original.ai_review_status || "unreviewed")) delete payload.ai_review_status;
    await runBusy(newsForm, async () => {
      try {
        if (imageFile) {
          showNotice($("#article-form-message"), "तस्बिर अपलोड हुँदैछ…");
          const uploadForm = new FormData();
          uploadForm.append("file", imageFile);
          const uploadedImage = await apiRequest("/files/news", { method: "POST", body: uploadForm });
          if (!uploadedImage.url) throw new Error("Uploaded image URL was not returned by the server");
          payload.image_url = uploadedImage.url;
          // Keep the uploaded URL so a retry after a failed save does not upload the file again.
          newsImageFile.value = "";
          newsImageUrl.value = uploadedImage.url;
        }
        showNotice($("#article-form-message"), "सेभ हुँदैछ…");
        const path = editingNewsId ? `/content/news/${editingNewsId}` : "/content/news";
        const result = await apiRequest(path, { method: editingNewsId ? "PUT" : "POST", body: JSON.stringify(payload) });
        // A retry after a partial failure must update the created article, not create a duplicate.
        if (!editingNewsId && result?.item?.id) editingNewsId = result.item.id;
        newsDialog.close();
        notify("समाचार सेभ भयो।");
        await Promise.all([loadNews(), loadOverview()]);
      } catch (error) {
        showNotice($("#article-form-message"), readableError(error));
      }
    });
  });

  const newsCategoryDialog = $("#news-category-dialog");
  const newsCategoryForm = $("#news-category-form");
  const newsCategoriesBody = $("#news-categories-table-body");
  function renderNewsCategories() {
    newsCategoriesBody.replaceChildren();
    if (!managedNewsCategories.length) {
      renderEmptyRow(newsCategoriesBody, "कुनै category छैन। नयाँ Category बाट थप्नुहोस्।", 5);
      return;
    }
    managedNewsCategories.forEach((category) => {
      const row = document.createElement("tr");
      addCell(row, category.name);
      addCell(row, category.name_en || "—");
      addCell(row, String(category.sort_order));
      const status = document.createElement("span");
      status.className = `status-badge ${category.is_active ? "published" : "rejected"}`;
      status.textContent = category.is_active ? "सक्रिय" : "निष्क्रिय";
      addCell(row, status);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(
        actionButton("Edit", "edit-news-category", category.id),
        actionButton(category.is_active ? "Deactivate" : "Activate", "toggle-news-category", category.id),
      );
      addCell(row, actions);
      newsCategoriesBody.append(row);
    });
  }
  async function loadManagedNewsCategories() {
    if (!isSuperAdmin()) return;
    showNotice($("#news-categories-message"), "श्रेणीहरू लोड हुँदैछन्…");
    try {
      const result = await apiRequest("/news-pipeline/categories");
      managedNewsCategories = Array.isArray(result.items) ? result.items : [];
      renderNewsCategories();
      showNotice($("#news-categories-message"), `${managedNewsCategories.length} वटा category`, true);
    } catch (error) {
      managedNewsCategories = [];
      renderNewsCategories();
      showNotice($("#news-categories-message"), `श्रेणीहरू लोड भएनन्: ${readableError(error)}`);
    }
  }
  function setNewsCategoryForm(category = null) {
    newsCategoryForm.reset();
    editingNewsCategoryId = category?.id || null;
    $("#news-category-dialog-title").textContent = category ? "Category सम्पादन" : "नयाँ Category";
    newsCategoryForm.elements.name.value = category?.name || "";
    newsCategoryForm.elements.name_en.value = category?.name_en || "";
    newsCategoryForm.elements.sort_order.value = String(category?.sort_order ?? managedNewsCategories.length + 1);
    showNotice($("#news-category-form-message"), "");
    newsCategoryDialog.showModal();
  }
  $("#new-news-category").addEventListener("click", () => setNewsCategoryForm());
  newsCategoriesBody.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const category = managedNewsCategories.find((item) => item.id === button.dataset.id);
    if (!category) return;
    if (button.dataset.action === "edit-news-category") {
      setNewsCategoryForm(category);
      return;
    }
    if (button.dataset.action === "toggle-news-category") {
      const isActive = !category.is_active;
      if (!await confirmAction({
        title: isActive ? "Activate category" : "Deactivate category",
        message: `${isActive ? "Activate" : "Deactivate"} "${category.name}"?`,
        confirmLabel: isActive ? "Activate" : "Deactivate",
        tone: isActive ? "default" : "danger",
      })) return;
      try {
        await apiRequest(`/news-pipeline/categories/${category.id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: isActive }),
        });
        await Promise.all([loadNewsCategories(), loadManagedNewsCategories()]);
      } catch (error) {
        showNotice($("#news-categories-message"), readableError(error));
      }
    }
  });
  newsCategoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      name: newsCategoryForm.elements.name.value.trim(),
      name_en: newsCategoryForm.elements.name_en.value.trim() || null,
      sort_order: Number(newsCategoryForm.elements.sort_order.value),
    };
    try {
      showNotice($("#news-category-form-message"), "सेभ हुँदैछ…");
      await apiRequest(
        editingNewsCategoryId ? `/news-pipeline/categories/${editingNewsCategoryId}` : "/news-pipeline/categories",
        {
          method: editingNewsCategoryId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      );
      newsCategoryDialog.close();
      notify("समाचार category सेभ भयो।");
      await Promise.all([loadNewsCategories(), loadManagedNewsCategories()]);
    } catch (error) {
      showNotice($("#news-category-form-message"), readableError(error));
    }
  });

  $("#news-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const item = newsItems.find((news) => news.id === button.dataset.id);
    if (!item) return;
    if (button.dataset.action === "edit-news") {
      setNewsForm(item);
      return;
    }
    if (button.dataset.action === "delete-news") {
      if (!await confirmAction({
        title: "समाचार हटाउने",
        message: `"${item.title}" हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`,
        confirmLabel: "हटाउनुहोस्",
        tone: "danger",
      })) return;
      await runBusy(button, async () => {
        try {
          await apiRequest(`/content/news/${item.id}`, { method: "DELETE" });
          notify("समाचार हटाइयो।");
          await Promise.all([loadNews(), loadOverview()]);
        } catch (error) {
          showNotice($("#news-message"), readableError(error));
        }
      });
      return;
    }
    const status = button.dataset.action === "publish-news" ? "published" : "draft";
    if (status === "draft" && !await confirmAction({
      title: "Unpublish",
      message: `"${item.title}" लाई website बाट हटाएर draft बनाउने?`,
      confirmLabel: "Unpublish गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/content/news/${item.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
        notify(status === "published" ? "समाचार प्रकाशित भयो।" : "समाचार unpublish भयो।");
        await Promise.all([loadNews(), loadOverview()]);
      } catch (error) {
        showNotice($("#news-message"), readableError(error));
      }
    });
  });
  $("#news-search").addEventListener("input", debounce(() => {
    selectedNewsIds.clear();
    renderNewsTable();
  }, 150));
  // Status is filtered on the server so it covers every page, not just the loaded one.
  $("#news-status-filter").addEventListener("change", () => {
    selectedNewsIds.clear();
    newsPager.reset();
    loadNews();
  });
  $("#select-all-news").addEventListener("change", () => {
    visibleNewsItems.forEach((item) => {
      if ($("#select-all-news").checked) selectedNewsIds.add(item.id);
      else selectedNewsIds.delete(item.id);
    });
    renderNewsTable();
  });
  $("#news-table-body").addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[data-news-selection]");
    if (!checkbox) return;
    if (checkbox.checked) selectedNewsIds.add(checkbox.dataset.newsSelection);
    else selectedNewsIds.delete(checkbox.dataset.newsSelection);
    updateNewsBulkControls();
  });
  async function bulkSetNewsStatus(button, status) {
    if (!isSuperAdmin() || selectedNewsIds.size === 0) return;
    const ids = [...selectedNewsIds];
    const publishing = status === "published";
    if (!await confirmAction({
      title: publishing ? "Publish selected news" : "Unpublish selected news",
      message: publishing
        ? `Publish ${ids.length} selected news article(s) now? They will be visible on the public website.`
        : `Unpublish ${ids.length} selected news article(s)? They will be removed from the public website and kept as drafts.`,
      confirmLabel: publishing ? `Publish ${ids.length} article(s)` : `Unpublish ${ids.length} article(s)`,
      tone: publishing ? "default" : "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        const result = await apiRequest("/content/news/bulk-status", {
          method: "PATCH",
          body: JSON.stringify({ ids, status }),
        });
        selectedNewsIds.clear();
        notify(`${result.updatedCount} news article(s) ${publishing ? "published" : "unpublished"}.`);
        await Promise.all([loadNews(), loadOverview()]);
      } catch (error) {
        showNotice($("#news-message"), readableError(error));
      }
    });
    updateNewsBulkControls();
  }
  $("#bulk-publish-news").addEventListener("click", (event) => {
    bulkSetNewsStatus(event.currentTarget, "published");
  });
  $("#bulk-unpublish-news").addEventListener("click", (event) => {
    bulkSetNewsStatus(event.currentTarget, "draft");
  });
  $("#bulk-delete-news").addEventListener("click", async (event) => {
    if (!isSuperAdmin() || selectedNewsIds.size === 0) return;
    const ids = [...selectedNewsIds];
    if (!await confirmAction({
      title: "Delete selected news",
      message: `Permanently delete ${ids.length} selected news article(s)? Published articles will be removed from the website. This cannot be undone.`,
      confirmLabel: `Delete ${ids.length} article(s)`,
      tone: "danger",
    })) return;
    await runBusy(event.currentTarget, async () => {
      try {
        const result = await apiRequest("/content/news/bulk", {
          method: "DELETE",
          body: JSON.stringify({ ids }),
        });
        selectedNewsIds.clear();
        notify(`${result.deletedCount} news article(s) deleted.`);
        await Promise.all([loadNews(), loadOverview()]);
      } catch (error) {
        showNotice($("#news-message"), readableError(error));
      }
    });
    updateNewsBulkControls();
  });

  const recordDialog = $("#record-dialog");
  const recordForm = $("#record-form");
  const recordFields = $("#record-form-fields");
  const recordFieldDefinitions = {
    directory: [
      ["business_name", "Business name", "text", true],
      ["category", "Category", "text", true],
      ["description", "Description", "textarea"],
      ["city", "City", "text"],
      ["province", "Province", "text"],
      ["phone", "Phone", "tel"],
      ["email", "Email", "email"],
      ["website", "Website", "url"],
      ["status", "Status", "select", true, ["pending", "published", "rejected"]],
    ],
    jobs: [
      ["title", "Vacancy title", "text", true],
      ["company_name", "Company", "text", true],
      ["category", "Category", "text", true],
      ["education", "Education", "text"],
      ["location", "Location", "text"],
      ["employment_type", "Employment type", "text"],
      ["experience_level", "Experience level", "text"],
      ["salary_text", "Salary details", "text"],
      ["salary_min", "Minimum salary", "number"],
      ["salary_max", "Maximum salary", "number"],
      ["salary_negotiable", "Salary negotiable", "checkbox"],
      ["contact_name", "Contact name", "text"],
      ["contact_email", "Contact email", "email"],
      ["contact_phone", "Contact phone", "tel"],
      ["application_url", "Application URL", "url"],
      ["application_method", "How to apply", "text"],
      ["closes_at", "Closing date", "date"],
      ["description", "Description", "textarea"],
      ["requirements", "Requirements", "textarea"],
      ["status", "Status", "select", true, ["pending", "published", "rejected", "closed"]],
      ["is_featured", "Featured vacancy", "checkbox"],
    ],
    marketplace: [
      ["title", "Listing title", "text", true],
      ["category", "Category", "text", true],
      ["location", "Location", "text"],
      ["condition", "Condition", "text"],
      ["price", "Price", "number"],
      ["price_negotiable", "Price negotiable", "checkbox"],
      ["seller_name", "Seller", "text", true],
      ["seller_phone", "Seller phone", "tel"],
      ["seller_email", "Seller email", "email"],
      ["whatsapp", "WhatsApp", "tel"],
      ["expires_at", "Expiry date", "date"],
      ["description", "Description", "textarea"],
      ["status", "Status", "select", true, ["pending", "published", "rejected", "sold"]],
    ],
  };

  function renderRecordFields(module, item) {
    recordFields.replaceChildren();
    recordFieldDefinitions[module].forEach(([name, label, type, required, options]) => {
      const wrapper = document.createElement("label");
      if (type === "checkbox") wrapper.classList.add("form-checkbox-field");
      wrapper.textContent = required ? `${label} *` : label;
      let input;
      if (type === "textarea") {
        input = document.createElement("textarea");
        input.rows = 3;
      } else if (type === "select") {
        input = document.createElement("select");
        options.forEach((option) => {
          const choice = document.createElement("option");
          choice.value = option;
          choice.textContent = statusLabels[option] || option;
          input.append(choice);
        });
      } else {
        input = document.createElement("input");
        input.type = type;
        if (type === "number") {
          input.min = "0";
          input.step = "0.01";
        }
      }
      input.name = name;
      if (required) input.required = true;
      if (type === "checkbox") input.checked = Boolean(item[name]);
      // closes_at may arrive as an ISO timestamp; <input type="date"> needs YYYY-MM-DD or it silently blanks.
      else if (type === "date") input.value = toDateInputValue(item[name]);
      else if (item[name] != null) input.value = item[name];
      wrapper.append(input);
      recordFields.append(wrapper);
    });
  }

  function openRecordEditor(module, item = null) {
    const creating = !item;
    const details = {
      directory: ["BUSINESS DIRECTORY", "Business listing"],
      jobs: ["EMPLOYMENT DESK", "Vacancy"],
      marketplace: ["MARKETPLACE DESK", "Listing"],
    }[module];
    editingRecord = { module, id: item?.id || null, creating };
    $("#record-dialog-eyebrow").textContent = details[0];
    $("#record-dialog-title").textContent = creating ? `${details[1]} थप्नुहोस्` : `${details[1]} सम्पादन`;
    showNotice($("#record-form-message"), "");
    renderRecordFields(module, item || {});
    recordDialog.showModal();
  }

  $("#new-directory-button").addEventListener("click", () => openRecordEditor("directory"));
  $("#new-job-button").addEventListener("click", () => openRecordEditor("jobs"));
  $("#new-marketplace-button").addEventListener("click", () => openRecordEditor("marketplace"));
  $("#close-record-dialog").addEventListener("click", () => recordDialog.close());
  $("#cancel-record").addEventListener("click", () => recordDialog.close());
  recordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingRecord) return;
    const fields = recordFieldDefinitions[editingRecord.module];
    const payload = {};
    fields.forEach(([name, , type]) => {
      const input = recordForm.elements[name];
      const value = type === "checkbox" ? "" : input.value.trim();
      if (type === "checkbox") payload[name] = input.checked;
      // description/requirements are non-nullable strings in the content validator: send "" not null.
      else if (type === "textarea") payload[name] = value;
      // A null price is coerced to 0 by the backend, so omit a blank number instead of zeroing it.
      else if (type === "number") { if (value) payload[name] = Number(value); }
      else payload[name] = value || null;
    });
    const { module, id, creating } = editingRecord;
    showNotice($("#record-form-message"), "सेभ हुँदैछ…");
    await runBusy(recordForm, async () => {
      try {
        await apiRequest(creating ? `/content/${module}` : `/content/${module}/${id}`, {
          method: creating ? "POST" : "PUT",
          body: JSON.stringify(payload),
        });
        recordDialog.close();
        notify(creating ? "रेकर्ड थपियो।" : "रेकर्ड सेभ भयो।");
        const reloadModule = module === "directory" ? loadDirectoryListings : () => loadContentModule(module);
        await Promise.all([reloadModule(), loadOverview()]);
      } catch (error) {
        showNotice($("#record-form-message"), readableError(error));
      }
    });
  });

  function renderManagedContent(module) {
    const rows = module === "jobs" ? jobItems : marketplaceItems;
    const prefix = module === "jobs" ? "jobs" : "marketplace";
    const body = $(`#${prefix}-table-body`);
    const search = $(`#${prefix}-search`).value.trim().toLocaleLowerCase();
    const status = $(`#${prefix}-status-filter`).value;
    const filtered = rows.filter((item) => {
      const fields = module === "jobs"
        ? [item.title, item.company_name, item.category, item.location]
        : [item.title, item.category, item.location, item.seller_name];
      return fields.some((part) => String(part || "").toLocaleLowerCase().includes(search))
        && (!status || item.status === status);
    });
    body.replaceChildren();
    if (!filtered.length) {
      renderEmptyRow(body, rows.length ? `खोज/फिल्टरसँग मिल्ने रेकर्ड छैन।${search ? searchScopeNote : ""}` : "रेकर्ड भेटिएन।", module === "jobs" ? 5 : 6);
      return;
    }
    filtered.forEach((item) => {
      const row = document.createElement("tr");
      const title = document.createElement("div");
      const titleText = document.createElement("strong");
      titleText.className = "article-title";
      titleText.textContent = item.title;
      title.append(titleText);
      if (item.is_featured) {
        const tag = document.createElement("small");
        tag.className = "article-meta";
        tag.innerHTML = `${iconMarkup("star")} Featured`;
        title.append(tag);
      }
      addCell(row, title);
      if (module === "jobs") {
        addCell(row, `${item.company_name} · ${item.category}`);
        addCell(row, item.location || "—");
      } else {
        addCell(row, item.category || "—");
        addCell(row, item.location || "—");
        addCell(row, item.seller_name || "—");
      }
      const statusBadge = makeBadge(item.status);
      if (module === "marketplace" && item.status === "published") statusBadge.textContent = "Available";
      if (module === "jobs" && item.status === "published") statusBadge.textContent = "Open";
      addCell(row, statusBadge);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Edit", `edit-${module}`, item.id));
      if (item.status === "pending") {
        actions.append(actionButton("Approve", `approve-${module}`, item.id));
        actions.append(actionButton("Reject", `reject-${module}`, item.id, "delete"));
      } else if (module === "jobs" && item.status === "published") {
        actions.append(actionButton("Close", "close-job", item.id));
      } else if (module === "marketplace" && item.status === "published") {
        actions.append(actionButton("Sold", "sold-listing", item.id));
      } else if (module === "marketplace" && item.status === "sold") {
        actions.append(actionButton("Available", "available-listing", item.id));
      }
      if (module === "marketplace") actions.append(actionButton("Remove", "delete-marketplace", item.id, "delete"));
      addCell(row, actions);
      body.append(row);
    });
  }

  const contentModulePermission = { jobs: "jobs.moderate", marketplace: "buysell.moderate" };
  const contentPagers = {
    jobs: createPager({ after: tablePanelOf("#jobs-table-body"), label: "Vacancies", load: () => loadContentModule("jobs") }),
    marketplace: createPager({ after: tablePanelOf("#marketplace-table-body"), label: "Buy & Sell listings", load: () => loadContentModule("marketplace") }),
  };
  async function loadContentModule(module) {
    if (!can(contentModulePermission[module])) return;
    const message = $(`#${module === "jobs" ? "jobs" : "marketplace"}-message`);
    showNotice(message, "रेकर्ड लोड हुँदैछ…");
    const pager = contentPagers[module];
    const params = pager.apply(new URLSearchParams());
    const status = $(`#${module}-status-filter`).value;
    if (status) params.set("status", status);
    const { signal } = startLoad(`content-${module}`);
    try {
      const result = await apiRequest(`/content/${module}?${params}`, { signal });
      if (pager.update(result.pagination)) return loadContentModule(module);
      if (module === "jobs") jobItems = result.items;
      else marketplaceItems = result.items;
      renderManagedContent(module);
      showNotice(message, countLabel(result, "रेकर्ड"), true);
    } catch (error) {
      if (isAbort(error)) return;
      if (module === "jobs") jobItems = [];
      else marketplaceItems = [];
      renderManagedContent(module);
      showNotice(message, `रेकर्ड लोड भएन: ${readableError(error)}`);
    }
  }

  function renderDirectoryListings() {
    const body = $("#directory-table-body");
    const search = $("#directory-search").value.trim().toLocaleLowerCase();
    const status = $("#directory-status-filter").value;
    const filtered = directoryItems.filter((item) => {
      const fields = [item.reference_code, item.business_name, item.category, item.city, item.province, item.phone, item.email, item.description];
      return fields.some((part) => String(part || "").toLocaleLowerCase().includes(search))
        && (!status || item.status === status);
    });
    body.replaceChildren();
    if (!filtered.length) {
      renderEmptyRow(body, directoryItems.length ? `खोज/फिल्टरसँग मिल्ने listing भेटिएन।${search ? searchScopeNote : ""}` : "Business listing उपलब्ध छैन।", 7);
      return;
    }
    filtered.forEach((item) => {
      const row = document.createElement("tr");
      const nameWrap = document.createElement("div");
      const nameLine = document.createElement("span");
      nameLine.textContent = item.business_name;
      nameWrap.append(nameLine);
      if (item.reference_code) {
        const refLine = document.createElement("small");
        refLine.className = "cell-meta";
        refLine.textContent = item.reference_code;
        refLine.title = "Listing reference";
        nameWrap.append(refLine);
      }
      addCell(row, nameWrap);
      addCell(row, item.category);
      addCell(row, [item.city, item.province].filter(Boolean).join(", ") || "—");
      addCell(row, [item.phone, item.email].filter(Boolean).join(" / ") || item.website || "—");
      const profile = document.createElement("details");
      const profileSummary = document.createElement("summary");
      profileSummary.textContent = item.is_premium_listing ? "Premium प्रोफाइल हेर्नुहोस्" : "विवरण हेर्नुहोस्";
      const profileDetails = document.createElement("div");
      const products = Array.isArray(item.products_services) ? item.products_services : [];
      const socialLinks = item.social_links && typeof item.social_links === "object"
        ? Object.entries(item.social_links).map(([platform, url]) => `${platform}: ${url}`).join(", ")
        : "";
      [
        ["Listing reference", item.reference_code],
        ["विवरण", item.description],
        ["Premium expiry", item.premium_expires_at ? formatDate(item.premium_expires_at) : "Free / active premium expiry छैन"],
        ["ट्यागलाइन", item.tagline],
        ["दर्ता नम्बर", item.registration_number],
        ["स्थापना वर्ष", item.established_year],
        ["भुक्तानी विधि", item.wallet_payment_method],
        ["Wallet transaction ref", item.wallet_payment_reference],
        ["आन्तरिक payment ref", item.payment_ref],
        ["भुक्तानी रकम", Number(item.payment_amount) > 0 ? formatAmount(item.payment_amount) : "शुल्क तोक्न बाँकी"],
        ["भुक्तानी सन्दर्भ", item.payment_reference],
        ["विशेषता", Array.isArray(item.highlights) ? item.highlights.join(", ") : ""],
        ["काम गर्ने समय", item.working_hours],
        ["सेवा/उत्पादन", products.filter(Boolean).map((product) => `${product.name || "—"}${product.description ? `: ${product.description}` : ""}${product.price ? ` (${product.price})` : ""}`).join("; ")],
        ["फोन / इमेल", [item.phone, item.secondary_phone, item.email].filter(Boolean).join(" / ")],
        ["वेबसाइट", item.website],
        ["ठेगाना", item.physical_address || [item.city, item.province].filter(Boolean).join(", ")],
        ["Social links", socialLinks],
        ["प्रमोशनल भिडियो", item.promotional_video_url],
      ].forEach(([label, value]) => {
        if (!value) return;
        const line = document.createElement("p");
        line.textContent = `${label}: ${value}`;
        profileDetails.append(line);
      });
      [item.logo_url, item.cover_image_url, ...(Array.isArray(item.gallery_images) ? item.gallery_images : []),
        ...products.map((product) => product?.image_url)].map(safeUrl).filter(Boolean).forEach((url) => {
        const image = document.createElement("img");
        image.src = url;
        image.alt = `${item.business_name} image`;
        image.loading = "lazy";
        image.width = 120;
        profileDetails.append(image);
      });
      profile.append(profileSummary, profileDetails);
      addCell(row, profile);
      addCell(row, makeBadge(item.status));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      if (item.status === "pending" || item.status === "rejected") {
        const approveButton = actionButton("Approve & Publish", "approve-directory", item.id);
        const paymentVerified = item.payment_status === "success" && Number(item.payment_amount) > 0;
        approveButton.disabled = item.is_premium_listing && !paymentVerified;
        if (approveButton.disabled) approveButton.title = "पहिले Payment records मा wallet payment verify गर्नुहोस्।";
        actions.append(approveButton);
      }
      if (item.is_premium_listing) {
        const paymentState = document.createElement("small");
        paymentState.className = "article-meta";
        paymentState.textContent = `${item.payment_status === "success" ? "Payment verified" : "Wallet payment review pending"} · ${item.premium_expires_at ? `Expiry ${formatDate(item.premium_expires_at)}` : "expiry छैन"}`;
        actions.append(paymentState);
      } else if (item.status === "published") {
        const freeState = document.createElement("small");
        freeState.className = "article-meta";
        freeState.textContent = "Free listing";
        actions.append(freeState);
      }
      if (item.status === "pending") {
        actions.append(actionButton("Reject", "reject-directory", item.id, "delete"));
      }
      addCell(row, actions);
      body.append(row);
    });
  }

  const directoryPager = createPager({
    after: tablePanelOf("#directory-table-body"),
    label: "Business listings",
    load: () => loadDirectoryListings(),
  });
  async function loadDirectoryListings() {
    if (!can("directory.moderate")) return;
    showNotice($("#directory-message"), "Business listings लोड हुँदैछन्…");
    const params = directoryPager.apply(new URLSearchParams());
    if ($("#directory-status-filter").value) params.set("status", $("#directory-status-filter").value);
    const { signal } = startLoad("directory");
    try {
      const result = await apiRequest(`/content/directory?${params}`, { signal });
      if (directoryPager.update(result.pagination)) return loadDirectoryListings();
      directoryItems = result.items;
      renderDirectoryListings();
      showNotice($("#directory-message"), countLabel(result, "business listing"), true);
    } catch (error) {
      if (isAbort(error)) return;
      directoryItems = [];
      renderDirectoryListings();
      showNotice($("#directory-message"), `Business listings लोड भएन: ${readableError(error)}`);
    }
  }

  $("#directory-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const item = directoryItems.find((entry) => entry.id === button.dataset.id);
    if (!item) return;
    const status = button.dataset.action === "approve-directory" ? "published" : "rejected";
    if (status === "rejected" && !await confirmAction({
      title: "Listing reject",
      message: `"${item.business_name}" listing reject गर्ने? व्यवसायलाई email सूचना जान सक्छ।`,
      confirmLabel: "Reject गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await apiRequest(`/content/directory/${item.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status }),
        });
        notify(status === "published" ? "Listing प्रकाशित भयो।" : "Listing reject गरियो।");
        await Promise.all([loadDirectoryListings(), loadOverview()]);
      } catch (error) {
        showNotice($("#directory-message"), `Listing update भएन: ${readableError(error)}`);
      }
    });
  });
  $("#directory-search").addEventListener("input", debounce(renderDirectoryListings, 150));
  $("#directory-status-filter").addEventListener("change", () => {
    directoryPager.reset();
    loadDirectoryListings();
  });

  async function updateManagedContent(module, id, payload) {
    await apiRequest(`/content/${module}/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
    await Promise.all([loadContentModule(module), loadOverview()]);
  }

  document.body.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const module = action.includes("jobs") || action === "close-job" ? "jobs"
      : action.includes("marketplace") || action === "sold-listing" || action === "available-listing" ? "marketplace" : null;
    if (!module) return;
    const items = module === "jobs" ? jobItems : marketplaceItems;
    const item = items.find((entry) => entry.id === button.dataset.id);
    if (!item) return;
    if (action === `edit-${module}`) {
      openRecordEditor(module, item);
      return;
    }
    if (action === "delete-marketplace") {
      if (!await confirmAction({
        title: "Listing हटाउने",
        message: `"${item.title}" हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`,
        confirmLabel: "हटाउनुहोस्",
        tone: "danger",
      })) return;
      await runBusy(button, async () => {
        try {
          await apiRequest(`/content/marketplace/${item.id}`, { method: "DELETE" });
          notify("Listing हटाइयो।");
          await Promise.all([loadContentModule("marketplace"), loadOverview()]);
        } catch (error) {
          showNotice($("#marketplace-message"), readableError(error));
        }
      });
      return;
    }
    const status = action.startsWith("approve-") ? "published"
      : action.startsWith("reject-") ? "rejected"
        : action === "close-job" ? "closed"
          : action === "sold-listing" ? "sold"
            : action === "available-listing" ? "published" : null;
    if (!status) return;
    if ((status === "rejected" || status === "closed") && !await confirmAction({
      title: status === "rejected" ? "Reject" : "Vacancy बन्द",
      message: `"${item.title}" ${status === "rejected" ? "reject" : "बन्द"} गर्ने?`,
      confirmLabel: status === "rejected" ? "Reject गर्नुहोस्" : "बन्द गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        await updateManagedContent(module, item.id, { status });
        notify("स्थिति अद्यावधिक भयो।");
      } catch (error) {
        showNotice($(`#${module}-message`), readableError(error));
      }
    });
  });

  const enquiryTypes = ["job_application", "buy_request", "business_enquiry", "contact", "research"];
  const assignableTypes = ["contact", "job_application", "buy_request", "business_enquiry"];
  const enquiryTypeLabels = {
    job_application: "Job Application",
    buy_request: "Buy Request",
    business_enquiry: "Business Enquiry",
    contact: "Contact",
    research: "Research",
  };

  function enquiryTitle(item) {
    if (item.requestType === "job_application") return item.job_title || "रोजगारी आवेदन";
    if (item.requestType === "buy_request") return item.listing_title || "किनुको अनुरोध";
    if (item.requestType === "business_enquiry") return item.listing_name || "व्यवसाय सोधपुछ";
    if (item.requestType === "research") return item.research_type || "अनुसन्धान अनुरोध";
    return item.subject || "अनुरोध";
  }

  function enquiryDetails(item) {
    const parts = [item.message || item.description || item.cover_letter];
    if (item.requestType === "job_application") {
      parts.unshift(item.company_name, item.experience_level && `अनुभव: ${item.experience_level}`, item.education);
      if (item.cv_file_id) parts.push("CV संलग्न छ");
    }
    if (item.requestType === "buy_request" && item.quantity) parts.push(`मात्रा: ${item.quantity}`);
    parts.push(item.budget_range && `Budget: ${item.budget_range}`, item.timeline && `Timeline: ${item.timeline}`);
    return parts.filter(Boolean).join(" · ");
  }

  const enquiryTypePermission = {
    job_application: "jobs.moderate",
    buy_request: "buysell.moderate",
    business_enquiry: "leads.manage",
    contact: "leads.manage",
    research: "research.manage",
  };
  function enquiryTypeAllowed(type) {
    return can(enquiryTypePermission[type]);
  }
  // Page N of the inbox = page N of every selected request type, merged newest first.
  // The page count is the largest of the per-type counts and the total is their sum.
  const enquiriesPager = createPager({
    after: tablePanelOf("#enquiries-table-body"),
    label: "Leads & Enquiries",
    load: () => loadEnquiries(),
  });
  let enquiriesLoadSequence = 0;
  async function loadEnquiries() {
    const selectedType = $("#enquiry-type-filter").value;
    const types = (selectedType ? [selectedType] : enquiryTypes).filter(enquiryTypeAllowed);
    if (!types.length) return;
    showNotice($("#enquiries-message"), "अनुरोध लोड हुँदैछ…");
    const status = $("#enquiry-status-filter").value;
    // Keep each page around 100 rows when several types are merged.
    const perTypeLimit = types.length > 1 ? Math.max(10, Math.floor(100 / types.length)) : PAGE_SIZE;
    const requestFor = (type) => {
      const params = enquiriesPager.apply(new URLSearchParams(), perTypeLimit);
      // Research requests finish as "completed"; the other types as "resolved".
      if (status) params.set("status", status === "resolved" && type === "research" ? "completed" : status);
      return apiRequest(`/submissions/${type}?${params}`);
    };
    const sequence = ++enquiriesLoadSequence;
    const results = await Promise.allSettled([
      ...types.map(requestFor),
      can("leads.manage") ? apiRequest("/submissions/contact/assignees") : Promise.reject(new Error("leads.manage required")),
    ]);
    // A newer filter/page request started meanwhile: let it render instead.
    if (sequence !== enquiriesLoadSequence) return;
    enquiryItems = [];
    const failedTypes = [];
    let total = 0;
    let pages = 0;
    let paginated = false;
    types.forEach((type, index) => {
      const result = results[index];
      if (result.status === "fulfilled") {
        enquiryItems.push(...result.value.items.map((item) => ({ ...item, requestType: type })));
        const pagination = result.value.pagination;
        if (pagination) {
          paginated = true;
          total += Number(pagination.total) || 0;
          pages = Math.max(pages, Number(pagination.pages) || 0);
        } else {
          total += result.value.items.length;
        }
      } else {
        failedTypes.push(enquiryTypeLabels[type]);
      }
    });
    if (enquiriesPager.update(paginated ? { total, pages } : null)) return loadEnquiries();
    // Show the newest requests first across all types instead of grouped by type.
    enquiryItems.sort((a, b) => (toDate(b.created_at)?.getTime() || 0) - (toDate(a.created_at)?.getTime() || 0));
    const assigneesResult = results[types.length];
    enquiryAssignees = assigneesResult.status === "fulfilled" ? assigneesResult.value.items : [];
    enquiryAssigneesAvailable = assigneesResult.status === "fulfilled";
    renderEnquiries();
    if (failedTypes.length === types.length) {
      showNotice($("#enquiries-message"), `अनुरोध लोड भएन: ${readableError(results[0].reason, "अनुमति भेटिएन")}`);
    } else if (failedTypes.length) {
      showNotice($("#enquiries-message"), `${failedTypes.join(", ")} उपलब्ध भएन (अनुमति वा सर्भर त्रुटि)। ${total.toLocaleString()} अनुरोध।`);
    } else {
      showNotice($("#enquiries-message"), `${total.toLocaleString()} अनुरोध`, true);
    }
  }

  function renderEnquiries() {
    const body = $("#enquiries-table-body");
    const search = $("#enquiries-search").value.trim().toLocaleLowerCase();
    const type = $("#enquiry-type-filter").value;
    const status = $("#enquiry-status-filter").value;
    const filtered = enquiryItems.filter((item) => {
      const fields = [
        item.name, item.email, item.subject, item.message, item.organization, item.description,
        item.budget_range, item.timeline, item.service_key, item.assigned_staff_name,
        item.reference_code, item.job_title, item.company_name, item.listing_title, item.listing_name,
        item.cover_letter, item.research_type,
      ];
      return (!type || item.requestType === type)
        && (!status || item.status === status
          || (status === "resolved" && (item.status === "completed" || item.status === "resolved")))
        && fields.some((part) => String(part || "").toLocaleLowerCase().includes(search));
    });
    body.replaceChildren();
    if (!filtered.length) {
      renderEmptyRow(body, enquiryItems.length ? `खोज/फिल्टरसँग मिल्ने अनुरोध भेटिएन।${search ? searchScopeNote : ""}` : "अनुरोध उपलब्ध छैन।", 7);
      return;
    }
    filtered.forEach((item) => {
      const row = document.createElement("tr");
      const request = document.createElement("div");
      const subject = document.createElement("strong");
      subject.className = "article-title";
      subject.textContent = enquiryTitle(item);
      const detail = document.createElement("small");
      detail.className = "article-meta";
      detail.textContent = enquiryDetails(item);
      request.append(subject, detail);
      if (item.requestType === "contact" && item.attachment_file_id) {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "button secondary enquiry-attachment";
        download.dataset.downloadEnquiryAttachment = item.id;
        download.textContent = "Attachment डाउनलोड";
        request.append(download);
      }
      if (item.requestType === "job_application" && item.cv_file_id) {
        const download = document.createElement("button");
        download.type = "button";
        download.className = "button secondary enquiry-attachment";
        download.dataset.downloadJobCv = item.id;
        download.textContent = "CV डाउनलोड";
        request.append(download);
      }
      addCell(row, request);
      const reference = document.createElement("code");
      reference.className = "enquiry-reference";
      reference.textContent = item.reference_code || "—";
      addCell(row, reference);
      addCell(row, `${item.name || "—"}${item.organization ? ` · ${item.organization}` : ""}${item.company_name && item.requestType === "job_application" ? ` · ${item.company_name}` : ""} · ${item.email || "—"}${item.phone ? ` · ${item.phone}` : ""}`);
      addCell(row, enquiryTypeLabels[item.requestType] || item.requestType);
      addCell(row, formatDate(item.created_at));
      if (assignableTypes.includes(item.requestType)) {
        const followUp = document.createElement("div");
        followUp.className = "enquiry-follow-up";
        const assignee = document.createElement("select");
        assignee.className = "enquiry-assignee";
        assignee.setAttribute("aria-label", "जिम्मेवार staff");
        assignee.disabled = !enquiryAssigneesAvailable;
        const unassigned = document.createElement("option");
        unassigned.value = "";
        unassigned.textContent = "Assign नगरेको";
        assignee.append(unassigned);
        enquiryAssignees.forEach((person) => {
          const option = document.createElement("option");
          option.value = person.id;
          option.textContent = person.full_name || person.email;
          option.selected = person.id === item.assigned_staff_id;
          assignee.append(option);
        });
        if (!item.assigned_staff_id) unassigned.selected = true;
        const followUpDate = document.createElement("input");
        followUpDate.type = "date";
        followUpDate.className = "enquiry-follow-up-date";
        followUpDate.setAttribute("aria-label", "Follow-up मिति");
        // slice(0, 10) of a UTC timestamp shifted the date by a day for UTC+ timezones and re-saved it one day earlier.
        followUpDate.value = toDateInputValue(item.follow_up_at);
        const note = document.createElement("textarea");
        note.className = "enquiry-internal-note";
        note.rows = 2;
        note.maxLength = 5000;
        note.setAttribute("aria-label", "आन्तरिक follow-up टिप्पणी");
        note.placeholder = "आन्तरिक टिप्पणी";
        note.value = item.internal_notes || "";
        const save = document.createElement("button");
        save.type = "button";
        save.className = "button secondary";
        save.dataset.saveEnquiryFollowup = item.id;
        save.dataset.type = item.requestType;
        save.textContent = "Save";
        followUp.append(assignee, followUpDate, note, save);
        addCell(row, followUp);
      } else {
        addCell(row, "—");
      }
      const select = document.createElement("select");
      select.className = "status-select";
      select.dataset.type = item.requestType;
      select.dataset.id = item.id;
      select.dataset.previous = item.status;
      select.setAttribute("aria-label", `${item.reference_code || enquiryTitle(item)} को स्थिति`);
      const options = item.requestType === "research"
        ? ["pending", "in_progress", "completed", "rejected"]
        : ["pending", "in_progress", "resolved", "rejected"];
      options.forEach((option) => {
        const choice = document.createElement("option");
        choice.value = option;
        choice.textContent = ({
          pending: "Pending",
          in_progress: "In progress",
          resolved: "Resolved",
          completed: "Completed",
          rejected: "Rejected",
        })[option];
        choice.selected = option === item.status;
        select.append(choice);
      });
      addCell(row, select);
      body.append(row);
    });
  }

  $("#enquiries-table-body").addEventListener("change", async (event) => {
    const select = event.target.closest("select.status-select");
    if (!select) return;
    // Status changes email the submitter, so confirm before rejecting.
    if (select.value === "rejected" && !await confirmAction({
      title: "अनुरोध reject",
      message: "यो अनुरोध reject गर्ने? पेश गर्नेलाई email सूचना जान सक्छ।",
      confirmLabel: "Reject गर्नुहोस्",
      tone: "danger",
    })) {
      select.value = select.dataset.previous || "pending";
      return;
    }
    await runBusy(select, async () => {
      try {
        await apiRequest(`/submissions/${select.dataset.type}/${select.dataset.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: select.value }),
        });
        notify("अनुरोधको स्थिति अद्यावधिक भयो।");
        await Promise.all([loadNotifications(), loadEnquiries()]);
      } catch (error) {
        showNotice($("#enquiries-message"), readableError(error));
        await loadEnquiries();
      }
    });
  });
  $("#enquiries-table-body").addEventListener("click", async (event) => {
    const saveButton = event.target.closest("button[data-save-enquiry-followup]");
    const downloadButton = event.target.closest("button[data-download-enquiry-attachment]");
    const cvButton = event.target.closest("button[data-download-job-cv]");
    if (saveButton) {
      const row = saveButton.closest("tr");
      const [assignee, followUpDate, note] = row.querySelectorAll(".enquiry-assignee, .enquiry-follow-up-date, .enquiry-internal-note");
      await runBusy(saveButton, async () => {
        try {
          await apiRequest(`/submissions/${saveButton.dataset.type}/${saveButton.dataset.saveEnquiryFollowup}`, {
            method: "PATCH",
            body: JSON.stringify({
              ...(enquiryAssigneesAvailable ? { assigned_staff_id: assignee.value || null } : {}),
              follow_up_at: followUpDate.value || null,
              internal_notes: note.value.trim() || null,
            }),
          });
          await Promise.all([loadNotifications(), loadEnquiries()]);
          showNotice($("#enquiries-message"), "Assignment र follow-up विवरण सुरक्षित गरियो।", true);
        } catch (error) {
          showNotice($("#enquiries-message"), `Follow-up save भएन: ${readableError(error)}`);
        }
      });
      return;
    }
    // Both downloads previously stayed disabled after a successful download; runBusy re-enables them.
    if (cvButton) {
      const id = cvButton.dataset.downloadJobCv;
      await runBusy(cvButton, async () => {
        try {
          await downloadFile(`/submissions/job_application/${id}/cv`, `4p-cv-${id}`);
        } catch (error) {
          showNotice($("#enquiries-message"), `CV डाउनलोड भएन: ${readableError(error)}`);
        }
      });
      return;
    }
    if (downloadButton) {
      const id = downloadButton.dataset.downloadEnquiryAttachment;
      await runBusy(downloadButton, async () => {
        try {
          await downloadFile(`/submissions/contact/${id}/attachment`, `4p-enquiry-attachment-${id}`);
        } catch (error) {
          showNotice($("#enquiries-message"), `Attachment डाउनलोड भएन: ${readableError(error)}`);
        }
      });
    }
  });

  const callCenterPager = createPager({
    after: tablePanelOf("#call-center-leads-body"),
    label: "Call Center Leads",
    load: () => loadCallCenter(),
    pageSize: 25,
  });
  let callCenterLoadSequence = 0;
  let callCenterActiveLead = null;
  let callCenterStaffItems = [];
  let callCenterStaffLoaded = false;
  let callCenterStaffPromise = null;
  const callCenterOutcomeLabels = {
    answered: "Answered",
    no_answer: "No answer",
    voicemail: "Voicemail",
    callback_requested: "Callback requested",
    wrong_number: "Wrong number",
    not_interested: "Not interested",
    converted: "Converted",
  };
  const callCenterCategoryLabels = {
    general: "General",
    research: "Research",
    business_enquiry: "Business enquiry",
    job_application: "Job application",
    buy_request: "Buy request",
    other: "Other",
  };
  const callCenterSourceLabels = {
    phone: "Phone",
    website: "Website",
    referral: "Referral",
    walk_in: "Walk-in",
    social_media: "Social media",
    email: "Email",
    other: "Other",
  };

  async function loadCallCenterStaff() {
    if (callCenterStaffLoaded) return callCenterStaffItems;
    if (!callCenterStaffPromise) {
      callCenterStaffPromise = apiRequest("/call-center/staff").then((result) => {
        callCenterStaffItems = result.items;
        callCenterStaffLoaded = true;
        [
          [$("#call-center-assignee-filter"), "All staff"],
          [callCenterLeadForm.elements.assigned_staff_id, "Unassigned"],
        ].forEach(([select, placeholder]) => {
          const selected = select.value;
          select.replaceChildren();
          const empty = document.createElement("option");
          empty.value = "";
          empty.textContent = placeholder;
          select.append(empty);
          callCenterStaffItems.forEach((staff) => {
            const option = document.createElement("option");
            option.value = staff.id;
            option.textContent = staff.full_name || staff.email;
            select.append(option);
          });
          select.value = callCenterStaffItems.some((staff) => staff.id === selected) ? selected : "";
          select.disabled = callCenterStaffItems.length === 0;
        });
        showNotice($("#call-center-staff-message"), "");
        return callCenterStaffItems;
      }).catch((error) => {
        callCenterStaffPromise = null;
        throw error;
      });
    }
    return callCenterStaffPromise;
  }

  async function loadCallCenter() {
    if (!isSuperAdmin() || !can("call_center.manage")) return;
    if (!callCenterStaffLoaded && !callCenterStaffPromise) {
      loadCallCenterStaff().catch((error) => {
        showNotice($("#call-center-staff-message"), `Staff सूची लोड भएन: ${readableError(error)}`);
      });
    }
    showNotice($("#call-center-message"), "Call leads लोड हुँदैछन्…");
    const params = callCenterPager.apply(new URLSearchParams(), 25);
    const type = $("#call-center-type-filter").value;
    const category = $("#call-center-category-filter").value;
    const source = $("#call-center-source-filter").value;
    const status = $("#call-center-status-filter").value;
    const followUp = $("#call-center-follow-up-filter").value;
    const assignee = $("#call-center-assignee-filter").value;
    const search = $("#call-center-search").value.trim();
    if (type) params.set("type", type);
    if (category) params.set("category", category);
    if (source) params.set("source", source);
    if (status) params.set("status", status);
    if (followUp) params.set("follow_up", followUp);
    if (assignee) params.set("assignee", assignee);
    if (search) params.set("q", search);
    const sequence = ++callCenterLoadSequence;
    try {
      const result = await apiRequest(`/call-center/leads?${params}`);
      if (sequence !== callCenterLoadSequence) return;
      if (callCenterPager.update(result.pagination)) return loadCallCenter();
      callCenterItems = result.items;
      const summary = result.summary || {};
      $("#call-center-metrics").replaceChildren(
        buildMetricCard("Matching leads", Number(summary.total || 0).toLocaleString(), "users"),
        buildMetricCard("Calls logged", Number(summary.logged_calls || 0).toLocaleString(), "phone"),
        buildMetricCard("Follow-ups due", Number(summary.due_followups || 0).toLocaleString(), "clock"),
      );
      renderCallCenterLeads();
      showNotice($("#call-center-message"), `${Number(summary.total || 0).toLocaleString()} lead(s)`, true);
    } catch (error) {
      if (sequence !== callCenterLoadSequence) return;
      callCenterItems = [];
      renderCallCenterLeads();
      showNotice($("#call-center-message"), `Call leads लोड भएन: ${readableError(error)}`);
    }
  }

  function renderCallCenterLeads() {
    const body = $("#call-center-leads-body");
    body.replaceChildren();
    if (!callCenterItems.length) {
      renderEmptyRow(body, "फोन नम्बर भएका leads उपलब्ध छैनन्।", 6);
      return;
    }
    const today = toDateInputValue(new Date());
    callCenterItems.forEach((lead) => {
      const row = document.createElement("tr");
      const contact = document.createElement("div");
      contact.className = "call-center-contact";
      const name = document.createElement("strong");
      name.textContent = lead.name || "Unnamed lead";
      contact.append(name);
      const phone = document.createElement("a");
      phone.className = "call-center-phone";
      phone.href = `tel:${String(lead.phone || "").replace(/[^\d+*#]/g, "")}`;
      phone.textContent = lead.phone || "Phone unavailable";
      if (!lead.phone || String(lead.phone).replace(/\D/g, "").length < 7) phone.removeAttribute("href");
      contact.append(phone);
      if (lead.email) {
        const email = document.createElement("small");
        email.className = "article-meta";
        email.textContent = lead.email;
        contact.append(email);
      }
      addCell(row, contact);
      const reference = document.createElement("code");
      reference.className = "enquiry-reference";
      reference.textContent = lead.reference_code || "—";
      addCell(row, reference);
      const subject = document.createElement("div");
      const leadType = document.createElement("strong");
      leadType.textContent = callCenterCategoryLabels[lead.category] || enquiryTypeLabels[lead.type] || lead.type;
      const title = document.createElement("small");
      title.className = "article-meta";
      title.textContent = `${enquiryTypeLabels[lead.type] || lead.type} · ${lead.title || "—"}`;
      const metadata = document.createElement("small");
      metadata.className = "article-meta";
      metadata.textContent = [
        callCenterSourceLabels[lead.source] || "Existing enquiry",
        lead.assignee_name || "",
      ].filter(Boolean).join(" · ");
      subject.append(leadType, title, metadata);
      addCell(row, subject);
      const callSummary = document.createElement("div");
      const callCount = document.createElement("strong");
      const numberOfCalls = Number(lead.call_count || 0);
      callCount.textContent = numberOfCalls ? `${numberOfCalls} call(s)` : "No calls yet";
      callSummary.append(callCount);
      if (lead.last_call_at) {
        const lastCall = document.createElement("small");
        lastCall.className = "article-meta";
        lastCall.textContent = `${callCenterOutcomeLabels[lead.last_outcome] || lead.last_outcome} · ${formatDateTime(lead.last_call_at)}`;
        callSummary.append(lastCall);
      }
      addCell(row, callSummary);
      const followUp = document.createElement("span");
      if (lead.follow_up_at) {
        followUp.textContent = formatDate(lead.follow_up_at);
        followUp.className = `call-center-follow-up${lead.follow_up_at <= today ? " due" : ""}`;
      } else {
        followUp.textContent = "—";
      }
      addCell(row, followUp);
      const actions = document.createElement("div");
      actions.className = "call-center-actions";
      const logCall = document.createElement("button");
      logCall.type = "button";
      logCall.className = "button secondary";
      logCall.dataset.callCenterLead = lead.id;
      logCall.dataset.callCenterType = lead.type;
      logCall.textContent = "Log call";
      actions.append(logCall);
      addCell(row, actions);
      body.append(row);
    });
  }

  function renderCallCenterHistory(items) {
    const history = $("#call-center-call-history");
    history.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "muted";
      empty.textContent = "No calls have been logged for this lead.";
      history.append(empty);
      return;
    }
    items.forEach((call) => {
      const entry = document.createElement("li");
      const heading = document.createElement("strong");
      heading.textContent = `${call.direction === "incoming" ? "Incoming" : "Outgoing"} · ${callCenterOutcomeLabels[call.outcome] || call.outcome}`;
      const meta = document.createElement("small");
      meta.textContent = `${formatDateTime(call.created_at)}${call.created_by_name ? ` · ${call.created_by_name}` : ""}${call.follow_up_at ? ` · Follow-up ${formatDate(call.follow_up_at)}` : ""}`;
      entry.append(heading, meta);
      if (call.notes) {
        const note = document.createElement("p");
        note.textContent = call.notes;
        entry.append(note);
      }
      history.append(entry);
    });
  }

  async function openCallCenterLog(lead) {
    callCenterActiveLead = lead;
    const form = $("#call-center-form");
    form.reset();
    form.elements.follow_up_at.required = false;
    $("#call-center-lead-details").textContent = [
      lead.name,
      lead.phone,
      lead.reference_code,
      lead.title,
    ].filter(Boolean).join(" · ");
    $("#call-center-call-history").replaceChildren();
    const loading = document.createElement("li");
    loading.className = "muted";
    loading.textContent = "Call history लोड हुँदैछ…";
    $("#call-center-call-history").append(loading);
    showNotice($("#call-center-form-message"), "");
    $("#call-center-dialog").showModal();
    try {
      const result = await apiRequest(`/call-center/leads/${encodeURIComponent(lead.type)}/${encodeURIComponent(lead.id)}/calls`);
      if (callCenterActiveLead?.id === lead.id) renderCallCenterHistory(result.items);
    } catch (error) {
      if (callCenterActiveLead?.id !== lead.id) return;
      $("#call-center-call-history").replaceChildren();
      showNotice($("#call-center-form-message"), `Call history लोड भएन: ${readableError(error)}`);
    }
  }

  const callCenterLeadForm = $("#call-center-lead-form");
  const callCenterInitialCallFields = $("#call-center-initial-call-fields");
  function syncCallCenterInitialCallFields() {
    const enabled = callCenterLeadForm.elements.log_initial_call.checked;
    callCenterInitialCallFields.hidden = !enabled;
    callCenterLeadForm.elements.follow_up_at.required = enabled
      && callCenterLeadForm.elements.initial_call_outcome.value === "callback_requested";
  }
  $("#new-call-center-lead-button").addEventListener("click", () => {
    callCenterLeadForm.reset();
    syncCallCenterInitialCallFields();
    showNotice($("#call-center-lead-form-message"), "");
    $("#call-center-lead-dialog").showModal();
    loadCallCenterStaff().catch((error) => {
      showNotice($("#call-center-lead-form-message"), `Staff सूची लोड भएन; lead unassigned रहनेछ: ${readableError(error)}`);
    });
  });
  callCenterLeadForm.elements.log_initial_call.addEventListener("change", syncCallCenterInitialCallFields);
  callCenterLeadForm.elements.initial_call_outcome.addEventListener("change", syncCallCenterInitialCallFields);
  callCenterLeadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!callCenterLeadForm.reportValidity()) return;
    await runBusy($("#save-call-center-lead"), async () => {
      try {
        const response = await apiRequest("/call-center/leads", {
          method: "POST",
          body: JSON.stringify({
            name: callCenterLeadForm.elements.name.value.trim(),
            phone: callCenterLeadForm.elements.phone.value.trim(),
            email: callCenterLeadForm.elements.email.value.trim(),
            company: callCenterLeadForm.elements.company.value.trim(),
            notes: callCenterLeadForm.elements.notes.value.trim(),
            category: callCenterLeadForm.elements.category.value,
            source: callCenterLeadForm.elements.source.value,
            status: callCenterLeadForm.elements.status.value,
            follow_up_at: callCenterLeadForm.elements.follow_up_at.value || null,
            assigned_staff_id: callCenterLeadForm.elements.assigned_staff_id.value || null,
            initial_call: callCenterLeadForm.elements.log_initial_call.checked ? {
              direction: callCenterLeadForm.elements.initial_call_direction.value,
              outcome: callCenterLeadForm.elements.initial_call_outcome.value,
              notes: callCenterLeadForm.elements.initial_call_notes.value.trim(),
            } : null,
          }),
        });
        notify(`Lead ${response.item.reference_code} थपियो।`);
        $("#call-center-lead-dialog").close();
        callCenterLeadForm.reset();
        callCenterPager.reset();
        await loadCallCenter();
      } catch (error) {
        showNotice($("#call-center-lead-form-message"), `Lead थप्न सकिएन: ${readableError(error)}`);
      }
    });
  });

  const callCenterForm = $("#call-center-form");
  callCenterForm.elements.outcome.addEventListener("change", () => {
    callCenterForm.elements.follow_up_at.required = callCenterForm.elements.outcome.value === "callback_requested";
  });
  callCenterForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const lead = callCenterActiveLead;
    if (!lead || !callCenterForm.reportValidity()) return;
    const submit = $("#save-call-center-call");
    await runBusy(submit, async () => {
      try {
        await apiRequest(
          `/call-center/leads/${encodeURIComponent(lead.type)}/${encodeURIComponent(lead.id)}/calls`,
          {
            method: "POST",
            body: JSON.stringify({
              direction: callCenterForm.elements.direction.value,
              outcome: callCenterForm.elements.outcome.value,
              notes: callCenterForm.elements.notes.value.trim(),
              follow_up_at: callCenterForm.elements.follow_up_at.value || null,
            }),
          },
        );
        notify("Call log सुरक्षित गरियो।");
        if ($("#call-center-dialog").open) $("#call-center-dialog").close();
        await loadCallCenter();
      } catch (error) {
        const message = `Call log सुरक्षित भएन: ${readableError(error)}`;
        if ($("#call-center-dialog").open) showNotice($("#call-center-form-message"), message);
        else notify(message, "error");
      }
    });
  });
  $("#call-center-dialog").addEventListener("close", () => { callCenterActiveLead = null; });
  $("#call-center-leads-body").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-call-center-lead]");
    if (!button) return;
    const lead = callCenterItems.find((item) => item.id === button.dataset.callCenterLead
      && item.type === button.dataset.callCenterType);
    if (lead) openCallCenterLog(lead);
  });
  $("#call-center-search").addEventListener("input", debounce(() => {
    callCenterPager.reset();
    loadCallCenter();
  }, 250));
  [
    "call-center-type-filter",
    "call-center-category-filter",
    "call-center-source-filter",
    "call-center-status-filter",
    "call-center-follow-up-filter",
    "call-center-assignee-filter",
  ].forEach((id) => {
    $(`#${id}`).addEventListener("change", () => {
      callCenterPager.reset();
      loadCallCenter();
    });
  });

  let notificationItems = [];

  const notificationsPager = createPager({
    after: $("#notification-list"),
    label: "सूचनाहरू",
    load: () => loadNotifications(),
    pageSize: 30,
  });
  async function loadNotifications() {
    try {
      const data = await apiRequest(`/notifications?${notificationsPager.apply(new URLSearchParams())}`);
      if (notificationsPager.update(data.pagination)) return loadNotifications();
      notificationItems = data.items || [];
      renderNotifications(data.unread || 0);
    } catch {
      renderNotifications(0);
    }
  }

  function renderNotifications(unread) {
    const count = $("#notification-count");
    count.textContent = String(unread);
    count.hidden = !unread;
    const list = $("#notification-list");
    list.replaceChildren();
    if (!notificationItems.length) {
      const empty = document.createElement("li");
      empty.className = "notification-empty";
      empty.textContent = "सूचना छैन।";
      list.append(empty);
      return;
    }
    notificationItems.forEach((item) => {
      const entry = document.createElement("li");
      entry.dataset.notificationId = item.id;
      entry.tabIndex = 0;
      entry.setAttribute("role", "button");
      if (!item.read_at) entry.classList.add("unread");
      const title = document.createElement("strong");
      title.textContent = item.title || "सूचना";
      entry.append(title);
      if (item.body) {
        const body = document.createElement("span");
        body.textContent = item.body;
        entry.append(body);
      }
      const meta = document.createElement("span");
      meta.className = "notification-meta";
      meta.textContent = [
        item.reference_code,
        item.created_at ? formatDateTime(item.created_at) : "",
      ].filter(Boolean).join(" · ");
      entry.append(meta);
      list.append(entry);
    });
  }

  $("#notification-bell").addEventListener("click", () => {
    const panel = $("#notification-panel");
    panel.hidden = !panel.hidden;
    $("#notification-bell").setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) loadNotifications();
  });

  async function markNotificationRead(entry) {
    if (!entry || entry.classList.contains("notification-empty") || !entry.classList.contains("unread")) return;
    try {
      await apiRequest("/notifications/read", {
        method: "POST",
        body: JSON.stringify({ id: entry.dataset.notificationId }),
      });
    } catch {
      return;
    }
    await loadNotifications();
  }
  $("#notification-list").addEventListener("click", (event) => {
    markNotificationRead(event.target.closest("li[data-notification-id]"));
  });
  $("#notification-list").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const entry = event.target.closest("li[data-notification-id]");
    if (!entry) return;
    event.preventDefault();
    markNotificationRead(entry);
  });

  $("#notifications-mark-all").addEventListener("click", (event) => runBusy(event.currentTarget, async () => {
    try {
      await apiRequest("/notifications/read-all", { method: "POST", body: JSON.stringify({}) });
    } catch (error) {
      notify(`सूचना अपडेट भएन: ${readableError(error)}`, "error");
      return;
    }
    await loadNotifications();
  }));

  function closeNotificationPanel() {
    $("#notification-panel").hidden = true;
    $("#notification-bell").setAttribute("aria-expanded", "false");
  }
  document.addEventListener("click", (event) => {
    if (event.target.closest(".notification-bell-wrap")) return;
    closeNotificationPanel();
  });

  // One place for every section's Refresh button; the button shows a busy state and ignores repeat clicks.
  [
    ["#refresh-overview", loadOverview],
    ["#refresh-news", loadNews],
    ["#refresh-directory", loadDirectoryListings],
    ["#refresh-jobs", () => loadContentModule("jobs")],
    ["#refresh-marketplace", () => loadContentModule("marketplace")],
    ["#refresh-enquiries", loadEnquiries],
    ["#refresh-call-center", loadCallCenter],
    ["#refresh-payments", () => Promise.all([loadPayments(), loadGatewaySettings(), loadPremiumWalletQrSettings()])],
    ["#refresh-premium", loadSubscriptions],
    ["#refresh-ads", () => Promise.all([loadAds(), loadAdSpaces(), loadAdAdvertisers()])],
    ["#refresh-media", loadMedia],
    ["#refresh-users", loadAccounts],
    ["#refresh-roles", loadStaffRoles],
    ["#refresh-security", loadActivitySecurity],
  ].forEach(([selector, loader]) => {
    $(selector).addEventListener("click", (event) => runBusy(event.currentTarget, loader));
  });
  ["jobs", "marketplace"].forEach((module) => {
    $(`#${module}-search`).addEventListener("input", debounce(() => renderManagedContent(module), 150));
    $(`#${module}-status-filter`).addEventListener("change", () => {
      contentPagers[module].reset();
      loadContentModule(module);
    });
  });
  $("#enquiries-search").addEventListener("input", debounce(renderEnquiries, 150));
  // Type and status are applied on the server so paging covers every matching request.
  ["enquiry-type-filter", "enquiry-status-filter"].forEach((id) => {
    $(`#${id}`).addEventListener("change", () => {
      enquiriesPager.reset();
      loadEnquiries();
    });
  });

  function activateAdminSection(sectionId) {
    if (!sectionAvailable(sectionId)) {
      sectionId = "overview";
    }

    document.querySelectorAll(".dashboard-section").forEach((section) => {
      section.hidden = section.id !== sectionId;
    });
    setActiveSideLink(sectionId);
    document.getElementById(sectionId)?.scrollIntoView({ block: "start", behavior: "auto" });
    return sectionId;
  }

  function getAdminPageFromUrl() {
    return new URLSearchParams(window.location.search).get("page")
      || window.location.hash.slice(1)
      || "overview";
  }

  function setAdminPageUrl(sectionId, replace = false) {
    if (window.location.protocol === "file:") return;
    const url = new URL(window.location.href);
    url.searchParams.set("page", sectionId);
    url.hash = "";
    const method = replace ? "replaceState" : "pushState";
    window.history[method]({ adminPage: sectionId }, "", `${url.pathname}${url.search}`);
  }

  // Active nav state is exposed to assistive tech with aria-current, not just the .active colour.
  function setActiveSideLink(sectionId) {
    let activeLink = null;
    document.querySelectorAll(".side-link[data-admin-page]").forEach((entry) => {
      const isActive = entry.dataset.adminPage === sectionId;
      entry.classList.toggle("active", isActive);
      if (isActive) {
        entry.setAttribute("aria-current", "location");
        activeLink = entry;
      }
      else entry.removeAttribute("aria-current");
    });
    activeLink?.scrollIntoView({ block: "nearest" });
  }
  setActiveSideLink("overview");

  function setSidebarOpen(open, { returnFocus = false } = {}) {
    $("#admin-sidebar").classList.toggle("open", open);
    $("#admin-menu-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("#admin-sidebar .side-link")?.focus();
    else if (returnFocus) $("#admin-menu-toggle").focus();
  }

  document.querySelectorAll("[data-admin-page]").forEach((link) => link.addEventListener("click", (event) => {
    event.preventDefault();
    const requestedSection = link.dataset.adminPage;
    const activeSection = activateAdminSection(requestedSection);
    setAdminPageUrl(activeSection, activeSection !== requestedSection);
    setSidebarOpen(false);
    // Move keyboard/screen-reader focus to the chosen section's heading.
    const heading = document.querySelector(`#${activeSection} h2`);
    if (heading) {
      heading.tabIndex = -1;
      requestAnimationFrame(() => heading.focus({ preventScroll: true }));
    }
  }));

  window.addEventListener("hashchange", () => {
    if (!adminApp.hidden) activateAdminSection(window.location.hash.slice(1) || "overview");
  });
  window.addEventListener("popstate", () => {
    if (!adminApp.hidden) {
      const requestedSection = getAdminPageFromUrl();
      const activeSection = activateAdminSection(requestedSection);
      if (activeSection !== requestedSection) setAdminPageUrl(activeSection, true);
    }
  });

  $("#admin-menu-toggle").addEventListener("click", () => {
    setSidebarOpen(!$("#admin-sidebar").classList.contains("open"));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // Open <dialog>s handle Escape natively; this closes the non-modal overlays.
    if ($("#admin-sidebar").classList.contains("open")) setSidebarOpen(false, { returnFocus: true });
    if (!$("#notification-panel").hidden) {
      closeNotificationPanel();
      $("#notification-bell").focus();
    }
    document.querySelectorAll(".section-help-panel:not([hidden])").forEach((panel) => {
      panel.hidden = true;
      const trigger = panel.parentElement.querySelector(".section-help-trigger");
      trigger?.setAttribute("aria-expanded", "false");
      trigger?.focus();
    });
  });

  const sidebarSections = [...document.querySelectorAll(".dashboard-section")];
  if ("IntersectionObserver" in window) {
    const sectionObserver = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      setActiveSideLink(visible.target.id);
    }, { rootMargin: "-20% 0px -65% 0px", threshold: [0.05, 0.25, 0.5] });
    sidebarSections.forEach((section) => sectionObserver.observe(section));
  }

  // ---- Accessibility wiring for static markup ----
  // Tables: name each scroll container as a keyboard-focusable region and give header cells a scope.
  document.querySelectorAll(".table-scroll").forEach((scroller, index) => {
    const table = scroller.querySelector("table");
    if (!table) return;
    const section = scroller.closest(".dashboard-section");
    const panel = scroller.closest(".table-panel");
    let headingNode = panel?.previousElementSibling;
    while (headingNode && !headingNode.matches(".subsection-heading, .section-heading")) {
      headingNode = headingNode.previousElementSibling;
    }
    const headingText = (headingNode?.querySelector("h3, h2") || section?.querySelector("h2"))?.textContent.trim();
    const label = headingText || `Table ${index + 1}`;
    table.setAttribute("aria-label", label);
    scroller.setAttribute("role", "region");
    scroller.setAttribute("aria-label", `${label} (scrollable table)`);
    scroller.tabIndex = 0;
    table.querySelectorAll("thead th").forEach((th) => th.setAttribute("scope", "col"));
  });

  // Dialogs: label by their heading and return focus to the opener when they close
  // (showModal already traps focus, sets aria-modal semantics and closes on Escape).
  document.querySelectorAll("dialog").forEach((dialog, index) => {
    const heading = dialog.querySelector("h2");
    if (heading) {
      heading.id ||= `${dialog.id || `dialog-${index}`}-title`;
      dialog.setAttribute("aria-labelledby", heading.id);
    }
    const message = dialog.querySelector(".notice");
    const form = dialog.querySelector("form");
    if (message && form) form.setAttribute("aria-describedby", message.id);
    dialog.addEventListener("close", () => {
      const opener = dialog._opener;
      dialog._opener = null;
      if (opener?.isConnected && !adminApp.hidden) opener.focus();
    });
  });
  // Remember which control opened a modal so focus can go back to it.
  const nativeShowModal = HTMLDialogElement.prototype.showModal;
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.showModal = function showModalWithFocusReturn() {
      if (!this.open) this._opener = document.activeElement;
      return nativeShowModal.call(this);
    };
  });

  // Required fields: expose required state explicitly and mark visually via CSS (.is-required).
  document.querySelectorAll("label").forEach((label) => {
    const control = label.control;
    if (control?.required && !label.textContent.includes("*")) label.classList.add("is-required");
  });

  const sectionHelp = {
    overview: {
      title: "Dashboard Overview",
      purpose: "Use this page for a live summary of records, pending approvals, enquiries, traffic and system activity.",
      steps: ["Check metric cards for content and enquiry volume.", "Open a metric card to jump to its module.", "Use Refresh when you need the latest totals immediately."],
      statuses: ["Pending = requires moderation.", "Published/Active = visible or running.", "Unavailable = your role cannot access that API."],
      controls: ["Refresh Overview reloads all permitted dashboard counts."],
      caution: "A lower metric count may mean access is restricted, not that the record is missing.",
      live: "overview",
    },
    "news-management": {
      title: "News & Content",
      purpose: "Create original stories or manage collected and manually entered news.",
      steps: ["Use Search and Status filters to find an article.", "Super Admins can select articles on the current page and bulk publish, unpublish or permanently delete them.", "Click Edit to correct title, category, source, summary, body or SEO fields.", "Select Workflow status: Draft, Review, Published, Scheduled or Rejected.", "Save the article and verify the status badge and public website."],
      statuses: ["Draft = internal only.", "Review = waiting for approval.", "Published = live publicly.", "Scheduled = publishes at the selected time.", "Rejected = should not be published."],
      controls: ["＋ नयाँ समाचार creates a new article.", "Edit opens all editorial fields.", "Bulk actions apply only to selected articles on the current page.", "Delete permanently removes the record after confirmation."],
      caution: "Preserve source attribution and do not publish unverified or copied claims.",
      live: "/content/news?limit=1",
    },
    "ai-news-desk": {
      title: "AI News Desk",
      purpose: "Control RSS/API sources, collect external stories, remove duplicates and prepare AI-assisted drafts.",
      steps: ["Check the source table for active feeds and last collection status.", "Use Refresh to update source and queue counts.", "Use Review on a draft to edit headline, summary, body, category, tags and SEO.", "Approve to convert it into a Published or Scheduled article; reject unsuitable items."],
      statuses: ["New = waiting for AI.", "Analyzed = draft ready.", "Duplicate = duplicate story skipped.", "Converted = article created.", "Rejected = removed from review.", "Failed = collection or analysis error."],
      controls: ["Collect Now checks every active pollable source.", "＋ स्रोत adds a validated RSS/API/Webhook source.", "＋ AI draft creates manual staging content.", "Source Edit controls URL, interval, auto-analysis and auto-publish."],
      caution: "Automatic publishing is powerful. Keep source attribution, verify facts and use auto-publish only for trusted feeds.",
      live: "/news-pipeline/status",
    },
    "directory-management": {
      title: "Business Directory",
      purpose: "Moderate public business listings, verify details and maintain premium visibility.",
      steps: ["Search or filter by status.", "Open the listing and verify name, category, location and contact details.", "Approve with Published or send back with Rejected.", "Use Featured/Premium settings only after verification and payment review."],
      statuses: ["Pending = needs moderation.", "Published = visible publicly.", "Rejected = hidden and needs correction.", "Premium = paid/approved profile features may be active."],
      controls: ["Edit updates the business profile.", "Status controls publication.", "Featured/Premium fields only become active through verified office workflow."],
      caution: "Do not promise verification if identity, phone or payment is not confirmed.",
      live: "/content/directory?limit=1",
    },
    "jobs-management": {
      title: "Jobs & Opportunities",
      purpose: "Review vacancies, maintain recruitment records and moderate applications.",
      steps: ["Filter vacancies by status and search by title or company.", "Check title, salary, category, location, deadline and responsibilities.", "Publish, close or reject the vacancy.", "Open Applications to review applicant status, assignment and follow-up fields."],
      statuses: ["Pending = waiting for approval.", "Published = visible to seekers.", "Closed = not accepting applications.", "Rejected = not publishable."],
      controls: ["Edit/Open manages vacancy data.", "Status changes control public visibility.", "Application status follows the recruitment workflow."],
      caution: "Check misleading salary claims, deadlines and prohibited job terms before publication.",
      live: "/content/jobs?limit=1",
    },
    "marketplace-management": {
      title: "Buy & Sell",
      purpose: "Moderate marketplace listings and review seller or buyer reports.",
      steps: ["Search/filter listings by status.", "Review title, description, category, price, location, condition and photos.", "Publish or reject; mark Sold only after seller confirmation.", "Review reports and remove suspicious or prohibited listings."],
      statuses: ["Pending = review queue.", "Published = visible publicly.", "Rejected = hidden.", "Sold = completed listing."],
      controls: ["Edit corrects listing fields.", "Delete/Deactivate is for confirmed invalid listings.", "Status and expiry control availability."],
      caution: "Do not publish prohibited, counterfeit, unsafe or deceptive items.",
      live: "/content/marketplace?limit=1",
    },
    "enquiries-management": {
      title: "Leads & Enquiries",
      purpose: "Assign and track applications, buy requests, directory enquiries, contact messages and research requests.",
      steps: ["Choose the enquiry type and status filter.", "Search by name or reference code.", "Assign one staff member and set a follow-up date.", "Add internal notes, update status and save.", "Share the public reference code only with the customer."],
      statuses: ["Pending = unprocessed.", "In progress = staff is working.", "Resolved/Completed = finished.", "Rejected = cannot be fulfilled."],
      controls: ["Assignee, follow-up date and notes are staff-only fields.", "Reference is used by public tracking."],
      caution: "Keep private phone/email data out of public comments and summaries.",
      live: "enquiries",
    },
    "payments-management": {
      title: "Payments & Premium",
      purpose: "Review transactions, premium subscriptions, wallet references and refunds.",
      steps: ["Open Transactions or Premium tabs.", "Match customer, purpose, amount and payment reference.", "Verify evidence and update the status.", "Record refunds only after approval and keep an audit trail."],
      statuses: ["Pending = verification required.", "Success/Active = paid or active.", "Failed = payment did not succeed.", "Refunded/Expired/Cancelled = no active entitlement."],
      controls: ["Gateway settings are environment-sensitive.", "Premium expiry and receipt actions affect customer entitlements."],
      caution: "Never change payment records to hide an error. Verify external gateway evidence first.",
      live: "/payments",
    },
    "advertising-management": {
      title: "Advertising",
      purpose: "Configure ad spaces, approve campaigns, monitor performance and report exports.",
      steps: ["Review ad placement, dates, creative, destination and target device.", "Approve campaigns only after the payment and creative pass checks.", "Monitor impressions and clicks.", "Download reports for billing and review."],
      statuses: ["Pending = approval needed.", "Active = running.", "Inactive = outside schedule or paused.", "Rejected = not publishable."],
      controls: ["Ad Space settings control enabled placements and pricing.", "Campaign Edit updates schedule or creative.", "CSV report downloads are read-only exports."],
      caution: "Verify HTTPS destinations and avoid misleading or inappropriate ads.",
      live: "/ads",
    },
    "analytics-management": {
      title: "Analytics & Reports",
      purpose: "Understand public website activity, visitors, profiles and platform performance.",
      steps: ["Select the date or report range.", "Review page views, clicks, scroll depth and visitors.", "Use CSV exports for external reporting.", "Compare trends only from consistent date ranges."],
      statuses: ["Available = tracking data exists.", "No data = consent, activity or date range produced no rows."],
      controls: ["Download Report exports permitted analytics data.", "Visitor profiles respect tracking consent."],
      caution: "Do not export or share identifiable analytics beyond approved privacy procedures.",
      live: "/analytics/summary?days=30",
    },
    "media-management": {
      title: "Media Library",
      purpose: "Upload, locate and manage files used by articles and modules.",
      steps: ["Check existing files before uploading duplicates.", "Upload permitted file types only.", "Copy or open the public path for approved content.", "Delete unused files only after confirming no module references them."],
      statuses: ["Public = usable in public content.", "Private = restricted or submission file.", "Orphaned = no known active reference."],
      controls: ["Search filters modules and file types.", "Replace is available for safe file updates."],
      caution: "Do not upload personal documents, secrets or unlicensed copyrighted media.",
      live: "/media",
    },
    "radio-management": {
      title: "4P Radio",
      purpose: "Run the site's own radio station: upload songs, set bhajan hours and the Nepali/Hindi balance.",
      steps: ["Choose one or many audio files; each length is read automatically and titles come from the file names.", "Set the type and singer for the batch, then adjust any song in the list.", "Press Upload all. Songs join the rotation straight away; failed ones can be fixed and retried.", "Use Export all songs (ZIP) for a full backup, or Playlist (CSV) for the list alone.", "Use Station settings to change bhajan hours or the Nepali share of the daytime mix."],
      statuses: ["On = in rotation.", "Off = kept but never played.", "On air now = the song every listener is hearing."],
      controls: ["Skip to next song moves every listener to a new song.", "Delete removes the song and its audio file."],
      caution: "Upload only songs 4P has the right to broadcast. Public broadcast of music needs a licence from the rights holders.",
      live: "/radio/tracks",
    },
    "users-management": {
      title: "Users & Accounts",
      purpose: "Search accounts, change account types and activate or deactivate access.",
      steps: ["Filter by User, Admin, Employer or Seller.", "Open account details and confirm identity.", "Activate/deactivate only for a documented reason.", "Reset a password or revoke sessions when account recovery is required."],
      statuses: ["Active = login permitted.", "Inactive = login blocked.", "Public = reader account.", "Business = employer/seller/business owner.", "Staff = admin portal access."],
      controls: ["Status changes revoke sessions.", "Do not assign super-admin access casually."],
      caution: "Account changes are security-sensitive and should be recorded in Activity & Security.",
      live: "/users",
    },
    "roles-management": {
      title: "Roles & Permissions",
      purpose: "Assign staff roles and limit access by least privilege.",
      steps: ["Review existing staff roles.", "Assign only the module permission needed.", "Remove a role immediately after responsibility changes.", "Use the Credentials & Account Security panel to change your own password with your current password and confirm the new one.", "Verify super-admin count stays protected."],
      statuses: ["Permission present = staff can perform that operation.", "Missing permission = endpoint returns 403."],
      controls: ["Role assignments apply to staff accounts only.", "Existing routes enforce permissions again on the server."],
      caution: "Never grant Super Admin for convenience. Password changes are self-service, require the current password, and revoke all sessions.",
      live: "/users/roles",
    },
    "security-management": {
      title: "Activity & Security",
      purpose: "Review login activity, staff actions, sessions and security events.",
      steps: ["Filter security or activity records.", "Inspect actor, IP, action and timestamp.", "Revoke suspicious sessions.", "Create backups and verify restore procedures separately."],
      statuses: ["Success = action/session succeeded.", "Failed = authentication or operation failed.", "Active session = refresh session currently valid."],
      controls: ["Backup and restore actions are operationally sensitive.", "Revoked sessions stop further API access."],
      caution: "Investigate anomalies before deleting records or blocking a user.",
      live: "/security/activity",
    },
    "future-services": {
      title: "Future Services",
      purpose: "Review future roadmap modules and avoid enabling unfinished features manually.",
      steps: ["Check module status and dependencies.", "Request implementation or configuration only after requirements are confirmed.", "Do not expose disabled APIs as production features."],
      statuses: ["Planned = not production-ready.", "Available = implemented and tested.", "Disabled = intentionally not exposed."],
      controls: ["This section is informational until a module is delivered."],
      caution: "No hidden module should be treated as live simply because it appears in the navigation.",
    },
  };

  // Static SVG sprite reference (symbols live in admin.html); `name` is always a literal from this file.
  function iconMarkup(name) {
    return `<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-${name}"></use></svg>`;
  }

  function escapeHelp(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  async function refreshSectionLive(panel, help) {
    const live = panel.querySelector("[data-section-live]");
    if (!live) return;
    live.textContent = "Checking live status…";
    try {
      if (!help.live) {
        live.textContent = "Live status depends on this section's available records.";
        return;
      }
      if (help.live === "overview") {
        live.textContent = "Dashboard totals refresh when Overview is loaded or Refresh is clicked.";
        return;
      }
      if (help.live === "enquiries") {
        const types = ["contact", "research", "business_enquiry", "job_application", "buy_request"];
        const results = await Promise.allSettled(types.map((type) => apiRequest(`/submissions/${type}?limit=1`)));
        const total = results.reduce((sum, result) => sum + (result.status === "fulfilled"
          ? Number(result.value.pagination?.total || result.value.items?.length || 0)
          : 0), 0);
        live.textContent = `${total} enquiry/application record(s) are available to permitted staff.`;
        return;
      }
      // Only the total is needed: ask for one row instead of a full page.
      const result = await apiRequest(help.live.includes("?") ? help.live : `${help.live}?limit=1`);
      const total = result.pagination?.total ?? result.items?.length;
      live.textContent = total === undefined
        ? "This module is available and ready."
        : `${total} live record(s) match the current permitted query.`;
    } catch (error) {
      live.textContent = "Live status unavailable for this role or module.";
    }
  }

  Object.entries(sectionHelp).forEach(([sectionId, help]) => {
    const section = document.getElementById(sectionId);
    if (!section) return;
    const heading = section.querySelector(".section-heading");
    if (!heading) return;

    const wrapper = document.createElement("div");
    wrapper.className = "section-help";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "section-help-trigger";
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-controls", `${sectionId}-help`);
    trigger.innerHTML = `<span class="section-help-icon">${iconMarkup("help")}</span><span>How to Use</span>`;

    const panel = document.createElement("aside");
    panel.className = "section-help-panel";
    panel.id = `${sectionId}-help`;
    panel.hidden = true;
    panel.innerHTML = `
      <div class="section-help-head">
        <div><span>Section Guide</span><h3>${escapeHelp(help.title)}</h3></div>
        <button type="button" class="section-help-close" aria-label="Close guide">${iconMarkup("x")}</button>
      </div>
      <p class="section-help-purpose">${escapeHelp(help.purpose)}</p>
      <div class="section-help-block">
        <h4>How to perform the work</h4>
        <ol>${help.steps.map((step) => `<li>${escapeHelp(step)}</li>`).join("")}</ol>
      </div>
      <div class="section-help-block">
        <h4>Status meanings</h4>
        <ul>${help.statuses.map((status) => `<li>${escapeHelp(status)}</li>`).join("")}</ul>
      </div>
      <div class="section-help-block">
        <h4>Controls</h4>
        <ul>${help.controls.map((control) => `<li>${escapeHelp(control)}</li>`).join("")}</ul>
      </div>
      <div class="section-help-caution"><strong>Important:</strong> ${escapeHelp(help.caution)}</div>
      <div class="section-help-live"><span>Live status</span><strong data-section-live>Checking…</strong></div>
      <button type="button" class="section-help-refresh button secondary">${iconMarkup("refresh")} Refresh Guide Status</button>
    `;
    wrapper.append(trigger, panel);
    heading.append(wrapper);

    const close = () => {
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    };
    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = panel.hidden;
      document.querySelectorAll(".section-help-panel:not([hidden])").forEach((openPanel) => {
        openPanel.hidden = true;
        const openTrigger = openPanel.parentElement.querySelector(".section-help-trigger");
        openTrigger?.setAttribute("aria-expanded", "false");
      });
      panel.hidden = !willOpen;
      trigger.setAttribute("aria-expanded", String(willOpen));
      if (willOpen) refreshSectionLive(panel, help);
    });
    panel.querySelector(".section-help-close").addEventListener("click", close);
    panel.querySelector(".section-help-refresh").addEventListener("click", () => refreshSectionLive(panel, help));
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest(".section-help")) return;
    document.querySelectorAll(".section-help-panel:not([hidden])").forEach((panel) => {
      panel.hidden = true;
      panel.parentElement.querySelector(".section-help-trigger")?.setAttribute("aria-expanded", "false");
    });
  });


  // ---- AI News Desk: collection sources + AI analysis review queue ----
  const aiSourceTypeLabels = { rss: "RSS / Atom", api: "JSON API", webhook: "Webhook" };
  const aiNewsSourceDialog = $("#news-source-dialog");
  const aiNewsSourceForm = $("#news-source-form");
  const aiDraftDialog = $("#ai-draft-dialog");
  const aiDraftForm = $("#ai-draft-form");
  const aiIngestDialog = $("#ai-ingest-dialog");
  const aiIngestForm = $("#ai-ingest-form");
  let aiSources = [];
  let aiIngestions = [];
  let editingSourceId = null;
  let reviewingIngestId = null;

  const setAiMessage = (message, success = false) => showNotice($("#ai-news-message"), message, success);

  async function loadAiStatus() {
    const pill = $("#ai-provider-pill");
    const text = $("#ai-engine-status");
    try {
      const status = await apiRequest("/news-pipeline/status");
      const ready = status.ai.provider === "none" || status.ai.configured;
      const providerLabel = status.ai.provider === "none"
        ? "Offline analyzer"
        : `${status.ai.provider}${status.ai.model ? ` · ${status.ai.model}` : ""}`;
      pill.textContent = ready ? providerLabel : `${status.ai.provider} (key छैन)`;
      pill.className = `pill ${ready ? "available" : "unavailable"}`;
      const counts = status.counts || {};
      text.textContent = [
        `Collector ${status.config.enabled ? "सक्रिय" : "निष्क्रिय"}`,
        `हरेक ${Math.round(status.config.intervalMs / 1000)}s`,
        `${counts.analyzed || 0} draft तयार`,
        `${(counts.new || 0) + (counts.analyzing || 0)} queue मा`,
        `${counts.duplicate || 0} duplicate`,
        `${counts.converted || 0} converted`,
      ].join(" · ");
    } catch (error) {
      pill.textContent = "उपलब्ध छैन";
      pill.className = "pill unavailable";
      text.textContent = `AI status लोड भएन: ${readableError(error)}`;
    }
  }

  function renderAiSources() {
    const body = $("#ai-sources-table-body");
    body.replaceChildren();
    if (!aiSources.length) {
      renderEmptyRow(body, "कुनै स्रोत छैन। ＋ स्रोत बाट RSS / API / Webhook थप्नुहोस्।", 6);
      return;
    }
    aiSources.forEach((source) => {
      const row = document.createElement("tr");
      const name = document.createElement("strong");
      name.textContent = source.name;
      const url = document.createElement("small");
      url.className = "article-meta";
      url.textContent = source.url || "Webhook endpoint";
      const box = document.createElement("div");
      box.append(name, url);
      addCell(row, box);
      addCell(row, aiSourceTypeLabels[source.source_type] || source.source_type);
      addCell(row, source.category_hint || "—");
      addCell(row, source.last_fetched_at ? formatDateTime(source.last_fetched_at) : "कहिल्यै छैन");
      const states = document.createElement("div");
      states.className = "editorial-tags";
      const activePill = document.createElement("span");
      activePill.className = `status-badge ${source.is_active ? "published" : "rejected"}`;
      activePill.textContent = source.is_active ? "सक्रिय" : "निष्क्रिय";
      states.append(activePill);
      if (!source.auto_analyze) {
        const pill = document.createElement("span");
        pill.className = "pill";
        pill.textContent = "Auto-analysis off";
        states.append(pill);
      }
      if (source.auto_publish) {
        const pill = document.createElement("span");
        pill.className = "pill";
        pill.textContent = "Auto-publish";
        states.append(pill);
      }
      if (source.last_error) {
        const pill = document.createElement("span");
        pill.className = "pill unavailable";
        pill.textContent = "Error";
        pill.title = source.last_error;
        states.append(pill);
      }
      addCell(row, states);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Edit", "edit-source", source.id));
      if (source.source_type === "webhook") actions.append(actionButton("Token", "token-source", source.id));
      else actions.append(actionButton("संकलन", "collect-source", source.id));
      actions.append(actionButton("Delete", "delete-source", source.id, "delete"));
      addCell(row, actions);
      body.append(row);
    });
  }

  const aiSourcesPager = createPager({
    after: tablePanelOf("#ai-sources-table-body"),
    label: "समाचार स्रोतहरू",
    load: () => loadAiSources(),
  });
  async function loadAiSources() {
    if (!can("sources.manage")) return;
    try {
      const result = await apiRequest(`/news-pipeline/sources?${aiSourcesPager.apply(new URLSearchParams())}`);
      if (aiSourcesPager.update(result.pagination)) return loadAiSources();
      aiSources = result.items;
    } catch (error) {
      aiSources = [];
      setAiMessage(`स्रोत लोड भएन: ${readableError(error)}`);
    }
    renderAiSources();
  }

  function renderAiIngestions() {
    const body = $("#ai-ingestions-table-body");
    body.replaceChildren();
    if (!aiIngestions.length) {
      renderEmptyRow(body, "यो फिल्टरमा कुनै समाचार भेटिएन।", 6);
      return;
    }
    aiIngestions.forEach((item) => {
      const row = document.createElement("tr");
      const title = document.createElement("strong");
      title.textContent = item.ai_title || item.original_title || "(शीर्षक छैन)";
      const meta = document.createElement("small");
      meta.className = "article-meta";
      meta.textContent = [item.source_name || item.ingest_method, item.source_url].filter(Boolean).join(" · ");
      const box = document.createElement("div");
      box.append(title, meta);
      addCell(row, box);
      const cat = document.createElement("div");
      cat.className = "editorial-tags";
      if (item.ai_category) {
        const categoryPill = document.createElement("span");
        categoryPill.className = "pill";
        categoryPill.textContent = item.ai_category;
        cat.append(categoryPill);
      }
      (item.ai_tags || []).slice(0, 4).forEach((tag) => {
        const pill = document.createElement("span");
        pill.className = "pill";
        pill.textContent = tag;
        cat.append(pill);
      });
      if (!cat.childNodes.length) cat.textContent = "—";
      addCell(row, cat);
      addCell(row, item.ai_confidence != null ? `${Math.round(Number(item.ai_confidence) * 100)}%` : "—");
      addCell(row, makeBadge(item.status));
      addCell(row, formatDateTime(item.created_at));
      const actions = document.createElement("div");
      actions.className = "row-actions";
      if (item.article_id) {
        actions.append(actionButton("Converted", "view-ingest", item.id));
      } else {
        actions.append(actionButton("Review", "review-ingest", item.id));
        // Re-analyze / reject need news.edit or sources.manage.
        if (item.status !== "rejected" && can("news.edit", "sources.manage")) {
          actions.append(actionButton("Re-analyze", "analyze-ingest", item.id));
          actions.append(actionButton("Reject", "reject-ingest", item.id, "delete"));
        }
      }
      addCell(row, actions);
      body.append(row);
    });
  }

  const aiIngestionsPager = createPager({
    after: tablePanelOf("#ai-ingestions-table-body"),
    label: "AI संकलन समीक्षा queue",
    load: () => loadAiIngestions(),
    pageSize: 25,
  });
  async function loadAiIngestions() {
    if (!can("sources.manage", "news.review", "news.edit")) return;
    const params = aiIngestionsPager.apply(new URLSearchParams());
    const status = $("#ai-ingest-status-filter").value;
    const search = $("#ai-ingest-search").value.trim();
    if (status) params.set("status", status);
    if (search) params.set("search", search);
    const { signal } = startLoad("ai-ingestions");
    try {
      const result = await apiRequest(`/news-pipeline/ingestions?${params.toString()}`, { signal });
      // After a reject/convert the current page can become empty; step back to the last page that exists.
      if (aiIngestionsPager.update(result.pagination)) return loadAiIngestions();
      aiIngestions = result.items;
    } catch (error) {
      if (isAbort(error)) return;
      aiIngestions = [];
      setAiMessage(`AI queue लोड भएन: ${readableError(error)}`);
    }
    renderAiIngestions();
  }

  function showSourceToken(token) {
    const element = $("#news-source-token");
    element.hidden = false;
    element.textContent = `Webhook endpoint: ${apiBase}/news-pipeline/webhook/${token}`;
  }

  function openSourceDialog(source = null) {
    aiNewsSourceForm.reset();
    editingSourceId = source?.id || null;
    $("#news-source-dialog-title").textContent = source ? "स्रोत सम्पादन" : "नयाँ स्रोत";
    $("#news-source-token").hidden = true;
    $("#news-source-form-message").textContent = "";
    aiNewsSourceForm.elements.language.value = source?.language || "ne";
    aiNewsSourceForm.elements.fetch_interval_minutes.value = source?.fetch_interval_minutes || 30;
    aiNewsSourceForm.elements.is_active.checked = source ? Boolean(source.is_active) : true;
    aiNewsSourceForm.elements.auto_analyze.checked = source ? Boolean(source.auto_analyze) : true;
    aiNewsSourceForm.elements.auto_publish.checked = Boolean(source?.auto_publish);
    aiNewsSourceForm.dataset.wasAutoPublish = source?.auto_publish ? "1" : "";
    if (source) {
      aiNewsSourceForm.elements.name.value = source.name || "";
      aiNewsSourceForm.elements.source_type.value = source.source_type || "rss";
      aiNewsSourceForm.elements.category_hint.value = source.category_hint || "";
      aiNewsSourceForm.elements.url.value = source.url || "";
      if (source.source_type === "webhook" && source.webhook_token) showSourceToken(source.webhook_token);
    }
    aiNewsSourceDialog.showModal();
  }

  $("#new-news-source").addEventListener("click", () => openSourceDialog());

  aiNewsSourceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const sourceType = aiNewsSourceForm.elements.source_type.value;
    const payload = {
      name: aiNewsSourceForm.elements.name.value.trim(),
      source_type: sourceType,
      url: sourceType === "webhook" ? null : (aiNewsSourceForm.elements.url.value.trim() || null),
      category_hint: aiNewsSourceForm.elements.category_hint.value.trim() || null,
      language: aiNewsSourceForm.elements.language.value.trim() || "ne",
      fetch_interval_minutes: Number(aiNewsSourceForm.elements.fetch_interval_minutes.value || 30),
      is_active: aiNewsSourceForm.elements.is_active.checked,
      auto_analyze: aiNewsSourceForm.elements.auto_analyze.checked,
      auto_publish: aiNewsSourceForm.elements.auto_publish.checked,
    };
    if (sourceType !== "webhook" && !payload.url) {
      showNotice($("#news-source-form-message"), "RSS / API स्रोतका लागि Feed URL आवश्यक छ।");
      aiNewsSourceForm.elements.url.focus();
      return;
    }
    if (payload.auto_publish && !aiNewsSourceForm.dataset.wasAutoPublish && !await confirmAction({
      title: "स्वतः प्रकाशन",
      message: "यो स्रोतका समाचार सम्पादकीय समीक्षा बिना स्वतः प्रकाशित हुनेछन्। जारी राख्ने?",
      confirmLabel: "जारी राख्नुहोस्",
      tone: "danger",
    })) return;
    showNotice($("#news-source-form-message"), "सेभ हुँदैछ…");
    await runBusy(aiNewsSourceForm, async () => {
      try {
        const path = editingSourceId ? `/news-pipeline/sources/${editingSourceId}` : "/news-pipeline/sources";
        const result = await apiRequest(path, {
          method: editingSourceId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
        // A second submit must update the created source, not create another one.
        if (!editingSourceId && result.source?.id) editingSourceId = result.source.id;
        await Promise.all([loadAiSources(), loadAiStatus()]);
        if (result.source?.source_type === "webhook" && result.source.webhook_token) {
          showSourceToken(result.source.webhook_token);
          showNotice($("#news-source-form-message"), "स्रोत सेभ भयो। Webhook token माथि देखिन्छ।", true);
        } else {
          aiNewsSourceDialog.close();
          notify("स्रोत सेभ भयो।");
        }
      } catch (error) {
        showNotice($("#news-source-form-message"), readableError(error));
      }
    });
  });

  $("#ai-sources-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const source = aiSources.find((entry) => entry.id === button.dataset.id);
    if (!source) return;
    const action = button.dataset.action;
    if (action === "edit-source") {
      openSourceDialog(source);
      return;
    }
    if (action === "delete-source" && !await confirmAction({
      title: "स्रोत हटाउने",
      message: `"${source.name}" स्रोत हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`,
      confirmLabel: "हटाउनुहोस्",
      tone: "danger",
    })) return;
    if (action === "token-source" && !await confirmAction({
      title: "नयाँ webhook token",
      message: `"${source.name}" को नयाँ webhook token बनाउने? पुरानो endpoint तुरुन्तै काम गर्न छोड्नेछ।`,
      confirmLabel: "नयाँ token बनाउनुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        if (action === "delete-source") {
          await apiRequest(`/news-pipeline/sources/${source.id}`, { method: "DELETE" });
          notify("स्रोत हटाइयो।");
          await Promise.all([loadAiSources(), loadAiStatus()]);
        } else if (action === "token-source") {
          const result = await apiRequest(`/news-pipeline/sources/${source.id}/token`, { method: "POST", body: JSON.stringify({}) });
          await loadAiSources();
          await showInfoDialog({
            title: "नयाँ webhook endpoint",
            message: `"${source.name}" का लागि यो endpoint प्रयोग गर्नुहोस्। पुरानो endpoint अब काम गर्दैन।`,
            input: {
              label: "Webhook endpoint",
              value: `${apiBase}/news-pipeline/webhook/${result.source.webhook_token}`,
              readOnly: true,
              hint: "Copy गर्न field छानेर Ctrl+C (वा ⌘C) थिच्नुहोस्।",
            },
          });
        } else if (action === "collect-source") {
          setAiMessage(`"${source.name}" बाट संकलन हुँदैछ…`);
          const result = await apiRequest(`/news-pipeline/sources/${source.id}/collect`, { method: "POST", body: JSON.stringify({}) });
          setAiMessage(`"${source.name}": ${result.result.created} नयाँ, ${result.result.duplicates} duplicate (${result.result.total} items)।`, true);
          await Promise.all([loadAiSources(), loadAiIngestions(), loadAiStatus()]);
        }
      } catch (error) {
        setAiMessage(readableError(error));
      }
    });
  });

  $("#ai-collect-now").addEventListener("click", (event) => runBusy(event.currentTarget, async () => {
    setAiMessage("सबै सक्रिय स्रोतबाट संकलन हुँदैछ…");
    try {
      const result = await apiRequest("/news-pipeline/collect", { method: "POST", body: JSON.stringify({}) });
      setAiMessage(`संकलन पूरा: ${result.summary.sources} स्रोत, ${result.summary.created} नयाँ, ${result.summary.duplicates} duplicate।`, true);
      await Promise.all([loadAiSources(), loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      setAiMessage(readableError(error));
    }
  }));

  function readIngestTags() {
    return aiIngestForm.elements.ai_tags.value.split(",").map((tag) => tag.trim()).filter(Boolean).slice(0, 20);
  }

  function collectIngestFields() {
    return {
      ai_title: aiIngestForm.elements.ai_title.value.trim(),
      ai_summary: aiIngestForm.elements.ai_summary.value.trim(),
      ai_body: aiIngestForm.elements.ai_body.value.trim(),
      ai_category: aiIngestForm.elements.ai_category.value.trim(),
      ai_tags: readIngestTags(),
      ai_seo_title: aiIngestForm.elements.ai_seo_title.value.trim(),
      ai_seo_description: aiIngestForm.elements.ai_seo_description.value.trim(),
      ai_notes: aiIngestForm.elements.ai_notes.value.trim(),
    };
  }

  function openIngestDialog(item) {
    reviewingIngestId = item.id;
    $("#ai-ingest-dialog-title").textContent = item.ai_title || item.original_title || "AI draft समीक्षा";
    $("#ai-ingest-meta").textContent = [
      item.source_name || item.ingest_method,
      aiSourceTypeLabels[item.ingest_method] || item.ingest_method,
      item.ai_provider ? `AI: ${item.ai_provider}${item.ai_model ? `/${item.ai_model}` : ""}` : null,
      item.ai_confidence != null ? `Confidence ${Math.round(Number(item.ai_confidence) * 100)}%` : null,
      item.ai_notes,
    ].filter(Boolean).join(" · ");
    aiIngestForm.reset();
    aiIngestForm.elements.ai_title.value = item.ai_title || item.original_title || "";
    aiIngestForm.elements.ai_summary.value = item.ai_summary || "";
    aiIngestForm.elements.ai_body.value = item.ai_body || item.original_content || "";
    aiIngestForm.elements.ai_category.value = item.ai_category || "";
    aiIngestForm.elements.ai_tags.value = (item.ai_tags || []).join(", ");
    aiIngestForm.elements.ai_seo_title.value = item.ai_seo_title || "";
    aiIngestForm.elements.ai_seo_description.value = item.ai_seo_description || "";
    aiIngestForm.elements.ai_notes.value = item.ai_notes || "";
    aiIngestForm.elements.status.value = "pending";
    $("#ai-ingest-form-message").textContent = "";
    aiIngestDialog.showModal();
  }

  $("#ai-ingestions-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const item = aiIngestions.find((entry) => entry.id === button.dataset.id);
    if (!item) return;
    const action = button.dataset.action;
    if (action === "review-ingest" || action === "view-ingest") {
      openIngestDialog(item);
      return;
    }
    if (action === "reject-ingest" && !await confirmAction({
      title: "समाचार reject",
      message: `"${item.ai_title || item.original_title || "यो समाचार"}" reject गर्ने?`,
      confirmLabel: "Reject गर्नुहोस्",
      tone: "danger",
    })) return;
    await runBusy(button, async () => {
      try {
        if (action === "analyze-ingest") {
          setAiMessage("पुनः AI analysis हुँदैछ…");
          await apiRequest(`/news-pipeline/ingestions/${item.id}/analyze`, { method: "POST", body: JSON.stringify({}) });
          setAiMessage("Analysis पूरा भयो।", true);
        } else if (action === "reject-ingest") {
          await apiRequest(`/news-pipeline/ingestions/${item.id}/reject`, { method: "POST", body: JSON.stringify({}) });
          notify("समाचार reject गरियो।");
        }
        await Promise.all([loadAiIngestions(), loadAiStatus()]);
      } catch (error) {
        setAiMessage(readableError(error));
      }
    });
  });

  // Save / approve / re-analyze / reject / convert share one busy state so the dialog cannot fire two at once.
  const runIngestAction = (task) => {
    if (!reviewingIngestId) return undefined;
    const ingestId = reviewingIngestId;
    return runBusy(aiIngestForm, async () => {
      try {
        await task(ingestId);
      } catch (error) {
        showNotice($("#ai-ingest-form-message"), readableError(error));
      }
    });
  };
  const saveIngestFields = (ingestId) => apiRequest(`/news-pipeline/ingestions/${ingestId}`, {
    method: "PATCH",
    body: JSON.stringify(collectIngestFields()),
  });

  $("#ai-ingest-save").addEventListener("click", () => runIngestAction(async (ingestId) => {
    showNotice($("#ai-ingest-form-message"), "सेभ हुँदैछ…");
    await saveIngestFields(ingestId);
    showNotice($("#ai-ingest-form-message"), "AI draft सेभ भयो।", true);
    await Promise.all([loadAiIngestions(), loadAiStatus()]);
  }));

  $("#ai-ingest-approve").addEventListener("click", () => runIngestAction(async (ingestId) => {
    showNotice($("#ai-ingest-form-message"), "स्वीकृति सेभ हुँदैछ…");
    await saveIngestFields(ingestId);
    await apiRequest(`/news-pipeline/ingestions/${ingestId}/review`, {
      method: "POST",
      body: JSON.stringify({ ai_review_status: "approved", ai_notes: aiIngestForm.elements.ai_notes.value.trim() || null }),
    });
    showNotice($("#ai-ingest-form-message"), "समीक्षा स्वीकृत भयो।", true);
    await Promise.all([loadAiIngestions(), loadAiStatus()]);
  }));

  $("#ai-ingest-reanalyze").addEventListener("click", () => runIngestAction(async (ingestId) => {
    showNotice($("#ai-ingest-form-message"), "पुनः analysis हुँदैछ…");
    await saveIngestFields(ingestId);
    const result = await apiRequest(`/news-pipeline/ingestions/${ingestId}/analyze`, { method: "POST", body: JSON.stringify({}) });
    openIngestDialog(result.item);
    showNotice($("#ai-ingest-form-message"), "नयाँ AI draft तयार भयो।", true);
    await Promise.all([loadAiIngestions(), loadAiStatus()]);
  }));

  $("#ai-ingest-reject").addEventListener("click", async () => {
    if (!reviewingIngestId || !await confirmAction({
      title: "समाचार reject",
      message: "यो समाचार reject गर्ने?",
      confirmLabel: "Reject गर्नुहोस्",
      tone: "danger",
    })) return undefined;
    return runIngestAction(async (ingestId) => {
      await apiRequest(`/news-pipeline/ingestions/${ingestId}/reject`, { method: "POST", body: JSON.stringify({}) });
      aiIngestDialog.close();
      notify("समाचार reject गरियो।");
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
    });
  });

  aiIngestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!reviewingIngestId) return;
    const status = aiIngestForm.elements.status.value;
    const category = aiIngestForm.elements.ai_category.value.trim();
    if (!activeNewsCategories.some((item) => item.name === category)) {
      showNotice($("#ai-ingest-form-message"), "प्रकाशन अघि सक्रिय समाचार श्रेणी छान्नुहोस्।");
      aiIngestForm.elements.ai_category.focus();
      return;
    }
    const scheduledLocal = String(aiIngestForm.elements.scheduled_at.value || "");
    if (status === "scheduled" && !scheduledLocal) {
      showNotice($("#ai-ingest-form-message"), "Scheduled का लागि प्रकाशन समय छान्नुहोस्।");
      return;
    }
    const payload = {
      status,
      scheduled_at: scheduledLocal ? new Date(scheduledLocal).toISOString() : null,
      title: aiIngestForm.elements.ai_title.value.trim() || null,
      summary: aiIngestForm.elements.ai_summary.value.trim(),
      body: aiIngestForm.elements.ai_body.value.trim() || null,
      category,
      tags: readIngestTags(),
      seo_title: aiIngestForm.elements.ai_seo_title.value.trim() || null,
      seo_description: aiIngestForm.elements.ai_seo_description.value.trim() || null,
      is_featured: aiIngestForm.elements.is_featured.checked,
      is_breaking: aiIngestForm.elements.is_breaking.checked,
    };
    if (status === "published" && !await confirmAction({
      title: "तुरुन्त प्रकाशन",
      message: "यो AI draft तुरुन्तै website मा प्रकाशित गर्ने?",
      confirmLabel: "प्रकाशित गर्नुहोस्",
    })) return;
    await runIngestAction(async (ingestId) => {
      showNotice($("#ai-ingest-form-message"), "Article बनाइँदैछ…");
      await apiRequest(`/news-pipeline/ingestions/${ingestId}/convert`, { method: "POST", body: JSON.stringify(payload) });
      aiIngestDialog.close();
      setAiMessage("AI draft लाई article मा रूपान्तरण गरियो।", true);
      await Promise.all([loadAiIngestions(), loadNews(), loadOverview(), loadAiStatus()]);
    });
  });

  $("#new-ai-draft").addEventListener("click", () => {
    aiDraftForm.reset();
    aiDraftForm.elements.language.value = "ne";
    $("#ai-draft-form-message").textContent = "";
    aiDraftDialog.showModal();
  });

  aiDraftForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = {
      source_name: aiDraftForm.elements.source_name.value.trim() || null,
      source_url: aiDraftForm.elements.source_url.value.trim() || null,
      title: aiDraftForm.elements.title.value.trim() || null,
      content: aiDraftForm.elements.content.value.trim(),
      category_hint: aiDraftForm.elements.category_hint.value.trim() || null,
      language: aiDraftForm.elements.language.value.trim() || "ne",
      image_url: aiDraftForm.elements.image_url.value.trim() || null,
    };
    showNotice($("#ai-draft-form-message"), "AI analysis हुँदैछ…");
    await runBusy(aiDraftForm, async () => {
      try {
        const result = await apiRequest("/news-pipeline/drafts", { method: "POST", body: JSON.stringify(payload) });
        aiDraftDialog.close();
        openIngestDialog(result.item);
        await Promise.all([loadAiIngestions(), loadAiStatus()]);
      } catch (error) {
        showNotice($("#ai-draft-form-message"), readableError(error));
      }
    });
  });

  $("#refresh-ai-sources").addEventListener("click", (event) => runBusy(event.currentTarget, loadAiSources));
  $("#refresh-ai-ingestions").addEventListener("click", (event) => runBusy(event.currentTarget, loadAiIngestions));
  $("#ai-ingest-status-filter").addEventListener("change", () => {
    aiIngestionsPager.reset();
    loadAiIngestions();
  });
  $("#ai-ingest-search").addEventListener("input", debounce(() => {
    aiIngestionsPager.reset();
    loadAiIngestions();
  }, 250));

  // ---- 4P Radio: playlist, station settings and what is on air ----
  const radioKindLabels = { nepali: "Nepali song", hindi: "Hindi song", bhajan: "Bhajan" };
  let radioTracks = [];
  let radioLoadSequence = 0;
  const radioUploadForm = $("#radio-upload-form");
  const radioSettingsForm = $("#radio-settings-form");
  const radioPreview = new Audio();
  radioPreview.preload = "none";
  let radioPreviewId = null;
  const formatDuration = (seconds) => {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  };

  async function loadRadio() {
    if (!can("radio.manage") || !$("#radio-management")) return;
    const sequence = ++radioLoadSequence;
    try {
      const result = await apiRequest("/radio/tracks");
      if (sequence !== radioLoadSequence) return;
      radioTracks = result.items || [];
      const counts = result.counts || {};
      $("#radio-counts").replaceChildren(
        buildMetricCard("Nepali songs", Number(counts.nepali || 0).toLocaleString(), "radio"),
        buildMetricCard("Hindi songs", Number(counts.hindi || 0).toLocaleString(), "radio"),
        buildMetricCard("Bhajans", Number(counts.bhajan || 0).toLocaleString(), "radio"),
      );
      renderRadioOnAir(result);
      fillRadioSettings(result.settings);
      renderRadioTracks();
      showNotice($("#radio-message"), "");
    } catch (error) {
      if (sequence !== radioLoadSequence) return;
      showNotice($("#radio-message"), `4P Radio लोड भएन: ${readableError(error)}`);
    }
  }

  function renderRadioOnAir(result) {
    const title = $("#radio-onair-title");
    const meta = $("#radio-onair-meta");
    const skip = $("#radio-skip");
    const onAir = result.on_air;
    if (!result.settings?.is_enabled) {
      title.textContent = "Station is off";
      meta.textContent = "Turn it on in Station settings to start broadcasting.";
    } else if (!onAir) {
      title.textContent = "No songs yet";
      meta.textContent = "Upload songs below. The station starts as soon as the first song is added.";
    } else {
      title.textContent = [onAir.track.title, onAir.track.artist].filter(Boolean).join(" — ");
      meta.textContent = [
        radioKindLabels[onAir.track.kind] || onAir.track.kind,
        onAir.slot === "bhajan" ? "Bhajan hours" : "Daytime mix",
        `${formatDuration(onAir.remaining_seconds)} left of ${formatDuration(onAir.track.duration_seconds)}`,
      ].join(" · ");
    }
    skip.disabled = !onAir;
  }

  function fillRadioSettings(settings) {
    if (!settings || radioSettingsForm.contains(document.activeElement)) return;
    radioSettingsForm.elements.is_enabled.checked = Boolean(settings.is_enabled);
    radioSettingsForm.elements.bhajan_start.value = settings.bhajan_start || "05:00";
    radioSettingsForm.elements.bhajan_end.value = settings.bhajan_end || "08:00";
    radioSettingsForm.elements.nepali_share.value = settings.nepali_share ?? 70;
  }

  function renderRadioTracks() {
    const body = $("#radio-tracks-body");
    const search = ($("#radio-search").value || "").trim().toLowerCase();
    const kind = $("#radio-kind-filter").value;
    const rows = radioTracks.filter((track) => (!kind || track.kind === kind)
      && (!search || `${track.title} ${track.artist || ""}`.toLowerCase().includes(search)));
    body.replaceChildren();
    if (!rows.length) {
      renderEmptyRow(body, radioTracks.length ? "No songs match this search." : "No songs yet. Add the first song above.", 6);
      return;
    }
    rows.forEach((track) => {
      const row = document.createElement("tr");
      const song = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = track.title;
      song.append(name);
      if (track.artist) {
        const artist = document.createElement("small");
        artist.className = "muted";
        artist.textContent = ` · ${track.artist}`;
        song.append(artist);
      }
      addCell(row, song);

      const kindSelect = document.createElement("select");
      kindSelect.setAttribute("aria-label", `Type for ${track.title}`);
      Object.entries(radioKindLabels).forEach(([value, label]) => kindSelect.append(new Option(label, value, false, value === track.kind)));
      kindSelect.dataset.radioKind = track.id;
      addCell(row, kindSelect);
      addCell(row, formatDuration(track.duration_seconds));
      addCell(row, Number(track.play_count || 0).toLocaleString());
      const status = document.createElement("span");
      status.className = `status-badge${track.is_active ? " published" : ""}`;
      status.textContent = track.is_active ? "On" : "Off";
      addCell(row, status);

      const actions = document.createElement("div");
      actions.className = "row-actions";
      const button = (label, action) => {
        const control = document.createElement("button");
        control.type = "button";
        control.className = action === "delete" ? "row-action danger" : "row-action";
        control.textContent = label;
        control.dataset.radioAction = action;
        control.dataset.radioId = track.id;
        return control;
      };
      actions.append(
        button(radioPreviewId === track.id && !radioPreview.paused ? "Stop" : "Preview", "preview"),
        button("Rename", "rename"),
        button(track.is_active ? "Turn off" : "Turn on", "toggle"),
        button("Delete", "delete"),
      );
      addCell(row, actions);
      body.append(row);
    });
  }

  async function updateRadioTrack(id, changes, successMessage) {
    try {
      await apiRequest(`/radio/tracks/${id}`, { method: "PATCH", body: JSON.stringify(changes) });
      showNotice($("#radio-message"), successMessage, true);
      await loadRadio();
    } catch (error) {
      showNotice($("#radio-message"), `Song update भएन: ${readableError(error)}`);
      await loadRadio();
    }
  }

  // Reads the song length from the file itself; the station needs it to know when a song ends.
  function readAudioDuration(file) {
    return new Promise((resolve) => {
      const probe = document.createElement("audio");
      const url = URL.createObjectURL(file);
      const done = (value) => { URL.revokeObjectURL(url); resolve(value); };
      probe.preload = "metadata";
      probe.addEventListener("loadedmetadata", () => done(Number.isFinite(probe.duration) ? probe.duration : null), { once: true });
      probe.addEventListener("error", () => done(null), { once: true });
      probe.src = url;
    });
  }

  // ---- Bulk upload: choose many files, review each one, then upload them in turn ----
  const RADIO_MAX_BYTES = 40 * 1024 * 1024;
  let radioQueue = []; // { id, file, title, artist, kind, duration, status, message }
  let radioQueueSeq = 0;
  let radioUploading = false;
  const titleFromFileName = (name) => name.replace(/\.[^.]+$/, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Untitled";
  const radioQueueLabels = {
    reading: ["Reading length…", "pending"],
    ready: ["Ready", ""],
    invalid: ["Can't use", "rejected"],
    uploading: ["Uploading…", "pending"],
    done: ["Added", "published"],
    failed: ["Failed", "rejected"],
  };
  const radioQueueLocked = (item) => radioUploading || item.status === "uploading" || item.status === "done";

  function renderRadioQueue() {
    const wrap = $("#radio-upload-queue");
    if (!wrap) return;
    // Keep the cursor where it was: rows re-render as lengths are read.
    const active = document.activeElement;
    const focus = active?.dataset?.queueId
      ? { id: active.dataset.queueId, field: active.dataset.queueField, start: active.selectionStart, end: active.selectionEnd }
      : null;
    wrap.hidden = radioQueue.length === 0;
    const body = $("#radio-upload-body");
    body.replaceChildren();
    radioQueue.forEach((item) => {
      const row = document.createElement("tr");
      const locked = radioQueueLocked(item) || item.status === "invalid";
      const field = (name, value) => {
        const input = document.createElement("input");
        input.type = "text";
        input.maxLength = 200;
        input.value = value;
        input.dataset.queueId = String(item.id);
        input.dataset.queueField = name;
        input.disabled = locked;
        input.setAttribute("aria-label", `${name === "title" ? "Title" : "Singer"} for ${item.file.name}`);
        return input;
      };
      addCell(row, field("title", item.title));
      addCell(row, field("artist", item.artist));
      const kind = document.createElement("select");
      Object.entries(radioKindLabels).forEach(([value, label]) => kind.append(new Option(label, value, false, value === item.kind)));
      kind.dataset.queueId = String(item.id);
      kind.dataset.queueField = "kind";
      kind.disabled = locked;
      kind.setAttribute("aria-label", `Type for ${item.file.name}`);
      addCell(row, kind);
      addCell(row, item.duration ? formatDuration(item.duration) : "—");
      const status = document.createElement("span");
      const [label, tone] = radioQueueLabels[item.status] || [item.status, ""];
      status.className = `status-badge${tone ? ` ${tone}` : ""}`;
      status.textContent = label;
      const statusCell = addCell(row, status);
      if (item.message) {
        const note = document.createElement("small");
        note.className = "radio-upload-note";
        note.textContent = item.message;
        statusCell.append(note);
      }
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "row-action";
      remove.textContent = "×";
      remove.dataset.queueRemove = String(item.id);
      remove.disabled = radioQueueLocked(item) && item.status !== "done";
      remove.setAttribute("aria-label", `Remove ${item.file.name} from the list`);
      addCell(row, remove);
      body.append(row);
    });
    const ready = radioQueue.filter((item) => item.status === "ready" || (item.status === "failed" && item.duration)).length;
    const reading = radioQueue.filter((item) => item.status === "reading").length;
    $("#radio-upload-count").textContent = `(${radioQueue.length})`;
    const startButton = $("#radio-upload-start");
    startButton.disabled = radioUploading || ready === 0 || reading > 0;
    startButton.lastChild.textContent = ` Upload all (${ready})`;
    $("#radio-upload-clear").disabled = radioUploading;
    if (focus) {
      const target = body.querySelector(`[data-queue-id="${focus.id}"][data-queue-field="${focus.field}"]`);
      if (target && !target.disabled) {
        target.focus({ preventScroll: true });
        if (typeof focus.start === "number" && target.setSelectionRange) target.setSelectionRange(focus.start, focus.end);
      }
    }
  }

  async function queueRadioFiles(files) {
    const form = radioUploadForm.elements;
    const added = files.map((file) => {
      const tooBig = file.size > RADIO_MAX_BYTES;
      return {
        id: ++radioQueueSeq, file, title: titleFromFileName(file.name), artist: form.artist.value.trim(), kind: form.kind.value,
        duration: null, status: tooBig ? "invalid" : "reading", message: tooBig ? "Larger than 40 MB" : "",
      };
    });
    radioQueue.push(...added);
    renderRadioQueue();
    $("#radio-upload-summary").textContent = `${added.length} file(s) added to the list. Reading their lengths…`;
    for (const item of added) {
      if (item.status !== "reading") continue;
      const duration = await readAudioDuration(item.file);
      if (!radioQueue.includes(item)) continue;
      if (!duration || duration < 5) {
        item.status = "invalid";
        item.message = "Not a playable MP3, M4A, AAC or OGG file";
      } else if (duration > 7200) {
        item.status = "invalid";
        item.message = "Longer than 2 hours";
      } else {
        item.duration = Math.round(duration);
        item.status = "ready";
      }
      renderRadioQueue();
    }
    const ready = radioQueue.filter((item) => item.status === "ready").length;
    $("#radio-upload-summary").textContent = ready ? `${ready} song(s) ready. Check the titles, then press Upload all.` : "";
  }

  if (radioUploadForm) {
    radioUploadForm.addEventListener("submit", (event) => event.preventDefault());
    radioUploadForm.elements.files.addEventListener("change", () => {
      const input = radioUploadForm.elements.files;
      const files = [...input.files];
      input.value = ""; // so the same files can be chosen again later
      if (files.length) queueRadioFiles(files);
    });
    // The batch type/singer apply to every song still waiting in the list.
    radioUploadForm.elements.kind.addEventListener("change", () => {
      radioQueue.forEach((item) => { if (!radioQueueLocked(item)) item.kind = radioUploadForm.elements.kind.value; });
      renderRadioQueue();
    });
    radioUploadForm.elements.artist.addEventListener("change", () => {
      const artist = radioUploadForm.elements.artist.value.trim();
      radioQueue.forEach((item) => { if (!radioQueueLocked(item)) item.artist = artist; });
      renderRadioQueue();
    });
  }

  const findQueued = (id) => radioQueue.find((item) => String(item.id) === String(id));
  $("#radio-upload-body")?.addEventListener("input", (event) => {
    const item = findQueued(event.target.dataset.queueId);
    if (item && ["title", "artist"].includes(event.target.dataset.queueField)) item[event.target.dataset.queueField] = event.target.value;
  });
  $("#radio-upload-body")?.addEventListener("change", (event) => {
    const item = findQueued(event.target.dataset.queueId);
    if (item && event.target.dataset.queueField === "kind") item.kind = event.target.value;
  });
  $("#radio-upload-body")?.addEventListener("click", (event) => {
    const remove = event.target.closest("[data-queue-remove]");
    if (!remove) return;
    radioQueue = radioQueue.filter((item) => String(item.id) !== remove.dataset.queueRemove);
    renderRadioQueue();
  });
  $("#radio-upload-clear")?.addEventListener("click", () => {
    radioQueue = [];
    $("#radio-upload-summary").textContent = "";
    renderRadioQueue();
  });

  $("#radio-upload-start")?.addEventListener("click", async () => {
    const pending = radioQueue.filter((item) => item.status === "ready" || (item.status === "failed" && item.duration));
    if (!pending.length) return;
    radioUploading = true;
    let added = 0;
    let failed = 0;
    for (const [index, item] of pending.entries()) {
      $("#radio-upload-summary").textContent = `Uploading ${index + 1} of ${pending.length}: ${item.title}…`;
      if (!item.title.trim()) {
        item.status = "failed";
        item.message = "Enter a title";
        failed += 1;
        renderRadioQueue();
        continue;
      }
      item.status = "uploading";
      item.message = "";
      renderRadioQueue();
      const data = new FormData();
      data.append("title", item.title.trim());
      if (item.artist.trim()) data.append("artist", item.artist.trim());
      data.append("kind", item.kind);
      data.append("duration_seconds", String(item.duration));
      data.append("file", item.file, item.file.name);
      try {
        await apiRequest("/radio/tracks", { method: "POST", body: data });
        item.status = "done";
        added += 1;
      } catch (error) {
        item.status = "failed";
        item.message = readableError(error);
        failed += 1;
      }
      renderRadioQueue();
    }
    radioUploading = false;
    renderRadioQueue();
    const summary = `${added} song(s) added${failed ? `, ${failed} failed — fix them and press Upload all again` : ""}.`;
    $("#radio-upload-summary").textContent = summary;
    showNotice($("#radio-message"), summary, failed === 0);
    await loadRadio();
  });
  window.addEventListener("beforeunload", (event) => {
    if (!radioUploading) return;
    event.preventDefault();
    event.returnValue = "";
  });

  // ---- Export: every song in one ZIP (with playlist.csv), or the playlist alone ----
  $("#radio-export-zip")?.addEventListener("click", async (event) => {
    await runBusy(event.currentTarget, async () => {
      showNotice($("#radio-message"), "ZIP तयार हुँदैछ… धेरै गीत भए केही समय लाग्छ।");
      try {
        await downloadFile("/radio/export.zip", "4p-radio.zip");
        showNotice($("#radio-message"), "All songs downloaded as a ZIP (with playlist.csv inside).", true);
      } catch (error) {
        showNotice($("#radio-message"), `Export भएन: ${readableError(error)}`);
      }
    });
  });
  $("#radio-export-csv")?.addEventListener("click", async (event) => {
    await runBusy(event.currentTarget, async () => {
      try {
        await downloadFile("/radio/export.csv", "4p-radio-playlist.csv");
        showNotice($("#radio-message"), "Playlist downloaded as CSV.", true);
      } catch (error) {
        showNotice($("#radio-message"), `Export भएन: ${readableError(error)}`);
      }
    });
  });

  radioSettingsForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = radioSettingsForm.elements;
    await runBusy(radioSettingsForm, async () => {
      try {
        await apiRequest("/radio/settings", {
          method: "PUT",
          body: JSON.stringify({
            is_enabled: form.is_enabled.checked,
            bhajan_start: form.bhajan_start.value,
            bhajan_end: form.bhajan_end.value,
            nepali_share: Number(form.nepali_share.value),
          }),
        });
        document.activeElement?.blur();
        showNotice($("#radio-message"), "Station settings सुरक्षित भयो।", true);
        await loadRadio();
      } catch (error) {
        showNotice($("#radio-message"), `Settings save भएन: ${readableError(error)}`);
      }
    });
  });

  $("#radio-skip")?.addEventListener("click", async (event) => {
    await runBusy(event.currentTarget, async () => {
      try {
        await apiRequest("/radio/skip", { method: "POST" });
        showNotice($("#radio-message"), "Next song is now on air.", true);
        await loadRadio();
      } catch (error) {
        showNotice($("#radio-message"), `Skip भएन: ${readableError(error)}`);
      }
    });
  });

  $("#refresh-radio")?.addEventListener("click", () => loadRadio());
  $("#radio-search")?.addEventListener("input", debounce(renderRadioTracks, 150));
  $("#radio-kind-filter")?.addEventListener("change", renderRadioTracks);

  $("#radio-tracks-body")?.addEventListener("change", (event) => {
    const select = event.target.closest("[data-radio-kind]");
    if (!select) return;
    updateRadioTrack(select.dataset.radioKind, { kind: select.value }, `Type changed to ${radioKindLabels[select.value]}.`);
  });

  radioPreview.addEventListener("ended", () => { radioPreviewId = null; renderRadioTracks(); });
  $("#radio-tracks-body")?.addEventListener("click", async (event) => {
    const control = event.target.closest("[data-radio-action]");
    if (!control) return;
    const track = radioTracks.find((item) => item.id === control.dataset.radioId);
    if (!track) return;
    const action = control.dataset.radioAction;
    if (action === "preview") {
      if (radioPreviewId === track.id && !radioPreview.paused) {
        radioPreview.pause();
        radioPreviewId = null;
      } else {
        radioPreview.src = track.url;
        radioPreviewId = track.id;
        radioPreview.play().catch(() => {
          radioPreviewId = null;
          showNotice($("#radio-message"), "This song could not be previewed.");
          renderRadioTracks();
        });
      }
      renderRadioTracks();
      return;
    }
    if (action === "rename") {
      const title = await askDialog({
        title: "Rename song",
        confirmLabel: "Save",
        input: { label: "Song title", value: track.title, maxLength: 200, validate: (value) => (value.trim() ? "" : "Enter a title.") },
      });
      if (title === null || title === track.title) return;
      await updateRadioTrack(track.id, { title }, "Song renamed.");
      return;
    }
    if (action === "toggle") {
      await updateRadioTrack(track.id, { is_active: !track.is_active }, track.is_active ? "Song turned off." : "Song turned on.");
      return;
    }
    if (action === "delete") {
      const confirmed = await confirmAction({
        title: "Delete song?",
        message: `"${track.title}" and its audio file will be removed from 4P Radio.`,
        confirmLabel: "Delete",
        tone: "danger",
      });
      if (!confirmed) return;
      try {
        if (radioPreviewId === track.id) { radioPreview.pause(); radioPreviewId = null; }
        await apiRequest(`/radio/tracks/${track.id}`, { method: "DELETE" });
        showNotice($("#radio-message"), "Song deleted.", true);
        await loadRadio();
      } catch (error) {
        showNotice($("#radio-message"), `Delete भएन: ${readableError(error)}`);
      }
    }
  });

  // Each loader returns early when the signed-in user lacks its permission (see applyPermissions),
  // so restricted staff no longer trigger a burst of 403s on startup.
  async function initializeDashboard() {
    await Promise.all([
      loadOverview(),
      loadNews(),
      loadNewsCategories(),
      loadManagedNewsCategories(),
      sectionAvailable("ai-news-desk") ? loadAiStatus() : null,
      loadAiSources(),
      loadAiIngestions(),
      loadDirectoryListings(),
      loadContentModule("jobs"),
      loadContentModule("marketplace"),
      loadEnquiries(),
      sectionAvailable("call-center-management") ? loadCallCenter() : null,
      loadNotifications(),
      loadPayments(),
      loadGatewaySettings(),
      loadPremiumWalletQrSettings(),
      loadSubscriptions(),
      loadAds(),
      loadAdSpaces(),
      loadAdAdvertisers(),
      loadAnalytics(),
      loadVisitorProfiles(),
      loadMedia(),
      loadRadio(),
      loadAccounts(),
      loadStaffRoles(),
      loadActivitySecurity(),
    ]);
  }

  if (passwordResetToken) {
    showAuthForm(passwordResetForm);
  } else {
    openExistingSession();
  }
})();
(() => {
  // Back-to-top button: appears after about one screen of scrolling.
  const backToTop = document.querySelector(".back-to-top");
  if (!backToTop) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ticking = false;
  const sync = () => {
    ticking = false;
    const show = window.scrollY > Math.max(400, window.innerHeight * 0.8);
    backToTop.hidden = false;
    backToTop.classList.toggle("is-visible", show);
    // Keep the hidden state out of the tab order and accessibility tree.
    backToTop.inert = !show;
    backToTop.setAttribute("aria-hidden", String(!show));
  };
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(sync);
  }, { passive: true });
  window.addEventListener("resize", sync, { passive: true });
  backToTop.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "auto" : "smooth" });
    // Continue keyboard navigation from the top of the content.
    document.getElementById("main-content")?.focus({ preventScroll: true });
  });
  sync();
})();
