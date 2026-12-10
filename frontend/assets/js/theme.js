(() => {
  const themeStorageKey = '4p-public-theme';

  try {
    const savedTheme = localStorage.getItem(themeStorageKey);
    if (savedTheme === 'light' || savedTheme === 'dark') {
      document.documentElement.dataset.theme = savedTheme;
    }
  } catch (error) {
    console.warn('Theme preference could not be read.', error);
  }
})();
