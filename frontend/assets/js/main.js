(() => {
  // Honour the OS "reduce motion" setting for every programmatic scroll.
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const smoothScroll = () => (reducedMotionQuery.matches ? 'auto' : 'smooth');
  // Current UI language ("np" | "en") and a translation lookup that falls
  // back to the Nepali string, then to the provided fallback.
  let currentLanguage = 'np';
  const t = (key, fallback = '') => {
    const dictionary = window.FOURP_I18N || {};
    return dictionary[currentLanguage]?.[key] ?? dictionary.np?.[key] ?? fallback;
  };
  const themeStorageKey = '4p-public-theme';
  const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const readThemePreference = () => {
    try {
      const preference = localStorage.getItem(themeStorageKey);
      return preference === 'dark' || preference === 'light' ? preference : null;
    } catch (error) {
      console.warn('Theme preference could not be read.', error);
      return null;
    }
  };
  let userThemePreference = readThemePreference();
  let activeTheme = userThemePreference || (systemThemeQuery.matches ? 'dark' : 'light');
  const updateThemeControls = () => {
    const targetTheme = activeTheme === 'dark' ? 'light' : 'dark';
    const ariaLabelKey = targetTheme === 'dark' ? 'themeSwitchToDark' : 'themeSwitchToLight';
    const ariaLabelFallback = targetTheme === 'dark' ? 'Switch to dark mode' : 'Switch to light mode';
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      button.setAttribute('aria-pressed', String(activeTheme === 'dark'));
      button.setAttribute('aria-label', t(ariaLabelKey, ariaLabelFallback));
      button.title = t(ariaLabelKey, ariaLabelFallback);
    });
  };
  const applyTheme = (theme) => {
    activeTheme = theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#181513' : '#6B1B2A');
    updateThemeControls();
  };
  applyTheme(activeTheme);
  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      userThemePreference = activeTheme === 'dark' ? 'light' : 'dark';
      applyTheme(userThemePreference);
      try {
        localStorage.setItem(themeStorageKey, userThemePreference);
      } catch (error) {
        console.warn('Theme preference could not be saved.', error);
      }
    });
  });
  const followSystemTheme = (event) => {
    if (!userThemePreference) applyTheme(event.matches ? 'dark' : 'light');
  };
  if (systemThemeQuery.addEventListener) {
    systemThemeQuery.addEventListener('change', followSystemTheme);
  } else if (systemThemeQuery.addListener) {
    systemThemeQuery.addListener(followSystemTheme);
  }
  window.addEventListener('storage', (event) => {
    if (event.key !== themeStorageKey) return;
    userThemePreference = event.newValue === 'dark' || event.newValue === 'light' ? event.newValue : null;
    applyTheme(userThemePreference || (systemThemeQuery.matches ? 'dark' : 'light'));
  });
  const fill = (text, values) => String(text).replace(/\{(\w+)\}/g, (_, name) => (values[name] ?? ''));
  const tf = (key, values) => fill(t(key), values);
  // Appends the translated "track your request" note when the API returned a reference code.
  const withReference = (message, reference) => (reference
    ? `${message} ${tf('msgTrackingNote', { reference })}`
    : message);
  const locale = () => (currentLanguage === 'en' ? 'en-GB' : 'ne-NP');
  // The API sends DATE columns as plain "YYYY-MM-DD" and timestamps as ISO
  // strings. A bare date is a calendar day: parse it as local midnight so it
  // never shifts to the previous day in timezones west of UTC.
  const parseApiDate = (value) => {
    if (!value) return null;
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    const date = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const formatDate = (value, options = { year: 'numeric', month: 'short', day: 'numeric' }) => {
    const date = parseApiDate(value);
    return date ? date.toLocaleDateString(locale(), options) : '';
  };
  const serviceDetailPages = {
    'service-media': {
      titleKey: 'serviceMediaName',
      introKey: 'serviceDetailMediaIntro',
      deliverableKeys: ['serviceDetailMediaItem1', 'serviceDetailMediaItem2', 'serviceDetailMediaItem3'],
      fitKey: 'serviceDetailMediaFit',
      enquiryKey: 'media_content',
    },
    'service-research': {
      titleKey: 'serviceResearchName',
      introKey: 'serviceDetailResearchIntro',
      deliverableKeys: ['serviceDetailResearchItem1', 'serviceDetailResearchItem2', 'serviceDetailResearchItem3'],
      fitKey: 'serviceDetailResearchFit',
      enquiryKey: 'research',
    },
    'service-digital': {
      titleKey: 'serviceDigitalName',
      introKey: 'serviceDetailDigitalIntro',
      deliverableKeys: ['serviceDetailDigitalItem1', 'serviceDetailDigitalItem2', 'serviceDetailDigitalItem3'],
      fitKey: 'serviceDetailDigitalFit',
      enquiryKey: '4p_tv',
    },
    'service-verify': {
      titleKey: 'serviceVerifyName',
      introKey: 'serviceDetailVerifyIntro',
      deliverableKeys: ['serviceDetailVerifyItem1', 'serviceDetailVerifyItem2', 'serviceDetailVerifyItem3'],
      fitKey: 'serviceDetailVerifyFit',
      enquiryKey: 'fact_check',
    },
    'service-corporate': {
      titleKey: 'serviceCorporateName',
      introKey: 'serviceDetailCorporateIntro',
      deliverableKeys: ['serviceDetailCorporateItem1', 'serviceDetailCorporateItem2', 'serviceDetailCorporateItem3'],
      fitKey: 'serviceDetailCorporateFit',
      enquiryKey: 'brand_solutions',
    },
  };
  const defaultPageTitle = document.title;
  const pageDescription = document.querySelector('meta[name="description"]');
  const defaultPageDescription = pageDescription?.content || '';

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
  const scrollToSection = (id, behavior = smoothScroll()) => {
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
  // Marks the menu item for the page being shown. "Our Services" is marked
  // for the services page and for every service detail page.
  const markCurrentNav = (id) => {
    document.querySelectorAll('nav.mainnav a[href^="#"]').forEach((link) => {
      if (link.getAttribute('href') === `#${id}`
        || (id === 'directory' && link.hasAttribute('data-directory-register'))) {
        link.setAttribute('aria-current', 'page');
      } else link.removeAttribute('aria-current');
    });
    const inServices = id === 'services' || Boolean(serviceDetailPages[id]);
    document.querySelectorAll('nav.mainnav .nav-drop-btn').forEach((button) => {
      button.classList.toggle('is-current', inServices);
    });
  };
  const renderServiceDetail = (id, focus = false) => {
    const page = serviceDetailPages[id];
    const view = document.getElementById('service-detail-view');
    if (!view) return false;
    if (!page) {
      document.body.classList.remove('service-detail-mode');
      view.hidden = true;
      document.title = defaultPageTitle;
      if (pageDescription) pageDescription.content = defaultPageDescription;
      return false;
    }

    view.hidden = false;
    document.body.classList.add('service-detail-mode');
    markCurrentNav(id);
    const title = t(page.titleKey);
    const heading = document.getElementById('service-detail-title');
    const intro = document.getElementById('service-detail-intro');
    const deliverables = document.getElementById('service-detail-deliverables');
    const fit = document.getElementById('service-detail-fit');
    const proposal = document.getElementById('service-detail-proposal');
    const whatsApp = document.getElementById('service-detail-whatsapp');
    heading.textContent = title;
    intro.textContent = t(page.introKey);
    fit.textContent = t(page.fitKey);
    deliverables.replaceChildren(...page.deliverableKeys.map((key) => {
      const item = document.createElement('li');
      item.textContent = t(key);
      return item;
    }));
    proposal.dataset.serviceInquiry = page.enquiryKey;
    whatsApp.href = `https://wa.me/9779851001890?text=${encodeURIComponent(
      tf('serviceDetailWhatsappMessage', { service: title }),
    )}`;
    document.title = `${title} | 4P Media & Research Center`;
    if (pageDescription) pageDescription.content = t(page.introKey);
    if (focus) heading.focus({ preventScroll: true });
    return true;
  };
  // ---- Pages ----
  // Every main-menu tab is its own page with its own URL ("/jobs", "/news",
  // ...). A page shows only its own sections; the header, newsletter and
  // footer stay on every page. The first section listed is the page's own.
  const pageSections = {
    top: ['site-search', 'news', 'business', 'opportunities', 'tv', 'why-4p', 'services', 'explain-verify', 'blog'],
    news: ['news', 'explain-verify', 'blog'],
    business: ['business', 'opportunities'],
    directory: ['directory'],
    jobs: ['jobs'],
    marketplace: ['marketplace'],
    track: ['jobs'],
    research: ['research'],
    tv: ['tv'],
    services: ['services', 'why-4p'],
    about: ['about', 'why-4p'],
    contact: ['contact'],
    advertise: ['advertise'],
  };
  const pageSectionElements = [...new Set(Object.values(pageSections).flat())]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  let currentPage = null;
  // Browser-tab title: the page's menu label (already in the active language).
  const pageTitle = (page) => {
    if (!page || page === 'top') return defaultPageTitle;
    const labelElement = page === 'services'
      ? document.querySelector('.nav-drop-btn [data-i18n="navServices"]')
      : page === 'directory'
        ? document.querySelector('#directory h2')
        : document.querySelector(`.nav-links > a[href="#${page}"]`);
    const label = labelElement?.textContent.trim();
    return label ? `${label} | 4P Media & Research Center` : defaultPageTitle;
  };
  const showPage = (id) => {
    const page = pageSections[id] ? id : 'top';
    currentPage = page;
    const visible = new Set(pageSections[page]);
    pageSectionElements.forEach((section) => section.classList.toggle('page-hidden', !visible.has(section.id)));
    markCurrentNav(page);
    if (!document.body.classList.contains('service-detail-mode')) document.title = pageTitle(page);
    return page;
  };
  // The page an element lives on: the current page if it is already shown,
  // otherwise the page that owns its section.
  const pageForElement = (element) => {
    const section = element.closest('main.wrap > section');
    if (!section || !section.classList.contains('page-hidden')) return currentPage || 'top';
    const pages = Object.keys(pageSections);
    return pages.find((page) => pageSections[page][0] === section.id)
      || pages.find((page) => page !== 'top' && pageSections[page].includes(section.id))
      || 'top';
  };
  // Shows the page for the current URL (path, or a "#element" hash).
  const applyPageFromUrl = (focus = false) => {
    const hashTarget = window.location.hash && document.getElementById(window.location.hash.slice(1));
    if (renderServiceDetail(hashTarget?.id || sectionFromPath(), focus)) return { detail: true };
    if (hashTarget?.id === 'directory-listing-types') {
      showPage('directory');
      return { target: hashTarget };
    }
    if (hashTarget && !sectionIds.has(hashTarget.id)) {
      showPage(pageForElement(hashTarget));
      return { target: hashTarget };
    }
    showPage(hashTarget?.id || sectionFromPath() || 'top');
    return {};
  };
  const scrollToPageTop = () => window.scrollTo({ top: 0, behavior: 'auto' });
  const navigateToSection = (id, replace = false) => {
    setSectionUrl(id, replace);
    const showingServiceDetail = renderServiceDetail(id, true);
    if (!showingServiceDetail) showPage(id);
    // Let the current click (which may close a dropdown) finish first, then
    // start the new page at its top, like a fresh page load.
    window.requestAnimationFrame(() => {
      scrollToPageTop();
      if (!showingServiceDetail) document.getElementById('main-content')?.focus({ preventScroll: true });
    });
  };
  // Show the right page straight away so other pages never flash on load.
  applyPageFromUrl();
  const restoreSectionFromUrl = () => {
    const { target } = applyPageFromUrl();
    if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
    else scrollToPageTop();
  };
  if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
  if (document.readyState === 'complete') restoreSectionFromUrl();
  else window.addEventListener('load', restoreSectionFromUrl, { once: true });
  window.addEventListener('popstate', () => {
    // Opening/closing the news article view is handled by its own listener.
    if (isArticleHistoryEvent()) return;
    const { target } = applyPageFromUrl(true);
    if (target) target.scrollIntoView({ behavior: 'auto', block: 'start' });
    else scrollToPageTop();
  });
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const id = link.getAttribute('href').slice(1);
    if (link.hasAttribute('data-directory-register')) {
      event.preventDefault();
      navigateToSection('directory');
      window.requestAnimationFrame(() => scrollToSection('directory-listing-types', 'auto'));
      return;
    }
    if (sectionIds.has(id)) {
      event.preventDefault();
      navigateToSection(id);
      return;
    }
    // A link to something on another page (e.g. "Search" in the top bar):
    // open that page, then jump to the element.
    const target = id && document.getElementById(id);
    if (!target || !target.closest('main.wrap > section.page-hidden')) return;
    event.preventDefault();
    const page = pageForElement(target);
    setSectionUrl(page);
    renderServiceDetail(null);
    showPage(page);
    window.requestAnimationFrame(() => scrollToSection(id, 'auto'));
  });
  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const proposal = event.target.closest('[data-service-inquiry]');
    if (!proposal) return;
    const serviceSelect = document.getElementById('enquiry-service');
    if (serviceSelect) serviceSelect.value = proposal.dataset.serviceInquiry;
  });
  document.addEventListener('fourp:languagechange', () => {
    if (document.body.classList.contains('service-detail-mode')) {
      const hashId = window.location.hash.slice(1);
      renderServiceDetail(serviceDetailPages[hashId] ? hashId : sectionFromPath());
    } else if (currentPage) {
      document.title = pageTitle(currentPage);
    }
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
  // A disclosure dropdown closes as soon as keyboard focus leaves it.
  document.querySelectorAll('.nav-item.has-dropdown').forEach((item) => {
    item.addEventListener('focusout', (event) => {
      if (!item.contains(event.relatedTarget)) {
        item.classList.remove('open');
        item.querySelector('.nav-drop-btn')?.setAttribute('aria-expanded', 'false');
      }
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const active = document.activeElement;
      const openDropdown = active?.closest?.('.nav-item.has-dropdown.open');
      closeDropdowns();
      // Return focus to the control that opened the menu.
      if (openDropdown) openDropdown.querySelector('.nav-drop-btn')?.focus();
      if (navToggle && navLinks) {
        const menuWasOpen = navLinks.classList.contains('open');
        navToggle.setAttribute('aria-expanded', 'false');
        navLinks.classList.remove('open');
        if (menuWasOpen && navLinks.contains(active) && !openDropdown) navToggle.focus();
      }
    }
  });

  // Delegated so plan buttons rendered later (e.g. the featured-directory
  // empty state) work too.
  const directoryPanels = [
    document.getElementById('free-listing-form'),
    document.getElementById('listing-payment'),
    document.getElementById('listing-upgrade'),
  ].filter(Boolean);
  const closeDirectoryPanels = () => directoryPanels.forEach((panel) => { panel.hidden = true; });
  const openDirectoryPanel = (panel, focusSelector) => {
    closeDirectoryPanels();
    panel.hidden = false;
    panel.scrollIntoView({ behavior: smoothScroll(), block: 'start' });
    window.requestAnimationFrame(() => panel.querySelector(focusSelector)?.focus({ preventScroll: true }));
  };
  document.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('[data-listing-plan]') : null;
    if (!button) return;
    if (button.dataset.listingPlan === 'free') {
      const form = document.getElementById('free-listing-form');
      if (form) {
        openDirectoryPanel(form, 'input[name="business_name"]');
      }
      return;
    }
    const paymentPanel = document.getElementById('listing-payment');
    if (!paymentPanel) return;
    if (button.dataset.listingPlan === 'premium') {
      const premiumForm = paymentPanel.querySelector('#premium-listing-form');
      if (premiumForm) premiumForm.hidden = false;
      const completion = paymentPanel.querySelector('[data-premium-completion]');
      if (completion) completion.hidden = true;
      openDirectoryPanel(paymentPanel, '#premium-listing-form input[name="business_name"]');
      loadPremiumOptions();
    } else {
      closeDirectoryPanels();
      if (document.getElementById('contact')) navigateToSection('contact');
    }
  });
  // ---- Accessible form validation ----
  // Every invalid control gets aria-invalid plus a visible inline message that
  // is linked with aria-describedby, so screen readers announce the error with
  // the field. Works for submit and for buttons that call reportValidity().
  const isFormControl = (field) => field instanceof HTMLInputElement
    || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement;
  let fieldIdCounter = 0;
  const fieldErrorMessage = (field) => {
    const { validity } = field;
    if (validity.valueMissing) {
      return field.type === 'checkbox' ? t('fieldConsentRequired', 'कृपया यो बाकस चिन्ह लगाउनुहोस्।') : t('fieldRequired', 'यो फाँट अनिवार्य छ।');
    }
    if (validity.typeMismatch && field.type === 'email') return t('fieldInvalidEmail', 'कृपया मान्य इमेल ठेगाना लेख्नुहोस्।');
    if (validity.typeMismatch && field.type === 'url') return t('fieldInvalidUrl', 'कृपया https:// सहित मान्य लिङ्क लेख्नुहोस्।');
    if (validity.patternMismatch && field.type === 'tel') return t('fieldInvalidPhone', 'कृपया मान्य फोन नम्बर लेख्नुहोस्।');
    if (validity.tooShort) return fill(t('fieldTooShort', 'कम्तीमा {n} अक्षर आवश्यक छ।'), { n: field.minLength });
    if (validity.tooLong) return fill(t('fieldTooLong', 'अधिकतम {n} अक्षर मात्र लेख्नुहोस्।'), { n: field.maxLength });
    if (validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch || validity.badInput) {
      return t('fieldInvalidNumber', 'कृपया मान्य संख्या/मिति लेख्नुहोस्।');
    }
    return field.validationMessage || t('fieldInvalid', 'कृपया मान्य जानकारी लेख्नुहोस्।');
  };
  const clearFieldError = (field) => {
    field.removeAttribute('aria-invalid');
    const errorId = field.dataset.errorId;
    if (!errorId) return;
    document.getElementById(errorId)?.remove();
    const describedBy = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== errorId);
    if (describedBy.length) field.setAttribute('aria-describedby', describedBy.join(' '));
    else field.removeAttribute('aria-describedby');
    delete field.dataset.errorId;
  };
  const showFieldError = (field) => {
    field.setAttribute('aria-invalid', 'true');
    if (field.type === 'radio') return;
    if (!field.id) {
      fieldIdCounter += 1;
      field.id = `field-${fieldIdCounter}`;
    }
    const errorId = `${field.id}-error`;
    let error = document.getElementById(errorId);
    if (!error) {
      error = document.createElement('span');
      error.id = errorId;
      error.className = 'field-error';
      // Place the message after the field (or after its wrapping label).
      const anchor = field.type === 'checkbox' ? (field.closest('label, .consent-row') || field) : field;
      anchor.insertAdjacentElement('afterend', error);
    }
    error.textContent = fieldErrorMessage(field);
    field.dataset.errorId = errorId;
    const describedBy = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    describedBy.add(errorId);
    field.setAttribute('aria-describedby', [...describedBy].join(' '));
  };
  document.addEventListener('invalid', (event) => {
    if (isFormControl(event.target)) showFieldError(event.target);
  }, true);
  const validateFormSubmission = (event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form) return;
    form.querySelectorAll('input, select, textarea').forEach((field) => {
      if (field.type === 'hidden' || field.disabled) return;
      field.setCustomValidity('');
      // Whitespace-only answers do not count as filled in.
      if (field.required && field.type !== 'checkbox' && field.type !== 'radio' && field.type !== 'file'
        && typeof field.value === 'string' && field.value !== '' && field.value.trim() === '') {
        field.setCustomValidity(t('fieldRequired', 'यो फाँट अनिवार्य छ।'));
      }
      if (field.validity.valid) clearFieldError(field);
    });
    // checkValidity() fires "invalid" on each bad field (rendering inline errors).
    if (!form.checkValidity()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      form.querySelector(':invalid')?.focus();
    }
  };
  document.addEventListener('submit', validateFormSubmission, true);
  const revalidateField = (event) => {
    const field = event.target;
    if (!isFormControl(field)) return;
    field.setCustomValidity('');
    if (!field.dataset.errorId && field.getAttribute('aria-invalid') !== 'true') return;
    if (field.validity.valid) clearFieldError(field);
    else showFieldError(field);
  };
  document.addEventListener('input', revalidateField);
  document.addEventListener('change', revalidateField);
  // Visual "required" marker (decorative: the required attribute already
  // exposes the state to assistive technology). Re-run after translations.
  const markRequiredLabels = () => {
    document.querySelectorAll('input[required], select[required], textarea[required]').forEach((field) => {
      if (field.type === 'checkbox' || field.type === 'radio' || field.type === 'hidden') return;
      const label = field.labels?.[0];
      if (!label) return;
      const textHolder = label.querySelector('span[data-i18n]') || label;
      if (/\*/.test(textHolder.textContent) || textHolder.querySelector('.req-mark')) return;
      const mark = document.createElement('span');
      mark.className = 'req-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = ' *';
      if (textHolder === label && label.contains(field)) field.before(mark);
      else textHolder.append(mark);
    });
  };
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
        field.textContent = input.value.trim() || t('msgNotProvided');
      });
      preview.hidden = false;
      previewButton.hidden = true;
      submitButton.hidden = false;
      preview.scrollIntoView({ behavior: smoothScroll(), block: 'nearest' });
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
  const networkErrorMessage = () => t('msgNetworkError');
  const readableError = (error, fallback = t('msgGenericError')) => {
    const message = String(error?.message || error || '').trim();
    if (!message || isNetworkError(error) || /failed to fetch|network ?error|load failed/i.test(message)) {
      return networkErrorMessage();
    }
    if (/please sign in to continue|authentication required/i.test(message)) return t('msgSignInRequired');
    if (/permission|staff access required|staff accounts only|super admin access/i.test(message)) {
      return t('msgAccessDenied');
    }
    if (/requested endpoint was not found|no route for/i.test(message)) return t('msgNotFound');
    if (/^(request failed|unknown|internal|unexpected|json)/i.test(message) || /\(HTTP \d+\)/.test(message)) {
      return fallback;
    }
    return message;
  };
  const friendlyValidationMessage = (message) => {
    const text = String(message || '').trim();
    if (!text) return '';
    if (/invalid email/i.test(text)) return t('fieldInvalidEmail');
    if (/invalid url/i.test(text)) return t('msgInvalidWebsite');
    const min = text.match(/at least (\d+)/i);
    if (min) return tf('fieldTooShort', { n: min[1] });
    const max = text.match(/at most (\d+)/i);
    if (max) return tf('fieldTooLong', { n: max[1] });
    if (/required/i.test(text)) return t('fieldRequired');
    if (/must be|invalid/i.test(text)) return t('fieldInvalid');
    return text;
  };
  const submissionError = (result, status) => {
    if (status === 429) return t('msgTooManyAttempts');
    if (status >= 500) return t('msgServerProblem');
    const raw = String(result?.error || '');
    let heading = raw;
    if (/validation failed/i.test(raw)) heading = t('msgValidationFailed');
    else if (/unknown submission type/i.test(raw)) heading = t('msgFormUnavailable');
    else if (/not found/i.test(raw)) heading = t('msgNotFound');
    else if (!raw || /internal|unexpected|request failed/i.test(raw)) {
      heading = t('msgSendFailed');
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
        throw new Error(t('msgUnexpectedResponse'));
      }
      throw new Error(t('msgUnreadableResponse'));
    }
  };

  const toastStack = document.createElement('div');
  toastStack.className = 'toast-stack';
  // Toasts are a visual echo of status regions that are already announced, so
  // keep them out of the accessibility tree to avoid double announcements.
  toastStack.setAttribute('aria-hidden', 'true');
  document.body.append(toastStack);
  const dismissToast = (toast) => {
    toast.classList.add('is-dismissing');
    setTimeout(() => toast.remove(), 350);
  };
  const notify = (message, type = 'success', timeout = 5000) => {
    if (!message) return;
    const toast = document.createElement('div');
    toast.className = `toast toast--${type}`;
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
    if (initialLoadComplete && !status.hasAttribute('data-search-status')) {
      status.scrollIntoView({ behavior: smoothScroll(), block: 'nearest' });
      notify(message, error ? 'error' : 'success', error ? 6500 : 4500);
    }
    // Status messages (which may hold reference codes) stay on screen until the
    // next action replaces them, so nobody has to read them against a timer.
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
  let premiumWalletNumber = '9851001890';
  let esewaWalletNumber = '9851001890';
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
    image.alt = tf('walletQrAlt', { wallet: method === 'esewa_wallet' ? 'eSewa' : 'Khalti' });
  };

  // Callers share one in-flight request, so a click during the initial
  // background load waits for the real fee instead of seeing a stale "loaded".
  let premiumOptionsRequest = null;
  const loadPremiumOptions = (silent = false) => {
    if (!premiumForm) return Promise.resolve(false);
    if (premiumOptionsLoaded) {
      if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      return Promise.resolve(true);
    }
    if (!premiumOptionsRequest) {
      premiumOptionsRequest = requestPremiumOptions(silent).finally(() => { premiumOptionsRequest = null; });
    }
    return premiumOptionsRequest;
  };
  const requestPremiumOptions = async (silent) => {
    try {
      const response = await fetch(`${apiBase}/directory/premium/options`);
      const options = await parseJsonResponse(response);
      if (!response.ok) throw new Error(options.error || `Request failed (${response.status})`);
      premiumFeeAmount = Number(options.amount) > 0 ? Number(options.amount) : null;
      premiumDurationMonths = Number(options.duration_months) || premiumDurationMonths;
      premiumWalletQrCodes = options.wallet_qr_codes || {};
      if (options.wallet_number) premiumWalletNumber = String(options.wallet_number);
      if (options.esewa_wallet_number) esewaWalletNumber = String(options.esewa_wallet_number);
      premiumOptionsError = false;
      renderPremiumTexts();
      updatePremiumWalletQr(premiumForm);
      updatePremiumWalletQr(upgradeForm);
      if (premiumGateway instanceof HTMLSelectElement) premiumGateway.disabled = false;
      if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      premiumOptionsLoaded = true;
      return true;
    } catch (error) {
      console.error('Premium listing payment options could not be loaded.', error);
      if (!silent) {
        premiumOptionsError = true;
        renderPremiumTexts();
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

  // All premium fee texts are rebuilt from state so they follow the language.
  let premiumOptionsError = false;
  const feeValues = (gateway = null) => ({
    amount: premiumFeeAmount ? premiumFeeAmount.toLocaleString('en-IN') : '',
    months: premiumDurationMonths,
    number: gateway === 'esewa_wallet' ? esewaWalletNumber : premiumWalletNumber,
  });
  const renderPremiumTexts = () => {
    if (premiumOptionsError) {
      if (premiumPrice) premiumPrice.textContent = t('premiumFeeLoadError');
      applyPremiumPriceLabels(t('premiumFeeLoadError'));
      return;
    }
    if (premiumPrice && (premiumOptionsLoaded || premiumFeeAmount)) {
      premiumPrice.textContent = premiumFeeAmount ? tf('premiumFeeLine', feeValues()) : t('premiumFeeNotSet');
    }
    updatePremiumWalletInstructions();
    applyPremiumPriceLabels();
  };
  document.addEventListener('fourp:languagechange', renderPremiumTexts);
  const updatePremiumWalletInstructions = () => {
    if (!premiumWalletInstructions) return;
    const wallet = premiumGateway?.value === 'esewa_wallet' ? 'eSewa Wallet' : 'Khalti Wallet';
    premiumWalletInstructions.textContent = tf(
      premiumFeeAmount ? 'premiumWalletInstructions' : 'premiumWalletNoFee',
      { ...feeValues(premiumGateway?.value), wallet },
    );
  };

  const premiumPriceLabel = () => premiumFeeAmount
    ? tf('premiumPriceShort', feeValues())
    : null;

  const applyPremiumPriceLabels = (errorMessage = null) => {
    const label = errorMessage
      || premiumPriceLabel()
      || t('premiumFeeByOffice');
    document.querySelectorAll('[data-plan-price]').forEach((el) => { el.textContent = label; });
    const upgradePrice = document.querySelector('[data-upgrade-price]');
    if (upgradePrice) {
      upgradePrice.textContent = errorMessage
        || (premiumPriceLabel() ? tf('premiumFeeLine', feeValues()) : t('premiumFeeNotSetUpgrade'));
    }
    const upgradeNote = document.querySelector('[data-upgrade-wallet-note]');
    if (!upgradeNote) return;
    if (errorMessage) {
      upgradeNote.textContent = '';
      return;
    }
    const upgradeForm = document.getElementById('premium-upgrade-form');
    const gateway = upgradeForm?.elements.namedItem('gateway')?.value;
    const wallet = gateway === 'khalti_wallet'
      ? 'Khalti Wallet' : 'eSewa Wallet';
    upgradeNote.textContent = tf(
      premiumFeeAmount ? 'upgradeWalletNote' : 'upgradeWalletNoFee',
      { ...feeValues(gateway), wallet },
    );
  };

  const upgradePanel = document.getElementById('listing-upgrade');
  const upgradeForm = document.getElementById('premium-upgrade-form');
  const upgradeStatus = upgradeForm?.querySelector('[data-upgrade-status]');
  const upgradeCompletion = upgradePanel?.querySelector('[data-upgrade-completion]');
  const upgradeSubmitButton = upgradeForm?.querySelector('button[type="submit"]');

  document.querySelectorAll('[data-action="open-premium-upgrade"]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!upgradePanel) return;
      if (upgradeCompletion) upgradeCompletion.hidden = true;
      if (upgradeForm) upgradeForm.hidden = false;
      openDirectoryPanel(upgradePanel, 'input[name="listing_reference"]');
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
        upgradeStatus.textContent = t('msgSubmitting');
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
            t('upgradeSubmitted'),
            tf('listingRefLine', { ref: body.item?.reference_code || '—' }),
            tf('paymentRefLine', { ref: body.payment?.reference || '—' }),
            body.payment?.amount ? tf('feeAmountLine', { amount: body.payment.amount }) : t('feeByOfficeLine'),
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
        [t('pvBusiness'), premiumForm.elements.namedItem('business_name').value],
        [t('pvTagline'), premiumForm.elements.namedItem('tagline').value],
        [t('pvCategory'), premiumForm.elements.namedItem('category').value],
        [t('pvRegistration'), premiumForm.elements.namedItem('registration_number').value],
        [t('pvEstablished'), premiumForm.elements.namedItem('established_year').value],
        [t('pvAddress'), premiumForm.elements.namedItem('physical_address').value],
        [t('pvContactPhone'), [premiumForm.elements.namedItem('phone').value, premiumForm.elements.namedItem('secondary_phone').value].filter(Boolean).join(' / ')],
        [t('pvEmail'), premiumForm.elements.namedItem('email').value],
        [t('pvWebsite'), premiumForm.elements.namedItem('website').value],
        [t('pvDescription'), descriptionText],
        [t('pvHighlights'), premiumForm.elements.namedItem('highlights').value],
        [t('pvHours'), premiumForm.elements.namedItem('working_hours').value],
        [t('pvVideo'), premiumForm.elements.namedItem('promotional_video_url').value],
        ['Facebook', premiumForm.elements.namedItem('facebook_url').value],
        ['Instagram', premiumForm.elements.namedItem('instagram_url').value],
        ['LinkedIn', premiumForm.elements.namedItem('linkedin_url').value],
        ['TikTok', premiumForm.elements.namedItem('tiktok_url').value],
        ['WhatsApp/Viber', premiumForm.elements.namedItem('whatsapp').value],
        [t('pvRepresentative'), premiumForm.elements.namedItem('contact_person').value],
        [t('pvProducts'), [...premiumForm.querySelectorAll('[data-product-row]')].map((row) =>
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
      premiumPreview.scrollIntoView({ behavior: smoothScroll(), block: 'nearest' });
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
        <label><span data-i18n="productNameLabel">${t('productNameLabel')}</span><input data-product-name required minlength="2" maxlength="160"></label>
        <label><span data-i18n="productPriceLabel">${t('productPriceLabel')}</span><input data-product-price maxlength="120" placeholder="${t('productOptionalPlaceholder')}" data-i18n-placeholder="productOptionalPlaceholder"></label>
        <label class="premium-form-wide"><span data-i18n="productDescriptionOptionalLabel">${t('productDescriptionOptionalLabel')}</span><textarea data-product-description maxlength="1000" rows="2"></textarea></label>
        <label><span data-i18n="productImageLabel">${t('productImageLabel')}</span><input data-product-image type="file" accept="image/jpeg,image/png,image/webp"></label>
        <button type="button" class="btn btn-outline" data-remove-product data-i18n="productRemove">${t('productRemove')}</button>`;
      row.querySelector('[data-remove-product]').addEventListener('click', () => {
        row.remove();
        updateProductFields();
      });
      productList.append(row);
      markRequiredLabels();
      updateProductFields();
    });
    updateProductFields();
    previewPremiumButton?.addEventListener('click', showPremiumPreview);
    editPremiumButton?.addEventListener('click', () => {
      hidePremiumReview();
      profileInputs?.scrollIntoView({ behavior: smoothScroll(), block: 'start' });
    });
    continuePremiumButton?.addEventListener('click', async () => {
      if (!await loadPremiumOptions()) return;
      if (consentInput instanceof HTMLInputElement) consentInput.disabled = false;
      if (premiumPreview) premiumPreview.hidden = false;
      if (premiumPaymentStep) premiumPaymentStep.hidden = false;
      premiumPaymentStep?.scrollIntoView({ behavior: smoothScroll(), block: 'nearest' });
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
          premiumStatus.textContent = t('premiumPreviewFirst');
        }
        return;
      }

      const fileInputs = [...premiumForm.querySelectorAll('input[type="file"]')];
      const galleryInput = premiumForm.elements.namedItem('gallery_images');
      if (galleryInput instanceof HTMLInputElement && galleryInput.files.length > 10) {
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = t('galleryLimit');
        }
        return;
      }
      const invalidFile = fileInputs.find((input) => [...input.files].some((file) =>
        file.size > (input.name === 'logo' ? 2 : 5) * 1024 * 1024));
      if (invalidFile) {
        if (premiumStatus) {
          premiumStatus.dataset.state = 'error';
          premiumStatus.textContent = invalidFile.name === 'logo'
            ? t('logoTooLarge')
            : t('imageTooLarge');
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
        premiumStatus.textContent = t('premiumSubmittingProfile');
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
          premiumCompletion.textContent = `${t('premiumSubmitted')} ${tf('paymentRefLine', { ref: result.payment?.reference || '—' })}`;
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
            ? networkErrorMessage()
            : readableError(error);
        }
        if (premiumSubmitButton) premiumSubmitButton.disabled = false;
      }
    });
  }
  const analyticsVisitorKey = '4p-analytics-visitor';
  // crypto.randomUUID only exists in secure contexts; fall back to
  // getRandomValues so the rest of the page never fails on plain HTTP.
  const createUuid = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let analyticsVisitorId;
  try {
    analyticsVisitorId = localStorage.getItem(analyticsVisitorKey);
    if (!analyticsVisitorId || !uuidPattern.test(analyticsVisitorId)) {
      analyticsVisitorId = createUuid();
      localStorage.setItem(analyticsVisitorKey, analyticsVisitorId);
    }
  } catch (error) {
    console.warn('Anonymous analytics visitor ID could not be stored.', error);
    analyticsVisitorId = analyticsVisitorId && uuidPattern.test(analyticsVisitorId) ? analyticsVisitorId : createUuid();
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
    const resultCard = event.target.closest('.search-result-card, .news-card, .news-lead');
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
      businessTitle: '4P व्यवसाय',
      businessSubtitle: 'नेपालका व्यवसाय, उद्यमी, उद्योग र नयाँ अवसरका कथाहरू।',
      businessMore: 'सबै Business Stories हेर्नुहोस् →',
      businessSearchPlaceholder: 'व्यवसाय, उद्यमी वा उद्योग खोज्नुहोस्...',
      businessSearchButton: 'खोज्नुहोस्',
      businessEmpty: 'अहिलेसम्म कुनै Business Story प्रकाशित गरिएको छैन।',
      businessSubmit: 'आफ्नो Business Story पेश गर्नुहोस् →',
      opportunitiesTitle: 'अवसरहरू',
      opportunityResearchTitle: 'अनुसन्धान तथा तथ्य विश्लेषण',
      opportunityDirectory: 'व्यवसाय खोज्नुहोस् →',
      opportunityJobs: 'जागिर खोज्नुहोस् →',
      opportunityMarketplace: 'किन्नुहोस् / बेच्नुहोस् →',
      opportunityResearch: 'अनुसन्धान हेर्नुहोस् →',
      tvSubtitle: 'कथा, संवाद, अनुसन्धान र भिडियो पत्रकारिता।',
      tvWatchMore: '4P TV मा हेर्नुहोस् →',
      tvEmpty: 'अहिलेसम्म कुनै भिडियो थपिएको छैन। नयाँ भिडियो प्रकाशित भएपछि यहाँ featured भिडियो र archive देखा पर्नेछ।',
      tvChannel: 'हाम्रो YouTube च्यानल हेर्नुहोस् →',
      tvSubscribe: '4P TV YouTube च्यानल सब्स्क्राइब गर्नुहोस्',
    },
    en: {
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
      businessTitle: '4P Business',
      businessSubtitle: 'Stories from businesses, entrepreneurs, industries and new opportunities in Nepal.',
      businessMore: 'View all Business Stories →',
      businessSearchPlaceholder: 'Search for businesses, founders or industries...',
      businessSearchButton: 'Search',
      businessEmpty: 'No Business Story has been published yet.',
      businessSubmit: 'Submit your Business Story →',
      opportunitiesTitle: 'Opportunities',
      opportunityResearchTitle: 'Research & Intelligence',
      opportunityDirectory: 'Find business →',
      opportunityJobs: 'Find jobs →',
      opportunityMarketplace: 'Buy / sell →',
      opportunityResearch: 'Explore Research →',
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
    currentLanguage = language === 'en' ? 'en' : 'np';
    document.documentElement.lang = language === 'en' ? 'en' : 'ne';
    updateThemeControls();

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
    markRequiredLabels();
    // Let dynamically rendered content (news feed, statuses) re-render.
    document.dispatchEvent(new CustomEvent('fourp:languagechange', { detail: { language: currentLanguage } }));
  };
  const applyPhoneConstraints = () => {
    document.querySelectorAll('input[type="tel"]').forEach((input) => {
      input.pattern = "(?=.{7,30}$)(?=\\+?[0-9\\(\\)\\s.\\-]+$)(?=(?:\\D*\\d){7,15}\\D*$)\\+?[0-9\\(\\)\\s.\\-]+";
      input.title = t('phoneFormatHint', 'Use 7 to 15 digits, with an optional +, spaces, parentheses, periods or hyphens.');
    });
  };
  applyPhoneConstraints();
  document.addEventListener('fourp:languagechange', applyPhoneConstraints);
  const setupAlternativeContactValidation = (root = document) => {
    const forms = root instanceof HTMLFormElement
      ? [root]
      : root.querySelectorAll('form[data-require-one-contact]');
    forms.forEach((form) => {
      const email = form.querySelector('input[type="email"]');
      const phone = form.querySelector('input[type="tel"]');
      if (!email || !phone) return;

      const updateValidity = () => {
        const hasContact = Boolean(email.value.trim() || phone.value.trim());
        const message = hasContact ? "" : t(
          "contactMethodRequired",
          "कम्तीमा फोन नम्बर वा इमेलमध्ये एउटा दिनुहोस्।",
        );
        email.setCustomValidity(message);
        phone.setCustomValidity(message);
      };

      email.addEventListener("input", updateValidity);
      phone.addEventListener("input", updateValidity);
      form.addEventListener("reset", () => window.setTimeout(updateValidity, 0));
      document.addEventListener("fourp:languagechange", updateValidity);
      updateValidity();
    });
  };
  setupAlternativeContactValidation();

  // Native modal <dialog>: the browser traps focus and closes on Escape; we
  // additionally return focus to whatever opened it.
  const dialogOpeners = new WeakMap();
  const openDialog = (dialog, opener = document.activeElement) => {
    if (!dialog?.showModal || dialog.open) return;
    dialogOpeners.set(dialog, opener);
    if (!dialog.dataset.focusReturn) {
      dialog.dataset.focusReturn = 'true';
      dialog.addEventListener('close', () => {
        const target = dialogOpeners.get(dialog);
        if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
      });
    }
    dialog.showModal();
  };

  const newsTipDialog = document.getElementById('news-tip-dialog');
  // Delegated: "send a news tip" buttons are also rendered by the news feed.
  document.addEventListener('click', (event) => {
    const trigger = event.target instanceof Element ? event.target.closest('[data-action="open-news-tip"]') : null;
    if (!trigger) return;
    event.preventDefault();
    openDialog(newsTipDialog, trigger);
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
        status.textContent = t('fileTooLarge10');
        return;
      }
      status.dataset.state = 'loading';
      status.textContent = t('msgSending');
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
        status.textContent = withReference(
          t(submissionType === 'news-tip' ? 'msgNewsTipSaved' : 'msgServiceEnquirySent'),
          result.item?.reference_code || result.reference_code,
        );
        form.reset();
      } catch (error) {
        console.error(`${submissionType} submission failed.`, error);
        status.dataset.state = 'error';
        status.textContent = isNetworkError(error)
          ? networkErrorMessage()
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
  const appendTrackLink = (status, dialog) => {
    const link = document.createElement('a');
    link.href = '#track';
    link.textContent = ` ${t('msgTrackStatusLink')}`;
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
      openDialog(jobApplyDialog, applyButton);
      return;
    }
    const buyButton = event.target.closest('[data-buy-listing]');
    if (buyButton && buyRequestDialog) {
      const idInput = document.getElementById('buy-request-id');
      const context = document.getElementById('buy-request-context');
      if (idInput) idInput.value = buyButton.dataset.buyListing || '';
      if (context) context.textContent = buyButton.dataset.listingContext || '';
      clearFormStatus(buyRequestForm);
      openDialog(buyRequestDialog, buyButton);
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
      status.textContent = t('cvTooLarge');
      return;
    }
    status.dataset.state = 'loading';
    status.textContent = t('msgSending');
    if (button) button.disabled = true;
    try {
      const response = await fetch(`${apiBase}/submissions/job-application`, {
        method: 'POST',
        body: new FormData(jobApplyForm),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) throw new Error(submissionError(result, response.status));
      status.dataset.state = 'success';
      status.textContent = withReference(t('msgApplicationSent'), result.item?.reference_code || result.reference_code);
      appendTrackLink(status, jobApplyDialog);
      jobApplyForm.reset();
    } catch (error) {
      console.error('Job application failed.', error);
      status.dataset.state = 'error';
      status.textContent = isNetworkError(error)
        ? networkErrorMessage()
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
    status.textContent = t('msgSending');
    if (button) button.disabled = true;
    try {
      const response = await fetch(`${apiBase}/submissions/buy-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) throw new Error(submissionError(result, response.status));
      status.dataset.state = 'success';
      status.textContent = withReference(t('msgBuyRequestSent'), result.item?.reference_code || result.reference_code);
      appendTrackLink(status, buyRequestDialog);
      buyRequestForm.reset();
    } catch (error) {
      console.error('Buy request failed.', error);
      status.dataset.state = 'error';
      status.textContent = isNetworkError(error)
        ? networkErrorMessage()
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
    trackStatus.textContent = t('searching');
    if (submit) submit.disabled = true;
    try {
      const response = await fetch(`${apiBase}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await parseJsonResponse(response).catch(() => ({}));
      if (!response.ok) {
        throw new Error(response.status === 404 ? t('msgTrackNotFound') : submissionError(result, response.status));
      }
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
      dates.textContent = fill(t("trackDates", "पेश मिति: {created} · अन्तिम अपडेट: {updated}"), {
        created: formatDate(item.created_at),
        updated: formatDate(item.updated_at),
      });
      card.append(dates);
      trackResult.append(card);
      trackResult.hidden = false;
      trackStatus.dataset.state = 'success';
      trackStatus.textContent = t('msgTrackFound');
    } catch (error) {
      console.error('Status tracking failed.', error);
      trackStatus.dataset.state = 'error';
      trackStatus.textContent = isNetworkError(error)
        ? networkErrorMessage()
        : readableError(error);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  const activeSearches = new WeakMap();
  const resourceLabelKeys = {
    news: 'resNews',
    business: 'resBusiness',
    directory: 'resDirectory',
    jobs: 'resJobs',
    marketplace: 'resMarketplace',
  };

  // Only allow http(s) links from API data so stored values such as
  // "javascript:..." can never become clickable script URLs.
  const safeHttpUrl = (value) => {
    try {
      const url = new URL(String(value || '').trim());
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch {
      return null;
    }
  };

  const addText = (parent, tagName, className, text) => {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    element.textContent = text;
    parent.append(element);
    return element;
  };

  // Accept API image paths that are http(s) or same-origin relative uploads.
  const safeImageUrl = (value) => {
    if (!value) return null;
    try {
      const url = new URL(String(value).trim(), window.location.href);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch {
      return null;
    }
  };

  // Generic search-result image (site-wide search). The headline sits right
  // next to it, so the picture is decorative for assistive technology.
  const createNewsImage = (item) => {
    const src = safeImageUrl(item.image_url);
    if (!src) return null;
    const image = document.createElement('img');
    image.className = 'news-card-image';
    image.src = src;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), { once: true });
    return image;
  };

  // ---- 4P News feed ----
  // Data contract (backend/src/search/searchQueries.js, type=news):
  // id, title, description (article summary), category, image_url, published_at.
  // There is no public source/body/detail endpoint, so cards show exactly these.
  const newsCategoryKeys = {};
  const newsCategoryEnglishLabels = new Map();
  let newsCategoryItems = [];
  document.querySelectorAll('[data-search-filter="news"][data-category]').forEach((chip) => {
    if (chip.dataset.category) newsCategoryKeys[chip.dataset.category.toLowerCase()] = chip.dataset.i18n;
  });
  const newsCategoryContainer = document.querySelector('.news-chips[data-i18n-aria-label="newsCategoryFilterAria"]');
  function renderFilterCategoryChips(type, categories) {
    const container = document.querySelector(`[data-filter-options="${type}Categories"]`);
    const allChip = container?.querySelector(`[data-search-filter="${type}"][data-category=""]`);
    if (!container || !allChip) return;
    const form = document.querySelector(`[data-search-form="${type}"]`);
    const selected = form?.querySelector('[data-search-category-input]')?.value || '';
    allChip.setAttribute('aria-pressed', String(!selected));
    container.replaceChildren(allChip);
    categories.forEach(({ value, label }) => {
      const chip = document.createElement('button');
      chip.className = 'chip';
      chip.type = 'button';
      chip.dataset.searchFilter = type;
      chip.dataset.category = value;
      chip.setAttribute('aria-pressed', String(value === selected));
      chip.textContent = label;
      container.append(chip);
    });
  }
  function renderBusinessCategoryChips() {
    renderFilterCategoryChips('business', newsCategoryItems.map((category) => ({
      value: category.name,
      label: currentLanguage === 'en' && category.name_en ? category.name_en : category.name,
    })));
  }
  function updateNewsCategoryChipLabels() {
    newsCategoryItems.forEach((category) => {
      const chip = [...(newsCategoryContainer?.querySelectorAll('[data-search-filter="news"][data-category]') || [])]
        .find((candidate) => candidate.dataset.category === category.name);
      if (chip) chip.textContent = currentLanguage === 'en' && category.name_en
        ? category.name_en
        : category.name;
    });
    renderBusinessCategoryChips();
  }
  async function loadNewsCategories() {
    if (!newsCategoryContainer) return;
    try {
      const response = await fetch(`${apiBase}/search/news/categories`);
      const result = await parseJsonResponse(response);
      if (!Array.isArray(result.items)) throw new Error('News categories response is invalid');
      newsCategoryItems = result.items.filter((category) => category && typeof category.name === 'string');
      newsCategoryEnglishLabels.clear();
      newsCategoryItems.forEach((category) => {
        if (category.name_en) newsCategoryEnglishLabels.set(category.name.toLowerCase(), category.name_en);
      });
      renderBusinessCategoryChips();
      const allChip = newsCategoryContainer.querySelector('[data-category=""]');
      newsCategoryContainer.replaceChildren(allChip);
      newsCategoryItems.forEach((category) => {
        const chip = document.createElement('button');
        chip.className = 'chip';
        chip.type = 'button';
        chip.dataset.searchFilter = 'news';
        chip.dataset.category = category.name;
        chip.setAttribute('aria-pressed', 'false');
        chip.textContent = currentLanguage === 'en' && category.name_en ? category.name_en : category.name;
        newsCategoryContainer.append(chip);
      });
      if (newsFeedState.items.length) renderNewsFeed();
    } catch (error) {
      console.error('[news] Could not load news categories', error);
    }
  }
  document.addEventListener('fourp:languagechange', updateNewsCategoryChipLabels);
  async function loadPublicFilterOptions() {
    try {
      const response = await fetch(`${apiBase}/modules/filter-options`);
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || `Filter options failed (${response.status})`);
      const filters = result.items;
      const optionNames = [
        'directoryCategories',
        'directoryProvinces',
        'jobCategories',
        'jobLocations',
        'jobExperienceLevels',
        'jobEmploymentTypes',
        'marketplaceCategories',
        'marketplaceLocations',
      ];
      if (!filters || optionNames.some((name) => !Array.isArray(filters[name])
        || filters[name].some((value) => typeof value !== 'string'))) {
        throw new Error('Filter options response is invalid');
      }

      const fillDatalist = (id, values) => {
        const datalist = document.getElementById(id);
        if (!datalist) return;
        datalist.replaceChildren(...values.map((value) => {
          const option = document.createElement('option');
          option.value = value;
          return option;
        }));
      };
      const fillSelect = (select, values) => {
        if (!select) return;
        const placeholder = [...select.options].find((option) => option.value === '');
        if (!placeholder) throw new Error(`Filter select is missing its empty option: ${select.name}`);
        select.replaceChildren(placeholder);
        values.forEach((value) => {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = value;
          select.append(option);
        });
      };

      renderFilterCategoryChips('directory', filters.directoryCategories.map((value) => ({ value, label: value })));
      renderFilterCategoryChips('marketplace', filters.marketplaceCategories.map((value) => ({ value, label: value })));
      fillSelect(document.querySelector('#directory [name="province"]'), filters.directoryProvinces);
      fillSelect(document.querySelector('[name="category"][form="jobs-search-form"]'), filters.jobCategories);
      fillSelect(document.querySelector('[name="location"][form="jobs-search-form"]'), filters.jobLocations);
      fillSelect(document.querySelector('[name="experience"][form="jobs-search-form"]'), filters.jobExperienceLevels);
      fillSelect(document.querySelector('[name="employmentType"][form="jobs-search-form"]'), filters.jobEmploymentTypes);

      fillDatalist('directory-category-options', filters.directoryCategories);
      fillDatalist('directory-province-options', filters.directoryProvinces);
      fillDatalist('job-category-options', filters.jobCategories);
      fillDatalist('job-location-options', filters.jobLocations);
      fillDatalist('job-experience-options', filters.jobExperienceLevels);
      fillDatalist('job-employment-options', filters.jobEmploymentTypes);
      fillDatalist('marketplace-category-options', filters.marketplaceCategories);
      fillDatalist('marketplace-location-options', filters.marketplaceLocations);
    } catch (error) {
      console.error('[filters] Could not load public filter options', error);
    }
  }
  // English aliases accepted by the backend category filter.
  const newsCategoryAliases = {
    national: 'राष्ट्रिय', politics: 'राजनीति तथा शासन', 'politics and governance': 'राजनीति तथा शासन',
    राजनीति: 'राजनीति तथा शासन', economy: 'अर्थ/व्यापार', business: 'अर्थ/व्यापार', 'economy/business': 'अर्थ/व्यापार',
    अर्थतन्त्र: 'अर्थ/व्यापार', व्यवसाय: 'अर्थ/व्यापार', technology: 'प्रविधि', society: 'समाज', education: 'शिक्षा',
    health: 'स्वास्थ्य', tourism: 'पर्यटन', agriculture: 'कृषि', world: 'विश्व', sports: 'खेलकुद',
    entertainment: 'मनोरञ्जन', 'local and community': 'स्थानीय तथा समुदाय',
  };
  const newsCategoryLabel = (category) => {
    const raw = String(category || '').trim();
    if (!raw) return t('newsCategoryDefault', 'समाचार');
    const canonical = newsCategoryAliases[raw.toLowerCase()] || raw;
    const englishLabel = newsCategoryEnglishLabels.get(canonical.toLowerCase());
    if (currentLanguage === 'en' && englishLabel) return englishLabel;
    const key = newsCategoryKeys[canonical.toLowerCase()];
    return key ? t(key, canonical) : raw;
  };
  // Nepali formatting is done by hand: many browsers ship without Nepali
  // ICU data and silently fall back to English.
  const nepaliDigits = (value) => String(value).replace(/[0-9]/g, (digit) => '०१२३४५६७८९'[Number(digit)]);
  const localNumber = (value) => (currentLanguage === 'en'
    ? Number(value).toLocaleString('en-US')
    : nepaliDigits(Number(value).toLocaleString('en-IN')));
  const nepaliMonths = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'];
  const absoluteDateTime = (date) => {
    if (currentLanguage === 'en') {
      return date.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    }
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return nepaliDigits(`${date.getDate()} ${nepaliMonths[date.getMonth()]} ${date.getFullYear()}, ${date.getHours()}:${minutes}`);
  };
  const relativeTime = (date) => {
    const diff = Math.max(0, Date.now() - date.getTime());
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    const en = currentLanguage === 'en';
    if (minutes < 1) return en ? 'just now' : 'भर्खरै';
    if (minutes < 60) return en ? `${minutes} min ago` : `${nepaliDigits(minutes)} मिनेट अघि`;
    if (hours < 24) return en ? `${hours} hour${hours === 1 ? '' : 's'} ago` : `${nepaliDigits(hours)} घण्टा अघि`;
    if (days === 1) return en ? 'yesterday' : 'हिजो';
    if (days < 30) return en ? `${days} days ago` : `${nepaliDigits(days)} दिन अघि`;
    return '';
  };
  const createNewsTime = (value, withAbsolute = true) => {
    const date = parseApiDate(value);
    if (!date) return null;
    const time = document.createElement('time');
    time.dateTime = date.toISOString();
    const absolute = absoluteDateTime(date);
    const relative = relativeTime(date);
    time.textContent = relative && withAbsolute ? `${relative} · ${absolute}` : (relative || absolute);
    return time;
  };
  const createNewsMedia = (item, className) => {
    const media = document.createElement('div');
    media.className = `news-media ${className}`;
    const fallback = () => {
      media.classList.add('news-media--fallback');
      media.replaceChildren();
      const mark = document.createElement('span');
      mark.className = 'news-media-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '4P';
      media.append(mark);
    };
    const src = safeImageUrl(item.image_url);
    if (!src) {
      fallback();
      return media;
    }
    const image = document.createElement('img');
    image.src = src;
    image.alt = ''; // decorative: the headline beside it carries the meaning
    image.loading = className === 'news-lead-media' ? 'eager' : 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', fallback, { once: true });
    media.append(image);
    return media;
  };
  // News IDs come from the API or the URL hash: keep them short and plain.
  const newsIdPattern = /^[\w-]{1,64}$/;
  const newsArticleHash = (id) => `#news/${encodeURIComponent(String(id))}`;
  const createNewsLink = (item) => {
    const link = document.createElement('a');
    link.className = 'news-link';
    link.href = newsArticleHash(item.id);
    link.dataset.newsArticle = String(item.id);
    link.textContent = item.title || '';
    return link;
  };
  const createNewsArticle = (item, variant) => {
    const article = document.createElement('article');
    article.className = variant === 'lead' ? 'news-lead' : 'news-card';
    article.dataset.resultType = 'news';
    article.dataset.resultId = item.id;
    article.tabIndex = -1; // focus target after "load more"
    const headingId = `news-title-${String(item.id).replace(/[^\w-]/g, '')}`;
    article.setAttribute('aria-labelledby', headingId);
    article.append(createNewsMedia(item, variant === 'lead' ? 'news-lead-media' : 'news-card-media'));
    const body = document.createElement('div');
    body.className = 'news-body';
    const tag = addText(body, 'span', 'news-tag', newsCategoryLabel(item.category));
    if (variant === 'lead') tag.prepend(`${t('newsTopStory', 'शीर्ष खबर')} · `);
    const heading = document.createElement('h3');
    heading.className = 'news-title';
    heading.id = headingId;
    // A real link (deep-linkable, works with middle-click/copy); its ::after
    // stretches over the card so the whole card opens the article view.
    heading.append(createNewsLink(item));
    body.append(heading);
    if (item.description) addText(body, 'p', 'news-summary', item.description);
    const meta = document.createElement('p');
    meta.className = 'news-meta';
    const time = createNewsTime(item.published_at, variant === 'lead');
    if (time) {
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.setAttribute('class', 'icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#i-clock');
      icon.append(use);
      const label = document.createElement('span');
      label.className = 'visually-hidden';
      label.textContent = `${t('newsPublishedLabel', 'प्रकाशित')}: `;
      meta.append(icon, label, time);
      body.append(meta);
    }
    article.append(body);
    return article;
  };

  const newsFeedState = { items: [], page: 0, pages: 0, total: 0, filtered: false, error: null };
  const newsFeed = document.getElementById('news-feed');
  const newsStatus = document.querySelector('[data-search-status="news"]');
  const newsForm = document.querySelector('[data-search-form="news"]');
  const setNewsStatus = (text, state = '') => {
    if (!newsStatus) return;
    newsStatus.textContent = text;
    if (state) newsStatus.dataset.state = state;
    else delete newsStatus.dataset.state;
  };
  const renderNewsSkeleton = () => {
    if (!newsFeed) return;
    const skeleton = document.createElement('div');
    skeleton.className = 'news-skeleton';
    skeleton.setAttribute('aria-hidden', 'true');
    const line = (extra = '') => `<span class="skel skel-line${extra}"></span>`;
    skeleton.innerHTML = `
      <div class="news-skel-lead"><span class="skel skel-media"></span><span class="skel-body">${line(' short')}${line()}${line()}${line(' mid')}</span></div>
      <div class="news-grid">${'<div class="news-skel-card"><span class="skel skel-media"></span><span class="skel skel-line short"></span><span class="skel skel-line"></span><span class="skel skel-line mid"></span></div>'.repeat(3)}</div>`;
    newsFeed.replaceChildren(skeleton);
  };
  const newsStateBlock = (kind) => {
    const block = document.createElement('div');
    block.className = `news-state news-state--${kind}`;
    const icon = document.createElement('span');
    icon.className = 'news-state-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = kind === 'error'
      ? '<svg class="icon" focusable="false"><use href="#i-alert"/></svg>'
      : '<svg class="icon" focusable="false"><use href="#i-news"/></svg>';
    const copy = document.createElement('div');
    const actions = document.createElement('div');
    actions.className = 'news-state-actions';
    if (kind === 'error') {
      addText(copy, 'h3', '', t('newsErrorTitle', 'समाचार लोड हुन सकेन'));
      addText(copy, 'p', '', newsFeedState.error || t('newsErrorText', 'सर्भरसँग जडान हुन सकेन। कृपया पुनः प्रयास गर्नुहोस्।'));
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn-solid';
      retry.innerHTML = '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-refresh"/></svg>';
      retry.append(` ${t('newsRetry', 'पुनः प्रयास गर्नुहोस्')}`);
      retry.addEventListener('click', () => loadNews(1));
      actions.append(retry);
    } else if (newsFeedState.filtered) {
      addText(copy, 'h3', '', t('newsNoMatchTitle', 'यो खोजमा कुनै समाचार भेटिएन'));
      addText(copy, 'p', '', t('newsNoMatchText', 'अर्को शब्द वा श्रेणी प्रयोग गर्नुहोस्, वा सबै समाचार हेर्नुहोस्।'));
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.className = 'btn btn-outline';
      clear.textContent = t('newsClearFilters', 'सबै समाचार देखाउनुहोस्');
      clear.addEventListener('click', () => {
        newsForm?.reset();
        const categoryInput = newsForm?.querySelector('[data-search-category-input]');
        if (categoryInput) categoryInput.value = '';
        syncFilterChips('news', '');
        loadNews(1);
      });
      actions.append(clear);
    } else {
      addText(copy, 'h3', '', t('newsEmptyWeekTitle', 'पछिल्लो ७ दिनमा कुनै समाचार प्रकाशित भएको छैन'));
      addText(copy, 'p', '', t('newsEmptyWeekText', 'नयाँ समाचार प्रकाशित हुनेबित्तिकै यहाँ देखा पर्नेछ। तपाईंसँग कुनै समाचार वा सुझाव छ भने पठाउनुहोस्।'));
      const tip = document.createElement('button');
      tip.type = 'button';
      tip.className = 'btn btn-outline';
      tip.dataset.action = 'open-news-tip';
      tip.textContent = t('newsTipLink', 'हामीलाई समाचार/सुझाव पठाउनुहोस् →');
      actions.append(tip);
    }
    copy.append(actions);
    block.append(icon, copy);
    return block;
  };
  const renderNewsFeed = ({ focusIndex = -1 } = {}) => {
    if (!newsFeed) return;
    const { items, page, pages, total } = newsFeedState;
    if (newsFeedState.error && !items.length) {
      newsFeed.replaceChildren(newsStateBlock('error'));
      return;
    }
    if (!items.length) {
      newsFeed.replaceChildren(newsStateBlock('empty'));
      return;
    }
    const fragment = document.createDocumentFragment();
    fragment.append(createNewsArticle(items[0], 'lead'));
    if (items.length > 1) {
      const heading = document.createElement('h3');
      heading.className = 'news-grid-title';
      heading.textContent = t('latestNewsTitle', 'पछिल्ला समाचार');
      const grid = document.createElement('div');
      grid.className = 'news-grid';
      items.slice(1).forEach((item) => grid.append(createNewsArticle(item, 'card')));
      fragment.append(heading, grid);
    }
    const footer = document.createElement('div');
    footer.className = 'news-more';
    addText(footer, 'p', 'news-count', fill(t('newsShowingCount', '{total} मध्ये {shown} समाचार देखाइएको'), {
      shown: localNumber(items.length), total: localNumber(total),
    }));
    if (page < pages) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn btn-outline news-load-more';
      more.textContent = t('newsLoadMore', 'थप समाचार हेर्नुहोस्');
      more.addEventListener('click', () => loadNews(page + 1));
      footer.append(more);
    }
    if (newsFeedState.error) addText(footer, 'p', 'news-inline-error', newsFeedState.error);
    fragment.append(footer);
    newsFeed.replaceChildren(fragment);
    if (focusIndex > 0) {
      newsFeed.querySelectorAll('.news-lead, .news-card')[focusIndex]?.focus({ preventScroll: false });
    }
  };
  // Show the newest headlines in the "breaking" ticker.
  const updateTicker = (items) => {
    const move = document.getElementById('ticker-move');
    if (!move || !items.length) return;
    move.replaceChildren(...items.slice(0, 5).map((item) => {
      const span = document.createElement('span');
      span.textContent = item.title;
      return span;
    }));
  };
  let newsRequest = null;
  const loadNews = async (page = 1) => {
    if (!newsForm || !newsFeed) return;
    newsRequest?.abort();
    const controller = new AbortController();
    newsRequest = controller;
    const formData = new FormData(newsForm);
    const query = String(formData.get('q') || '').trim();
    const category = String(formData.get('category') || '').trim();
    const params = new URLSearchParams({ type: 'news', page: String(page), limit: '13' });
    if (query) params.set('q', query);
    if (category) params.set('category', category);
    const appending = page > 1;
    newsFeed.setAttribute('aria-busy', 'true');
    if (!appending) renderNewsSkeleton();
    else newsFeed.querySelector('.news-load-more')?.setAttribute('disabled', '');
    setNewsStatus(t('newsLoading', 'समाचार लोड हुँदैछ…'), 'loading');
    try {
      const response = await fetch(`${apiBase}/search?${params.toString()}`, { signal: controller.signal });
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || `Search failed (${response.status})`);
      const previousCount = appending ? newsFeedState.items.length : 0;
      newsFeedState.items = appending ? [...newsFeedState.items, ...result.items] : result.items;
      newsFeedState.page = result.pagination.page;
      newsFeedState.pages = result.pagination.pages;
      newsFeedState.total = result.pagination.total;
      newsFeedState.filtered = Boolean(query || category);
      newsFeedState.error = null;
      renderNewsFeed({ focusIndex: appending ? previousCount : -1 });
      if (!newsFeedState.filtered && page === 1) updateTicker(result.items);
      setNewsStatus(newsFeedState.total
        ? fill(t('newsResultCount', '{count} समाचार भेटियो'), { count: localNumber(newsFeedState.total) })
        : (newsFeedState.filtered ? t('newsNoMatchTitle', 'यो खोजमा कुनै समाचार भेटिएन') : ''), 'success');
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('News could not be loaded.', error);
      newsFeedState.error = isNetworkError(error)
        ? t('newsErrorText', 'सर्भरसँग जडान हुन सकेन। कृपया पुनः प्रयास गर्नुहोस्।')
        : t('newsErrorGeneric', 'समाचार लोड गर्दा समस्या आयो। कृपया पुनः प्रयास गर्नुहोस्।');
      if (!appending) newsFeedState.items = [];
      renderNewsFeed();
      setNewsStatus(newsFeedState.error, 'error');
    } finally {
      if (newsRequest === controller) {
        newsRequest = null;
        newsFeed.removeAttribute('aria-busy');
      }
    }
  };
  // Relative times and labels follow the active language.
  document.addEventListener('fourp:languagechange', () => {
    if (newsFeedState.items.length || newsFeedState.error || newsFeedState.page) renderNewsFeed();
  });

  // ---- News article view (deep link: #news/<id>) ----
  // GET /search/news/:id → { item: { id, title, summary, body, category,
  // image_url, published_at } }, 404 once expired.
  // All API text is rendered with textContent, never as HTML.
  const articleDialog = document.getElementById('news-article-dialog');
  const articleTitle = document.getElementById('news-article-title');
  const articleContent = document.getElementById('news-article-content');
  const articleStatus = document.getElementById('news-article-status');
  const articleState = { id: null, item: null, state: 'idle', pushed: false, ignorePop: false, request: null };
  let articleReturnFocus = null;
  let articlePreviousTitle = null;
  const articleOpenGraphTitle = document.querySelector('meta[property="og:title"]');
  const articleIdFromHash = () => {
    const match = /^#news\/([^/?#]+)$/.exec(window.location.hash || '');
    if (!match) return null;
    try {
      const id = decodeURIComponent(match[1]);
      return newsIdPattern.test(id) ? id : null;
    } catch {
      return null;
    }
  };
  // Used by the section-scroll popstate handler so opening/closing an article
  // never scrolls the page.
  function isArticleHistoryEvent() {
    return Boolean(articleIdFromHash() || articleDialog?.open || articleState.ignorePop);
  }
  const articleParagraphs = (text) => String(text || '')
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  const renderArticle = () => {
    if (!articleDialog || !articleTitle || !articleContent) return;
    const { state, item } = articleState;
    articleDialog.dataset.state = state;
    articleContent.replaceChildren();
    if (state === 'loading') {
      articleTitle.textContent = t('newsArticleLoading');
      document.title = `${articleTitle.textContent} — 4P Media`;
      const skeleton = document.createElement('div');
      skeleton.className = 'news-article-skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      skeleton.innerHTML = '<span class="skel skel-media"></span><span class="skel skel-line"></span><span class="skel skel-line"></span><span class="skel skel-line mid"></span>';
      articleContent.append(skeleton);
      if (articleStatus) articleStatus.textContent = t('newsArticleLoading');
      return;
    }
    if (state === 'error' || state === 'gone') {
      const gone = state === 'gone';
      articleTitle.textContent = t(gone ? 'newsArticleGoneTitle' : 'newsArticleErrorTitle');
      document.title = `${articleTitle.textContent} — 4P Media`;
      if (articleOpenGraphTitle) articleOpenGraphTitle.content = articleTitle.textContent;
      const block = document.createElement('div');
      block.className = `news-article-message news-article-message--${state}`;
      addText(block, 'p', '', t(gone ? 'newsArticleGoneText' : 'newsArticleErrorText'));
      const actions = document.createElement('div');
      actions.className = 'news-state-actions';
      if (!gone) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-solid';
        retry.innerHTML = '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-refresh"/></svg>';
        retry.append(` ${t('newsRetry')}`);
        retry.addEventListener('click', () => {
          articleTitle.focus({ preventScroll: true });
          loadArticle(articleState.id);
        });
        actions.append(retry);
      }
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-outline';
      back.textContent = t('newsArticleBack');
      back.addEventListener('click', () => articleDialog.close());
      actions.append(back);
      block.append(actions);
      articleContent.append(block);
      if (articleStatus) articleStatus.textContent = articleTitle.textContent;
      return;
    }
    if (state !== 'ready' || !item) return;
    articleTitle.textContent = item.title || '';
    document.title = `${articleTitle.textContent} — 4P Media & Research Center`;
    if (articleOpenGraphTitle) articleOpenGraphTitle.content = articleTitle.textContent;
    const meta = document.createElement('p');
    meta.className = 'news-article-meta';
    addText(meta, 'span', 'news-tag', newsCategoryLabel(item.category));
    const time = createNewsTime(item.published_at, true);
    if (time) {
      const published = document.createElement('span');
      addText(published, 'span', 'visually-hidden', `${t('newsPublishedLabel')}: `);
      published.append(time);
      meta.append(published);
    }
    articleContent.append(meta);
    const imageUrl = safeImageUrl(item.image_url);
    if (imageUrl) {
      const figure = document.createElement('figure');
      figure.className = 'news-article-figure';
      const image = document.createElement('img');
      image.src = imageUrl;
      image.alt = tf('newsArticleImageAlt', { title: item.title || '' });
      image.decoding = 'async';
      image.addEventListener('error', () => figure.remove(), { once: true });
      figure.append(image);
      articleContent.append(figure);
    }
    const paragraphs = articleParagraphs(item.body);
    const summary = String(item.summary || '').trim();
    if (summary && paragraphs[0] !== summary) addText(articleContent, 'p', 'news-article-summary', summary);
    if (paragraphs.length) {
      const body = document.createElement('div');
      body.className = 'news-article-body';
      paragraphs.forEach((paragraph) => addText(body, 'p', '', paragraph));
      articleContent.append(body);
    }
    if (articleStatus) articleStatus.textContent = '';
  };
  async function loadArticle(id) {
    if (!articleDialog) return;
    articleState.request?.abort();
    const controller = new AbortController();
    articleState.request = controller;
    articleState.id = id;
    articleState.item = null;
    articleState.state = 'loading';
    renderArticle();
    try {
      const response = await fetch(`${apiBase}/search/news/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (response.status === 404) {
        articleState.state = 'gone';
      } else {
        const result = await parseJsonResponse(response);
        if (!response.ok || !result.item) throw new Error(result.error || `Request failed (${response.status})`);
        articleState.item = result.item;
        articleState.state = 'ready';
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('News article could not be loaded.', error);
      articleState.state = 'error';
    } finally {
      if (articleState.request === controller) articleState.request = null;
    }
    if (articleState.id !== id || !articleDialog.open) return;
    const titleHadFocus = document.activeElement === articleTitle;
    renderArticle();
    // Re-focus the heading so screen readers announce the loaded title.
    if (titleHadFocus) {
      articleTitle.blur();
      articleTitle.focus({ preventScroll: true });
    }
  }
  const openArticle = (id, { opener = null, push = false } = {}) => {
    if (!articleDialog?.showModal || !newsIdPattern.test(String(id))) return;
    if (push) {
      try {
        window.history.pushState({ newsArticle: String(id) }, '', `${window.location.pathname}${window.location.search}${newsArticleHash(id)}`);
        articleState.pushed = true;
      } catch (error) {
        console.warn('Article URL could not be updated.', error);
        articleState.pushed = false;
      }
    } else if (!articleDialog.open) {
      articleState.pushed = false;
    }
    if (!articleDialog.open) {
      articleReturnFocus = opener;
      articlePreviousTitle = {
        title: document.title,
        openGraphTitle: articleOpenGraphTitle?.content || null,
      };
      articleDialog.showModal();
    }
    articleDialog.scrollTop = 0;
    loadArticle(String(id));
    articleTitle?.focus({ preventScroll: true });
  };
  if (articleDialog) {
    articleDialog.querySelectorAll('[data-action="close-news-article"]').forEach((button) => {
      button.addEventListener('click', () => articleDialog.close());
    });
    // Escape (native cancel), the close button and the back button all end here.
    articleDialog.addEventListener('close', () => {
      articleState.request?.abort();
      if (articleIdFromHash()) {
        if (articleState.pushed && window.history.state?.newsArticle) {
          articleState.ignorePop = true;
          window.history.back();
        } else {
          try {
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
          } catch (error) {
            console.warn('Article URL could not be cleared.', error);
          }
        }
      }
      articleState.pushed = false;
      if (articlePreviousTitle) {
        document.title = articlePreviousTitle.title;
        if (articleOpenGraphTitle && articlePreviousTitle.openGraphTitle !== null) {
          articleOpenGraphTitle.content = articlePreviousTitle.openGraphTitle;
        }
        articlePreviousTitle = null;
      }
      const target = articleReturnFocus;
      articleReturnFocus = null;
      if (target instanceof HTMLElement && target.isConnected) {
        target.focus({ preventScroll: true });
        return;
      }
      // Deep link or re-rendered feed: focus the matching headline, else the section heading.
      const id = String(articleState.id || '');
      const cardLink = [...document.querySelectorAll('a[data-news-article]')].find((link) => link.dataset.newsArticle === id);
      if (cardLink) {
        cardLink.focus({ preventScroll: false });
        return;
      }
      const newsHeading = document.getElementById('news-heading');
      if (newsHeading) {
        newsHeading.tabIndex = -1;
        newsHeading.focus({ preventScroll: false });
      }
    });
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[data-news-article]') : null;
      if (!link) return;
      event.preventDefault();
      openArticle(link.dataset.newsArticle, { opener: link, push: true });
    });
    window.addEventListener('popstate', () => {
      if (articleState.ignorePop) {
        articleState.ignorePop = false;
        return;
      }
      const id = articleIdFromHash();
      if (id) {
        if (!articleDialog.open || articleState.id !== id) openArticle(id);
      } else if (articleDialog.open) {
        articleState.pushed = false;
        articleDialog.close();
      }
    });
    document.addEventListener('fourp:languagechange', () => {
      if (articleDialog.open) renderArticle();
    });
    const initialArticle = articleIdFromHash();
    if (initialArticle) openArticle(initialArticle);
  }

  const renderSearchResults = (form, data, page) => {
    const type = form.dataset.searchForm;
    const output = document.querySelector(`[data-search-results="${type}"]`);
    const status = document.querySelector(`[data-search-status="${type}"]`);
    if (!output || !status) return;

    output.replaceChildren();
    const emptyState = type === 'directory'
      ? null
      : form.closest('section')?.querySelector('.empty-state-block');
    if (emptyState) emptyState.hidden = data.items.length > 0;

    data.items.forEach((item) => {
      const card = document.createElement('article');
      card.className = 'search-result-card';
      if (item.type === 'jobs') card.classList.add('job-result-card');
      card.dataset.resultType = item.type;
      card.dataset.resultId = item.id;
      addText(card, 'span', 'search-result-type', resourceLabelKeys[item.type] ? t(resourceLabelKeys[item.type]) : item.type);
      if (item.type === 'directory' && item.profile && item.profile.premium_expires_at
        && (parseApiDate(item.profile.premium_expires_at)?.getTime() || 0) > Date.now()) {
        const badge = addText(card, 'span', 'search-result-badge is-premium', t('premiumBadge'));
        badge.title = 'Premium listing';
      }
      if (item.type === 'news') {
        const image = createNewsImage(item);
        if (image) card.prepend(image);
      }
      if (item.type === 'news') {
        card.classList.add('has-news-link');
        const heading = document.createElement('h3');
        heading.append(createNewsLink(item));
        card.append(heading);
      } else {
        addText(card, 'h3', '', item.title);
      }
      if (item.description && item.type !== 'directory') {
        const description = item.type === 'jobs' && item.description.length > 220
          ? `${item.description.slice(0, 220).trimEnd()}…`
          : item.description;
        addText(card, 'p', item.type === 'jobs' ? 'job-result-description' : '', description);
        if (item.type === 'jobs' && item.description.length > 220) {
          const fullDescription = document.createElement('details');
          fullDescription.className = 'job-result-details';
          addText(fullDescription, 'summary', '', t('jobReadFullDescription'));
          addText(fullDescription, 'p', 'job-result-full-description', item.description);
          card.append(fullDescription);
        }
      }
      if (item.salary_text) addText(card, 'p', 'search-result-meta', item.salary_text);
      if (item.price_negotiable) addText(card, 'p', 'search-result-meta', t('priceNegotiable'));
      if (item.type === 'jobs') {
        if (item.organization) addText(card, 'p', 'job-result-company', item.organization);
        const jobMetadata = [item.category, item.location, item.employment_type, item.experience_level]
          .filter(Boolean)
          .join(' · ');
        if (jobMetadata) addText(card, 'p', 'search-result-meta job-result-meta', jobMetadata);
      } else {
        const metadata = [item.category, item.location, item.type === 'news' ? null : item.organization]
          .filter(Boolean)
          .join(' · ');
        if (metadata) addText(card, 'p', 'search-result-meta', metadata);
      }
      if (item.type === 'directory' && item.profile) {
        const profile = item.profile;
        if (profile.tagline) addText(card, 'p', 'directory-result-tagline', profile.tagline);
        if (profile.cover_image_url) {
          const cover = document.createElement('img');
          cover.className = 'directory-result-cover';
          cover.src = profile.cover_image_url;
          cover.alt = tf('altCoverPhoto', { title: item.title });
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
        summary.textContent = t('dirViewProfile');
        details.append(summary);
        const content = document.createElement('div');
        content.className = 'directory-profile-content';
        if (profile.logo_url) {
          const logo = document.createElement('img');
          logo.className = 'directory-result-logo';
          logo.src = profile.logo_url;
          logo.alt = tf('altLogo', { title: item.title });
          logo.loading = 'lazy';
          content.append(logo);
        }
        if (item.description) addText(content, 'p', '', item.description);
        [
          [t('pvAddress'), profile.physical_address],
          [t('pvHours'), profile.working_hours],
          [t('pvEstablished'), profile.established_year],
          [t('pvPhone'), profile.phone],
          [t('pvAltPhone'), profile.secondary_phone],
          [t('pvEmail'), profile.email],
        ].forEach(([label, value]) => {
          if (value) addText(content, 'p', 'search-result-meta', `${label}: ${value}`);
        });
        if (profile.highlights?.length) {
          addText(content, 'h4', '', t('dirHighlightsHeading'));
          const highlights = document.createElement('ul');
          profile.highlights.forEach((highlight) => addText(highlights, 'li', '', highlight));
          content.append(highlights);
        }
        if (profile.products_services?.length) {
          addText(content, 'h4', '', t('dirProductsHeading'));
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
            image.alt = tf('altGallery', { title: item.title, n: index + 1 });
            image.loading = 'lazy';
            gallery.append(image);
          });
          content.append(gallery);
        }
        const profileLinks = [
          [t('pvWebsite'), profile.website],
          ['Facebook', profile.social_links?.facebook],
          ['Instagram', profile.social_links?.instagram],
          ['LinkedIn', profile.social_links?.linkedin],
          ['TikTok', profile.social_links?.tiktok],
        ];
        const links = document.createElement('div');
        links.className = 'directory-social-links';
        profileLinks.forEach(([label, rawUrl]) => {
          const url = safeHttpUrl(rawUrl);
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
        if (safeHttpUrl(profile.promotional_video_url)) {
          const video = document.createElement('a');
          video.href = safeHttpUrl(profile.promotional_video_url);
          video.target = '_blank';
          video.rel = 'noopener noreferrer';
          video.textContent = t('dirWatchVideo');
          links.append(video);
        }
        if (links.childElementCount) content.append(links);

        const enquiryForm = document.createElement('form');
        enquiryForm.className = 'directory-enquiry-form';
        enquiryForm.dataset.requireOneContact = '';
        enquiryForm.innerHTML = `
          <h4 data-i18n="enqHeading">${t('enqHeading')}</h4>
          <label><span data-i18n="enqName">${t('enqName')}</span><input name="name" autocomplete="name" required minlength="2" maxlength="200"></label>
          <label><span data-i18n="labelEmail">${t('labelEmail')}</span><input name="email" type="email" autocomplete="email" maxlength="254"></label>
          <label><span data-i18n="labelPhone">${t('labelPhone')}</span><input name="phone" type="tel" autocomplete="tel" minlength="7" maxlength="30"></label>
          <label class="directory-enquiry-wide"><span data-i18n="enqMessage">${t('enqMessage')}</span><textarea name="message" required minlength="5" maxlength="2000" rows="3"></textarea></label>
          <label class="directory-enquiry-consent"><input name="consent" type="checkbox" value="true" required> <span data-i18n="enqConsent">${t('enqConsent')}</span></label>
          <button type="submit" data-i18n="enqSubmit">${t('enqSubmit')}</button>
          <span class="form-status" data-enquiry-status role="status" aria-live="polite"></span>`;
        setupAlternativeContactValidation(enquiryForm);
        enquiryForm.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (!enquiryForm.reportValidity()) return;
          const status = enquiryForm.querySelector('[data-enquiry-status]');
          const submit = enquiryForm.querySelector('button[type="submit"]');
          const payload = Object.fromEntries(new FormData(enquiryForm));
          status.dataset.state = 'loading';
          status.textContent = t('msgSending');
          submit.disabled = true;
          try {
            const response = await fetch(`${apiBase}/directory/${encodeURIComponent(item.id)}/enquiries`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const result = await parseJsonResponse(response).catch(() => ({}));
            if (!response.ok) throw new Error(submissionError(result, response.status));
            status.dataset.state = 'success';
            status.textContent = withReference(t('msgEnquirySent'), result.reference_code || result.item?.reference_code);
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
      if (item.published_at && formatDate(item.published_at)) {
        addText(card, 'p', 'search-result-meta', formatDate(item.published_at));
      }
      if (item.type === 'jobs' && item.closes_at && formatDate(item.closes_at)) {
        addText(card, 'p', 'search-result-meta', fill(t('jobDeadline', 'आवेदनको अन्तिम मिति: {date}'), { date: formatDate(item.closes_at) }));
      }
      if (item.type === 'marketplace' && item.expires_at && formatDate(item.expires_at)) {
        addText(card, 'p', 'search-result-meta', fill(t('listingExpires', 'लिस्टिङ म्याद: {date}'), { date: formatDate(item.expires_at) }));
      }
      if (item.type === 'jobs') {
        const apply = document.createElement('button');
        apply.type = 'button';
        apply.className = 'btn btn-solid search-result-action';
        apply.textContent = t('applyNow');
        apply.dataset.applyJob = item.id;
        apply.dataset.jobContext = [item.title, item.organization].filter(Boolean).join(' · ');
        apply.setAttribute('aria-label', [t('applyNow'), item.title, item.organization].filter(Boolean).join(' · '));
        card.append(apply);
      }
      if (item.type === 'marketplace') {
        const buy = document.createElement('button');
        buy.type = 'button';
        buy.className = 'btn btn-solid search-result-action';
        buy.textContent = t('buyRequestButton');
        buy.dataset.buyListing = item.id;
        buy.dataset.listingContext = item.title || '';
        card.append(buy);
      }
      output.append(card);
    });
    markRequiredLabels();

    const { total, pages } = data.pagination;
    status.dataset.state = 'success';
    status.textContent = fill(t('searchResultCount', '{count} नतिजा भेटियो'), { count: localNumber(total) });
    if (pages > 1) {
      const pagination = document.createElement('div');
      pagination.className = 'search-pagination';
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.className = 'btn btn-outline';
      previous.textContent = t('paginationPrevious', 'अघिल्लो');
      previous.disabled = page <= 1;
      const goToPage = (target) => runSearch(form, target)
        .then(() => output.scrollIntoView({ behavior: smoothScroll(), block: 'start' }));
      previous.addEventListener('click', () => goToPage(page - 1));
      const pageLabel = document.createElement('span');
      pageLabel.textContent = fill(t('paginationPage', 'पृष्ठ {page} / {pages}'), { page, pages });
      const next = document.createElement('button');
      next.type = 'button';
      next.className = 'btn btn-outline';
      next.textContent = t('paginationNext', 'अर्को');
      next.disabled = page >= pages;
      next.addEventListener('click', () => goToPage(page + 1));
      pagination.append(previous, pageLabel, next);
      output.append(pagination);
    }
  };

  const runSearch = async (form, page = 1) => {
    const type = form.dataset.searchForm;
    // The news section has its own lead-story/grid/load-more renderer.
    if (type === 'news') return loadNews(page);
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
    status.textContent = t('searching', 'खोज्दै...');
    if (button) button.disabled = true;
    const resultsOutput = document.querySelector(`[data-search-results="${type}"]`);
    resultsOutput?.setAttribute('aria-busy', 'true');
    try {
      // Directory, jobs and marketplace have dedicated list endpoints; each
      // forwards only the filters its backend route accepts.
      const moduleFilters = {
        directory: ['category', 'province', 'location', 'sort'],
        jobs: ['category', 'location', 'employmentType', 'experience'],
        marketplace: ['category', 'location'],
      };
      let moduleUrl = null;
      if (moduleFilters[type]) {
        const moduleParams = new URLSearchParams({ page: String(page), limit: '12' });
        if (query) moduleParams.set('q', query);
        moduleFilters[type].forEach((name) => {
          const value = String(formData.get(name) || '').trim();
          if (value) moduleParams.set(name, value);
        });
        if (type === 'jobs') {
          // /modules/jobs accepts the same salary contract as /search.
          ['minSalary', 'maxSalary', 'salary'].forEach((name) => {
            if (params.has(name)) moduleParams.set(name, params.get(name));
          });
        }
        moduleUrl = `${apiBase}/modules/${type}?${moduleParams.toString()}`;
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
            premium_expires_at: item.premium_expires_at,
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
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error(`Search request failed for ${type}.`, error);
      status.dataset.state = 'error';
      status.textContent = isNetworkError(error)
        ? networkErrorMessage()
        : t('searchFailed', 'खोजी गर्न सकिएन। कृपया केही समयपछि पुनः प्रयास गर्नुहोस्।');
    } finally {
      if (activeSearches.get(form) === controller) {
        activeSearches.delete(form);
        if (button) button.disabled = false;
        resultsOutput?.removeAttribute('aria-busy');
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
    output?.removeAttribute('aria-busy');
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

  // The script is deferred, so the DOM is ready: start the news request now
  // instead of waiting for every image/font to finish loading.
  loadNewsCategories();
  loadPublicFilterOptions();
  loadNews(1);

  // Pause/resume control for the auto-scrolling "breaking" ticker (WCAG 2.2.2).
  const tickerToggle = document.getElementById('ticker-toggle');
  const tickerBar = document.querySelector('.ticker-bar');
  tickerToggle?.addEventListener('click', () => {
    const paused = tickerToggle.getAttribute('aria-pressed') !== 'true';
    tickerToggle.setAttribute('aria-pressed', String(paused));
    tickerBar?.classList.toggle('is-paused', paused);
    tickerToggle.querySelector('use')?.setAttribute('href', paused ? '#i-play' : '#i-pause');
    tickerToggle.setAttribute('aria-label', t(paused ? 'tickerResume' : 'tickerPause'));
  });

  // Category chips act as a single-choice filter (aria-pressed). A chip with
  // an empty data-category means "all".
  function syncFilterChips(type, value) {
    document.querySelectorAll(`[data-search-filter="${type}"]`).forEach((item) => {
      item.setAttribute('aria-pressed', String((item.dataset.category || '') === value));
    });
  }
  document.querySelectorAll('[data-search-filter]').forEach((filter) => {
    filter.setAttribute('aria-pressed', String(filter.dataset.category === ''));
  });
  document.addEventListener('click', (event) => {
    const filter = event.target.closest('[data-search-filter]');
    if (filter) {
      const type = filter.dataset.searchFilter;
      const form = document.querySelector(`[data-search-form="${type}"]`);
      if (!form) return;
      const categoryInput = form.querySelector('[data-search-category-input]');
      const isActive = filter.getAttribute('aria-pressed') === 'true';
      const value = isActive ? '' : (filter.dataset.category || '');
      if (categoryInput) categoryInput.value = value;
      else {
        const categorySelect = form.elements.namedItem('category');
        if (categorySelect instanceof HTMLSelectElement) categorySelect.value = value;
      }
      syncFilterChips(type, value);
      runSearch(form, 1);
    }
  });

  const featuredDirectory = document.querySelector('[data-featured-directory]');
  const featuredClear = document.querySelector('[data-directory-clear]');
  const loadFeaturedDirectory = async () => {
    if (!featuredDirectory) return;
    featuredDirectory.innerHTML = `<div class="search-status" data-state="loading">${t('featuredLoading')}</div>`;
    try {
      const response = await fetch(`${apiBase}/modules/directory?featured=true&limit=6&page=1`);
      const result = await parseJsonResponse(response);
      if (!response.ok) throw new Error(result.error || 'Featured listings could not be loaded');
      if (!result.items?.length) {
        featuredDirectory.innerHTML = `
          <div class="empty-state-block">
            <span class="es-icon" aria-hidden="true"><svg class="icon" aria-hidden="true" focusable="false"><use href="#i-folder"/></svg></span>
            <p data-i18n="featuredEmpty">${t('featuredEmpty')}</p>
            <button type="button" class="btn btn-outline" data-listing-plan="free" data-i18n="featuredEmptyCta">${t('featuredEmptyCta')}</button>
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
          cover.alt = tf('altCoverPhoto', { title: item.title });
          cover.loading = 'lazy';
          card.append(cover);
        }
        addText(card, 'span', 'search-result-type', item.is_featured ? t('featuredSponsoredLabel') : t('featuredLabel'));
        addText(card, 'h3', '', item.title);
        if (item.tagline) addText(card, 'p', 'directory-result-tagline', item.tagline);
        if (item.description) addText(card, 'p', '', item.description.slice(0, 180));
        addText(card, 'p', 'search-result-meta', [item.category, item.city, item.province].filter(Boolean).join(' · '));
        const view = document.createElement('button');
        view.type = 'button';
        view.className = 'btn btn-outline search-result-action';
        view.textContent = t('viewProfile');
        view.addEventListener('click', () => {
          const form = document.querySelector('[data-search-form="directory"]');
          if (!form) return;
          const input = form.querySelector('[name="q"]');
          if (input) input.value = item.title;
          runSearch(form, 1);
          document.getElementById('directory')?.scrollIntoView({ behavior: smoothScroll(), block: 'start' });
        });
        card.append(view);
        featuredDirectory.append(card);
      });
      if (featuredClear) featuredClear.hidden = false;
    } catch (error) {
      console.error('Featured directory listings could not be loaded.', error);
      featuredDirectory.innerHTML = `<div class="search-status" data-state="error">${t('featuredError')}</div>`;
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
  // Job filter selects live outside the form (form="jobs-search-form"), so
  // apply them as soon as they change, like the directory filters.
  const jobsSearchForm = document.getElementById('jobs-search-form');
  if (jobsSearchForm) {
    document.querySelectorAll('select[form="jobs-search-form"]').forEach((select) => {
      select.addEventListener('change', () => runSearch(jobsSearchForm, 1));
    });
  }
  ['business', 'directory', 'jobs', 'marketplace'].forEach((type) => {
    const form = document.querySelector(`[data-search-form="${type}"]`);
    if (form) runSearch(form, 1);
  });

  const submissionMessageKeys = {
    jobs: 'subJobs',
    marketplace: 'subMarketplace',
    research: 'subResearch',
    contact: 'subContact',
    newsletter: 'subNewsletter',
    'visitor-profile': 'subVisitorProfile',
    directory: 'subDirectory',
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
        status.textContent = t('fileUploadUnavailable');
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
      status.textContent = t('msgSending');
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
        if (type === 'newsletter' && (response.status === 202 || result.status === 'pending_confirmation')) {
          // Double opt-in: nothing is subscribed until the emailed link is used.
          status.textContent = t('newsletterCheckEmail');
        } else {
          status.textContent = withReference(
            t(Object.prototype.hasOwnProperty.call(submissionMessageKeys, type) ? submissionMessageKeys[type] : 'subDefault'),
            type === 'newsletter' ? null : (result.item?.reference_code || result.reference_code),
          );
        }
        if (type !== 'newsletter') form.reset();
      } catch (error) {
        console.error(`Submission failed for ${type}.`, error);
        status.dataset.state = 'error';
        status.textContent = isNetworkError(error)
          ? networkErrorMessage()
          : readableError(error);
      } finally {
        if (button) button.disabled = false;
      }
    });
  });

  // Newsletter double opt-in: the confirmation email links back with
  // ?newsletter=confirmed|invalid. Announce the outcome once, then drop the
  // parameter so a reload or shared link does not repeat it.
  const pageParams = new URLSearchParams(window.location.search);
  const newsletterOutcome = pageParams.get('newsletter');
  if (newsletterOutcome === 'confirmed' || newsletterOutcome === 'invalid') {
    pageParams.delete('newsletter');
    const query = pageParams.toString();
    try {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    } catch (error) {
      console.warn('Newsletter parameter could not be removed from the URL.', error);
    }
    const messageKey = newsletterOutcome === 'confirmed' ? 'newsletterConfirmed' : 'newsletterInvalid';
    const announceNewsletterOutcome = () => {
      const status = document.querySelector('[data-submit-status="newsletter"]');
      if (!status) return;
      status.dataset.state = newsletterOutcome === 'confirmed' ? 'success' : 'error';
      status.textContent = t(messageKey);
      const relabel = () => {
        if (status.dataset.state) status.textContent = t(messageKey);
      };
      document.addEventListener('fourp:languagechange', relabel);
      status.closest('form, .newsletter-copy')?.addEventListener('submit', () => {
        document.removeEventListener('fourp:languagechange', relabel);
      }, { once: true });
    };
    // Give the polite live region a moment after load so it is announced.
    const scheduleAnnouncement = () => setTimeout(announceNewsletterOutcome, 600);
    if (document.readyState === 'complete') scheduleAnnouncement();
    else window.addEventListener('load', scheduleAnnouncement, { once: true });
  }

  const dateElement = document.getElementById('date-display');
  const nepalTimeElement = document.getElementById('nepal-time-display');
  const nepalTimeFormatters = {
    np: new Intl.DateTimeFormat('ne-NP', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }),
    en: new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }),
  };
  const updateNepalTime = (language = currentLanguage) => {
    if (nepalTimeElement) {
      nepalTimeElement.textContent = nepalTimeFormatters[language === 'en' ? 'en' : 'np'].format(new Date());
    }
  };
  updateNepalTime();
  window.setInterval(updateNepalTime, 1000);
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
    updateNepalTime(language);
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
    // showDateLanguage also syncs the .lang-opt active/aria-pressed state.
    showDateLanguage(nextLang);
    applyLanguage(nextLang);
  };

  // .lang-opt are real <button>s, so keyboard activation is built in.
  document.querySelectorAll('.lang-opt').forEach((option) => {
    option.addEventListener('click', () => setLanguage(option.dataset.lang));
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
  let availablePaymentGateways = [];
  const campaignStatus = document.getElementById('advertiser-status');
  const campaignList = document.getElementById('advertiser-campaigns');
  let previewObjectUrl = null;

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
    if (!response.ok) throw new Error(submissionError(result, response.status));
    return result;
  };

  const placementControl = document.getElementById('ad-placement');
  const quoteElement = document.getElementById('ad-quote');
  const formatDimensions = (space) => space.responsive ? 'Responsive' : `${space.width_px} × ${space.height_px} px`;
  // Shared promise: the booking form and the popup/interstitial cooldowns
  // both need the catalogue, but it is fetched once per page.
  let placementCatalogRequest = null;
  const loadPlacementCatalog = () => {
    if (placementCatalog.size) return Promise.resolve([...placementCatalog.values()]);
    if (!placementCatalogRequest) {
      placementCatalogRequest = (async () => {
        const response = await fetch(`${advertisingApi}/ads/spaces`, { cache: 'no-store' });
        const body = await parseJsonResponse(response);
        if (!response.ok) throw new Error(body.error || 'Placements could not be loaded');
        body.items.forEach((space) => placementCatalog.set(space.placement_key, space));
        return body.items;
      })().finally(() => { placementCatalogRequest = null; });
    }
    return placementCatalogRequest;
  };
  const loadAdvertisingOptions = async () => {
    if (!campaignForm) return;
    const paymentOptionsRequest = fetch(`${advertisingApi}/ads/payment-options`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await parseJsonResponse(response);
        if (!response.ok) throw new Error(body.error || 'Payment options could not be loaded');
        return body.items;
      });
    const [placementResult, gatewayResult] = await Promise.allSettled([
      loadPlacementCatalog(),
      paymentOptionsRequest,
    ]);
    const gatewayControl = campaignForm.elements.namedItem('gateway');
    if (placementResult.status === 'fulfilled') {
      const placements = placementResult.value;
      placementControl.replaceChildren(new Option(t('adChoosePlacement'), ''));
      placements.forEach((space) => {
        placementCatalog.set(space.placement_key, space);
        const rate = Number(space.daily_price);
        const suffix = rate > 0 ? tf('adRateSuffix', { rate: rate.toLocaleString('en-IN') }) : t('adRateContact');
        placementControl.add(new Option(`${space.label} (${formatDimensions(space)})${suffix}`, space.placement_key));
      });
    } else {
      console.warn('Advertising placements could not be loaded.', placementResult.reason);
      placementControl.replaceChildren(new Option(t('adPlacementUnavailable'), ''));
      setAdvertiserMessage(tf('adOptionsFailed', { error: readableError(placementResult.reason) }), 'error');
    }
    if (gatewayResult.status === 'fulfilled') {
      availablePaymentGateways = gatewayResult.value;
      gatewayControl.replaceChildren(new Option(
        availablePaymentGateways.length ? t('adChoosePayment') : t('adPaymentUnavailableShort'),
        '',
      ));
      availablePaymentGateways.forEach(({ provider }) => {
        gatewayControl.add(new Option(provider === 'esewa' ? 'eSewa' : 'Khalti', provider));
      });
    } else {
      availablePaymentGateways = [];
      gatewayControl.replaceChildren(new Option(t('adPaymentUnavailableShort'), ''));
      console.warn('Advertising payment options could not be loaded.', gatewayResult.reason);
    }
    updateAdvertiserFlow();
  };

  const updateCampaignQuote = () => {
    if (!campaignForm || !quoteElement) return;
    const space = placementCatalog.get(campaignForm.elements.namedItem('ad_space').value);
    const start = campaignForm.elements.namedItem('start_date').value;
    const end = campaignForm.elements.namedItem('end_date').value;
    if (!space || !start || !end || end < start) {
      quoteElement.textContent = t('adQuoteHint');
      return;
    }
    const days = Math.floor((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1;
    const total = Number(space.daily_price) * days;
    quoteElement.textContent = total > 0
      ? tf('adQuote', { total: total.toLocaleString('en-IN'), days, rate: Number(space.daily_price).toLocaleString('en-IN') })
      : t('adNoRate');
  };

  const supportsOnlineBooking = (space) => Boolean(
    space
    && Number(space.daily_price) > 0
    && availablePaymentGateways.length,
  );

  const updateAdvertiserFlow = () => {
    if (!campaignForm) return;
    const startDate = campaignForm.elements.namedItem('start_date');
    const endDate = campaignForm.elements.namedItem('end_date');
    endDate.min = startDate.value || localIsoDate(new Date());
    const selectedSpace = placementCatalog.get(campaignForm.elements.namedItem('ad_space').value);
    const onlineBookingAvailable = supportsOnlineBooking(selectedSpace);
    const quoteMode = !onlineBookingAvailable;
    const registering = campaignForm.elements.namedItem('account_mode').value === 'register';
    const phone = campaignForm.elements.namedItem('advertiser_phone');
    const password = campaignForm.elements.namedItem('password');
    const gateway = campaignForm.elements.namedItem('gateway');
    const submitButton = document.getElementById('submit-advertisement');
    const accountModeRow = campaignForm.querySelector('.advertiser-auth-row');
    const phoneField = campaignForm.querySelector('.advertiser-register-field');
    const passwordField = campaignForm.querySelector('.advertiser-account-field');
    const paymentField = campaignForm.querySelector('.advertiser-online-field');
    const consent = campaignForm.elements.namedItem('advertiser_consent');
    const consentField = campaignForm.querySelector('.advertiser-consent');

    accountModeRow.hidden = quoteMode;
    passwordField.hidden = quoteMode;
    paymentField.hidden = !onlineBookingAvailable;
    consentField.hidden = !quoteMode;
    phoneField.hidden = onlineBookingAvailable && !registering;
    phone.required = false;
    password.required = onlineBookingAvailable;
    gateway.required = onlineBookingAvailable;
    consent.required = quoteMode;

    const buttonKey = quoteMode ? 'adQuoteRequestButton' : 'submitCampaign';
    submitButton.dataset.i18n = buttonKey;
    submitButton.textContent = t(buttonKey);
    quoteElement.dataset.i18n = quoteMode ? 'adQuoteRequestHint' : 'adQuoteHint';
    if (quoteMode) quoteElement.textContent = t('adQuoteRequestHint');
    else updateCampaignQuote();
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
      campaignForm.elements.namedItem('password').autocomplete = registering ? 'new-password' : 'current-password';
      updateAdvertiserFlow();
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
    campaignForm.addEventListener('input', updateAdvertiserFlow);
    campaignForm.addEventListener('change', updateAdvertiserFlow);
    campaignForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!campaignForm.reportValidity()) return;
      const submitButton = document.getElementById('submit-advertisement');
      const selectedSpace = placementCatalog.get(campaignForm.elements.namedItem('ad_space').value);
      const quoteMode = !supportsOnlineBooking(selectedSpace);
      submitButton.disabled = true;
      setAdvertiserMessage(t(quoteMode ? 'msgSending' : 'adSaving'), 'loading');
      try {
        if (quoteMode) {
          const creativeFile = campaignForm.elements.namedItem('file').files[0];
          if (creativeFile?.type === 'image/gif') throw new Error(t('adQuoteGifUnsupported'));
          const value = (name) => campaignForm.elements.namedItem(name).value.trim();
          const selectedSpace = placementCatalog.get(value('ad_space'));
          const details = [
            'Advertising quote request',
            `Campaign: ${value('title')}`,
            `Placement: ${selectedSpace?.label || value('ad_space')} (${value('ad_space')})`,
            `Creative format: ${value('creative_type')}`,
            value('creative_url') && `Creative URL: ${value('creative_url')}`,
            value('banner_url') && `Banner URL: ${value('banner_url')}`,
            `Destination URL: ${value('sponsored_url')}`,
            value('cta_label') && `CTA: ${value('cta_label')}`,
            value('category') && `Category: ${value('category')}`,
            `Campaign dates: ${value('start_date')} to ${value('end_date')}`,
            `Target device: ${value('target_device')}`,
            value('sponsored_content') && `Sponsored content:\n${value('sponsored_content')}`,
          ].filter(Boolean).join('\n');
          if (details.length > 10000) throw new Error(t('adQuoteMessageTooLong'));
          const enquiry = new FormData();
          enquiry.append('name', value('advertiser_name'));
          enquiry.append('email', value('advertiser_email'));
          enquiry.append('phone', value('advertiser_phone'));
          enquiry.append('service_key', 'advertising');
          enquiry.append('message', details);
          enquiry.append('timeline', `${value('start_date')} to ${value('end_date')}`);
          enquiry.append('consent', 'true');
          if (creativeFile) enquiry.append('attachment', creativeFile);
          const response = await fetch(`${apiBase}/submissions/service-enquiry`, {
            method: 'POST',
            body: enquiry,
          });
          const result = await parseJsonResponse(response).catch(() => ({}));
          if (!response.ok) throw new Error(submissionError(result, response.status));
          setAdvertiserMessage(
            withReference(t('adQuoteRequestSuccess'), result.item?.reference_code),
            'success',
          );
          return;
        }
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
          if (session.user.accountType !== 'business') throw new Error(t('adBusinessRequired'));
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
        setAdvertiserMessage(tf(quoteMode ? 'adQuoteRequestFailed' : 'adCampaignFailed', {
          error: readableError(error),
        }), 'error');
      } finally {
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
      title.textContent = campaignForm.elements.namedItem('title').value.trim() || t('adPreviewTitle');
      preview.append(title);
      const creativeType = campaignForm.elements.namedItem('creative_type').value;
      if (creativeType === 'html5') {
        const frame = document.createElement('iframe');
        frame.src = campaignForm.elements.namedItem('creative_url').value;
        frame.title = t('adPreviewTitle');
        frame.setAttribute('sandbox', 'allow-scripts');
        preview.append(frame);
      } else if (previewObjectUrl) {
        const image = document.createElement('img');
        image.src = previewObjectUrl;
        image.alt = t('adPreviewAlt');
        preview.append(image);
      }
      const destination = document.createElement('span');
      destination.textContent = campaignForm.elements.namedItem('sponsored_url').value.trim();
      preview.append(destination);
      preview.hidden = false;
    });
    updateAdvertiserFlow();
    loadAdvertisingOptions();
  }

  // Popup / interstitial cooldowns are read from the placement catalogue, so
  // load it on every page — not only where the booking form is rendered.
  loadPlacementCatalog().catch((error) => {
    console.warn('Ad placements could not be loaded.', error);
  });

  const campaignStatusKeys = {
    pending: 'adStatusPending',
    active: 'adStatusActive',
    inactive: 'adStatusInactive',
    rejected: 'adStatusRejected',
    expired: 'adStatusExpired',
  };
  const statusLabel = (status) => (Object.prototype.hasOwnProperty.call(campaignStatusKeys, status)
    ? t(campaignStatusKeys[status]) : status);
  const promptCreativeReplacement = (campaignId, button) => {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/jpeg,image/png,image/webp,image/gif';
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        setAdvertiserMessage(t('adCreativeTooLarge'), 'error');
        return;
      }
      button.disabled = true;
      setAdvertiserMessage(t('adCreativeUploading'), 'loading');
      try {
        const data = new FormData();
        data.append('file', file);
        await advertiserRequest(`/ads/campaigns/${campaignId}/banner`, { method: 'POST', body: data });
        setAdvertiserMessage(t('adCreativeUploaded'), 'success');
        await renderAdvertiserCampaigns();
      } catch (error) {
        setAdvertiserMessage(tf('adCreativeFailed', { error: readableError(error) }), 'error');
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
        campaignList.textContent = t('adNoCampaigns');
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
        review.textContent = tf('adCampaignStatusLine', {
          status: statusLabel(campaign.status),
          review: campaign.approval_status,
          payment: campaign.payment_status || t('adNoRecord'),
        });
        const metrics = document.createElement('p');
        const impressions = Number(campaign.impressions || 0);
        const clicks = Number(campaign.clicks || 0);
        metrics.textContent = `Impressions ${impressions.toLocaleString()} · Clicks ${clicks.toLocaleString()} · CTR ${impressions ? (100 * clicks / impressions).toFixed(2) : '0.00'}%`;
        card.append(heading, placement, review, metrics);
        if (['pending', 'failed'].includes(campaign.payment_status) && campaign.status !== 'rejected') {
          const pay = document.createElement('button');
          pay.type = 'button';
          pay.className = 'btn btn-solid';
          pay.textContent = campaign.payment_status === 'failed' ? t('adPayRetry') : t('adPayContinue');
          pay.addEventListener('click', () => {
            pay.disabled = true;
            startAdvertiserCheckout(campaign.id);
          });
          card.append(pay);
        }
        if (campaign.status === 'active' || campaign.status === 'inactive') {
          const pause = document.createElement('button');
          pause.type = 'button';
          pause.className = 'btn btn-outline';
          pause.textContent = campaign.status === 'active' ? t('adPause') : t('adResume');
          pause.addEventListener('click', async () => {
            pause.disabled = true;
            try {
              await advertiserRequest(`/ads/campaigns/${campaign.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ status: campaign.status === 'active' ? 'inactive' : 'active' }),
              });
              await renderAdvertiserCampaigns();
            } catch (error) {
              setAdvertiserMessage(tf('adStatusChangeFailed', { error: readableError(error) }), 'error');
              pause.disabled = false;
            }
          });
          card.append(pause);
        }
        if (campaign.creative_type !== 'html5' && !['rejected', 'expired'].includes(campaign.status)) {
          const replace = document.createElement('button');
          replace.type = 'button';
          replace.className = 'btn btn-outline';
          replace.textContent = t('adReplaceCreative');
          replace.addEventListener('click', () => promptCreativeReplacement(campaign.id, replace));
          card.append(replace);
        }
        campaignList.append(card);
      });
    } catch (error) {
      campaignList.textContent = tf('adCampaignsLoadFailed', { error: readableError(error) });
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
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      // Revoking synchronously can cancel the download in some browsers.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setAdvertiserMessage(tf('adReportFailed', { error: readableError(error) }), 'error');
    }
  });
  async function startAdvertiserCheckout(campaignId) {
    try {
      const checkout = await advertiserRequest(`/ads/campaigns/${encodeURIComponent(campaignId)}/checkout`, { method: 'POST' });
      // Only ever leave the site for an http(s) gateway URL.
      if (checkout.provider === 'khalti') {
        const paymentUrl = safeHttpUrl(checkout.payment_url);
        if (!paymentUrl) throw new Error(t('adGatewayBadLink'));
        window.location.assign(paymentUrl);
        return;
      }
      const action = safeHttpUrl(checkout.action);
      if (!action || !checkout.fields || typeof checkout.fields !== 'object') {
        throw new Error(t('adGatewayBadResponse'));
      }
      const form = document.createElement('form');
      form.method = String(checkout.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST';
      form.action = action;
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
      setAdvertiserMessage(tf('adPaymentStartFailed', { error: readableError(error) }), 'error');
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
    ['news_article_banner', document.querySelector('#news .news-toolbar'), 'afterend'],
    ['category_sponsorship', document.querySelector('#news .news-status'), 'afterend', 'समाचार'],
    ['category_sponsorship', document.querySelector('#business .section-head'), 'afterend', 'व्यवसाय'],
    ['in_content_ad', document.getElementById('business'), 'afterend'],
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
  const sidebarRail = document.querySelector('#news .ad-sidebar-rail');
  const newsSidebar = document.getElementById('news-sidebar');
  const newsLayout = document.querySelector('#news .news-layout');
  const syncNewsSidebarLayout = () => {
    if (!newsSidebar || !newsLayout) return;
    const hasVisibleAds = Boolean(sidebarRail?.querySelector('.ad-slot-visible'));
    if (sidebarRail) sidebarRail.hidden = !hasVisibleAds;
    newsSidebar.hidden = !hasVisibleAds;
    newsLayout.classList.toggle('has-rail', !newsSidebar.hidden);
  };
  if (sidebarRail) {
    Promise.all([...sidebarRail.querySelectorAll('[data-ad-slot]')].map((slot) => loadPublicAd(slot.dataset.adSlot, slot)))
      .then(syncNewsSidebarLayout);
  }
  const searchResults = document.querySelector('[data-search-results="news"]');
  if (searchResults) {
    // Insert in-feed ads once per rendered grid (a removed empty slot must not
    // trigger another request).
    const gridsWithAds = new WeakSet();
    const insertNativeFeedAd = () => {
      const grid = searchResults.querySelector('.news-grid');
      if (!grid || gridsWithAds.has(grid)) return;
      const cards = [...grid.querySelectorAll(':scope > .news-card')];
      if (cards.length < 3) return;
      gridsWithAds.add(grid);
      const nativeSlot = document.createElement('div');
      nativeSlot.dataset.adSlot = 'native_in_feed';
      cards[2].insertAdjacentElement('afterend', nativeSlot);
      loadPublicAd('native_in_feed', nativeSlot);
      if (cards.length >= 5) {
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
    label.textContent = placement === 'sponsored_business_article' ? t('adLabelSponsoredContent')
      : ['native_in_feed', 'featured_business_ad', 'category_sponsorship'].includes(placement) ? t('adLabelSponsored') : t('adLabelAd');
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
      frame.title = tf('adFrameTitle', { title: ad.title });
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
      link.textContent = ad.cta_label || t('adLearnMore');
      card.append(link);
    }
    const title = document.createElement('span');
    title.className = 'ad-title';
    title.textContent = ad.title;
    card.prepend(title);
    return card;
  };

  // Single /ads/serve request helper shared by inline slots and overlays.
  // Declared as a function so it is hoisted for the slot loaders above.
  async function fetchAd(placement, category) {
    const params = new URLSearchParams({
      placement,
      path: window.location.pathname,
      device: getDevice(),
    });
    if (category) params.set('category', category);
    const response = await fetch(`${advertisingApi}/ads/serve?${params}`, { cache: 'no-store' });
    const result = await parseJsonResponse(response);
    if (!response.ok) throw new Error(result.error || `Advertisement request failed (${response.status})`);
    return result.item || null;
  }

  async function loadPublicAd(placement, slot, category) {
    if (!slot) return null;
    try {
      const ad = await fetchAd(placement, category);
      if (!ad) {
        slot.remove();
        return null;
      }
      slot.replaceChildren(makeAdCreative(ad, placement));
      slot.classList.add('ad-slot-visible');
      if (slot.classList.contains('ad-sticky-anchor')) {
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'ad-sticky-close';
        close.setAttribute('aria-label', t('adClose'));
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

  // Popup and interstitial placements used to open by themselves as modal
  // dialogs that took focus. They now render as one non-modal, dismissible
  // card (a complementary landmark) that never moves or traps focus. Once
  // closed it stays closed for the rest of the browser session.
  const promoAdDismissedKey = '4p-promo-ad-dismissed';
  const promoCooldownKeys = { popup_ad: '4p-popup-ad-next', full_screen_interstitial: '4p-interstitial-ad-next' };
  const promoDefaultCooldownHours = { popup_ad: 168, full_screen_interstitial: 24 };
  const readStoredValue = (storage, key) => {
    try {
      return window[storage].getItem(key);
    } catch (error) {
      console.warn('Advertisement preference could not be read.', error);
      return null;
    }
  };
  const writeStoredValue = (storage, key, value) => {
    try {
      window[storage].setItem(key, value);
    } catch (error) {
      console.warn('Advertisement preference could not be saved.', error);
    }
  };
  let promoAdShown = false;
  let promoAdLoading = false;
  const promoAdDismissed = () => readStoredValue('sessionStorage', promoAdDismissedKey) === '1';
  const promoCoolingDown = (placement) => Date.now() < Number(readStoredValue('localStorage', promoCooldownKeys[placement]) || 0);
  // Below desktop width there is room for one floating ad only: never cover
  // the sticky banner.
  const promoWouldOverlap = () => window.matchMedia('(max-width: 1099px)').matches
    && Boolean(document.querySelector('.ad-sticky-anchor.ad-slot-visible'));
  const showPromoAd = async (placement) => {
    if (promoAdShown || promoAdLoading || promoAdDismissed() || promoCoolingDown(placement) || promoWouldOverlap()) return;
    promoAdLoading = true;
    let ad = null;
    try {
      // /ads/serve records the impression, so it is only requested when the
      // card is actually about to be shown.
      ad = await fetchAd(placement);
    } catch (error) {
      console.error('Advertisement could not be loaded.', { placement, error });
    } finally {
      promoAdLoading = false;
    }
    if (!ad || promoAdShown || promoAdDismissed()) return;
    promoAdShown = true;
    const region = document.createElement('aside');
    region.className = 'ad-promo';
    region.dataset.adSlot = placement;
    region.setAttribute('role', 'complementary');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'ad-promo-close';
    close.textContent = '×';
    const syncLabels = () => {
      region.setAttribute('aria-label', t('adRegionLabel'));
      close.setAttribute('aria-label', t('adClose'));
    };
    syncLabels();
    document.addEventListener('fourp:languagechange', syncLabels);
    const dismiss = () => {
      writeStoredValue('sessionStorage', promoAdDismissedKey, '1');
      document.removeEventListener('fourp:languagechange', syncLabels);
      const hadFocus = region.contains(document.activeElement);
      region.remove();
      // Never strand keyboard focus on a removed element.
      if (hadFocus) document.getElementById('main-content')?.focus({ preventScroll: true });
    };
    close.addEventListener('click', dismiss);
    region.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') dismiss();
    });
    region.append(makeAdCreative(ad, placement), close);
    document.body.append(region);
    const cooldownHours = Number(placementCatalog.get(placement)?.cooldown_hours) || promoDefaultCooldownHours[placement];
    writeStoredValue('localStorage', promoCooldownKeys[placement], String(Date.now() + cooldownHours * 3600000));
  };
  let popupTriggered = false;
  window.addEventListener('scroll', () => {
    if (popupTriggered || window.scrollY < document.documentElement.scrollHeight * 0.2) return;
    popupTriggered = true;
    showPromoAd('popup_ad');
  }, { passive: true });
  // Back-to-top button: appears after about one screen of scrolling.
  const backToTop = document.querySelector('.back-to-top');
  if (backToTop) {
    let backToTopTicking = false;
    const syncBackToTop = () => {
      backToTopTicking = false;
      const show = window.scrollY > Math.max(400, window.innerHeight * 0.8);
      backToTop.hidden = false;
      backToTop.classList.toggle('is-visible', show);
      // Keep the hidden state out of the tab order and accessibility tree.
      backToTop.inert = !show;
      backToTop.setAttribute('aria-hidden', String(!show));
    };
    window.addEventListener('scroll', () => {
      if (backToTopTicking) return;
      backToTopTicking = true;
      window.requestAnimationFrame(syncBackToTop);
    }, { passive: true });
    window.addEventListener('resize', syncBackToTop, { passive: true });
    document.addEventListener('fourp:languagechange', () => {
      backToTop.title = t('backToTopAria', 'Back to top');
    });
    backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: smoothScroll() });
      // Move focus to the top of the page so keyboard users continue from there.
      const pageTop = document.getElementById('top');
      if (pageTop) {
        if (!pageTop.hasAttribute('tabindex')) pageTop.setAttribute('tabindex', '-1');
        pageTop.focus({ preventScroll: true });
      }
    });
    syncBackToTop();
  }
  // The interstitial placement no longer blocks navigation: the link works
  // normally and the advert appears beside the content.
  document.querySelectorAll('nav.mainnav a[href^="#"]').forEach((link) => {
    link.addEventListener('click', () => {
      const target = link.getAttribute('href');
      if (!target || target === '#advertise' || target === '#directory') return;
      showPromoAd('full_screen_interstitial');
    });
  });
})();
