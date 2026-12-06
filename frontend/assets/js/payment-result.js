(() => {
  // The payment status always comes from the API. The redirect may carry a
  // ?state= hint, but it is never trusted: anyone can edit a URL.
  const dictionary = {
    np: {
      pageTitle: 'भुक्तानीको स्थिति',
      checkingTitle: 'भुक्तानीको स्थिति जाँच हुँदैछ…',
      checkingText: 'कृपया पर्खनुहोस्, हामी तपाईंको भुक्तानीको स्थिति सर्भरबाट जाँच गर्दैछौं।',
      successTitle: 'भुक्तानी सफल भयो',
      successText: 'तपाईंको भुक्तानी प्राप्त र प्रमाणित भएको छ। धन्यवाद!',
      failedTitle: 'भुक्तानी पूरा भएन',
      failedText: 'भुक्तानी असफल भयो वा रद्द गरियो। तपाईंको खाताबाट रकम काटिएको छ भने हामीलाई सम्पर्क गर्नुहोस्।',
      pendingTitle: 'भुक्तानी प्रक्रियामा छ',
      pendingText: 'तपाईंको भुक्तानी अझै पुष्टि भइसकेको छैन। केही मिनेटपछि यो पृष्ठ फेरि जाँच गर्नुहोस्।',
      refundedTitle: 'भुक्तानी फिर्ता गरियो',
      refundedText: 'यो भुक्तानीको रकम फिर्ता (refund) गरिएको छ। थप जानकारीका लागि हामीलाई सम्पर्क गर्नुहोस्।',
      unknownTitle: 'भुक्तानीको स्थिति स्पष्ट भएन',
      unknownText: 'हामी यो भुक्तानीको अन्तिम स्थिति पुष्टि गर्न सकेनौं। कृपया तलको reference सहित हामीलाई सम्पर्क गर्नुहोस्।',
      notFoundTitle: 'भुक्तानी भेटिएन',
      notFoundText: 'यो reference नम्बरसँग मिल्ने भुक्तानी भेटिएन। कृपया reference सहित हामीलाई सम्पर्क गर्नुहोस्।',
      missingTitle: 'भुक्तानी reference भेटिएन',
      missingText: 'यो पृष्ठमा तपाईंको भुक्तानीको reference नम्बर भेटिएन। भुक्तानी गर्नुभएको हो भने कृपया हामीलाई सम्पर्क गर्नुहोस्।',
      errorTitle: 'स्थिति जाँच गर्न सकिएन',
      errorText: 'सर्भरसँग जडान हुन सकेन। कृपया केही समयपछि पुनः जाँच गर्नुहोस्।',
      referenceLabel: 'Reference नम्बर',
      amountLabel: 'रकम',
      purposeLabel: 'प्रयोजन',
      supportText: 'सहायताका लागि सम्पर्क गर्दा माथिको reference नम्बर उल्लेख गर्नुहोस्।',
      retryButton: 'पुनः जाँच गर्नुहोस्',
      homeLink: 'मुख्य पृष्ठमा जानुहोस्',
      contactLink: 'सम्पर्क गर्नुहोस्',
      purpose_directory: 'व्यवसाय डाइरेक्टरी लिस्टिङ',
      purpose_ad: 'विज्ञापन',
      purpose_premium: 'Premium लिस्टिङ',
      purpose_business: 'व्यवसाय सेवा',
      purpose_jobs: 'रोजगारी सूचना',
      purpose_other: 'अन्य',
    },
    en: {
      pageTitle: 'Payment status',
      checkingTitle: 'Checking your payment…',
      checkingText: 'Please wait while we check your payment status with our server.',
      successTitle: 'Payment successful',
      successText: 'Your payment has been received and verified. Thank you!',
      failedTitle: 'Payment not completed',
      failedText: 'The payment failed or was cancelled. If money was taken from your account, please contact us.',
      pendingTitle: 'Payment is being processed',
      pendingText: 'Your payment has not been confirmed yet. Please check this page again in a few minutes.',
      refundedTitle: 'Payment refunded',
      refundedText: 'This payment has been refunded. Please contact us if you need more information.',
      unknownTitle: 'Payment status unclear',
      unknownText: 'We could not confirm the final status of this payment. Please contact us with the reference below.',
      notFoundTitle: 'Payment not found',
      notFoundText: 'We could not find a payment with this reference number. Please contact us with the reference.',
      missingTitle: 'We couldn’t find your payment reference',
      missingText: 'This page did not receive a payment reference number. If you made a payment, please contact us.',
      errorTitle: 'Could not check the status',
      errorText: 'We could not reach the server. Please check again in a little while.',
      referenceLabel: 'Reference number',
      amountLabel: 'Amount',
      purposeLabel: 'Purpose',
      supportText: 'Please quote the reference number above when you contact us for help.',
      retryButton: 'Check again',
      homeLink: 'Go to the home page',
      contactLink: 'Contact us',
      purpose_directory: 'Business directory listing',
      purpose_ad: 'Advertisement',
      purpose_premium: 'Premium listing',
      purpose_business: 'Business service',
      purpose_jobs: 'Job posting',
      purpose_other: 'Other',
    },
  };
  // Same per-tab preference key main.js uses for the site language.
  const languageKey = '4p-language';
  let language = 'np';
  try {
    language = sessionStorage.getItem(languageKey) === 'en' ? 'en' : 'np';
  } catch (error) {
    console.warn('Language preference could not be read.', error);
  }
  const t = (key) => dictionary[language][key] ?? dictionary.np[key] ?? '';
  const has = (key) => Object.prototype.hasOwnProperty.call(dictionary.np, key);

  const params = new URLSearchParams(window.location.search);
  const paymentRefPattern = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,99}$/;
  const rawReference = params.get('ref') || '';
  const reference = paymentRefPattern.test(rawReference) ? rawReference : '';
  const apiBase = String(window.FOURP_API_BASE || '/api/v1').replace(/\/$/, '');

  const card = document.querySelector('.result-card');
  const heading = document.getElementById('result-title');
  const message = document.getElementById('result-message');
  const details = document.getElementById('result-details');
  const referenceOutput = document.getElementById('payment-reference');
  const amountLabel = document.getElementById('payment-amount-label');
  const amountOutput = document.getElementById('payment-amount');
  const purposeLabel = document.getElementById('payment-purpose-label');
  const purposeOutput = document.getElementById('payment-purpose');
  const support = document.getElementById('result-support');
  const retry = document.getElementById('result-retry');

  // view: loading | success | failed | pending | refunded | unknown | notFound | missing | error
  let view = 'loading';
  let payment = null;
  const statusGroups = {
    success: ['success', 'succeeded', 'paid', 'completed', 'complete', 'verified'],
    failed: ['failed', 'failure', 'cancelled', 'canceled', 'expired', 'rejected', 'declined', 'verification_failed'],
    refunded: ['refunded'],
    pending: ['pending', 'initiated', 'processing', 'created', 'awaiting_payment'],
  };
  const viewForStatus = (status) => {
    const value = String(status || '').toLowerCase();
    return Object.keys(statusGroups).find((group) => statusGroups[group].includes(value)) || 'unknown';
  };
  const formatAmount = (amount, currency) => {
    const number = Number(amount);
    if (!Number.isFinite(number) || amount === null || amount === '') return '';
    const code = /^[A-Z]{3}$/.test(String(currency || '')) ? currency : 'NPR';
    return `${code} ${number.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  };

  const render = () => {
    document.documentElement.lang = language === 'en' ? 'en' : 'ne';
    document.querySelectorAll('[data-i18n]').forEach((element) => {
      element.textContent = t(element.dataset.i18n);
    });
    document.querySelectorAll('.lang-switch button').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.lang === language));
    });
    const titleKey = view === 'loading' ? 'checkingTitle' : `${view}Title`;
    const textKey = view === 'loading' ? 'checkingText' : `${view}Text`;
    card.dataset.state = view === 'notFound' || view === 'missing' ? 'unknown' : view;
    heading.textContent = t(titleKey);
    message.textContent = t(textKey);
    document.title = `${view === 'loading' ? t('pageTitle') : t(titleKey)} — 4P Media`;

    const paymentReference = payment?.payment_ref ? String(payment.payment_ref) : '';
    const shownReference = paymentRefPattern.test(paymentReference) ? paymentReference : reference;
    details.hidden = !shownReference;
    referenceOutput.textContent = shownReference || '—';
    const amount = payment ? formatAmount(payment.amount, payment.currency) : '';
    amountLabel.hidden = !amount;
    amountOutput.hidden = !amount;
    amountOutput.textContent = amount;
    const purposeKey = payment?.purpose ? `purpose_${payment.purpose}` : '';
    const purpose = purposeKey && has(purposeKey) ? t(purposeKey) : '';
    purposeLabel.hidden = !purpose;
    purposeOutput.hidden = !purpose;
    purposeOutput.textContent = purpose;
    support.hidden = view === 'loading' || view === 'success' || !shownReference;
    retry.hidden = !(view === 'error' || view === 'pending');
  };

  const announce = () => {
    // Move focus to the outcome so screen-reader users hear it.
    heading.focus({ preventScroll: true });
  };

  let request = null;
  const checkStatus = async () => {
    if (!reference) {
      view = 'missing';
      render();
      announce();
      return;
    }
    request?.abort();
    const controller = new AbortController();
    request = controller;
    view = 'loading';
    render();
    try {
      const response = await fetch(`${apiBase}/payments/status/${encodeURIComponent(reference)}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (response.status === 404) {
        payment = null;
        view = 'notFound';
      } else {
        const body = await response.json().catch(() => null);
        if (!response.ok || !body || typeof body !== 'object') throw new Error(`Status request failed (${response.status})`);
        payment = body.item && typeof body.item === 'object' ? body.item : body;
        view = viewForStatus(payment.status);
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.error('Payment status could not be loaded.', error);
      view = 'error';
    }
    render();
    announce();
  };

  retry.addEventListener('click', checkStatus);
  document.querySelectorAll('.lang-switch button').forEach((button) => {
    button.addEventListener('click', () => {
      language = button.dataset.lang === 'en' ? 'en' : 'np';
      try {
        sessionStorage.setItem(languageKey, language);
      } catch (error) {
        console.warn('Language preference could not be saved.', error);
      }
      render();
    });
  });
  checkStatus();
})();
