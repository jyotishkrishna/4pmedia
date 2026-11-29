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
      }
      if (field.validity.valid) {
        field.removeAttribute("aria-invalid");
      } else {
        field.setAttribute("aria-invalid", "true");
        invalidField ||= field;
      }
    });
    if (!invalidField && !form.checkValidity()) invalidField = form.querySelector(":invalid");
    if (invalidField) {
      event.preventDefault();
      event.stopImmediatePropagation();
      invalidField.reportValidity();
      invalidField.focus();
    }
  }, true);
  document.addEventListener("input", (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
    field.setCustomValidity("");
    field.removeAttribute("aria-invalid");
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
    if (/^(request failed|unknown|internal|unexpected|json)/i.test(message) || /\(HTTP \d+\)/.test(message)) {
      return fallback;
    }
    return message;
  };
  const authScreen = document.getElementById("auth-screen");
  const adminApp = document.getElementById("admin-app");
  const loginForm = document.getElementById("login-form");
  const loginMessage = document.getElementById("login-message");
  const tokenKey = "4p-admin-access-token";
  let accessToken = sessionStorage.getItem(tokenKey) || "";
  let currentUser = null;
  let newsItems = [];
  let jobItems = [];
  let directoryItems = [];
  let marketplaceItems = [];
  let enquiryItems = [];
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
  let accountPage = 1;
  let accountPages = 0;
  let editingNewsId = null;
  let editingRecord = null;
  let editingAdId = null;
  let refundPaymentId = null;
  let renewalSubscriptionId = null;
  let replacingMediaId = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const escapeText = (value) => String(value ?? "");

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
    element.scrollIntoView({ behavior: "smooth", block: "nearest" });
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

  async function refreshAccessToken() {
    const response = await fetch(`${apiBase}/auth/refresh`, { method: "POST", credentials: "include" });
    const data = await jsonBody(response);
    if (!response.ok || !data.accessToken) {
      accessToken = "";
      sessionStorage.removeItem(tokenKey);
      return false;
    }
    accessToken = data.accessToken;
    sessionStorage.setItem(tokenKey, accessToken);
    return true;
  }

  async function apiRequest(path, options = {}, retry = true) {
    const headers = new Headers(options.headers || {});
    if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
    if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
    const response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
    if (response.status === 401 && retry && await refreshAccessToken()) {
      return apiRequest(path, options, false);
    }
    if (!response.ok) {
      const data = await jsonBody(response);
      throw new Error(data.error || `Request failed (${response.status})`);
    }
    if (response.status === 204) return null;
    return parseJsonResponse(response);
  }

  function showLogin(message = "") {
    authScreen.hidden = false;
    adminApp.hidden = true;
    showNotice(loginMessage, message);
  }

  function showAdmin(user) {
    currentUser = user;
    authScreen.hidden = true;
    adminApp.hidden = false;
    $("#user-name").textContent = user.fullName || user.email || "Staff";
    $("#user-role").textContent = (user.roles || []).join(", ") || "Staff account";
    const credentialsPanel = $("#superadmin-credentials");
    const isSuperAdmin = (user.roles || []).includes("super_admin");
    credentialsPanel.hidden = !isSuperAdmin;
    $("#premium-wallet-qr-panel").hidden = !isSuperAdmin;
    $("#superadmin-identity").textContent = user.fullName
      ? `${user.fullName}${user.email ? ` · ${user.email}` : ""}`
      : user.email || "Super Admin account";
  }

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showNotice(loginMessage, "लगइन हुँदैछ…");
    const formData = new FormData(loginForm);
    try {
      const session = await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: formData.get("email"),
          password: formData.get("password"),
        }),
      }, false);
      if (session.user?.accountType !== "staff") {
        throw new Error("Admin dashboard staff account का लागि मात्र उपलब्ध छ।");
      }
      accessToken = session.accessToken;
      sessionStorage.setItem(tokenKey, accessToken);
      showAdmin(session.user);
      await initializeDashboard();
    } catch (error) {
      const offline = error instanceof TypeError;
      showNotice(loginMessage, offline
        ? `सर्भरसँग जडान हुन सकेन (${apiBase})। Backend चलिरहेको छ कि जाँच्नुहोस्।`
        : readableError(error));
    }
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

  async function openExistingSession() {
    if (!accessToken && !await refreshAccessToken()) {
      showLogin();
      return;
    }
    try {
      const user = await apiRequest("/auth/me");
      if (user.accountType !== "staff") throw new Error("Staff access required");
      showAdmin(user);
      await initializeDashboard();
    } catch {
      accessToken = "";
      sessionStorage.removeItem(tokenKey);
      showLogin();
    }
  }

  $("#logout-button").addEventListener("click", async () => {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } catch (error) {
      console.warn("Server logout could not be completed.", error);
    }
    accessToken = "";
    sessionStorage.removeItem(tokenKey);
    currentUser = null;
    showLogin("तपाईं logout हुनुभयो।");
  });

  async function fetchCount(path) {
    const response = await apiRequest(path);
    return response.pagination.total;
  }

  const metricDefinitions = [
    { id: "users", label: "Total Accounts", icon: "♙", path: "/users?limit=1", note: "Users, businesses and admins" },
    { id: "businesses", label: "Businesses", icon: "⌂", path: "/content/directory?limit=1", note: "Business directory listings" },
    { id: "jobs", label: "Jobs / Vacancies", icon: "▰", path: "/content/jobs?limit=1", note: "Vacancy records" },
    { id: "applications", label: "Job Applications", icon: "▣", path: "/submissions/job_application?limit=1", note: "CV सहित रोजगारी आवेदन" },
    { id: "listings", label: "Buy & Sell Listings", icon: "⇄", path: "/content/marketplace?limit=1", note: "Marketplace listings" },
    { id: "requests", label: "Buy Requests / Enquiries", icon: "⌕", path: "/submissions/buy_request?limit=1", note: "किनबेचका किनुको अनुरोध" },
    { id: "enquiries", label: "Leads & Enquiries", icon: "✉", note: "सबै आवेदन र अनुरोध" },
    { id: "news", label: "Content", icon: "▤", path: "/content/news?limit=1", note: "News articles" },
    { id: "ads", label: "Advertisements", icon: "▧", note: "Ad campaigns" },
    { id: "premium", label: "Premium Listings", icon: "★", note: "Premium subscriptions" },
    { id: "payments", label: "Payments", icon: "₨", note: "Payment transactions" },
    { id: "pending", label: "Pending Approvals", icon: "◷", pending: true, note: "तपाईंको अनुमति भएका modules" },
    { id: "reports", label: "Reports / Complaints", icon: "⚑", note: "Reports module उपलब्ध छैन।" },
    { id: "traffic", label: "Website Visitors", icon: "⌁", note: "Last 30 days" },
  ];

  const metricTargets = {
    users: "#users-management",
    businesses: "#jobs-management",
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
      const target = metricTargets[metric.id];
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
      icon.textContent = metric.icon;
      top.append(label, icon);
      const number = document.createElement("strong");
      number.className = "metric-value";
      number.textContent = value === undefined ? "—" : value.toLocaleString();
      const note = document.createElement("small");
      note.className = "metric-note";
      note.textContent = value === undefined ? metric.note : metric.note;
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
    const requests = await Promise.allSettled(countPaths.map(([, path]) => fetchCount(path)));
    requests.forEach((result, index) => {
      if (result.status === "fulfilled") values[countPaths[index][0]] = result.value;
    });
    const enquiryCounts = await Promise.allSettled([
      fetchCount("/submissions/contact?limit=1"),
      fetchCount("/submissions/research?limit=1"),
      fetchCount("/submissions/business_enquiry?limit=1"),
      fetchCount("/submissions/job_application?limit=1"),
      fetchCount("/submissions/buy_request?limit=1"),
    ]);
    const visibleEnquiryCounts = enquiryCounts.filter((result) => result.status === "fulfilled");
    if (visibleEnquiryCounts.length) {
      values.enquiries = visibleEnquiryCounts.reduce((sum, result) => sum + result.value, 0);
    }
    if (enquiryCounts[3].status === "fulfilled") values.applications = enquiryCounts[3].value;
    if (enquiryCounts[4].status === "fulfilled") values.requests = enquiryCounts[4].value;
    const analyticsCount = await Promise.allSettled([
      apiRequest("/analytics/summary?days=30"),
    ]);
    if (analyticsCount[0].status === "fulfilled") {
      values.traffic = Number(analyticsCount[0].value.metrics.visitors);
    }
    const pendingPaths = [
      "/content/directory?status=pending&limit=1",
      "/content/jobs?status=pending&limit=1",
      "/content/marketplace?status=pending&limit=1",
      "/content/news?status=pending&limit=1",
      "/ads?status=pending&limit=1",
    ];
    const pendingResults = await Promise.allSettled(pendingPaths.map(fetchCount));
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
  const formatDate = (value) => value ? new Date(value).toLocaleDateString() : "—";
  const getFormValue = (form, name) => String(new FormData(form).get(name) || "").trim();

  async function loadPayments() {
    showNotice($("#payments-message"), "Payment records लोड हुँदैछ…");
    const params = new URLSearchParams({ limit: "100" });
    if ($("#payment-status-filter").value) params.set("status", $("#payment-status-filter").value);
    if ($("#payment-type-filter").value) params.set("transaction_type", $("#payment-type-filter").value);
    try {
      const result = await apiRequest(`/payments?${params}`);
      paymentItems = result.items;
      renderPayments();
      showNotice($("#payments-message"), `${result.pagination.total} transaction records`, true);
    } catch (error) {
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
      const row = document.createElement("tr");
      const cell = addCell(row, "Payment records भेटिएन।", "empty-cell");
      cell.colSpan = 7;
      body.append(row);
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
      if (payment.status === "pending" && ["esewa", "khalti"].includes(payment.gateway)) {
        actions.append(actionButton("Checkout", "start-checkout", payment.id));
      }
      if (payment.status === "success" && payment.transaction_type !== "refund") {
        actions.append(actionButton("Refund", "record-refund", payment.id, "delete"));
      }
      if (payment.status === "pending" || payment.status === "failed") {
        const statusSelect = document.createElement("select");
        statusSelect.className = "status-select";
        statusSelect.dataset.paymentId = payment.id;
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
    const container = $("#gateway-settings");
    container.replaceChildren();
    try {
      const result = await apiRequest("/gateways");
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
        card.addEventListener("submit", async (event) => {
          event.preventDefault();
          showNotice($("#payments-message"), `${setting.provider} settings सेभ हुँदैछ…`);
          try {
            await apiRequest(`/gateways/${setting.provider}`, {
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
    if (!currentUser?.roles?.includes("super_admin")) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    container.replaceChildren();
    try {
      const result = await apiRequest("/directory/premium/payment-qr");
      const qrByMethod = new Map(result.items.map((item) => [item.payment_method, item]));
      premiumWalletQrMethods.forEach((method) => {
        const item = qrByMethod.get(method.key);
        const card = document.createElement("form");
        card.className = "premium-wallet-qr-card";
        const heading = document.createElement("strong");
        heading.textContent = method.label;
        card.append(heading);
        if (item?.url) {
          const image = document.createElement("img");
          image.className = "premium-wallet-qr-preview";
          image.src = item.url;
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
            if (!window.confirm(`Remove the ${method.label} QR code?`)) return;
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

  async function loadSubscriptions() {
    try {
      const params = new URLSearchParams({ limit: "100" });
      if ($("#premium-status-filter").value) params.set("status", $("#premium-status-filter").value);
      const [result, notificationResult] = await Promise.allSettled([
        apiRequest(`/premium?${params}`),
        apiRequest("/premium/notifications"),
      ]);
      if (result.status === "rejected") throw result.reason;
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
        showNotice($("#premium-notification-message"), `Expiry notifications लोड भएन: ${notificationResult.reason.message}`);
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
      const row = document.createElement("tr");
      const cell = addCell(row, "Expiry reminder अहिले छैन।", "empty-cell");
      cell.colSpan = 5;
      body.append(row);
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
      const row = document.createElement("tr");
      const cell = addCell(row, "Premium subscription भेटिएन।", "empty-cell");
      cell.colSpan = 6;
      body.append(row);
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
      if (subscription.status !== "cancelled") {
        actions.append(actionButton("Renew", "renew-subscription", subscription.id));
        actions.append(actionButton("Payment", "create-subscription-payment", subscription.id));
      }
      if (subscription.status === "pending") actions.append(actionButton("Activate", "activate-subscription", subscription.id));
      if (subscription.status === "active") actions.append(actionButton("Expire", "expire-subscription", subscription.id));
      addCell(row, actions);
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
    try {
      await apiRequest("/payments", { method: "POST", body: JSON.stringify(payload) });
      $("#payment-dialog").close();
      await loadPayments();
      await loadOverview();
    } catch (error) {
      showNotice($("#payment-form-message"), readableError(error));
    }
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
          window.location.assign(checkout.payment_url);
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
      const rawAmount = window.prompt(
        "Wallet transaction verify गरेर प्राप्त भएको रकम NPR मा लेख्नुहोस्:",
        Number(payment.amount) > 0 ? String(payment.amount) : "",
      );
      if (rawAmount === null) {
        await loadPayments();
        return;
      }
      const amount = Number(rawAmount);
      if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
        select.value = payment.status;
        showNotice($("#payments-message"), "भुक्तानी सफल confirm गर्न सही NPR रकम लेख्नुहोस्।");
        return;
      }
      patch.amount = amount;
    }
    if (!window.confirm(`Payment ${payment.payment_ref} verify गरेर status ${statusLabels[select.value]} बनाउने?`)) {
      await loadPayments();
      return;
    }
    try {
      await apiRequest(`/payments/${payment.id}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      await Promise.all([loadPayments(), loadOverview()]);
    } catch (error) {
      showNotice($("#payments-message"), readableError(error));
      await loadPayments();
    }
  });

  $("#refund-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!refundPaymentId) return;
    const form = event.currentTarget;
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
      await Promise.all([loadPayments(), loadOverview()]);
    } catch (error) {
      showNotice($("#refund-form-message"), readableError(error));
    }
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
    try {
      await apiRequest("/premium", { method: "POST", body: JSON.stringify(payload) });
      $("#subscription-dialog").close();
      await Promise.all([loadSubscriptions(), loadOverview()]);
    } catch (error) {
      showNotice($("#subscription-form-message"), readableError(error));
    }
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
    const patch = button.dataset.action === "activate-subscription"
      ? { status: "active", starts_at: now.toISOString(), expires_at: subscription.expires_at || expiry.toISOString() }
      : { status: "expired" };
    try {
      await apiRequest(`/premium/${subscription.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      await Promise.all([loadSubscriptions(), loadOverview()]);
    } catch (error) {
      showNotice($("#payments-message"), readableError(error));
    }
  });
  $("#renewal-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!renewalSubscriptionId) return;
    const form = event.currentTarget;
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
      await Promise.all([loadSubscriptions(), loadPayments(), loadOverview()]);
    } catch (error) {
      showNotice($("#renewal-form-message"), readableError(error));
    }
  });

  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => {
    document.getElementById(button.dataset.closeDialog).close();
  }));

  $("#refresh-payments").addEventListener("click", () => Promise.all([loadPayments(), loadGatewaySettings()]));
  $("#refresh-premium").addEventListener("click", loadSubscriptions);
  $("#payment-status-filter").addEventListener("change", loadPayments);
  $("#payment-type-filter").addEventListener("change", loadPayments);
  $("#premium-status-filter").addEventListener("change", loadSubscriptions);

  async function loadAds() {
    showNotice($("#ads-message"), "Ad campaigns लोड हुँदैछ…");
    const params = new URLSearchParams({ limit: "100" });
    if ($("#ads-status-filter").value) params.set("status", $("#ads-status-filter").value);
    try {
      const result = await apiRequest(`/ads?${params}`);
      adItems = result.items;
      renderAds();
      showNotice($("#ads-message"), `${result.pagination.total} campaigns`, true);
    } catch (error) {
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
      const row = document.createElement("tr");
      const cell = addCell(row, "Campaign भेटिएन।", "empty-cell");
      cell.colSpan = 7;
      body.append(row);
      return;
    }
    filtered.forEach((ad) => {
      const row = document.createElement("tr");
      const title = document.createElement("div");
      const name = document.createElement("strong");
      name.className = "article-title";
      name.textContent = ad.title;
      title.append(name);
      if (ad.banner_url) {
        const banner = document.createElement("img");
        banner.className = "banner-thumb";
        banner.src = ad.banner_url;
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
      payment.textContent = `Payment: ${ad.payment_status || "N/A"} · NPR ${Number(ad.quoted_amount || 0).toLocaleString()}`;
      cell.append(payment);
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Edit", "edit-ad", ad.id));
      if (ad.status !== "expired" && ad.status !== "rejected") {
        actions.append(actionButton(ad.status === "active" ? "Pause" : "Approve / Activate", ad.status === "active" ? "deactivate-ad" : "activate-ad", ad.id));
      }
      actions.append(actionButton("Delete", "delete-ad", ad.id, "delete"));
      cell.append(actions);
      row.append(cell);
      body.append(row);
    });
  }

  function setAdForm(ad = null) {
    const form = $("#ad-form");
    form.reset();
    editingAdId = ad?.id || null;
    $("#ad-dialog-title").textContent = ad ? "Campaign सम्पादन" : "नयाँ campaign";
    if (ad) {
    ["title", "advertiser_name", "advertiser_email", "advertiser_phone", "ad_space", "banner_url", "creative_type", "creative_url", "sponsored_content", "sponsored_url", "cta_label", "category", "approval_status", "start_date", "end_date", "status", "target_device", "impressions", "clicks"]
        .forEach((name) => {
          if (ad[name] != null) form.elements[name].value = ad[name];
        });
    } else {
      form.elements.start_date.value = new Date().toISOString().slice(0, 10);
      const endDate = new Date();
      endDate.setMonth(endDate.getMonth() + 1);
      form.elements.end_date.value = endDate.toISOString().slice(0, 10);
      form.elements.status.value = "inactive";
    }
    showNotice($("#ad-form-message"), "");
    $("#ad-dialog").showModal();
  }

  $("#new-ad-button").addEventListener("click", () => setAdForm());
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
    showNotice($("#ad-form-message"), "Campaign सेभ हुँदैछ…");
    try {
      const endpoint = editingAdId ? `/ads/${editingAdId}` : "/ads";
      const result = await apiRequest(endpoint, {
        method: editingAdId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      const ad = result.item;
      if (file) {
        const data = new FormData();
        data.append("file", file);
        await apiRequest(`/ads/${ad.id}/banner`, { method: "POST", body: data });
      }
      $("#ad-dialog").close();
      await loadAds();
      await loadOverview();
    } catch (error) {
      showNotice($("#ad-form-message"), readableError(error));
    }
  });

  $("#ads-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const ad = adItems.find((item) => item.id === button.dataset.id);
    if (!ad) return;
    if (button.dataset.action === "edit-ad") {
      setAdForm(ad);
      return;
    }
    if (button.dataset.action === "delete-ad") {
      if (!window.confirm(`"${ad.title}" campaign हटाउने?`)) return;
      try {
        await apiRequest(`/ads/${ad.id}`, { method: "DELETE" });
        await loadAds();
      } catch (error) {
        showNotice($("#ads-message"), readableError(error));
      }
      return;
    }
    const nextStatus = button.dataset.action === "activate-ad" ? "active" : "inactive";
    try {
      await apiRequest(`/ads/${ad.id}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
      await loadAds();
    } catch (error) {
      showNotice($("#ads-message"), readableError(error));
    }
  });
  $("#refresh-ads").addEventListener("click", loadAds);
  $("#ads-search").addEventListener("input", renderAds);
  $("#ads-status-filter").addEventListener("change", loadAds);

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

  async function loadAdSpaces() {
    const body = $("#ad-spaces-table-body");
    try {
      const result = await apiRequest("/ads/admin/spaces");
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
        actionCell.append(actionButton("Save", "save-ad-space", space.placement_key));
        row.append(actionCell);
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Placement settings लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 5;
      body.append(row);
    }
  }

  $("#ad-spaces-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="save-ad-space"]');
    if (!button) return;
    const row = button.closest("tr");
    try {
      await apiRequest(`/ads/admin/spaces/${button.dataset.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          daily_price: Number(row.querySelector('input[type="number"]').value),
          cooldown_hours: Number(row.querySelectorAll('input[type="number"]')[1].value),
          is_active: row.querySelector('input[type="checkbox"]').checked,
        }),
      });
      showNotice($("#ads-message"), "Placement settings सेभ गरियो।", true);
    } catch (error) {
      showNotice($("#ads-message"), `Placement सेभ भएन: ${readableError(error)}`);
    }
  });

  async function loadAdAdvertisers() {
    const body = $("#ad-advertisers-table-body");
    try {
      const result = await apiRequest("/ads/admin/advertisers");
      body.replaceChildren();
      if (!result.items.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Advertiser account भेटिएन।", "empty-cell");
        cell.colSpan = 5;
        body.append(row);
        return;
      }
      result.items.forEach((advertiser) => {
        const row = document.createElement("tr");
        addCell(row, `${advertiser.full_name}${advertiser.created_at ? ` · ${formatDate(advertiser.created_at)}` : ""}`);
        addCell(row, [advertiser.email, advertiser.phone].filter(Boolean).join(" · ") || "—");
        addCell(row, advertiser.campaign_count);
        addCell(row, makeBadge(advertiser.is_active ? "active" : "inactive"));
        const actions = document.createElement("td");
        actions.append(actionButton(advertiser.is_active ? "Deactivate" : "Activate", "toggle-advertiser", advertiser.id));
        row.append(actions);
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Advertiser accounts लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 5;
      body.append(row);
    }
  }

  $("#ad-advertisers-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="toggle-advertiser"]');
    if (!button) return;
    const row = button.closest("tr");
    const disabling = button.textContent === "Deactivate";
    if (disabling && !window.confirm("यो advertiser account deactivate गर्ने?")) return;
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

  $("#ads-report-download").addEventListener("click", async (event) => {
    event.preventDefault();
    try {
      const response = await fetch(`${apiBase}/ads/report.csv`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!response.ok) {
        const error = await jsonBody(response);
        throw new Error(error.error || `Request failed (${response.status})`);
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "4p-advertising-report.csv";
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showNotice($("#ads-message"), `Campaign report डाउनलोड भएन: ${readableError(error)}`);
    }
  });

  async function loadAnalytics() {
    const days = $("#analytics-days").value;
    showNotice($("#analytics-message"), "Analytics report लोड हुँदैछ…");
    try {
      const result = await apiRequest(`/analytics/summary?days=${encodeURIComponent(days)}`);
      const metricLabels = [
        ["visitors", "Visitors", "♙"],
        ["page_views", "Page views", "▤"],
        ["clicks", "Clicks", "↗"],
        ["scroll_50s", "50% scrolls", "⇩"],
        ["news_clicks", "News clicks", "▣"],
        ["business_profile_views", "Business profile views", "⌂"],
        ["job_application_clicks", "Job application clicks", "▰"],
        ["buysell_enquiries", "Buy & Sell enquiries", "⇄"],
        ["call_clicks", "Call clicks", "☎"],
        ["whatsapp_clicks", "WhatsApp clicks", "◉"],
        ["website_clicks", "Website clicks", "↗"],
        ["ad_impressions", "Ad impressions", "▧"],
        ["ad_clicks", "Ad clicks", "⌖"],
        ["premium_conversions", "Premium conversions", "★"],
      ];
      const grid = $("#analytics-grid");
      grid.replaceChildren();
      metricLabels.forEach(([key, label, icon]) => {
        const card = document.createElement("article");
        card.className = "metric-card";
        const top = document.createElement("div");
        top.className = "metric-top";
        const metricLabel = document.createElement("span");
        metricLabel.className = "metric-label";
        metricLabel.textContent = label;
        const metricIcon = document.createElement("span");
        metricIcon.className = "metric-icon";
        metricIcon.textContent = icon;
        top.append(metricLabel, metricIcon);
        const value = document.createElement("strong");
        value.className = "metric-value";
        value.textContent = Number(result.metrics[key] || 0).toLocaleString();
        card.append(top, value);
        grid.append(card);
      });
      const topNewsBody = $("#top-news-table");
      topNewsBody.replaceChildren();
      if (!result.top_news.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "यो अवधिमा news clicks छैन।", "empty-cell");
        cell.colSpan = 2;
        topNewsBody.append(row);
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
      showNotice($("#analytics-message"), `Analytics load भएन: ${readableError(error)}`);
      $("#analytics-grid").replaceChildren();
    }
  }

  async function loadVisitorProfiles() {
    const message = $("#visitor-profiles-message");
    const body = $("#visitor-profiles-table");
    try {
      const result = await apiRequest("/analytics/profiles");
      body.replaceChildren();
      if (!result.items.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Visitor profiles छैनन्।", "empty-cell");
        cell.colSpan = 8;
        body.append(row);
      } else {
        result.items.forEach((profile) => {
          const row = document.createElement("tr");
          addCell(row, profile.name);
          addCell(row, `${profile.email} / ${profile.phone}`);
          addCell(row, profile.interest);
          addCell(row, profile.behavior_tracking_consent ? "सहमत" : "असहमत");
          addCell(row, Number(profile.page_views).toLocaleString());
          addCell(row, Number(profile.clicks).toLocaleString());
          addCell(row, Number(profile.scroll_50s).toLocaleString());
          addCell(row, profile.last_activity_at ? new Date(profile.last_activity_at).toLocaleString() : "—");
        });
      }
      showNotice(message, `${result.items.length} visitor profile देखाइयो।`, true);
    } catch (error) {
      body.replaceChildren();
      showNotice(message, `Visitor profiles लोड भएन: ${readableError(error)}`);
    }
  }

  $("#analytics-days").addEventListener("change", loadAnalytics);
  $("#download-report").addEventListener("click", async (event) => {
    event.preventDefault();
    try {
      const response = await fetch(`${apiBase}/analytics/reports.csv?days=${encodeURIComponent($("#analytics-days").value)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        credentials: "include",
      });
      if (!response.ok) {
        const error = await jsonBody(response);
        throw new Error(error.error || `Request failed (${response.status})`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `4p-analytics-${$("#analytics-days").value}-days.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      showNotice($("#analytics-message"), `CSV report डाउनलोड भएन: ${readableError(error)}`);
    }
  });

  async function loadMedia() {
    const params = new URLSearchParams({ limit: "100" });
    const search = $("#media-search").value.trim();
    const module = $("#media-module-filter").value;
    if (search) params.set("query", search);
    if (module) params.set("module", module);
    showNotice($("#media-message"), "Media files खोज्दैछ…");
    try {
      const result = await apiRequest(`/media?${params}`);
      mediaItems = result.items;
      $("#storage-file-count").textContent = Number(result.storage.file_count).toLocaleString();
      $("#storage-used").textContent = formatBytes(result.storage.bytes_used);
      renderMedia();
      showNotice($("#media-message"), `${result.pagination.total} files`, true);
    } catch (error) {
      mediaItems = [];
      renderMedia();
      showNotice($("#media-message"), `Media files लोड भएन: ${readableError(error)}`);
    }
  }

  function renderMedia() {
    const body = $("#media-table-body");
    body.replaceChildren();
    if (!mediaItems.length) {
      const row = document.createElement("tr");
      const cell = addCell(row, "Media files भेटिएन।", "empty-cell");
      cell.colSpan = 7;
      body.append(row);
      return;
    }
    mediaItems.forEach((file) => {
      const row = document.createElement("tr");
      const fileName = file.storage_key.split(/[\\/]/).pop();
      const fileLabel = document.createElement("div");
      const name = document.createElement("strong");
      name.className = "article-title";
      name.textContent = fileName;
      if (file.public_url) {
        const link = document.createElement("a");
        link.className = "article-meta file-link";
        link.href = file.public_url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "Preview file ↗";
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
    showNotice($("#media-message"), "File upload हुँदैछ…");
    try {
      await apiRequest("/media", { method: "POST", body: data });
      await loadMedia();
    } catch (error) {
      showNotice($("#media-message"), readableError(error));
    }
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
    if (!window.confirm(`${file.storage_key.split(/[\\/]/).pop()} फाइल स्थायी रूपमा delete गर्ने?`)) return;
    try {
      await apiRequest(`/media/${file.id}`, { method: "DELETE" });
      await loadMedia();
    } catch (error) {
      showNotice($("#media-message"), readableError(error));
    }
  });
  $("#media-replace-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!replacingMediaId) return;
    const file = event.currentTarget.elements.file.files[0];
    if (!file) return;
    const data = new FormData();
    data.append("file", file);
    try {
      await apiRequest(`/media/${replacingMediaId}`, { method: "PUT", body: data });
      $("#media-replace-dialog").close();
      await loadMedia();
    } catch (error) {
      showNotice($("#media-replace-message"), readableError(error));
    }
  });
  $("#refresh-media").addEventListener("click", loadMedia);
  let mediaSearchTimer;
  $("#media-search").addEventListener("input", () => {
    clearTimeout(mediaSearchTimer);
    mediaSearchTimer = setTimeout(loadMedia, 250);
  });
  $("#media-module-filter").addEventListener("change", loadMedia);

  async function loadStaffRoles() {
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
      const row = document.createElement("tr");
      const cell = addCell(row, roleItems.length ? "Staff account छैन।" : "Staff roles load गर्न users.manage permission चाहिन्छ।", "empty-cell");
      cell.colSpan = 3;
      body.append(row);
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
        remove.textContent = "×";
        remove.setAttribute("aria-label", `${roleKey} हटाउनुहोस्`);
        remove.addEventListener("click", async () => {
          try {
            await apiRequest(`/users/${staff.id}/roles/${encodeURIComponent(roleKey)}`, { method: "DELETE" });
            await loadStaffRoles();
          } catch (error) {
            showNotice($("#roles-message"), readableError(error));
          }
        });
        tag.append(remove);
        rolesCell.append(tag, document.createTextNode(" "));
      });
      row.append(rolesCell);
      const assignCell = document.createElement("td");
      const select = document.createElement("select");
      select.className = "staff-role-select";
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
        try {
          await apiRequest(`/users/${staff.id}/roles`, {
            method: "POST",
            body: JSON.stringify({ roleKey: select.value }),
          });
          await loadStaffRoles();
        } catch (error) {
          showNotice($("#roles-message"), readableError(error));
        }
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
    try {
      await apiRequest("/users/invite-staff", { method: "POST", body: JSON.stringify(data) });
      form.reset();
      await loadStaffRoles();
      showNotice($("#roles-message"), "Staff account आमन्त्रण गरियो।", true);
    } catch (error) {
      showNotice($("#roles-message"), readableError(error));
    }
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
    try {
      await apiRequest("/auth/change-password", {
        method: "PATCH",
        body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
      });
      form.reset();
      accessToken = "";
      sessionStorage.removeItem(tokenKey);
      currentUser = null;
      showLogin("Password changed. All sessions were signed out. Please log in with your new password.");
    } catch (error) {
      showNotice($("#superadmin-password-message"), readableError(error));
    }
  });
  $("#refresh-roles").addEventListener("click", loadStaffRoles);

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
        const card = document.createElement("article");
        card.className = "metric-card";
        const top = document.createElement("div");
        top.className = "metric-top";
        const lbl = document.createElement("span");
        lbl.className = "metric-label";
        lbl.textContent = label;
        const val = document.createElement("strong");
        val.className = "metric-value";
        val.textContent = typeof value === "number" ? value.toLocaleString() : String(value ?? "—");
        top.append(lbl);
        card.append(top, val);
        grid.append(card);
      });
    } catch (error) {
      showNotice($("#security-message"), `Security settings लोड भएन: ${readableError(error)}`);
    }
  }

  async function loadSecuritySessions() {
    const body = $("#sessions-table-body");
    try {
      const result = await apiRequest("/security/sessions");
      securitySessions = result.items || [];
      body.replaceChildren();
      if (!securitySessions.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Active sessions छैनन्।", "empty-cell");
        cell.colSpan = 6;
        body.append(row);
        return;
      }
      securitySessions.forEach((session) => {
        const row = document.createElement("tr");
        addCell(row, `${session.full_name || ""}${session.email ? ` · ${session.email}` : ""}`);
        addCell(row, session.ip_address || "—");
        addCell(row, (session.user_agent || "—").slice(0, 60));
        addCell(row, formatDate(session.created_at));
        addCell(row, formatDate(session.expires_at));
        const actions = document.createElement("td");
        const btn = actionButton("Revoke", "revoke-session", session.id, "delete");
        actions.append(btn);
        row.append(actions);
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Sessions लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 6;
      body.append(row);
    }
  }

  $("#sessions-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest('button[data-action="revoke-session"]');
    if (!button) return;
    if (!window.confirm("यो session revoke गर्ने?")) return;
    try {
      await apiRequest("/security/sessions/revoke", { method: "POST", body: JSON.stringify({ sessionId: button.dataset.id }) });
      await loadSecuritySessions();
      showNotice($("#security-message"), "Session revoked।", true);
    } catch (error) {
      showNotice($("#security-message"), `Session revoke भएन: ${readableError(error)}`);
    }
  });

  async function loadLoginHistory() {
    const status = $("#login-status-filter").value;
    const body = $("#login-history-table-body");
    const params = new URLSearchParams({ limit: "50" });
    if (status) params.set("status", status);
    try {
      const result = await apiRequest(`/security/login-history?${params}`);
      body.replaceChildren();
      if (!result.items.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Login history छैन।", "empty-cell");
        cell.colSpan = 6;
        body.append(row);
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
        addCell(row, formatDate(entry.created_at));
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Login history लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 6;
      body.append(row);
    }
  }
  $("#login-status-filter").addEventListener("change", loadLoginHistory);

  async function loadActivityLog() {
    const body = $("#activity-table-body");
    try {
      const result = await apiRequest("/security/activity?limit=50");
      body.replaceChildren();
      if (!result.items.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Activity log खाली छ।", "empty-cell");
        cell.colSpan = 6;
        body.append(row);
        return;
      }
      result.items.forEach((entry) => {
        const row = document.createElement("tr");
        addCell(row, entry.actor_name || "system");
        addCell(row, entry.action);
        addCell(row, entry.entity_type ? `${entry.entity_type}${entry.entity_id ? ` (${String(entry.entity_id).slice(0, 8)}…)` : ""}` : "—");
        addCell(row, entry.summary || "—");
        addCell(row, entry.ip_address || "—");
        addCell(row, formatDate(entry.created_at));
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Activity log लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 6;
      body.append(row);
    }
  }

  async function loadBackups() {
    const body = $("#backups-table-body");
    try {
      const result = await apiRequest("/security/backups");
      securityBackups = result.items || [];
      body.replaceChildren();
      if (!securityBackups.length) {
        const row = document.createElement("tr");
        const cell = addCell(row, "Backup छैन। नयाँ backup बनाउन 'Create backup' थिच्नुहोस्।", "empty-cell");
        cell.colSpan = 4;
        body.append(row);
        return;
      }
      securityBackups.forEach((backup) => {
        const row = document.createElement("tr");
        addCell(row, backup.file);
        addCell(row, formatBytes(backup.sizeBytes));
        addCell(row, formatDate(backup.createdAt));
        const actions = document.createElement("div");
        actions.className = "row-actions";
        const download = document.createElement("button");
        download.className = "button secondary";
        download.type = "button";
        download.dataset.action = "download-backup";
        download.dataset.id = backup.file;
        download.textContent = "Download";
        const restore = actionButton("Restore", "restore-backup", backup.file, "delete");
        const del = actionButton("Delete", "delete-backup", backup.file, "delete");
        actions.append(download, restore, del);
        addCell(row, actions);
        body.append(row);
      });
    } catch (error) {
      body.replaceChildren();
      const row = document.createElement("tr");
      const cell = addCell(row, `Backups लोड भएन: ${readableError(error)}`, "empty-cell");
      cell.colSpan = 4;
      body.append(row);
    }
  }

  $("#create-backup").addEventListener("click", async (event) => {
    event.preventDefault();
    showNotice($("#security-message"), "Backup बनाइँदैछ…");
    try {
      const result = await apiRequest("/security/backups", { method: "POST", body: JSON.stringify({}) });
      await loadBackups();
      showNotice($("#security-message"), `Backup सेभ भयो: ${result.item.file}`, true);
    } catch (error) {
      showNotice($("#security-message"), `Backup बन्न भएन: ${readableError(error)}`);
    }
  });

  $("#backups-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    if (button.dataset.action === "download-backup") {
      try {
        const headers = new Headers();
        if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
        const response = await fetch(`${apiBase}/security/backups/${encodeURIComponent(button.dataset.id)}`, { headers });
        if (!response.ok) throw new Error(`Download failed (${response.status})`);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = button.dataset.id;
        document.body.append(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (error) {
        showNotice($("#security-message"), `Download भएन: ${readableError(error)}`);
      }
    } else if (button.dataset.action === "restore-backup") {
      if (!window.confirm(`"${button.dataset.id}" बाट database restore गर्ने? वर्तमान data मेटिनेछ।`)) return;
      showNotice($("#security-message"), "Restore गरिँदैछ…");
      try {
        await apiRequest("/security/backups/restore", { method: "POST", body: JSON.stringify({ file: button.dataset.id }) });
        showNotice($("#security-message"), "Database restore भयो।", true);
      } catch (error) {
        showNotice($("#security-message"), `Restore भएन: ${readableError(error)}`);
      }
    } else if (button.dataset.action === "delete-backup") {
      if (!window.confirm(`"${button.dataset.id}" मेटाउने?`)) return;
      try {
        await apiRequest(`/security/backups/${encodeURIComponent(button.dataset.id)}`, { method: "DELETE" });
        await loadBackups();
        showNotice($("#security-message"), "Backup मेटियो।", true);
      } catch (error) {
        showNotice($("#security-message"), `Backup मेट्न भएन: ${readableError(error)}`);
      }
    }
  });

  async function loadActivitySecurity() {
    showNotice($("#security-message"), "Activity & security लोड हुँदैछ…");
    await Promise.all([
      loadSecurityOverview(),
      loadSecuritySessions(),
      loadLoginHistory(),
      loadActivityLog(),
      loadBackups(),
    ]);
    showNotice($("#security-message"), "Activity & security ताजा छ।", true);
  }
  $("#refresh-security").addEventListener("click", loadActivitySecurity);

  const accountCategoryLabels = {
    public: "User",
    employer: "Employer",
    seller: "Seller",
    business_owner: "Business owner",
    staff: "Admin",
  };

  async function loadAccounts() {
    const params = new URLSearchParams({
      category: $("#users-category-filter").value,
      status: $("#users-status-filter").value,
      search: $("#users-search").value.trim(),
      page: String(accountPage),
      limit: "50",
    });
    showNotice($("#users-message"), "Accounts लोड हुँदैछन्…");
    try {
      const response = await apiRequest(`/users?${params}`);
      accountItems = response.items;
      accountPages = response.pagination.pages;
      renderAccounts();
      showNotice($("#users-message"), `${response.pagination.total} account भेटिए।`, true);
    } catch (error) {
      accountItems = [];
      accountPages = 0;
      renderAccounts();
      showNotice($("#users-message"), `Account management उपलब्ध भएन: ${readableError(error)}`);
    }
  }

  function renderAccounts() {
    const body = $("#users-table-body");
    body.replaceChildren();
    if (!accountItems.length) {
      const row = document.createElement("tr");
      const cell = addCell(row, "यो filter मा account भेटिएन।", "empty-cell");
      cell.colSpan = 5;
      body.append(row);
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
        saveType.addEventListener("click", async () => {
          try {
            await apiRequest(`/users/${account.id}/business-type`, {
              method: "PATCH",
              body: JSON.stringify({ businessType: select.value }),
            });
            await loadAccounts();
          } catch (error) {
            showNotice($("#users-message"), readableError(error));
          }
        });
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

      addCell(row, account.created_at ? new Date(account.created_at).toLocaleDateString() : "—");

      const actionsCell = document.createElement("td");
      const actions = document.createElement("div");
      actions.className = "row-actions";
      const resetPassword = document.createElement("button");
      resetPassword.type = "button";
      resetPassword.className = "row-action";
      resetPassword.textContent = "Password reset";
      resetPassword.addEventListener("click", async () => {
        const temporaryPassword = window.prompt("नयाँ अस्थायी password (कम्तीमा १२ अक्षर):");
        if (temporaryPassword === null) return;
        if (temporaryPassword.length < 12 || temporaryPassword.length > 72) {
          showNotice($("#users-message"), "Password १२ देखि ७२ अक्षरसम्म हुनुपर्छ।");
          return;
        }
        try {
          await apiRequest(`/users/${account.id}/password`, {
            method: "PATCH",
            body: JSON.stringify({ temporaryPassword }),
          });
          if (account.id === currentUser?.id) {
            accessToken = "";
            sessionStorage.removeItem(tokenKey);
            showLogin("Password reset भयो। नयाँ password प्रयोग गरेर फेरि लगइन गर्नुहोस्।");
            return;
          }
          showNotice($("#users-message"), "Password reset भयो र सबै session बन्द गरिए।", true);
        } catch (error) {
          showNotice($("#users-message"), readableError(error));
        }
      });

      const toggleStatus = document.createElement("button");
      toggleStatus.type = "button";
      toggleStatus.className = `row-action ${account.is_active ? "delete" : ""}`.trim();
      toggleStatus.textContent = account.is_active ? "Block / Deactivate" : "Activate";
      toggleStatus.addEventListener("click", async () => {
        const nextStatus = !account.is_active;
        const confirmation = nextStatus
          ? `के ${account.full_name} को account सक्रिय गर्ने?`
          : `के ${account.full_name} को account block/deactivate गर्ने? यसले सबै login session बन्द गर्छ।`;
        if (!window.confirm(confirmation)) return;
        try {
          await apiRequest(`/users/${account.id}/status`, {
            method: "PATCH",
            body: JSON.stringify({ isActive: nextStatus }),
          });
          await loadAccounts();
        } catch (error) {
          showNotice($("#users-message"), readableError(error));
        }
      });
      actions.append(resetPassword, toggleStatus);
      actionsCell.append(actions);
      row.append(actionsCell);
      body.append(row);
    });

    $("#users-pagination-label").textContent = accountPages
      ? `Page ${accountPage} / ${accountPages}`
      : "कुनै account छैन";
    $("#users-page-prev").disabled = accountPage <= 1;
    $("#users-page-next").disabled = accountPage >= accountPages;
  }

  let accountSearchTimer;
  $("#users-search").addEventListener("input", () => {
    clearTimeout(accountSearchTimer);
    accountSearchTimer = setTimeout(() => {
      accountPage = 1;
      loadAccounts();
    }, 250);
  });
  ["users-category-filter", "users-status-filter"].forEach((id) => {
    $(`#${id}`).addEventListener("change", () => {
      accountPage = 1;
      loadAccounts();
    });
  });
  $("#refresh-users").addEventListener("click", loadAccounts);
  $("#users-page-prev").addEventListener("click", () => {
    if (accountPage > 1) {
      accountPage -= 1;
      loadAccounts();
    }
  });
  $("#users-page-next").addEventListener("click", () => {
    if (accountPage < accountPages) {
      accountPage += 1;
      loadAccounts();
    }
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

  function renderNewsTable() {
    const body = $("#news-table-body");
    const search = $("#news-search").value.trim().toLocaleLowerCase();
    const selectedStatus = $("#news-status-filter").value;
    const filtered = newsItems.filter((item) => {
      const matchesSearch = [item.title, item.author, item.category].some((part) => String(part || "").toLocaleLowerCase().includes(search));
      return matchesSearch && (!selectedStatus || item.status === selectedStatus);
    });
    body.replaceChildren();
    if (!filtered.length) {
      const row = document.createElement("tr");
      const cell = addCell(row, newsItems.length ? "फिल्टरसँग मिल्ने समाचार भेटिएन।" : "समाचार भेटिएन।", "empty-cell");
      cell.colSpan = 6;
      body.append(row);
      return;
    }
    filtered.forEach((item) => {
      const row = document.createElement("tr");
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
      addCell(row, item.updated_at ? new Date(item.updated_at).toLocaleDateString() : "—");
      const actions = document.createElement("div");
      actions.className = "row-actions";
      actions.append(actionButton("Edit", "edit-news", item.id), actionButton("Delete", "delete-news", item.id, "delete"));
      if (item.status !== "published") actions.append(actionButton("Publish", "publish-news", item.id));
      else actions.append(actionButton("Unpublish", "unpublish-news", item.id));
      addCell(row, actions);
      body.append(row);
    });
  }

  async function loadNews() {
    showNotice($("#news-message"), "समाचार लोड हुँदैछ…");
    try {
      const result = await apiRequest("/content/news?limit=100");
      newsItems = result.items;
      renderNewsTable();
      showNotice($("#news-message"), `${result.pagination.total} समाचार`, true);
    } catch (error) {
      newsItems = [];
      renderNewsTable();
      showNotice($("#news-message"), `समाचार लोड भएन: ${readableError(error)}`);
    }
  }

  const newsForm = $("#article-form");
  const newsDialog = $("#article-dialog");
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
    newsImagePreview.hidden = !url;
    if (!url) return;
    newsImagePreviewImage.src = url;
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
    if (item?.scheduled_at) {
      const scheduledDate = new Date(item.scheduled_at);
      const localScheduledDate = new Date(scheduledDate.getTime() - scheduledDate.getTimezoneOffset() * 60_000);
      newsForm.elements.scheduled_at.value = localScheduledDate.toISOString().slice(0, 16);
    }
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
    const saveButton = newsForm.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    try {
      if (imageFile) {
        showNotice($("#article-form-message"), "तस्बिर अपलोड हुँदैछ…");
        const uploadForm = new FormData();
        uploadForm.append("file", imageFile);
        const uploadedImage = await apiRequest("/files/news", { method: "POST", body: uploadForm });
        if (!uploadedImage.url) throw new Error("Uploaded image URL was not returned by the server");
        payload.image_url = uploadedImage.url;
      }
      showNotice($("#article-form-message"), "सेभ हुँदैछ…");
      const path = editingNewsId ? `/content/news/${editingNewsId}` : "/content/news";
      await apiRequest(path, { method: editingNewsId ? "PUT" : "POST", body: JSON.stringify(payload) });
      newsDialog.close();
      await Promise.all([loadNews(), loadOverview()]);
    } catch (error) {
      showNotice($("#article-form-message"), readableError(error));
    } finally {
      saveButton.disabled = false;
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
      if (!window.confirm(`"${item.title}" हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`)) return;
      try {
        await apiRequest(`/content/news/${item.id}`, { method: "DELETE" });
        await Promise.all([loadNews(), loadOverview()]);
      } catch (error) {
        showNotice($("#news-message"), readableError(error));
      }
      return;
    }
    const status = button.dataset.action === "publish-news" ? "published" : "draft";
    try {
      await apiRequest(`/content/news/${item.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      await Promise.all([loadNews(), loadOverview()]);
    } catch (error) {
      showNotice($("#news-message"), readableError(error));
    }
  });
  $("#news-search").addEventListener("input", renderNewsTable);
  $("#news-status-filter").addEventListener("change", renderNewsTable);
  $("#refresh-news").addEventListener("click", loadNews);
  $("#refresh-overview").addEventListener("click", loadOverview);

  const recordDialog = $("#record-dialog");
  const recordForm = $("#record-form");
  const recordFields = $("#record-form-fields");
  const recordFieldDefinitions = {
    jobs: [
      ["title", "Vacancy title", "text", true],
      ["company_name", "Company", "text", true],
      ["category", "Category", "text", true],
      ["location", "Location", "text"],
      ["employment_type", "Employment type", "text"],
      ["experience_level", "Experience level", "text"],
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
      ["seller_name", "Seller", "text", true],
      ["seller_phone", "Seller phone", "text"],
      ["description", "Description", "textarea"],
      ["status", "Status", "select", true, ["pending", "published", "rejected", "sold"]],
    ],
  };

  function renderRecordFields(module, item) {
    recordFields.replaceChildren();
    recordFieldDefinitions[module].forEach(([name, label, type, required, options]) => {
      const wrapper = document.createElement("label");
      wrapper.textContent = label;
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
      }
      input.name = name;
      if (required) input.required = true;
      if (type === "checkbox") input.checked = Boolean(item[name]);
      else if (item[name] != null) input.value = item[name];
      wrapper.append(input);
      recordFields.append(wrapper);
    });
  }

  function openRecordEditor(module, item) {
    editingRecord = { module, id: item.id };
    $("#record-dialog-eyebrow").textContent = module === "jobs" ? "EMPLOYMENT DESK" : "MARKETPLACE DESK";
    $("#record-dialog-title").textContent = module === "jobs" ? "Vacancy सम्पादन" : "Listing सम्पादन";
    showNotice($("#record-form-message"), "");
    renderRecordFields(module, item);
    recordDialog.showModal();
  }

  $("#close-record-dialog").addEventListener("click", () => recordDialog.close());
  $("#cancel-record").addEventListener("click", () => recordDialog.close());
  recordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingRecord) return;
    const fields = recordFieldDefinitions[editingRecord.module];
    const payload = {};
    fields.forEach(([name, , type]) => {
      const input = recordForm.elements[name];
      if (type === "checkbox") payload[name] = input.checked;
      else payload[name] = input.value.trim() || null;
      if (type === "number" && input.value) payload[name] = Number(input.value);
    });
    showNotice($("#record-form-message"), "सेभ हुँदैछ…");
    try {
      await apiRequest(`/content/${editingRecord.module}/${editingRecord.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      recordDialog.close();
      await loadContentModule(editingRecord.module);
    } catch (error) {
      showNotice($("#record-form-message"), readableError(error));
    }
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
      const row = document.createElement("tr");
      const cell = addCell(row, rows.length ? "खोज/फिल्टरसँग मिल्ने रेकर्ड छैन।" : "रेकर्ड भेटिएन।", "empty-cell");
      cell.colSpan = module === "jobs" ? 5 : 6;
      body.append(row);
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
        tag.textContent = "★ Featured";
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

  async function loadContentModule(module) {
    const message = $(`#${module === "jobs" ? "jobs" : "marketplace"}-message`);
    showNotice(message, "रेकर्ड लोड हुँदैछ…");
    try {
      const result = await apiRequest(`/content/${module}?limit=100`);
      if (module === "jobs") jobItems = result.items;
      else marketplaceItems = result.items;
      renderManagedContent(module);
      showNotice(message, `${result.pagination.total} रेकर्ड`, true);
    } catch (error) {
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
      const row = document.createElement("tr");
      const cell = addCell(row, directoryItems.length ? "खोज/फिल्टरसँग मिल्ने listing भेटिएन।" : "Business listing उपलब्ध छैन।", "empty-cell");
      cell.colSpan = 7;
      body.append(row);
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
        ["भुक्तानी रकम", item.payment_amount > 0 ? `NPR ${item.payment_amount}` : "शुल्क तोक्न बाँकी"],
        ["भुक्तानी सन्दर्भ", item.payment_reference],
        ["विशेषता", Array.isArray(item.highlights) ? item.highlights.join(", ") : ""],
        ["काम गर्ने समय", item.working_hours],
        ["सेवा/उत्पादन", products.map((product) => `${product.name}: ${product.description}${product.price ? ` (${product.price})` : ""}`).join("; ")],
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
        ...products.map((product) => product.image_url)].filter(Boolean).forEach((url) => {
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

  async function loadDirectoryListings() {
    showNotice($("#directory-message"), "Business listings लोड हुँदैछन्…");
    try {
      const result = await apiRequest("/content/directory?limit=100");
      directoryItems = result.items;
      renderDirectoryListings();
      showNotice($("#directory-message"), `${result.pagination.total} business listing`, true);
    } catch (error) {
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
    try {
      await apiRequest(`/content/directory/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await loadDirectoryListings();
    } catch (error) {
      showNotice($("#directory-message"), `Listing update भएन: ${readableError(error)}`);
    }
  });
  $("#refresh-directory").addEventListener("click", loadDirectoryListings);
  $("#directory-search").addEventListener("input", renderDirectoryListings);
  $("#directory-status-filter").addEventListener("change", renderDirectoryListings);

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
      if (!window.confirm(`"${item.title}" हटाउने? यो कार्य फिर्ता गर्न सकिँदैन।`)) return;
      try {
        await apiRequest(`/content/marketplace/${item.id}`, { method: "DELETE" });
        await Promise.all([loadContentModule("marketplace"), loadOverview()]);
      } catch (error) {
        showNotice($("#marketplace-message"), readableError(error));
      }
      return;
    }
    const status = action.startsWith("approve-") ? "published"
      : action.startsWith("reject-") ? "rejected"
        : action === "close-job" ? "closed"
          : action === "sold-listing" ? "sold"
            : action === "available-listing" ? "published" : null;
    if (status) {
      try {
        await updateManagedContent(module, item.id, { status });
      } catch (error) {
        showNotice($(`#${module}-message`), readableError(error));
      }
    }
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

  async function loadEnquiries() {
    showNotice($("#enquiries-message"), "अनुरोध लोड हुँदैछ…");
    const results = await Promise.allSettled([
      ...enquiryTypes.map((type) => apiRequest(`/submissions/${type}?limit=100`)),
      apiRequest("/submissions/contact/assignees"),
    ]);
    enquiryItems = [];
    let failedTypes = [];
    enquiryTypes.forEach((type, index) => {
      const result = results[index];
      if (result.status === "fulfilled") {
        enquiryItems.push(...result.value.items.map((item) => ({ ...item, requestType: type })));
      } else {
        failedTypes.push(enquiryTypeLabels[type]);
      }
    });
    const assigneesResult = results[enquiryTypes.length];
    enquiryAssignees = assigneesResult.status === "fulfilled" ? assigneesResult.value.items : [];
    enquiryAssigneesAvailable = assigneesResult.status === "fulfilled";
    renderEnquiries();
    if (failedTypes.length === enquiryTypes.length) {
      showNotice($("#enquiries-message"), `अनुरोध लोड भएन: ${results[0].reason?.message || "अनुमति भेटिएन"}`);
    } else if (failedTypes.length) {
      showNotice($("#enquiries-message"), `${failedTypes.join(", ")} permission का कारण उपलब्ध भएन। देखिएका ${enquiryItems.length} अनुरोध।`);
    } else {
      showNotice($("#enquiries-message"), `${enquiryItems.length} अनुरोध`, true);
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
      const row = document.createElement("tr");
      const cell = addCell(row, enquiryItems.length ? "खोज/फिल्टरसँग मिल्ने अनुरोध भेटिएन।" : "अनुरोध उपलब्ध छैन।", "empty-cell");
      cell.colSpan = 7;
      body.append(row);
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
      addCell(row, item.created_at ? new Date(item.created_at).toLocaleDateString() : "—");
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
        followUpDate.value = item.follow_up_at ? String(item.follow_up_at).slice(0, 10) : "";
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
    try {
      await apiRequest(`/submissions/${select.dataset.type}/${select.dataset.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: select.value }),
      });
      await loadNotifications();
      await loadEnquiries();
    } catch (error) {
      showNotice($("#enquiries-message"), readableError(error));
      await loadEnquiries();
    }
  });
  $("#enquiries-table-body").addEventListener("click", async (event) => {
    const saveButton = event.target.closest("button[data-save-enquiry-followup]");
    const downloadButton = event.target.closest("button[data-download-enquiry-attachment]");
    const cvButton = event.target.closest("button[data-download-job-cv]");
    if (saveButton) {
      const row = saveButton.closest("tr");
      const [assignee, followUpDate, note] = row.querySelectorAll(".enquiry-assignee, .enquiry-follow-up-date, .enquiry-internal-note");
      saveButton.disabled = true;
      try {
        await apiRequest(`/submissions/${saveButton.dataset.type}/${saveButton.dataset.saveEnquiryFollowup}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...(enquiryAssigneesAvailable ? { assigned_staff_id: assignee.value || null } : {}),
            follow_up_at: followUpDate.value || null,
            internal_notes: note.value.trim() || null,
          }),
        });
        await loadNotifications();
        await loadEnquiries();
        showNotice($("#enquiries-message"), "Assignment र follow-up विवरण सुरक्षित गरियो।", true);
      } catch (error) {
        showNotice($("#enquiries-message"), `Follow-up save भएन: ${readableError(error)}`);
        saveButton.disabled = false;
      }
      return;
    }
    if (cvButton) {
      cvButton.disabled = true;
      try {
        const cvPath = `/submissions/job_application/${cvButton.dataset.downloadJobCv}/cv`;
        const requestCv = () => fetch(`${apiBase}${cvPath}`, {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
          credentials: "include",
        });
        let response = await requestCv();
        if (response.status === 401 && await refreshAccessToken()) response = await requestCv();
        if (!response.ok) {
          const error = await jsonBody(response);
          throw new Error(error.error || `Request failed (${response.status})`);
        }
        const disposition = response.headers.get("content-disposition") || "";
        const matched = disposition.match(/filename="?([^";]+)"?/);
        const url = URL.createObjectURL(await response.blob());
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = matched ? matched[1] : `4p-cv-${cvButton.dataset.downloadJobCv}`;
        anchor.click();
        URL.revokeObjectURL(url);
      } catch (error) {
        showNotice($("#enquiries-message"), `CV डाउनलोड भएन: ${readableError(error)}`);
        cvButton.disabled = false;
      }
      return;
    }
    if (downloadButton) {
      downloadButton.disabled = true;
      try {
        const attachmentPath = `/submissions/contact/${downloadButton.dataset.downloadEnquiryAttachment}/attachment`;
        const requestAttachment = () => fetch(`${apiBase}${attachmentPath}`, {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
          credentials: "include",
        });
        let response = await requestAttachment();
        if (response.status === 401 && await refreshAccessToken()) response = await requestAttachment();
        if (!response.ok) {
          const error = await jsonBody(response);
          throw new Error(error.error || `Request failed (${response.status})`);
        }
        const url = URL.createObjectURL(await response.blob());
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `4p-enquiry-attachment-${downloadButton.dataset.downloadEnquiryAttachment}`;
        anchor.click();
        URL.revokeObjectURL(url);
      } catch (error) {
        showNotice($("#enquiries-message"), `Attachment डाउनलोड भएन: ${readableError(error)}`);
        downloadButton.disabled = false;
      }
    }
  });

  let notificationItems = [];

  async function loadNotifications() {
    try {
      const data = await apiRequest("/notifications");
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
        item.created_at ? new Date(item.created_at).toLocaleString() : "",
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

  $("#notification-list").addEventListener("click", async (event) => {
    const entry = event.target.closest("li[data-notification-id]");
    if (!entry || entry.classList.contains("notification-empty")) return;
    try {
      await apiRequest("/notifications/read", {
        method: "POST",
        body: JSON.stringify({ id: entry.dataset.notificationId }),
      });
    } catch {
      return;
    }
    await loadNotifications();
  });

  $("#notifications-mark-all").addEventListener("click", async () => {
    try {
      await apiRequest("/notifications/read-all", { method: "POST", body: JSON.stringify({}) });
    } catch {
      return;
    }
    await loadNotifications();
  });

  document.addEventListener("click", (event) => {
    if (event.target.closest(".notification-bell-wrap")) return;
    $("#notification-panel").hidden = true;
    $("#notification-bell").setAttribute("aria-expanded", "false");
  });

  $("#refresh-jobs").addEventListener("click", () => loadContentModule("jobs"));
  $("#refresh-marketplace").addEventListener("click", () => loadContentModule("marketplace"));
  $("#refresh-enquiries").addEventListener("click", loadEnquiries);
  ["jobs", "marketplace"].forEach((module) => {
    $(`#${module}-search`).addEventListener("input", () => renderManagedContent(module));
    $(`#${module}-status-filter`).addEventListener("change", () => renderManagedContent(module));
  });
  ["enquiries-search", "enquiry-type-filter", "enquiry-status-filter"].forEach((id) => {
    const eventName = id.endsWith("search") ? "input" : "change";
    $(`#${id}`).addEventListener(eventName, renderEnquiries);
  });

  document.querySelectorAll(".side-link[href^='#']").forEach((link) => link.addEventListener("click", () => {
    document.querySelectorAll(".side-link[href^='#']").forEach((entry) => entry.classList.remove("active"));
    link.classList.add("active");
    $("#admin-sidebar").classList.remove("open");
    $("#admin-menu-toggle").setAttribute("aria-expanded", "false");
  }));

  $("#admin-menu-toggle").addEventListener("click", () => {
    const sidebar = $("#admin-sidebar");
    const isOpen = sidebar.classList.toggle("open");
    $("#admin-menu-toggle").setAttribute("aria-expanded", String(isOpen));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      $("#admin-sidebar").classList.remove("open");
      $("#admin-menu-toggle").setAttribute("aria-expanded", "false");
    }
  });

  const sidebarSections = [...document.querySelectorAll(".dashboard-section")];
  if ("IntersectionObserver" in window) {
    const sectionObserver = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      const activeHref = `#${visible.target.id}`;
      document.querySelectorAll(".side-link[href^='#']").forEach((link) => {
        link.classList.toggle("active", link.getAttribute("href") === activeHref);
      });
    }, { rootMargin: "-20% 0px -65% 0px", threshold: [0.05, 0.25, 0.5] });
    sidebarSections.forEach((section) => sectionObserver.observe(section));
  }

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
      steps: ["Use Search and Status filters to find an article.", "Click Edit to correct title, category, source, summary, body or SEO fields.", "Select Workflow status: Draft, Review, Published, Scheduled or Rejected.", "Save the article and verify the status badge and public website."],
      statuses: ["Draft = internal only.", "Review = waiting for approval.", "Published = live publicly.", "Scheduled = publishes at the selected time.", "Rejected = should not be published."],
      controls: ["＋ नयाँ समाचार creates a new article.", "Edit opens all editorial fields.", "Delete removes the record after confirmation."],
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
      steps: ["Review existing staff roles.", "Assign only the module permission needed.", "Remove a role immediately after responsibility changes.", "Use the Super Admin Credentials panel to change your own password with your current password and confirm the new one.", "Verify super-admin count stays protected."],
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
      const result = await apiRequest(`${help.live}`);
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
    trigger.innerHTML = '<span aria-hidden="true">?</span><span>How to Use</span>';

    const panel = document.createElement("aside");
    panel.className = "section-help-panel";
    panel.hidden = true;
    panel.innerHTML = `
      <div class="section-help-head">
        <div><span>Section Guide</span><h3>${escapeHelp(help.title)}</h3></div>
        <button type="button" class="section-help-close" aria-label="Close guide">×</button>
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
      <button type="button" class="section-help-refresh button secondary">↻ Refresh Guide Status</button>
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
  let aiIngestionPage = 1;
  let aiIngestionPages = 0;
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
      const row = document.createElement("tr");
      const cell = addCell(row, "कुनै स्रोत छैन। ＋ स्रोत बाट RSS / API / Webhook थप्नुहोस्।", "empty-cell");
      cell.colSpan = 6;
      body.append(row);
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
      addCell(row, source.last_fetched_at ? new Date(source.last_fetched_at).toLocaleString() : "कहिल्यै छैन");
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

  async function loadAiSources() {
    try {
      const result = await apiRequest("/news-pipeline/sources?limit=100");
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
      const row = document.createElement("tr");
      const cell = addCell(row, "यो फिल्टरमा कुनै समाचार भेटिएन।", "empty-cell");
      cell.colSpan = 6;
      body.append(row);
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
      addCell(row, item.created_at ? new Date(item.created_at).toLocaleString() : "—");
      const actions = document.createElement("div");
      actions.className = "row-actions";
      if (item.article_id) {
        actions.append(actionButton("Converted", "view-ingest", item.id));
      } else {
        actions.append(actionButton("Review", "review-ingest", item.id));
        if (item.status !== "rejected") actions.append(actionButton("↻ Analyze", "analyze-ingest", item.id));
        if (item.status !== "rejected") actions.append(actionButton("Reject", "reject-ingest", item.id, "delete"));
      }
      addCell(row, actions);
      body.append(row);
    });
  }

  async function loadAiIngestions() {
    const params = new URLSearchParams({ limit: "25", page: String(aiIngestionPage) });
    const status = $("#ai-ingest-status-filter").value;
    const search = $("#ai-ingest-search").value.trim();
    if (status) params.set("status", status);
    if (search) params.set("search", search);
    try {
      const result = await apiRequest(`/news-pipeline/ingestions?${params.toString()}`);
      aiIngestions = result.items;
      aiIngestionPages = result.pagination.pages;
      $("#ai-ingest-pagination").textContent = result.pagination.total
        ? `Page ${result.pagination.page} / ${aiIngestionPages} · ${result.pagination.total} items`
        : "कुनै समाचार छैन";
    } catch (error) {
      aiIngestions = [];
      aiIngestionPages = 0;
      $("#ai-ingest-pagination").textContent = "";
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
    showNotice($("#news-source-form-message"), "सेभ हुँदैछ…");
    try {
      const path = editingSourceId ? `/news-pipeline/sources/${editingSourceId}` : "/news-pipeline/sources";
      const result = await apiRequest(path, {
        method: editingSourceId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      await Promise.all([loadAiSources(), loadAiStatus()]);
      if (result.source?.source_type === "webhook" && result.source.webhook_token) {
        showSourceToken(result.source.webhook_token);
        showNotice($("#news-source-form-message"), "स्रोत सेभ भयो। Webhook token माथि देखिन्छ।", true);
      } else {
        aiNewsSourceDialog.close();
      }
    } catch (error) {
      showNotice($("#news-source-form-message"), readableError(error));
    }
  });

  $("#ai-sources-table-body").addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const source = aiSources.find((entry) => entry.id === button.dataset.id);
    if (!source) return;
    try {
      if (button.dataset.action === "edit-source") {
        openSourceDialog(source);
        return;
      }
      if (button.dataset.action === "delete-source") {
        if (!window.confirm(`"${source.name}" स्रोत हटाउने?`)) return;
        await apiRequest(`/news-pipeline/sources/${source.id}`, { method: "DELETE" });
        await Promise.all([loadAiSources(), loadAiStatus()]);
        return;
      }
      if (button.dataset.action === "token-source") {
        const result = await apiRequest(`/news-pipeline/sources/${source.id}/token`, { method: "POST", body: JSON.stringify({}) });
        window.alert(`Webhook endpoint:\n${apiBase}/news-pipeline/webhook/${result.source.webhook_token}`);
        await loadAiSources();
        return;
      }
      if (button.dataset.action === "collect-source") {
        setAiMessage(`"${source.name}" बाट संकलन हुँदैछ…`);
        const result = await apiRequest(`/news-pipeline/sources/${source.id}/collect`, { method: "POST", body: JSON.stringify({}) });
        setAiMessage(`"${source.name}": ${result.result.created} नयाँ, ${result.result.duplicates} duplicate (${result.result.total} items)।`, true);
        await Promise.all([loadAiSources(), loadAiIngestions(), loadAiStatus()]);
      }
    } catch (error) {
      setAiMessage(readableError(error));
    }
  });

  $("#ai-collect-now").addEventListener("click", async () => {
    setAiMessage("सबै सक्रिय स्रोतबाट संकलन हुँदैछ…");
    try {
      const result = await apiRequest("/news-pipeline/collect", { method: "POST", body: JSON.stringify({}) });
      setAiMessage(`संकलन पूरा: ${result.summary.sources} स्रोत, ${result.summary.created} नयाँ, ${result.summary.duplicates} duplicate।`, true);
      await Promise.all([loadAiSources(), loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      setAiMessage(readableError(error));
    }
  });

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
    try {
      if (button.dataset.action === "review-ingest" || button.dataset.action === "view-ingest") {
        openIngestDialog(item);
        return;
      }
      if (button.dataset.action === "analyze-ingest") {
        setAiMessage("पुनः AI analysis हुँदैछ…");
        await apiRequest(`/news-pipeline/ingestions/${item.id}/analyze`, { method: "POST", body: JSON.stringify({}) });
        setAiMessage("Analysis पूरा भयो।", true);
        await Promise.all([loadAiIngestions(), loadAiStatus()]);
        return;
      }
      if (button.dataset.action === "reject-ingest") {
        if (!window.confirm("यो समाचार reject गर्ने?")) return;
        await apiRequest(`/news-pipeline/ingestions/${item.id}/reject`, { method: "POST", body: JSON.stringify({}) });
        await Promise.all([loadAiIngestions(), loadAiStatus()]);
      }
    } catch (error) {
      setAiMessage(readableError(error));
    }
  });

  $("#ai-ingest-save").addEventListener("click", async () => {
    if (!reviewingIngestId) return;
    showNotice($("#ai-ingest-form-message"), "सेभ हुँदैछ…");
    try {
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}`, { method: "PATCH", body: JSON.stringify(collectIngestFields()) });
      showNotice($("#ai-ingest-form-message"), "AI draft सेभ भयो।", true);
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      showNotice($("#ai-ingest-form-message"), readableError(error));
    }
  });

  $("#ai-ingest-approve").addEventListener("click", async () => {
    if (!reviewingIngestId) return;
    showNotice($("#ai-ingest-form-message"), "स्वीकृति सेभ हुँदैछ…");
    try {
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}`, { method: "PATCH", body: JSON.stringify(collectIngestFields()) });
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}/review`, {
        method: "POST",
        body: JSON.stringify({ ai_review_status: "approved", ai_notes: aiIngestForm.elements.ai_notes.value.trim() || null }),
      });
      showNotice($("#ai-ingest-form-message"), "समीक्षा स्वीकृत भयो।", true);
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      showNotice($("#ai-ingest-form-message"), readableError(error));
    }
  });

  $("#ai-ingest-reanalyze").addEventListener("click", async () => {
    if (!reviewingIngestId) return;
    showNotice($("#ai-ingest-form-message"), "पुनः analysis हुँदैछ…");
    try {
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}`, { method: "PATCH", body: JSON.stringify(collectIngestFields()) });
      const result = await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}/analyze`, { method: "POST", body: JSON.stringify({}) });
      openIngestDialog(result.item);
      showNotice($("#ai-ingest-form-message"), "नयाँ AI draft तयार भयो।", true);
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      showNotice($("#ai-ingest-form-message"), readableError(error));
    }
  });

  $("#ai-ingest-reject").addEventListener("click", async () => {
    if (!reviewingIngestId) return;
    if (!window.confirm("यो समाचार reject गर्ने?")) return;
    try {
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}/reject`, { method: "POST", body: JSON.stringify({}) });
      aiIngestDialog.close();
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
    } catch (error) {
      showNotice($("#ai-ingest-form-message"), readableError(error));
    }
  });

  aiIngestForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!reviewingIngestId) return;
    const status = aiIngestForm.elements.status.value;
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
      category: aiIngestForm.elements.ai_category.value.trim() || null,
      tags: readIngestTags(),
      seo_title: aiIngestForm.elements.ai_seo_title.value.trim() || null,
      seo_description: aiIngestForm.elements.ai_seo_description.value.trim() || null,
      is_featured: aiIngestForm.elements.is_featured.checked,
      is_breaking: aiIngestForm.elements.is_breaking.checked,
    };
    showNotice($("#ai-ingest-form-message"), "Article बनाइँदैछ…");
    try {
      await apiRequest(`/news-pipeline/ingestions/${reviewingIngestId}/convert`, { method: "POST", body: JSON.stringify(payload) });
      aiIngestDialog.close();
      setAiMessage("AI draft लाई article मा रूपान्तरण गरियो।", true);
      await Promise.all([loadAiIngestions(), loadNews(), loadOverview(), loadAiStatus()]);
    } catch (error) {
      showNotice($("#ai-ingest-form-message"), readableError(error));
    }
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
    try {
      const result = await apiRequest("/news-pipeline/drafts", { method: "POST", body: JSON.stringify(payload) });
      aiDraftDialog.close();
      await Promise.all([loadAiIngestions(), loadAiStatus()]);
      openIngestDialog(result.item);
    } catch (error) {
      showNotice($("#ai-draft-form-message"), readableError(error));
    }
  });

  $("#refresh-ai-sources").addEventListener("click", loadAiSources);
  $("#refresh-ai-ingestions").addEventListener("click", () => loadAiIngestions());
  $("#ai-ingest-status-filter").addEventListener("change", () => {
    aiIngestionPage = 1;
    loadAiIngestions();
  });
  let aiIngestSearchTimer;
  $("#ai-ingest-search").addEventListener("input", () => {
    clearTimeout(aiIngestSearchTimer);
    aiIngestSearchTimer = setTimeout(() => {
      aiIngestionPage = 1;
      loadAiIngestions();
    }, 250);
  });
  $("#ai-ingest-prev").addEventListener("click", () => {
    if (aiIngestionPage > 1) {
      aiIngestionPage -= 1;
      loadAiIngestions();
    }
  });
  $("#ai-ingest-next").addEventListener("click", () => {
    if (aiIngestionPage < aiIngestionPages) {
      aiIngestionPage += 1;
      loadAiIngestions();
    }
  });

  async function initializeDashboard() {
    await Promise.all([
      loadOverview(),
      loadNews(),
      loadAiStatus(),
      loadAiSources(),
      loadAiIngestions(),
      loadDirectoryListings(),
      loadContentModule("jobs"),
      loadContentModule("marketplace"),
      loadEnquiries(),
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
      loadAccounts(),
      loadStaffRoles(),
      loadActivitySecurity(),
    ]);
  }

  openExistingSession();
})();
