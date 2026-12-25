// Match src/lib/theme.ts before the first paint, including when storage is blocked.
// The Content Security Policy allows no inline scripts.
;(function () {
  var theme
  try {
    theme = (localStorage.getItem('coltex:theme') || '').split(':').pop()
  } catch (e) {}
  if (!['light', 'dark', 'forest', 'moss', 'lavender', 'plum'].includes(theme)) {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  var root = document.documentElement
  if (theme === 'dark' || theme === 'moss' || theme === 'plum') root.classList.add('dark')
  if (theme !== 'light' && theme !== 'dark') root.dataset.theme = theme
})()

// The first screen is available before React and its dictionaries.
// A slow download can still succeed. Only offer retry on failure.
;(function () {
  // The browser language applies until the server confirms a signed-in session.
  var lang = navigator.language
  var strings = {
    en: ['Loading…', 'Could not load the page', 'Try again'],
    zh: /tw|hk|mo|hant/i.test(lang) ? ['載入中…', '無法載入頁面', '重試'] : ['加载中…', '页面加载失败', '重试'],
    ja: ['読み込み中…', 'ページを読み込めませんでした', '再試行'],
    ko: ['불러오는 중…', '페이지를 불러올 수 없습니다', '다시 시도'],
    es: ['Cargando…', 'No se pudo cargar la página', 'Reintentar'],
    fr: ['Chargement…', 'Impossible de charger la page', 'Réessayer'],
    de: ['Wird geladen…', 'Seite konnte nicht geladen werden', 'Erneut versuchen'],
    pt: ['Carregando…', 'Não foi possível carregar a página', 'Tentar novamente'],
    it: ['Caricamento…', 'Impossibile caricare la pagina', 'Riprova'],
    ru: ['Загрузка…', 'Не удалось загрузить страницу', 'Повторить'],
    tr: ['Yükleniyor…', 'Sayfa yüklenemedi', 'Tekrar dene'],
    vi: ['Đang tải…', 'Không thể tải trang', 'Thử lại'],
    id: ['Memuat…', 'Halaman gagal dimuat', 'Coba lagi']
  }
  var labels = strings[lang.split('-')[0]] || strings.en
  var failed = false
  function ready() {
    var view = document.getElementById('startup')
    if (!view) return
    view.lang = lang
    document.getElementById('startup-status').textContent = labels[failed ? 1 : 0]
    var button = document.getElementById('startup-retry')
    button.querySelector('span').textContent = labels[2]
    button.onclick = function () { window.location.reload() }
    if (failed) {
      view.dataset.failed = ''
      button.hidden = false
    }
  }
  document.addEventListener('readystatechange', ready, { once: true })
  window.addEventListener('error', function (event) {
    if ((event.target instanceof HTMLScriptElement && event.target.type === 'module') ||
        (event instanceof ErrorEvent && event.error && event.filename.startsWith(location.origin + '/'))) {
      failed = true
      ready()
    }
  }, true)
})()
