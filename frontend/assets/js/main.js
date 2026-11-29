(() => {
  const welcomeOverlay = document.getElementById('welcome-overlay');
  const closeWelcome = () => {
    if (welcomeOverlay) welcomeOverlay.classList.add('hidden');
    try {
      sessionStorage.setItem('4p-welcome-seen', '1');
    } catch (error) {
      console.warn('Welcome preference could not be saved for this browser session.', error);
    }
  };
  let hasSeenWelcome = false;
  try {
    hasSeenWelcome = sessionStorage.getItem('4p-welcome-seen') === '1';
  } catch (error) {
    console.warn('Welcome preference could not be read for this browser session.', error);
  }
  if (hasSeenWelcome && welcomeOverlay) welcomeOverlay.classList.add('hidden');
  document.querySelectorAll('.welcome-close, [data-action="close-welcome"]').forEach((button) => button.addEventListener('click', closeWelcome));
  if (welcomeOverlay) welcomeOverlay.addEventListener('click', (event) => {
    if (event.target === welcomeOverlay) closeWelcome();
  });

  // Clean section URLs ("/news", "/directory", ...) instead of "/#news" so the
  // address bar never exposes the frontend folder or hash. Deep links work
  // because the backend and the production server fall back to index.html.
  const sectionIds = new Set([
    'top', 'news', 'business', 'directory', 'jobs', 'marketplace', 'track',
    'research', 'tv', 'about', 'contact', 'advertise', 'services',
    'service-media', 'service-research', 'service-digital',
    'service-verify', 'service-corporate',
  ]);
  const sectionPath = (id) => (!id || id === 'top' ? '/' : `/${id}`);
  const sectionFromPath = () => {
    const raw = decodeURIComponent(window.location.pathname || '/').replace(/\/+$/, '');
    const id = raw.split('/').filter(Boolean).pop() || 'top';
    return sectionIds.has(id) ? id : null;
  };
  const scrollToSection = (id, behavior = 'smooth') => {
    const target = document.getElementById(id);
    if (!target) return false;
    const startY = window.scrollY;
    target.scrollIntoView({ behavior, block: 'start' });
    if (behavior === 'smooth') {
      // Some browsers drop a smooth scroll when the click also closes a
      // dropdown (layout change in the same task). If nothing moved, jump.
      window.setTimeout(() => {
        if (Math.abs(window.scrollY - startY) < 4) {
          target.scrollIntoView({ behavior: 'auto', block: 'start' });
        }
      }, 500);
    }
    return true;
  };
  const setSectionUrl = (id, replace = false) => {
    if (window.location.protocol === 'file:') return;
    const url = sectionPath(id);
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` === url) return;
    try {
      window.history[replace ? 'replaceState' : 'pushState']({ section: id }, '', url);
    } catch (error) {
      console.warn('Section URL could not be updated.', error);
    }
  };
  const navigateToSection = (id, replace = false) => {
    setSectionUrl(id, replace);
    // Let the current click (which may close a dropdown) finish first, so its
    // layout change cannot cancel the scroll.
    window.requestAnimationFrame(() => {
      if (id === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
      else scrollToSection(id);
    });
  };
  const followNavTarget = (hash) => {
    const id = hash.slice(1);
    if (sectionIds.has(id)) navigateToSection(id);
    else window.location.hash = hash;
  };
  const restoreSectionFromUrl = () => {
    const hashTarget = window.location.hash && document.getElementById(window.location.hash.slice(1));
    if (hashTarget) {
      hashTarget.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const id = sectionFromPath();
    if (!id || id === 'top') return;
    scrollToSection(id, 'auto');
  };
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  if (document.readyState === 'complete') restoreSectionFromUrl();
  else window.addEventListener('load', restoreSectionFromUrl, { once: true });
  window.addEventListener('popstate', () => {
    const hashTarget = window.location.hash && document.getElementById(window.location.hash.slice(1));
    if (hashTarget) {
      hashTarget.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    const id = sectionFromPath();
    if (!id || id === 'top') window.scrollTo({ top: 0, behavior: 'auto' });
    else scrollToSection(id, 'auto');
  });
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const id = link.getAttribute('href').slice(1);
    if (!sectionIds.has(id)) return;
    event.preventDefault();
    navigateToSection(id);
  });

  const closeDropdowns = () => document.querySelectorAll('.nav-item.has-dropdown.open').forEach((item) => {
    item.classList.remove('open');
    const button = item.querySelector('.nav-drop-btn');
    if (button) button.setAttribute('aria-expanded', 'false');
  });
  const navToggle = document.querySelector('.nav-toggle');
  const navLinks = document.getElementById('main-nav-links');
  if (navToggle && navLinks) {
    navToggle.addEventListener('click', () => {
      const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
      navToggle.setAttribute('aria-expanded', String(!isOpen));
      navLinks.classList.toggle('open', !isOpen);
    });
    navLinks.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
      navToggle.setAttribute('aria-expanded', 'false');
      navLinks.classList.remove('open');
      closeDropdowns();
    }));
  }
  document.querySelectorAll('.nav-item.has-dropdown').forEach((item) => {
    const button = item.querySelector('.nav-drop-btn');
    if (!button) return;
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const shouldOpen = !item.classList.contains('open');
      closeDropdowns();
      if (shouldOpen) {
        item.classList.add('open');
        button.setAttribute('aria-expanded', 'true');
      }
    });
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.nav-item.has-dropdown')) closeDropdowns();
    if (navToggle && navLinks && !event.target.closest('nav.mainnav')) {
      navToggle.setAttribute('aria-expanded', 'false');
      navLinks.classList.remove('open');
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeDropdowns();
      if (navToggle && navLinks) {
        navToggle.setAttribute('aria-expanded', 'false');
        navLinks.classList.remove('open');
      }
      if (welcomeOverlay && !welcomeOverlay.classList.contains('hidden')) closeWelcome();
    }
  });

  document.querySelectorAll('[data-listing-plan]').forEach((button) => button.addEventListener('click', () => {
    if (button.dataset.listingPlan === 'free') {
      const form = document.getElementById('free-listing-form');
      if (form) {
        form.hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    const paymentPanel = document.getElementById('listing-payment');
    if (!paymentPanel) return;
    if (button.dataset.listingPlan === 'premium') {
      paymentPanel.hidden = false;
      const premiumForm = paymentPanel.querySelector('#premium-listing-form');
      if (premiumForm) premiumForm.hidden = false;
      const completion = paymentPanel.querySelector('[data-premium-completion]');
      if (completion) completion.hidden = true;
      paymentPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      loadPremiumOptions();
    } else {
      paymentPanel.hidden = true;
      const contact = document.getElementById('contact');
      if (contact) contact.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }));
  const validateFormSubmission = (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form) return;
    let invalidField = null;
    form.querySelectorAll('input, select, textarea').forEach((field) => {
      if (field.type === 'hidden' || field.disabled) return;
      field.setCustomValidity('');
      if (field.required && field.type !== 'checkbox' && field.type !== 'radio'
        && typeof field.value === 'string' && field.value.trim() === '') {
        field.setCustomValidity('यो फाँट अनिवार्य छ।');
      }
      if (field.validity.valid) field.removeAttribute('aria-invalid');
      else {
        field.setAttribute('aria-invalid', 'true');
        invalidField ||= field;
      }
    });
    if (!invalidField && !form.checkValidity()) {
      invalidField = form.querySelector(':invalid');
    }
    if (invalidField) {
      event.preventDefault();
      event.stopImmediatePropagation();
      invalidField.reportValidity();
      invalidField.focus();
    }
  };
  document.addEventListener('submit', validateFormSubmission, true);
  document.addEventListener('input', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) return;
    field.setCustomValidity('');
    field.removeAttribute('aria-invalid');
  });
  document.querySelectorAll('form').forEach((form) => form.addEventListener('submit', (event) => event.preventDefault()));

  const directoryForm = document.getElementById('free-listing-form');
  if (directoryForm) {
    const preview = directoryForm.querySelector('[data-directory-preview]');
    const previewButton = directoryForm.querySelector('[data-action="preview-directory-listing"]');
    const submitButton = directoryForm.querySelector('[data-action="submit-directory-listing"]');
    const resetPreview = () => {
      preview.hidden = true;
      previewButton.hidden = false;
      submitButton.hidden = true;
    };
    previewButton.addEventListener('click', () => {
      if (!directoryForm.reportValidity()) return;
      preview.querySelectorAll('[data-preview-field]').forEach((field) => {
        const input = directoryForm.elements.namedItem(field.dataset.previewField);
        field.textContent = input.value.trim() || 'उल्लेख गरिएको छैन';
      });
      preview.hidden = false;
      previewButton.hidden = true;
      submitButton.hidden = false;
      preview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    directoryForm.querySelector('[data-action="edit-directory-listing"]').addEventListener('click', resetPreview);
    directoryForm.addEventListener('input', resetPreview);
    directoryForm.addEventListener('change', resetPreview);
  }

  const resolveApiBase = () => {
    const configured = String(window.FOURP_API_BASE || document.body.dataset.apiBase || '').replace(/\/$/, '');
    if (configured) return configured;
    const { protocol, hostname, port } = window.location;
    const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1'
      || hostname === '::1' || hostname === '[::1]';
    if (protocol === 'file:' || (isLocalHost && port && port !== '4000')) {
      return 'http://localhost:4000/api/v1';
    }
    return '/api/v1';
  };
  const apiBase = resolveApiBase();
  const isNetworkError = (error) => error instanceof TypeError
    || /failed to fetch|network ?error|load failed|network request failed/i.test(String(error?.message || ''));
  const networkErrorMessage = 'सर्भरसँग जडान हुन सकेन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।';
  const readableError = (error, fallback = 'केही गडबड भयो। कृपया पुनः प्रयास गर्नुहोस्।') => {
    const message = String(error?.message || error || '').trim();
    if (!message || isNetworkError(error) || /failed to fetch|network ?error|load failed/i.test(message)) {
      return networkErrorMessage;
    }
    if (/^(request failed|unknown|internal|unexpected|json)/i.test(message) || /\(HTTP \d+\)/.test(message)) {
      return fallback;
    }
    return message;
  };
  const friendlyValidationMessage = (message) => {
    const text = String(message || '').trim();
    if (!text) return '';
    if (/invalid email/i.test(text)) return 'कृपया मान्य इमेल ठेगाना लेख्नुहोस्।';
    if (/invalid url/i.test(text)) return 'कृपया मान्य वेबसाइट लिङ्क लेख्नुहोस्।';
    const min = text.match(/at least (\d+)/i);
    if (min) return `कम्तीमा ${min[1]} अक्षर आवश्यक छ।`;
    const max = text.match(/at most (\d+)/i);
    if (max) return `अधिकतम ${max[1]} अक्षर मात्र लेख्नुहोस्।`;
    if (/required/i.test(text)) return 'यो फाँट अनिवार्य छ।';
    if (/must be|invalid/i.test(text)) return 'कृपया मान्य जानकारी लेख्नुहोस्।';
    return text;
  };
  const submissionError = (result, status) => {
    if (status === 429) return 'धेरै पटक प्रयास भयो। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।';
    if (status >= 500) return 'सर्भरमा समस्या आयो। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।';
    const raw = String(result?.error || '');
    let heading = raw;
    if (/validation failed/i.test(raw)) heading = 'दिइएको जानकारी मिलेन। कृपया फाँटहरू जाँच्नुहोस्।';
    else if (/unknown submission type/i.test(raw)) heading = 'यो फारम हाल उपलब्ध छैन।';
    else if (/not found/i.test(raw)) heading = 'माग गरिएको जानकारी भेटिएन।';
    else if (!raw || /internal|unexpected|request failed/i.test(raw)) {
      heading = 'जानकारी पठाउन सकिएन। कृपया पुनः प्रयास गर्नुहोस्।';
    }
    const details = Array.isArray(result?.details)
      ? result.details.map((item) => friendlyValidationMessage(item.message)).filter(Boolean).join(' ')
      : '';
    return details ? `${heading} ${details}` : heading;
  };

  const parseJsonResponse = async (response) => {
    const text = await response.text();
    if (!text) return {};
    try {
      return JSON.parse(text);
    } catch (error) {
      const preview = text.trim().slice(0, 40).replace(/\s+/g, ' ');
      console.error('The API did not return JSON.', {
        status: response.status,
        url: response.url || apiBase,
        bodyStart: preview,
      });
      if (preview.startsWith('<')) {
        throw new Error('सर्भरबाट अपेक्षित जवाफ प्राप्त भएन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।');
      }
      throw new Error('सर्भरको जवाफ बुझ्न सकिएन। कृपया पुनः प्रयास गर्नुहोस्।');
    }
  };

  const toastStack = document.createElement('div');
  toastStack.className = 'toast-stack';
  toastStack.setAttribute('aria-live', 'polite');
  document.body.append(toastStack);
  const dismissToast = (toast) => {
    toast.classList.add('is-dismissing');
    setTimeout(() => toast.remove(), 350);
  };
  const notify = (message, type = 'success', timeout = 5000) => {
    if (!message) return;
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    toastStack.append(toast);
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    const timer = setTimeout(() => dismissToast(toast), timeout);
    toast.addEventListener('click', () => {
      clearTimeout(timer);
      dismissToast(toast);
    });
  };

  let initialLoadComplete = document.readyState === 'complete';
  if (!initialLoadComplete) window.addEventListener('load', () => { initialLoadComplete = true; }, { once: true });
  const statusTimers = new WeakMap();
  const enhanceStatus = (status) => {
    const message = status.textContent.trim();
    if (!message) return;
    const success = status.dataset.state === 'success' || status.classList.contains('success');
    const error = status.dataset.state === 'error';
    if (!success && !error) {
      clearTimeout(statusTimers.get(status));
      status.classList.remove('is-dismissing');
      delete status.dataset.feedbackFor;
      return;
    }
    if (status.dataset.feedbackFor === message) return;
    status.dataset.feedbackFor = message;
    status.classList.remove('is-dismissing');
    if (initialLoadComplete && !(success && status.hasAttribute('data-search-status'))) {
      status.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      notify(message, error ? 'error' : 'success', error ? 6500 : 4500);
    }
    if (!success) return;
    const isCompletion = status.hasAttribute('data-premium-completion')
      || status.hasAttribute('data-upgrade-completion');
    if (isCompletion) return;
    clearTimeout(statusTimers.get(status));
    const linger = /reference|सन्दर्भ|LST-|PAY-|TRK-|REF-/i.test(message) ? 15000 : 7000;
    statusTimers.set(status, setTimeout(() => {
      status.classList.add('is-dismissing');
      setTimeout(() => {
        if (status.dataset.feedbackFor !== message) return;
        status.textContent = '';
        delete status.dataset.state;
        status.classList.remove('is-dismissing');
        delete status.dataset.feedbackFor;
      }, 350);
    }, linger));
  };
  new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      const node = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
      const status = node?.closest('.form-status, .notice, #track-status, .search-status, [data-submit-status], [data-premium-status], [data-upgrade-status], [data-premium-completion], [data-upgrade-completion]');
      if (status) enhanceStatus(status);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  const premiumForm = document.getElementById('premium-listing-form');
  const premiumStatus = premiumForm?.querySelector('[data-premium-status]');
  const premiumSubmitButton = premiumForm?.querySelector('[data-premium-submit]');
  const premiumCompletion = premiumForm?.parentElement.querySelector('[data-premium-completion]');
  const premiumPrice = premiumForm?.querySelector('[data-premium-price]');
  const premiumWalletInstructions = premiumForm?.querySelector('[data-premium-wallet-instructions]');
  const premiumGateway = premiumForm?.elements.namedItem('gateway');
  const premiumPreview = premiumForm?.querySelector('[data-premium-preview]');
  const premiumPreviewContent = premiumForm?.querySelector('[data-premium-preview-content]');
  const premiumPaymentStep = premiumForm?.querySelector('[data-premium-payment]');
  const previewPremiumButton = premiumForm?.querySelector('[data-action="preview-premium-listing"]');
  const continuePremiumButton = premiumForm?.querySelector('[data-action="continue-premium-listing"]');
  const editPremiumButton = premiumForm?.querySelector('[data-action="edit-premium-listing"]');
  let premiumOptionsLoaded = false;
  let premiumFeeAmount = null;
  let premiumDurationMonths = 12;
  let premiumWalletNumber = '9843769474';
  let premiumWalletQrCodes = {};

  const updatePremiumWalletQr = (form) => {
    if (!form) return;
    const qrSection = form.querySelector('[data-wallet-qr]');
    const image = qrSection?.querySelector('[data-wallet-qr-image]');
    const method = form.elements.namedItem('gateway')?.value;
    const imageUrl = premiumWalletQrCodes[method];
    if (!qrSection || !image) return;
    qrSection.hidden = !imageUrl;
    if (!imageUrl) {
      image.removeAttribute('src');
      image.alt = '';
      return;
    }
    image.src = imageUrl;
    image.alt = `${method === 'esewa_wallet' ? 'eSewa' : 'Khalti'} Wallet payment QR code`;
  };

  const loadPremiumOptions = async (silent = false) => {
    if (!premiumForm) return false;
    if (premiumOptionsLoaded) {
      if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      return true;
    }
    premiumOptionsLoaded = true;
    try {
      const response = await fetch(`${apiBase}/directory/premium/options`);
      const options = await parseJsonResponse(response);
      if (!response.ok) throw new Error(options.error || `Request failed (${response.status})`);
      premiumFeeAmount = Number(options.amount) > 0 ? Number(options.amount) : null;
      premiumDurationMonths = Number(options.duration_months) || premiumDurationMonths;
      premiumWalletQrCodes = options.wallet_qr_codes || {};
      if (premiumPrice) {
        premiumPrice.textContent = premiumFeeAmount
          ? `Premium शुल्क: NPR ${premiumFeeAmount.toLocaleString('en-IN')} / ${premiumDurationMonths} महिना`
          : 'Premium listing शुल्क administrator ले configure गर्न बाँकी छ। अहिले व्यवसाय विवरण पेश गर्नुहोस्; कार्यालयले शुल्क पुष्टि गरेपछि मात्र wallet मा रकम पठाउनुहोस्।';
      }
      if (options.wallet_number) premiumWalletNumber = String(options.wallet_number);
      updatePremiumWalletInstructions();
      applyPremiumPriceLabels();
      updatePremiumWalletQr(premiumForm);
      updatePremiumWalletQr(upgradeForm);
      if (premiumGateway instanceof HTMLSelectElement) premiumGateway.disabled = false;
      if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      return true;
    } catch (error) {
      premiumOptionsLoaded = false;
      console.error('Premium listing payment options could not be loaded.', error);
      if (!silent) {
        if (premiumPrice) premiumPrice.textContent = 'माफ गर्नुहोस्, प्रिमियम शुल्क लोड हुन सकेन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।';
        applyPremiumPriceLabels('माफ गर्नुहोस्, प्रिमियम शुल्क लोड हुन सकेन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।');
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = readableError(error);
        }
      }
      if (premiumGateway instanceof HTMLSelectElement) premiumGateway.disabled = true;
      if (premiumSubmitButton) premiumSubmitButton.disabled = true;
      return false;
    }
  };

  const updatePremiumWalletInstructions = () => {
    if (!premiumWalletInstructions) return;
    const wallet = premiumGateway?.value === 'esewa_wallet' ? 'eSewa Wallet' : 'Khalti Wallet';
    premiumWalletInstructions.textContent = premiumFeeAmount
      ? `${wallet} मा NPR ${premiumFeeAmount.toLocaleString('en-IN')} ${premiumDurationMonths} महिनाका लागि ${premiumWalletNumber} मा पठाउनुहोस्। Transaction ID राखेर submit गर्नुहोस्। कार्यालयले भुक्तानी र प्रोफाइल जाँचेर approve/reject गर्नेछ।`
      : `${wallet} मा रकम पठाउने नम्बर ${premiumWalletNumber} हो। शुल्क नतोकिएकाले कार्यालयले रकम पुष्टि नगरेसम्म पैसा नपठाउनुहोस्। भुक्तानी गरेपछि transaction ID राखेर submit गर्नुहोस्। कार्यालयले भुक्तानी र प्रोफाइल जाँचेर approve/reject गर्नेछ।`;
  };

  const premiumPriceLabel = () => premiumFeeAmount
    ? `NPR ${premiumFeeAmount.toLocaleString('en-IN')} / ${premiumDurationMonths} महिना`
    : null;

  const applyPremiumPriceLabels = (errorMessage = null) => {
    const label = errorMessage
      || premiumPriceLabel()
      || 'शुल्क कार्यालयले तोक्ने';
    document.querySelectorAll('[data-plan-price]').forEach((el) => { el.textContent = label; });
    const upgradePrice = document.querySelector('[data-upgrade-price]');
    if (upgradePrice) {
      upgradePrice.textContent = errorMessage
        || (premiumPriceLabel()
          ? `Premium शुल्क: NPR ${premiumFeeAmount.toLocaleString('en-IN')} / ${premiumDurationMonths} महिना`
          : 'Premium listing शुल्क administrator ले configure गर्न बाँकी छ। कार्यालयले शुल्क पुष्टि गरेपछि मात्र wallet मा रकम पठाउनुहोस्।');
    }
    const upgradeNote = document.querySelector('[data-upgrade-wallet-note]');
    if (!upgradeNote) return;
    if (errorMessage) {
      upgradeNote.textContent = '';
      return;
    }
    const upgradeForm = document.getElementById('premium-upgrade-form');
    const wallet = upgradeForm?.elements.namedItem('gateway')?.value === 'khalti_wallet'
      ? 'Khalti Wallet' : 'eSewa Wallet';
    upgradeNote.textContent = premiumFeeAmount
      ? `${wallet} मा NPR ${premiumFeeAmount.toLocaleString('en-IN')} ${premiumDurationMonths} महिनाका लागि ${premiumWalletNumber} मा पठाउनुहोस्। पठाएपछि Transaction ID फारममा राख्नुहोस्।`
      : `${wallet} मा रकम पठाउने नम्बर ${premiumWalletNumber} हो। शुल्क नतोकिएकाले कार्यालयले पुष्टि नगरेसम्म पैसा नपठाउनुहोस्।`;
  };

  const upgradePanel = document.getElementById('listing-upgrade');
  const upgradeForm = document.getElementById('premium-upgrade-form');
  const upgradeStatus = upgradeForm?.querySelector('[data-upgrade-status]');
  const upgradeCompletion = upgradePanel?.querySelector('[data-upgrade-completion]');
  const upgradeSubmitButton = upgradeForm?.querySelector('button[type="submit"]');

  document.querySelectorAll('[data-action="open-premium-upgrade"]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!upgradePanel) return;
      document.getElementById('listing-payment')?.setAttribute('hidden', '');
      document.getElementById('free-listing-form')?.setAttribute('hidden', '');
      upgradePanel.hidden = false;
      if (upgradeCompletion) upgradeCompletion.hidden = true;
      if (upgradeForm) upgradeForm.hidden = false;
      upgradePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      loadPremiumOptions();
    });
  });

  if (upgradeForm) {
    upgradeForm.elements.namedItem('gateway')?.addEventListener('change', () => {
      applyPremiumPriceLabels();
      updatePremiumWalletQr(upgradeForm);
    });
    upgradeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!upgradeForm.reportValidity()) return;
      if (!await loadPremiumOptions()) return;
      const payload = Object.fromEntries(new FormData(upgradeForm).entries());
      payload.listing_reference = String(payload.listing_reference || '').trim().toUpperCase();
      if (upgradeSubmitButton) upgradeSubmitButton.disabled = true;
      if (upgradeStatus) {
        upgradeStatus.dataset.state = '';
        upgradeStatus.textContent = 'पेश गर्दैछ...';
      }
      try {
        const response = await fetch(`${apiBase}/directory/premium/upgrade`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await parseJsonResponse(response).catch(() => ({}));
        if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
        upgradeForm.hidden = true;
        if (upgradeStatus) upgradeStatus.textContent = '';
        if (upgradeCompletion) {
          upgradeCompletion.hidden = false;
          upgradeCompletion.dataset.state = 'success';
          upgradeCompletion.textContent = [
            body.message,
            `Listing reference: ${body.item.reference_code}`,
            `Payment reference: ${body.payment.reference}`,
            body.payment.amount ? `शुल्क: NPR ${body.payment.amount}` : 'शुल्क: कार्यालयले तोक्ने',
          ].join(' · ');
        }
      } catch (error) {
        if (upgradeStatus) {
          upgradeStatus.dataset.state = 'error';
          upgradeStatus.textContent = readableError(error);
        }
      } finally {
        if (upgradeSubmitButton) upgradeSubmitButton.disabled = false;
      }
    });
  }

  applyPremiumPriceLabels();
  loadPremiumOptions(true);

  if (premiumForm) {
    const productList = premiumForm.querySelector('[data-products-services]');
    const addProductButton = premiumForm.querySelector('[data-action="add-directory-product"]');
    const description = premiumForm.elements.namedItem('description');
    const descriptionCount = premiumForm.querySelector('[data-description-count]');
    const profileInputs = premiumForm.querySelector('.premium-form-grid');
    const consentInput = premiumForm.elements.namedItem('consent');
    const establishedYearInput = premiumForm.elements.namedItem('established_year');
    if (establishedYearInput instanceof HTMLInputElement) {
      establishedYearInput.max = String(new Date().getFullYear());
    }

    const hidePremiumReview = () => {
      if (premiumPreview) premiumPreview.hidden = true;
      if (premiumPaymentStep) premiumPaymentStep.hidden = true;
      if (previewPremiumButton) previewPremiumButton.hidden = false;
      if (consentInput instanceof HTMLInputElement) {
        consentInput.disabled = true;
        consentInput.checked = false;
      }
      if (premiumStatus) premiumStatus.textContent = '';
    };
    const validateProductFields = () => {
      const invalidField = productList?.querySelector(':invalid');
      if (!(invalidField instanceof HTMLInputElement || invalidField instanceof HTMLTextAreaElement)) return true;
      invalidField.reportValidity();
      return false;
    };
    const addPreviewValue = (label, value) => {
      if (!premiumPreviewContent || !value) return;
      const line = document.createElement('p');
      const title = document.createElement('strong');
      title.textContent = `${label}: `;
      line.append(title, document.createTextNode(value));
      premiumPreviewContent.append(line);
    };
    const showPremiumPreview = () => {
      if (!premiumForm.reportValidity() || !validateProductFields()) return;
      const descriptionText = premiumForm.elements.namedItem('description').value.trim();
      if (!premiumPreviewContent || !premiumPreview) return;
      premiumPreviewContent.querySelectorAll('img').forEach((image) => URL.revokeObjectURL(image.src));
      premiumPreviewContent.replaceChildren();
      [
        ['व्यवसाय', premiumForm.elements.namedItem('business_name').value],
        ['ट्यागलाइन', premiumForm.elements.namedItem('tagline').value],
        ['श्रेणी', premiumForm.elements.namedItem('category').value],
        ['दर्ता नम्बर', premiumForm.elements.namedItem('registration_number').value],
        ['स्थापना वर्ष', premiumForm.elements.namedItem('established_year').value],
        ['ठेगाना', premiumForm.elements.namedItem('physical_address').value],
        ['सम्पर्क फोन', [premiumForm.elements.namedItem('phone').value, premiumForm.elements.namedItem('secondary_phone').value].filter(Boolean).join(' / ')],
        ['इमेल', premiumForm.elements.namedItem('email').value],
        ['वेबसाइट', premiumForm.elements.namedItem('website').value],
        ['व्यवसाय विवरण', descriptionText],
        ['मुख्य विशेषता', premiumForm.elements.namedItem('highlights').value],
        ['काम गर्ने समय', premiumForm.elements.namedItem('working_hours').value],
        ['प्रमोशनल भिडियो', premiumForm.elements.namedItem('promotional_video_url').value],
        ['Facebook', premiumForm.elements.namedItem('facebook_url').value],
        ['Instagram', premiumForm.elements.namedItem('instagram_url').value],
        ['LinkedIn', premiumForm.elements.namedItem('linkedin_url').value],
        ['TikTok', premiumForm.elements.namedItem('tiktok_url').value],
        ['WhatsApp/Viber', premiumForm.elements.namedItem('whatsapp').value],
        ['प्रतिनिधि', premiumForm.elements.namedItem('contact_person').value],
        ['सेवा/उत्पादन', [...premiumForm.querySelectorAll('[data-product-row]')].map((row) =>
          `${row.querySelector('[data-product-name]').value} — ${row.querySelector('[data-product-description]').value}${row.querySelector('[data-product-price]').value ? ` (${row.querySelector('[data-product-price]').value})` : ''}`).join('; ')],
      ].forEach(([label, value]) => addPreviewValue(label, value));
      const images = [...premiumForm.querySelectorAll('input[type="file"]')].flatMap((input) =>
        [...input.files].map((file) => ({ name: input.name, file })));
      images.forEach(({ name, file }) => {
        if (!file.type.startsWith('image/')) return;
        const image = document.createElement('img');
        image.className = 'premium-preview-image';
        image.alt = `${name}: ${file.name}`;
        image.src = URL.createObjectURL(file);
        premiumPreviewContent.append(image);
      });
      previewPremiumButton.hidden = true;
      premiumPreview.hidden = false;
      premiumPaymentStep.hidden = true;
      premiumPreview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };

    const updateDescriptionCount = () => {
      if (descriptionCount && description instanceof HTMLTextAreaElement) {
        const count = description.value.trim().split(/\s+/u).filter(Boolean).length;
        descriptionCount.textContent = String(count);
      }
    };
    if (description instanceof HTMLTextAreaElement) description.addEventListener('input', updateDescriptionCount);

    const updateProductFields = () => {
      if (!productList) return;
      const rows = [...productList.querySelectorAll('[data-product-row]')];
      rows.forEach((row, index) => {
        const image = row.querySelector('[data-product-image]');
        image.name = `product_image_${index}`;
        const remove = row.querySelector('[data-remove-product]');
        if (remove) remove.hidden = rows.length === 1;
      });
      if (addProductButton) addProductButton.disabled = rows.length >= 10;
    };

    addProductButton?.addEventListener('click', () => {
      if (!productList || productList.querySelectorAll('[data-product-row]').length >= 10) return;
      const row = document.createElement('div');
      row.className = 'premium-product-row';
      row.dataset.productRow = '';
      row.innerHTML = `
        <label>नाम *<input data-product-name required maxlength="160"></label>
        <label>मूल्य / मूल्य दायरा<input data-product-price maxlength="120" placeholder="वैकल्पिक"></label>
        <label class="premium-form-wide"><span data-i18n="productDescriptionOptionalLabel">छोटो विवरण (वैकल्पिक)</span><textarea data-product-description maxlength="1000" rows="2"></textarea></label>
        <label>तस्बिर<input data-product-image type="file" accept="image/jpeg,image/png,image/webp"></label>
        <button type="button" class="btn btn-outline" data-remove-product>यो हटाउनुहोस्</button>`;
      row.querySelector('[data-remove-product]').addEventListener('click', () => {
        row.remove();
        updateProductFields();
      });
      productList.append(row);
      updateProductFields();
    });
    updateProductFields();
    previewPremiumButton?.addEventListener('click', showPremiumPreview);
    editPremiumButton?.addEventListener('click', () => {
      hidePremiumReview();
      profileInputs?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    continuePremiumButton?.addEventListener('click', async () => {
      if (!await loadPremiumOptions()) return;
      if (consentInput instanceof HTMLInputElement) consentInput.disabled = false;
      if (premiumPreview) premiumPreview.hidden = false;
      if (premiumPaymentStep) premiumPaymentStep.hidden = false;
      premiumPaymentStep?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    profileInputs?.addEventListener('input', hidePremiumReview);
    profileInputs?.addEventListener('change', hidePremiumReview);
    productList?.addEventListener('input', hidePremiumReview);
    productList?.addEventListener('change', hidePremiumReview);
    premiumGateway?.addEventListener('change', () => {
      updatePremiumWalletInstructions();
      updatePremiumWalletQr(premiumForm);
    });

    premiumForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!premiumForm.reportValidity() || !validateProductFields()) return;
      if (!premiumPreview || premiumPreview.hidden || !premiumPaymentStep || premiumPaymentStep.hidden) {
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = 'पेश गर्नुअघि व्यवसाय विवरणको Preview हेरेर अर्को चरणमा जानुहोस्।';
        }
        return;
      }

      const fileInputs = [...premiumForm.querySelectorAll('input[type="file"]')];
      const galleryInput = premiumForm.elements.namedItem('gallery_images');
      if (galleryInput instanceof HTMLInputElement && galleryInput.files.length > 10) {
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = 'ग्यालरीमा बढीमा १० तस्बिर मात्र राख्न सकिन्छ।';
        }
        return;
      }
      const invalidFile = fileInputs.find((input) => [...input.files].some((file) =>
        file.size > (input.name === 'logo' ? 2 : 5) * 1024 * 1024));
      if (invalidFile) {
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = invalidFile.name === 'logo'
            ? 'लोगोको फाइल बढीमा २ MB हुनुपर्छ।'
            : 'हरेक तस्बिरको फाइल बढीमा ५ MB हुनुपर्छ।';
        }
        return;
      }

      const products = [...premiumForm.querySelectorAll('[data-product-row]')].map((row) => ({
        name: row.querySelector('[data-product-name]').value.trim(),
        description: row.querySelector('[data-product-description]').value.trim(),
        price: row.querySelector('[data-product-price]').value.trim(),
      }));
      const formData = new FormData(premiumForm);
      formData.append('products_services_json', JSON.stringify(products));
      if (premiumStatus) {
        premiumStatus.dataset.state = 'loading';
        premiumStatus.textContent = 'कार्यालयमा व्यवसाय प्रोफाइल पेश गर्दै...';
      }
      if (premiumCompletion) premiumCompletion.hidden = true;
      if (premiumSubmitButton) premiumSubmitButton.disabled = true;

      try {
        const response = await fetch(`${apiBase}/directory/premium`, { method: 'POST', body: formData });
        const result = await parseJsonResponse(response);
        if (!response.ok) {
          throw new Error(submissionError(result, response.status));
        }
        if (premiumCompletion) {
          premiumCompletion.hidden = false;
          premiumCompletion.dataset.state = 'success';
          premiumCompletion.textContent = `${result.message} Reference: ${result.payment.reference}`;
        }
        premiumForm.reset();
        hidePremiumReview();
        if (premiumStatus) premiumStatus.textContent = '';
        premiumForm.hidden = true;
      } catch (error) {
        console.error('Premium directory submission failed.', error);
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = isNetworkError(error)
            ? networkErrorMessage
            : readableError(error);
        }
        if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      }
    });
  }
  const analyticsVisitorKey = '4p-analytics-visitor';
  let analyticsVisitorId;
  try {
    analyticsVisitorId = localStorage.getItem(analyticsVisitorKey);
    if (!analyticsVisitorId) {
      analyticsVisitorId = crypto.randomUUID();
      localStorage.setItem(analyticsVisitorKey, analyticsVisitorId);
    }
  } catch (error) {
    console.warn('Anonymous analytics visitor ID could not be stored.', error);
    analyticsVisitorId = crypto.randomUUID();
  }
  const sendAnalyticsEvent = (eventType, targetType = 'other', targetId = null) => {
    fetch(`${apiBase}/analytics/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitor_id: analyticsVisitorId,
        event_type: eventType,
        target_type: targetType,
        target_id: targetId,
        page_path: window.location.pathname || '/',
      }),
      keepalive: true,
    }).catch((error) => console.warn('Analytics event could not be sent.', error));
  };
  sendAnalyticsEvent('page_view', 'website');
  let hasTrackedScrollDepth = false;
  const trackScrollDepth = () => {
    if (hasTrackedScrollDepth) return;
    const scrollableHeight = document.documentElement.scrollHeight;
    if (scrollableHeight > 0 && (window.scrollY + window.innerHeight) / scrollableHeight >= 0.5) {
      hasTrackedScrollDepth = true;
      sendAnalyticsEvent('scroll_50', 'website');
    }
  };
  document.addEventListener('scroll', trackScrollDepth, { passive: true });
  window.addEventListener('resize', trackScrollDepth, { passive: true });
  trackScrollDepth();
  document.addEventListener('click', (event) => {
    const clickable = event.target.closest('a[href], button');
    if (clickable) sendAnalyticsEvent('click', 'other');
    const link = event.target.closest('a[href]');
    if (link) {
      const href = link.getAttribute('href') || '';
      const explicitEvent = link.dataset.analyticsEvent;
      if (explicitEvent) {
        sendAnalyticsEvent(explicitEvent, link.dataset.analyticsType || 'other', link.dataset.analyticsId || null);
      } else if (href.startsWith('tel:')) {
        sendAnalyticsEvent('contact_call_click', 'contact');
      } else if (/wa\.me|whatsapp\.com/i.test(href)) {
        sendAnalyticsEvent('contact_whatsapp_click', 'contact');
      } else if (/^https?:\/\//i.test(href)) {
        sendAnalyticsEvent('website_click', 'website');
      }
    }
    const resultCard = event.target.closest('.search-result-card');
    if (!resultCard) return;
    const eventByType = {
      news: ['news_click', 'news'],
      directory: ['business_profile_view', 'business'],
    };
    const tracked = eventByType[resultCard.dataset.resultType];
    if (tracked && resultCard.dataset.resultType !== 'directory') {
      sendAnalyticsEvent(tracked[0], tracked[1], resultCard.dataset.resultId || null);
    }
  });
  const translations = {
    np: {
      welcomeTitle: 'नमस्कार,<br>4P Media & Research Center मा स्वागत छ।',
      welcomeText1: 'समाचार, व्यवसाय, अनुसन्धान, रोजगारी, किनबेच र डिजिटल मिडिया एउटै platform मा।',
      welcomeText2: 'आफ्नो व्यवसायलाई 4P मा प्रस्तुत गर्नुहोस् वा तपाईंलाई चाहिएको सेवा खोज्नुहोस्।',
      welcomeTagline: '4P Media & Research Center<br>Media • Business • Research • Ideas',
      welcomeButton: 'बुझें, अगाडि बढ्नुहोस्',
      cityEdition: 'काठमाडौं संस्करण',
      newsletterLink: 'Newsletter',
      searchLink: 'Search',
      brandline: 'मिडिया • व्यवसाय • अनुसन्धान • विचार',
      subline: 'समाचार • भिडियो • अनुसन्धान • व्यवसाय',
      directoryLink: 'व्यवसाय खोज्नुहोस् →',
      menu: 'मेनु',
      navHome: 'मुख्य पृष्ठ',
      navNews: 'समाचार',
      navBusiness: 'व्यवसाय',
      navJobs: 'रोजगारी',
      navMarketplace: 'किनबेच',
      navTrack: 'आवेदन ट्र्याक',
      navResearch: 'अनुसन्धान',
      navServices: 'हाम्रो सेवाहरू',
      navAllServices: 'सबै सेवाहरू हेर्नुहोस् →',
      navAbout: 'हाम्रो बारेमा',
      navContact: 'सम्पर्क',
      navRegisterBusiness: 'आफ्नो व्यवसाय दर्ता गर्नुहोस्',
      navWorkWithUs: 'हामीसँग काम गर्नुहोस्',
      tickerLabel: 'ब्रेकिङ',
      tickerText: '4P News — पछिल्ला र महत्त्वपूर्ण अपडेटहरू यहाँ देखा पर्नेछन्।',
      siteSearchTitle: 'समाचार, व्यवसाय र अवसर खोज्नुहोस्',
      searchTypeLabel: 'खोज्ने सामग्री',
      searchQueryLabel: 'खोज शब्द',
      searchPlaceholder: 'के खोज्दै हुनुहुन्छ?',
      searchButton: 'खोज्नुहोस्',
      optionAll: 'सबै',
      optionNews: 'समाचार',
      optionBusiness: 'व्यवसाय कथा',
      optionDirectory: 'व्यवसाय डाइरेक्टरी',
      optionJobs: 'रोजगारी',
      optionMarketplace: 'किनबेच',
      latestNewsTitle: 'पछिल्ला समाचार',
      latestTabLatest: 'Latest',
      latestTabMostRead: 'Most Read',
      latestTabTrending: 'Trending',
      businessTitle: '4P व्यवसाय',
      businessSubtitle: 'नेपालका व्यवसाय, उद्यमी, उद्योग र नयाँ अवसरका कथाहरू।',
      businessMore: 'सबै Business Stories हेर्नुहोस् →',
      businessSearchPlaceholder: 'व्यवसाय, उद्यमी वा उद्योग खोज्नुहोस्...',
      businessSearchButton: 'खोज्नुहोस्',
      businessEmpty: 'अहिलेसम्म कुनै Business Story प्रकाशित गरिएको छैन।',
      businessSubmit: 'आफ्नो Business Story पेश गर्नुहोस् →',
      opportunitiesTitle: 'अवसरहरू',
      opportunityDirectory: 'व्यवसाय खोज्नुहोस् →',
      opportunityJobs: 'जागिर खोज्नुहोस् →',
      opportunityMarketplace: 'किन्नुहोस् / बेच्नुहोस् →',
      tvSubtitle: 'कथा, संवाद, अनुसन्धान र भिडियो पत्रकारिता।',
      tvWatchMore: '4P TV मा हेर्नुहोस् →',
      tvEmpty: 'अहिलेसम्म कुनै भिडियो थपिएको छैन। नयाँ भिडियो प्रकाशित भएपछि यहाँ featured भिडियो र archive देखा पर्नेछ।',
      tvChannel: 'हाम्रो YouTube च्यानल हेर्नुहोस् →',
      tvSubscribe: '4P TV YouTube च्यानल सब्स्क्राइब गर्नुहोस्',
    },
    en: {
      welcomeTitle: 'Hello,<br>Welcome to 4P Media & Research Center.',
      welcomeText1: 'News, business, research, jobs, marketplace and digital media in one platform.',
      welcomeText2: 'Present your business on 4P or discover the service you need.',
      welcomeTagline: '4P Media & Research Center<br>Media • Business • Research • Ideas',
      welcomeButton: 'Got it, continue',
      cityEdition: 'Kathmandu edition',
      newsletterLink: 'Newsletter',
      searchLink: 'Search',
      brandline: 'Media • Business • Research • Ideas',
      subline: 'News • Video • Research • Business',
      directoryLink: 'Find business →',
      menu: 'Menu',
      navHome: 'Home',
      navNews: 'News',
      navBusiness: 'Business',
      navJobs: 'Jobs',
      navMarketplace: 'Marketplace',
      navTrack: 'Track Application',
      navResearch: 'Research',
      navServices: 'Our Services',
      navAllServices: 'View all services →',
      navAbout: 'About Us',
      navContact: 'Contact',
      navRegisterBusiness: 'Register your business',
      navWorkWithUs: 'Work with us',
      tickerLabel: 'Breaking',
      tickerText: '4P News — latest updates and important stories appear here.',
      siteSearchTitle: 'Search news, business and opportunities',
      searchTypeLabel: 'Content type',
      searchQueryLabel: 'Search term',
      searchPlaceholder: 'What are you looking for?',
      searchButton: 'Search',
      optionAll: 'All',
      optionNews: 'News',
      optionBusiness: 'Business stories',
      optionDirectory: 'Business directory',
      optionJobs: 'Jobs',
      optionMarketplace: 'Marketplace',
      latestNewsTitle: 'Latest news',
      latestTabLatest: 'Latest',
      latestTabMostRead: 'Most Read',
      latestTabTrending: 'Trending',
      businessTitle: '4P Business',
      businessSubtitle: 'Stories from businesses, entrepreneurs, industries and new opportunities in Nepal.',
      businessMore: 'View all Business Stories →',
      businessSearchPlaceholder: 'Search for businesses, founders or industries...',
      businessSearchButton: 'Search',
      businessEmpty: 'No Business Story has been published yet.',
      businessSubmit: 'Submit your Business Story →',
      opportunitiesTitle: 'Opportunities',
      opportunityDirectory: 'Find business →',
      opportunityJobs: 'Find jobs →',
      opportunityMarketplace: 'Buy / sell →',
      tvSubtitle: 'Stories, interviews, research and video journalism.',
      tvWatchMore: 'Watch on 4P TV →',
      tvEmpty: 'No videos have been uploaded yet. Once new recordings are published, featured videos and archives will appear here.',
      tvChannel: 'Watch our YouTube channel →',
      tvSubscribe: 'Subscribe to 4P TV on YouTube',
    }
  };

  if (window.FOURP_I18N) {
    Object.assign(translations.np, window.FOURP_I18N.np || {});
    Object.assign(translations.en, window.FOURP_I18N.en || {});
  }

  const applyLanguage = (language) => {
    const values = translations[language] || translations.np;
    document.documentElement.lang = language === 'en' ? 'en' : 'ne';

    document.querySelectorAll('[data-i18n]').forEach((element) => {
      const key = element.dataset.i18n;
      if (Object.prototype.hasOwnProperty.call(values, key)) {
        element.innerHTML = values[key];
      }
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach((element) => {
      const key = element.dataset.i18nPlaceholder;
      if (Object.prototype.hasOwnProperty.call(values, key)) {
        element.placeholder = values[key];
      }
    });

    document.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
      const key = element.dataset.i18nAriaLabel;
      if (Object.prototype.hasOwnProperty.call(values, key)) {
        element.setAttribute('aria-label', values[key]);
      }
    });
  };

  const newsTipDialog = document.getElementById('news-tip-dialog');
  document.querySelectorAll('[data-action="open-news-tip"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      if (newsTipDialog?.showModal) newsTipDialog.showModal();
    });
  });
  document.querySelectorAll('[data-action="close-news-tip"]').forEach((button) => {
    button.addEventListener('click', () => newsTipDialog?.close());
  });
  document.querySelectorAll('[data-file-submit]').forEach((form) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submissionType = form.dataset.fileSubmit;
      const status = form.querySelector(`[data-submit-status="${submissionType}"]`);
      const button = form.querySelector('button[type="submit"]');
      if (!status) return;

      const formData = new FormData(form);
      const attachment = form.querySelector('input[type="file"]');
      if (attachment && !attachment.files?.length) formData.delete(attachment.name);
      if (attachment?.files?.[0]?.size > 10 * 1024 * 1024) {
        status.dataset.state = 'error';
        status.textContent = 'फाइल १० MB भन्दा सानो हुनुपर्छ।';
        return;
      }
      status.dataset.state = 'loading';
      status.textContent = 'पठाउँदै...';
      if (button) button.disabled = true;

      try {
        const endpoint = submissionType === 'news-tip' ? '/submissions/news-tip' : '/submissions/service-enquiry';
        const response = await fetch(`${apiBase}${endpoint}`, {
          method: 'POST',
          body: formData,
        });
        const result = await parseJsonResponse(response).catch(() => ({}));
        if (!response.ok) {
          throw new Error(submissionError(result, response.status));
        }
        status.dataset.state = 'success';
        status.textContent = result.message || (submissionType === 'news-tip'
          ? 'समाचार/सुझाव समीक्षा लागि सुरक्षित गरियो।'
          : 'तपाईंको सेवा सम्बन्धी enquiry 4P मा पठाइयो।');
        form.reset();
      } catch (error) {
        console.error(`${submissionType} submission failed.`, error);
        status.dataset.state = 'error';
        status.textContent = isNetworkError(error)
          ? networkErrorMessage
          : readableError(error);
      } finally {
        if (button) button.disabled = false;
      }
    });
  });

  // ---- Applications & Enquiries: apply, buy request and status tracking ----
  const jobApplyDialog = document.getElementById('job-apply-dialog');
  const buyRequestDialog = document.getElementById('buy-request-dialog');
  const clearFormStatus = (form) => {
    const status = form?.querySelector('.form-status');
    if (status) {
      status.textContent = '';
      delete status.dataset.state;
    }
  };
  const jsonError = async (response) => {
    const result = await parseJsonResponse(response).catch(() => ({}));
    return new Error(submissionError(result, response.status));
  };
  const appendTrackLink = (status, dialog) => {
    const link = document.createElement('a');
    link.href = '#track';
    link.textContent = ' स्थिति ट्र्याक गर्नुहोस् →';
    link.addEventListener('click', () => dialog?.close());
    status.append(link);
  };

  document.querySelectorAll('[data-action="close-job-apply"]').forEach((button) => {
    button.addEventListener('click', () => jobApplyDialog?.close());
  });
  document.querySelectorAll('[data-action="close-buy-request"]').forEach((button) => {
    button.addEventListener('click', () => buyRequestDialog?.close());
  });

  document.addEventListener('click', (event) => {
    const applyButton = event.target.closest('[data-apply-job]');
    if (applyButton && jobApplyDialog) {
      const idInput = document.getElementById('job-apply-id');
      const context = document.getElementById('job-apply-context');
      if (idInput) idInput.value = applyButton.dataset.applyJob || '';
      if (context) context.textContent = applyButton.dataset.jobContext || '';
      clearFormStatus(jobApplyForm);
      if (jobApplyDialog.showModal) jobApplyDialog.showModal();
      return;
    }
    const buyButton = event.target.closest('[data-buy-listing]');
    if (buyButton && buyRequestDialog) {
      const idInput = document.getElementById('buy-request-id');
      const context = document.getElementById('buy-request-context');
      if (idInput) idInput.value = buyButton.dataset.buyListing || '';
      if (context) context.textContent = buyButton.dataset.listingContext || '';
      clearFormStatus(buyRequestForm);
      if (buyRequestDialog.showModal) buyRequestDialog.showModal();
    }
  });

  const jobApplyForm = document.getElementById('job-apply-form');
  jobApplyForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!jobApplyForm.reportValidity()) return;
    const status = jobApplyForm.querySelector('.form-status');
    const button = jobApplyForm.querySelector('button[type="submit"]');
    const cvInput = jobApplyForm.querySelector('input[type="file"]');
    if (cvInput?.files?.[0]?.size > 5 * 1024 * 1024) {
      status.dataset.state = 'error';
      status.textContent = 'CV फाइल ५ MB भन्दा सानो हुनुपर्छ।';
      return;
    }
    status.dataset.state = 'loading';
    status.textContent = 'पठाउँदै...';
    if (button) button.disabled = true;
    try {
      const response = await fetch(`${apiBase}/submissions/job-application`, {
        method: 'POST',
        body: new FormData(jobApplyForm),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) throw await jsonError(response);
      status.dataset.state = 'success';
      status.textContent = result.message || 'आवेदन पठाइयो।';
      appendTrackLink(status, jobApplyDialog);
      jobApplyForm.reset();
    } catch (error) {
      console.error('Job application failed.', error);
      status.dataset.state = 'error';
      status.textContent = isNetworkError(error)
        ? networkErrorMessage
        : readableError(error);
    } finally {
      if (button) button.disabled = false;
    }
  });

  const buyRequestForm = document.getElementById('buy-request-form');
  buyRequestForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!buyRequestForm.reportValidity()) return;
    const status = buyRequestForm.querySelector('.form-status');
    const button = buyRequestForm.querySelector('button[type="submit"]');
    const payload = {};
    for (const [key, value] of new FormData(buyRequestForm)) {
      if (typeof value !== 'string' || value.trim() === '') continue;
      payload[key] = value.trim();
    }
    status.dataset.state = 'loading';
    status.textContent = 'पठाउँदै...';
    if (button) button.disabled = true;
    try {
      const response = await fetch(`${apiBase}/submissions/buy-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) throw await jsonError(response);
      status.dataset.state = 'success';
      status.textContent = result.message || 'किनुको अनुरोध पठाइयो।';
      appendTrackLink(status, buyRequestDialog);
      buyRequestForm.reset();
    } catch (error) {
      console.error('Buy request failed.', error);
      status.dataset.state = 'error';
      status.textContent = isNetworkError(error)
        ? networkErrorMessage
        : readableError(error);
    } finally {
      if (button) button.disabled = false;
    }
  });

  const trackForm = document.getElementById('track-form');
  const trackStatus = document.getElementById('track-status');
  const trackResult = document.getElementById('track-result');
  trackForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!trackForm.reportValidity()) return;
    const submit = trackForm.querySelector('button[type="submit"]');
    const payload = Object.fromEntries(new FormData(trackForm));
    payload.reference = String(payload.reference || '').trim().toUpperCase();
    trackResult.hidden = true;
    trackResult.replaceChildren();
    trackStatus.dataset.state = 'loading';
    trackStatus.textContent = 'खोज्दै...';
    if (submit) submit.disabled = true;
    try {
      const response = await fetch(`${apiBase}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) throw await jsonError(response);
      const item = result.item;
      const card = document.createElement('article');
      card.className = 'track-card';
      const heading = document.createElement('h3');
      heading.textContent = `${item.type_label} · ${item.reference_code}`;
      card.append(heading);
      if (item.title) {
        const title = document.createElement('p');
        title.className = 'track-title';
        title.textContent = item.subtitle ? `${item.title} · ${item.subtitle}` : item.title;
        card.append(title);
      }
      const badge = document.createElement('span');
      badge.className = 'track-badge';
      badge.dataset.status = item.status;
      badge.textContent = item.status_label;
      card.append(badge);
      const dates = document.createElement('p');
      dates.className = 'search-result-meta';
      const created = new Date(item.created_at);
      const updated = new Date(item.updated_at);
      dates.textContent = `पेश मिति: ${created.toLocaleDateString()} · अन्तिम अपडेट: ${updated.toLocaleDateString()}`;
      card.append(dates);
      trackResult.append(card);
      trackResult.hidden = false;
      trackStatus.dataset.state = 'success';
      trackStatus.textContent = 'अनुरोध भेटियो।';
    } catch (error) {
      console.error('Status tracking failed.', error);
      trackStatus.dataset.state = 'error';
      trackStatus.textContent = isNetworkError(error)
        ? networkErrorMessage
        : readableError(error);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  const activeSearches = new WeakMap();
  const resourceLabels = {
    news: 'समाचार',
    business: 'व्यवसाय कथा',
    directory: 'व्यवसाय डाइरेक्टरी',
    jobs: 'रोजगारी',
    marketplace: 'किनबेच',
  };

  const addText = (parent, tagName, className, text) => {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };

  const createNewsImage = (item) => {
    if (!item.image_url) return null;
    const image = document.createElement('img');
    image.className = 'news-card-image';
    image.src = item.image_url;
    image.alt = `${item.title} समाचार तस्बिर`;
    image.loading = 'lazy';
    image.decoding = 'async';
    return image;
  };

  const renderLatestNews = (items) => {
    const latestFeed = document.querySelector('.latest-news-feed');
    if (!latestFeed) return;
    const latestEmpty = latestFeed.querySelector('.latest-news-empty');
    let latestGrid = latestFeed.querySelector('.latest-news-grid');
    if (!items.length) {
      if (latestGrid) {
        latestGrid.replaceChildren();
        latestGrid.hidden = true;
      }
      if (latestEmpty) latestEmpty.hidden = false;
      return;
    }
    if (latestEmpty) latestEmpty.hidden = true;
    if (!latestGrid) {
      latestGrid = document.createElement('div');
      latestGrid.className = 'latest-news-grid';
      latestFeed.append(latestGrid);
    }
    latestGrid.hidden = false;
    latestGrid.replaceChildren();
    items.slice(0, 8).forEach((item, index) => {
      const card = document.createElement('article');
      card.className = `latest-news-card${index === 0 ? ' latest-news-card-main' : ''}`;
      const image = createNewsImage(item);
      if (image) card.append(image);
      const category = document.createElement('span');
      category.className = 'latest-news-card-category';
      category.textContent = item.category || 'समाचार';
      const title = document.createElement('h3');
      title.textContent = item.title;
      const summary = document.createElement('p');
      summary.textContent = item.description || '';
      const meta = document.createElement('div');
      meta.className = 'latest-news-card-meta';
      meta.textContent = item.published_at ? new Date(item.published_at).toLocaleDateString() : '';
      card.append(category, title, summary, meta);
      latestGrid.append(card);
    });
  };

  const renderSearchResults = (form, data, page) => {
    const type = form.dataset.searchForm;
    const output = document.querySelector(`[data-search-results="${type}"]`);
    const status = document.querySelector(`[data-search-status="${type}"]`);
    if (!output || !status) return;

    output.replaceChildren();
    const emptyState = form.closest('section')?.querySelector('.empty-state-block');
    if (emptyState) emptyState.hidden = true;

    data.items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'search-result-card';
      card.dataset.resultType = item.type;
      card.dataset.resultId = item.id;
      addText(card, 'span', 'search-result-type', resourceLabels[item.type] || item.type);
      if (item.type === 'directory' && item.profile && item.profile.premium_expires_at) {
        const badge = addText(card, 'span', 'search-result-badge is-premium', 'Premium');
        badge.title = 'Premium listing';
      }
      if (item.type === 'news') {
        const image = createNewsImage(item);
        if (image) card.prepend(image);
      }
      addText(card, 'h3', '', item.title);
      if (item.description && item.type !== 'directory') addText(card, 'p', '', item.description);
      if (item.salary_text) addText(card, 'p', 'search-result-meta', item.salary_text);
      if (item.price_negotiable) addText(card, 'p', 'search-result-meta', 'मोलमोलाइ सम्भव');
      const metadata = [item.category, item.location, item.type === 'news' ? null : item.organization]
        .filter(Boolean)
        .join(' · ');
      if (metadata) addText(card, 'p', 'search-result-meta', metadata);
      if (item.type === 'directory' && item.profile) {
        const profile = item.profile;
        if (profile.tagline) addText(card, 'p', 'directory-result-tagline', profile.tagline);
        if (profile.cover_image_url) {
          const cover = document.createElement('img');
          cover.className = 'directory-result-cover';
          cover.src = profile.cover_image_url;
          cover.alt = `${item.title} कभर फोटो`;
          cover.loading = 'lazy';
          card.prepend(cover);
        }
        const details = document.createElement('details');
        details.className = 'directory-profile-details';
        details.dataset.directoryProfile = '';
        details.addEventListener('toggle', () => {
          if (details.open && !details.dataset.viewTracked) {
            details.dataset.viewTracked = 'true';
            sendAnalyticsEvent('business_profile_view', 'business', item.id);
          }
        });
        const summary = document.createElement('summary');
        summary.textContent = 'पूरा प्रोफाइल र सोधपुछ हेर्नुहोस्';
        details.append(summary);
        const content = document.createElement('div');
        content.className = 'directory-profile-content';
        if (profile.logo_url) {
          const logo = document.createElement('img');
          logo.className = 'directory-result-logo';
          logo.src = profile.logo_url;
          logo.alt = `${item.title} लोगो`;
          logo.loading = 'lazy';
          content.append(logo);
        }
        if (item.description) addText(content, 'p', '', item.description);
        [
          ['ठेगाना', profile.physical_address],
          ['काम गर्ने समय', profile.working_hours],
          ['स्थापना वर्ष', profile.established_year],
          ['फोन', profile.phone],
          ['वैकल्पिक फोन', profile.secondary_phone],
          ['इमेल', profile.email],
        ].forEach(([label, value]) => {
          if (value) addText(content, 'p', 'search-result-meta', `${label}: ${value}`);
        });
        if (profile.highlights?.length) {
          addText(content, 'h4', '', 'मुख्य विशेषताहरू');
          const highlights = document.createElement('ul');
          profile.highlights.forEach((highlight) => addText(highlights, 'li', '', highlight));
          content.append(highlights);
        }
        if (profile.products_services?.length) {
          addText(content, 'h4', '', 'सेवा तथा उत्पादन');
          const products = document.createElement('div');
          products.className = 'directory-product-list';
          profile.products_services.forEach((product) => {
            const productCard = document.createElement('article');
            if (product.image_url) {
              const image = document.createElement('img');
              image.src = product.image_url;
              image.alt = product.name;
              image.loading = 'lazy';
              productCard.append(image);
            }
            addText(productCard, 'h5', '', product.name);
            addText(productCard, 'p', '', product.description);
            if (product.price) addText(productCard, 'p', 'search-result-meta', product.price);
            products.append(productCard);
          });
          content.append(products);
        }
        if (profile.gallery_images?.length) {
          const gallery = document.createElement('div');
          gallery.className = 'directory-gallery';
          profile.gallery_images.forEach((url, index) => {
            const image = document.createElement('img');
            image.src = url;
            image.alt = `${item.title} ग्यालरी फोटो ${index + 1}`;
            image.loading = 'lazy';
            gallery.append(image);
          });
          content.append(gallery);
        }
        const profileLinks = [
          ['वेबसाइट', profile.website],
          ['Facebook', profile.social_links?.facebook],
          ['Instagram', profile.social_links?.instagram],
          ['LinkedIn', profile.social_links?.linkedin],
          ['TikTok', profile.social_links?.tiktok],
        ];
        const links = document.createElement('div');
        links.className = 'directory-social-links';
        profileLinks.forEach(([label, url]) => {
          if (!url) return;
          const link = document.createElement('a');
          link.href = url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = label;
          links.append(link);
        });
        if (profile.social_links?.whatsapp) {
          const whatsapp = document.createElement('a');
          whatsapp.href = `https://wa.me/${profile.social_links.whatsapp.replace(/\D/gu, '')}`;
          whatsapp.target = '_blank';
          whatsapp.rel = 'noopener noreferrer';
          whatsapp.textContent = 'WhatsApp';
          links.append(whatsapp);
        }
        if (profile.promotional_video_url) {
          const video = document.createElement('a');
          video.href = profile.promotional_video_url;
          video.target = '_blank';
          video.rel = 'noopener noreferrer';
          video.textContent = 'प्रमोशनल भिडियो हेर्नुहोस्';
          links.append(video);
        }
        if (links.childElementCount) content.append(links);

        const enquiryForm = document.createElement('form');
        enquiryForm.className = 'directory-enquiry-form';
        enquiryForm.innerHTML = `
          <h4>व्यवसायलाई सोधपुछ पठाउनुहोस्</h4>
          <label>तपाईंको नाम *<input name="name" required minlength="2" maxlength="200"></label>
          <label>इमेल *<input name="email" type="email" required maxlength="254"></label>
          <label>फोन नम्बर *<input name="phone" type="tel" required minlength="7" maxlength="30"></label>
          <label class="directory-enquiry-wide">सन्देश *<textarea name="message" required minlength="5" maxlength="2000" rows="3"></textarea></label>
          <label class="directory-enquiry-consent"><input name="consent" type="checkbox" value="true" required> मेरो सम्पर्क विवरण यो व्यवसायसँग साझा गर्न सहमत छु।</label>
          <button type="submit">सोधपुछ पठाउनुहोस्</button>
          <span class="form-status" data-enquiry-status role="status" aria-live="polite"></span>`;
        enquiryForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (!enquiryForm.reportValidity()) return;
          const status = enquiryForm.querySelector('[data-enquiry-status]');
          const submit = enquiryForm.querySelector('button[type="submit"]');
          const payload = Object.fromEntries(new FormData(enquiryForm));
          status.dataset.state = 'loading';
          status.textContent = 'पठाउँदै...';
          submit.disabled = true;
          try {
            const response = await fetch(`${apiBase}/directory/${encodeURIComponent(item.id)}/enquiries`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const result = await parseJsonResponse(response);
            if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
            status.dataset.state = 'success';
            status.textContent = result.message || 'सोधपुछ पठाइयो।';
            enquiryForm.reset();
          } catch (error) {
            console.error('Business directory enquiry failed.', error);
            status.dataset.state = 'error';
            status.textContent = readableError(error);
          } finally {
            submit.disabled = false;
          }
        });
        content.append(enquiryForm);
        details.append(content);
        card.append(details);
      }
      if (item.price !== null && item.price !== undefined) {
        const formattedPrice = new Intl.NumberFormat('ne-NP', {
          style: 'currency',
          currency: 'NPR',
          maximumFractionDigits: 0,
        }).format(Number(item.price));
        addText(card, 'p', 'search-result-meta', formattedPrice);
      }
      if (item.published_at) {
        const publishedDate = new Date(item.published_at);
        if (!Number.isNaN(publishedDate.getTime())) {
          addText(card, 'p', 'search-result-meta', publishedDate.toLocaleDateString());
        }
      }
      if (item.type === 'jobs') {
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-solid search-result-action';
        apply.textContent = 'Apply Now';
        apply.dataset.applyJob = item.id;
        apply.dataset.jobContext = [item.title, item.organization].filter(Boolean).join(' · ');
        card.append(apply);
      }
      if (item.type === 'marketplace') {
        const buy = document.createElement('button');
        buy.type = 'button';
        buy.className = 'btn btn-solid search-result-action';
        buy.textContent = 'किनुको अनुरोध पठाउनुहोस्';
        buy.dataset.buyListing = item.id;
        buy.dataset.listingContext = item.title || '';
        card.append(buy);
      }
      output.append(card);
    });

    const { total, pages } = data.pagination;
    status.dataset.state = 'success';
    status.textContent = `${total.toLocaleString()} नतिजा भेटियो`;
    if (pages > 1) {
      const pagination = document.createElement('div');
      pagination.className = 'search-pagination';
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.className = 'btn btn-outline';
      previous.textContent = 'अघिल्लो';
      previous.disabled = page <= 1;
      previous.addEventListener('click', () => runSearch(form, page - 1));
      const pageLabel = document.createElement('span');
      pageLabel.textContent = `${page} / ${pages}`;
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'btn btn-outline';
      next.textContent = 'अर्को';
      next.disabled = page >= pages;
      next.addEventListener('click', () => runSearch(form, page + 1));
      pagination.append(previous, pageLabel, next);
      output.append(pagination);
    }
  };

  const runSearch = async (form, page = 1) => {
    const type = form.dataset.searchForm;
    const status = document.querySelector(`[data-search-status="${type}"]`);
    const button = form.querySelector('button[type="submit"]');
    if (!status) return;
    const previousRequest = activeSearches.get(form);
    if (previousRequest) previousRequest.abort();
    const controller = new AbortController();
    activeSearches.set(form, controller);

    const formData = new FormData(form);
    const selectedType = type === 'all' ? formData.get('type') || 'all' : type;
    const params = new URLSearchParams({ type: selectedType, page: String(page), limit: '12' });
    const query = String(formData.get('q') || '').trim();
    if (query) params.set('q', query);
    for (const name of ['category', 'location', 'employmentType', 'experience']) {
      const value = String(formData.get(name) || '').trim();
      if (value) params.set(name, value);
    }
    const salary = String(formData.get('salary') || '');
    const salaryRanges = {
      negotiable: {},
      below20000: { minSalary: '0', maxSalary: '19999' },
      between20000and40000: { minSalary: '20000', maxSalary: '40000' },
      between40000and60000: { minSalary: '40000', maxSalary: '60000' },
      above60000: { minSalary: '60000' },
    };
    if (salary && salary !== 'negotiable' && salaryRanges[salary]) {
      Object.entries(salaryRanges[salary]).forEach(([name, value]) => params.set(name, value));
    } else if (salary === 'negotiable') {
      params.set('salary', 'negotiable');
    }

    status.dataset.state = 'loading';
    status.textContent = 'खोज्दै...';
    if (button) button.disabled = true;
    try {
      let moduleUrl = null;
      if (type === 'directory') {
        const moduleParams = new URLSearchParams({
          page: String(page),
          limit: '12',
        });
        if (query) moduleParams.set('q', query);
        const categoryValue = String(formData.get('category') || '').trim();
        const provinceValue = String(formData.get('province') || '').trim();
        const locationValue = String(formData.get('location') || '').trim();
        const sortValue = String(formData.get('sort') || '').trim();
        if (categoryValue) moduleParams.set('category', categoryValue);
        if (provinceValue) moduleParams.set('province', provinceValue);
        if (locationValue) moduleParams.set('location', locationValue);
        if (sortValue) moduleParams.set('sort', sortValue);
        moduleUrl = `${apiBase}/modules/directory?${moduleParams.toString()}`;
      }
      if (type === 'jobs') {
        const moduleParams = new URLSearchParams({
          page: String(page),
          limit: '12',
        });
        if (query) moduleParams.set('q', query);
        const categoryValue = String(formData.get('category') || '').trim();
        const locationValue = String(formData.get('location') || '').trim();
        const employmentValue = String(formData.get('employmentType') || '').trim();
        const experienceValue = String(formData.get('experience') || '').trim();
        if (categoryValue) moduleParams.set('category', categoryValue);
        if (locationValue) moduleParams.set('location', locationValue);
        if (employmentValue) moduleParams.set('employmentType', employmentValue);
        if (experienceValue) moduleParams.set('experience', experienceValue);
        moduleUrl = `${apiBase}/modules/jobs?${moduleParams.toString()}`;
      }
      if (type === 'marketplace') {
        const moduleParams = new URLSearchParams({
          page: String(page),
          limit: '12',
        });
        if (query) moduleParams.set('q', query);
        const categoryValue = String(formData.get('category') || '').trim();
        const locationValue = String(formData.get('location') || '').trim();
        if (categoryValue) moduleParams.set('category', categoryValue);
        if (locationValue) moduleParams.set('location', locationValue);
        moduleUrl = `${apiBase}/modules/marketplace?${moduleParams.toString()}`;
      }
      const response = await fetch(moduleUrl || `${apiBase}/search?${params.toString()}`, {
        signal: controller.signal,
      });
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || `Search failed (${response.status})`);
      if (type === 'directory') {
        result.items = result.items.map((item) => ({
          ...item,
          type: 'directory',
          location: [item.city, item.province].filter(Boolean).join(', '),
          organization: item.title,
          profile: {
            tagline: item.tagline,
            established_year: item.established_year,
            phone: item.phone,
            secondary_phone: item.secondary_phone,
            email: item.email,
            website: item.website,
            physical_address: item.physical_address,
            working_hours: item.working_hours,
            highlights: item.highlights || [],
            logo_url: item.logo_url,
            cover_image_url: item.cover_image_url,
            gallery_images: item.gallery_images || [],
            promotional_video_url: item.promotional_video_url,
            products_services: item.products_services || [],
            social_links: item.social_links || {},
          },
        }));
      }
      if (type === 'jobs') {
        result.items = result.items.map((item) => ({
          ...item,
          type: 'jobs',
          organization: item.company_name,
          published_at: item.published_at,
        }));
      }
      if (type === 'marketplace') {
        result.items = result.items.map((item) => ({
          ...item,
          type: 'marketplace',
          organization: item.seller_name,
        }));
      }
      renderSearchResults(form, result, page);
      if (type === 'news') renderLatestNews(result.items);
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error(`Search request failed for ${type}.`, error);
      status.dataset.state = 'error';
      status.textContent = 'खोजी गर्न सकिएन। ब्याकइन्ड चलिरहेको छ कि छैन जाँचेर पुनः प्रयास गर्नुहोस्।';
    } finally {
      if (activeSearches.get(form) === controller) {
        activeSearches.delete(form);
        if (button) button.disabled = false;
      }
    }
  };

  const siteSearchForm = document.querySelector('[data-search-form="all"]');
  const siteSearchInput = siteSearchForm?.querySelector('[name="q"]');
  const siteSearchType = siteSearchForm?.querySelector('[name="type"]');
  let siteSearchTimer;
  const clearSiteSearchResults = () => {
    if (!siteSearchForm) return;
    activeSearches.get(siteSearchForm)?.abort();
    activeSearches.delete(siteSearchForm);
    const status = document.querySelector('[data-search-status="all"]');
    const output = document.querySelector('[data-search-results="all"]');
    if (status) {
      clearTimeout(statusTimers.get(status));
      status.textContent = '';
      delete status.dataset.state;
      delete status.dataset.feedbackFor;
      status.classList.remove('is-dismissing');
    }
    output?.replaceChildren();
    const button = siteSearchForm.querySelector('button[type="submit"]');
    if (button) button.disabled = false;
  };
  siteSearchInput?.addEventListener('input', () => {
    clearTimeout(siteSearchTimer);
    siteSearchTimer = setTimeout(() => {
      if (!siteSearchInput.value.trim()) {
        clearSiteSearchResults();
        return;
      }
      runSearch(siteSearchForm, 1);
    }, 300);
  });
  siteSearchType?.addEventListener('change', () => {
    clearTimeout(siteSearchTimer);
    runSearch(siteSearchForm, 1);
  });

  document.querySelectorAll('[data-search-form]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (form === siteSearchForm) clearTimeout(siteSearchTimer);
      runSearch(form, 1);
    });
  });

  const loadPublishedNews = () => {
    const newsForm = document.querySelector('[data-search-form="news"]');
    if (newsForm) runSearch(newsForm, 1);
  };

  if (document.readyState === 'complete') loadPublishedNews();
  else window.addEventListener('load', loadPublishedNews, { once: true });

  document.querySelectorAll('[data-search-filter]').forEach((filter) => {
    filter.setAttribute('aria-pressed', 'false');
    filter.addEventListener('click', () => {
      const type = filter.dataset.searchFilter;
      const form = document.querySelector(`[data-search-form="${type}"]`);
      if (!form) return;
      const categoryInput = form.querySelector('[data-search-category-input]');
      const isActive = filter.getAttribute('aria-pressed') === 'true';
      document.querySelectorAll(`[data-search-filter="${type}"]`).forEach((item) => {
        item.setAttribute('aria-pressed', 'false');
      });
      if (categoryInput) categoryInput.value = isActive ? '' : filter.dataset.category;
      if (!categoryInput) {
        const categorySelect = form.elements.namedItem('category');
        if (categorySelect instanceof HTMLSelectElement) {
          categorySelect.value = isActive ? '' : filter.dataset.category;
        }
      }
      filter.setAttribute('aria-pressed', String(!isActive));
      runSearch(form, 1);
    });
  });

  const featuredDirectory = document.querySelector('[data-featured-directory]');
  const featuredClear = document.querySelector('[data-directory-clear]');
  const loadFeaturedDirectory = async () => {
    if (!featuredDirectory) return;
    featuredDirectory.innerHTML = '<div class="search-status" data-state="loading">Featured व्यवसाय लोड हुँदैछ…</div>';
    try {
      const response = await fetch(`${apiBase}/modules/directory?featured=true&limit=6&page=1`);
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || 'Featured listings could not be loaded');
      if (!result.items?.length) {
        featuredDirectory.innerHTML = `
          <div class="empty-state-block">
            <span class="es-icon">🗂️</span>
            <p>अहिलेसम्म कुनै व्यवसाय सूचीकृत गरिएको छैन। यो तपाईंको व्यवसाय हो? पहिलो दर्ता गर्नुहोस्।</p>
            <button type="button" class="btn btn-outline" data-listing-plan="free">पहिलो व्यवसाय दर्ता गर्नुहोस् →</button>
          </div>`;
        return;
      }
      featuredDirectory.className = 'featured-directory-results search-results';
      featuredDirectory.replaceChildren();
      result.items.forEach((item) => {
        const card = document.createElement('article');
        card.className = 'search-result-card directory-featured-card';
        if (item.cover_image_url) {
          const cover = document.createElement('img');
          cover.className = 'directory-result-cover';
          cover.src = item.cover_image_url;
          cover.alt = `${item.title} कभर फोटो`;
          cover.loading = 'lazy';
          card.append(cover);
        }
        addText(card, 'span', 'search-result-type', item.is_featured ? 'प्रायोजित / Featured' : 'Featured');
        addText(card, 'h3', '', item.title);
        if (item.tagline) addText(card, 'p', 'directory-result-tagline', item.tagline);
        if (item.description) addText(card, 'p', '', item.description.slice(0, 180));
        addText(card, 'p', 'search-result-meta', [item.category, item.city, item.province].filter(Boolean).join(' · '));
        const view = document.createElement('button');
        view.type = 'button';
        view.className = 'btn btn-outline search-result-action';
        view.textContent = 'प्रोफाइल हेर्नुहोस्';
        view.addEventListener('click', () => {
          const form = document.querySelector('[data-search-form="directory"]');
          const input = form?.querySelector('[name="q"]');
          if (input) input.value = item.title;
          runSearch(form, 1);
          document.getElementById('directory')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        card.append(view);
        featuredDirectory.append(card);
      });
      if (featuredClear) featuredClear.hidden = false;
    } catch (error) {
      console.error('Featured directory listings could not be loaded.', error);
      featuredDirectory.innerHTML = '<div class="search-status" data-state="error">Featured व्यवसाय लोड हुन सकेन।</div>';
    }
  };
  loadFeaturedDirectory();

  featuredClear?.addEventListener('click', () => {
    const form = document.querySelector('[data-search-form="directory"]');
    if (!form) return;
    form.reset();
    runSearch(form, 1);
  });

  const searchDirectoryForm = document.querySelector('[data-search-form="directory"]');
  searchDirectoryForm?.querySelectorAll('select[name="province"], select[name="sort"]').forEach((select) => {
    select.addEventListener('change', () => runSearch(searchDirectoryForm, 1));
  });

  const submissionMessages = {
    jobs: 'Vacancy समीक्षा र स्वीकृतिका लागि पठाइयो।',
    marketplace: 'लिस्टिङ समीक्षा र स्वीकृतिका लागि पठाइयो।',
    research: 'Research अनुरोध सुरक्षित गरियो।',
    contact: 'तपाईंको सन्देश सुरक्षित गरियो।',
    newsletter: 'Newsletter सदस्यता सुरक्षित गरियो।',
    'visitor-profile': 'तपाईंको विवरण सुरक्षित गरियो।',
    directory: 'व्यवसाय लिस्टिङ समीक्षा र स्वीकृतिका लागि पठाइयो।',
  };
  document.querySelectorAll('[data-api-submit]').forEach((form) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const type = form.dataset.apiSubmit;
      const button = form.querySelector('button[type="submit"]');
      let status = document.querySelector(`[data-submit-status="${type}"]`);
      if (!status) {
        status = document.createElement('div');
        status.className = 'form-status';
        status.dataset.submitStatus = type;
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        form.after(status);
      }

      const fileInputs = [...form.querySelectorAll('input[type="file"]')];
      if (fileInputs.some((input) => [...input.files].length > 0)) {
        status.dataset.state = 'error';
        status.textContent = 'File upload अहिले उपलब्ध छैन। कृपया फाइल हटाएर फारम पुनः पठाउनुहोस्।';
        return;
      }

      const payload = {};
      for (const [key, value] of new FormData(form)) {
        if (typeof value !== 'string' || value.trim() === '') continue;
        payload[key] = value.trim();
      }
      const endpoint = type === 'visitor-profile' ? '/analytics/profiles' : `/submissions/${encodeURIComponent(type)}`;
      if (type === 'visitor-profile' && payload.behavior_tracking_consent === 'true') {
        payload.visitor_id = analyticsVisitorId;
      }
      status.dataset.state = 'loading';
      status.textContent = 'पठाउँदै...';
      if (button) button.disabled = true;
      try {
        const response = await fetch(`${apiBase}${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const result = await parseJsonResponse(response);
        if (!response.ok) {
          throw new Error(submissionError(result, response.status));
        }
        status.dataset.state = 'success';
        status.textContent = result.message || submissionMessages[type] || 'सबमिशन सुरक्षित गरियो।';
        if (type !== 'newsletter') form.reset();
      } catch (error) {
        console.error(`Submission failed for ${type}.`, error);
        status.dataset.state = 'error';
        status.textContent = isNetworkError(error)
          ? networkErrorMessage
          : readableError(error);
      } finally {
        if (button) button.disabled = false;
      }
    });
  });

  const dateElement = document.getElementById('date-display');
  const today = new Date();
  const englishDate = today.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  let nepaliDate = '';
  try {
    if (typeof NepaliDate !== 'undefined') {
      const NepaliDateConstructor = typeof NepaliDate === 'function' ? NepaliDate : NepaliDate.default;
      if (typeof NepaliDateConstructor === 'function') {
        nepaliDate = new NepaliDateConstructor(today).format('ddd, DD MMMM YYYY', 'np');
      }
    }
  } catch (error) {
    console.warn('Nepali calendar conversion failed; using the localized Gregorian date.', error);
  }
  if (!nepaliDate) {
    const days = ['आइतबार', 'सोमबार', 'मङ्गलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार'];
    const months = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'];
    const digits = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
    const toNepaliNumber = (number) => String(number).replace(/[0-9]/g, (digit) => digits[Number(digit)]);
    nepaliDate = `${days[today.getDay()]}, ${toNepaliNumber(today.getDate())} ${months[today.getMonth()]} ${toNepaliNumber(today.getFullYear())}`;
  }
  const showDateLanguage = (language) => {
    if (dateElement) dateElement.textContent = language === 'en' ? englishDate : nepaliDate;
    document.querySelectorAll('.lang-opt').forEach((option) => {
      const active = option.dataset.lang === language;
      option.classList.toggle('active', active);
      option.setAttribute('aria-pressed', String(active));
    });
  };

  const setLanguage = (language) => {
    const nextLang = language === 'en' ? 'en' : 'np';
    try {
      sessionStorage.setItem('4p-language', nextLang);
    } catch (error) {
      console.warn('Language preference could not be saved for this browser session.', error);
    }
    showDateLanguage(nextLang);
    applyLanguage(nextLang);
    document.querySelectorAll('.lang-opt').forEach((option) => {
      const active = option.dataset.lang === nextLang;
      option.classList.toggle('active', active);
      option.setAttribute('aria-pressed', String(active));
    });
  };

  document.querySelectorAll('.lang-opt').forEach((option) => {
    option.setAttribute('role', 'button');
    option.setAttribute('tabindex', '0');
    option.addEventListener('click', () => setLanguage(option.dataset.lang));
    option.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setLanguage(option.dataset.lang);
      }
    });
  });
  let savedLanguage = 'np';
  try {
    savedLanguage = sessionStorage.getItem('4p-language') === 'en' ? 'en' : 'np';
  } catch (error) {
    console.warn('Language preference could not be read for this browser session.', error);
  }
  setLanguage(savedLanguage);

  const advertisingApi = apiBase;
  const campaignForm = document.getElementById('advertiser-campaign-form');
  const advertiserTokenKey = '4p-advertiser-access-token';
  const placementCatalog = new Map();
  const campaignStatus = document.getElementById('advertiser-status');
  const campaignList = document.getElementById('advertiser-campaigns');
  let previewObjectUrl = null;
  let popupCreative = null;
  let interstitialCreative = null;

  const setAdvertiserMessage = (message, state = '') => {
    if (!campaignStatus) return;
    campaignStatus.textContent = message;
    campaignStatus.dataset.state = state;
  };
  const localIsoDate = (date) => {
    const adjusted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return adjusted.toISOString().slice(0, 10);
  };
  const getDevice = () => window.matchMedia('(max-width: 760px)').matches ? 'mobile' : 'desktop';
  const getVisitorToken = () => {
    try {
      return sessionStorage.getItem(advertiserTokenKey) || '';
    } catch (error) {
      console.warn('Advertiser session could not be read.', error);
      return '';
    }
  };
  let advertiserRefreshPromise = null;
  const refreshAdvertiserToken = () => {
    if (advertiserRefreshPromise) return advertiserRefreshPromise;
    advertiserRefreshPromise = (async () => {
      try {
        const response = await fetch(`${advertisingApi}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        const result = await parseJsonResponse(response).catch(() => ({}));
        if (!response.ok || !result.accessToken) {
          sessionStorage.removeItem(advertiserTokenKey);
          return '';
        }
        sessionStorage.setItem(advertiserTokenKey, result.accessToken);
        return result.accessToken;
      } catch {
        return '';
      } finally {
        advertiserRefreshPromise = null;
      }
    })();
    return advertiserRefreshPromise;
  };
  const advertiserRequest = async (path, options = {}) => {
    const headers = new Headers(options.headers || {});
    const token = getVisitorToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const send = () => fetch(`${advertisingApi}${path}`, { ...options, headers, credentials: 'include' });
    let response = await send();
    const isCredentialEndpoint = /\/auth\/(login|register|refresh)$/.test(path);
    if (response.status === 401 && !isCredentialEndpoint) {
      const refreshedToken = await refreshAdvertiserToken();
      if (refreshedToken) {
        headers.set('Authorization', `Bearer ${refreshedToken}`);
        response = await send();
      }
    }
    const result = await parseJsonResponse(response).catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
    return result;
  };

  const placementControl = document.getElementById('ad-placement');
  const quoteElement = document.getElementById('ad-quote');
  const formatDimensions = (space) => space.responsive ? 'Responsive' : `${space.width_px} × ${space.height_px} px`;
  const loadPlacementCatalog = async () => {
    if (placementCatalog.size) return [...placementCatalog.values()];
    const response = await fetch(`${advertisingApi}/ads/spaces`, { cache: 'no-store' });
    const body = await parseJsonResponse(response);
    if (!response.ok) throw new Error(body.error || 'Placements could not be loaded');
    body.items.forEach((space) => placementCatalog.set(space.placement_key, space));
    return body.items;
  };
  const loadAdvertisingOptions = async (silent = false) => {
    if (!campaignForm) return;
    try {
      const [placements, gateways] = await Promise.all([
        loadPlacementCatalog(),
        fetch(`${advertisingApi}/ads/payment-options`, { cache: 'no-store' }).then(async (response) => {
          const body = await parseJsonResponse(response);
          if (!response.ok) throw new Error(body.error || 'Payment options could not be loaded');
          return body.items;
        }),
      ]);
      placementControl.replaceChildren(new Option('Placement छान्नुहोस्', ''));
      placements.forEach((space) => {
        placementCatalog.set(space.placement_key, space);
        const rate = Number(space.daily_price);
        const suffix = rate > 0 ? ` · NPR ${rate.toLocaleString('en-IN')}/दिन` : ' · शुल्क पुष्टि गर्न सम्पर्क गर्नुहोस्';
        placementControl.add(new Option(`${space.label} (${formatDimensions(space)})${suffix}`, space.placement_key));
      });
      const gatewayControl = campaignForm.elements.namedItem('gateway');
      gatewayControl.replaceChildren(new Option(gateways.length ? 'Payment method छान्नुहोस्' : 'Online payment उपलब्ध छैन', ''));
      gateways.forEach(({ provider }) => gatewayControl.add(new Option(provider === 'esewa' ? 'eSewa' : 'Khalti', provider)));
      if (!gateways.length && !silent) {
        setAdvertiserMessage('Online payment हाल उपलब्ध छैन। 4P कार्यालयमा सम्पर्क गर्नुहोस्।', 'error');
      }
      updateCampaignQuote();
    } catch (error) {
      console.warn('Advertising options could not be loaded.', error);
      if (!silent) setAdvertiserMessage(`विज्ञापन विकल्प लोड भएन: ${readableError(error)}`, 'error');
    }
  };

  const updateCampaignQuote = () => {
    if (!campaignForm || !quoteElement) return;
    const space = placementCatalog.get(campaignForm.elements.namedItem('ad_space').value);
    const start = campaignForm.elements.namedItem('start_date').value;
    const end = campaignForm.elements.namedItem('end_date').value;
    if (!space || !start || !end || end < start) {
      quoteElement.textContent = 'Placement र मान्य मिति छानेपछि शुल्क देखिन्छ।';
      return;
    }
    const days = Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    const total = Number(space.daily_price) * days;
    quoteElement.textContent = total > 0
      ? `Estimated price: NPR ${total.toLocaleString('en-IN')} (${days} दिन × NPR ${Number(space.daily_price).toLocaleString('en-IN')} / दिन)। 4P approval पछि मात्र अभियान सक्रिय हुन्छ।`
      : 'यस placement को online दर configure भएको छैन। Booking अघि 4P सँग शुल्क पुष्टि गर्नुहोस्।';
  };

  if (campaignForm) {
    const today = localIsoDate(new Date());
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    campaignForm.elements.namedItem('start_date').min = today;
    campaignForm.elements.namedItem('start_date').value = today;
    campaignForm.elements.namedItem('end_date').min = today;
    campaignForm.elements.namedItem('end_date').value = localIsoDate(nextWeek);
    campaignForm.querySelectorAll('[name="account_mode"]').forEach((input) => input.addEventListener('change', () => {
      const registering = campaignForm.elements.namedItem('account_mode').value === 'register';
      campaignForm.querySelectorAll('.advertiser-register-field').forEach((field) => { field.hidden = !registering; });
      campaignForm.elements.namedItem('advertiser_phone').required = registering;
      campaignForm.elements.namedItem('password').autocomplete = registering ? 'new-password' : 'current-password';
    }));
    const updateCreativeFields = () => {
      const html5 = campaignForm.elements.namedItem('creative_type').value === 'html5';
      campaignForm.querySelectorAll('.advertiser-html-field').forEach((field) => { field.hidden = !html5; });
      campaignForm.querySelectorAll('.advertiser-image-field').forEach((field) => { field.hidden = html5; });
      campaignForm.elements.namedItem('creative_url').required = html5;
      campaignForm.elements.namedItem('file').required = false;
      campaignForm.elements.namedItem('banner_url').required = false;
    };
    campaignForm.elements.namedItem('creative_type').addEventListener('change', updateCreativeFields);
    campaignForm.addEventListener('input', updateCampaignQuote);
    campaignForm.addEventListener('change', updateCampaignQuote);
    campaignForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const gatewayControl = campaignForm.elements.namedItem('gateway');
      if (![...gatewayControl.options].some((option) => option.value)) {
        setAdvertiserMessage('Online payment हाल उपलब्ध छैन। 4P कार्यालयमा सम्पर्क गर्नुहोस्।', 'error');
        return;
      }
      if (!campaignForm.reportValidity()) return;
      const submitButton = document.getElementById('submit-advertisement');
      submitButton.disabled = true;
      setAdvertiserMessage('तपाईंको campaign सुरक्षित गरिँदैछ…', 'loading');
      try {
        const mode = campaignForm.elements.namedItem('account_mode').value;
        const email = campaignForm.elements.namedItem('advertiser_email').value.trim();
        const password = campaignForm.elements.namedItem('password').value;
        if (mode === 'register') {
          const session = await advertiserRequest('/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              accountType: 'business',
              fullName: campaignForm.elements.namedItem('advertiser_name').value.trim(),
              email,
              phone: campaignForm.elements.namedItem('advertiser_phone').value.trim(),
              password,
            }),
          });
          sessionStorage.setItem(advertiserTokenKey, session.accessToken);
          const loginOption = campaignForm.querySelector('[name="account_mode"][value="login"]');
          loginOption.checked = true;
          loginOption.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          const session = await advertiserRequest('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          });
          if (session.user.accountType !== 'business') throw new Error('विज्ञापन campaign का लागि Business खाता आवश्यक छ।');
          sessionStorage.setItem(advertiserTokenKey, session.accessToken);
        }
        const formData = new FormData();
        ['title', 'advertiser_name', 'advertiser_email', 'advertiser_phone', 'ad_space', 'creative_type',
          'creative_url', 'banner_url', 'sponsored_content', 'sponsored_url', 'cta_label', 'category',
          'start_date', 'end_date', 'target_device', 'gateway'].forEach((name) => {
          const control = campaignForm.elements.namedItem(name);
          if (control && control.value) formData.append(name, control.value.trim());
        });
        const creativeFile = campaignForm.elements.namedItem('file').files[0];
        if (creativeFile) formData.append('file', creativeFile);
        const created = await advertiserRequest('/ads/campaigns', { method: 'POST', body: formData });
        await startAdvertiserCheckout(created.item.id);
      } catch (error) {
        setAdvertiserMessage(`Campaign पेश भएन: ${readableError(error)}`, 'error');
        submitButton.disabled = false;
      }
    });
    document.getElementById('preview-advertisement').addEventListener('click', () => {
      const preview = document.getElementById('ad-preview');
      const file = campaignForm.elements.namedItem('file').files[0];
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = file ? URL.createObjectURL(file) : campaignForm.elements.namedItem('banner_url').value.trim();
      preview.replaceChildren();
      const title = document.createElement('strong');
      title.textContent = campaignForm.elements.namedItem('title').value.trim() || 'Advertisement preview';
      preview.append(title);
      const creativeType = campaignForm.elements.namedItem('creative_type').value;
      if (creativeType === 'html5') {
        const frame = document.createElement('iframe');
        frame.src = campaignForm.elements.namedItem('creative_url').value;
        frame.title = 'Advertisement preview';
        frame.setAttribute('sandbox', 'allow-scripts');
        preview.append(frame);
      } else if (previewObjectUrl) {
        const image = document.createElement('img');
        image.src = previewObjectUrl;
        image.alt = 'Advertisement creative preview';
        preview.append(image);
      }
      const destination = document.createElement('span');
      destination.textContent = campaignForm.elements.namedItem('sponsored_url').value.trim();
      preview.append(destination);
      preview.hidden = false;
    });
    loadAdvertisingOptions(true);
  }

  // Popup / interstitial cooldowns are read from the placement catalogue, so
  // load it on every page — not only where the booking form is rendered.
  loadPlacementCatalog().catch((error) => {
    console.warn('Ad placements could not be loaded.', error);
  });

  const statusLabel = (status) => ({
    pending: 'Review / payment pending',
    active: 'Active',
    inactive: 'Paused',
    rejected: 'Rejected',
    expired: 'Expired',
  }[status] || status);
  const promptCreativeReplacement = (campaignId, button) => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/jpeg,image/png,image/webp,image/gif';
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        setAdvertiserMessage('Creative image must not exceed 5MB', 'error');
        return;
      }
      button.disabled = true;
      setAdvertiserMessage('Creative अपलोड हुँदैछ…', 'loading');
      try {
        const data = new FormData();
        data.append('file', file);
        await advertiserRequest(`/ads/campaigns/${campaignId}/banner`, { method: 'POST', body: data });
        setAdvertiserMessage('Creative अपलोड भयो। 4P समीक्षा पछि नयाँ creative प्रकाशित हुन्छ।', 'success');
        await renderAdvertiserCampaigns();
      } catch (error) {
        setAdvertiserMessage(`Creative बदलिएन: ${readableError(error)}`, 'error');
        button.disabled = false;
      }
    });
    picker.click();
  };
  const renderAdvertiserCampaigns = async () => {
    if (!campaignList || !getVisitorToken()) return;
    document.getElementById('advertiser-report-download').hidden = false;
    campaignList.replaceChildren();
    try {
      const result = await advertiserRequest('/ads/campaigns');
      if (!result.items.length) {
        campaignList.textContent = 'अहिलेसम्म campaign छैन।';
        return;
      }
      result.items.forEach((campaign) => {
        const card = document.createElement('article');
        card.className = 'advertiser-campaign-card';
        const heading = document.createElement('h4');
        heading.textContent = campaign.title;
        const placement = document.createElement('p');
        placement.textContent = `${campaign.placement_label} · ${formatDimensions(placementCatalog.get(campaign.ad_space) || { responsive: true })}`;
        const review = document.createElement('p');
        review.textContent = `स्थिति: ${statusLabel(campaign.status)} · Review: ${campaign.approval_status} · Payment: ${campaign.payment_status || 'अभिलेख छैन'}`;
        const metrics = document.createElement('p');
        const impressions = Number(campaign.impressions || 0);
        const clicks = Number(campaign.clicks || 0);
        metrics.textContent = `Impressions ${impressions.toLocaleString()} · Clicks ${clicks.toLocaleString()} · CTR ${impressions ? (100 * clicks / impressions).toFixed(2) : '0.00'}%`;
        card.append(heading, placement, review, metrics);
        if (['pending', 'failed'].includes(campaign.payment_status) && campaign.status !== 'rejected') {
          const pay = document.createElement('button');
          pay.type = 'button';
          pay.className = 'btn btn-solid';
          pay.textContent = campaign.payment_status === 'failed' ? 'Payment पुनः प्रयास गर्नुहोस्' : 'Payment जारी राख्नुहोस्';
          pay.addEventListener('click', () => startAdvertiserCheckout(campaign.id));
          card.append(pay);
        }
        if (campaign.status === 'active' || campaign.status === 'inactive') {
          const pause = document.createElement('button');
          pause.type = 'button';
          pause.className = 'btn btn-outline';
          pause.textContent = campaign.status === 'active' ? 'Pause' : 'Resume';
          pause.addEventListener('click', async () => {
            try {
              await advertiserRequest(`/ads/campaigns/${campaign.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: campaign.status === 'active' ? 'inactive' : 'active' }),
              });
              await renderAdvertiserCampaigns();
            } catch (error) {
              setAdvertiserMessage(`Campaign स्थिति बदल्न सकिएन: ${readableError(error)}`, 'error');
            }
          });
          card.append(pause);
        }
        if (campaign.creative_type !== 'html5' && !['rejected', 'expired'].includes(campaign.status)) {
          const replace = document.createElement('button');
          replace.type = 'button';
          replace.className = 'btn btn-outline';
          replace.textContent = 'Creative बदल्नुहोस्';
          replace.addEventListener('click', () => promptCreativeReplacement(campaign.id, replace));
          card.append(replace);
        }
        campaignList.append(card);
      });
    } catch (error) {
      campaignList.textContent = `Campaign लोड भएन: ${readableError(error)}`;
    }
  };
  document.getElementById('advertiser-report-download')?.addEventListener('click', async () => {
    try {
      const response = await fetch(`${advertisingApi}/ads/campaigns/report.csv`, {
        headers: { Authorization: `Bearer ${getVisitorToken()}` },
        credentials: 'include',
      });
      if (!response.ok) {
        const result = await parseJsonResponse(response).catch(() => ({}));
        throw new Error(result.error || `Request failed (${response.status})`);
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = '4p-my-ad-campaigns.csv';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setAdvertiserMessage(`Campaign report डाउनलोड भएन: ${readableError(error)}`, 'error');
    }
  });
  async function startAdvertiserCheckout(campaignId) {
    try {
      const checkout = await advertiserRequest(`/ads/campaigns/${campaignId}/checkout`, { method: 'POST' });
      if (checkout.provider === 'khalti') {
        window.location.assign(checkout.payment_url);
        return;
      }
      const form = document.createElement('form');
      form.method = checkout.method;
      form.action = checkout.action;
      form.hidden = true;
      Object.entries(checkout.fields).forEach(([name, value]) => {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = value;
        form.append(input);
      });
      document.body.append(form);
      form.submit();
    } catch (error) {
      setAdvertiserMessage(`Payment सुरु भएन: ${readableError(error)}`, 'error');
      const button = document.getElementById('submit-advertisement');
      if (button) button.disabled = false;
      await renderAdvertiserCampaigns();
    }
  }
  renderAdvertiserCampaigns();

  const adAnchors = [
    ['top_header_banner', document.querySelector('.masthead'), 'afterend'],
    ['homepage_main_banner', document.querySelector('.ticker-bar'), 'afterend'],
    ['homepage_standard_banner', document.getElementById('news'), 'afterend'],
    ['news_article_banner', document.querySelector('#news .section-head'), 'afterend'],
    ['category_sponsorship', document.querySelector('#news .chip-row'), 'afterend', 'समाचार'],
    ['category_sponsorship', document.querySelector('#business .section-head'), 'afterend', 'व्यवसाय'],
    ['in_content_ad', document.getElementById('business'), 'afterend'],
    ['native_in_feed', document.querySelector('#latest-news .latest-news-feed'), 'beforeend'],
    ['sponsored_business_article', document.querySelector('#business [data-search-results="business"]'), 'afterend'],
    ['category_sponsorship', document.getElementById('jobs'), 'afterend', 'रोजगारी'],
    ['featured_business_ad', document.querySelector('#directory .section-head'), 'afterend'],
  ];
  adAnchors.forEach(([placement, anchor, position, category]) => {
    if (!anchor) return;
    const slot = document.createElement('div');
    slot.dataset.adSlot = placement;
    anchor.insertAdjacentElement(position, slot);
    loadPublicAd(placement, slot, category);
  });
  const sidebarRail = document.querySelector('#latest-news .ad-sidebar-rail');
  if (sidebarRail) {
    Promise.all([...sidebarRail.querySelectorAll('[data-ad-slot]')].map((slot) => loadPublicAd(slot.dataset.adSlot, slot)))
      .then(() => {
        sidebarRail.hidden = !sidebarRail.querySelector('.ad-slot-visible');
      });
  }
  const searchResults = document.querySelector('[data-search-results="news"]');
  if (searchResults) {
    const insertNativeFeedAd = () => {
      const cards = [...searchResults.querySelectorAll('.search-result-card')];
      if (cards.length >= 3 && !searchResults.querySelector('[data-ad-slot="native_in_feed"]')) {
        const nativeSlot = document.createElement('div');
        nativeSlot.dataset.adSlot = 'native_in_feed';
        cards[2].insertAdjacentElement('afterend', nativeSlot);
        loadPublicAd('native_in_feed', nativeSlot);
      }
      if (cards.length >= 5 && !searchResults.querySelector('[data-ad-slot="in_content_ad"]')) {
        const contentSlot = document.createElement('div');
        contentSlot.dataset.adSlot = 'in_content_ad';
        cards[4].insertAdjacentElement('afterend', contentSlot);
        loadPublicAd('in_content_ad', contentSlot);
      }
    };
    new MutationObserver(insertNativeFeedAd).observe(searchResults, { childList: true });
  }
  const stickySlot = document.createElement('div');
  stickySlot.dataset.adSlot = 'sticky_floating_ad';
  stickySlot.className = 'ad-sticky-anchor';
  document.body.append(stickySlot);
  try {
    if (sessionStorage.getItem('4p-sticky-ad-dismissed') !== '1') loadPublicAd('sticky_floating_ad', stickySlot);
    else stickySlot.remove();
  } catch (error) {
    console.warn('Sticky ad preference could not be read.', error);
    loadPublicAd('sticky_floating_ad', stickySlot);
  }

  const makeAdCreative = (ad, placement) => {
    const card = document.createElement('div');
    card.className = `ad-unit ad-unit-${placement}`;
    const label = document.createElement('span');
    label.className = 'ad-label';
    label.textContent = placement === 'sponsored_business_article' ? 'Sponsored Content'
      : ['native_in_feed', 'featured_business_ad', 'category_sponsorship'].includes(placement) ? 'Sponsored' : 'Advertisement';
    card.append(label);
    if (ad.banner_url) {
      const image = document.createElement('img');
      image.src = ad.banner_url;
      image.alt = ad.title;
      image.loading = 'lazy';
      image.decoding = 'async';
      card.append(image);
    } else if (ad.creative_type === 'html5' && ad.creative_url) {
      const frame = document.createElement('iframe');
      frame.src = ad.creative_url;
      frame.title = `${ad.title} advertisement`;
      frame.loading = 'lazy';
      frame.referrerPolicy = 'no-referrer';
      frame.setAttribute('sandbox', 'allow-scripts');
      card.append(frame);
    }
    if (ad.sponsored_content) {
      const content = document.createElement('p');
      content.className = 'ad-sponsored-copy';
      content.textContent = ad.sponsored_content;
      card.append(content);
    }
    if (ad.sponsored_url) {
      const link = document.createElement('a');
      const clickUrl = new URL(`${advertisingApi}/ads/click/${ad.id}`, window.location.href);
      clickUrl.searchParams.set('path', window.location.pathname);
      link.href = clickUrl.toString();
      link.target = '_blank';
      link.rel = 'sponsored nofollow noopener';
      link.textContent = ad.cta_label || 'थप जान्नुहोस् →';
      card.append(link);
    }
    const title = document.createElement('span');
    title.className = 'ad-title';
    title.textContent = ad.title;
    card.prepend(title);
    return card;
  };

  async function loadPublicAd(placement, slot, category) {
    if (!slot) return null;
    const params = new URLSearchParams({
      placement,
      path: window.location.pathname,
      device: getDevice(),
    });
    if (category) params.set('category', category);
    try {
      const response = await fetch(`${advertisingApi}/ads/serve?${params}`, { cache: 'no-store' });
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || `Advertisement request failed (${response.status})`);
      if (!result.item) {
        if (slot.classList.contains('ad-sticky-anchor')) slot.remove();
        else slot.remove();
        return null;
      }
      const ad = result.item;
      slot.replaceChildren(makeAdCreative(ad, placement));
      slot.classList.add('ad-slot-visible');
      if (slot.classList.contains('ad-sticky-anchor')) {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'ad-sticky-close';
        close.setAttribute('aria-label', 'Close advertisement');
        close.textContent = '×';
        close.addEventListener('click', () => {
          try {
            sessionStorage.setItem('4p-sticky-ad-dismissed', '1');
          } catch (error) {
            console.warn('Sticky ad dismissal could not be saved.', error);
          }
          slot.remove();
        });
        slot.append(close);
      }
      return ad;
    } catch (error) {
      console.error('Advertisement could not be loaded.', { placement, error });
      slot.remove();
      return null;
    }
  }

  const createAdDialog = (className, label) => {
    const dialog = document.createElement('dialog');
    dialog.className = `ad-overlay ${className}`;
    dialog.setAttribute('aria-label', label);
    const body = document.createElement('div');
    body.className = 'ad-overlay-content';
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'ad-overlay-close';
    skip.textContent = 'बन्द गर्नुहोस् ×';
    skip.addEventListener('click', () => dialog.close());
    dialog.append(body, skip);
    document.body.append(dialog);
    return { dialog, body };
  };
  const popupDialog = createAdDialog('ad-popup-dialog', 'Sponsored message');
  const interstitialDialog = createAdDialog('ad-interstitial-dialog', 'Sponsored advertisement');
  const showPopup = async () => {
    try {
      const until = Number(localStorage.getItem('4p-popup-ad-next') || 0);
      if (Date.now() < until || popupDialog.dialog.open) return;
      if (!popupCreative) popupCreative = await loadAdForOverlay('popup_ad');
      if (!popupCreative) return;
      popupDialog.body.replaceChildren(makeAdCreative(popupCreative, 'popup_ad'));
      popupDialog.dialog.showModal();
      const cooldownHours = Number(placementCatalog.get('popup_ad')?.cooldown_hours) || 168;
      localStorage.setItem('4p-popup-ad-next', String(Date.now() + cooldownHours * 3600000));
    } catch (error) {
      console.warn('Popup ad preference could not be read or saved.', error);
    }
  };
  const loadAdForOverlay = async (placement) => {
    const params = new URLSearchParams({ placement, path: window.location.pathname, device: getDevice() });
    try {
      const response = await fetch(`${advertisingApi}/ads/serve?${params}`, { cache: 'no-store' });
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
      return result.item;
    } catch (error) {
      console.error('Overlay advertisement could not be loaded.', { placement, error });
      return null;
    }
  };
  let popupTriggered = false;
  window.addEventListener('scroll', () => {
    if (popupTriggered || window.scrollY < document.documentElement.scrollHeight * 0.2) return;
    popupTriggered = true;
    showPopup();
  }, { passive: true });

  document.querySelectorAll('nav.mainnav a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      const target = link.getAttribute('href');
      if (!target || target === '#advertise' || target === '#directory') return;
      try {
        if (Date.now() < Number(localStorage.getItem('4p-interstitial-ad-next') || 0)) return;
        event.preventDefault();
        const showInterstitial = async () => {
          if (!interstitialCreative) interstitialCreative = await loadAdForOverlay('full_screen_interstitial');
          if (!interstitialCreative) {
            followNavTarget(target);
            return;
          }
          interstitialDialog.body.replaceChildren(makeAdCreative(interstitialCreative, 'full_screen_interstitial'));
          interstitialDialog.dialog.addEventListener('close', () => {
            followNavTarget(target);
          }, { once: true });
          interstitialDialog.dialog.showModal();
          const cooldownHours = Number(placementCatalog.get('full_screen_interstitial')?.cooldown_hours) || 24;
          localStorage.setItem('4p-interstitial-ad-next', String(Date.now() + cooldownHours * 3600000));
        };
        showInterstitial().catch((error) => {
          console.warn('Interstitial ad could not be shown.', error);
          followNavTarget(target);
        });
      } catch (error) {
        console.warn('Interstitial ad preference could not be read or saved.', error);
      }
    });
  });
})();
